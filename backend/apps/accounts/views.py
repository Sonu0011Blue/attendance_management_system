import secrets
import pyotp
from rest_framework import status, viewsets, serializers
from rest_framework.views import APIView
from rest_framework.response import Response
from rest_framework.permissions import AllowAny, IsAuthenticated
from drf_spectacular.utils import extend_schema, inline_serializer
from apps.common.permissions import IsAdminRole
from apps.audit.models import AuditEntry
from .models import User, UserToken, UserMFA, MFARecoveryCode, MFALoginChallenge, OTPRateLimit
from .serializers import (
    UserSerializer,
    OTPRequestSerializer,
    OTPVerifySerializer,
    MFAStatusSerializer,
    MFAEnrollConfirmSerializer,
    MFADisableSerializer,
    MFALoginVerifySerializer,
    AuthenticatorLoginStartSerializer,
)
from .services import get_auth_provider, verify_totp_code
from .crypto import generate_recovery_codes, hash_recovery_code
from .dev_gateway import is_dev_mfa_testing_active, get_dev_totp_code

from django.conf import settings
from django.db import models, transaction

def get_client_ip(request):
    """
    Extracts client IP safely without blindly trusting unvalidated spoofed headers.
    Only honors HTTP_X_FORWARDED_FOR if the immediate peer (REMOTE_ADDR) is in TRUSTED_PROXIES.
    """
    remote_addr = request.META.get('REMOTE_ADDR', '')
    trusted_proxies = getattr(settings, 'TRUSTED_PROXIES', ['127.0.0.1', '::1'])
    x_forwarded_for = request.META.get('HTTP_X_FORWARDED_FOR')

    if x_forwarded_for and remote_addr in trusted_proxies:
        parts = [p.strip() for p in x_forwarded_for.split(',') if p.strip()]
        if parts:
            return parts[0]

    return remote_addr or '127.0.0.1'

class OTPRequestView(APIView):
    authentication_classes = []
    permission_classes = [AllowAny]

    @extend_schema(request=OTPRequestSerializer, responses={200: dict, 400: dict})
    def post(self, request):
        serializer = OTPRequestSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        email = serializer.validated_data['email']
        client_ip = get_client_ip(request)

        provider = get_auth_provider()
        success, message = provider.request_challenge(email, client_ip)

        if success:
            return Response({
                'success': True,
                'message': message,
                'expires_in_seconds': 600
            }, status=status.HTTP_200_OK)
        else:
            return Response({
                'success': False,
                'error': {
                    'code': 'OTP_REQUEST_FAILED',
                    'message': message
                }
            }, status=status.HTTP_400_BAD_REQUEST)

class OTPVerifyView(APIView):
    authentication_classes = []
    permission_classes = [AllowAny]

    @extend_schema(request=OTPVerifySerializer, responses={200: dict, 401: dict})
    def post(self, request):
        serializer = OTPVerifySerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        email = serializer.validated_data['email']
        otp = serializer.validated_data['otp']

        provider = get_auth_provider()
        success, user, token_or_err = provider.verify_challenge(email, otp)

        if success and user:
            # Check if user has MFA enabled (RULE-MFA-001)
            mfa_profile = getattr(user, 'mfa_profile', None)
            if mfa_profile and mfa_profile.is_enabled:
                # Invalidate temporary initial token: access MUST NOT be issued before MFA
                if token_or_err:
                    UserToken.objects.filter(key=token_or_err).delete()
                ticket = MFALoginChallenge.create_for_user(user, lifespan_minutes=5)
                return Response({
                    'success': True,
                    'mfa_required': True,
                    'mfa_ticket': ticket,
                    'message': 'Authenticator verification required to complete sign-in.'
                }, status=status.HTTP_200_OK)

            user_data = UserSerializer(user).data
            resp = Response({
                'success': True,
                'mfa_required': False,
                'token': token_or_err,
                'user': user_data
            }, status=status.HTTP_200_OK)

            # SEC-01: Set HttpOnly, Secure, SameSite session cookie
            # Supports modern browser SPA sessions protected against XSS token exfiltration
            resp.set_cookie(
                key='ams_token',
                value=token_or_err,
                httponly=True,
                secure=not settings.DEBUG,
                samesite='Lax',
                max_age=86400 * 30, # 30 days durable faculty session
                path='/'
            )
            from django.middleware.csrf import get_token
            resp.set_cookie(
                key='csrftoken',
                value=get_token(request),
                httponly=False,
                secure=not settings.DEBUG,
                samesite='Lax',
                max_age=86400 * 30,
                path='/'
            )
            return resp
        else:
            return Response({
                'success': False,
                'error': {
                    'code': 'OTP_VERIFICATION_FAILED',
                    'message': token_or_err or 'Invalid OTP challenge.'
                }
            }, status=status.HTTP_401_UNAUTHORIZED)

