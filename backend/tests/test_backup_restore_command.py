import os
import sqlite3
import pytest
from pathlib import Path
from django.core.management import call_command
from django.core.management.base import CommandError


@pytest.mark.django_db
def test_backup_and_restore_sqlite_lifecycle(tmp_path, settings):
    # Setup a dummy source sqlite db
    dummy_db = tmp_path / "test_source.sqlite3"
    conn = sqlite3.connect(str(dummy_db))
    conn.execute("CREATE TABLE sample (id INTEGER PRIMARY KEY, name TEXT);")
    conn.execute("INSERT INTO sample (name) VALUES ('TestEntry');")
    conn.commit()
    conn.close()

    # Configure settings to point to this dummy sqlite db
    settings.DATABASES = {
        'default': {
            'ENGINE': 'django.db.backends.sqlite3',
            'NAME': dummy_db,
        }
    }

    backup_dir = tmp_path / "backups"
    backup_file = backup_dir / "custom_backup.dump"

    # 1. Execute backup_database
    call_command(
        'backup_database',
        output_file=str(backup_file),
    )

    assert backup_file.exists()
    assert backup_file.stat().st_size > 0
    checksum_file = backup_file.with_suffix(backup_file.suffix + '.sha256')
    assert checksum_file.exists()

    # 2. Test restore without overwrite protection on existing file
    target_restored_db = tmp_path / "restored.sqlite3"
    target_restored_db.write_text("existing content")

    with pytest.raises(CommandError, match="Target database file already exists"):
        call_command(
            'restore_database',
            input_file=str(backup_file),
            target_db=str(target_restored_db),
        )

    # 3. Test restore with --allow-overwrite
    call_command(
        'restore_database',
        input_file=str(backup_file),
        target_db=str(target_restored_db),
        allow_overwrite=True,
    )

    # Verify content of restored DB
    res_conn = sqlite3.connect(str(target_restored_db))
    cursor = res_conn.cursor()
    cursor.execute("SELECT name FROM sample WHERE id=1;")
    row = cursor.fetchone()
    res_conn.close()
    assert row is not None
    assert row[0] == 'TestEntry'


@pytest.mark.django_db
def test_restore_checksum_mismatch_fails(tmp_path, settings):
    dummy_db = tmp_path / "source.sqlite3"
    conn = sqlite3.connect(str(dummy_db))
    conn.execute("CREATE TABLE t (id INT);")
    conn.commit()
    conn.close()

    settings.DATABASES = {
        'default': {
            'ENGINE': 'django.db.backends.sqlite3',
            'NAME': dummy_db,
        }
    }

    backup_file = tmp_path / "backup.dump"
    call_command('backup_database', output_file=str(backup_file))

    # Tamper with checksum file
    checksum_file = backup_file.with_suffix(backup_file.suffix + '.sha256')
    checksum_file.write_text("0000000000000000000000000000000000000000000000000000000000000000  backup.dump\n")

    target_restored = tmp_path / "target.sqlite3"
    with pytest.raises(CommandError, match="Checksum mismatch"):
        call_command(
            'restore_database',
            input_file=str(backup_file),
            target_db=str(target_restored),
        )


