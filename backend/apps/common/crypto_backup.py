"""
Cryptographic Encryption & Decryption Engine for Institutional Database Backups (PROD-OPS-02).
Uses AES-256-GCM authenticated symmetric encryption with PBKDF2-HMAC-SHA256 key derivation.
"""
import os
from pathlib import Path
from cryptography.hazmat.primitives.ciphers.aead import AESGCM
from cryptography.hazmat.primitives.kdf.pbkdf2 import PBKDF2HMAC
from cryptography.hazmat.primitives import hashes

SALT_SIZE = 16
NONCE_SIZE = 12
PBKDF2_ITERATIONS = 100_000


def derive_key(passphrase: str, salt: bytes) -> bytes:
    """Derives a 256-bit key from the passphrase and salt using PBKDF2-HMAC-SHA256."""
    kdf = PBKDF2HMAC(
        algorithm=hashes.SHA256(),
        length=32,
        salt=salt,
        iterations=PBKDF2_ITERATIONS,
    )
    return kdf.derive(passphrase.encode('utf-8'))


def encrypt_backup_file(source_path: Path, output_path: Path, passphrase: str) -> Path:
    """
    Encrypts source_path to output_path using AES-256-GCM.
    Layout: [16-byte Salt][12-byte Nonce][Ciphertext + 16-byte GCM Tag]
    """
    source_path = Path(source_path)
    output_path = Path(output_path)
    salt = os.urandom(SALT_SIZE)
    nonce = os.urandom(NONCE_SIZE)
    key = derive_key(passphrase, salt)
    aesgcm = AESGCM(key)

    data = source_path.read_bytes()
    ciphertext = aesgcm.encrypt(nonce, data, None)

    output_path.parent.mkdir(parents=True, exist_ok=True)
    with open(output_path, 'wb') as f:
        f.write(salt)
        f.write(nonce)
        f.write(ciphertext)

    return output_path


def decrypt_backup_file(encrypted_path: Path, output_path: Path, passphrase: str) -> Path:
    """
    Decrypts encrypted_path to output_path using AES-256-GCM.
    Raises ValueError if decryption or authentication tag fails.
    """
    encrypted_path = Path(encrypted_path)
    output_path = Path(output_path)

    with open(encrypted_path, 'rb') as f:
        salt = f.read(SALT_SIZE)
        nonce = f.read(NONCE_SIZE)
        ciphertext = f.read()

    if len(salt) != SALT_SIZE or len(nonce) != NONCE_SIZE:
        raise ValueError("Invalid encrypted backup format: header truncated.")

    key = derive_key(passphrase, salt)
    aesgcm = AESGCM(key)

    try:
        plaintext = aesgcm.decrypt(nonce, ciphertext, None)
    except Exception as e:
        raise ValueError("Decryption failed: invalid passphrase or corrupted backup file.") from e

    output_path.parent.mkdir(parents=True, exist_ok=True)
    output_path.write_bytes(plaintext)
    return output_path