class CurrentUserView(APIView):
    permission_classes = [IsAuthenticated]

    @extend_schema(responses={200: UserSerializer})
    def get(self, request):
        return Response({
            'success': True,
            'user': UserSerializer(request.user).data
        })

class LogoutView(APIView):
    permission_classes = [IsAuthenticated]

    @extend_schema(
        request=None,
        responses={
            200: inline_serializer(
                name='LogoutResponse',
                fields={
                    'success': serializers.BooleanField(),
                    'message': serializers.CharField(),
                }
            )
        }
    )
    def post(self, request):
        if hasattr(request, 'auth') and isinstance(request.auth, UserToken):
            request.auth.delete()
        elif 'ams_token' in request.COOKIES:
            UserToken.objects.filter(key=request.COOKIES['ams_token']).delete()

        resp = Response({'success': True, 'message': 'Logged out successfully.'})
        # SEC-01: Clear the HttpOnly session cookie upon logout
        resp.delete_cookie('ams_token', path='/')
        return resp

class UserViewSet(viewsets.ModelViewSet):
    queryset = User.objects.all().select_related('department')
    serializer_class = UserSerializer
    permission_classes = [IsAdminRole]
    filterset_fields = ['role', 'department', 'is_active']
    search_fields = ['full_name', 'email']

    def get_queryset(self):
        qs = User.objects.all().select_related('department')
        req = getattr(self, 'request', None)
        if req:
            role_param = req.query_params.get('role')
            if role_param:
                qs = qs.filter(role=role_param.upper())
            dept_param = req.query_params.get('department')
            if dept_param:
                qs = qs.filter(department_id=dept_param)
            active_param = req.query_params.get('is_active')
            if active_param is not None:
                qs = qs.filter(is_active=active_param.lower() in ('true', '1'))
            search_param = req.query_params.get('search')
            if search_param:
                qs = qs.filter(models.Q(full_name__icontains=search_param) | models.Q(email__icontains=search_param))
        return qs


# ==============================================================================
# Authenticator MFA Views (RFC 6238 TOTP)
# ==============================================================================

class AuthenticatorLoginStartView(APIView):
    authentication_classes = []
    permission_classes = [AllowAny]

    @extend_schema(
        request=AuthenticatorLoginStartSerializer,
        responses={200: dict, 400: dict, 401: dict, 429: dict}
    )
    def post(self, request):
        serializer = AuthenticatorLoginStartSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        email = serializer.validated_data['email']
        password = serializer.validated_data['password']
        client_ip = get_client_ip(request)

        # 1. Rate limiting by IP and email to prevent brute-force attacks
        ip_allowed = OTPRateLimit.check_and_record(f"pwd_ip:{client_ip}", limit=20, window_minutes=15)
        email_allowed = OTPRateLimit.check_and_record(f"pwd_email:{email}", limit=5, window_minutes=15)

        if not ip_allowed or not email_allowed:
            return Response({
                'success': False,
                'error': {
                    'code': 'RATE_LIMIT_EXCEEDED',
                    'message': 'Too many failed login attempts. Please wait 15 minutes.'
                }
            }, status=status.HTTP_429_TOO_MANY_REQUESTS)

        # 2. Check credentials safely with constant-time protection
        user = User.objects.filter(email=email, is_active=True).first()
        if not user or not user.check_password(password):
            if not user:
                # Mitigate timing differences by running a dummy password check
                User().set_password(password)
            return Response({
                'success': False,
                'error': {
                    'code': 'INVALID_CREDENTIALS',
                    'message': 'Invalid email or password.'
                }
            }, status=status.HTTP_401_UNAUTHORIZED)

        # 3. Check MFA enrollment (Authenticator path mandates enrolled TOTP)
        mfa_profile = getattr(user, 'mfa_profile', None)
        if not mfa_profile or not mfa_profile.is_enabled:
            return Response({
                'success': False,
                'error': {
                    'code': 'MFA_NOT_ENROLLED',
                    'message': 'Authenticator MFA is not enabled for this account. Please sign in with Email OTP.'
                }
            }, status=status.HTTP_400_BAD_REQUEST)

        # 4. Check if account is locked due to repeated verification failures
        if mfa_profile.is_locked():
            return Response({
                'success': False,
                'error': {
                    'code': 'MFA_ACCOUNT_LOCKED',
                    'message': 'Account temporarily locked due to repeated verification failures. Please wait 15 minutes.'
                }
            }, status=status.HTTP_429_TOO_MANY_REQUESTS)

        # 5. Clear failed rate-limit attempts on successful password verification
        OTPRateLimit.objects.filter(identifier=f"pwd_email:{email}").delete()

        # 6. Issue MFA Login Challenge ticket valid for 5 minutes
        ticket = MFALoginChallenge.create_for_user(user, lifespan_minutes=5)

        return Response({
            'success': True,
            'mfa_required': True,
            'mfa_ticket': ticket,
            'message': 'Password verified. Enter your authenticator code to complete sign-in.'
        }, status=status.HTTP_200_OK)


