import base64
import hashlib
import os
import secrets
import sys
from django.conf import settings
from cryptography.fernet import Fernet, InvalidToken
from cryptography.hazmat.primitives import hashes
from cryptography.hazmat.primitives.kdf.pbkdf2 import PBKDF2HMAC


def _build_fernet_from_raw(key) -> Fernet:
    if isinstance(key, str):
        try:
            raw = base64.urlsafe_b64decode(key.encode('utf-8'))
            if len(raw) != 32:
                digest = hashlib.sha256(key.encode('utf-8')).digest()
                key = base64.urlsafe_b64encode(digest).decode('utf-8')
        except Exception:
            digest = hashlib.sha256(key.encode('utf-8')).digest()
            key = base64.urlsafe_b64encode(digest).decode('utf-8')
    return Fernet(key.encode('utf-8') if isinstance(key, str) else key)


def get_mfa_fernet() -> Fernet:
    """
    Returns an authenticated Fernet cipher for TOTP secret encryption at rest.
    In production (DEBUG=False outside of test runner), MFA_ENCRYPTION_KEY is required and cannot be empty.
    In development/test (DEBUG=True or pytest execution), a deterministic key is derived from SECRET_KEY.
    """
    key = getattr(settings, 'MFA_ENCRYPTION_KEY', None)
    is_testing = 'pytest' in sys.modules or ('test' in sys.argv if hasattr(sys, 'argv') else False)

    if not key:
        if not getattr(settings, 'DEBUG', False) and not is_testing:
            raise ValueError(
                "Production Security Invariant: MFA_ENCRYPTION_KEY must be configured via environment variable when DEBUG=False."
            )
        # Derive deterministically for development/testing
        kdf = PBKDF2HMAC(
            algorithm=hashes.SHA256(),
            length=32,
            salt=b"gcoek_ams_mfa_storage_pepper_2026",
            iterations=100_000,
        )
        derived = kdf.derive(settings.SECRET_KEY.encode('utf-8'))
        key = base64.urlsafe_b64encode(derived).decode('utf-8')

    return _build_fernet_from_raw(key)

def encrypt_mfa_secret(raw_secret: str) -> str:
    if not raw_secret:
        return ""
    cipher = get_mfa_fernet()
    return cipher.encrypt(raw_secret.encode('utf-8')).decode('utf-8')

def decrypt_mfa_secret(encrypted_secret: str) -> str:
    if not encrypted_secret:
        return ""
    cipher = get_mfa_fernet()
    try:
        return cipher.decrypt(encrypted_secret.encode('utf-8')).decode('utf-8')
    except InvalidToken:
        prev_key = getattr(settings, 'MFA_ENCRYPTION_KEY_PREVIOUS', None) or os.getenv('MFA_ENCRYPTION_KEY_PREVIOUS', '')
        if not prev_key:
            raise
        return _build_fernet_from_raw(prev_key).decrypt(encrypted_secret.encode('utf-8')).decode('utf-8')

def generate_recovery_codes(count: int = 8) -> list:
    """
    Generates cryptographically secure human-friendly recovery codes.
    Format: XXXX-XXXX (e.g., 9F2A-4B7C)
    """
    codes = []
    chars = "23456789ABCDEFGHJKLMNPQRSTUVWXYZ" # Exclude ambiguous characters (0, O, 1, I)
    for _ in range(count):
        part1 = "".join(secrets.choice(chars) for _ in range(4))
        part2 = "".join(secrets.choice(chars) for _ in range(4))
        codes.append(f"{part1}-{part2}")
    return codes

def hash_recovery_code(code: str, salt: str) -> str:
    normalized = code.strip().upper().replace(" ", "")
    salted = f"{salt}:{normalized}".encode('utf-8')
    return hashlib.sha256(salted).hexdigest()

def verify_recovery_code(candidate_code: str, salt: str, code_hash: str) -> bool:
    candidate_hash = hash_recovery_code(candidate_code, salt)
    return secrets.compare_digest(candidate_hash, code_hash)
