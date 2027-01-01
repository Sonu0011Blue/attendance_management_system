import re
from datetime import date

from django.core.exceptions import ValidationError
from django.core.management.base import BaseCommand, CommandError
from django.core.validators import validate_email
from django.db import transaction

from apps.academics.models import AcademicYear
from apps.accounts.models import User
from apps.institutions.models import Institution


class Command(BaseCommand):
    help = (
        "First step on a new server: marks the current academic year and creates the first administrator. Everything else "
        "is done from the website. Safe to run again. People sign in with a code sent to their email, so no password is set."
    )

    def add_arguments(self, parser):
        parser.add_argument('--admin-email', required=True)
        parser.add_argument('--admin-name', required=True)
        parser.add_argument('--year', required=True, help="For example 2026-2027")
        parser.add_argument('--year-start', type=date.fromisoformat, help="YYYY-MM-DD. Default: 1 July")
        parser.add_argument('--year-end', type=date.fromisoformat, help="YYYY-MM-DD. Default: 31 May")
        parser.add_argument('--college-code', help="Only needed when the server holds more than one college.")

    @transaction.atomic
    def handle(self, *args, **options):
        colleges = Institution.objects.all()
        if options['college_code']:
            colleges = colleges.filter(code__iexact=options['college_code'])
        if len(colleges) != 1:
            raise CommandError(f"Pass --college-code. Colleges: {', '.join(Institution.objects.values_list('code', flat=True))}.")
        college = colleges[0]

        match = re.fullmatch(r'(\d{4})-(\d{4})', options['year'])
        if not match or int(match[2]) != int(match[1]) + 1:
            raise CommandError("--year must look like 2026-2027.")
        start = options['year_start'] or date(int(match[1]), 7, 1)
        end = options['year_end'] or date(int(match[2]), 5, 31)
        if start >= end:
            raise CommandError('The academic year must end after it starts.')

        email = options['admin_email'].strip().lower()
        try:
            validate_email(email)
        except ValidationError:
            raise CommandError(f"'{email}' is not a valid email address.")
        user = User.objects.filter(email=email).first()
        if user and (user.institution_id, user.role) != (college.id, 'ADMIN'):
            raise CommandError(f"{email} already has another account ({user.role}). Use a different address.")

        year, created = AcademicYear.objects.get_or_create(
            institution=college, name=options['year'], defaults={'start_date': start, 'end_date': end, 'is_current': True})
        if not year.is_current:
            year.is_current = True
            year.save()
        self.stdout.write(f"Academic year {year.name}: {year.start_date} to {year.end_date}{'' if created else ' (already there)'}.")
        if user:
            self.stdout.write(f"{email} is already an administrator.")
        else:
            User.objects.create_user(email, options['admin_name'], role='ADMIN', institution=college)
            self.stdout.write(f"Administrator {email} created.")
        self.stdout.write(self.style.SUCCESS(f"{college.name} is ready. Sign in on the website with {email}."))
