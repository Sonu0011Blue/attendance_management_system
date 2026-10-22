from django.db import models
from django.conf import settings
from django.core.exceptions import ValidationError
from apps.common.models import TimeStampedModel

class TimetableSlot(TimeStampedModel):
    DAY_CHOICES = [
        (0, 'Monday'),
        (1, 'Tuesday'),
        (2, 'Wednesday'),
        (3, 'Thursday'),
        (4, 'Friday'),
        (5, 'Saturday'),
        (6, 'Sunday'),
    ]
    SESSION_TYPES = [
        ('THEORY', 'Theory Lecture'),
        ('LAB', 'Lab / Practical Session'),
    ]

    academic_year = models.ForeignKey('academics.AcademicYear', on_delete=models.PROTECT, related_name='slots')
    division = models.ForeignKey('academics.Division', on_delete=models.PROTECT, related_name='slots')
    subject = models.ForeignKey('academics.Subject', on_delete=models.PROTECT, related_name='slots')
    faculty = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.PROTECT, related_name='slots')
    room = models.ForeignKey('rooms.Room', on_delete=models.PROTECT, related_name='slots')
    day_of_week = models.PositiveSmallIntegerField(choices=DAY_CHOICES, db_index=True)
    start_time = models.TimeField()
    end_time = models.TimeField()
    session_type = models.CharField(max_length=10, choices=SESSION_TYPES, default='THEORY')
    batch = models.CharField(
        max_length=20,
        blank=True,
        default="",
        db_index=True,
        help_text="Practical / Lab batch designation (e.g. B1, B2)"
    )
    is_active = models.BooleanField(default=True)

    class Meta:
        ordering = ['day_of_week', 'start_time']
        constraints = [
            # DATA-03: Concurrency protection against simultaneous faculty double-booking
            models.UniqueConstraint(
                fields=['academic_year', 'day_of_week', 'faculty', 'start_time'],
                condition=models.Q(is_active=True),
                name='unique_slot_faculty_timeslot'
            ),
            # DATA-03: Concurrency protection against simultaneous room double-booking
            models.UniqueConstraint(
                fields=['academic_year', 'day_of_week', 'room', 'start_time'],
                condition=models.Q(is_active=True),
                name='unique_slot_room_timeslot'
            ),
        ]

    def clean(self):
        """
        DATA-03: Model-level interval overlap check for TimetableSlot.
        Called by full_clean() and the serializer's validate() via find_slot_conflicts().
        Raises ValidationError if the slot overlaps with an existing active slot
        for the same faculty, division, or room on the same day_of_week.
        """
        from .services import find_slot_conflicts
        if not all([
            self.academic_year_id, self.day_of_week is not None,
            self.start_time, self.end_time, self.faculty_id,
            self.division_id, self.room_id
        ]):
            return  # Incomplete data; let field validators fire first

        if self.start_time >= self.end_time:
            raise ValidationError({"end_time": "End time must be strictly after start time."})

        conflicts = find_slot_conflicts(
            academic_year_id=self.academic_year_id,
            day_of_week=self.day_of_week,
            start_time=self.start_time,
            end_time=self.end_time,
            faculty_id=self.faculty_id,
            division_id=self.division_id,
            room_id=self.room_id,
            exclude_slot_id=self.pk,
        )
        if conflicts:
            messages = [c['message'] for c in conflicts]
            raise ValidationError({"non_field_errors": messages})

    def __str__(self):
        return f"{self.get_day_of_week_display()} {self.start_time.strftime('%H:%M')}-{self.end_time.strftime('%H:%M')} | {self.subject.code} ({self.division.name})"

