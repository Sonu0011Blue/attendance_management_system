from django.db import models
from django.conf import settings
from apps.common.models import TimeStampedModel

class FacultyAssignment(TimeStampedModel):
    """
    Represents an institutional teaching assignment:
    Allocates a specific faculty member to teach a subject for a specific division/batch.
    Supports cross-department, cross-branch, and cross-year teaching allocations.
    """
    ASSIGNMENT_TYPES = [
        ('THEORY', 'Theory Lecture'),
        ('LAB', 'Lab / Practical Session'),
        ('TUTORIAL', 'Tutorial Session'),
        ('BOTH', 'Theory & Practical'),
    ]

    institution = models.ForeignKey(
        'institutions.Institution',
        on_delete=models.PROTECT,
        blank=True,
        related_name='faculty_assignments'
    )
    department = models.ForeignKey(
        'academics.Department',
        on_delete=models.PROTECT,
        null=True,
        blank=True,
        related_name='faculty_assignments',
        help_text="Academic department / branch offering this teaching assignment"
    )
    faculty = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.CASCADE,
        related_name='faculty_assignments'
    )
    subject = models.ForeignKey(
        'academics.Subject',
        on_delete=models.PROTECT,
        related_name='faculty_assignments'
    )
    division = models.ForeignKey(
        'academics.Division',
        on_delete=models.PROTECT,
        related_name='faculty_assignments'
    )
    academic_year = models.ForeignKey(
        'academics.AcademicYear',
        on_delete=models.PROTECT,
        related_name='faculty_assignments'
    )
    assignment_type = models.CharField(
        max_length=15,
        choices=ASSIGNMENT_TYPES,
        default='BOTH',
        help_text="Type of teaching engagement"
    )
    batch = models.CharField(
        max_length=20,
        blank=True,
        default='',
        help_text="Lab / Practical batch designation (e.g. A1, A2) or empty for entire division"
    )
    is_primary = models.BooleanField(
        default=True,
        help_text="Designates the primary lead instructor vs co-instructor/substitute"
    )
    is_active = models.BooleanField(default=True)

    class Meta:
        unique_together = ('faculty', 'subject', 'division', 'academic_year', 'batch')
        ordering = ['faculty__full_name', 'subject__name']
        indexes = [
            models.Index(fields=['faculty', 'is_active']),
            models.Index(fields=['department', 'academic_year']),
        ]

    def save(self, *args, **kwargs):
        if not self.department_id and self.subject_id:
            self.department = self.subject.department
        if not self.institution_id:
            if self.subject_id and getattr(self.subject, 'institution', None):
                self.institution = self.subject.institution
            elif getattr(self.faculty, 'institution', None):
                self.institution = self.faculty.institution
        if not self.institution_id:
            from apps.institutions.utils import resolve_default_institution_id
            self.institution_id = resolve_default_institution_id()
        super().save(*args, **kwargs)

    def __str__(self):
        batch_suffix = f" ({self.batch})" if self.batch else ""
        dept_str = f" [{self.department.code}]" if self.department else ""
        return f"{self.faculty.full_name} -> {self.subject.code} ({self.division.name}{batch_suffix}){dept_str}"
