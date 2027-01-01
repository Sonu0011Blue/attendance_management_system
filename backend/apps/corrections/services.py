from django.utils import timezone
from django.db import transaction
from django.conf import settings
import datetime
import hashlib
import os
from apps.attendance.models import AttendanceRecord
from apps.audit.services import log_audit_entry
from .models import CorrectionRequest, CorrectionAttachment

ALLOWED_EXTENSIONS = {'.pdf', '.jpg', '.jpeg', '.png', '.webp'}
ALLOWED_MIME_TYPES = {'application/pdf', 'image/jpeg', 'image/png', 'image/webp'}
MAX_FILE_SIZE = 10 * 1024 * 1024  # 10 MB per file
MAX_FILES_COUNT = 5


def validate_uploaded_evidence(file_obj):
    """
    Validates uploaded file against size limits, allowed extensions, and magic byte signatures.
    Computes SHA-256 integrity checksum.
    Returns (content_type, sha256_hash).
    """
    if file_obj.size > MAX_FILE_SIZE:
        raise ValueError(f"File '{file_obj.name}' exceeds the maximum allowed size of 10MB.")
    if file_obj.size == 0:
        raise ValueError(f"File '{file_obj.name}' is empty (0 bytes).")

    ext = os.path.splitext(file_obj.name)[1].lower()
    if ext not in ALLOWED_EXTENSIONS:
        raise ValueError(f"Unsupported file format '{ext}'. Allowed formats: PDF, JPG, JPEG, PNG, WEBP.")

    initial_pos = file_obj.tell() if hasattr(file_obj, 'tell') else 0
    header = file_obj.read(32)
    if hasattr(file_obj, 'seek'):
        file_obj.seek(initial_pos)

    if ext == '.pdf':
        if not header.startswith(b'%PDF-'):
            raise ValueError(f"File '{file_obj.name}' is not a valid PDF document.")
        content_type = 'application/pdf'
    elif ext in ('.jpg', '.jpeg'):
        if not header.startswith(b'\xff\xd8\xff'):
            raise ValueError(f"File '{file_obj.name}' is not a valid JPEG image.")
        content_type = 'image/jpeg'
    elif ext == '.png':
        if not header.startswith(b'\x89PNG\r\n\x1a\n'):
            raise ValueError(f"File '{file_obj.name}' is not a valid PNG image.")
        content_type = 'image/png'
    elif ext == '.webp':
        if not (header.startswith(b'RIFF') and b'WEBP' in header):
            raise ValueError(f"File '{file_obj.name}' is not a valid WEBP image.")
        content_type = 'image/webp'
    else:
        content_type = 'application/octet-stream'

    hasher = hashlib.sha256()
    for chunk in file_obj.chunks():
        hasher.update(chunk)
    sha256 = hasher.hexdigest()
    if hasattr(file_obj, 'seek'):
        file_obj.seek(0)

    return content_type, sha256


def add_attachments_to_correction(correction: CorrectionRequest, user, files, descriptions=None, is_supplementary=False):
    """
    Validates and persists uploaded evidence files associated with a correction request.
    """
    if not files:
        return []

    if len(files) > MAX_FILES_COUNT:
        raise ValueError(f"Maximum of {MAX_FILES_COUNT} files allowed per submission.")

    created_attachments = []
    for idx, f in enumerate(files):
        content_type, sha256 = validate_uploaded_evidence(f)
        desc = ""
        if isinstance(descriptions, dict):
            desc = descriptions.get(f.name, "") or descriptions.get(str(idx), "")
        elif isinstance(descriptions, (list, tuple)) and idx < len(descriptions):
            desc = descriptions[idx] or ""
        elif isinstance(descriptions, str):
            desc = descriptions

        attachment = CorrectionAttachment.objects.create(
            correction_request=correction,
            uploaded_by=user,
            file=f,
            original_filename=f.name,
            file_size=f.size,
            content_type=content_type,
            description=str(desc).strip()[:255],
            sha256_hash=sha256,
            is_supplementary=is_supplementary
        )
        created_attachments.append(attachment)

    return created_attachments


