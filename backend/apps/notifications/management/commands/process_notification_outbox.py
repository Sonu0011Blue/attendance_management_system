"""
Management command to process pending notifications from the outbox queue.
Dispatches emails via the configured provider (Console, SMTP, etc.)
"""
from django.core.management.base import BaseCommand
from apps.notifications.services import process_outbox_queue

class Command(BaseCommand):
    help = "Dispatches queued notifications (statutory 75% alerts, correction updates)."

    def add_arguments(self, parser):
        parser.add_argument(
            '--batch-size',
            type=int,
            default=50,
            help='Maximum number of outbox items to process per run (default: 50)'
        )
        parser.add_argument(
            '--max-retries',
            type=int,
            default=3,
            help='Maximum retry attempts per failed item (default: 3)'
        )

    def handle(self, *args, **options):
        batch_size = options['batch_size']
        max_retries = options['max_retries']
        self.stdout.write(f"Processing notification outbox (batch size: {batch_size}, max retries: {max_retries})...")
        dispatched = process_outbox_queue(batch_size=batch_size, max_retries=max_retries)
        self.stdout.write(self.style.SUCCESS(f"Successfully processed outbox: {dispatched} notification(s) dispatched."))
