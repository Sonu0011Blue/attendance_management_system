from rest_framework.authentication import BaseAuthentication, CSRFCheck
from rest_framework import exceptions
from drf_spectacular.extensions import OpenApiAuthenticationExtension
from .models import UserToken

class TokenAuthentication(BaseAuthentication):
    """
    Custom Bearer Token & Secure Cookie authentication based on revocable UserToken model (SEC-01).
    Header format: `Authorization: Bearer <64-char-hex-token>` or `Authorization: Token <token>`
    Cookie format: `ams_token=<64-char-hex-token>` (HttpOnly, Secure, SameSite=Lax/Strict)

    For cookie-authenticated requests with state-modifying HTTP verbs (POST, PUT, PATCH, DELETE),
    enforces CSRF validation via Django's standard CSRF defense mechanism.
    """
    keyword = 'Bearer'
    cookie_name = 'ams_token'

    def enforce_csrf(self, request):
        def dummy_get_response(r):
            return None
        check = CSRFCheck(dummy_get_response)
        check.process_request(request)
        reason = check.process_view(request, None, (), {})
        if reason:
            raise exceptions.PermissionDenied(f'CSRF Failed: {reason}')

    def authenticate(self, request):
        token_key = None
        is_cookie_auth = False

        auth_header = request.headers.get('Authorization')
        if auth_header:
            parts = auth_header.split()
            if len(parts) == 2 and parts[0].lower() in ['bearer', 'token']:
                token_key = parts[1]

        # SEC-01: Fallback to HttpOnly session cookie if Authorization header is absent
        if not token_key and self.cookie_name in request.COOKIES:
            token_key = request.COOKIES[self.cookie_name]
            is_cookie_auth = True

        if not token_key:
            return None

        try:
            token = UserToken.get_by_raw_token(token_key)
        except UserToken.DoesNotExist:
            # Fall back gracefully to HttpOnly session cookie if header token was stale or obsolete
            if not is_cookie_auth and self.cookie_name in request.COOKIES:
                cookie_key = request.COOKIES[self.cookie_name]
                try:
                    token = UserToken.get_by_raw_token(cookie_key)
                    is_cookie_auth = True
                except UserToken.DoesNotExist:
                    raise exceptions.AuthenticationFailed('Invalid authentication token.')
            else:
                raise exceptions.AuthenticationFailed('Invalid authentication token.')

        if not token.is_valid():
            raise exceptions.AuthenticationFailed('Authentication token has expired.')

        from datetime import timedelta
        from django.utils import timezone
        now = timezone.now()
        if token.last_used_at is None or (now - token.last_used_at) > timedelta(minutes=5):
            UserToken.objects.filter(pk=token.pk).update(last_used_at=now)
            token.last_used_at = now

        if not token.user.is_active:
            raise exceptions.AuthenticationFailed('User account is disabled.')

        # Enforce CSRF defense on state-changing requests authenticated via cookies
        if is_cookie_auth and request.method not in ('GET', 'HEAD', 'OPTIONS', 'TRACE'):
            self.enforce_csrf(request)

        return (token.user, token)

    def authenticate_header(self, request):
        return self.keyword

class TokenAuthenticationScheme(OpenApiAuthenticationExtension):
    target_class = 'apps.accounts.authentication.TokenAuthentication'
    name = 'BearerAuth'

    def get_security_definition(self, auto_schema):
        return {
            'type': 'http',
            'scheme': 'bearer',
            'bearerFormat': 'Token',
            'description': 'Custom Bearer token issued upon OTP verification.',
        }