class LectureSession(TimeStampedModel):
    STATUS_CHOICES = [
        ('SCHEDULED', 'Scheduled'),
        ('CONDUCTED', 'Conducted'),
        ('CANCELLED', 'Cancelled'),
    ]
    SESSION_TYPES = [
        ('THEORY', 'Theory Lecture'),
        ('LAB', 'Lab / Practical Session'),
    ]

    slot = models.ForeignKey(TimetableSlot, on_delete=models.SET_NULL, null=True, blank=True, related_name='sessions')
    division = models.ForeignKey('academics.Division', on_delete=models.PROTECT, related_name='sessions')
    subject = models.ForeignKey('academics.Subject', on_delete=models.PROTECT, related_name='sessions')
    faculty = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.PROTECT, related_name='sessions')
    room = models.ForeignKey('rooms.Room', on_delete=models.PROTECT, related_name='sessions')
    session_date = models.DateField(db_index=True)
    start_time = models.TimeField()
    end_time = models.TimeField()
    duration_minutes = models.PositiveIntegerField(default=60, help_text="Duration in minutes (e.g. 60m for theory, 120m for lab)")
    session_type = models.CharField(max_length=10, choices=SESSION_TYPES, default='THEORY')
    batch = models.CharField(
        max_length=20,
        blank=True,
        default="",
        db_index=True,
        help_text="Practical / Lab batch designation (e.g. B1, B2)"
    )
    status = models.CharField(max_length=20, choices=STATUS_CHOICES, default='SCHEDULED', db_index=True)

    # Rescheduling Lineage: preserves original scheduled event
    rescheduled_from = models.ForeignKey(
        'self',
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name='rescheduled_occurrences'
    )

    # Cancellation Metadata: cancelled sessions are never deleted
    cancellation_reason = models.TextField(blank=True)
    cancelled_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name='cancellations_initiated'
    )
    cancelled_at = models.DateTimeField(null=True, blank=True)

    class Meta:
        ordering = ['session_date', 'start_time']
        indexes = [
            models.Index(fields=['session_date', 'faculty']),
            models.Index(fields=['session_date', 'division']),
        ]
        constraints = [
            # DATA-03: Concurrency protection against simultaneous faculty double-booking on active sessions
            models.UniqueConstraint(
                fields=['session_date', 'faculty', 'start_time'],
                condition=~models.Q(status='CANCELLED'),
                name='unique_session_faculty_timeslot'
            ),
            # DATA-03: Concurrency protection against simultaneous room double-booking on active sessions
            models.UniqueConstraint(
                fields=['session_date', 'room', 'start_time'],
                condition=~models.Q(status='CANCELLED'),
                name='unique_session_room_timeslot'
            ),
        ]

    def __str__(self):
        return f"{self.session_date} {self.start_time.strftime('%H:%M')} | {self.subject.code} - {self.division.name} ({self.status})"

    def clean(self):
        """
        DATA-03: Model-level interval overlap check for LectureSession.
        Raises ValidationError if the session overlaps with an existing non-cancelled
        session for the same faculty, division, or room on the same date.
        """
        from .services import find_timetable_conflicts
        if not all([
            self.session_date, self.start_time, self.end_time,
            self.faculty_id, self.division_id, self.room_id,
        ]):
            return  # Incomplete data; let field validators fire first

        if self.start_time >= self.end_time:
            raise ValidationError({"end_time": "End time must be strictly after start time."})

        # Only enforce for non-cancelled sessions
        if self.status == 'CANCELLED':
            return

        conflicts = find_timetable_conflicts(
            session_date=self.session_date,
            start_time=self.start_time,
            end_time=self.end_time,
            faculty_id=self.faculty_id,
            division_id=self.division_id,
            room_id=self.room_id,
            exclude_session_id=self.pk,
        )
        if conflicts:
            messages = [c['message'] for c in conflicts]
            raise ValidationError({"non_field_errors": messages})

    @property
    def is_cancelled(self) -> bool:
        return self.status == 'CANCELLED'

    @property
    def is_conducted(self) -> bool:
        return self.status == 'CONDUCTED'

class LectureTopic(TimeStampedModel):
    session = models.OneToOneField(LectureSession, on_delete=models.CASCADE, related_name='topic_log')
    structured_topic = models.CharField(max_length=255, blank=True, help_text="Syllabus unit or curriculum point")
    free_text_notes = models.TextField(blank=True, help_text="Actual pedagogical delivery notes")

    def __str__(self):
        return f"Topics for Session #{self.session_id}: {self.structured_topic or 'General Notes'}"