class MFALoginVerifyView(APIView):
    authentication_classes = []
    permission_classes = [AllowAny]

    @extend_schema(request=MFALoginVerifySerializer, responses={200: dict, 401: dict, 429: dict})
    def post(self, request):
        serializer = MFALoginVerifySerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        ticket = serializer.validated_data['mfa_ticket']
        code = serializer.validated_data.get('code')
        recovery_code = serializer.validated_data.get('recovery_code')

        with transaction.atomic():
            challenge = MFALoginChallenge.objects.select_for_update().filter(ticket=ticket, is_used=False).first()
            if not challenge or not challenge.is_valid():
                return Response({
                    'success': False,
                    'error': {
                        'code': 'MFA_CHALLENGE_EXPIRED',
                        'message': 'Authentication challenge expired or invalid. Please sign in again.'
                    }
                }, status=status.HTTP_401_UNAUTHORIZED)

            user = challenge.user
            mfa_profile = UserMFA.objects.select_for_update().filter(user=user, is_enabled=True).first()
            if not mfa_profile:
                return Response({
                    'success': False,
                    'error': {
                        'code': 'MFA_NOT_CONFIGURED',
                        'message': 'Authenticator MFA is not enabled for this account.'
                    }
                }, status=status.HTTP_400_BAD_REQUEST)

            if mfa_profile.is_locked():
                return Response({
                    'success': False,
                    'error': {
                        'code': 'MFA_ACCOUNT_LOCKED',
                        'message': 'Account temporarily locked due to repeated verification failures. Please wait 15 minutes.'
                    }
                }, status=status.HTTP_429_TOO_MANY_REQUESTS)

            authenticated = False
            method_used = 'TOTP'

            if recovery_code:
                method_used = 'RECOVERY_CODE'
                unused_codes = MFARecoveryCode.objects.select_for_update().filter(user=user, is_used=False)
                for rc in unused_codes:
                    if rc.verify_and_consume(recovery_code):
                        authenticated = True
                        break
                if not authenticated:
                    mfa_profile.record_failure()
                    return Response({
                        'success': False,
                        'error': {
                            'code': 'INVALID_RECOVERY_CODE',
                            'message': 'Invalid recovery code.'
                        }
                    }, status=status.HTTP_401_UNAUTHORIZED)
            else:
                secret = mfa_profile.get_secret()
                ok, step, err = verify_totp_code(secret, code, last_used_step=mfa_profile.last_used_timestamp)
                if ok:
                    authenticated = True
                    mfa_profile.record_success(step)
                else:
                    mfa_profile.record_failure()
                    return Response({
                        'success': False,
                        'error': {
                            'code': 'INVALID_MFA_CODE',
                            'message': err or 'Invalid authenticator code.'
                        }
                    }, status=status.HTTP_401_UNAUTHORIZED)

            if authenticated:
                consumed = challenge.consume()
                if not consumed:
                    return Response({
                        'success': False,
                        'error': {
                            'code': 'MFA_CHALLENGE_ALREADY_USED',
                            'message': 'Authentication challenge already consumed.'
                        }
                    }, status=status.HTTP_401_UNAUTHORIZED)

                token = UserToken.generate(user, lifespan_days=30)
                user_data = UserSerializer(user).data

                AuditEntry.objects.create(
                    actor=user,
                    action_type='UPDATE',
                    entity_name='UserMFA',
                    entity_id=str(user.id),
                    new_values={'mfa_auth_success': True, 'method': method_used},
                    reason=f"MFA authentication completed via {method_used}",
                    client_ip=get_client_ip(request)
                )

                resp = Response({
                    'success': True,
                    'token': token.key,
                    'user': user_data
                }, status=status.HTTP_200_OK)

                resp.set_cookie(
                    key='ams_token',
                    value=token.key,
                    httponly=True,
                    secure=not settings.DEBUG,
                    samesite='Lax',
                    max_age=86400 * 30,
                    path='/'
                )
                from django.middleware.csrf import get_token
                resp.set_cookie(
                    key='csrftoken',
                    value=get_token(request),
                    httponly=False,
                    secure=not settings.DEBUG,
                    samesite='Lax',
                    max_age=86400 * 30,
                    path='/'
                )
                return resp

