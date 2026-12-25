import os
import logging
import smtplib
from abc import ABC, abstractmethod
from datetime import timedelta
from typing import Optional
from django.utils import timezone
from django.conf import settings
from django.core.mail import EmailMessage, send_mail
from django.db import transaction
from apps.academics.models import Division, Subject
from apps.students.models import Student
from apps.common.circuit_breaker import get_circuit_breaker, CircuitOpenException
from .models import NotificationState, NotificationOutbox

logger = logging.getLogger(__name__)


def _schedule_dispatch(outbox_id: int) -> None:
    """
    Schedule async dispatch of a NotificationOutbox item via Celery task.

    Uses transaction.on_commit() so the Celery task is ONLY enqueued after the
    surrounding database transaction commits successfully. This means:
      - If the attendance/correction/timetable transaction rolls back, NO task is enqueued.
      - No phantom notifications are sent for rolled-back records.
      - In development mode (CELERY_TASK_ALWAYS_EAGER=True), the task executes
        synchronously during the on_commit callback — transparent to callers.

    Falls back gracefully: if the broker is unreachable at dispatch time, the item
    remains PENDING in the database and will be picked up by the Celery Beat
    recovery sweep (sweep_pending_notifications) or the polling worker daemon.
    """
    from django.db import transaction

    def _enqueue():
        try:
            from .tasks import dispatch_outbox_notification
            dispatch_outbox_notification.apply_async(
                args=[outbox_id],
                retry=False,  # Let the task itself manage retries with backoff
            )
            logger.debug("[NOTIFY-DISPATCH] Celery task enqueued for outbox_id=%d", outbox_id)
        except Exception as broker_exc:
            # Broker unavailable or misconfigured — log warning but do NOT raise.
            # The notification remains PENDING in the DB and will be recovered by the sweep.
            logger.warning(
                "[NOTIFY-DISPATCH] Could not enqueue Celery task for outbox_id=%d: %s. "
                "Notification remains PENDING and will be recovered by the periodic sweep.",
                outbox_id, str(broker_exc)
            )

    transaction.on_commit(_enqueue)


enqueue_outbox_dispatch = _schedule_dispatch

class BaseEmailProvider(ABC):
    provider_label: str = 'unknown'
    is_simulated: bool = False

    @abstractmethod
    def send_email(self, to_email: str, subject: str, body: str) -> bool:
        pass

class ConsoleEmailProvider(BaseEmailProvider):
    provider_label = 'SIMULATED_CONSOLE'
    is_simulated = True

    def send_email(self, to_email: str, subject: str, body: str) -> bool:
        logger.info("[SIMULATED Console Email - NOT DELIVERED] TO: %s | SUBJECT: %s\n%s", to_email, subject, body)
        return True

class SMTPEmailProvider(BaseEmailProvider):
    provider_label = 'SMTP'
    is_simulated = False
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
            except smtplib.SMTPRecipientsRefused as e:
                # A bad address says nothing about the mail server: do not block everyone else's sign-in codes.
                logger.error("SMTP server refused recipient %s: %s", to_email, str(e))
                raise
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
            except smtplib.SMTPRecipientsRefused as e:
                # A bad address says nothing about the mail server: do not block everyone else's sign-in codes.
                logger.error("SMTP server refused recipient %s: %s", to_email, str(e))
                raise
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
    from apps.attendance.services import calculate_bulk_student_attendance

    students = list(
        Student.objects.filter(division=division, status='ACTIVE').select_related('division', 'institution')
    )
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
        # Set-based calculation: this runs inside the submit request, so per-student queries are too slow.
        metrics_by_student = calculate_bulk_student_attendance(students, subject_id=sub.id, threshold=threshold)
        counted = [st for st in students if metrics_by_student[st.id]['total_conducted'] > 0]
        with transaction.atomic():
            _evaluate_threshold_for_subject(sub, counted, metrics_by_student, threshold, inst_name, cooldown_days)


