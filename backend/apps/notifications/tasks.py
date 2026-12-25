"""
AMS Asynchronous Notification Tasks (PROD-NOTIFY-01)

Celery task definitions for transactional outbox processing.

Design:
  1. dispatch_outbox_notification(outbox_id):
     - Triggered via transaction.on_commit() after each NotificationOutbox row is persisted.
     - Claims and processes a single notification.
     - Uses exponential backoff for retry scheduling.
     - Idempotent: safe to call multiple times for the same ID.

  2. sweep_pending_notifications():
     - Celery Beat periodic task (every ~2 minutes).
     - Recovery sweep for PENDING notifications that were never dispatched
       (e.g., application crashed before on_commit fired, or broker was temporarily down).
     - Does NOT process notifications already claimed by another worker.

  3. recover_abandoned_processing():
     - Celery Beat periodic task (every ~5 minutes).
     - Reclaims notifications stuck in PROCESSING state beyond the lease timeout.
     - Prevents notifications becoming permanently stuck after worker crashes.

Idempotency guarantee:
  - dispatch_outbox_notification re-reads status from DB under a transaction.
  - If the item is already SENT or FAILED_PERMANENT, it exits without re-sending.
  - Concurrent duplicate task executions are safe due to atomic DB claiming.

Sensitive data policy:
  - Task arguments contain only the integer outbox primary key, never email content.
  - Errors logged without exposing recipient addresses or message bodies beyond what
    is already in structured app logs.
"""
import logging
import time
from datetime import timedelta
from django.conf import settings as django_settings
from django.utils import timezone
from django.db import transaction
from config.celery import app

logger = logging.getLogger(__name__)

# Lease timeout: if a notification is PROCESSING for longer than this, it is abandoned
LEASE_TIMEOUT_SECONDS = int(360)  # 6 minutes — generous for slow SMTP
SWEEP_SECONDS = 100  # finish before the next sweep starts

# Exponential backoff delays for per-notification retries (in seconds)
# Retry 1: 30s, Retry 2: 120s, Retry 3: 480s, Retry 4: 1920s, Retry 5: 7680s
RETRY_BACKOFF_DELAYS = [30, 120, 480, 1920, 7680]


