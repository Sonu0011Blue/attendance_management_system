from django.db import models
from apps.common.models import TimeStampedModel

class Department(TimeStampedModel):
    institution = models.ForeignKey(
        'institutions.Institution',
        on_delete=models.PROTECT,
        blank=True,
        related_name='departments'
    )
    name = models.CharField(max_length=150)
    code = models.CharField(max_length=20, db_index=True)
    description = models.TextField(blank=True)
    is_active = models.BooleanField(default=True)

    class Meta:
        ordering = ['name']
        unique_together = [('institution', 'code'), ('institution', 'name')]

    def __str__(self):
        return f"{self.name} ({self.code})"

    def save(self, *args, **kwargs):
        if self.institution_id is None:
            from apps.institutions.utils import resolve_default_institution_id
            self.institution_id = resolve_default_institution_id()
        super().save(*args, **kwargs)

class Program(TimeStampedModel):
    department = models.ForeignKey(Department, on_delete=models.PROTECT, related_name='programs')
    name = models.CharField(max_length=150)
    code = models.CharField(max_length=30, unique=True)
    duration_years = models.PositiveSmallIntegerField(default=4)
    is_active = models.BooleanField(default=True)

    class Meta:
        ordering = ['name']

    def __str__(self):
        return f"{self.name} ({self.code})"

class AcademicYear(TimeStampedModel):
    institution = models.ForeignKey(
        'institutions.Institution',
        on_delete=models.PROTECT,
        blank=True,
        related_name='academic_years'
    )
    name = models.CharField(max_length=50, help_text="e.g. 2026-2027")
    start_date = models.DateField()
    end_date = models.DateField()
    is_current = models.BooleanField(default=False)

    class Meta:
        ordering = ['-start_date']
        unique_together = [('institution', 'name')]

    def __str__(self):
        return self.name

    def save(self, *args, **kwargs):
        if self.institution_id is None:
            from apps.institutions.utils import resolve_default_institution_id
            self.institution_id = resolve_default_institution_id()
        if self.is_current and self.institution_id:
            AcademicYear.objects.filter(institution_id=self.institution_id).exclude(pk=self.pk).update(is_current=False)
        elif self.is_current:
            AcademicYear.objects.exclude(pk=self.pk).update(is_current=False)
        super().save(*args, **kwargs)

class Semester(TimeStampedModel):
    TERM_CHOICES = [
        ('ODD', 'Odd Semester'),
        ('EVEN', 'Even Semester'),
    ]

    program = models.ForeignKey(Program, on_delete=models.PROTECT, related_name='semesters')
    academic_year = models.ForeignKey(AcademicYear, on_delete=models.PROTECT, related_name='semesters')
    semester_number = models.PositiveSmallIntegerField(help_text="1 to 8")
    term_type = models.CharField(max_length=10, choices=TERM_CHOICES, default='ODD')
    is_current = models.BooleanField(default=False)

    class Meta:
        unique_together = ('program', 'academic_year', 'semester_number')
        ordering = ['program', 'semester_number']

    def __str__(self):
        return f"{self.program.code} - Sem {self.semester_number} ({self.academic_year.name})"

class Division(TimeStampedModel):
    semester = models.ForeignKey(Semester, on_delete=models.PROTECT, related_name='divisions')
    name = models.CharField(max_length=50, help_text="e.g. Division A, Div 1")
    code = models.CharField(max_length=20, blank=True)

    class Meta:
        unique_together = ('semester', 'name')
        ordering = ['name']

    def __str__(self):
        return f"{self.name} - {self.semester}"

class Subject(TimeStampedModel):
    TYPE_CHOICES = [
        ('THEORY', 'Theory Only'),
        ('LAB', 'Lab / Practical Only'),
        ('BOTH', 'Theory & Practical'),
    ]

    institution = models.ForeignKey(
        'institutions.Institution',
        on_delete=models.PROTECT,
        blank=True,
        related_name='subjects'
    )
    department = models.ForeignKey(Department, on_delete=models.PROTECT, related_name='subjects')
    semester = models.ForeignKey(Semester, on_delete=models.PROTECT, related_name='subjects')
    name = models.CharField(max_length=200)
    code = models.CharField(max_length=30, db_index=True)
    subject_type = models.CharField(max_length=10, choices=TYPE_CHOICES, default='THEORY')
    weekly_theory_hours = models.PositiveSmallIntegerField(default=3)
    weekly_lab_hours = models.PositiveSmallIntegerField(default=2)
    is_active = models.BooleanField(default=True)

    class Meta:
        unique_together = ('institution', 'semester', 'code')
        ordering = ['name']

    def __str__(self):
        return f"{self.code} - {self.name} ({self.subject_type})"

    def save(self, *args, **kwargs):
        if self.institution_id is None:
            if self.department_id and getattr(self.department, 'institution_id', None):
                self.institution_id = self.department.institution_id
            else:
                from apps.institutions.utils import resolve_default_institution_id
                self.institution_id = resolve_default_institution_id()
        super().save(*args, **kwargs)


