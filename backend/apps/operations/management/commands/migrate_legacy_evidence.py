import os
import shutil
import uuid
from django.conf import settings
from django.core.management.base import BaseCommand
from django.db import transaction

from apps.corrections.models import CorrectionAttachment
from apps.escalations.models import EscalationAttachment


class Command(BaseCommand):
    help = "R3.2 / B6: Migrates legacy correction and escalation evidence files into private/ storage."

    def add_arguments(self, parser):
        parser.add_argument(
            '--dry-run',
            action='store_true',
            help='Preview files that would be migrated without moving anything.',
        )

    def handle(self, *args, **options):
        dry_run = options['dry_run']
        media_root = str(settings.MEDIA_ROOT)
        migrated = 0
        missing = 0

        targets = [
            (CorrectionAttachment, 'private/correction_evidence'),
            (EscalationAttachment, 'private/escalation_evidence'),
        ]

        for model_cls, target_prefix in targets:
            for att in model_cls.objects.exclude(file='').exclude(file__startswith='private/').iterator():
                old_rel = att.file.name
                old_abs = os.path.join(media_root, old_rel)
                if not os.path.exists(old_abs):
                    missing += 1
                    self.stdout.write(self.style.WARNING(f"Missing source file: {old_rel}"))
                    continue

                ext = os.path.splitext(old_rel)[1].lower()
                new_rel = f"{target_prefix}/{uuid.uuid4().hex}{ext}"
                new_abs = os.path.join(media_root, new_rel)

                if dry_run:
                    self.stdout.write(f"[DRY-RUN] {old_rel} -> {new_rel}")
                    migrated += 1
                    continue

                os.makedirs(os.path.dirname(new_abs), exist_ok=True)
                shutil.copy2(old_abs, new_abs)
                with transaction.atomic():
                    att.file.name = new_rel
                    att.save(update_fields=['file'])
                os.remove(old_abs)
                migrated += 1

        prefix = "[DRY-RUN] " if dry_run else ""
        self.stdout.write(self.style.SUCCESS(f"{prefix}Migrated {migrated} legacy evidence file(s); {missing} missing."))