@app.task(
    bind=True,
    name='apps.notifications.tasks.dispatch_outbox_notification',
    max_retries=5,
    acks_late=True,
    reject_on_worker_lost=True,
    ignore_result=True,
)
def dispatch_outbox_notification(self, outbox_id: int) -> None:
    """
    Dispatch a single NotificationOutbox item identified by primary key.

    This task is safe to retry and safe to call multiple times (idempotent).
    Uses exponential backoff when Celery retries are triggered.

    Args:
        outbox_id: Primary key of the NotificationOutbox row to process.
    """
    from .models import NotificationOutbox
    from .services import get_email_service
    from apps.common.circuit_breaker import CircuitOpenException

    max_retries = getattr(django_settings, 'CELERY_NOTIFICATION_MAX_RETRIES', 3)

    logger.info("[NOTIFY-TASK] dispatch_outbox_notification started: outbox_id=%d retry=%d",
                outbox_id, self.request.retries)

    # --- Idempotency check & atomic claim ---
    recipient_email = None
    subject_line = None
    body_text = None
    current_retry_count = 0

    try:
        with transaction.atomic():
            try:
                item = NotificationOutbox.objects.select_for_update(nowait=True).get(id=outbox_id)
            except NotificationOutbox.DoesNotExist:
                logger.warning("[NOTIFY-TASK] Outbox item #%d not found — skipping.", outbox_id)
                return
            except Exception:
                # Could not acquire row lock (another worker has it) — skip safely
                logger.info("[NOTIFY-TASK] Outbox item #%d locked by another worker — skipping.", outbox_id)
                return

            # Skip if already accepted by provider or permanently failed (idempotency)
            if item.status in ('ACCEPTED_BY_PROVIDER', 'FAILED_PERMANENT'):
                logger.info("[NOTIFY-TASK] Outbox item #%d already %s — no action needed.", outbox_id, item.status)
                return

            # Skip if retry cap reached
            if item.retry_count >= max_retries:
                item.status = 'FAILED_PERMANENT'
                item.error_message = (item.error_message or '') + ' | Max retries exhausted via Celery task.'
                item.save(update_fields=['status', 'error_message', 'updated_at'])
                logger.critical(
                    "[NOTIFY-DEAD-LETTER] Outbox #%d permanently failed after %d retries.",
                    outbox_id, item.retry_count
                )
                return

            # Claim the notification for this worker
            item.status = 'PROCESSING'
            item.save(update_fields=['status', 'updated_at'])
            # Capture values; release lock when transaction exits
            recipient_email = item.recipient_email
            subject_line = item.subject_line
            body_text = item.body_text
            current_retry_count = item.retry_count

    except Exception as claim_exc:
        logger.error("[NOTIFY-TASK] Failed to claim outbox #%d: %s", outbox_id, str(claim_exc))
        return

    if recipient_email is None:
        # Claim block returned early without setting values — nothing to do
        return

    # --- Attempt SMTP delivery (outside the DB transaction to release lock) ---
    email_service = get_email_service()
    try:
        success = email_service.send_email(
            to_email=recipient_email,
            subject=subject_line,
            body=body_text,
        )
        if success:
            now_ts = timezone.now()
            NotificationOutbox.objects.filter(id=outbox_id).update(
                status='ACCEPTED_BY_PROVIDER',
                provider_name=email_service.provider_label,
                is_simulated=email_service.is_simulated,
                sent_at=now_ts,
                error_message='',
                updated_at=now_ts,
            )
            from .models import AttendanceIntervention
            AttendanceIntervention.objects.filter(outbox_item_id=outbox_id).update(
                status='ACCEPTED_BY_PROVIDER',
                is_simulated=email_service.is_simulated,
                sent_at=now_ts,
                error_message='',
            )
            logger.info("[NOTIFY-TASK] Outbox #%d accepted by provider (%s).", outbox_id, email_service.provider_label)

    except CircuitOpenException as coe:
        # Mail server down: leave it PENDING for the periodic sweep. Retrying here made every queued notice wake
        # at the same moment, again and again, which kept all CPUs busy until the mail server came back.
        cooldown = int(getattr(coe, 'cooldown_remaining', 60))
        logger.warning("[NOTIFY-TASK][CIRCUIT-OPEN] Outbox #%d deferred %ds: %s", outbox_id, cooldown, str(coe))
        NotificationOutbox.objects.filter(id=outbox_id).update(
            status='PENDING',
            error_message=f"Deferred: Circuit breaker open ({cooldown}s cooldown)",
            updated_at=timezone.now(),
        )

    except Exception as e:
        raw_err = str(e)
        smtp_pw = getattr(django_settings, 'EMAIL_HOST_PASSWORD', '')
        if smtp_pw and len(smtp_pw) > 3:
            raw_err = raw_err.replace(smtp_pw, '***')
        sanitized = raw_err[:500]

        new_retry_count = current_retry_count + 1

        if new_retry_count >= max_retries:
            NotificationOutbox.objects.filter(id=outbox_id).update(
                status='FAILED_PERMANENT',
                retry_count=new_retry_count,
                error_message=sanitized,
                updated_at=timezone.now(),
            )
            from .models import AttendanceIntervention
            AttendanceIntervention.objects.filter(outbox_item_id=outbox_id).update(
                status='FAILED',
                error_message=sanitized,
            )
            logger.critical(
                "[NOTIFY-DEAD-LETTER] Outbox #%d permanently failed after %d attempts. Error: %s",
                outbox_id, new_retry_count, sanitized
            )
        else:
            # Compute exponential backoff delay
            delay_idx = min(new_retry_count - 1, len(RETRY_BACKOFF_DELAYS) - 1)
            retry_delay = RETRY_BACKOFF_DELAYS[delay_idx]

            NotificationOutbox.objects.filter(id=outbox_id).update(
                status='FAILED',
                retry_count=new_retry_count,
                error_message=sanitized,
                updated_at=timezone.now(),
            )
            logger.error(
                "[NOTIFY-TASK] Outbox #%d failed (attempt %d/%d). Retry in %ds. Error: %s",
                outbox_id, new_retry_count, max_retries, retry_delay, sanitized
            )
            raise self.retry(exc=e, countdown=retry_delay)