class FacultyAdviserAssignment(TimeStampedModel):
    """
    R6.1: Explicit Faculty Adviser assignment per division with effective dates and history.
    """
    institution = models.ForeignKey(
        'institutions.Institution',
        on_delete=models.PROTECT,
        null=True,
        blank=True,
        related_name='faculty_adviser_assignments',
    )
    division = models.ForeignKey(
        Division,
        on_delete=models.PROTECT,
        related_name='adviser_assignments',
    )
    faculty = models.ForeignKey(
        'accounts.User',
        on_delete=models.PROTECT,
        related_name='adviser_assignments',
    )
    effective_from = models.DateField()
    effective_to = models.DateField(null=True, blank=True)
    is_active = models.BooleanField(default=True, db_index=True)
    assigned_by = models.ForeignKey(
        'accounts.User',
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name='granted_adviser_assignments',
    )
    notes = models.TextField(blank=True, default='')

    class Meta:
        ordering = ['-effective_from', '-created_at']

    def save(self, *args, **kwargs):
        if self.institution_id is None and self.division_id is not None:
            self.institution = self.division.semester.program.institution
        super().save(*args, **kwargs)

    def __str__(self):
        return f"Adviser {self.faculty_id} -> {self.division} ({self.effective_from})"


class TimeSlotDefinition(TimeStampedModel):
    """
    R6.2: Period/break master data per institution and optional semester.
    """
    institution = models.ForeignKey(
        'institutions.Institution',
        on_delete=models.PROTECT,
        null=True,
        blank=True,
        related_name='time_slot_definitions',
    )
    semester = models.ForeignKey(
        Semester,
        on_delete=models.PROTECT,
        null=True,
        blank=True,
        related_name='time_slot_definitions',
    )
    slot_number = models.PositiveSmallIntegerField()
    label = models.CharField(max_length=50)
    start_time = models.TimeField()
    end_time = models.TimeField()
    is_break = models.BooleanField(default=False)
    is_active = models.BooleanField(default=True)

    class Meta:
        unique_together = ('institution', 'semester', 'slot_number')
        ordering = ['slot_number', 'start_time']

    def save(self, *args, **kwargs):
        if self.institution_id is None and self.semester_id is not None:
            self.institution = self.semester.program.institution
        super().save(*args, **kwargs)

    def __str__(self):
        kind = 'Break' if self.is_break else 'Period'
        return f"{kind} {self.slot_number}: {self.label} ({self.start_time}-{self.end_time})"


class AcademicCalendarEvent(TimeStampedModel):
    """
    R6.4: Institutional academic calendar (terms, holidays, exam periods).
    """
    EVENT_TYPES = [
        ('TERM_START', 'Term Start'),
        ('TERM_END', 'Term End'),
        ('HOLIDAY', 'Institutional Holiday'),
        ('EXAM_PERIOD', 'Examination Period'),
        ('WORKING_SATURDAY', 'Working Saturday'),
        ('OTHER', 'Other Academic Event'),
    ]

    institution = models.ForeignKey(
        'institutions.Institution',
        on_delete=models.PROTECT,
        null=True,
        blank=True,
        related_name='calendar_events',
    )
    academic_year = models.ForeignKey(
        AcademicYear,
        on_delete=models.PROTECT,
        null=True,
        blank=True,
        related_name='calendar_events',
    )
    title = models.CharField(max_length=150)
    event_type = models.CharField(max_length=24, choices=EVENT_TYPES, default='HOLIDAY', db_index=True)
    start_date = models.DateField(db_index=True)
    end_date = models.DateField(db_index=True)
    blocks_classes = models.BooleanField(default=False)
    blocks_correction_clock = models.BooleanField(default=False)
    notes = models.TextField(blank=True, default='')

    class Meta:
        ordering = ['start_date', 'title']

    def save(self, *args, **kwargs):
        if self.institution_id is None and self.academic_year_id is not None:
            self.institution = self.academic_year.institution
        super().save(*args, **kwargs)

    def __str__(self):
        return f"{self.title} ({self.event_type}: {self.start_date}..{self.end_date})"
