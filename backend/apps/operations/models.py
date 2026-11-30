from django.db import models
from django.conf import settings

class DataImportJob(models.Model):
    DATASET_CHOICES = [
        ('STUDENTS', 'Student Roster'),
        ('FACULTY', 'Faculty Staff Directory'),
        ('SUBJECTS', 'Academic Subject Curriculum'),
        ('DEPARTMENTS', 'Academic Departments'),
        ('DIVISIONS', 'Class Divisions & Batches'),
        ('TIMETABLE', 'Weekly Timetable Allocations'),
    ]

    STATUS_CHOICES = [
        ('QUEUED', 'Queued'),
        ('EXTRACTED', 'Extracted'),
        ('VALIDATED', 'Validated'),
        ('AWAITING_CONFIRMATION', 'Awaiting Confirmation'),
        ('IMPORTING', 'Importing'),
        ('COMPLETED', 'Completed'),
        ('COMPLETED_WITH_WARNINGS', 'Completed with Warnings'),
        ('FAILED', 'Failed'),
        ('CANCELLED', 'Cancelled'),
    ]

    POLICY_CHOICES = [
        ('UPDATE_EXISTING', 'Update Existing & Create New'),
        ('CREATE_ONLY', 'Create New Records Only'),
        ('SKIP_DUPLICATES', 'Skip Existing Duplicates'),
        ('REJECT_CONFLICTS', 'Reject on Any Conflict'),
    ]

    institution = models.ForeignKey(
        'institutions.Institution',
        on_delete=models.PROTECT,
        null=True,
        blank=True,
        related_name='import_jobs'
    )
    source_filename = models.CharField(max_length=255)
    file_hash = models.CharField(max_length=64, db_index=True)
    dataset_type = models.CharField(max_length=50, choices=DATASET_CHOICES, db_index=True)
    status = models.CharField(max_length=32, choices=STATUS_CHOICES, default='AWAITING_CONFIRMATION', db_index=True)
    import_policy = models.CharField(max_length=32, choices=POLICY_CHOICES, default='UPDATE_EXISTING')
    uploaded_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name='import_jobs'
    )

    # Metrics
    total_rows = models.IntegerField(default=0)
    valid_rows = models.IntegerField(default=0)
    invalid_rows = models.IntegerField(default=0)
    new_records = models.IntegerField(default=0)
    updated_records = models.IntegerField(default=0)
    duplicate_records = models.IntegerField(default=0)
    conflicting_records = models.IntegerField(default=0)
    skipped_records = models.IntegerField(default=0)

    # Detailed payloads
    extracted_data = models.JSONField(default=list, blank=True)
    validation_report = models.JSONField(default=list, blank=True)
    diff_summary = models.JSONField(default=list, blank=True)
    column_mapping = models.JSONField(default=dict, blank=True)
    error_message = models.TextField(blank=True, default='')

    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)
    completed_at = models.DateTimeField(null=True, blank=True)

    class Meta:
        ordering = ['-created_at']
        indexes = [
            models.Index(fields=['dataset_type', 'status']),
            models.Index(fields=['created_at']),
        ]

    def save(self, *args, **kwargs):
        if self.institution_id is None and self.uploaded_by_id:
            self.institution_id = getattr(self.uploaded_by, 'institution_id', None)
        super().save(*args, **kwargs)

    def __str__(self):
        return f"ImportJob #{self.id} [{self.dataset_type}] - {self.status}"

    @property
    def imported_rows(self) -> int:
        return self.new_records + self.updated_records


class DatabaseBackupRecord(models.Model):
    institution = models.ForeignKey(
        'institutions.Institution',
        on_delete=models.PROTECT,
        null=True,
        blank=True,
        related_name='database_backups'
    )
    filename = models.CharField(max_length=255)
    sha256_hash = models.CharField(max_length=64)
    size_bytes = models.BigIntegerField(default=0)
    record_counts = models.JSONField(default=dict, blank=True)
    created_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name='database_backups'
    )
    notes = models.TextField(blank=True, default='')
    is_verified = models.BooleanField(default=True)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ['-created_at']

    def __str__(self):
        return f"Backup #{self.id} ({self.filename}) - {self.sha256_hash[:8]}"


class SystemIncident(models.Model):
    SEVERITY_CHOICES = [
        ('LOW', 'Low'),
        ('MEDIUM', 'Medium'),
        ('HIGH', 'High'),
        ('CRITICAL', 'Critical'),
    ]

    STATUS_CHOICES = [
        ('NEW', 'New'),
        ('INVESTIGATING', 'Investigating'),
        ('MITIGATED', 'Mitigated'),
        ('RESOLVED', 'Resolved'),
    ]

    incident_id = models.CharField(max_length=40, unique=True, db_index=True)
    severity = models.CharField(max_length=20, choices=SEVERITY_CHOICES, default='HIGH', db_index=True)
    status = models.CharField(max_length=20, choices=STATUS_CHOICES, default='NEW', db_index=True)
    component = models.CharField(max_length=64, default='SYSTEM', db_index=True)
    error_code = models.CharField(max_length=64, default='SERVER_ERROR', db_index=True)
    summary = models.CharField(max_length=255)
    sanitized_message = models.TextField(blank=True, default='')
    traceback_summary = models.TextField(blank=True, default='')
    correlation_id = models.CharField(max_length=64, blank=True, default='', db_index=True)
    user_context = models.CharField(max_length=128, blank=True, default='')
    occurrence_count = models.PositiveIntegerField(default=1)
    notes = models.TextField(blank=True, default='')
    resolved_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name='resolved_incidents'
    )
    created_at = models.DateTimeField(auto_now_add=True, db_index=True)
    updated_at = models.DateTimeField(auto_now=True)
    resolved_at = models.DateTimeField(null=True, blank=True)

    class Meta:
        ordering = ['-created_at']
        indexes = [
            models.Index(fields=['status', 'severity']),
            models.Index(fields=['created_at']),
        ]

    def __str__(self):
        return f"[{self.incident_id}] ({self.severity}) {self.component} - {self.error_code} ({self.status})"