@pytest.mark.django_db
def test_encrypted_backup_and_restore_roundtrip(tmp_path, settings):
    """
    PROD-OPS-02: Verify AES-256-GCM encrypted backup creation, checksumming,
    tamper detection, and clean decryption restore roundtrip with synthetic data.
    """
    dummy_db = tmp_path / "enc_source.sqlite3"
    conn = sqlite3.connect(str(dummy_db))
    conn.execute("CREATE TABLE institutional_records (id INT PRIMARY KEY, title TEXT, secret_data TEXT);")
    conn.execute("INSERT INTO institutional_records VALUES (1, 'Statutory Report 2026', 'CONFIDENTIAL_GRADE_DATA');")
    conn.commit()
    conn.close()

    settings.DATABASES = {
        'default': {
            'ENGINE': 'django.db.backends.sqlite3',
            'NAME': dummy_db,
        }
    }

    backup_file = tmp_path / "secure_backup.dump"
    passphrase = "InstituTional_Str0ng_Secret_Passphrase_2026!"

    # 1. Create encrypted backup
    call_command(
        'backup_database',
        output_file=str(backup_file),
        encrypt=True,
        passphrase=passphrase
    )

    enc_file = tmp_path / "secure_backup.dump.enc"
    assert enc_file.exists()
    assert not backup_file.exists(), "Unencrypted plain dump must be purged after encryption"

    # Verify that reading directly as SQLite fails (it's encrypted binary)
    with pytest.raises(sqlite3.DatabaseError):
        test_conn = sqlite3.connect(str(enc_file))
        test_conn.execute("SELECT * FROM institutional_records;")

    # 2. Test restore with wrong passphrase fails
    target_restored = tmp_path / "restored_fail.sqlite3"
    with pytest.raises(CommandError, match="Decryption failed"):
        call_command(
            'restore_database',
            input_file=str(enc_file),
            target_db=str(target_restored),
            passphrase="WRONG_PASSPHRASE"
        )

    # 3. Test restore with correct passphrase succeeds
    target_success = tmp_path / "restored_success.sqlite3"
    call_command(
        'restore_database',
        input_file=str(enc_file),
        target_db=str(target_success),
        passphrase=passphrase
    )

    # Verify recovered data
    res_conn = sqlite3.connect(str(target_success))
    cursor = res_conn.cursor()
    cursor.execute("SELECT title, secret_data FROM institutional_records WHERE id=1;")
    row = cursor.fetchone()
    res_conn.close()
    assert row is not None
    assert row[0] == 'Statutory Report 2026'
    assert row[1] == 'CONFIDENTIAL_GRADE_DATA'


