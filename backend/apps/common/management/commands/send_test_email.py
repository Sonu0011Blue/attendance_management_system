from django.conf import settings
from django.core.management.base import BaseCommand, CommandError

from apps.notifications.services import get_email_service


class Command(BaseCommand):
    help = "Sends one real email through the configured provider, to prove login codes and warnings will arrive."

    def add_arguments(self, parser):
        parser.add_argument('--to', required=True, help="Address to send the test message to.")

    def handle(self, *args, **options):
        service = get_email_service()
        if service.is_simulated:
            raise CommandError("EMAIL_PROVIDER is 'console': messages are only written to the log. Set EMAIL_PROVIDER=smtp.")
        self.stdout.write(f"Sending via {settings.EMAIL_HOST}:{settings.EMAIL_PORT} as {settings.DEFAULT_FROM_EMAIL} ...")
        try:
            service.send_email(
                to_email=options['to'],
                subject="AMS email test",
                body="This is a test from the College Attendance Management System. If you received it, login codes and attendance warnings can be delivered.",
            )
        except Exception as exc:
            raise CommandError(f"The mail server did not accept the message: {type(exc).__name__}: {exc}")
        self.stdout.write(self.style.SUCCESS(f"Accepted by the mail server. Now check that it arrived at {options['to']}, including the spam folder."))
