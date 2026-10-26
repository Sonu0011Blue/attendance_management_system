from django.urls import path, include
from rest_framework.routers import DefaultRouter
from .views import (
    OTPRequestView,
    OTPVerifyView,
    CurrentUserView,
    LogoutView,
    UserViewSet,
    AuthenticatorLoginStartView,
    MFALoginVerifyView,
    MFAStatusView,
    MFAEnrollStartView,
    MFAEnrollConfirmView,
    MFAEnrollCancelView,
    MFADisableView,
    MFADevCodeView,
)

router = DefaultRouter()
router.register(r'users', UserViewSet, basename='user')

urlpatterns = [
    path('otp/request/', OTPRequestView.as_view(), name='otp-request'),
    path('otp/verify/', OTPVerifyView.as_view(), name='otp-verify'),
    path('me/', CurrentUserView.as_view(), name='current-user'),
    path('logout/', LogoutView.as_view(), name='logout'),

    # Authenticator Sign-in Path (Password First Factor -> TOTP Second Factor)
    path('authenticator/start/', AuthenticatorLoginStartView.as_view(), name='authenticator-login-start'),
    path('authenticator/verify-credentials/', AuthenticatorLoginStartView.as_view(), name='authenticator-login-verify-credentials'),

    # Authenticator MFA Endpoints (RFC 6238 TOTP)
    path('mfa/verify/', MFALoginVerifyView.as_view(), name='mfa-login-verify'),
    path('mfa/status/', MFAStatusView.as_view(), name='mfa-status'),
    path('mfa/enroll/start/', MFAEnrollStartView.as_view(), name='mfa-enroll-start'),
    path('mfa/enroll/confirm/', MFAEnrollConfirmView.as_view(), name='mfa-enroll-confirm'),
    path('mfa/enroll/cancel/', MFAEnrollCancelView.as_view(), name='mfa-enroll-cancel'),
    path('mfa/disable/', MFADisableView.as_view(), name='mfa-disable'),
    path('mfa/dev-code/', MFADevCodeView.as_view(), name='mfa-dev-code'),

    path('', include(router.urls)),
]
