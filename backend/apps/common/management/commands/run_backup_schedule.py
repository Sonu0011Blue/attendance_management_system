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
from datetime import datetime, timezone, timedelta
from django.core.management.base import BaseCommand
from django.core.management import call_command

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

    def _execute_backup(self, retention_days, offsite_path, output_dir):
        self.stdout.write(self.style.SUCCESS(f"[{datetime.now().strftime('%Y-%m-%d %H:%M:%S')}] Executing scheduled database backup..."))
        try:
            kwargs = {
                'encrypt': True,
                'retention_days': retention_days,
            }
            if offsite_path:
                kwargs['offsite_path'] = offsite_path
            if output_dir:
                kwargs['output_dir'] = output_dir

            call_command('backup_database', **kwargs)
            self.stdout.write(self.style.SUCCESS("Scheduled database backup cycle completed successfully."))
        except Exception as e:
            logger.error("Automated backup failed: %s", str(e), exc_info=True)
            self.stderr.write(self.style.ERROR(f"Backup execution error: {e}"))

    def handle(self, *args, **options):
        run_once = options['run_once']
        retention_days = options['retention_days']
        offsite_path = options['offsite_path']
        output_dir = options['output_dir']

        if run_once:
            self._execute_backup(retention_days, offsite_path, output_dir)
            return

        signal.signal(signal.SIGINT, self._handle_shutdown)
        signal.signal(signal.SIGTERM, self._handle_shutdown)

        schedule_hour = options['schedule_hour']
        schedule_minute = options['schedule_minute']

        self.stdout.write(self.style.SUCCESS(
            f"Starting AMS Backup Scheduler [Target: {schedule_hour:02d}:{schedule_minute:02d} daily, Retention: {retention_days}d]"
        ))

        last_executed_day = None

        while self.running:
            # Check current time
            now = datetime.now()
            current_day = now.date()

            if (now.hour == schedule_hour and
                now.minute == schedule_minute and
                last_executed_day != current_day):
                self._execute_backup(retention_days, offsite_path, output_dir)
                last_executed_day = current_day

            # Sleep in 5-second intervals to allow responsive shutdown
            for _ in range(12):
                if not self.running:
                    break
                time.sleep(5)

        self.stdout.write(self.style.SUCCESS("AMS Backup Scheduler cleanly stopped."))
