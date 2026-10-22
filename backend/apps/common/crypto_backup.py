"""
Cryptographic Encryption & Decryption Engine for Institutional Database Backups (PROD-OPS-02, OPS-02-OOM).
Uses AES-256-GCM authenticated symmetric encryption with PBKDF2-HMAC-SHA256 key derivation.

V2 Format:
- Bounded-memory streaming chunked encryption (CHUNK_SIZE = 64KB).
- Preserves O(1) constant memory regardless of backup file size, preventing OOM crashes in containers.
- Anti-reordering, anti-truncation, and anti-duplication protection via authenticated AAD
  binding the chunk index and finality flag to each chunk's GCM tag.
- Unique per-chunk nonce: 8-byte random base nonce + 4-byte big-endian chunk index.
- 100% backward compatibility with legacy V1 single-block backups.
"""
import os
import struct
from pathlib import Path
from cryptography.hazmat.primitives.ciphers.aead import AESGCM
from cryptography.hazmat.primitives.kdf.pbkdf2 import PBKDF2HMAC
from cryptography.hazmat.primitives import hashes

# V2 File Header Magic
V2_MAGIC = b"AMS_ENC_V2\x00"  # 11 bytes
SALT_SIZE = 16
V1_NONCE_SIZE = 12
V2_BASE_NONCE_SIZE = 8
PBKDF2_ITERATIONS = 100_000
CHUNK_SIZE = 64 * 1024  # 64 KB plaintext chunks


def derive_key(passphrase: str, salt: bytes) -> bytes:
    """Derives a 256-bit key from the passphrase and salt using PBKDF2-HMAC-SHA256."""
    kdf = PBKDF2HMAC(
        algorithm=hashes.SHA256(),
        length=32,
        salt=salt,
        iterations=PBKDF2_ITERATIONS,
    )
    return kdf.derive(passphrase.encode('utf-8'))


def _compute_chunk_nonce(base_nonce: bytes, chunk_idx: int) -> bytes:
    """Combines 8-byte base nonce with 4-byte chunk index for guaranteed unique 12-byte nonce."""
    return base_nonce + struct.pack(">I", chunk_idx)


def _compute_chunk_aad(chunk_idx: int, is_final: bool) -> bytes:
    """Binds chunk sequence position and finality flag into AES-GCM Associated Data."""
    return b"AMS_V2_CHUNK:" + struct.pack(">I", chunk_idx) + (b"\x01" if is_final else b"\x00")


def encrypt_backup_file(source_path: Path, output_path: Path, passphrase: str) -> Path:
    """
    Encrypts source_path to output_path using streaming chunked AES-256-GCM (V2 Format).
    Operates with bounded O(1) memory by streaming 64KB chunks.
    Layout:
      [11-byte V2_MAGIC]
      [16-byte Salt]
      [8-byte Base Nonce]
      For each chunk:
        [4-byte big-endian ciphertext_length]
        [1-byte is_final flag: 0x01 if last chunk, 0x00 otherwise]
        [ciphertext + 16-byte GCM tag]
    """
    source_path = Path(source_path)
    output_path = Path(output_path)
    salt = os.urandom(SALT_SIZE)
    base_nonce = os.urandom(V2_BASE_NONCE_SIZE)
    key = derive_key(passphrase, salt)
    aesgcm = AESGCM(key)

    output_path.parent.mkdir(parents=True, exist_ok=True)
    temp_output = output_path.with_suffix(output_path.suffix + '.tmp')

    try:
        with open(source_path, 'rb') as f_in, open(temp_output, 'wb') as f_out:
            # Write file header
            f_out.write(V2_MAGIC)
            f_out.write(salt)
            f_out.write(base_nonce)

            chunk_idx = 0
            current_chunk = f_in.read(CHUNK_SIZE)

            while True:
                next_chunk = f_in.read(CHUNK_SIZE)
                is_final = (len(next_chunk) == 0)

                nonce = _compute_chunk_nonce(base_nonce, chunk_idx)
                aad = _compute_chunk_aad(chunk_idx, is_final)
                chunk_ciphertext = aesgcm.encrypt(nonce, current_chunk, aad)

                f_out.write(struct.pack(">I", len(chunk_ciphertext)))
                f_out.write(b"\x01" if is_final else b"\x00")
                f_out.write(chunk_ciphertext)

                if is_final:
                    break

                current_chunk = next_chunk
                chunk_idx += 1

        if output_path.exists():
            output_path.unlink()
        temp_output.replace(output_path)
    except Exception:
        if temp_output.exists():
            temp_output.unlink()
        raise

    return output_path


