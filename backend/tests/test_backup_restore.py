import os
import subprocess
import tempfile
import hashlib
import sqlite3
import pytest

def test_backup_and_restore_checksum_validation():
    """
    Simulates database backup generation, SHA-256 calculation,
    restoration integrity check, and tampering detection.
    """
    with tempfile.TemporaryDirectory() as tmpdir:
        # 1. Create a dummy sqlite database
        src_db = os.path.join(tmpdir, "source.sqlite3")
        conn = sqlite3.connect(src_db)
        cur = conn.cursor()
        cur.execute("CREATE TABLE test_data (id INTEGER PRIMARY KEY, note TEXT);")
        cur.execute("INSERT INTO test_data (note) VALUES ('Original Attendance 2026');")
        conn.commit()
        conn.close()

        # 2. Simulate raw dump & sha256 checksum
        dump_file = os.path.join(tmpdir, "backup.dump")
        with open(src_db, "rb") as sf, open(dump_file, "wb") as df:
            df.write(sf.read())

        with open(dump_file, "rb") as f:
            digest = hashlib.sha256(f.read()).hexdigest()

        sha_file = f"{dump_file}.sha256"
        with open(sha_file, "w") as sf:
            sf.write(f"{digest}  backup.dump\n")

        # 3. Verify valid checksum matches
        with open(dump_file, "rb") as f:
            assert hashlib.sha256(f.read()).hexdigest() == digest

        # 4. Simulate tampering with the backup file
        tampered_file = os.path.join(tmpdir, "tampered.dump")
        with open(dump_file, "rb") as f:
            content = bytearray(f.read())
        content[0] ^= 0xFF # Flip bits
        with open(tampered_file, "wb") as f:
            f.write(content)

        # 5. Tampered file must fail checksum comparison
        with open(tampered_file, "rb") as f:
            tampered_digest = hashlib.sha256(f.read()).hexdigest()
        assert tampered_digest != digest

        # 6. Test restore into a new disposable target
        target_db = os.path.join(tmpdir, "restored.sqlite3")
        with open(dump_file, "rb") as df, open(target_db, "wb") as tf:
            tf.write(df.read())

        conn_restored = sqlite3.connect(target_db)
        cur_r = conn_restored.cursor()
        cur_r.execute("SELECT note FROM test_data WHERE id=1;")
        row = cur_r.fetchone()
        conn_restored.close()
        assert row is not None
        assert row[0] == 'Original Attendance 2026'
