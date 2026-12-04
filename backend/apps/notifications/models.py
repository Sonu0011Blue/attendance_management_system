from django.db import models
from django.conf import settings
from django.utils import timezone
from apps.common.models import TimeStampedModel

class NotificationState(TimeStampedModel):
    """
    Maintains the threshold compliance state machine per student per subject:
    1. Triggers immediate alert when crossing below 75%.
    2. Enforces non-aggressive cooldown before reminders.
    3. Resets state cleanly when student attendance recovers >= 75.00%.
    """
    student = models.ForeignKey(
        'students.Student',
        on_delete=models.CASCADE,
        related_name='notification_states'
    )
    subject = models.ForeignKey(
        'academics.Subject',
        on_delete=models.CASCADE,
        related_name='notification_states'
    )
    is_currently_deficient = models.BooleanField(default=False, db_index=True)
    last_percentage = models.FloatField(default=100.0)
    first_notified_at = models.DateTimeField(null=True, blank=True)
    last_reminded_at = models.DateTimeField(null=True, blank=True)
    reminder_count = models.PositiveIntegerField(default=0)

    class Meta:
        unique_together = ('student', 'subject')
        ordering = ['student', 'subject']

    def __str__(self):
        return f"{self.student.roll_number} - {self.subject.code} [{'DEFICIENT' if self.is_currently_deficient else 'COMPLIANT'}]"

class NotificationOutbox(TimeStampedModel):
    TYPE_CHOICES = [
        ('THRESHOLD_75_WARNING', 'Threshold 75% Warning'),
        ('ATTENDANCE_CORRECTION', 'Attendance Correction Notice'),
        ('SYSTEM_ALERT', 'System Alert'),
    ]
    STATUS_CHOICES = [
        ('PENDING', 'Pending Transmission'),
        ('PROCESSING', 'Claimed & In-Flight Transmission'),
        ('ACCEPTED_BY_PROVIDER', 'Accepted by Email Provider'),
        ('FAILED', 'Transmission Failed (Retrying)'),
        ('FAILED_PERMANENT', 'Permanently Failed / Dead-Letter'),
    ]

    recipient_email = models.EmailField(db_index=True)
    student = models.ForeignKey(
        'students.Student',
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name='notifications_received'
    )
    subject_line = models.CharField(max_length=255)
    body_text = models.TextField()
    notification_type = models.CharField(max_length=30, choices=TYPE_CHOICES, default='THRESHOLD_75_WARNING')
    status = models.CharField(max_length=30, choices=STATUS_CHOICES, default='PENDING', db_index=True)
    provider_name = models.CharField(max_length=30, default='console', blank=True)
    is_simulated = models.BooleanField(default=False)
    retry_count = models.PositiveSmallIntegerField(default=0)
    error_message = models.TextField(blank=True)
    sent_at = models.DateTimeField(null=True, blank=True)

    class Meta:
        ordering = ['-created_at']

    def __str__(self):
        return f"Outbox #{self.id} -> {self.recipient_email} [{self.status}]"


class AppNotification(TimeStampedModel):
    """
    Action-oriented, categorized in-app notification model for AMS users.
    Scoped strictly by recipient user and institution.
    Supports deduplication, per-user read tracking, and state resolution.
    """
    CATEGORY_CHOICES = [
        ('ACTION_REQUIRED', 'Action Required'),
        ('ATTENDANCE', 'Attendance & Sessions'),
        ('CORRECTION', 'Corrections & Approvals'),
        ('TIMETABLE', 'Timetable & Schedule'),
        ('IMPORT_JOB', 'Data Import & Extraction'),
        ('SYNC', 'Offline Synchronization'),
        ('SYSTEM', 'Administrative & System'),
    ]

    SEVERITY_CHOICES = [
        ('CRITICAL', 'Critical / Urgent'),
        ('WARNING', 'Warning'),
        ('INFO', 'Informational'),
    ]

    institution = models.ForeignKey(
        'institutions.Institution',
        on_delete=models.CASCADE,
        null=True,
        blank=True,
        related_name='app_notifications'
    )
    recipient = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.CASCADE,
        related_name='app_notifications'
    )
    category = models.CharField(max_length=30, choices=CATEGORY_CHOICES, default='ACTION_REQUIRED', db_index=True)
    severity = models.CharField(max_length=20, choices=SEVERITY_CHOICES, default='INFO', db_index=True)
    title = models.CharField(max_length=255)
    description = models.TextField()
    context_label = models.CharField(max_length=255, blank=True)
    resource_type = models.CharField(max_length=50, blank=True)
    resource_id = models.CharField(max_length=100, blank=True)
    action_url = models.CharField(max_length=255, blank=True)
    action_label = models.CharField(max_length=100, blank=True)
    is_read = models.BooleanField(default=False, db_index=True)
    read_at = models.DateTimeField(null=True, blank=True)
    is_resolved = models.BooleanField(default=False, db_index=True)
    resolved_at = models.DateTimeField(null=True, blank=True)
    dedup_key = models.CharField(max_length=255, db_index=True, blank=True)

    class Meta:
        ordering = ['-created_at']
        indexes = [
            models.Index(fields=['recipient', 'is_read', '-created_at']),
            models.Index(fields=['recipient', 'dedup_key']),
        ]

    def __str__(self):
        return f"[{self.severity}] {self.title} -> {self.recipient.email} (read={self.is_read})"

    def mark_as_read(self):
        if not self.is_read:
            self.is_read = True
            self.read_at = timezone.now()
            self.save(update_fields=['is_read', 'read_at'])


