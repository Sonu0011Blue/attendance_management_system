from rest_framework import status, viewsets, serializers
from rest_framework.views import APIView
from rest_framework.response import Response
from rest_framework.permissions import AllowAny, IsAuthenticated
from drf_spectacular.utils import extend_schema, inline_serializer
from apps.common.permissions import IsAdminRole
from .models import User, UserToken
from .serializers import UserSerializer, OTPRequestSerializer, OTPVerifySerializer
from .services import get_auth_provider

from django.conf import settings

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
            user_data = UserSerializer(user).data
            resp = Response({
                'success': True,
                'token': token_or_err,
                'user': user_data
            }, status=status.HTTP_200_OK)

            # SEC-01: Set HttpOnly, Secure, SameSite session cookie
            # Supports modern browser SPA sessions protected against XSS token exfiltration
            resp.set_cookie(
                'ams_token',
                token_or_err,
                max_age=getattr(settings, 'AUTH_COOKIE_MAX_AGE', 60 * 60 * 24 * 30),
                httponly=True,
                secure=not settings.DEBUG,
                samesite='Lax',
                path='/'
            )
            from django.middleware.csrf import get_token
            get_token(request)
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
