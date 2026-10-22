from django.utils import timezone
from django.db import transaction
from django.conf import settings
import datetime
from apps.attendance.models import AttendanceRecord
from apps.audit.services import log_audit_entry
from .models import CorrectionRequest

def calculate_working_hours_elapsed(start_dt, end_dt) -> float:
    """
    PROD-02: Calculates elapsed working hours excluding weekends (Saturday and Sunday).
    Ensures that attendance marked on Friday afternoon has its 24-hour faculty correction
    window preserved across the weekend until Monday.
    """
    if end_dt <= start_dt:
        return 0.0

    total_seconds = (end_dt - start_dt).total_seconds()
    cur_date = start_dt.date()
    end_date = end_dt.date()
    weekend_seconds = 0.0

    while cur_date <= end_date:
        if cur_date.weekday() in (5, 6): # Saturday=5, Sunday=6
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

def submit_correction_request(
    record: AttendanceRecord,
    new_status: str,
    reason: str,
    user
) -> CorrectionRequest:
    """
    Implements the Hybrid Correction Model:
    1. Faculty may directly correct attendance within 24 hours of creation.
    2. Older or restricted corrections create a formal PENDING request requiring HOD approval.
    """
    if not reason.strip():
        raise ValueError("A justification reason is mandatory for attendance corrections.")

    new_status = new_status.upper()
    if new_status not in ['PRESENT', 'ABSENT']:
        raise ValueError("Target status must be either PRESENT or ABSENT.")

    if record.status == new_status:
        raise ValueError("Target status is identical to current attendance status.")

    window_hours = getattr(settings, 'FACULTY_CORRECTION_WINDOW_HOURS', 24)
    elapsed_working_hours = calculate_working_hours_elapsed(record.created_at, timezone.now())
    is_within_window = elapsed_working_hours <= window_hours
    is_author = (user == record.marked_by or user == record.session.faculty)

    with transaction.atomic():
        if (is_within_window and is_author) or user.role in ['HOD', 'ADMIN'] or user.is_superuser:
            # Auto-applied under 24-hour faculty grace window or direct HOD action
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
                review_remarks="Auto-applied under 24-hour faculty correction grace policy."
            )

            # Record in immutable audit log
            log_audit_entry(
                actor=user,
                action_type='CORRECT',
                entity_name='AttendanceRecord',
                entity_id=record.id,
                old_values={'status': orig_status},
                new_values={'status': new_status},
                reason=reason.strip()
            )

            # Invalidate calculation cache
            from apps.attendance.services import invalidate_student_attendance_cache
            invalidate_student_attendance_cache(record.student_id)

            # Re-evaluate threshold warnings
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
            return req

def review_correction_request(
    correction: CorrectionRequest,
    approved: bool,
    reviewer,
    remarks: str = ""
) -> CorrectionRequest:
    """
    HOD/Admin review of a pending attendance correction request.
    """
    if correction.status != 'PENDING':
        raise ValueError(f"Correction request is already {correction.status}.")

    with transaction.atomic():
        correction.reviewed_by = reviewer
        correction.reviewed_at = timezone.now()
        correction.review_remarks = remarks.strip()

        if approved:
            correction.status = 'APPROVED'
            record = correction.attendance_record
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
                reason=f"Approved by {reviewer.full_name}. Remarks: {remarks}"
            )

            # Invalidate calculation cache
            from apps.attendance.services import invalidate_student_attendance_cache
            invalidate_student_attendance_cache(record.student_id)

            from apps.notifications.services import evaluate_threshold_for_division
            evaluate_threshold_for_division(record.session.division, record.session.subject)
        else:
            correction.status = 'REJECTED'
            log_audit_entry(
                actor=reviewer,
                action_type='REJECT_CORRECTION',
                entity_name='AttendanceRecord',
                entity_id=correction.attendance_record_id,
                old_values={'status': correction.original_status},
                new_values={'status': correction.original_status},
                reason=f"Rejected by {reviewer.full_name}. Remarks: {remarks}"
            )

        correction.save()
        return correction