class MFAStatusView(APIView):
    permission_classes = [IsAuthenticated]

    @extend_schema(responses={200: MFAStatusSerializer})
    def get(self, request):
        profile = getattr(request.user, 'mfa_profile', None)
        is_enabled = bool(profile and profile.is_enabled)
        has_pending = bool(profile and not profile.is_pending_expired())
        recovery_codes_count = MFARecoveryCode.objects.filter(user=request.user, is_used=False).count() if is_enabled else 0

        from django.middleware.csrf import get_token
        resp = Response({
            'success': True,
            'is_enabled': is_enabled,
            'has_pending': has_pending,
            'recovery_codes_remaining': recovery_codes_count
        })
        resp.set_cookie(
            key='csrftoken',
            value=get_token(request),
            httponly=False,
            secure=not settings.DEBUG,
            samesite='Lax',
            max_age=86400 * 30,
            path='/'
        )
        return resp

class MFAEnrollStartView(APIView):
    permission_classes = [IsAuthenticated]

    @extend_schema(responses={200: dict})
    def post(self, request):
        profile, _ = UserMFA.objects.get_or_create(user=request.user)
        secret = pyotp.random_base32()
        profile.set_pending_secret(secret)
        profile.save(update_fields=['pending_secret', 'pending_created_at', 'updated_at'])

        provisioning_uri = pyotp.totp.TOTP(secret).provisioning_uri(
            name=request.user.email,
            issuer_name='GCOEK AMS'
        )

        AuditEntry.objects.create(
            actor=request.user,
            action_type='UPDATE',
            entity_name='UserMFA',
            entity_id=str(request.user.id),
            new_values={'enrollment_started': True},
            reason="MFA enrollment initiated",
            client_ip=get_client_ip(request)
        )

        return Response({
            'success': True,
            'secret': secret,
            'provisioning_uri': provisioning_uri,
            'expires_in_seconds': 900
        }, status=status.HTTP_200_OK)

class MFAEnrollConfirmView(APIView):
    permission_classes = [IsAuthenticated]

    @extend_schema(request=MFAEnrollConfirmSerializer, responses={200: dict, 400: dict})
    def post(self, request):
        serializer = MFAEnrollConfirmSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        code = serializer.validated_data['code']

        profile = getattr(request.user, 'mfa_profile', None)
        if not profile or profile.is_pending_expired():
            return Response({
                'success': False,
                'error': {
                    'code': 'MFA_ENROLLMENT_EXPIRED',
                    'message': 'MFA setup session has expired. Please restart enrollment.'
                }
            }, status=status.HTTP_400_BAD_REQUEST)

        pending_secret = profile.get_pending_secret()
        ok, step, err = verify_totp_code(pending_secret, code, last_used_step=0)

        if not ok:
            return Response({
                'success': False,
                'error': {
                    'code': 'INVALID_ENROLLMENT_CODE',
                    'message': err or 'Invalid verification code. Please check your authenticator clock.'
                }
            }, status=status.HTTP_400_BAD_REQUEST)

        # Activate MFA
        profile.set_secret(pending_secret)
        profile.clear_pending()
        profile.is_enabled = True
        profile.last_used_timestamp = 0
        profile.failed_attempts = 0
        profile.locked_until = None
        profile.save()

        # Generate single-use recovery codes
        MFARecoveryCode.objects.filter(user=request.user).delete()
        raw_recovery_codes = generate_recovery_codes(8)
        for rc in raw_recovery_codes:
            salt = secrets.token_hex(16)
            chash = hash_recovery_code(rc, salt)
            MFARecoveryCode.objects.create(
                user=request.user,
                salt=salt,
                code_hash=chash
            )

        AuditEntry.objects.create(
            actor=request.user,
            action_type='UPDATE',
            entity_name='UserMFA',
            entity_id=str(request.user.id),
            new_values={'mfa_enabled': True, 'recovery_codes_generated': 8},
            reason="MFA authenticator enabled after verified setup",
            client_ip=get_client_ip(request)
        )

        return Response({
            'success': True,
            'message': 'Authenticator application enabled successfully.',
            'recovery_codes': raw_recovery_codes
        }, status=status.HTTP_200_OK)

