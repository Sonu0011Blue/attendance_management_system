"""
Long-Running Asynchronous Notification Worker Daemon (PROD-OPS-01).

Polls NotificationOutbox for pending messages, dispatches emails via configured provider,
and manages retry lifecycles with permanent dead-letter handling.
Supports graceful shutdown on SIGINT/SIGTERM for Docker and systemd deployments.
"""
import time
import signal
import logging
from django.core.management.base import BaseCommand
from apps.notifications.services import process_outbox_queue

logger = logging.getLogger(__name__)

class Command(BaseCommand):
    help = "Runs the continuous background notification worker daemon with graceful shutdown."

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

    def handle(self, *args, **options):
        # Register signal handlers for graceful shutdown
        signal.signal(signal.SIGINT, self._handle_shutdown)
        signal.signal(signal.SIGTERM, self._handle_shutdown)

        poll_interval = options['poll_interval']
        batch_size = options['batch_size']
        max_retries = options['max_retries']
        max_iterations = options['max_iterations']

        self.stdout.write(self.style.SUCCESS(
            f"Starting AMS Notification Worker [Poll interval: {poll_interval}s, Batch: {batch_size}, Max retries: {max_retries}]"
        ))

        iterations = 0
        while self.running:
            iterations += 1
            try:
                dispatched = process_outbox_queue(batch_size=batch_size, max_retries=max_retries)
                if dispatched > 0:
                    self.stdout.write(self.style.SUCCESS(f"[{time.strftime('%X')}] Dispatched {dispatched} notification(s)."))
            except Exception as e:
                logger.error("Error during notification worker processing sweep: %s", str(e), exc_info=True)
                self.stderr.write(self.style.ERROR(f"Error during sweep: {e}"))

            if max_iterations and iterations >= max_iterations:
                self.stdout.write(self.style.NOTICE(f"Reached max iterations ({max_iterations}). Terminating worker."))
                break

            # Sleep in 1-second increments so shutdown signal responds immediately
            for _ in range(poll_interval):
                if not self.running:
                    break
                time.sleep(1)

        self.stdout.write(self.style.SUCCESS("AMS Notification Worker cleanly stopped."))
