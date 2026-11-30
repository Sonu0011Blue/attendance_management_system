import os
import uuid
from django.db import models
from django.conf import settings
from django.utils import timezone
from apps.common.models import TimeStampedModel

def correction_evidence_path(instance, filename):
    now = timezone.now()
    ext = os.path.splitext(filename)[1].lower()
    safe_name = f"{uuid.uuid4().hex}{ext}"
    return os.path.join('correction_evidence', now.strftime('%Y'), now.strftime('%m'), safe_name)

class CorrectionRequest(TimeStampedModel):
    STATUS_CHOICES = [
        ('PENDING', 'Pending HOD Approval'),
        ('APPROVED', 'Approved & Applied'),
        ('REJECTED', 'Rejected'),
        ('AUTO_APPLIED', 'Auto-Applied (24h Faculty Window)'),
        ('INFO_REQUESTED', 'Information Requested'),
    ]

    attendance_record = models.ForeignKey(
        'attendance.AttendanceRecord',
        on_delete=models.PROTECT,
        related_name='correction_requests'
    )
    requested_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.PROTECT,
        related_name='submitted_corrections'
    )
    original_status = models.CharField(max_length=20)
    new_status = models.CharField(max_length=20)
    reason = models.TextField(help_text="Mandatory institutional justification for modifying an academic record")
    status = models.CharField(max_length=25, choices=STATUS_CHOICES, default='PENDING', db_index=True)

    reviewed_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name='reviewed_corrections'
    )
    reviewed_at = models.DateTimeField(null=True, blank=True)
    review_remarks = models.TextField(blank=True)

    # Multi-step inquiry workflow (HOD Request More Information)
    info_request_note = models.TextField(blank=True, help_text="HOD inquiry or request for additional information/evidence")
    info_requested_at = models.DateTimeField(null=True, blank=True)
    faculty_response_note = models.TextField(blank=True, help_text="Faculty response to HOD inquiry")
    faculty_responded_at = models.DateTimeField(null=True, blank=True)

    class Meta:
        ordering = ['-created_at']
        constraints = [
            models.UniqueConstraint(
                fields=['attendance_record'],
                condition=models.Q(status__in=['PENDING', 'INFO_REQUESTED']),
                name='unique_open_correction_per_record',
            )
        ]

    def __str__(self):
        return f"Correction #{self.id} for Record #{self.attendance_record_id} ({self.original_status} -> {self.new_status}) [{self.status}]"


class CorrectionAttachment(TimeStampedModel):
    correction_request = models.ForeignKey(
        CorrectionRequest,
        on_delete=models.CASCADE,
        related_name='attachments'
    )
    uploaded_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.PROTECT,
        related_name='uploaded_correction_attachments'
    )
    file = models.FileField(upload_to=correction_evidence_path)
    original_filename = models.CharField(max_length=255)
    file_size = models.PositiveIntegerField(help_text="File size in bytes")
    content_type = models.CharField(max_length=100)
    description = models.CharField(max_length=255, blank=True)
    sha256_hash = models.CharField(max_length=64, blank=True)
    is_supplementary = models.BooleanField(
        default=False,
        help_text="True if uploaded in response to an HOD inquiry"
    )

    class Meta:
        ordering = ['created_at']

    def __str__(self):
        return f"Attachment #{self.id} for Correction #{self.correction_request_id} ({self.original_filename})"