def calculate_working_hours_elapsed(start_dt, end_dt, institution_id=None) -> float:
    """
    PROD-02 + R6.4: Calculates elapsed working hours excluding weekends (Saturday and Sunday,
    unless marked WORKING_SATURDAY) and institutional AcademicCalendarEvent holidays where
    blocks_correction_clock=True.
    """
    if end_dt <= start_dt:
        return 0.0

    from apps.academics.models import AcademicCalendarEvent

    total_seconds = (end_dt - start_dt).total_seconds()
    cur_date = start_dt.date()
    end_date = end_dt.date()
    weekend_seconds = 0.0

    cal_qs = AcademicCalendarEvent.objects.filter(
        start_date__lte=end_date,
        end_date__gte=cur_date,
    )
    if institution_id is not None:
        cal_qs = cal_qs.filter(institution_id=institution_id)
    holiday_ranges = []
    working_saturday_ranges = []
    for ev in cal_qs:
        if ev.blocks_correction_clock:
            holiday_ranges.append((ev.start_date, ev.end_date))
        elif ev.event_type == 'WORKING_SATURDAY':
            working_saturday_ranges.append((ev.start_date, ev.end_date))

    while cur_date <= end_date:
        is_working_sat = any(s <= cur_date <= e for s, e in working_saturday_ranges)
        is_holiday = any(s <= cur_date <= e for s, e in holiday_ranges)
        is_non_working = is_holiday or (cur_date.weekday() in (5, 6) and not is_working_sat)
        if is_non_working:
            day_min = datetime.datetime.combine(cur_date, datetime.time.min)
            day_max = datetime.datetime.combine(cur_date, datetime.time.max)
            if timezone.is_aware(start_dt):
                tz = timezone.get_current_timezone()
                day_start = timezone.make_aware(day_min, tz)
                day_end = timezone.make_aware(day_max, tz)
            else:
                day_start = day_min
                day_end = day_max

            overlap_start = max(start_dt, day_start)
            overlap_end = min(end_dt, day_end)
            if overlap_end > overlap_start:
                weekend_seconds += (overlap_end - overlap_start).total_seconds()
        cur_date += datetime.timedelta(days=1)

    working_seconds = max(0.0, total_seconds - weekend_seconds)
    return round(working_seconds / 3600.0, 2)


class StaleCorrectionError(Exception):
    """Raised when an attendance record changed since the correction was requested."""
    pass


