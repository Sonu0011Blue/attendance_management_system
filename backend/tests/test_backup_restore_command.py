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

