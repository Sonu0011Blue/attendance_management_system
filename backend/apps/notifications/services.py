import os
import logging
import smtplib
from abc import ABC, abstractmethod
from datetime import timedelta
from typing import Optional
from django.utils import timezone
from django.conf import settings
from django.core.mail import EmailMessage, send_mail
from apps.academics.models import Division, Subject
from apps.students.models import Student
from apps.common.circuit_breaker import get_circuit_breaker, CircuitOpenException
from .models import NotificationState, NotificationOutbox

logger = logging.getLogger(__name__)

class BaseEmailProvider(ABC):
    @abstractmethod
    def send_email(self, to_email: str, subject: str, body: str) -> bool:
        pass

class ConsoleEmailProvider(BaseEmailProvider):
    def send_email(self, to_email: str, subject: str, body: str) -> bool:
        logger.info("[Console Email] TO: %s | SUBJECT: %s\n%s", to_email, subject, body)
        return True

class SMTPEmailProvider(BaseEmailProvider):
    def send_email(self, to_email: str, subject: str, body: str) -> bool:
        cb = get_circuit_breaker('smtp_email', failure_threshold=3, recovery_timeout=60.0)
        if not cb.can_execute():
            raise CircuitOpenException('smtp_email', cb.get_status().get('cooldown_remaining_seconds', 60.0))

        host = getattr(settings, 'EMAIL_HOST', '')
        password = getattr(settings, 'EMAIL_HOST_PASSWORD', '')
        if not host or not password:
            cb.record_failure(ValueError("Missing EMAIL_HOST or EMAIL_HOST_PASSWORD"))
            logger.error("SMTP delivery aborted: Missing EMAIL_HOST or EMAIL_HOST_PASSWORD configuration.")
            raise ValueError("Email delivery error: SMTP host or credentials not configured.")

        # Staging recipient safety guard: prevent accidental dispatches to real students/faculty
        is_staging = getattr(settings, 'ENVIRONMENT', os.getenv('ENVIRONMENT', '')).lower() == 'staging' or \
                     any('staging' in str(h).lower() for h in getattr(settings, 'ALLOWED_HOSTS', []))

        staging_override = getattr(settings, 'STAGING_EMAIL_OVERRIDE', os.getenv('STAGING_EMAIL_OVERRIDE'))
        from_email = getattr(settings, 'DEFAULT_FROM_EMAIL', 'ams-alerts@college.edu')

        # Fail-closed in staging: if staging environment is active, STAGING_EMAIL_OVERRIDE MUST be set
        if is_staging and not staging_override:
            cb.record_failure(ValueError("STAGING_EMAIL_OVERRIDE is absent in staging environment"))
            logger.error("Staging delivery aborted: STAGING_EMAIL_OVERRIDE is absent in staging environment.")
            raise ValueError("Staging Configuration Error: STAGING_EMAIL_OVERRIDE must be configured in staging environment to prevent sending to real recipients.")

        if staging_override:
            logger.info("[STAGING_RECIPIENT_INTERCEPT] Intercepted dispatch for '%s' -> redirected to '%s'", to_email, staging_override)
            try:
                msg = EmailMessage(
                    subject=subject,
                    body=body,
                    from_email=from_email,
                    to=[staging_override],
                    headers={
                        'X-Original-Recipient': to_email,
                        'X-AMS-Delivery-Environment': 'staging',
                    }
                )
                msg.send(fail_silently=False)
                cb.record_success()
                return True
            except Exception as e:
                cb.record_failure(e)
                logger.error("SMTP delivery failed for %s: %s", to_email, str(e))
                raise e
        else:
            try:
                send_mail(
                    subject=subject,
                    message=body,
                    from_email=from_email,
                    recipient_list=[to_email],
                    fail_silently=False,
                )
                cb.record_success()
                return True
            except Exception as e:
                cb.record_failure(e)
                logger.error("SMTP delivery failed for %s: %s", to_email, str(e))
                raise e

def get_email_service() -> BaseEmailProvider:
    provider_name = getattr(settings, 'EMAIL_PROVIDER', 'console').lower()
    if provider_name == 'smtp':
        return SMTPEmailProvider()
    return ConsoleEmailProvider()