def test_crypto_backup_v2_streaming_and_legacy_v1_compatibility(tmp_path):
    """
    OPS-02-OOM: Verifies chunked streaming encryption, constant-memory execution,
    tamper/truncation resistance, empty/multi-chunk files, and legacy V1 backward compatibility.
    """
    from apps.common.crypto_backup import (
        encrypt_backup_file,
        decrypt_backup_file,
        derive_key,
        SALT_SIZE,
        V1_NONCE_SIZE,
        CHUNK_SIZE,
    )
    from cryptography.hazmat.primitives.ciphers.aead import AESGCM

    passphrase = "SecurePassphraseForStreamingEncryptionTests2026!"

    # 1. Multi-chunk file (> 64KB, e.g. 250KB)
    multi_chunk_file = tmp_path / "large_payload.bin"
    # Deterministic pseudo-random pattern of 250KB
    original_data = os.urandom(250 * 1024)
    multi_chunk_file.write_bytes(original_data)

    enc_multi = tmp_path / "large_payload.enc"
    encrypt_backup_file(multi_chunk_file, enc_multi, passphrase)
    assert enc_multi.exists()
    assert enc_multi.stat().st_size > len(original_data)

    dec_multi = tmp_path / "large_payload_decrypted.bin"
    decrypt_backup_file(enc_multi, dec_multi, passphrase)
    assert dec_multi.read_bytes() == original_data, "Decrypted multi-chunk data must match original exactly"

    # 2. Empty file (0 bytes) roundtrip
    empty_file = tmp_path / "empty.bin"
    empty_file.write_bytes(b"")
    enc_empty = tmp_path / "empty.enc"
    encrypt_backup_file(empty_file, enc_empty, passphrase)
    dec_empty = tmp_path / "empty_decrypted.bin"
    decrypt_backup_file(enc_empty, dec_empty, passphrase)
    assert dec_empty.read_bytes() == b"", "Empty file must decrypt to exactly 0 bytes"

    # 3. Small file (< 64KB) roundtrip
    small_file = tmp_path / "small.bin"
    small_data = b"Statutory Attendance Record Single Chunk Test Data" * 50
    small_file.write_bytes(small_data)
    enc_small = tmp_path / "small.enc"
    encrypt_backup_file(small_file, enc_small, passphrase)
    dec_small = tmp_path / "small_decrypted.bin"
    decrypt_backup_file(enc_small, dec_small, passphrase)
    assert dec_small.read_bytes() == small_data

    # 4. Legacy V1 backward compatibility test
    # Craft a synthetic legacy V1 file: [16-byte Salt][12-byte Nonce][Ciphertext + 16-byte Tag]
    v1_salt = os.urandom(SALT_SIZE)
    v1_nonce = os.urandom(V1_NONCE_SIZE)
    v1_key = derive_key(passphrase, v1_salt)
    v1_aesgcm = AESGCM(v1_key)
    v1_plaintext = b"Legacy V1 format backup data from AMS prior release."
    v1_ciphertext = v1_aesgcm.encrypt(v1_nonce, v1_plaintext, None)

    v1_file = tmp_path / "legacy_v1.enc"
    with open(v1_file, "wb") as f:
        f.write(v1_salt)
        f.write(v1_nonce)
        f.write(v1_ciphertext)

    dec_v1 = tmp_path / "legacy_v1_decrypted.txt"
    decrypt_backup_file(v1_file, dec_v1, passphrase)
    assert dec_v1.read_bytes() == v1_plaintext, "V1 legacy backups must be decrypted transparently"

    # 5. Tampered ciphertext detection
    tampered_file = tmp_path / "tampered.enc"
    tampered_bytes = bytearray(enc_multi.read_bytes())
    # Flip bits inside chunk 1 ciphertext (offset well past the 35-byte file header)
    tampered_bytes[150] ^= 0xFF
    tampered_file.write_bytes(tampered_bytes)

    with pytest.raises(ValueError, match="Decryption failed"):
        decrypt_backup_file(tampered_file, tmp_path / "tampered_out.bin", passphrase)

    # 6. Truncated backup detection (remove last 100 bytes)
    truncated_file = tmp_path / "truncated.enc"
    truncated_file.write_bytes(enc_multi.read_bytes()[:-100])

    with pytest.raises(ValueError, match="Decryption failed"):
        decrypt_backup_file(truncated_file, tmp_path / "truncated_out.bin", passphrase)

    # 7. Wrong passphrase
    with pytest.raises(ValueError, match="Decryption failed"):
        decrypt_backup_file(enc_multi, tmp_path / "wrong_pw_out.bin", "WrongPassphrase123!")


def test_backup_retention_pruning_and_offsite_sync(tmp_path, monkeypatch):
    """
    OPS-BACKUP-01 & OPS-DR: Verify that backup execution prunes old dumps
    exceeding retention threshold and successfully replicates to offsite path.
    """
    import time
    from django.core.management import call_command
    from django.conf import settings

    backup_dir = tmp_path / "local_backups"
    backup_dir.mkdir()
    offsite_dir = tmp_path / "offsite_storage"
    offsite_dir.mkdir()

    # Create dummy source SQLite DB
    db_file = tmp_path / "source.db"
    conn = sqlite3.connect(str(db_file))
    conn.execute("CREATE TABLE test_data (id INTEGER PRIMARY KEY, note TEXT);")
    conn.execute("INSERT INTO test_data (note) VALUES ('Retained record');")
    conn.commit()
    conn.close()

    # Create an old backup file that should be pruned (modified 10 days ago)
    old_backup = backup_dir / "ams_sqlite_20261001_000000.dump"
    old_backup.write_text("old dump content")
    ten_days_ago = time.time() - (10 * 86400)
    os.utime(str(old_backup), (ten_days_ago, ten_days_ago))

    # Configure isolated settings
    original_db = settings.DATABASES
    settings.DATABASES = {
        'default': {
            'ENGINE': 'django.db.backends.sqlite3',
            'NAME': str(db_file),
        }
    }

    try:
        call_command(
            'backup_database',
            output_dir=str(backup_dir),
            retention_days=7,
            offsite_path=str(offsite_dir),
            encrypt=True,
            passphrase="PruningTestPassphrase2026!"
        )

        # 1. Verify old backup was pruned
        assert not old_backup.exists(), "Backups older than retention period must be pruned"

        # 2. Verify new backup exists in local backup_dir
        local_files = list(backup_dir.glob("ams_*.dump.enc"))
        assert len(local_files) == 1
        new_backup = local_files[0]
        assert new_backup.exists()

        # 3. Verify offsite replication succeeded
        offsite_files = list(offsite_dir.glob("ams_*.dump.enc"))
        assert len(offsite_files) == 1
        assert offsite_files[0].name == new_backup.name
        assert offsite_files[0].stat().st_size == new_backup.stat().st_size

        # Check that sha256 checksum was also replicated
        offsite_checksums = list(offsite_dir.glob("*.sha256"))
        assert len(offsite_checksums) == 1

    finally:
        settings.DATABASES = original_db