def _evaluate_threshold_for_subject(sub, students, metrics_by_student, threshold, inst_name, cooldown_days):
    NotificationState.objects.bulk_create([
        NotificationState(
            student=st, subject=sub, last_percentage=metrics_by_student[st.id]['overall_percentage'], is_currently_deficient=False)
        for st in students
    ], ignore_conflicts=True)
    # Locked, so two submissions for the same class cannot both send the same warning.
    states = {
        state.student_id: state for state in
        NotificationState.objects.select_for_update().filter(subject=sub, student__in=students).order_by('student_id')
    }
    warnings = []
    for st in students:
        metrics = metrics_by_student[st.id]

        overall_pct = metrics['overall_percentage']
        is_deficient = overall_pct < threshold

        state = states[st.id]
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
                warnings.append(NotificationOutbox(
                    recipient_email=st.official_email,
                    student=st,
                    subject_line=subject_line,
                    body_text=body,
                    notification_type='THRESHOLD_75_WARNING',
                    status='PENDING'
                ))

        else:
            # Student recovered or compliant
            if state.is_currently_deficient:
                # State recovery: Reset deficiency flag and allow future fresh warning cycle
                state.is_currently_deficient = False
                state.first_notified_at = None
                state.last_reminded_at = None
                state.reminder_count = 0

        state.last_percentage = overall_pct
        state.updated_at = now

    NotificationState.objects.bulk_update(states.values(), [
        'last_percentage', 'is_currently_deficient', 'first_notified_at', 'last_reminded_at', 'reminder_count', 'updated_at'])
    for outbox_item in NotificationOutbox.objects.bulk_create(warnings):
        _schedule_dispatch(outbox_item.id)  # runs after commit, so a rollback sends nothing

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

        claimed_items = []
        for item in candidate_items:
            # Atomic compare-and-swap: only items transitioned by this worker are processed
            updated = NotificationOutbox.objects.filter(
                id=item.id
            ).filter(claim_q).update(
                status='PROCESSING',
                updated_at=timezone.now()
            )
            if updated > 0:
                claimed_items.append(item)

        if not claimed_items:
            return 0

    email_service = get_email_service()
    dispatched_count = 0

    for position, outbox_item in enumerate(claimed_items):
        try:
            success = email_service.send_email(
                to_email=outbox_item.recipient_email,
                subject=outbox_item.subject_line,
                body=outbox_item.body_text
            )
            if success:
                now_ts = timezone.now()
                outbox_item.status = 'ACCEPTED_BY_PROVIDER'
                outbox_item.provider_name = email_service.provider_label
                outbox_item.is_simulated = email_service.is_simulated
                outbox_item.sent_at = now_ts
                outbox_item.error_message = ""
                outbox_item.save(update_fields=['status', 'provider_name', 'is_simulated', 'sent_at', 'error_message', 'updated_at'])
                outbox_item.interventions.update(
                    status='ACCEPTED_BY_PROVIDER',
                    is_simulated=email_service.is_simulated,
                    sent_at=now_ts,
                    error_message='',
                )
                dispatched_count += 1
        except CircuitOpenException as coe:
            logger.warning("[CIRCUIT_BREAKER_ACTIVE] Halting outbox sweep: %s", str(coe))
            # Return current candidate to PENDING state without incrementing retry count
            outbox_item.status = 'PENDING'
            outbox_item.error_message = f"Deferred: Circuit breaker open ({coe.cooldown_remaining:.1f}s cooldown remaining)"
            outbox_item.save(update_fields=['status', 'error_message', 'updated_at'])
            # Fast-break the batch since circuit is open, and hand back what this worker claimed but will not send
            NotificationOutbox.objects.filter(
                id__in=[item.id for item in claimed_items[position + 1:]], status='PROCESSING'
            ).update(status='PENDING', updated_at=timezone.now())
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


