"""
Management command to purge expired authentication tokens, stale OTPs, and old rate limit logs.
"""
from datetime import timedelta
from django.core.management.base import BaseCommand
from django.utils import timezone
from apps.accounts.models import UserToken, EmailOTP, OTPRateLimit

class Command(BaseCommand):
    help = "Purges expired UserTokens, old/used EmailOTPs, and expired rate-limit logs."

    def add_arguments(self, parser):
        parser.add_argument(
            '--otp-retention-days',
            type=int,
            default=7,
            help='Days to retain expired/used OTP records for forensic/audit trails (default: 7)'
        )
        parser.add_argument(
            '--rate-limit-retention-hours',
            type=int,
            default=24,
            help='Hours to retain OTP rate limit request logs (default: 24)'
        )
        parser.add_argument(
            '--dry-run',
            action='store_true',
            help='Simulate deletion without committing changes'
        )

    def handle(self, *args, **options):
        now = timezone.now()
        otp_days = options.get('otp_retention_days', 7)
        rl_hours = options.get('rate_limit_retention_hours', 24)
        dry_run = options.get('dry_run', False)

        otp_cutoff = now - timedelta(days=otp_days)
        rl_cutoff = now - timedelta(hours=rl_hours)

        # 1. Expired UserTokens
        expired_tokens_qs = UserToken.objects.filter(expires_at__lt=now)
        expired_token_count = expired_tokens_qs.count()

        # 2. Stale EmailOTPs (either used or expired before cutoff)
        stale_otps_qs = EmailOTP.objects.filter(expires_at__lt=otp_cutoff)
        stale_otp_count = stale_otps_qs.count()

        # 3. Old OTPRateLimit records
        old_rate_limits_qs = OTPRateLimit.objects.filter(requested_at__lt=rl_cutoff)
        old_rate_limit_count = old_rate_limits_qs.count()

        if not dry_run:
            expired_tokens_qs.delete()
            stale_otps_qs.delete()
            old_rate_limits_qs.delete()

        mode = "[DRY-RUN] " if dry_run else ""
        self.stdout.write(
            self.style.SUCCESS(
                f"{mode}Purged {expired_token_count} expired token(s), "
                f"{stale_otp_count} stale OTP(s), and "
                f"{old_rate_limit_count} old rate-limit record(s)."
            )
        )
