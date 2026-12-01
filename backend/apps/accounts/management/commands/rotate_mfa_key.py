from django.core.management.base import BaseCommand
from django.db import transaction

from apps.accounts.crypto import decrypt_mfa_secret, encrypt_mfa_secret
from apps.accounts.models import UserMFA


class Command(BaseCommand):
    help = "R3.8 / B6: Re-encrypts all UserMFA secrets from MFA_ENCRYPTION_KEY_PREVIOUS to active MFA_ENCRYPTION_KEY."

    def add_arguments(self, parser):
        parser.add_argument(
            '--dry-run',
            action='store_true',
            help='Verify decryption and count records without modifying database.',
        )

    def handle(self, *args, **options):
        dry_run = options['dry_run']
        rotated = 0

        with transaction.atomic():
            for mfa in UserMFA.objects.all().iterator():
                changed = False
                if mfa.encrypted_secret:
                    raw_secret = decrypt_mfa_secret(mfa.encrypted_secret)
                    if not dry_run:
                        mfa.encrypted_secret = encrypt_mfa_secret(raw_secret)
                        changed = True
                if mfa.pending_secret:
                    raw_pending = decrypt_mfa_secret(mfa.pending_secret)
                    if not dry_run:
                        mfa.pending_secret = encrypt_mfa_secret(raw_pending)
                        changed = True
                if changed:
                    mfa.save(update_fields=['encrypted_secret', 'pending_secret', 'updated_at'])
                if mfa.encrypted_secret or mfa.pending_secret:
                    rotated += 1

        prefix = "[DRY-RUN] " if dry_run else ""
        self.stdout.write(self.style.SUCCESS(f"{prefix}Rotated {rotated} MFA secret(s)."))
