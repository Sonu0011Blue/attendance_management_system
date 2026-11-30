import re
from datetime import timedelta
from django.db import models, transaction
from django.utils import timezone
from django.conf import settings


class EscalationCase(models.Model):
    """
    Two-Way Academic Escalation & Student Intervention Case.
    Supports upward escalation (Teacher -> Adviser -> HOD -> Principal)
    and downward directives (Principal -> HOD -> Teacher).
    """

    class Severity(models.TextChoices):
        LOW = 'LOW', 'Low Priority (7 Days)'
        MEDIUM = 'MEDIUM', 'Medium Priority (5 Days)'
        HIGH = 'HIGH', 'High Priority (3 Days)'
        URGENT = 'URGENT', 'Urgent Escalation (48 Hours)'

    class ConcernCategory(models.TextChoices):
        ATTENDANCE_DEFICIT = 'ATTENDANCE_DEFICIT', 'Attendance Below 75% Threshold'
        REPEATED_ABSENCE = 'REPEATED_ABSENCE', 'Repeated Consecutive Absences'
        SUDDEN_DETERIORATION = 'SUDDEN_DETERIORATION', 'Sudden Deterioration in Attendance'
        DISPUTED_RECORD = 'DISPUTED_RECORD', 'Incomplete or Disputed Attendance Record'
        ACADEMIC_DIFFICULTY = 'ACADEMIC_DIFFICULTY', 'Academic Difficulty & Falling Behind'
        BEHAVIORAL_CONCERN = 'BEHAVIORAL_CONCERN', 'Disciplinary or Behavioral Concern'
        PARENTAL_UNRESPONSIVENESS = 'PARENTAL_UNRESPONSIVENESS', 'Parent / Guardian Unresponsiveness'
        HOD_INTERVENTION_REQUIRED = 'HOD_INTERVENTION_REQUIRED', 'Direct HOD Intervention Required'
        OTHER = 'OTHER', 'Other Academic Concern'

    class Status(models.TextChoices):
        DRAFT = 'DRAFT', 'Draft'
        SUBMITTED = 'SUBMITTED', 'Submitted for Review'
        UNDER_REVIEW = 'UNDER_REVIEW', 'Under Review'
        INFO_REQUESTED = 'INFO_REQUESTED', 'Information / Clarification Requested'
        ACTION_ASSIGNED = 'ACTION_ASSIGNED', 'Action Assigned to Faculty'
        AWAITING_FOLLOWUP = 'AWAITING_FOLLOWUP', 'Awaiting Follow-up Execution'
        ESCALATED_HOD = 'ESCALATED_HOD', 'Escalated to HOD'
        ESCALATED_PRINCIPAL = 'ESCALATED_PRINCIPAL', 'Escalated to Principal'
        DIRECTIVE_ISSUED = 'DIRECTIVE_ISSUED', 'Executive Directive Issued'
        RESOLVED = 'RESOLVED', 'Resolved'
        REOPENED = 'REOPENED', 'Reopened'
        ARCHIVED = 'ARCHIVED', 'Archived'

    class EscalationLevel(models.TextChoices):
        TEACHER = 'TEACHER', 'Subject Teacher'
        FACULTY_ADVISER = 'FACULTY_ADVISER', 'Faculty Adviser / Class Coordinator'
        HOD = 'HOD', 'Head of Department'
        PRINCIPAL = 'PRINCIPAL', 'Principal / Institutional Authority'

    reference_number = models.CharField(max_length=32, unique=True, db_index=True)
    institution = models.ForeignKey(
        'institutions.Institution',
        on_delete=models.CASCADE,
        null=True,
        blank=True,
        related_name='escalations'
    )
    student = models.ForeignKey(
        'students.Student',
        on_delete=models.CASCADE,
        related_name='escalation_cases'
    )
    subject = models.ForeignKey(
        'academics.Subject',
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name='escalation_cases'
    )
    division = models.ForeignKey(
        'academics.Division',
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name='escalation_cases'
    )
    department = models.ForeignKey(
        'academics.Department',
        on_delete=models.CASCADE,
        related_name='escalation_cases'
    )
    academic_year = models.ForeignKey(
        'academics.AcademicYear',
        on_delete=models.SET_NULL,
        null=True,
        blank=True
    )

    # Actor lineage
    initiator = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.CASCADE,
        related_name='initiated_escalations'
    )
    initiator_role = models.CharField(max_length=32, choices=EscalationLevel.choices)
    current_owner = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name='owned_escalations'
    )
    current_role = models.CharField(max_length=32, choices=EscalationLevel.choices)

    # Escalation specifics
    concern_category = models.CharField(max_length=64, choices=ConcernCategory.choices)
    severity = models.CharField(max_length=16, choices=Severity.choices, default=Severity.MEDIUM)
    status = models.CharField(max_length=32, choices=Status.choices, default=Status.SUBMITTED, db_index=True)
    
    title = models.CharField(max_length=255)
    description = models.TextField()
    actions_attempted = models.TextField(blank=True, default='')
    recommended_action = models.TextField(blank=True, default='')

    # Authoritative attendance snapshot at creation time
    evidence_summary = models.TextField(blank=True, default='')
    attendance_percentage = models.DecimalField(max_digits=5, decimal_places=2, null=True, blank=True)
    lectures_conducted = models.IntegerField(default=0)
    lectures_attended = models.IntegerField(default=0)

    # Confidentiality & SLA
    is_confidential = models.BooleanField(
        default=False,
        help_text='If True, visible only to current reviewer, HOD, and Principal.'
    )
    deadline = models.DateTimeField(null=True, blank=True, db_index=True)

    # Resolution outcome
    resolution_notes = models.TextField(blank=True, default='')
    resolution_outcome = models.CharField(max_length=64, blank=True, default='')
    resolved_at = models.DateTimeField(null=True, blank=True)
    resolved_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name='resolved_escalations'
    )

    created_at = models.DateTimeField(auto_now_add=True, db_index=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ['-created_at']
        indexes = [
            models.Index(fields=['department', 'status']),
            models.Index(fields=['current_owner', 'status']),
            models.Index(fields=['severity', 'status']),
        ]

    def __str__(self):
        return f"{self.reference_number} - {self.student.roll_number} ({self.get_severity_display()})"

    @property
    def is_overdue(self) -> bool:
        if not self.deadline:
            return False
        if self.status in [self.Status.RESOLVED, self.Status.ARCHIVED]:
            return False
        return timezone.now() > self.deadline

    @classmethod
    def generate_next_reference_number(cls, year: int = None) -> str:
        """
        Generates thread-safe reference: ESC-2026-0001
        """
        current_year = year or timezone.now().year
        prefix = f"ESC-{current_year}-"
        with transaction.atomic():
            latest = (
                cls.objects.select_for_update()
                .filter(reference_number__startswith=prefix)
                .order_by('-reference_number')
                .values_list('reference_number', flat=True)
                .first()
            )
            if latest:
                match = re.search(rf'^{prefix}(\d+)$', latest)
                next_seq = int(match.group(1)) + 1 if match else 1
            else:
                next_seq = 1
            return f"{prefix}{next_seq:04d}"

    @classmethod
    def calculate_default_deadline(cls, severity: str) -> timezone.datetime:
        """
        Computes SLA deadline according to severity:
        - URGENT: 48 hours
        - HIGH: 3 days
        - MEDIUM: 5 days
        - LOW: 7 days
        """
        now = timezone.now()
        if severity == cls.Severity.URGENT:
            return now + timedelta(hours=48)
        elif severity == cls.Severity.HIGH:
            return now + timedelta(days=3)
        elif severity == cls.Severity.MEDIUM:
            return now + timedelta(days=5)
        else:
            return now + timedelta(days=7)


class EscalationActionDirective(models.Model):
    """
    Downward Directive or Assigned Action from Principal to HOD,
    or HOD to Subject Teacher / Faculty Adviser.
    """

    class ActionType(models.TextChoices):
        COUNSELING = 'COUNSELING', 'Student Academic Counseling'
        PARENT_MEETING = 'PARENT_MEETING', 'Mandatory Parent-Teacher Conference'
        REMEDIAL_CLASSES = 'REMEDIAL_CLASSES', 'Remedial Lecture & Tutorial Attendance'
        ATTENDANCE_CORRECTION_REVIEW = 'ATTENDANCE_CORRECTION_REVIEW', 'Attendance Audit & Discrepancy Review'
        FORMAL_WARNING = 'FORMAL_WARNING', 'Statutory Attendance Warning Letter'
        DIRECT_INTERVENTION = 'DIRECT_INTERVENTION', 'Direct Departmental Action'
        OTHER = 'OTHER', 'Other Assigned Follow-up'

    class Status(models.TextChoices):
        PENDING = 'PENDING', 'Pending Assignment / Execution'
        IN_PROGRESS = 'IN_PROGRESS', 'In Progress'
        COMPLETED = 'COMPLETED', 'Completed with Outcome'
        OVERDUE = 'OVERDUE', 'Overdue'
        CANCELLED = 'CANCELLED', 'Cancelled / Superseded'

    case = models.ForeignKey(
        EscalationCase,
        on_delete=models.CASCADE,
        related_name='directives'
    )
    issued_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.CASCADE,
        related_name='issued_directives'
    )
    assigned_to = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.CASCADE,
        related_name='assigned_directives'
    )
    assigned_role = models.CharField(max_length=32, choices=EscalationCase.EscalationLevel.choices)
    action_type = models.CharField(max_length=64, choices=ActionType.choices)
    directive_text = models.TextField()
    deadline = models.DateTimeField(null=True, blank=True)
    status = models.CharField(max_length=32, choices=Status.choices, default=Status.PENDING)
    
    completion_notes = models.TextField(blank=True, default='')
    completed_at = models.DateTimeField(null=True, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ['-created_at']

    def __str__(self):
        return f"Directive #{self.id} for {self.case.reference_number} -> {self.assigned_to.full_name}"

    @property
    def is_overdue(self) -> bool:
        if not self.deadline or self.status == self.Status.COMPLETED:
            return False
        return timezone.now() > self.deadline


class EscalationComment(models.Model):
    """
    Two-Way Discussion Thread on Escalation Case.
    Supports comments, clarification requests, replies, and internal notes.
    """

    class CommentType(models.TextChoices):
        GENERAL = 'GENERAL', 'General Discussion / Reply'
        INFO_REQUEST = 'INFO_REQUEST', 'Information / Clarification Request'
        INFO_REPLY = 'INFO_REPLY', 'Clarification Response'
        DIRECTIVE = 'DIRECTIVE', 'Executive Directive Note'
        STATUS_CHANGE = 'STATUS_CHANGE', 'Status Transition Notice'
        ESCALATION_NOTE = 'ESCALATION_NOTE', 'Escalation Routing Justification'
        RETURN_NOTE = 'RETURN_NOTE', 'Return to Lower Level Note'
        INTERNAL_NOTE = 'INTERNAL_NOTE', 'Confidential Internal Reviewer Note'

    case = models.ForeignKey(
        EscalationCase,
        on_delete=models.CASCADE,
        related_name='comments'
    )
    author = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.CASCADE,
        related_name='escalation_comments'
    )
    author_role = models.CharField(max_length=32)
    comment_type = models.CharField(max_length=32, choices=CommentType.choices, default=CommentType.GENERAL)
    message = models.TextField()
    is_internal = models.BooleanField(
        default=False,
        help_text='If True, visible only to HOD, Principal, and Administrators.'
    )
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ['created_at']

    def __str__(self):
        return f"Comment by {self.author.full_name} on {self.case.reference_number}"


