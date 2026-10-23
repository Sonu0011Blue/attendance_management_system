"""
Long-Running Asynchronous Notification Worker Daemon (PROD-OPS-01 / DEFECT-OPS-01).

Polls NotificationOutbox for pending messages, dispatches emails via configured provider,
and manages retry lifecycles with permanent dead-letter handling.
Supports graceful shutdown on SIGINT/SIGTERM for Docker and systemd deployments.
Includes filesystem-based heartbeat logging and health probe CLI (--check-health).
"""
import os
import sys
import json
import time
import signal
import logging
from datetime import datetime, timezone
from django.core.management.base import BaseCommand
from apps.notifications.services import process_outbox_queue

logger = logging.getLogger(__name__)

DEFAULT_HEARTBEAT_PATH = os.environ.get(
    'NOTIFICATION_WORKER_HEARTBEAT_FILE',
    os.path.join(os.environ.get('TEMP', os.environ.get('TMPDIR', '/tmp')), 'ams_notification_worker_heartbeat.json')
)

class Command(BaseCommand):
    help = "Runs the continuous background notification worker daemon with graceful shutdown and health probes."

    def __init__(self, *args, **kwargs):
        super().__init__(*args, **kwargs)
        self.running = True

    def _handle_shutdown(self, signum, frame):
        self.stdout.write(self.style.WARNING(f"\nReceived signal {signum}. Initiating graceful shutdown..."))
        self.running = False

    def add_arguments(self, parser):
        parser.add_argument(
            '--poll-interval',
            type=int,
            default=10,
            help='Polling interval in seconds between outbox sweeps (default: 10)'
        )
        parser.add_argument(
            '--batch-size',
            type=int,
            default=50,
            help='Maximum number of notifications to dispatch per batch (default: 50)'
        )
        parser.add_argument(
            '--max-retries',
            type=int,
            default=3,
            help='Maximum retry count before marking a notification as permanently dead-lettered (default: 3)'
        )
        parser.add_argument(
            '--max-iterations',
            type=int,
            default=None,
            help='Maximum polling iterations before exit (useful for testing or batch runs)'
        )
        parser.add_argument(
            '--heartbeat-file',
            type=str,
            default=DEFAULT_HEARTBEAT_PATH,
            help='File path for heartbeat status logging (default: $NOTIFICATION_WORKER_HEARTBEAT_FILE or /tmp/ams_notification_worker_heartbeat.json)'
        )
        parser.add_argument(
            '--check-health',
            action='store_true',
            help='Health probe flag: inspects heartbeat file and exits with 0 (healthy) or 1 (unhealthy)'
        )
        parser.add_argument(
            '--max-stale',
            type=int,
            default=60,
            help='Maximum age of heartbeat in seconds before health check fails (default: 60)'
        )

    def _write_heartbeat(self, file_path, status, iterations, dispatched_total, last_error=None):
        try:
            data = {
                "status": status,
                "timestamp": time.time(),
                "iso_timestamp": datetime.now(timezone.utc).isoformat(),
                "pid": os.getpid(),
                "iterations": iterations,
                "dispatched_total": dispatched_total,
                "last_error": last_error,
            }
            os.makedirs(os.path.dirname(os.path.abspath(file_path)), exist_ok=True)
            tmp_path = f"{file_path}.tmp.{os.getpid()}"
            with open(tmp_path, "w", encoding="utf-8") as f:
                json.dump(data, f)
            if os.path.exists(file_path):
                os.replace(tmp_path, file_path)
            else:
                os.rename(tmp_path, file_path)
        except Exception as e:
            logger.warning("Could not write worker heartbeat file %s: %s", file_path, str(e))

    def _execute_health_check(self, file_path, max_stale):
        if not os.path.exists(file_path):
            self.stderr.write(self.style.ERROR(f"Healthcheck failed: Heartbeat file {file_path} does not exist."))
            sys.exit(1)

        try:
            with open(file_path, "r", encoding="utf-8") as f:
                data = json.load(f)
        except Exception as e:
            self.stderr.write(self.style.ERROR(f"Healthcheck failed: Cannot read heartbeat file: {e}"))
            sys.exit(1)

        last_timestamp = data.get("timestamp", 0)
        age = time.time() - last_timestamp
        status = data.get("status", "unknown")

        if status != "running":
            self.stderr.write(self.style.ERROR(f"Healthcheck failed: Worker status is '{status}', not 'running'."))
            sys.exit(1)

        if age > max_stale:
            self.stderr.write(self.style.ERROR(
                f"Healthcheck failed: Worker heartbeat is stale ({age:.1f}s old, threshold: {max_stale}s)."
            ))
            sys.exit(1)

        self.stdout.write(self.style.SUCCESS(
            f"Healthcheck OK: Worker running, heartbeat age={age:.1f}s, iterations={data.get('iterations', 0)}, dispatched={data.get('dispatched_total', 0)}."
        ))
        sys.exit(0)

    def handle(self, *args, **options):
        heartbeat_file = options['heartbeat_file']
        check_health = options['check_health']
        max_stale = options['max_stale']

        if check_health:
            self._execute_health_check(heartbeat_file, max_stale)
            return

        # Register signal handlers for graceful shutdown
        signal.signal(signal.SIGINT, self._handle_shutdown)
        signal.signal(signal.SIGTERM, self._handle_shutdown)

        poll_interval = options['poll_interval']
        batch_size = options['batch_size']
        max_retries = options['max_retries']
        max_iterations = options['max_iterations']

        self.stdout.write(self.style.SUCCESS(
            f"Starting AMS Notification Worker [Poll interval: {poll_interval}s, Batch: {batch_size}, Max retries: {max_retries}, Heartbeat: {heartbeat_file}]"
        ))

        iterations = 0
        total_dispatched = 0
        last_error = None

        # Initial heartbeat
        self._write_heartbeat(heartbeat_file, "running", iterations, total_dispatched)

        try:
            while self.running:
                iterations += 1
                try:
                    dispatched = process_outbox_queue(batch_size=batch_size, max_retries=max_retries)
                    total_dispatched += dispatched
                    last_error = None
                    if dispatched > 0:
                        self.stdout.write(self.style.SUCCESS(f"[{time.strftime('%X')}] Dispatched {dispatched} notification(s)."))
                except Exception as e:
                    last_error = str(e)
                    logger.error("Error during notification worker processing sweep: %s", str(e), exc_info=True)
                    self.stderr.write(self.style.ERROR(f"Error during sweep: {e}"))

                # Write heartbeat after sweep
                self._write_heartbeat(heartbeat_file, "running", iterations, total_dispatched, last_error=last_error)

                if max_iterations and iterations >= max_iterations:
                    self.stdout.write(self.style.NOTICE(f"Reached max iterations ({max_iterations}). Terminating worker."))
                    break

                # Sleep in 1-second increments so shutdown signal responds immediately
                for _ in range(poll_interval):
                    if not self.running:
                        break
                    time.sleep(1)
        finally:
            self._write_heartbeat(heartbeat_file, "stopped", iterations, total_dispatched, last_error=last_error)

        self.stdout.write(self.style.SUCCESS("AMS Notification Worker cleanly stopped."))