def get_notification_queue_health() -> dict:
    """
    Returns operational health metrics for the notification outbox queue.

    Used by /api/v1/notifications/health/ endpoint and operational dashboards.
    Does NOT expose notification content, recipient emails, or credentials.

    Returns a dict with:
      - status: 'healthy' | 'degraded' | 'critical' | 'unknown'
      - pending_count: number of PENDING items waiting to be sent
      - processing_count: number of items currently PROCESSING
      - failed_count: number of FAILED items awaiting retry
      - dead_letter_count: number of permanently FAILED items
      - oldest_pending_age_seconds: age of the oldest pending notification (0 if none)
      - last_sent_seconds_ago: seconds since the last SENT notification (-1 if never)
      - celery_eager_mode: True if Celery is running in synchronous development mode
      - worker_daemon_healthy: True if the polling worker heartbeat file is fresh
    """
    from django.db.models import Min
    from django.utils import timezone
    import os
    import json
    import time

    now = timezone.now()

    pending_count = NotificationOutbox.objects.filter(status='PENDING').count()
    processing_count = NotificationOutbox.objects.filter(status='PROCESSING').count()
    failed_count = NotificationOutbox.objects.filter(status='FAILED').count()
    dead_letter_count = NotificationOutbox.objects.filter(status='FAILED_PERMANENT').count()

    # Oldest pending notification age
    oldest_pending_age_seconds = 0
    oldest = NotificationOutbox.objects.filter(status='PENDING').aggregate(oldest=Min('created_at'))['oldest']
    if oldest:
        oldest_pending_age_seconds = int((now - oldest).total_seconds())

    # Last successful send
    last_sent_seconds_ago = -1
    last_sent = NotificationOutbox.objects.filter(status='ACCEPTED_BY_PROVIDER').order_by('-sent_at').values('sent_at').first()
    if last_sent and last_sent['sent_at']:
        last_sent_seconds_ago = int((now - last_sent['sent_at']).total_seconds())

    # Celery mode detection
    celery_eager = getattr(settings, 'CELERY_TASK_ALWAYS_EAGER', True)

    # Worker daemon heartbeat check
    heartbeat_path = os.environ.get(
        'NOTIFICATION_WORKER_HEARTBEAT_FILE',
        os.path.join(os.environ.get('TEMP', os.environ.get('TMPDIR', '/tmp')), 'ams_notification_worker_heartbeat.json')
    )
    worker_daemon_healthy = False
    worker_daemon_age = -1
    try:
        if os.path.exists(heartbeat_path):
            with open(heartbeat_path, 'r', encoding='utf-8') as f:
                hb = json.load(f)
            age = time.time() - hb.get('timestamp', 0)
            worker_daemon_age = int(age)
            worker_daemon_healthy = hb.get('status') == 'running' and age < 120
    except Exception:
        pass

    # Determine overall status
    if dead_letter_count > 0 or (failed_count > 0 and oldest_pending_age_seconds > 3600):
        status = 'critical'
    elif failed_count > 0 or (pending_count > 0 and oldest_pending_age_seconds > 300):
        status = 'degraded'
    elif pending_count == 0 and failed_count == 0:
        status = 'healthy'
    else:
        status = 'healthy'

    return {
        'status': status,
        'pending_count': pending_count,
        'processing_count': processing_count,
        'failed_count': failed_count,
        'dead_letter_count': dead_letter_count,
        'oldest_pending_age_seconds': oldest_pending_age_seconds,
        'last_sent_seconds_ago': last_sent_seconds_ago,
        'celery_eager_mode': celery_eager,
        'worker_daemon_healthy': worker_daemon_healthy,
        'worker_daemon_heartbeat_age_seconds': worker_daemon_age,
        'broker_url_configured': bool(getattr(settings, 'CELERY_BROKER_URL', 'memory://') != 'memory://'),
    }
