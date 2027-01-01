"""
Automated Scheduled Encrypted Daily Backup Daemon (OPS-BACKUP-01 / OPS-DR).

Runs daily encrypted backups at 02:00 Asia/Kolkata (configurable),
enforces retention pruning, writes SHA-256 checksums, and syncs to offsite storage.
Supports graceful shutdown on SIGINT/SIGTERM for Docker and systemd deployments.
"""
import os
import time
import signal
import logging
from pathlib import Path
from datetime import datetime, timezone, timedelta
from django.core.management.base import BaseCommand, CommandError
from django.core.management import call_command
from django.conf import settings

logger = logging.getLogger(__name__)

class Command(BaseCommand):
    help = "Runs the automated daily database backup scheduler daemon."

    def __init__(self, *args, **kwargs):
        super().__init__(*args, **kwargs)
        self.running = True

    def _handle_shutdown(self, signum, frame):
        self.stdout.write(self.style.WARNING(f"\nReceived signal {signum}. Stopping backup scheduler..."))
        self.running = False

    def add_arguments(self, parser):
        parser.add_argument(
            '--schedule-hour',
            type=int,
            default=int(os.getenv('BACKUP_SCHEDULE_HOUR', '2')),
            help='Hour of day (0-23) to trigger backup (default: 2, 02:00)'
        )
        parser.add_argument(
            '--schedule-minute',
            type=int,
            default=int(os.getenv('BACKUP_SCHEDULE_MINUTE', '0')),
            help='Minute (0-59) to trigger backup (default: 0)'
        )
        parser.add_argument(
            '--run-once',
            action='store_true',
            help='Execute one backup cycle immediately and exit (useful for cron, testing, or manual triggers)'
        )
        parser.add_argument(
            '--retention-days',
            type=int,
            default=int(os.getenv('BACKUP_RETENTION_DAYS', '7')),
            help='Number of days to retain backups (default: 7)'
        )
        parser.add_argument(
            '--offsite-path',
            type=str,
            default=os.getenv('BACKUP_OFFSITE_PATH'),
            help='Offsite directory destination for replicated backups'
        )
        parser.add_argument(
            '--output-dir',
            type=str,
            default=None,
            help='Custom output directory for local backups'
        )
        parser.add_argument('--include-media', action='store_true', help='Also back up uploaded files')

    def _execute_backup(self, retention_days, offsite_path, output_dir, include_media=False):
        self.stdout.write(self.style.SUCCESS(f"[{datetime.now().strftime('%Y-%m-%d %H:%M:%S')}] Executing scheduled database backup..."))
        try:
            kwargs = {
                'encrypt': True,
                'retention_days': retention_days,
            }
            if include_media:
                kwargs['include_media'] = True
            if offsite_path:
                kwargs['offsite_path'] = offsite_path
            if output_dir:
                kwargs['output_dir'] = output_dir

            call_command('backup_database', **kwargs)
            self.stdout.write(self.style.SUCCESS("Scheduled database backup cycle completed successfully."))
            return True
        except Exception as e:
            logger.error("Automated backup failed: %s", str(e), exc_info=True)
            self.stderr.write(self.style.ERROR(f"Backup execution error: {e}"))
            return False

    @staticmethod
    def _next_run(now, hour, minute):
        due = now.replace(hour=hour, minute=minute, second=0, microsecond=0)
        return due if due > now else due + timedelta(days=1)

    @staticmethod
    def _has_recent_backup(output_dir):
        folder = Path(output_dir) if output_dir else settings.BASE_DIR / 'backups'
        cutoff = time.time() - 24 * 3600
        return any(f.stat().st_mtime > cutoff for f in folder.glob('ams_*.dump.enc'))

    def handle(self, *args, **options):
        run_once = options['run_once']
        retention_days = options['retention_days']
        offsite_path = options['offsite_path']
        output_dir = options['output_dir']
        include_media = options['include_media']

        if run_once:
            if not self._execute_backup(retention_days, offsite_path, output_dir, include_media):
                raise CommandError('Backup failed. See the error above.')
            return

        signal.signal(signal.SIGINT, self._handle_shutdown)
        signal.signal(signal.SIGTERM, self._handle_shutdown)

        schedule_hour = options['schedule_hour']
        schedule_minute = options['schedule_minute']

        self.stdout.write(self.style.SUCCESS(
            f"Starting AMS Backup Scheduler [Target: {schedule_hour:02d}:{schedule_minute:02d} daily, Retention: {retention_days}d]"
        ))

        # Compare against the next due time rather than one exact minute: a slow loop would skip that night.
        # Start with a backup if there is none from the last day, so a restart at 02:00 does not skip one either.
        next_run = self._next_run(datetime.now(), schedule_hour, schedule_minute)
        if not self._has_recent_backup(output_dir):
            next_run = datetime.now()
        failures = 0

        while self.running:
            now = datetime.now()
            if now >= next_run:
                if self._execute_backup(retention_days, offsite_path, output_dir, include_media):
                    failures = 0
                    next_run = self._next_run(datetime.now(), schedule_hour, schedule_minute)
                else:
                    # Each attempt may leave a local copy, so stop after three and wait for the next night.
                    failures = (failures + 1) % 3
                    next_run = (datetime.now() + timedelta(minutes=30) if failures
                                else self._next_run(datetime.now(), schedule_hour, schedule_minute))
                    self.stderr.write(self.style.ERROR(f"Next backup attempt: {next_run:%Y-%m-%d %H:%M}."))

            # Sleep in 5-second intervals to allow responsive shutdown
            for _ in range(12):
                if not self.running:
                    break
                time.sleep(5)

        self.stdout.write(self.style.SUCCESS("AMS Backup Scheduler cleanly stopped."))
