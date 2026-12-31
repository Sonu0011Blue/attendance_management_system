"""
Management command to instantiate dated LectureSession records from active TimetableSlot rules
across an entire semester calendar window.
"""
from datetime import datetime
from django.core.management.base import BaseCommand, CommandError
from apps.timetable.services import generate_lecture_sessions
from apps.academics.models import AcademicYear

class Command(BaseCommand):
    help = "Generates dated LectureSession records from active TimetableSlot templates across a date range."

    def add_arguments(self, parser):
        parser.add_argument(
            '--start-date',
            type=str,
            required=True,
            help='Semester start date in YYYY-MM-DD format'
        )
        parser.add_argument(
            '--end-date',
            type=str,
            required=True,
            help='Semester end date in YYYY-MM-DD format'
        )
        parser.add_argument(
            '--academic-year-id',
            type=int,
            required=False,
            default=None,
            help='Target Academic Year ID (defaults to active academic year)'
        )
        parser.add_argument(
            '--dry-run',
            action='store_true',
            help='Simulate generation without writing records to the database'
        )
        parser.add_argument(
            '--exclude-dates',
            type=str,
            required=False,
            default="",
            help='Comma-separated holiday or blackout dates in YYYY-MM-DD format (e.g. 2026-11-01,2026-11-02)'
        )
        parser.add_argument(
            '--exclude-file',
            type=str,
            required=False,
            default="",
            help='Path to a text file containing holiday or blackout dates in YYYY-MM-DD format (one per line)'
        )

    def handle(self, *args, **options):
        try:
            start_date = datetime.strptime(options['start_date'], '%Y-%m-%d').date()
            end_date = datetime.strptime(options['end_date'], '%Y-%m-%d').date()
        except ValueError as ve:
            raise CommandError(f"Invalid date format: {ve}. Please use YYYY-MM-DD.")

        if start_date > end_date:
            raise CommandError(f"Start date ({start_date}) cannot be after end date ({end_date}).")

        exclude_dates = set()
        raw_exclude = options.get('exclude_dates', '')
        if raw_exclude:
            for d_str in raw_exclude.split(','):
                d_str = d_str.strip()
                if d_str:
                    try:
                        exclude_dates.add(datetime.strptime(d_str, '%Y-%m-%d').date())
                    except ValueError as ve:
                        raise CommandError(f"Invalid date in --exclude-dates: '{d_str}'. Must be YYYY-MM-DD.")

        exclude_file = options.get('exclude_file', '')
        if exclude_file:
            try:
                with open(exclude_file, 'r', encoding='utf-8') as f:
                    for line in f:
                        line = line.strip()
                        if line and not line.startswith('#'):
                            try:
                                exclude_dates.add(datetime.strptime(line, '%Y-%m-%d').date())
                            except ValueError:
                                raise CommandError(f"Invalid date in --exclude-file: '{line}'. Must be YYYY-MM-DD.")
            except FileNotFoundError:
                raise CommandError(f"Blackout dates file not found: {exclude_file}")

        years = AcademicYear.objects.all()
        if options.get('academic_year_id'):
            years = years.filter(id=options['academic_year_id'])
            if not years:
                raise CommandError(f"AcademicYear ID {options['academic_year_id']} does not exist.")
        else:
            years = years.filter(is_current=True)
            if years.count() != 1:
                raise CommandError('Pass --academic-year-id: there is not exactly one current academic year.')

        dry_run = options.get('dry_run', False)
        counts = generate_lecture_sessions(years.get(), start_date, end_date, exclude_dates, dry_run)
        if not counts['slots']:
            self.stdout.write(self.style.WARNING('No active timetable slots found for the specified criteria.'))
            return
        self.stdout.write(self.style.SUCCESS(
            f"{'[DRY-RUN] ' if dry_run else ''}Complete: {counts['created']} session(s) instantiated, "
            f"{counts['existing']} existing session(s) skipped, {counts['holidays']} blackout date(s) excluded, "
            f"{counts['clashes']} skipped because the teacher or room was busy."
        ))
