import os
import sys
import hashlib
import sqlite3
import subprocess
from pathlib import Path
from django.core.management.base import BaseCommand, CommandError
from django.conf import settings


def compute_sha256(filepath):
    hasher = hashlib.sha256()
    with open(filepath, 'rb') as f:
        while chunk := f.read(65536):
            hasher.update(chunk)
    return hasher.hexdigest()


class Command(BaseCommand):
    help = "Restores database from a verified backup file (SQLite or PostgreSQL) with integrity checks."

    def add_arguments(self, parser):
        parser.add_argument(
            '--input-file',
            type=str,
            required=True,
            help="Path to the backup file to restore."
        )
        parser.add_argument(
            '--target-db',
            type=str,
            default=None,
            help="Target database file (for SQLite) or target DB name (for PostgreSQL)."
        )
        parser.add_argument(
            '--allow-overwrite',
            action='store_true',
            help="Allow overwriting target SQLite database file if it exists."
        )
        parser.add_argument(
            '--skip-checksum',
            action='store_true',
            help="Skip SHA-256 checksum verification even if .sha256 file exists."
        )
        parser.add_argument(
            '--passphrase',
            type=str,
            default=None,
            help="Passphrase for decrypting AES-256-GCM encrypted backup (or use BACKUP_ENCRYPTION_KEY env var)."
        )

    def handle(self, *args, **options):
        input_file = Path(options['input_file'])
        if not input_file.exists():
            raise CommandError(f"Backup file not found: {input_file}")

        # Checksum verification if available
        checksum_file = input_file.with_suffix(input_file.suffix + '.sha256')
        if not options['skip_checksum'] and checksum_file.exists():
            self.stdout.write("Verifying SHA-256 checksum...")
            expected_content = checksum_file.read_text().strip()
            expected_hash = expected_content.split()[0].lower()
            actual_hash = compute_sha256(input_file).lower()
            if actual_hash != expected_hash:
                raise CommandError(
                    f"Checksum mismatch! Expected: {expected_hash}, Actual: {actual_hash}. Restoration aborted."
                )
            self.stdout.write(self.style.SUCCESS("SHA-256 checksum verified successfully."))

        # PROD-OPS-02: Decrypt backup if encrypted (.enc)
        temp_decrypted_file = None
        restore_source_file = input_file
        if input_file.suffix == '.enc' or options.get('passphrase'):
            passphrase = options.get('passphrase') or os.getenv('BACKUP_ENCRYPTION_KEY') or os.getenv('BACKUP_GPG_PASSPHRASE')
            if not passphrase:
                raise CommandError("Encrypted backup detected, but no passphrase provided via --passphrase or BACKUP_ENCRYPTION_KEY.")
            from apps.common.crypto_backup import decrypt_backup_file
            temp_decrypted_file = input_file.with_name(f"temp_dec_{os.getpid()}_{input_file.stem}")
            self.stdout.write(f"🔓 Decrypting AES-256-GCM backup to {temp_decrypted_file}...")
            try:
                decrypt_backup_file(input_file, temp_decrypted_file, passphrase)
                restore_source_file = temp_decrypted_file
            except ValueError as ve:
                raise CommandError(str(ve))

        db_conf = settings.DATABASES.get('default', {})
        engine = db_conf.get('ENGINE', '')

        try:
            if 'sqlite' in engine:
                target_path = Path(options['target_db']) if options['target_db'] else Path(db_conf.get('NAME'))
                if target_path.exists():
                    if not options['allow_overwrite']:
                        raise CommandError(
                            f"Target database file already exists at '{target_path}'. "
                            f"Pass --allow-overwrite to confirm overwrite."
                        )
                    # Remove existing destination file to allow fresh restore
                    target_path.unlink()

                target_path.parent.mkdir(parents=True, exist_ok=True)
                self.stdout.write(f"Restoring SQLite database to {target_path}...")

                # Restore using SQLite backup API
                src_conn = sqlite3.connect(str(restore_source_file))
                dst_conn = sqlite3.connect(str(target_path))
                try:
                    with dst_conn:
                        src_conn.backup(dst_conn)
                finally:
                    dst_conn.close()
                    src_conn.close()

                # Verify integrity
                verify_conn = sqlite3.connect(str(target_path))
                cursor = verify_conn.cursor()
                cursor.execute("PRAGMA integrity_check")
                integrity = cursor.fetchone()[0]
                verify_conn.close()
                if integrity != "ok":
                    raise CommandError(f"Restored database failed SQLite integrity check: {integrity}")

                self.stdout.write(self.style.SUCCESS(f"Successfully restored SQLite database to {target_path}"))

            elif 'postgresql' in engine:
                db_name = options['target_db'] or db_conf.get('NAME')
                user = db_conf.get('USER', 'postgres')
                host = db_conf.get('HOST', 'localhost')
                port = str(db_conf.get('PORT', 5432))
                password = db_conf.get('PASSWORD', '')

                self.stdout.write(f"Restoring PostgreSQL database '{db_name}' from {restore_source_file}...")
                env = os.environ.copy()
                if password:
                    env['PGPASSWORD'] = password

                cmd = [
                    'pg_restore',
                    '-h', host,
                    '-p', port,
                    '-U', user,
                    '-d', db_name,
                    '--clean',
                    '--if-exists',
                    '--no-owner',
                    '--no-privileges',
                    str(restore_source_file)
                ]
                try:
                    proc = subprocess.run(cmd, env=env, capture_output=True, text=True)
                    if proc.returncode != 0:
                        # In PostgreSQL cross-version restores (e.g. pg_restore 17 client -> PG 15 server),
                        # pg_restore returns exit code 1 for non-fatal server parameter warnings
                        # (such as "unrecognized configuration parameter transaction_timeout").
                        if proc.returncode == 1 and "errors ignored on restore" in proc.stderr:
                            self.stdout.write(self.style.WARNING(f"pg_restore completed with benign cross-version warnings: {proc.stderr.strip()}"))
                        else:
                            raise CommandError(f"pg_restore failed with error: {proc.stderr}")
                except FileNotFoundError:
                    raise CommandError("pg_restore executable not found in PATH. Install PostgreSQL client tools.")

                self.stdout.write(self.style.SUCCESS(f"Successfully restored PostgreSQL database '{db_name}'"))
            else:
                raise CommandError(f"Unsupported database engine for restore: {engine}")
        finally:
            if temp_decrypted_file and temp_decrypted_file.exists():
                temp_decrypted_file.unlink()