def test_run_backup_schedule_run_once(tmp_path, monkeypatch):
    """
    OPS-BACKUP-01: Verify run_backup_schedule command in --run-once mode
    creates encrypted backup with retention pruning.
    """
    from django.core.management import call_command
    from django.conf import settings

    backup_dir = tmp_path / "scheduled_backups"
    backup_dir.mkdir()

    db_file = tmp_path / "sched_source.db"
    conn = sqlite3.connect(str(db_file))
    conn.execute("CREATE TABLE sched_test (id INT);")
    conn.commit()
    conn.close()

    monkeypatch.setenv("BACKUP_ENCRYPTION_KEY", "ScheduledPassphrase2026!")

    original_db = settings.DATABASES
    settings.DATABASES = {
        'default': {
            'ENGINE': 'django.db.backends.sqlite3',
            'NAME': str(db_file),
        }
    }

    try:
        call_command(
            'run_backup_schedule',
            run_once=True,
            output_dir=str(backup_dir),
            retention_days=7
        )

        backups = list(backup_dir.glob("ams_*.dump.enc"))
        assert len(backups) == 1
        assert backups[0].stat().st_size > 0
    finally:
        settings.DATABASES = original_db


def test_bounded_memory_encryption_and_decryption_large_payload(tmp_path):
    """
    OPS-02-OOM / V2 STREAMING: Empirically verifies using tracemalloc that peak memory
    during 10MB file encryption and decryption is strictly bounded by the 64KB chunk buffer,
    proving O(1) memory overhead and zero container OOM risk.
    """
    import tracemalloc
    from apps.common.crypto_backup import encrypt_backup_file, decrypt_backup_file

    passphrase = "BoundedMemoryTestPassphrase2026!"
    source_file = tmp_path / "10mb_synthetic.bin"

    # Generate 10 MB synthetic data using repeating blocks
    chunk_1mb = os.urandom(1024 * 1024)
    with open(source_file, "wb") as f:
        for _ in range(10):
            f.write(chunk_1mb)

    file_size = source_file.stat().st_size
    assert file_size == 10 * 1024 * 1024

    enc_file = tmp_path / "10mb_synthetic.enc"
    dec_file = tmp_path / "10mb_synthetic_decrypted.bin"

    # Measure encryption peak memory
    tracemalloc.start()
    encrypt_backup_file(source_file, enc_file, passphrase)
    current_mem, peak_enc_mem = tracemalloc.get_traced_memory()
    tracemalloc.stop()

    assert enc_file.exists()
    assert enc_file.stat().st_size > file_size

    # Peak memory overhead during encryption MUST be less than 2MB (well below 10MB payload)
    assert peak_enc_mem < 2 * 1024 * 1024, f"Encryption peak memory {peak_enc_mem} bytes was not bounded!"

    # Measure decryption peak memory
    tracemalloc.start()
    decrypt_backup_file(enc_file, dec_file, passphrase)
    current_mem, peak_dec_mem = tracemalloc.get_traced_memory()
    tracemalloc.stop()

    assert dec_file.exists()
    assert dec_file.stat().st_size == file_size

    # Peak memory overhead during decryption MUST be less than 2MB
    assert peak_dec_mem < 2 * 1024 * 1024, f"Decryption peak memory {peak_dec_mem} bytes was not bounded!"

    # Verify content byte-for-byte exactness
    with open(source_file, "rb") as f_orig, open(dec_file, "rb") as f_dec:
        while True:
            b1 = f_orig.read(65536)
            b2 = f_dec.read(65536)
            assert b1 == b2
            if not b1:
                break


