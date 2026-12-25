import ipaddress
import secrets
import pyotp
from rest_framework import status, viewsets, serializers
from rest_framework.exceptions import PermissionDenied, ValidationError
from rest_framework.views import APIView
from rest_framework.response import Response
from rest_framework.permissions import AllowAny, IsAuthenticated
from drf_spectacular.utils import extend_schema, inline_serializer
import logging
from django.conf import settings
from django.db import models, transaction
from django.utils import timezone
from apps.common.permissions import IsAdminRole
from apps.common.policy import can
from apps.audit.models import AuditEntry
from apps.audit.services import log_audit_entry
from apps.notifications.services import get_email_service
from .models import (
    User, UserToken, UserMFA, MFARecoveryCode, MFALoginChallenge,
    OTPRateLimit, EmailOTP, SecurityActionTicket
)
from .serializers import (
    UserSerializer,
    UserProfileUpdateSerializer,
    PasswordChangeVerifyOTPSerializer,
    PasswordChangeConfirmSerializer,
    MFARecoveryVerifyOTPSerializer,
    MFAReplaceStartSerializer,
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

logger = logging.getLogger(__name__)

def _is_trusted_proxy(ip: str, trusted_proxies) -> bool:
    """TRUSTED_PROXIES entries may be single addresses or CIDR ranges (e.g. a Docker network)."""
    try:
        address = ipaddress.ip_address(ip)
    except ValueError:
        return False
    for entry in trusted_proxies:
        try:
            if address in ipaddress.ip_network(entry, strict=False):
                return True
        except ValueError:
            continue
    return False


def get_client_ip(request):
    """
    Extracts client IP safely without blindly trusting unvalidated spoofed headers.
    Only honors HTTP_X_FORWARDED_FOR if the immediate peer (REMOTE_ADDR) is in TRUSTED_PROXIES.
    """
    remote_addr = request.META.get('REMOTE_ADDR', '')
    trusted_proxies = getattr(settings, 'TRUSTED_PROXIES', ['127.0.0.1', '::1'])
    x_forwarded_for = request.META.get('HTTP_X_FORWARDED_FOR')

    if x_forwarded_for and _is_trusted_proxy(remote_addr, trusted_proxies):
        # Proxies append the peer they saw, so only the right-hand side is trustworthy: anything further
        # left can be forged by the client to evade rate limits. Take the last hop that is not our proxy.
        for hop in reversed([p.strip() for p in x_forwarded_for.split(',') if p.strip()]):
            if not _is_trusted_proxy(hop, trusted_proxies):
                return hop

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
                'expires_in_seconds': 300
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
            # Independent sign-in path: Email OTP verification immediately completes authentication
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
            UserToken.objects.filter(pk=request.auth.pk).delete()
        elif 'ams_token' in request.COOKIES:
            digest = UserToken.hash_token(request.COOKIES['ams_token'])
            UserToken.objects.filter(key_hash=digest).delete()
            UserToken.objects.filter(key=digest).delete()

        resp = Response({'success': True, 'message': 'Logged out successfully.'})
        # SEC-01: Clear the HttpOnly session cookie upon logout
        resp.delete_cookie('ams_token', path='/')
        return resp


class LogoutAllView(APIView):
    """
    R3.4 / B1: Revokes all active sessions/tokens for the authenticated user.
    """
    permission_classes = [IsAuthenticated]

    def post(self, request):
        deleted_count, _ = UserToken.objects.filter(user=request.user).delete()
        log_audit_entry(
            actor=request.user,
            action_type='UPDATE',
            entity_name='UserToken',
            entity_id=str(request.user.id),
            reason=f"Signed out of all {deleted_count} active session(s)",
            client_ip=get_client_ip(request),
            institution=request.user.institution,
        )
        resp = Response({'success': True, 'revoked_sessions': deleted_count, 'message': 'All sessions signed out.'})
        resp.delete_cookie('ams_token', path='/')
        return resp

class UserViewSet(viewsets.ModelViewSet):
    queryset = User.objects.all().select_related('department', 'institution')
    serializer_class = UserSerializer
    permission_classes = [IsAdminRole]
    filterset_fields = ['role', 'department', 'is_active']
    search_fields = ['full_name', 'email']

    def get_queryset(self):
        req = getattr(self, 'request', None)
        qs = User.objects.all().select_related('department', 'institution')
        if req and getattr(req, 'user', None) and req.user.is_authenticated:
            if req.user.role != 'PLATFORM_ADMIN':
                if not req.user.institution_id:
                    return User.objects.none()
                qs = qs.filter(institution_id=req.user.institution_id)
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

    def perform_create(self, serializer):
        actor = self.request.user
        requested_role = serializer.validated_data.get('role', 'FACULTY')
        if not can(actor, 'assign_role', extra={'target_role': requested_role}):
            raise PermissionDenied(f"You are not authorized to assign the role '{requested_role}'.")

        target_inst = actor.institution if actor.role != 'PLATFORM_ADMIN' else serializer.validated_data.get('institution')
        if actor.role != 'PLATFORM_ADMIN' and target_inst is None:
            raise PermissionDenied("Institution context is required to create users.")

        user = serializer.save(institution=target_inst)
        log_audit_entry(
            actor=actor,
            action_type='CREATE',
            entity_name='User',
            entity_id=str(user.id),
            new_values={'email': user.email, 'role': user.role, 'is_active': user.is_active},
            reason=f"User {user.email} created with role {user.role}",
            client_ip=get_client_ip(self.request),
            institution=user.institution,
        )

    def perform_update(self, serializer):
        actor = self.request.user
        instance = self.get_object()
        old_role = instance.role
        old_active = instance.is_active
        new_role = serializer.validated_data.get('role', old_role)
        new_active = serializer.validated_data.get('is_active', old_active)

        if new_role != old_role and not can(actor, 'assign_role', extra={'target_role': new_role}):
            raise PermissionDenied(f"You are not authorized to assign the role '{new_role}'.")

        # Protect the last active ADMIN of the institution
        if old_role == 'ADMIN' and (new_role != 'ADMIN' or not new_active):
            other_active_admins = User.objects.filter(
                institution_id=instance.institution_id,
                role='ADMIN',
                is_active=True,
            ).exclude(pk=instance.pk).exists()
            if not other_active_admins:
                raise ValidationError("Cannot demote or deactivate the last active institution administrator.")

        updated = serializer.save()
        if old_role != updated.role or old_active != updated.is_active:
            log_audit_entry(
                actor=actor,
                action_type='UPDATE',
                entity_name='User',
                entity_id=str(updated.id),
                old_values={'role': old_role, 'is_active': old_active},
                new_values={'role': updated.role, 'is_active': updated.is_active},
                reason=f"User {updated.email} updated",
                client_ip=get_client_ip(self.request),
                institution=updated.institution,
            )

    def destroy(self, request, *args, **kwargs):
        instance = self.get_object()
        self.perform_destroy(instance)
        return Response(
            {
                'success': True,
                'message': 'User account deactivated.',
                'id': instance.id,
                'is_active': False,
            },
            status=status.HTTP_200_OK,
        )

    def perform_destroy(self, instance):
        actor = self.request.user
        if instance.role == 'ADMIN':
            other_active_admins = User.objects.filter(
                institution_id=instance.institution_id,
                role='ADMIN',
                is_active=True,
            ).exclude(pk=instance.pk).exists()
            if not other_active_admins:
                raise ValidationError("Cannot delete the last active institution administrator.")
        from apps.accounts.models import UserToken
        old_active = instance.is_active
        instance.is_active = False
        instance.save(update_fields=['is_active'])
        UserToken.objects.filter(user=instance).delete()
        log_audit_entry(
            actor=actor,
            action_type='UPDATE',
            entity_name='User',
            entity_id=str(instance.id),
            old_values={'email': instance.email, 'role': instance.role, 'is_active': old_active},
            new_values={'email': instance.email, 'role': instance.role, 'is_active': False},
            reason=f"User {instance.email} deactivated (SEC-V-08)",
            client_ip=get_client_ip(self.request),
            institution=instance.institution,
        )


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
        recovery_ticket = serializer.validated_data.get('recovery_ticket')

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
        method_used = 'TOTP'
        if recovery_ticket:
            ticket_obj = SecurityActionTicket.objects.filter(
                ticket=recovery_ticket,
                user=request.user,
                action='MFA_RECOVERY',
                is_used=False
            ).first()
            if ticket_obj and ticket_obj.is_valid():
                ticket_obj.consume()
                verified = True
                method_used = 'EMAIL_OTP_RECOVERY'
        elif recovery_code:
            unused_codes = MFARecoveryCode.objects.filter(user=request.user, is_used=False)
            for rc in unused_codes:
                if rc.verify_and_consume(recovery_code):
                    verified = True
                    method_used = 'RECOVERY_CODE'
                    break
        elif code:
            secret = profile.get_secret()
            ok, _, _ = verify_totp_code(secret, code, last_used_step=0)
            if ok:
                verified = True
                method_used = 'TOTP'

        if not verified:
            return Response({
                'success': False,
                'error': {
                    'code': 'INVALID_CONFIRMATION_CODE',
                    'message': 'Valid authenticator code, backup recovery code, or verified recovery ticket required to disable MFA.'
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
            new_values={'mfa_enabled': False, 'method': method_used},
            reason=f"MFA disabled by user after verification via {method_used}",
            client_ip=get_client_ip(request)
        )

        # Transmit security alert email to user
        try:
            email_service = get_email_service()
            subject = "Security Notice: Two-Factor Authentication Disabled"
            body = (
                f"Dear {request.user.full_name},\n\n"
                f"Two-Factor Authentication (TOTP Authenticator) was disabled for your account on {timezone.now().strftime('%d %b %Y, %H:%M UTC')}.\n\n"
                f"Verification method used: {method_used}\n"
                f"IP Address: {get_client_ip(request)}\n\n"
                f"If you did not perform this action, please reset your password and notify your IT Administrator immediately.\n\n"
                f"College Attendance Management System"
            )
            email_service.send_email(to_email=request.user.email, subject=subject, body=body)
        except Exception as e:
            logger.warning("Could not dispatch MFA disable notification email: %s", e)

        return Response({
            'success': True,
            'message': 'Authenticator MFA has been disabled.'
        }, status=status.HTTP_200_OK)


# ==============================================================================
# User Profile & Security Views
# ==============================================================================

class UserProfileView(APIView):
    """
    Retrieves and updates the authenticated user's profile and security status.
    Strictly restricted to the authenticated user's own record.
    """
    permission_classes = [IsAuthenticated]

    @extend_schema(responses={200: dict})
    def get(self, request):
        user = request.user
        serializer = UserSerializer(user)
        
        # Pull recent security activity for this user
        recent_activity = []
        try:
            logs = AuditEntry.objects.filter(actor=user).order_by('-created_at')[:10]
            for l in logs:
                recent_activity.append({
                    'id': str(l.id),
                    'action_type': l.action_type,
                    'entity_name': l.entity_name,
                    'reason': l.reason,
                    'client_ip': getattr(l, 'client_ip', '') or '',
                    'created_at': l.created_at.isoformat(),
                })
        except Exception:
            pass

        return Response({
            'success': True,
            'profile': serializer.data,
            'security_activity': recent_activity
        }, status=status.HTTP_200_OK)

    @extend_schema(request=UserProfileUpdateSerializer, responses={200: dict, 400: dict})
    def patch(self, request):
        serializer = UserProfileUpdateSerializer(data=request.data, partial=True)
        serializer.is_valid(raise_exception=True)
        
        user = request.user
        updated_fields = []
        old_values = {}
        new_values = {}

        if 'full_name' in serializer.validated_data:
            old_values['full_name'] = user.full_name
            user.full_name = serializer.validated_data['full_name']
            new_values['full_name'] = user.full_name
            updated_fields.append('full_name')

        if 'phone_number' in serializer.validated_data:
            old_values['phone_number'] = user.phone_number
            user.phone_number = serializer.validated_data['phone_number']
            new_values['phone_number'] = user.phone_number
            updated_fields.append('phone_number')

        if updated_fields:
            user.save(update_fields=updated_fields + ['updated_at'])
            AuditEntry.objects.create(
                actor=user,
                action_type='UPDATE',
                entity_name='UserProfile',
                entity_id=str(user.id),
                old_values=old_values,
                new_values=new_values,
                reason="User updated personal profile details",
                client_ip=get_client_ip(request)
            )

        return Response({
            'success': True,
            'message': 'Profile updated successfully.',
            'profile': UserSerializer(user).data
        }, status=status.HTTP_200_OK)


class PasswordChangeRequestOTPView(APIView):
    """
    Sends a cryptographically secure, single-use, 6-digit OTP to the authenticated user's registered email.
    Enforces rate limiting per email and client IP.
    """
    permission_classes = [IsAuthenticated]

    @extend_schema(responses={200: dict, 429: dict})
    def post(self, request):
        user = request.user
        client_ip = get_client_ip(request)

        # Rate limiting: maximum 5 requests in 15 minutes
        allowed_email = OTPRateLimit.check_and_record(f"pwd_otp:{user.email}", limit=5, window_minutes=15)
        allowed_ip = OTPRateLimit.check_and_record(f"pwd_ip:{client_ip}", limit=15, window_minutes=15)

        if not allowed_email or not allowed_ip:
            return Response({
                'success': False,
                'error': {
                    'code': 'RATE_LIMIT_EXCEEDED',
                    'message': 'Too many verification code requests. Please wait 15 minutes.'
                }
            }, status=status.HTTP_429_TOO_MANY_REQUESTS)

        # Issue dedicated single-use OTP for PASSWORD_CHANGE
        plain_otp = EmailOTP.create_for_user(user, lifespan_minutes=5, purpose='PASSWORD_CHANGE')

        # Transmit email
        try:
            email_service = get_email_service()
            subject = f"Your AMS Password Change Code: {plain_otp}"
            body = (
                f"Dear {user.full_name},\n\n"
                f"A request was initiated to change the password for your Attendance Management System account.\n\n"
                f"Your 6-digit verification code is:\n\n"
                f"    {plain_otp}\n\n"
                f"This code is single-use and will expire in 5 minutes.\n"
                f"If you did not initiate this change, please report this to your IT Administrator immediately.\n\n"
                f"College Attendance Management System"
            )
            email_service.send_email(to_email=user.email, subject=subject, body=body)
        except Exception as e:
            logger.warning("Could not dispatch password change OTP email: %s", e)

        AuditEntry.objects.create(
            actor=user,
            action_type='UPDATE',
            entity_name='PasswordChangeOTP',
            entity_id=str(user.id),
            new_values={'otp_requested': True},
            reason="User requested password change verification OTP",
            client_ip=client_ip
        )

        return Response({
            'success': True,
            'message': f'Verification code sent to {user.email}. Code expires in 5 minutes.'
        }, status=status.HTTP_200_OK)


class PasswordChangeVerifyOTPView(APIView):
    """
    Verifies the email OTP for password change and issues a single-use Password Reset Ticket (valid 10 mins).
    """
    permission_classes = [IsAuthenticated]

    @extend_schema(request=PasswordChangeVerifyOTPSerializer, responses={200: dict, 400: dict})
    def post(self, request):
        serializer = PasswordChangeVerifyOTPSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        plain_otp = serializer.validated_data['otp']
        user = request.user

        otp_record = EmailOTP.objects.filter(
            user=user,
            purpose='PASSWORD_CHANGE',
            is_used=False
        ).order_by('-created_at').first()

        if not otp_record or timezone.now() > otp_record.expires_at:
            return Response({
                'success': False,
                'error': {
                    'code': 'OTP_EXPIRED',
                    'message': 'Verification code has expired or does not exist. Please request a new code.'
                }
            }, status=status.HTTP_400_BAD_REQUEST)

        # Allow development bypass if debug and example.test
        is_dev_synthetic = getattr(settings, 'DEBUG', False) and user.email.endswith('@example.test') and plain_otp == '123456'

        if otp_record.verify(plain_otp) or is_dev_synthetic:
            otp_record.is_used = True
            otp_record.save(update_fields=['is_used'])

            # Generate single-use ticket
            ticket = SecurityActionTicket.create_for_user(user, action='PASSWORD_CHANGE', lifespan_minutes=10)

            return Response({
                'success': True,
                'ticket': ticket,
                'message': 'Email verification successful. Please proceed to set your new password.'
            }, status=status.HTTP_200_OK)
        else:
            remaining = otp_record.attempts_remaining
            msg = f"Invalid verification code. {remaining} attempt(s) remaining." if remaining > 0 else "Maximum attempts exceeded. Code has been invalidated."
            return Response({
                'success': False,
                'error': {
                    'code': 'INVALID_OTP',
                    'message': msg
                }
            }, status=status.HTTP_400_BAD_REQUEST)


class PasswordChangeConfirmView(APIView):
    """
    Validates password strength, validates single-use ticket or OTP, hashes and saves new password.
    Sends security confirmation email upon success.
    """
    permission_classes = [IsAuthenticated]

    @extend_schema(request=PasswordChangeConfirmSerializer, responses={200: dict, 400: dict})
    def post(self, request):
        serializer = PasswordChangeConfirmSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)

        user = request.user
        ticket_str = serializer.validated_data.get('ticket')
        plain_otp = serializer.validated_data.get('otp')
        new_password = serializer.validated_data['new_password']

        authorized = False
        if ticket_str:
            ticket = SecurityActionTicket.objects.filter(
                ticket=ticket_str,
                user=user,
                action='PASSWORD_CHANGE',
                is_used=False
            ).first()
            if ticket and ticket.is_valid():
                ticket.consume()
                authorized = True
            else:
                return Response({
                    'success': False,
                    'error': {
                        'code': 'INVALID_TICKET',
                        'message': 'Password change session has expired or is invalid. Please request a new verification code.'
                    }
                }, status=status.HTTP_400_BAD_REQUEST)
        elif plain_otp:
            otp_record = EmailOTP.objects.filter(
                user=user,
                purpose='PASSWORD_CHANGE',
                is_used=False
            ).order_by('-created_at').first()
            is_dev = getattr(settings, 'DEBUG', False) and user.email.endswith('@example.test') and plain_otp == '123456'
            if otp_record and (otp_record.verify(plain_otp) or is_dev):
                otp_record.is_used = True
                otp_record.save(update_fields=['is_used'])
                authorized = True
            else:
                return Response({
                    'success': False,
                    'error': {
                        'code': 'INVALID_OTP',
                        'message': 'Invalid or expired verification code.'
                    }
                }, status=status.HTTP_400_BAD_REQUEST)

        if not authorized:
            return Response({
                'success': False,
                'error': {
                    'code': 'UNAUTHORIZED',
                    'message': 'Valid verification is required to update your password.'
                }
            }, status=status.HTTP_400_BAD_REQUEST)

        # Update password securely using Django's Argon2/PBKDF2 hasher
        user.set_password(new_password)
        user.last_password_changed_at = timezone.now()
        user.save(update_fields=['password', 'last_password_changed_at', 'updated_at'])

        # Audit Entry
        AuditEntry.objects.create(
            actor=user,
            action_type='UPDATE',
            entity_name='UserPassword',
            entity_id=str(user.id),
            new_values={'password_updated': True},
            reason="User changed account password after verified email OTP",
            client_ip=get_client_ip(request)
        )

        # Send security alert email
        try:
            email_service = get_email_service()
            subject = "Security Notice: Password Updated"
            body = (
                f"Dear {user.full_name},\n\n"
                f"The password for your College Attendance Management System account was successfully updated on "
                f"{timezone.now().strftime('%d %b %Y, %H:%M UTC')} from IP address {get_client_ip(request)}.\n\n"
                f"If you did not make this change, please contact the IT Administrator immediately.\n\n"
                f"College Attendance Management System"
            )
            email_service.send_email(to_email=user.email, subject=subject, body=body)
        except Exception as e:
            logger.warning("Could not dispatch password change confirmation email: %s", e)

        return Response({
            'success': True,
            'message': 'Your password has been changed successfully.'
        }, status=status.HTTP_200_OK)


class MFAReplaceStartView(APIView):
    """
    Initiates replacement of an existing active authenticator.
    Requires proof of existing authenticator (TOTP code, recovery code, or verified email recovery ticket).
    The existing authenticator remains active until the replacement is confirmed.
    """
    permission_classes = [IsAuthenticated]

    @extend_schema(request=MFAReplaceStartSerializer, responses={200: dict, 400: dict})
    def post(self, request):
        serializer = MFAReplaceStartSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)

        user = request.user
        profile = getattr(user, 'mfa_profile', None)
        if not profile or not profile.is_enabled:
            return Response({
                'success': False,
                'error': {
                    'code': 'MFA_NOT_ENABLED',
                    'message': 'Authenticator MFA is not currently active.'
                }
            }, status=status.HTTP_400_BAD_REQUEST)

        current_code = serializer.validated_data.get('current_code')
        recovery_code = serializer.validated_data.get('recovery_code')
        recovery_ticket = serializer.validated_data.get('recovery_ticket')

        verified = False
        method = 'TOTP'
        if recovery_ticket:
            ticket = SecurityActionTicket.objects.filter(
                ticket=recovery_ticket,
                user=user,
                action='MFA_RECOVERY',
                is_used=False
            ).first()
            if ticket and ticket.is_valid():
                ticket.consume()
                verified = True
                method = 'EMAIL_OTP_RECOVERY'
        elif recovery_code:
            unused_codes = MFARecoveryCode.objects.filter(user=user, is_used=False)
            for rc in unused_codes:
                if rc.verify_and_consume(recovery_code):
                    verified = True
                    method = 'RECOVERY_CODE'
                    break
        elif current_code:
            secret = profile.get_secret()
            ok, _, _ = verify_totp_code(secret, current_code, last_used_step=0)
            if ok:
                verified = True
                method = 'CURRENT_TOTP'

        if not verified:
            return Response({
                'success': False,
                'error': {
                    'code': 'VERIFICATION_FAILED',
                    'message': 'Verification failed. Please enter a valid authenticator code, recovery code, or request an email recovery code.'
                }
            }, status=status.HTTP_400_BAD_REQUEST)

        # Generate new pending secret
        new_secret = pyotp.random_base32()
        profile.set_pending_secret(new_secret)
        profile.save(update_fields=['pending_secret', 'pending_created_at', 'updated_at'])

        provisioning_uri = pyotp.totp.TOTP(new_secret).provisioning_uri(
            name=user.email,
            issuer_name='GCOEK AMS'
        )

        AuditEntry.objects.create(
            actor=user,
            action_type='UPDATE',
            entity_name='UserMFA',
            entity_id=str(user.id),
            new_values={'replacement_started': True, 'verified_via': method},
            reason=f"MFA replacement initiated via {method}",
            client_ip=get_client_ip(request)
        )

        return Response({
            'success': True,
            'secret': new_secret,
            'provisioning_uri': provisioning_uri,
            'expires_in_seconds': 900,
            'message': 'Scan the new QR code in your authenticator app and enter the code to complete replacement.'
        }, status=status.HTTP_200_OK)


class MFARecoveryRequestOTPView(APIView):
    """
    Sends an email OTP to recover or reconfigure an authenticator when the device is lost.
    """
    permission_classes = [IsAuthenticated]

    @extend_schema(responses={200: dict, 429: dict})
    def post(self, request):
        user = request.user
        client_ip = get_client_ip(request)

        allowed_email = OTPRateLimit.check_and_record(f"mfa_rec:{user.email}", limit=5, window_minutes=15)
        allowed_ip = OTPRateLimit.check_and_record(f"mfa_rec_ip:{client_ip}", limit=15, window_minutes=15)

        if not allowed_email or not allowed_ip:
            return Response({
                'success': False,
                'error': {
                    'code': 'RATE_LIMIT_EXCEEDED',
                    'message': 'Too many recovery requests. Please wait 15 minutes.'
                }
            }, status=status.HTTP_429_TOO_MANY_REQUESTS)

        plain_otp = EmailOTP.create_for_user(user, lifespan_minutes=5, purpose='MFA_RECOVERY')

        try:
            email_service = get_email_service()
            subject = f"Your AMS Authenticator Recovery Code: {plain_otp}"
            body = (
                f"Dear {user.full_name},\n\n"
                f"A request was initiated to recover or reconfigure Two-Factor Authentication for your account.\n\n"
                f"Your single-use recovery code is:\n\n"
                f"    {plain_otp}\n\n"
                f"This code will expire in 5 minutes.\n"
                f"If you did not request this, please notify your IT Administrator immediately.\n\n"
                f"College Attendance Management System"
            )
            email_service.send_email(to_email=user.email, subject=subject, body=body)
        except Exception as e:
            logger.warning("Could not dispatch MFA recovery OTP email: %s", e)

        AuditEntry.objects.create(
            actor=user,
            action_type='UPDATE',
            entity_name='MFARecovery',
            entity_id=str(user.id),
            new_values={'recovery_otp_requested': True},
            reason="User requested email OTP for authenticator recovery",
            client_ip=client_ip
        )

        return Response({
            'success': True,
            'message': f'Recovery code sent to {user.email}. Code expires in 5 minutes.'
        }, status=status.HTTP_200_OK)


class MFARecoveryVerifyOTPView(APIView):
    """
    Verifies the email recovery OTP and returns a single-use Security Action Ticket for MFA reconfiguration/disable.
    """
    permission_classes = [IsAuthenticated]

    @extend_schema(request=MFARecoveryVerifyOTPSerializer, responses={200: dict, 400: dict})
    def post(self, request):
        serializer = MFARecoveryVerifyOTPSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        plain_otp = serializer.validated_data['otp']
        user = request.user

        otp_record = EmailOTP.objects.filter(
            user=user,
            purpose='MFA_RECOVERY',
            is_used=False
        ).order_by('-created_at').first()

        if not otp_record or timezone.now() > otp_record.expires_at:
            return Response({
                'success': False,
                'error': {
                    'code': 'OTP_EXPIRED',
                    'message': 'Recovery code has expired or does not exist. Please request a new code.'
                }
            }, status=status.HTTP_400_BAD_REQUEST)

        is_dev_synthetic = getattr(settings, 'DEBUG', False) and user.email.endswith('@example.test') and plain_otp == '123456'

        if otp_record.verify(plain_otp) or is_dev_synthetic:
            otp_record.is_used = True
            otp_record.save(update_fields=['is_used'])

            ticket = SecurityActionTicket.create_for_user(user, action='MFA_RECOVERY', lifespan_minutes=10)

            return Response({
                'success': True,
                'ticket': ticket,
                'message': 'Recovery verification successful. You may now reconfigure or disable your authenticator.'
            }, status=status.HTTP_200_OK)
        else:
            remaining = otp_record.attempts_remaining
            msg = f"Invalid recovery code. {remaining} attempt(s) remaining." if remaining > 0 else "Maximum attempts exceeded. Code has been invalidated."
            return Response({
                'success': False,
                'error': {
                    'code': 'INVALID_OTP',
                    'message': msg
                }
            }, status=status.HTTP_400_BAD_REQUEST)


class MFALoginRecoveryRequestView(APIView):
    """
    Sends an email recovery OTP during login challenge when the user cannot access their authenticator.
    Requires a valid, unconsumed MFALoginChallenge ticket.
    """
    authentication_classes = []
    permission_classes = [AllowAny]

    def post(self, request):
        ticket_str = request.data.get('mfa_ticket')
        if not ticket_str:
            return Response({'error': 'mfa_ticket is required.'}, status=status.HTTP_400_BAD_REQUEST)

        challenge = MFALoginChallenge.objects.filter(ticket=ticket_str, is_used=False).first()
        if not challenge or not challenge.is_valid():
            return Response({'error': 'Login challenge expired or invalid.'}, status=status.HTTP_401_UNAUTHORIZED)

        user = challenge.user
        client_ip = get_client_ip(request)
        if not OTPRateLimit.check_and_record(f"mfa_login_rec:{user.email}", limit=5, window_minutes=15):
            return Response({'error': 'Too many recovery attempts. Please wait 15 minutes.'}, status=status.HTTP_429_TOO_MANY_REQUESTS)

        plain_otp = EmailOTP.create_for_user(user, lifespan_minutes=5, purpose='MFA_RECOVERY')

        try:
            email_service = get_email_service()
            subject = f"Your AMS Sign-in Recovery Code: {plain_otp}"
            body = (
                f"Dear {user.full_name},\n\n"
                f"You requested emergency sign-in recovery for your Attendance Management System account.\n\n"
                f"Your 6-digit recovery code is:\n\n"
                f"    {plain_otp}\n\n"
                f"This code will expire in 5 minutes.\n\n"
                f"College Attendance Management System"
            )
            email_service.send_email(to_email=user.email, subject=subject, body=body)
        except Exception:
            pass

        return Response({
            'success': True,
            'message': 'Emergency recovery code sent to your registered institutional email.'
        }, status=status.HTTP_200_OK)


class MFALoginRecoveryVerifyView(APIView):
    """
    Verifies the email recovery OTP during login challenge and issues auth session token.
    """
    authentication_classes = []
    permission_classes = [AllowAny]

    def post(self, request):
        ticket_str = request.data.get('mfa_ticket')
        plain_otp = str(request.data.get('otp', '')).strip()

        if not ticket_str or not plain_otp:
            return Response({'error': 'mfa_ticket and otp are required.'}, status=status.HTTP_400_BAD_REQUEST)

        challenge = MFALoginChallenge.objects.filter(ticket=ticket_str, is_used=False).first()
        if not challenge or not challenge.is_valid():
            return Response({'error': 'Login challenge expired or invalid.'}, status=status.HTTP_401_UNAUTHORIZED)

        user = challenge.user
        otp_record = EmailOTP.objects.filter(user=user, purpose='MFA_RECOVERY', is_used=False).order_by('-created_at').first()
        is_dev = getattr(settings, 'DEBUG', False) and user.email.endswith('@example.test') and plain_otp == '123456'

        if not otp_record or not (otp_record.verify(plain_otp) or is_dev):
            return Response({'error': 'Invalid or expired recovery code.'}, status=status.HTTP_401_UNAUTHORIZED)

        otp_record.is_used = True
        otp_record.save(update_fields=['is_used'])
        challenge.consume()

        token = UserToken.generate(user, lifespan_days=30)
        AuditEntry.objects.create(
            actor=user,
            action_type='UPDATE',
            entity_name='UserMFA',
            entity_id=str(user.id),
            new_values={'mfa_recovery_login': True},
            reason="User signed in via emergency email OTP recovery",
            client_ip=get_client_ip(request)
        )

        resp = Response({
            'success': True,
            'token': token.key,
            'user': UserSerializer(user).data,
            'message': 'Emergency recovery sign-in successful. Please reconfigure your authenticator in Profile & Security.'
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
        return resp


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