def decrypt_backup_file(encrypted_path: Path, output_path: Path, passphrase: str) -> Path:
    """
    Decrypts encrypted_path to output_path using streaming AES-256-GCM.
    Automatically detects V2 streaming format or legacy V1 single-block format.
    Raises ValueError if decryption, authentication tag, or sequence integrity fails.
    """
    encrypted_path = Path(encrypted_path)
    output_path = Path(output_path)
    output_path.parent.mkdir(parents=True, exist_ok=True)
    temp_output = output_path.with_suffix(output_path.suffix + '.tmp')

    try:
        with open(encrypted_path, 'rb') as f_in:
            magic = f_in.read(len(V2_MAGIC))
            if magic == V2_MAGIC:
                # =============================================================
                # V2 Streaming Chunked Decryption
                # =============================================================
                salt = f_in.read(SALT_SIZE)
                base_nonce = f_in.read(V2_BASE_NONCE_SIZE)
                if len(salt) != SALT_SIZE or len(base_nonce) != V2_BASE_NONCE_SIZE:
                    raise ValueError("Invalid encrypted backup format: header truncated.")

                key = derive_key(passphrase, salt)
                aesgcm = AESGCM(key)

                chunk_idx = 0
                saw_final = False

                with open(temp_output, 'wb') as f_out:
                    while True:
                        len_bytes = f_in.read(4)
                        if len(len_bytes) == 0:
                            break  # End of stream
                        if len(len_bytes) < 4:
                            raise ValueError("Decryption failed: corrupted chunk header (length truncated).")

                        chunk_len = struct.unpack(">I", len_bytes)[0]
                        final_byte = f_in.read(1)
                        if len(final_byte) < 1:
                            raise ValueError("Decryption failed: corrupted chunk header (final flag truncated).")

                        is_final = (final_byte == b"\x01")
                        chunk_ciphertext = f_in.read(chunk_len)
                        if len(chunk_ciphertext) != chunk_len:
                            raise ValueError("Decryption failed: corrupted chunk ciphertext (unexpected EOF).")

                        nonce = _compute_chunk_nonce(base_nonce, chunk_idx)
                        aad = _compute_chunk_aad(chunk_idx, is_final)

                        try:
                            plaintext_chunk = aesgcm.decrypt(nonce, chunk_ciphertext, aad)
                        except Exception as e:
                            raise ValueError("Decryption failed: invalid passphrase or corrupted backup file.") from e

                        f_out.write(plaintext_chunk)

                        if is_final:
                            saw_final = True
                            trailing = f_in.read(1)
                            if len(trailing) > 0:
                                raise ValueError("Decryption failed: unexpected trailing data after final chunk.")
                            break

                        chunk_idx += 1

                if not saw_final:
                    raise ValueError("Decryption failed: backup stream was truncated or incomplete.")

                if output_path.exists():
                    output_path.unlink()
                temp_output.replace(output_path)
                return output_path
            else:
                # =============================================================
                # Legacy V1 Single-Block Fallback Decryption
                # =============================================================
                f_in.seek(0)
                salt = f_in.read(SALT_SIZE)
                nonce = f_in.read(V1_NONCE_SIZE)
                ciphertext = f_in.read()

                if len(salt) != SALT_SIZE or len(nonce) != V1_NONCE_SIZE:
                    raise ValueError("Invalid encrypted backup format: header truncated.")

                key = derive_key(passphrase, salt)
                aesgcm = AESGCM(key)

                try:
                    plaintext = aesgcm.decrypt(nonce, ciphertext, None)
                except Exception as e:
                    raise ValueError("Decryption failed: invalid passphrase or corrupted backup file.") from e

                with open(temp_output, 'wb') as f_out:
                    f_out.write(plaintext)

                if output_path.exists():
                    output_path.unlink()
                temp_output.replace(output_path)
                return output_path
    except Exception:
        if temp_output.exists():
            temp_output.unlink()
        raise