def submit_correction_request(
    record: AttendanceRecord,
    new_status: str,
    reason: str,
    user,
    files=None,
    descriptions=None
) -> CorrectionRequest:
    """
    Implements the Hybrid Correction Model with optional supporting evidence (R2.5):
    1. Object-level authorization via apps.common.policy.can('submit_correction', record).
    2. Faculty may directly correct attendance within 24 hours of creation (AUTO_APPLIED).
    3. Older corrections create a formal PENDING request requiring HOD approval.
    4. Same-department HOD direct corrections are recorded explicitly as HOD_DIRECT.
    """
    from apps.common.policy import can

    if not can(user, 'submit_correction', record):
        raise PermissionError("You are not authorized to submit a correction for this attendance record.")

    if not reason.strip():
        raise ValueError("A justification reason is mandatory for attendance corrections.")

    new_status = new_status.upper()
    if new_status not in ['PRESENT', 'ABSENT']:
        raise ValueError("Target status must be either PRESENT or ABSENT.")

    if record.status == new_status:
        raise ValueError("Target status is identical to current attendance status.")

    window_hours = record.session.institution.faculty_correction_window_hours
    if window_hours is None:
        window_hours = getattr(settings, 'FACULTY_CORRECTION_WINDOW_HOURS', 24)
    session_state = getattr(record.session, 'lifecycle_state', None)
    window_start = getattr(session_state, 'finalized_at', None) or record.created_at
    elapsed_working_hours = calculate_working_hours_elapsed(
        window_start,
        timezone.now(),
        institution_id=record.session.institution_id,
    )
    is_within_window = elapsed_working_hours <= window_hours
    is_author = (user == record.marked_by or user == record.session.faculty)
    # INST-10 interim default: HOD direct attendance correction bypass is disabled.
    is_hod_direct = False

    with transaction.atomic():
        record = AttendanceRecord.objects.select_for_update().get(pk=record.pk)

        if CorrectionRequest.objects.filter(
            attendance_record=record, status__in=['PENDING', 'INFO_REQUESTED']
        ).exists():
            raise ValueError("An open correction request already exists for this attendance record.")

        if (is_within_window and is_author) or is_hod_direct:
            # Auto-applied under 24-hour faculty grace window or explicit HOD direct correction
            orig_status = record.status
            record.status = new_status
            record.save(update_fields=['status', 'updated_at'])
            record.session.save(update_fields=['updated_at'])

            req = CorrectionRequest.objects.create(
                attendance_record=record,
                requested_by=user,
                original_status=orig_status,
                new_status=new_status,
                reason=reason.strip(),
                status='AUTO_APPLIED',
                reviewed_by=user,
                reviewed_at=timezone.now(),
                review_remarks=(
                    f"HOD_DIRECT: {reason.strip()}"
                    if is_hod_direct
                    else "Auto-applied under 24-hour faculty correction grace policy."
                ),
            )

            # Persist evidence attachments if provided
            if files:
                add_attachments_to_correction(req, user, files, descriptions)

            # Record in immutable audit log
            log_audit_entry(
                actor=user,
                action_type='HOD_DIRECT_CORRECTION' if is_hod_direct else 'CORRECT',
                entity_name='AttendanceRecord',
                entity_id=record.id,
                old_values={'status': orig_status},
                new_values={'status': new_status},
                reason=reason.strip()
            )

            # Invalidate calculation cache
            from apps.attendance.services import invalidate_student_attendance_cache
            invalidate_student_attendance_cache(record.student_id)

            from apps.notifications.services import evaluate_threshold_for_division
            evaluate_threshold_for_division(record.session.division, record.session.subject)

            return req
        else:
            # Requires HOD Review
            req = CorrectionRequest.objects.create(
                attendance_record=record,
                requested_by=user,
                original_status=record.status,
                new_status=new_status,
                reason=reason.strip(),
                status='PENDING'
            )

            # Persist evidence attachments if provided
            if files:
                add_attachments_to_correction(req, user, files, descriptions)

            return req