class AttendanceIntervention(TimeStampedModel):
    """
    Persistent audit and delivery record for role-based attendance interventions.
    Tracks communications initiated by Principal, HOD, Coordinator, or Faculty
    to Students, Parents, Subject Teachers, or Admins.
    """
    RECIPIENT_TYPES = [
        ('STUDENT', 'Student Official Email'),
        ('PARENT', 'Parent / Legal Guardian'),
        ('FACULTY_SUBJECT', 'Subject Teacher'),
        ('CLASS_COORDINATOR', 'Faculty Adviser / Class Coordinator'),
        ('HOD', 'Head of Department'),
        ('ADMIN', 'Principal / Institute Administration'),
    ]

    TEMPLATE_TYPES = [
        ('PARENT_ALERT', 'Parent Attendance Alert'),
        ('STUDENT_WARNING', 'Student Attendance Warning'),
        ('TEACHER_NOTICE', 'Subject Teacher Consultation Notice'),
        ('COORDINATOR_NOTICE', 'Class Coordinator Review Notice'),
        ('HOD_ESCALATION', 'HOD Escalation Notice'),
        ('REMINDER', 'Follow-up Reminder'),
        ('DISCREPANCY_REVIEW', 'Record Discrepancy Review'),
        ('CUSTOM', 'Custom Notice'),
    ]

    STATUS_CHOICES = [
        ('QUEUED', 'Queued for Delivery'),
        ('ACCEPTED_BY_PROVIDER', 'Accepted by Provider'),
        ('DELIVERED', 'Delivered to Recipient'),
        ('FAILED', 'Delivery Failed'),
    ]

    institution = models.ForeignKey(
        'institutions.Institution',
        on_delete=models.CASCADE,
        null=True,
        blank=True,
        related_name='attendance_interventions'
    )
    student = models.ForeignKey(
        'students.Student',
        on_delete=models.CASCADE,
        related_name='attendance_interventions'
    )
    initiated_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name='initiated_interventions'
    )
    recipient_type = models.CharField(max_length=30, choices=RECIPIENT_TYPES, db_index=True)
    recipient_name = models.CharField(max_length=200)
    recipient_email = models.EmailField(db_index=True)
    template_type = models.CharField(max_length=30, choices=TEMPLATE_TYPES, default='STUDENT_WARNING', db_index=True)
    subject_line = models.CharField(max_length=255)
    message_body = models.TextField()

    # Contextual attendance snapshot at time of intervention
    attendance_percentage = models.FloatField(default=0.0)
    lectures_conducted = models.PositiveIntegerField(default=0)
    lectures_attended = models.PositiveIntegerField(default=0)
    statutory_threshold = models.FloatField(default=75.0)

    # Optional subject context
    subject = models.ForeignKey(
        'academics.Subject',
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name='attendance_interventions'
    )

    # Delivery status
    outbox_item = models.ForeignKey(
        NotificationOutbox,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name='interventions'
    )
    status = models.CharField(max_length=30, choices=STATUS_CHOICES, default='QUEUED', db_index=True)
    is_simulated = models.BooleanField(default=False)
    error_message = models.TextField(blank=True, default='')
    sent_at = models.DateTimeField(null=True, blank=True)

    class Meta:
        ordering = ['-created_at']
        indexes = [
            models.Index(fields=['student', '-created_at']),
            models.Index(fields=['recipient_type', 'status']),
            models.Index(fields=['institution', '-created_at']),
        ]

    def __str__(self):
        return f"Intervention #{self.id} [{self.template_type}] -> {self.recipient_email} ({self.student.roll_number})"

