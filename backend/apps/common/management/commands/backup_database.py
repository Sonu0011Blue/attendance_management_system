import os
import sys
import time
import shutil
import hashlib
import sqlite3
import subprocess
import tarfile
from datetime import datetime
from pathlib import Path
from django.core.management.base import BaseCommand, CommandError
from django.conf import settings


def compute_sha256(filepath):
    hasher = hashlib.sha256()
    with open(filepath, 'rb') as f:
        while chunk := f.read(65536):
            hasher.update(chunk)
    return hasher.hexdigest()


def prune_old_backups(backup_dir: Path, retention_days: int, stdout=None):
    if retention_days <= 0:
        return 0
    now = time.time()
    cutoff = now - (retention_days * 86400)
    pruned_count = 0
    for f in backup_dir.glob("ams_*"):
        if f.is_file() and f.stat().st_mtime < cutoff:
            try:
                f.unlink()
                pruned_count += 1
                if stdout:
                    stdout.write(f"Pruned stale backup file: {f.name}")
            except Exception as e:
                if stdout:
                    stdout.write(f"Warning: could not prune {f.name}: {e}")
    return pruned_count


class Command(BaseCommand):
    help = "Creates an atomic, verified backup of the database (SQLite or PostgreSQL) with SHA-256 checksum."

    def add_arguments(self, parser):
        parser.add_argument(
            '--output-dir',
            type=str,
            default=None,
            help="Directory to save the backup file. Defaults to 'backups/' in BASE_DIR."
        )
        parser.add_argument(
            '--output-file',
            type=str,
            default=None,
            help="Explicit path to output backup file."
        )
        parser.add_argument(
            '--no-checksum',
            action='store_true',
            help="Skip generating .sha256 checksum file."
        )
        parser.add_argument(
            '--encrypt',
            action='store_true',
            help="Encrypt backup file with AES-256-GCM (PROD-OPS-02)."
        )
        parser.add_argument(
            '--passphrase',
            type=str,
            default=None,
            help="Passphrase for AES-256-GCM encryption (or use BACKUP_ENCRYPTION_KEY env var)."
        )
        parser.add_argument(
            '--retention-days',
            type=int,
            default=int(os.getenv('BACKUP_RETENTION_DAYS', '7')),
            help="Number of days of backups to retain in local output-dir (default: 7, 0 to disable pruning)."
        )
        parser.add_argument(
            '--offsite-path',
            type=str,
            default=os.getenv('BACKUP_OFFSITE_PATH'),
            help="Filesystem directory for offsite replication destination."
        )
        parser.add_argument(
            '--include-media',
            action='store_true',
            help="Also archive uploaded files (correction and escalation evidence, logos). The database only stores their names."
        )
        parser.add_argument(
            '--s3-bucket',
            type=str,
            default=os.getenv('BACKUP_S3_BUCKET'),
            help="S3 bucket name for cloud disaster recovery sync."
        )

    def handle(self, *args, **options):
        db_conf = settings.DATABASES.get('default', {})
        engine = db_conf.get('ENGINE', '')

        timestamp = datetime.now().strftime('%Y%m%d_%H%M%S')
        out_dir = Path(options['output_dir']) if options['output_dir'] else settings.BASE_DIR / 'backups'
        out_dir.mkdir(parents=True, exist_ok=True)

        if 'sqlite' in engine:
            db_path = Path(db_conf.get('NAME'))
            if not db_path.exists():
                raise CommandError(f"SQLite database file not found at: {db_path}")

            if options['output_file']:
                target_file = Path(options['output_file'])
                target_file.parent.mkdir(parents=True, exist_ok=True)
            else:
                target_file = out_dir / f"ams_sqlite_{timestamp}.dump"

            self.stdout.write(f"Backing up SQLite database from {db_path} to {target_file}...")
            # Use SQLite native online backup API for complete transaction safety
            src_conn = sqlite3.connect(str(db_path))
            dst_conn = sqlite3.connect(str(target_file))
            try:
                with dst_conn:
                    src_conn.backup(dst_conn)
            finally:
                dst_conn.close()
                src_conn.close()

            # Verify integrity of backup
            verify_conn = sqlite3.connect(str(target_file))
            cursor = verify_conn.cursor()
            cursor.execute("PRAGMA integrity_check")
            integrity = cursor.fetchone()[0]
            verify_conn.close()
            if integrity != "ok":
                raise CommandError(f"Backup failed SQLite integrity check: {integrity}")

        elif 'postgresql' in engine:
            db_name = db_conf.get('NAME')
            user = db_conf.get('USER', 'postgres')
            host = db_conf.get('HOST', 'localhost')
            port = str(db_conf.get('PORT', 5432))
            password = db_conf.get('PASSWORD', '')

            if options['output_file']:
                target_file = Path(options['output_file'])
                target_file.parent.mkdir(parents=True, exist_ok=True)
            else:
                target_file = out_dir / f"ams_pg_{db_name}_{timestamp}.dump"

            self.stdout.write(f"Backing up PostgreSQL database {db_name} to {target_file}...")

            env = os.environ.copy()
            if password:
                env['PGPASSWORD'] = password

            cmd = [
                'pg_dump',
                '-h', host,
                '-p', port,
                '-U', user,
                '-Fc',
                '-f', str(target_file),
                db_name
            ]
            try:
                subprocess.run(cmd, env=env, check=True, capture_output=True, text=True)
            except FileNotFoundError:
                raise CommandError("pg_dump executable not found in PATH. Install PostgreSQL client tools.")
            except subprocess.CalledProcessError as e:
                raise CommandError(f"pg_dump failed with error: {e.stderr}")
        else:
            raise CommandError(f"Unsupported database engine for backup: {engine}")

        passphrase = options.get('passphrase') or os.getenv('BACKUP_ENCRYPTION_KEY') or os.getenv('BACKUP_GPG_PASSPHRASE')
        should_encrypt = options.get('encrypt') or bool(passphrase)

        if should_encrypt:
            if not passphrase:
                raise CommandError("Encryption requested but no passphrase provided via --passphrase or BACKUP_ENCRYPTION_KEY.")
            from apps.common.crypto_backup import encrypt_backup_file
            enc_file = target_file.with_name(target_file.name + '.enc')
            self.stdout.write(f"🔒 Encrypting backup with AES-256-GCM to {enc_file}...")
            encrypt_backup_file(target_file, enc_file, passphrase)
            target_file.unlink()  # Remove unencrypted plain dump
            target_file = enc_file

        artifacts = self._finish_artifact(target_file, options)

        if options.get('include_media'):
            media_file = target_file.parent / f"ams_media_{timestamp}.tar.gz"
            media_root = Path(settings.MEDIA_ROOT)
            with tarfile.open(media_file, 'w:gz') as archive:
                if media_root.exists():
                    archive.add(media_root, arcname='media')
            if should_encrypt:
                enc_media = media_file.with_name(media_file.name + '.enc')
                encrypt_backup_file(media_file, enc_media, passphrase)
                media_file.unlink()
                media_file = enc_media
            artifacts += self._finish_artifact(media_file, options)

        # Prune older backups according to retention policy (OPS-BACKUP-01)
        retention_days = options.get('retention_days', 7)
        if retention_days > 0:
            pruned = prune_old_backups(out_dir, retention_days, stdout=self.stdout)
            if pruned > 0:
                self.stdout.write(self.style.SUCCESS(f"Retention policy: Pruned {pruned} backup file(s) older than {retention_days} days."))

        # Replicate to offsite destination if configured (OPS-DR)
        # Off-site failures are raised: a backup that exists only on the server it protects is not a success.
        problems = []
        offsite_path = options.get('offsite_path')
        if offsite_path:
            try:
                dest_dir = Path(offsite_path)
                dest_dir.mkdir(parents=True, exist_ok=True)
                for artifact in artifacts:
                    copied = shutil.copy2(artifact, dest_dir / artifact.name)
                    if compute_sha256(copied) != compute_sha256(artifact):
                        raise OSError(f"{artifact.name} is corrupt after copying")
                prune_old_backups(dest_dir, retention_days, stdout=self.stdout)
                self.stdout.write(self.style.SUCCESS(f"Offsite sync: Successfully replicated backup to {dest_dir}."))
            except OSError as e:
                problems.append(f"Offsite sync failed to {offsite_path}: {e}")

        s3_bucket = options.get('s3_bucket')
        if s3_bucket:
            try:
                import boto3
                s3_client = boto3.client('s3', endpoint_url=os.getenv('BACKUP_S3_ENDPOINT') or None)
                for artifact in artifacts:
                    s3_client.upload_file(str(artifact), s3_bucket, f"backups/{artifact.name}")
                self.stdout.write(self.style.SUCCESS(f"S3 sync: Uploaded {len(artifacts)} file(s) to s3://{s3_bucket}/backups/"))
            except ImportError:
                problems.append("S3 sync requested but 'boto3' is not installed.")
            except Exception as e:
                problems.append(f"S3 sync failed: {e}")

        if problems:
            raise CommandError(f"Local backup {target_file} was created, but: " + ' '.join(problems))

        return str(target_file)

    def _finish_artifact(self, path, options):
        """Reports one backup file and writes its checksum. Returns the files that make up the backup."""
        checksum = compute_sha256(path)
        self.stdout.write(self.style.SUCCESS(f"Backup created: {path} ({path.stat().st_size} bytes)"))
        self.stdout.write(f"SHA-256 Checksum: {checksum}")
        if options['no_checksum']:
            return [path]
        checksum_file = path.with_suffix(path.suffix + '.sha256')
        checksum_file.write_text(f"{checksum}  {path.name}\n")
        self.stdout.write(self.style.SUCCESS(f"Checksum file written: {checksum_file}"))
        return [path, checksum_file]
