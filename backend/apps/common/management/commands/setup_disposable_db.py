"""
Disposable Database Initializer for College Attendance Management System (AMS).
Initializes a clean disposable SQLite database and applies all migrations.
Strictly guards against the protected baseline backend/db.sqlite3.
"""
import os
import hashlib
from django.core.management import call_command
from django.core.management.base import BaseCommand, CommandError
from django.conf import settings

PROTECTED_DB_SHA256 = "2F5E417DB92A408412F1B08652501DDA2FE19D191A7B694B67228D5065802293"


class Command(BaseCommand):
    help = "Initializes an isolated disposable database and applies all migrations safely."

    def add_arguments(self, parser):
        parser.add_argument(
            '--seed',
            action='store_true',
            help='Also seed synthetic demo data into the disposable database after migrating.'
        )

    def handle(self, *args, **options):
        if not getattr(settings, 'DEBUG', False):
            raise CommandError("setup_disposable_db can only be run in development (DEBUG=True).")

        db_conf = settings.DATABASES.get('default', {})
        db_path = str(db_conf.get('NAME', ''))

        baseline_path = os.path.normpath(os.path.join(settings.BASE_DIR, 'db.sqlite3'))
        target_path = os.path.normpath(db_path) if db_path else ''

        if target_path and (target_path == baseline_path or os.path.basename(target_path) == 'db.sqlite3'):
            raise CommandError(
                "PROTECTED DATABASE INVARIANT VIOLATION: Current database points directly to 'backend/db.sqlite3'. "
                "Set SQLITE_DB_NAME to a disposable name (e.g. SQLITE_DB_NAME=dev.sqlite3) before running."
            )

        if os.path.isfile(target_path):
            with open(target_path, 'rb') as f:
                content = f.read()
                current_hash = hashlib.sha256(content).hexdigest().upper()
                if current_hash == PROTECTED_DB_SHA256:
                    raise CommandError(
                        "PROTECTED DATABASE INVARIANT VIOLATION: Target database matches baseline SHA-256 fingerprint. Refusing to run."
                    )

        self.stdout.write(self.style.NOTICE(f"Applying database migrations to disposable database: {target_path}"))
        call_command('migrate', interactive=False)
        self.stdout.write(self.style.SUCCESS("Migrations applied successfully!"))

        if options.get('seed'):
            self.stdout.write(self.style.NOTICE("Seeding synthetic demo data..."))
            call_command('seed_demo_data', confirm_disposable_db=True)
            self.stdout.write(self.style.SUCCESS("Synthetic demo data seeded successfully!"))
