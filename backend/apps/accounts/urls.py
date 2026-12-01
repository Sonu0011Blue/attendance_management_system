from django.urls import path, include
from rest_framework.routers import DefaultRouter
from .views import (
    OTPRequestView,
    OTPVerifyView,
    CurrentUserView,
    LogoutView,
    LogoutAllView,
    UserViewSet,
    AuthenticatorLoginStartView,
    MFALoginVerifyView,
    MFAStatusView,
    MFAEnrollStartView,
    MFAEnrollConfirmView,
    MFAEnrollCancelView,
    MFADisableView,
    MFADevCodeView,
    UserProfileView,
    PasswordChangeRequestOTPView,
    PasswordChangeVerifyOTPView,
    PasswordChangeConfirmView,
    MFAReplaceStartView,
    MFARecoveryRequestOTPView,
    MFARecoveryVerifyOTPView,
    MFALoginRecoveryRequestView,
    MFALoginRecoveryVerifyView,
)

router = DefaultRouter()
router.register(r'users', UserViewSet, basename='user')

urlpatterns = [
    path('otp/request/', OTPRequestView.as_view(), name='otp-request'),
    path('otp/verify/', OTPVerifyView.as_view(), name='otp-verify'),
    path('me/', CurrentUserView.as_view(), name='current-user'),
    path('logout/', LogoutView.as_view(), name='logout'),
    path('logout-all/', LogoutAllView.as_view(), name='logout-all'),

    # Profile & Security Endpoints
    path('profile/', UserProfileView.as_view(), name='user-profile'),
    path('profile/password/request-otp/', PasswordChangeRequestOTPView.as_view(), name='password-request-otp'),
    path('profile/password/verify-otp/', PasswordChangeVerifyOTPView.as_view(), name='password-verify-otp'),
    path('profile/password/change/', PasswordChangeConfirmView.as_view(), name='password-change-confirm'),

    # Authenticator Sign-in Path (Password First Factor -> TOTP Second Factor)
    path('authenticator/start/', AuthenticatorLoginStartView.as_view(), name='authenticator-login-start'),
    path('authenticator/verify-credentials/', AuthenticatorLoginStartView.as_view(), name='authenticator-login-verify-credentials'),

    # Authenticator MFA Endpoints (RFC 6238 TOTP)
    path('mfa/verify/', MFALoginVerifyView.as_view(), name='mfa-login-verify'),
    path('mfa/status/', MFAStatusView.as_view(), name='mfa-status'),
    path('mfa/enroll/start/', MFAEnrollStartView.as_view(), name='mfa-enroll-start'),
    path('mfa/enroll/confirm/', MFAEnrollConfirmView.as_view(), name='mfa-enroll-confirm'),
    path('mfa/enroll/cancel/', MFAEnrollCancelView.as_view(), name='mfa-enroll-cancel'),
    path('mfa/replace/start/', MFAReplaceStartView.as_view(), name='mfa-replace-start'),
    path('mfa/recovery/request-otp/', MFARecoveryRequestOTPView.as_view(), name='mfa-recovery-request-otp'),
    path('mfa/recovery/verify-otp/', MFARecoveryVerifyOTPView.as_view(), name='mfa-recovery-verify-otp'),
    path('mfa/challenge/recovery/request/', MFALoginRecoveryRequestView.as_view(), name='mfa-challenge-recovery-request'),
    path('mfa/challenge/recovery/verify/', MFALoginRecoveryVerifyView.as_view(), name='mfa-challenge-recovery-verify'),
    path('mfa/disable/', MFADisableView.as_view(), name='mfa-disable'),
    path('mfa/dev-code/', MFADevCodeView.as_view(), name='mfa-dev-code'),

    path('', include(router.urls)),
]
