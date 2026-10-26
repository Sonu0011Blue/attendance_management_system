import os
import logging
from abc import ABC, abstractmethod
from typing import Tuple, Optional
from django.conf import settings
from django.core.exceptions import ValidationError
from django.core.validators import validate_email
from .models import User, EmailOTP, UserToken, OTPRateLimit
from apps.notifications.services import get_email_service

logger = logging.getLogger(__name__)

class BaseAuthProvider(ABC):
    @abstractmethod
    def request_challenge(self, identifier: str, client_ip: str) -> Tuple[bool, str]:
        pass

    @abstractmethod
    def verify_challenge(self, identifier: str, challenge: str) -> Tuple[bool, Optional[User], Optional[str]]:
        pass

class EmailOTPAuthProvider(BaseAuthProvider):
    def request_challenge(self, identifier: str, client_ip: str) -> Tuple[bool, str]:
        email = identifier.strip().lower()
        try:
            validate_email(email)
        except ValidationError:
            return False, "Invalid email address format."

        # Check rate limiting per email and per client IP (RULE-AUTH-001)
        email_limit = 100 if settings.DEBUG else 3
        ip_limit = 100 if settings.DEBUG else 10
        if not OTPRateLimit.check_and_record(email, limit=email_limit, window_minutes=15):
            return False, "Too many OTP requests for this email. Please wait 15 minutes."
        if client_ip and not OTPRateLimit.check_and_record(f"ip:{client_ip}", limit=ip_limit, window_minutes=15):
            return False, "Too many requests from your IP address. Please wait."

        try:
            user = User.objects.get(email=email, is_active=True)
        except User.DoesNotExist:
            # For security, do not expose whether user exists, but report success
            logger.info("OTP requested for unregistered/inactive email: %s", email)
            return True, "If this email is registered, a one-time password has been sent."

        # Generate OTP
        plain_otp = EmailOTP.create_for_user(user, lifespan_minutes=10)

        # Transmit OTP via Email Service
        email_service = get_email_service()
        subject = f"Your AMS Login Code: {plain_otp}"
        body = (
            f"Dear {user.full_name},\n\n"
            f"Your one-time authentication code for the College Attendance Management System is:\n\n"
            f"    {plain_otp}\n\n"
            f"This code is single-use and will expire in exactly 10 minutes.\n"
            f"If you did not initiate this login request, please contact the IT Administrator immediately.\n\n"
            f"College Attendance Management Cell"
        )
        email_service.send_email(to_email=user.email, subject=subject, body=body)

        return True, "One-Time Password has been transmitted to your verified institutional email."

    def verify_challenge(self, identifier: str, challenge: str) -> Tuple[bool, Optional[User], Optional[str]]:
        email = identifier.strip().lower()
        plain_otp = challenge.strip()

        try:
            user = User.objects.get(email=email, is_active=True)
        except User.DoesNotExist:
            return False, None, "Invalid email or authentication code."

        # Find latest active OTP
        latest_otp = EmailOTP.objects.filter(user=user, is_used=False).order_by('-created_at').first()
        if not latest_otp:
            return False, None, "No active login code found. Please request a new one."

        # Allow development testing OTP for synthetic demo accounts only (strictly guarded by DEBUG)
        is_dev_synthetic = getattr(settings, 'DEBUG', False) and email.endswith('@example.test') and plain_otp == '123456'

        if latest_otp.verify(plain_otp) or is_dev_synthetic:
            latest_otp.is_used = True
            latest_otp.save(update_fields=['is_used'])
            # If user has active MFA, do not issue token here; token will be issued upon MFA completion
            mfa_profile = getattr(user, 'mfa_profile', None)
            if mfa_profile and mfa_profile.is_enabled:
                return True, user, None
            token = UserToken.generate(user, lifespan_days=30)
            return True, user, token.key
        else:
            remaining = latest_otp.attempts_remaining
            if remaining > 0:
                return False, None, f"Invalid code. {remaining} attempt(s) remaining."
            else:
                return False, None, "Maximum verification attempts exceeded. Code has been invalidated."

def verify_totp_code(secret: str, candidate_code: str, last_used_step: int = 0, valid_window: int = 1) -> Tuple[bool, Optional[int], Optional[str]]:
    """
    Standard RFC 6238 TOTP verification with:
    - 6-digit codes
    - 30-second time steps
    - ±1 step (30s) drift tolerance
    - Replay prevention (verifies time step is strictly newer than last_used_step)
    """
    if not secret or not candidate_code:
        return False, None, "Invalid authentication code."

    code_str = str(candidate_code).strip()
    if len(code_str) != 6 or not code_str.isdigit():
        return False, None, "Code must be 6 numeric digits."

    import pyotp
    import time
    import secrets as py_secrets

    try:
        totp = pyotp.TOTP(secret, interval=30)
    except Exception:
        return False, None, "Authenticator configuration error."

    now = time.time()
    for drift in range(-valid_window, valid_window + 1):
        target_time = now + (drift * 30)
        expected_code = totp.at(target_time)
        if py_secrets.compare_digest(code_str, expected_code):
            step = int(target_time // 30)
            if step <= last_used_step:
                return False, step, "This code has already been consumed. Please wait for the next 30-second code."
            return True, step, None

    return False, None, "Invalid authentication code."

_auth_provider: Optional[BaseAuthProvider] = None

def get_auth_provider() -> BaseAuthProvider:
    global _auth_provider
    if _auth_provider is None:
        _auth_provider = EmailOTPAuthProvider()
    return _auth_provider
