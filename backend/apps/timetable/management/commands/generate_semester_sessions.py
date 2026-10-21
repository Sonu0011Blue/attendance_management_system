"""
Management command to instantiate dated LectureSession records from active TimetableSlot rules
across an entire semester calendar window.
"""
from datetime import datetime, timedelta, date
from django.core.management.base import BaseCommand, CommandError
from apps.timetable.models import TimetableSlot, LectureSession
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

    def handle(self, *args, **options):
        try:
            start_date = datetime.strptime(options['start_date'], '%Y-%m-%d').date()
            end_date = datetime.strptime(options['end_date'], '%Y-%m-%d').date()
        except ValueError as ve:
            raise CommandError(f"Invalid date format: {ve}. Please use YYYY-MM-DD.")

        if start_date > end_date:
            raise CommandError(f"Start date ({start_date}) cannot be after end date ({end_date}).")

        year_id = options.get('academic_year_id')
        if year_id:
            try:
                ay = AcademicYear.objects.get(id=year_id)
            except AcademicYear.DoesNotExist:
                raise CommandError(f"AcademicYear ID {year_id} does not exist.")
        else:
            ay = AcademicYear.objects.filter(is_active=True).first()
            if not ay:
                ay = AcademicYear.objects.first()

        slots_qs = TimetableSlot.objects.filter(is_active=True)
        if ay:
            slots_qs = slots_qs.filter(academic_year=ay)

        active_slots = list(slots_qs.select_related('division', 'subject', 'faculty', 'room'))
        if not active_slots:
            self.stdout.write(self.style.WARNING("No active timetable slots found for the specified criteria."))
            return

        dry_run = options.get('dry_run', False)
        created_count = 0
        skipped_count = 0

        curr = start_date
        total_days = (end_date - start_date).days + 1

        self.stdout.write(f"Generating sessions for {len(active_slots)} slots over {total_days} days ({start_date} to {end_date})...")

        while curr <= end_date:
            weekday = curr.weekday() # 0 = Monday, 6 = Sunday
            matching_slots = [s for s in active_slots if s.day_of_week == weekday]

            for slot in matching_slots:
                # Check if session already exists for this slot on this date
                exists = LectureSession.objects.filter(
                    session_date=curr,
                    division=slot.division,
                    subject=slot.subject,
                    start_time=slot.start_time
                ).exists()

                if exists:
                    skipped_count += 1
                else:
                    if not dry_run:
                        # Duration calculation
                        t1 = datetime.combine(date.min, slot.start_time)
                        t2 = datetime.combine(date.min, slot.end_time)
                        duration = max(15, int((t2 - t1).total_seconds() // 60))

                        LectureSession.objects.create(
                            slot=slot,
                            division=slot.division,
                            subject=slot.subject,
                            faculty=slot.faculty,
                            room=slot.room,
                            session_date=curr,
                            start_time=slot.start_time,
                            end_time=slot.end_time,
                            duration_minutes=duration,
                            session_type=slot.session_type,
                            status='SCHEDULED'
                        )
                    created_count += 1

            curr += timedelta(days=1)

        mode_str = "[DRY-RUN] " if dry_run else ""
        self.stdout.write(
            self.style.SUCCESS(
                f"{mode_str}Complete: {created_count} session(s) instantiated, {skipped_count} existing session(s) skipped."
            )
        )