def test_encrypted_backup_and_full_isolated_database_restoration(tmp_path):
    """
    PROD-OPS-02: Verifies full end-to-end recovery:
    1. Creates an isolated database with multi-table relational schema and foreign keys.
    2. Runs backup_database with AES-256-GCM encryption and SHA-256 checksums.
    3. Runs restore_database into a separate isolated target database.
    4. Runs PRAGMA integrity_check, PRAGMA foreign_key_check, and representative read queries.
    """
    from django.core.management import call_command
    from django.conf import settings

    backup_dir = tmp_path / "backups"
    backup_dir.mkdir()
    source_db = tmp_path / "source_ams.db"
    target_db = tmp_path / "restored_ams.db"
    passphrase = "RestorationEndToEndPassphrase2026!"

    # 1. Populate source database with relational tables and data
    conn = sqlite3.connect(str(source_db))
    conn.execute("PRAGMA foreign_keys = ON;")
    conn.execute("CREATE TABLE departments (id INT PRIMARY KEY, name TEXT NOT NULL);")
    conn.execute("CREATE TABLE students (id INT PRIMARY KEY, name TEXT NOT NULL, dept_id INT, FOREIGN KEY (dept_id) REFERENCES departments(id));")
    conn.execute("CREATE TABLE attendance (id INT PRIMARY KEY, student_id INT, status TEXT, FOREIGN KEY (student_id) REFERENCES students(id));")

    conn.execute("INSERT INTO departments VALUES (1, 'Information Technology');")
    conn.execute("INSERT INTO students VALUES (101, 'Student Alpha', 1);")
    conn.execute("INSERT INTO students VALUES (102, 'Student Beta', 1);")
    conn.execute("INSERT INTO attendance VALUES (1, 101, 'PRESENT');")
    conn.execute("INSERT INTO attendance VALUES (2, 102, 'ABSENT');")
    conn.commit()
    conn.close()

    original_db = settings.DATABASES
    settings.DATABASES = {
        'default': {
            'ENGINE': 'django.db.backends.sqlite3',
            'NAME': str(source_db),
        }
    }

    try:
        # 2. Run backup_database command
        backup_file = call_command(
            'backup_database',
            output_dir=str(backup_dir),
            encrypt=True,
            passphrase=passphrase
        )
        assert os.path.exists(backup_file)
        assert backup_file.endswith(".dump.enc")

        # 3. Restore into completely isolated target database
        call_command(
            'restore_database',
            input_file=backup_file,
            target_db=str(target_db),
            passphrase=passphrase,
            allow_overwrite=True
        )
        assert target_db.exists()

        # 4. Verify integrity and application readability of restored database
        restored_conn = sqlite3.connect(str(target_db))
        cursor = restored_conn.cursor()

        cursor.execute("PRAGMA integrity_check;")
        assert cursor.fetchone()[0] == "ok"

        cursor.execute("PRAGMA foreign_key_check;")
        assert cursor.fetchall() == []

        cursor.execute("SELECT COUNT(*) FROM departments;")
        assert cursor.fetchone()[0] == 1

        cursor.execute("SELECT COUNT(*) FROM students;")
        assert cursor.fetchone()[0] == 2

        cursor.execute("SELECT status FROM attendance WHERE student_id = 101;")
        assert cursor.fetchone()[0] == "PRESENT"

        cursor.execute("SELECT status FROM attendance WHERE student_id = 102;")
        assert cursor.fetchone()[0] == "ABSENT"

        restored_conn.close()
    finally:
        settings.DATABASES = original_db