def review_correction_request(
    correction: CorrectionRequest,
    approved=None,
    reviewer=None,
    remarks: str = "",
    action=None
) -> CorrectionRequest:
    """
    HOD/Admin review of a pending attendance correction request (R2.6).
    Uses row-level locking (select_for_update) and stale-record detection.
    """
    from apps.common.policy import can

    if reviewer is not None and not can(reviewer, 'review_correction', correction):
        raise PermissionError("You are not authorized to review this correction request.")

    # Resolve action from action or approved argument
    if action is None:
        if approved is not None:
            if isinstance(approved, bool):
                action = 'APPROVE' if approved else 'REJECT'
            else:
                action = str(approved)
        else:
            action = 'APPROVE'

    action = str(action).upper()

    if action not in ['APPROVE', 'REJECT', 'REQUEST_INFO']:
        raise ValueError(f"Invalid review action '{action}'. Must be APPROVE, REJECT, or REQUEST_INFO.")

    with transaction.atomic():
        correction = CorrectionRequest.objects.select_for_update().get(pk=correction.pk)
        record = AttendanceRecord.objects.select_for_update().get(pk=correction.attendance_record_id)

        # Idempotent double-submit of the same APPROVE/REJECT by the same reviewer
        if action == 'APPROVE' and correction.status == 'APPROVED' and correction.reviewed_by_id == getattr(reviewer, 'id', None):
            return correction
        if action == 'REJECT' and correction.status == 'REJECTED' and correction.reviewed_by_id == getattr(reviewer, 'id', None):
            return correction

        if correction.status not in ['PENDING', 'INFO_REQUESTED']:
            raise ValueError(f"Correction request is already {correction.status}.")

        if action == 'APPROVE':
            if record.status != correction.original_status:
                raise StaleCorrectionError(
                    f"Stale correction: record status changed from {correction.original_status} to {record.status}."
                )

            correction.status = 'APPROVED'
            correction.reviewed_by = reviewer
            correction.reviewed_at = timezone.now()
            correction.review_remarks = remarks.strip()

            orig_status = record.status
            record.status = correction.new_status
            record.save(update_fields=['status', 'updated_at'])
            record.session.save(update_fields=['updated_at'])

            log_audit_entry(
                actor=reviewer,
                action_type='APPROVE_CORRECTION',
                entity_name='AttendanceRecord',
                entity_id=record.id,
                old_values={'status': orig_status},
                new_values={'status': correction.new_status},
                reason=f"Approved by {reviewer.full_name}. Remarks: {remarks.strip()}"
            )

            # Invalidate calculation cache
            from apps.attendance.services import invalidate_student_attendance_cache
            invalidate_student_attendance_cache(record.student_id)

            from apps.notifications.services import evaluate_threshold_for_division
            evaluate_threshold_for_division(record.session.division, record.session.subject)

        elif action == 'REJECT':
            if len(remarks.strip()) < 5:
                raise ValueError("A mandatory statutory justification reason (at least 5 characters) is required to reject a correction.")

            correction.status = 'REJECTED'
            correction.reviewed_by = reviewer
            correction.reviewed_at = timezone.now()
            correction.review_remarks = remarks.strip()

            log_audit_entry(
                actor=reviewer,
                action_type='REJECT_CORRECTION',
                entity_name='AttendanceRecord',
                entity_id=correction.attendance_record_id,
                old_values={'status': correction.original_status},
                new_values={'status': correction.original_status},
                reason=f"Rejected by {reviewer.full_name}. Remarks: {remarks.strip()}"
            )

        elif action == 'REQUEST_INFO':
            if len(remarks.strip()) < 5:
                raise ValueError("A mandatory explanation message (at least 5 characters) is required when requesting more information.")

            correction.status = 'INFO_REQUESTED'
            correction.info_request_note = remarks.strip()
            correction.info_requested_at = timezone.now()
            correction.reviewed_by = reviewer

            log_audit_entry(
                actor=reviewer,
                action_type='REQUEST_INFO_CORRECTION',
                entity_name='CorrectionRequest',
                entity_id=correction.id,
                old_values={'status': 'PENDING'},
                new_values={'status': 'INFO_REQUESTED'},
                reason=f"Information requested by {reviewer.full_name}: {remarks.strip()}"
            )

        correction.save()
        return correction


def respond_to_info_request(
    correction: CorrectionRequest,
    user,
    response_note: str,
    files=None,
    descriptions=None
) -> CorrectionRequest:
    """
    Enables faculty member to respond to an HOD information request with explanation and/or supplementary attachments.
    Returns request to PENDING state for HOD re-evaluation.
    """
    if correction.requested_by_id != user.id and not (user.role in ['ADMIN'] or user.is_superuser):
        raise ValueError("Only the requesting faculty member can respond to this inquiry.")

    if correction.status != 'INFO_REQUESTED':
        raise ValueError(f"Cannot respond: Request is in '{correction.status}' state (must be INFO_REQUESTED).")

    if len(response_note.strip()) < 5:
        raise ValueError("A complete response explanation (at least 5 characters) is mandatory.")

    with transaction.atomic():
        correction.status = 'PENDING'
        correction.faculty_response_note = response_note.strip()
        correction.faculty_responded_at = timezone.now()

        if files:
            add_attachments_to_correction(
                correction,
                user,
                files,
                descriptions,
                is_supplementary=True
            )

        correction.save()

        log_audit_entry(
            actor=user,
            action_type='RESPOND_CORRECTION',
            entity_name='CorrectionRequest',
            entity_id=correction.id,
            old_values={'status': 'INFO_REQUESTED'},
            new_values={'status': 'PENDING'},
            reason=f"Faculty response: {response_note.strip()}"
        )

        return correction
