from django.db import models
from apps.common.models import TimeStampedModel

class Student(TimeStampedModel):
    STATUS_CHOICES = [
        ('ACTIVE', 'Active'),
        ('INACTIVE', 'Inactive'),
        ('ARCHIVED', 'Archived / Graduated'),
    ]

    institution = models.ForeignKey(
        'institutions.Institution',
        on_delete=models.PROTECT,
        blank=True,
        related_name='students'
    )
    prn = models.CharField(
        max_length=64,
        db_index=True,
        help_text="Full University Permanent Registration Number (e.g. 23060361241234)"
    )
    roll_number = models.CharField(max_length=30, db_index=True, help_text="Class Roll No (e.g. IT-01)")
    full_name = models.CharField(max_length=200)
    official_email = models.EmailField(db_index=True)
    parent_name = models.CharField(
        max_length=200,
        blank=True,
        default="",
        help_text="Verified name of parent or legal guardian"
    )
    parent_email = models.EmailField(
        blank=True,
        null=True,
        db_index=True,
        help_text="Verified email address of parent or legal guardian"
    )
    parent_phone = models.CharField(
        max_length=20,
        blank=True,
        default="",
        help_text="Emergency contact phone of parent or legal guardian"
    )
    division = models.ForeignKey(
        'academics.Division',
        on_delete=models.PROTECT,
        related_name='students'
    )
    batch = models.CharField(
        max_length=20,
        blank=True,
        default="",
        db_index=True,
        help_text="Practical / Lab batch designation (e.g. B1, B2)"
    )
    status = models.CharField(max_length=20, choices=STATUS_CHOICES, default='ACTIVE', db_index=True)

    class Meta:
        ordering = ['roll_number', 'full_name']
        unique_together = [
            ('institution', 'prn'),
            ('institution', 'official_email'),
            ('division', 'roll_number'),
        ]

    def save(self, *args, **kwargs):
        if self.institution_id is None and self.division_id:
            sem = getattr(self.division, 'semester', None)
            prog = getattr(sem, 'program', None) if sem else None
            dept = getattr(prog, 'department', None) if prog else None
            inst_id = getattr(dept, 'institution_id', None) or (getattr(getattr(sem, 'academic_year', None), 'institution_id', None) if sem else None)
            if inst_id:
                self.institution_id = inst_id
        if self.institution_id is None:
            from apps.institutions.utils import resolve_default_institution_id
            self.institution_id = resolve_default_institution_id()
        super().save(*args, **kwargs)

    def __str__(self):
        return f"{self.classroom_display} ({self.division.name})"

    @property
    def last_4_prn(self) -> str:
        """Returns the last 4 digits of the PRN for classroom display privacy."""
        if len(self.prn) >= 4:
            return self.prn[-4:]
        return self.prn

    @property
    def classroom_display(self) -> str:
        """Formats the student display according to the institutional privacy mandate: 1234 — Rahul Sharma"""
        return f"{self.last_4_prn} — {self.full_name}"

class StudentImportLog(TimeStampedModel):
    uploaded_by = models.ForeignKey(
        'accounts.User',
        on_delete=models.SET_NULL,
        null=True,
        related_name='student_imports'
    )
    file_name = models.CharField(max_length=255)
    total_rows = models.PositiveIntegerField(default=0)
    imported_count = models.PositiveIntegerField(default=0)
    updated_count = models.PositiveIntegerField(default=0)
    error_count = models.PositiveIntegerField(default=0)
    error_details = models.JSONField(default=list, blank=True)

    class Meta:
        ordering = ['-created_at']

    def __str__(self):
        return f"Import {self.file_name} ({self.imported_count} imported, {self.error_count} errors)"

class DivisionEnrollment(TimeStampedModel):
    """
    DATA-01: Authoritative historical division enrollment tracking.
    Enables exact statutory attendance calculation denominators scoped to the student's
    actual enrollment dates when mid-semester division transfers occur.
    """
    student = models.ForeignKey(
        'students.Student',
        on_delete=models.CASCADE,
        related_name='enrollments'
    )
    division = models.ForeignKey(
        'academics.Division',
        on_delete=models.CASCADE,
        related_name='enrollments'
    )
    academic_year = models.ForeignKey(
        'academics.AcademicYear',
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name='enrollments'
    )
    start_date = models.DateField(db_index=True)
    end_date = models.DateField(null=True, blank=True, db_index=True)

    class Meta:
        ordering = ['-start_date']
        indexes = [
            models.Index(fields=['student', 'division']),
        ]

    def __str__(self):
        end = self.end_date.isoformat() if self.end_date else 'present'
        return f"{self.student.classroom_display} -> {self.division.name} ({self.start_date} to {end})"


class GuardianContact(TimeStampedModel):
    """
    R6.3: Explicit guardian contact record with verification & consent tracking.
    Migrated legacy `Student.parent_email` records default to unverified/no-consent.
    """
    RELATIONSHIP_CHOICES = [
        ('FATHER', 'Father'),
        ('MOTHER', 'Mother'),
        ('GUARDIAN', 'Legal Guardian'),
        ('OTHER', 'Other'),
    ]
    SOURCE_CHOICES = [
        ('MIGRATED_PARENT_EMAIL', 'Migrated Legacy Parent Email'),
        ('CSV_IMPORT', 'Official CSV Import'),
        ('ADMIN_ENTRY', 'Admin / Office Entry'),
        ('STUDENT_PORTAL', 'Student Submission'),
    ]

    institution = models.ForeignKey(
        'institutions.Institution',
        on_delete=models.PROTECT,
        null=True,
        blank=True,
        related_name='guardian_contacts',
    )
    student = models.ForeignKey(
        Student,
        on_delete=models.CASCADE,
        related_name='guardian_contacts',
    )
    relationship = models.CharField(max_length=24, choices=RELATIONSHIP_CHOICES, default='GUARDIAN')
    full_name = models.CharField(max_length=200, blank=True, default='')
    email = models.EmailField(blank=True, default='', db_index=True)
    phone = models.CharField(max_length=20, blank=True, default='')
    source = models.CharField(max_length=32, choices=SOURCE_CHOICES, default='ADMIN_ENTRY')
    is_verified = models.BooleanField(default=False, db_index=True)
    verified_at = models.DateTimeField(null=True, blank=True)
    verified_by = models.ForeignKey(
        'accounts.User',
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name='verified_guardian_contacts',
    )
    consent_given = models.BooleanField(default=False)
    consent_recorded_at = models.DateTimeField(null=True, blank=True)
    is_primary = models.BooleanField(default=False)

    class Meta:
        ordering = ['-is_primary', '-is_verified', '-created_at']

    def save(self, *args, **kwargs):
        if self.institution_id is None and self.student_id is not None:
            self.institution = self.student.institution
        super().save(*args, **kwargs)

    def __str__(self):
        return f"{self.student.roll_number} guardian ({self.relationship}: {self.email or self.phone})"