class MFAEnrollCancelView(APIView):
    permission_classes = [IsAuthenticated]

    @extend_schema(responses={200: dict})
    def post(self, request):
        profile = getattr(request.user, 'mfa_profile', None)
        if profile and profile.pending_secret:
            profile.clear_pending()
            profile.save(update_fields=['pending_secret', 'pending_created_at', 'updated_at'])

        return Response({
            'success': True,
            'message': 'Pending enrollment cancelled.'
        }, status=status.HTTP_200_OK)

class MFADisableView(APIView):
    permission_classes = [IsAuthenticated]

    @extend_schema(request=MFADisableSerializer, responses={200: dict, 400: dict})
    def post(self, request):
        serializer = MFADisableSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        code = serializer.validated_data.get('code')
        recovery_code = serializer.validated_data.get('recovery_code')

        profile = getattr(request.user, 'mfa_profile', None)
        if not profile or not profile.is_enabled:
            return Response({
                'success': False,
                'error': {
                    'code': 'MFA_NOT_ENABLED',
                    'message': 'Authenticator MFA is not enabled.'
                }
            }, status=status.HTTP_400_BAD_REQUEST)

        verified = False
        if recovery_code:
            unused_codes = MFARecoveryCode.objects.filter(user=request.user, is_used=False)
            for rc in unused_codes:
                if rc.verify_and_consume(recovery_code):
                    verified = True
                    break
        elif code:
            secret = profile.get_secret()
            ok, _, _ = verify_totp_code(secret, code, last_used_step=0)
            if ok:
                verified = True

        if not verified:
            return Response({
                'success': False,
                'error': {
                    'code': 'INVALID_CONFIRMATION_CODE',
                    'message': 'Valid authenticator code or recovery code required to disable MFA.'
                }
            }, status=status.HTTP_400_BAD_REQUEST)

        profile.is_enabled = False
        profile.encrypted_secret = ""
        profile.clear_pending()
        profile.save()

        MFARecoveryCode.objects.filter(user=request.user).delete()

        AuditEntry.objects.create(
            actor=request.user,
            action_type='UPDATE',
            entity_name='UserMFA',
            entity_id=str(request.user.id),
            new_values={'mfa_enabled': False},
            reason="MFA disabled by user after verification",
            client_ip=get_client_ip(request)
        )

        return Response({
            'success': True,
            'message': 'Authenticator MFA has been disabled.'
        }, status=status.HTTP_200_OK)

class MFADevCodeView(APIView):
    authentication_classes = []
    permission_classes = [AllowAny]

    def post(self, request):
        if not is_dev_mfa_testing_active():
            return Response({
                'error': 'Development MFA Gateway is disabled in this environment.'
            }, status=status.HTTP_403_FORBIDDEN)

        email = request.data.get('email', '').strip().lower()
        pending = request.data.get('pending', False)
        user = User.objects.filter(email=email, is_active=True).first()
        if not user:
            return Response({'error': 'Synthetic user not found.'}, status=status.HTTP_404_NOT_FOUND)

        try:
            code = get_dev_totp_code(user, pending=pending)
            return Response({'success': True, 'email': email, 'code': code})
        except Exception as e:
            return Response({'error': str(e)}, status=status.HTTP_400_BAD_REQUEST)

