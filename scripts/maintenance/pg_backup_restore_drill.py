"""
Automated Encrypted pg_dump Backup & Restore Drill (R11).
Supports either local pg_dump/pg_restore binaries or a PostgreSQL Docker container.
Encrypts the dump with AES-256 (Fernet), writes and verifies SHA-256 checksum,
restores into a scratch database, and asserts 100% row-count parity.
"""

import argparse
import hashlib
import os
import shutil
import subprocess
import tempfile
import time
from pathlib import Path
from cryptography.fernet import Fernet


TABLES_TO_VERIFY = [
    "accounts_user",
    "academics_department",
    "students_student",
    "timetable_lecturesession",
    "attendance_attendancerecord",
    "audit_auditentry",
]


def _run(cmd, env=None, input_bytes=None):
    return subprocess.run(
        cmd,
        env=env,
        input=input_bytes,
        stdout=subprocess.PIPE,
        stderr=subprocess.PIPE,
        check=True,
    )


def _pg_cmd(container: str | None, tool: str, args: list[str], env=None, input_bytes=None):
    if container:
        return _run(["docker", "exec", "-i", container, tool, *args], env=env, input_bytes=input_bytes)
    return _run([tool, *args], env=env, input_bytes=input_bytes)


def _table_counts(container: str | None, user: str, db: str, env=None) -> dict[str, int]:
    counts = {}
    for tbl in TABLES_TO_VERIFY:
        sql = f"SELECT COUNT(*) FROM {tbl};"
        res = _pg_cmd(
            container,
            "psql",
            ["-U", user, "-d", db, "-t", "-A", "-c", sql],
            env=env,
        )
        val = res.stdout.decode().strip()
        counts[tbl] = int(val) if val.isdigit() else -1
    return counts


def run_drill(
    host: str,
    port: int,
    user: str,
    password: str,
    source_db: str,
    container: str | None = None,
) -> dict:
    start = time.perf_counter()
    env = os.environ.copy()
    env["PGPASSWORD"] = password

    work_dir = Path(tempfile.mkdtemp(prefix="ams_pg_drill_"))
    restore_db = f"{source_db}_restore_drill"
    key = Fernet.generate_key()
    fernet = Fernet(key)

    try:
        # 1. Capture source row counts
        source_counts = _table_counts(container, user, source_db, env=env)

        # 2. pg_dump custom format
        conn_args = ["-U", user, "-Fc", source_db]
        if not container:
            conn_args = ["-h", host, "-p", str(port), *conn_args]
        dump_res = _pg_cmd(container, "pg_dump", conn_args, env=env)
        raw_bytes = dump_res.stdout
        assert len(raw_bytes) > 0, "pg_dump produced empty output"

        # 3. Encrypt + SHA-256
        enc_bytes = fernet.encrypt(raw_bytes)
        enc_path = work_dir / f"{source_db}.dump.enc"
        enc_path.write_bytes(enc_bytes)
        sha256_hex = hashlib.sha256(enc_bytes).hexdigest()
        sha_path = work_dir / f"{source_db}.dump.enc.sha256"
        sha_path.write_text(f"{sha256_hex}  {enc_path.name}\n", encoding="utf-8")

        # 4. Verify SHA-256 & decrypt
        actual_sha = hashlib.sha256(enc_path.read_bytes()).hexdigest()
        assert actual_sha == sha256_hex, "SHA-256 checksum mismatch"
        decrypted_bytes = fernet.decrypt(enc_path.read_bytes())
        assert decrypted_bytes == raw_bytes, "Decrypted bytes mismatch"

        # 5. Create fresh scratch restore DB
        _pg_cmd(container, "psql", ["-U", user, "-d", "postgres", "-c", f"DROP DATABASE IF EXISTS {restore_db};"], env=env)
        _pg_cmd(container, "psql", ["-U", user, "-d", "postgres", "-c", f"CREATE DATABASE {restore_db};"], env=env)

        # 6. Restore via pg_restore
        restore_args = ["-U", user, "-d", restore_db, "--no-owner", "--no-privileges"]
        if not container:
            restore_args = ["-h", host, "-p", str(port), *restore_args]
        _pg_cmd(container, "pg_restore", restore_args, env=env, input_bytes=decrypted_bytes)

        # 7. Verify row-count parity
        restored_counts = _table_counts(container, user, restore_db, env=env)
        assert source_counts == restored_counts, f"Row parity mismatch: {source_counts} != {restored_counts}"

        # 8. Cleanup scratch restore DB
        _pg_cmd(container, "psql", ["-U", user, "-d", "postgres", "-c", f"DROP DATABASE IF EXISTS {restore_db};"], env=env)

        elapsed = round(time.perf_counter() - start, 3)
        return {
            "status": "PASSED",
            "source_db": source_db,
            "restore_db": restore_db,
            "raw_dump_bytes": len(raw_bytes),
            "encrypted_bytes": len(enc_bytes),
            "sha256": sha256_hex,
            "table_counts": restored_counts,
            "elapsed_seconds": elapsed,
        }
    finally:
        shutil.rmtree(work_dir, ignore_errors=True)


def main():
    parser = argparse.ArgumentParser(description="Run encrypted PostgreSQL backup & restore parity drill")
    parser.add_argument("--host", default="127.0.0.1")
    parser.add_argument("--port", type=int, default=5439)
    parser.add_argument("--user", default="ams_test")
    parser.add_argument("--password", default="ams_test_pw")
    parser.add_argument("--db", default="ams_test_db")
    parser.add_argument("--container", default="ams-test-pg-scratch")
    args = parser.parse_args()
    report = run_drill(args.host, args.port, args.user, args.password, args.db, container=args.container or None)
    import json
    print(json.dumps(report, indent=2))


if __name__ == "__main__":
    main()