@app.task(
    name='apps.notifications.tasks.sweep_pending_notifications',
    ignore_result=True,
    acks_late=True,
)
def sweep_pending_notifications() -> None:
    """
    Recovery sweep: dispatches pending notifications that were not triggered via on_commit.

    This task is scheduled by Celery Beat periodically as a safety net.
    It handles the case where:
      - The application crashed before on_commit fired.
      - The broker was temporarily unavailable when on_commit triggered.
      - A notification was created by a management command rather than via HTTP request.

    Uses process_outbox_queue for batch processing with skip-locked safety.
    """
    from .services import process_outbox_queue
    from django.db.models import Q
    from .models import NotificationOutbox

    pending_count = NotificationOutbox.objects.filter(
        Q(status='PENDING') | Q(status='FAILED')
    ).count()

    if pending_count == 0:
        logger.debug("[NOTIFY-SWEEP] No pending notifications — sweep is idle.")
        return

    logger.info("[NOTIFY-SWEEP] Recovery sweep triggered: %d pending/failed notification(s) found.", pending_count)
    # Keep going while mail is flowing, so a backlog clears in minutes. Overlapping sweeps claim different rows.
    dispatched = 0
    deadline = time.monotonic() + SWEEP_SECONDS
    while time.monotonic() < deadline:
        sent = process_outbox_queue(batch_size=50, max_retries=3, lease_timeout_seconds=LEASE_TIMEOUT_SECONDS)
        dispatched += sent
        if sent < 50:
            break
    logger.info("[NOTIFY-SWEEP] Recovery sweep completed: %d notification(s) dispatched.", dispatched)


@app.task(
    name='apps.notifications.tasks.recover_abandoned_processing',
    ignore_result=True,
    acks_late=True,
)
def recover_abandoned_processing() -> None:
    """
    Abandoned lease recovery: resets notifications stuck in PROCESSING state.

    A notification can become permanently stuck in PROCESSING if:
      - A Celery worker process was killed (SIGKILL) during SMTP delivery.
      - The worker node crashed without completing the task.
      - CELERY_TASK_ACKS_LATE is False (not the case here, but defensive).

    This task resets PROCESSING items older than LEASE_TIMEOUT_SECONDS back to PENDING
    so they can be re-picked-up by the sweep or the next dispatch_outbox_notification call.
    """
    from .models import NotificationOutbox

    stale_cutoff = timezone.now() - timedelta(seconds=LEASE_TIMEOUT_SECONDS)
    abandoned = NotificationOutbox.objects.filter(
        status='PROCESSING',
        updated_at__lte=stale_cutoff,
    )
    count = abandoned.count()
    if count == 0:
        logger.debug("[NOTIFY-RECOVER] No abandoned PROCESSING notifications found.")
        return

    logger.warning(
        "[NOTIFY-RECOVER] Found %d abandoned PROCESSING notification(s) (stale > %ds). "
        "Resetting to PENDING for re-dispatch.",
        count, LEASE_TIMEOUT_SECONDS
    )
    abandoned.update(
        status='PENDING',
        error_message='Reset from PROCESSING: worker lease expired or worker crashed.',
        updated_at=timezone.now(),
    )