def evaluate_threshold_for_division(division: Division, subject: Optional[Subject] = None):
    """
    Evaluates attendance percentages against the statutory 75% threshold for all active students.
    1. Triggers immediate alert when a student drops below 75%.
    2. Enforces a 7-day cooldown before repeating reminders.
    3. Resets state cleanly when student attendance recovers >= 75.00%.
    """
    from apps.attendance.services import calculate_student_attendance

    students = Student.objects.filter(division=division, status='ACTIVE')
    dept = getattr(getattr(division, 'semester', None), 'program', None)
    inst = getattr(dept, 'department', None)
    inst_obj = getattr(inst, 'institution', None) if inst else None
    if inst_obj and getattr(inst_obj, 'statutory_attendance_threshold', None) is not None:
        threshold = float(inst_obj.statutory_attendance_threshold)
    else:
        threshold = float(getattr(settings, 'STATUTORY_ATTENDANCE_THRESHOLD', 75.00))

    inst_name = getattr(inst_obj, 'name', None) or "College Attendance Cell"
    cooldown_days = getattr(settings, 'NOTIFICATION_COOLDOWN_DAYS', 7)

    subjects = [subject] if subject else Subject.objects.filter(semester=division.semester, is_active=True)

    for sub in subjects:
        for st in students:
            metrics = calculate_student_attendance(st, subject_id=sub.id, threshold=threshold)
            if metrics['total_conducted'] == 0:
                continue

            overall_pct = metrics['overall_percentage']
            is_deficient = overall_pct < threshold

            state, _ = NotificationState.objects.get_or_create(
                student=st,
                subject=sub,
                defaults={'last_percentage': overall_pct, 'is_currently_deficient': False}
            )

            now = timezone.now()

            if is_deficient:
                should_alert = False
                subject_line = f"ATTENDANCE WARNING: {sub.code} Attendance Below {threshold:.1f}% ({overall_pct}%)"
                body = (
                    f"Dear {st.full_name} ({st.classroom_display}),\n\n"
                    f"This is an official institutional notice from {inst_name}.\n"
                    f"Your current attendance in '{sub.name} ({sub.code})' is {overall_pct}%, "
                    f"which has fallen below the statutory minimum requirement of {threshold:.2f}%.\n\n"
                    f"Details:\n"
                    f"  - Lectures Conducted: {metrics['total_conducted']}\n"
                    f"  - Lectures Attended:  {metrics['total_attended']}\n"
                    f"  - Shortfall:          {metrics['total_absent']} missed lecture(s)\n\n"
                    f"Please contact your subject faculty and attend all upcoming sessions to prevent academic debarment.\n\n"
                    f"Office of Academic Affairs"
                )

                if not state.is_currently_deficient:
                    # Dropped below 75% for the first time or after recovery
                    should_alert = True
                    state.is_currently_deficient = True
                    state.first_notified_at = now
                    state.last_reminded_at = now
                    state.reminder_count = 1
                else:
                    # Already deficient, check cooldown
                    if state.last_reminded_at and (now - state.last_reminded_at) >= timedelta(days=cooldown_days):
                        should_alert = True
                        state.last_reminded_at = now
                        state.reminder_count += 1
                        subject_line = f"REPEAT ATTENDANCE WARNING #{state.reminder_count}: {sub.code} ({overall_pct}%)"

                if should_alert:
                    NotificationOutbox.objects.create(
                        recipient_email=st.official_email,
                        student=st,
                        subject_line=subject_line,
                        body_text=body,
                        notification_type='THRESHOLD_75_WARNING',
                        status='PENDING'
                    )

            else:
                # Student recovered or compliant
                if state.is_currently_deficient:
                    # State recovery: Reset deficiency flag and allow future fresh warning cycle
                    state.is_currently_deficient = False
                    state.first_notified_at = None
                    state.last_reminded_at = None
                    state.reminder_count = 0

            state.last_percentage = overall_pct
            state.save()

def process_outbox_queue(batch_size: int = 50, max_retries: int = 3, lease_timeout_seconds: int = 300) -> int:
    """
    Background worker function to dispatch pending emails from the outbox (RELIAB-QUEUE-01).
    Uses atomic work claiming with SELECT FOR UPDATE (SKIP LOCKED) on PostgreSQL and
    in-flight lease recovery. Guarantees that concurrent workers never double-dispatch,
    and no database row locks are held during slow SMTP/network calls.
    """
    from django.db import connection, transaction
    from django.db.models import Q

    stale_cutoff = timezone.now() - timedelta(seconds=lease_timeout_seconds)
    claim_q = (
        Q(status__in=['PENDING', 'FAILED']) |
        Q(status='PROCESSING', updated_at__lte=stale_cutoff)
    )

    with transaction.atomic():
        qs = NotificationOutbox.objects.filter(
            claim_q,
            retry_count__lt=max_retries
        ).order_by('created_at')

        if connection.vendor == 'postgresql':
            qs = qs.select_for_update(skip_locked=True)

        candidate_items = list(qs[:batch_size])
        if not candidate_items:
            return 0

        claimed_ids = [item.id for item in candidate_items]
        NotificationOutbox.objects.filter(id__in=claimed_ids).update(
            status='PROCESSING',
            updated_at=timezone.now()
        )

    email_service = get_email_service()
    dispatched_count = 0

    for outbox_item in candidate_items:
        try:
            success = email_service.send_email(
                to_email=outbox_item.recipient_email,
                subject=outbox_item.subject_line,
                body=outbox_item.body_text
            )
            if success:
                outbox_item.status = 'SENT'
                outbox_item.sent_at = timezone.now()
                outbox_item.error_message = ""
                outbox_item.save(update_fields=['status', 'sent_at', 'error_message', 'updated_at'])
                dispatched_count += 1
        except CircuitOpenException as coe:
            logger.warning("[CIRCUIT_BREAKER_ACTIVE] Halting outbox sweep: %s", str(coe))
            # Return current candidate to PENDING state without incrementing retry count
            outbox_item.status = 'PENDING'
            outbox_item.error_message = f"Deferred: Circuit breaker open ({coe.cooldown_remaining:.1f}s cooldown remaining)"
            outbox_item.save(update_fields=['status', 'error_message', 'updated_at'])
            # Fast-break the batch since circuit is open
            break
        except Exception as e:
            raw_err = str(e)
            smtp_pw = getattr(settings, 'EMAIL_HOST_PASSWORD', '')
            if smtp_pw and len(smtp_pw) > 3:
                raw_err = raw_err.replace(smtp_pw, '***')
            sanitized_err = raw_err[:500]

            outbox_item.retry_count += 1
            if outbox_item.retry_count >= max_retries:
                outbox_item.status = 'FAILED_PERMANENT'
                logger.critical(
                    "[NOTIFICATION_DEAD_LETTER] Outbox notification #%d to '%s' permanently failed after %d retries. Error: %s",
                    outbox_item.id,
                    outbox_item.recipient_email,
                    outbox_item.retry_count,
                    sanitized_err
                )
            else:
                outbox_item.status = 'FAILED'
            outbox_item.error_message = sanitized_err
            outbox_item.save(update_fields=['retry_count', 'status', 'error_message', 'updated_at'])

    return dispatched_count
