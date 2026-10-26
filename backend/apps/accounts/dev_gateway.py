import time
import pyotp
from django.conf import settings
from .models import User

def is_dev_mfa_testing_active() -> bool:
    """
    Returns True ONLY if DEBUG is True and DEV_MFA_TESTING is explicitly True.
    In all other cases (including production), returns False.
    """
    if not getattr(settings, 'DEBUG', False):
        return False
    return getattr(settings, 'DEV_MFA_TESTING', False) is True

def get_dev_totp_code(user: User, pending: bool = False, timestamp: float = None) -> str:
    """
    Development-only helper to generate valid TOTP codes for automated tests and local verification.
    STRICT SAFEGUARD: Fails with PermissionError if DEBUG is False or DEV_MFA_TESTING is False.
    """
    if not is_dev_mfa_testing_active():
        raise PermissionError(
            "Access Denied: Development MFA Testing Gateway is strictly disabled in this environment."
        )

    if not hasattr(user, 'mfa_profile'):
        raise ValueError(f"User {user.email} has no MFA profile.")

    profile = user.mfa_profile
    secret = profile.get_pending_secret() if pending else profile.get_secret()
    if not secret:
        raise ValueError(f"No {'pending ' if pending else ''}TOTP secret found for {user.email}.")

    totp = pyotp.TOTP(secret, interval=30)
    target_time = timestamp if timestamp is not None else time.time()
    return totp.at(target_time)