def private_escalation_upload_path(instance, filename):
    import os
    import uuid
    from django.utils import timezone
    ext = os.path.splitext(filename)[1].lower()
    now = timezone.now()
    return f"private/escalation_evidence/{now:%Y}/{now:%m}/{uuid.uuid4().hex}{ext}"


class EscalationAttachment(models.Model):
    """
    Supporting Evidence Attachment for Escalation Case.
    """
    case = models.ForeignKey(
        EscalationCase,
        on_delete=models.CASCADE,
        related_name='attachments'
    )
    uploaded_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.CASCADE,
        related_name='uploaded_escalation_attachments'
    )
    file = models.FileField(upload_to=private_escalation_upload_path)
    original_filename = models.CharField(max_length=255)
    file_size = models.IntegerField(default=0)
    mime_type = models.CharField(max_length=128, default='application/octet-stream')
    description = models.CharField(max_length=255, blank=True, default='')
    is_confidential = models.BooleanField(default=False)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ['-created_at']

    def __str__(self):
        return f"{self.original_filename} ({self.case.reference_number})"


class EscalationAuditLog(models.Model):
    """
    Immutable Audit Journal for All Case Events, Transitions, and Directives.
    """
    case = models.ForeignKey(
        EscalationCase,
        on_delete=models.CASCADE,
        related_name='audit_logs'
    )
    actor = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.SET_NULL,
        null=True,
        blank=True
    )
    actor_role = models.CharField(max_length=32)
    action = models.CharField(max_length=64)
    from_status = models.CharField(max_length=32, blank=True, default='')
    to_status = models.CharField(max_length=32, blank=True, default='')
    details = models.TextField(blank=True, default='')
    ip_address = models.GenericIPAddressField(null=True, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ['-created_at']

    def __str__(self):
        return f"{self.action} on {self.case.reference_number} by {self.actor_role}"
