import os
import sys
import hashlib
import sqlite3
import subprocess
import tarfile
import tempfile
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
            help="Allow replacing the data in a target database that already has tables."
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

        parser.add_argument(
            '--media-dir',
            type=str,
            default=None,
            help="For an ams_media_* archive: folder to restore the uploaded files into (normally MEDIA_ROOT)."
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
            # Never next to the backup: that may be a shared folder, and this copy is readable by anyone.
            handle, name = tempfile.mkstemp(prefix='ams_restore_')
            os.close(handle)
            temp_decrypted_file = Path(name)
            self.stdout.write(f"🔓 Decrypting AES-256-GCM backup...")
            try:
                decrypt_backup_file(input_file, temp_decrypted_file, passphrase)
                restore_source_file = temp_decrypted_file
            except ValueError as ve:
                temp_decrypted_file.unlink(missing_ok=True)
                raise CommandError(str(ve))

        db_conf = settings.DATABASES.get('default', {})
        engine = db_conf.get('ENGINE', '')

        try:
            if input_file.name.startswith('ams_media_'):
                media_dir = Path(options['media_dir'] or settings.MEDIA_ROOT)
                media_dir.mkdir(parents=True, exist_ok=True)
                with tarfile.open(restore_source_file, 'r:gz') as archive:
                    members = [m for m in archive.getmembers() if m.name.startswith('media/')]
                    for member in members:
                        member.name = member.name[len('media/'):]
                    archive.extractall(media_dir, members=members, filter='data')
                files = sum(m.isfile() for m in members)
                self.stdout.write(self.style.SUCCESS(f"Restored {files} uploaded file(s) to {media_dir}"))
            elif 'sqlite' in engine:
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

                if not options['allow_overwrite']:
                    try:
                        found = subprocess.run(
                            ['psql', '-h', host, '-p', port, '-U', user, '-d', db_name, '-At', '-c',
                             "SELECT count(*) FROM information_schema.tables WHERE table_schema = 'public'"],
                            env=env, capture_output=True, text=True, check=True).stdout.strip()
                    except FileNotFoundError:
                        raise CommandError("psql executable not found in PATH. Install PostgreSQL client tools.")
                    except subprocess.CalledProcessError as e:
                        raise CommandError(f"Cannot open target database '{db_name}': {e.stderr.strip()}")
                    if found != '0':
                        raise CommandError(
                            f"Target database '{db_name}' already has {found} tables, and restoring replaces their data. "
                            f"Pass --allow-overwrite to confirm, or use --target-db with an empty database."
                        )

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
                        # A newer pg_restore sets parameters an older server does not know (transaction_timeout).
                        # Only that is harmless: any other error means data is missing.
                        errors = [line for line in proc.stderr.splitlines() if 'error:' in line]
                        real = [line for line in errors if 'unrecognized configuration parameter' not in line]
                        if real or not errors:
                            raise CommandError(f"pg_restore failed. The target database is incomplete: {proc.stderr.strip()[:2000]}")
                        self.stdout.write(self.style.WARNING("pg_restore skipped a setting this server version does not support (harmless)."))
                except FileNotFoundError:
                    raise CommandError("pg_restore executable not found in PATH. Install PostgreSQL client tools.")

                self.stdout.write(self.style.SUCCESS(f"Successfully restored PostgreSQL database '{db_name}'"))
            else:
                raise CommandError(f"Unsupported database engine for restore: {engine}")
        finally:
            if temp_decrypted_file and temp_decrypted_file.exists():
                temp_decrypted_file.unlink()
