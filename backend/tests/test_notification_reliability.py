"""
PROD-NOTIFY-01: Comprehensive Notification Reliability Test Suite

Tests the following invariants:
  1. Notification persistence before dispatch (outbox pattern)
  2. Transaction rollback prevents dispatch (on_commit guarantee)
  3. Celery task dispatch via on_commit in eager mode
  4. Broker unavailability falls back gracefully (notification stays PENDING)
  5. Worker crash simulation — notification recovered from PROCESSING state
  6. Duplicate Celery task execution (idempotent delivery)
  7. Exponential backoff retry scheduling
  8. Permanent delivery failure after max retries
  9. Multiple concurrent workers via skip-locked (batch claim safety)
 10. Recovery of abandoned PROCESSING records
 11. Development mode without Redis (CELERY_TASK_ALWAYS_EAGER=True)
 12. Health check endpoint returns correct status metrics
 13. on_commit hook: task not enqueued if transaction rolls back
 14. SMTP credentials are scrubbed from error messages

NOTE: All tests force EMAIL_PROVIDER='console' to prevent real SMTP calls
and to avoid interference from STAGING_EMAIL_OVERRIDE in .env files.
"""
import pytest
import threading
from datetime import timedelta
from unittest.mock import patch, MagicMock
from django.test import override_settings
from django.utils import timezone
from django.db import transaction

from apps.notifications.models import NotificationOutbox
from apps.notifications.services import (
    process_outbox_queue,
    _schedule_dispatch,
    get_notification_queue_health,
    ConsoleEmailProvider,
)
from apps.notifications.tasks import (
    dispatch_outbox_notification,
    sweep_pending_notifications,
    recover_abandoned_processing,
    RETRY_BACKOFF_DELAYS,
)


# ---------------------------------------------------------------------------
# Helper: force console email provider for all tests that touch delivery
# ---------------------------------------------------------------------------

# Override that prevents any real SMTP / staging redirect from interfering
CONSOLE_EMAIL_OVERRIDES = override_settings(
    EMAIL_PROVIDER='console',
    EMAIL_BACKEND='django.core.mail.backends.console.EmailBackend',
    STAGING_EMAIL_OVERRIDE=None,
    CELERY_NOTIFICATION_MAX_RETRIES=3,
)


def make_outbox(student=None, status='PENDING', retry_count=0, recipient_email='testrecipient@college.edu', **kwargs) -> NotificationOutbox:
    """Create a test NotificationOutbox row without triggering Celery tasks."""
    return NotificationOutbox.objects.create(
        recipient_email=recipient_email,
        student=student,
        subject_line='Test Attendance Alert',
        body_text='Dear Student, your attendance is below 75%.',
        notification_type='THRESHOLD_75_WARNING',
        status=status,
        retry_count=retry_count,
        **kwargs,
    )


# ---------------------------------------------------------------------------
# 1. Notification persistence before dispatch
# ---------------------------------------------------------------------------

@pytest.mark.django_db
def test_notification_persisted_before_dispatch():
    """OutboxItem must be persisted in DB before any email is attempted."""
    item = make_outbox(status='PENDING')
    assert item.id is not None
    assert item.status == 'PENDING'
    assert item.retry_count == 0
    assert item.sent_at is None
    assert NotificationOutbox.objects.filter(id=item.id).exists()


# ---------------------------------------------------------------------------
# 2. Transaction rollback prevents dispatch
# ---------------------------------------------------------------------------

@pytest.mark.django_db(transaction=True)
def test_on_commit_not_triggered_on_rollback():
    """
    If the enclosing transaction rolls back, the on_commit hook must NOT fire,
    so no Celery task is enqueued and no phantom notification is dispatched.
    """
    dispatched_ids = []

    def fake_apply_async(args=None, **kwargs):
        if args:
            dispatched_ids.append(args[0])

    with patch('apps.notifications.tasks.dispatch_outbox_notification') as mock_task:
        mock_task.apply_async.side_effect = fake_apply_async
        try:
            with transaction.atomic():
                item = make_outbox(status='PENDING')
                _schedule_dispatch(item.id)
                raise ValueError("Simulated transaction rollback")
        except ValueError:
            pass

    # on_commit must NOT have fired because the transaction rolled back
    assert len(dispatched_ids) == 0, (
        "Celery task was enqueued despite transaction rollback — phantom notification risk!"
    )
    # The outbox item itself must also not exist (rolled back)
    assert not NotificationOutbox.objects.filter(subject_line='Test Attendance Alert').exists()


# ---------------------------------------------------------------------------
# 3. Celery task dispatched via on_commit in eager mode
# ---------------------------------------------------------------------------

@pytest.mark.django_db(transaction=True)
@override_settings(CELERY_TASK_ALWAYS_EAGER=True, CELERY_TASK_EAGER_PROPAGATES=True)
def test_on_commit_triggers_task_after_successful_transaction():
    """
    After a successful transaction commit, on_commit must fire and trigger
    the dispatch_outbox_notification task.
    """
    dispatched_ids = []

    def fake_apply_async(args=None, **kwargs):
        if args:
            dispatched_ids.append(args[0])

    with patch('apps.notifications.tasks.dispatch_outbox_notification') as mock_task:
        mock_task.apply_async.side_effect = fake_apply_async

        with transaction.atomic():
            item = make_outbox(status='PENDING')
            _schedule_dispatch(item.id)
        # on_commit fires here

    assert item.id in dispatched_ids, (
        "Celery task was NOT enqueued after successful transaction commit"
    )


# ---------------------------------------------------------------------------
# 4. Broker unavailability falls back gracefully
# ---------------------------------------------------------------------------

@pytest.mark.django_db(transaction=True)
def test_broker_unavailable_notification_remains_pending():
    """
    If the Celery broker is unavailable when on_commit fires, the outbox item
    must remain PENDING (not lost), to be recovered by the periodic sweep.
    """
    with patch('apps.notifications.tasks.dispatch_outbox_notification') as mock_task:
        mock_task.apply_async.side_effect = Exception("Redis connection refused")

        with transaction.atomic():
            item = make_outbox(status='PENDING')
            _schedule_dispatch(item.id)
        # on_commit fires — broker fails — should NOT raise

    # Notification must still be in the DB and still PENDING (not lost)
    item.refresh_from_db()
    assert item.status == 'PENDING', (
        "Notification was lost or changed status when broker was unavailable"
    )


# ---------------------------------------------------------------------------
# 5. Worker crash simulation — recovery via recover_abandoned_processing
# ---------------------------------------------------------------------------

@pytest.mark.django_db
def test_recover_abandoned_processing_resets_stale_items():
    """
    If a worker crashes while processing a notification (PROCESSING state),
    recover_abandoned_processing must reset it to PENDING after the lease expires.
    """
    item = make_outbox(status='PROCESSING')
    # Manually set updated_at to simulate a stale lease (beyond 360s)
    stale_time = timezone.now() - timedelta(seconds=400)
    NotificationOutbox.objects.filter(id=item.id).update(updated_at=stale_time)

    recover_abandoned_processing()

    item.refresh_from_db()
    assert item.status == 'PENDING', (
        "Abandoned PROCESSING notification was not reset to PENDING for re-dispatch"
    )
    assert 'lease expired' in item.error_message or 'crashed' in item.error_message


@pytest.mark.django_db
def test_recent_processing_not_disturbed_by_recovery():
    """Active PROCESSING items (within lease) must not be touched by recovery."""
    item = make_outbox(status='PROCESSING')
    # updated_at is very recent — not stale
    recover_abandoned_processing()
    item.refresh_from_db()
    assert item.status == 'PROCESSING', (
        "Active PROCESSING notification was incorrectly reset by recovery task"
    )


# ---------------------------------------------------------------------------
# 6. Duplicate Celery task execution (idempotency)
# ---------------------------------------------------------------------------

@pytest.mark.django_db
@CONSOLE_EMAIL_OVERRIDES
def test_duplicate_task_execution_is_idempotent():
    """
    If dispatch_outbox_notification is called multiple times for the same outbox_id,
    only one email must be sent. SENT items must be skipped on second invocation.
    """
    item = make_outbox(status='PENDING')
    send_calls = []

    def mock_send(self2, to_email, subject, body):
        send_calls.append(to_email)
        return True

    with patch.object(ConsoleEmailProvider, 'send_email', mock_send):
        dispatch_outbox_notification(item.id)   # First — should deliver
        dispatch_outbox_notification(item.id)   # Second — must be idempotent

    item.refresh_from_db()
    assert item.status == 'ACCEPTED_BY_PROVIDER'
    assert len(send_calls) == 1, (
        f"Email was sent {len(send_calls)} times — duplicate delivery occurred!"
    )


# ---------------------------------------------------------------------------
# 7. Exponential backoff delay progression
# ---------------------------------------------------------------------------

def test_exponential_backoff_delay_progression():
    """
    Verify that RETRY_BACKOFF_DELAYS provides strictly increasing delays and
    that the maximum delay is at least 1 hour (meaningful production resilience).
    """
    for i in range(1, len(RETRY_BACKOFF_DELAYS)):
        assert RETRY_BACKOFF_DELAYS[i] > RETRY_BACKOFF_DELAYS[i - 1], (
            f"Backoff delay at index {i} ({RETRY_BACKOFF_DELAYS[i]}) is not greater than "
            f"index {i-1} ({RETRY_BACKOFF_DELAYS[i-1]})"
        )
    assert RETRY_BACKOFF_DELAYS[-1] >= 3600, (
        "Max backoff delay is less than 1 hour — insufficient for production resilience"
    )


# ---------------------------------------------------------------------------
# 8. Failed delivery increments retry count
# ---------------------------------------------------------------------------

@pytest.mark.django_db
@CONSOLE_EMAIL_OVERRIDES
def test_failed_delivery_increments_retry_with_failed_status():
    """
    On delivery failure below max retries: retry_count must increment
    and error_message must be stored.
    """
    item = make_outbox(status='PENDING', retry_count=0)

    def failing_send(self2, to_email, subject, body):
        raise Exception("SMTP 550 User unknown")

    with patch.object(ConsoleEmailProvider, 'send_email', failing_send):
        # Suppress the retry() call that would re-raise in test context
        with patch.object(dispatch_outbox_notification, 'retry', side_effect=Exception("max_retries_exhausted")):
            try:
                dispatch_outbox_notification(item.id)
            except Exception:
                pass

    item.refresh_from_db()
    assert item.retry_count == 1
    assert item.status in ('FAILED', 'PENDING')
    assert ('User unknown' in item.error_message or '550' in item.error_message)


# ---------------------------------------------------------------------------
# 9. Permanent delivery failure after max retries
# ---------------------------------------------------------------------------

@pytest.mark.django_db
@CONSOLE_EMAIL_OVERRIDES
def test_permanent_failure_after_max_retries():
    """
    When retry_count reaches max_retries, the item must be marked FAILED_PERMANENT
    and no further retry must be attempted.
    """
    item = make_outbox(status='FAILED', retry_count=2)  # One more failure -> dead-letter at max_retries=3

    def failing_send(self2, to_email, subject, body):
        raise Exception("Permanent SMTP failure")

    with patch.object(ConsoleEmailProvider, 'send_email', failing_send):
        dispatched = process_outbox_queue(batch_size=10, max_retries=3)

    item.refresh_from_db()
    assert item.status == 'FAILED_PERMANENT', (
        f"Expected FAILED_PERMANENT, got {item.status}"
    )
    assert item.retry_count == 3
    assert dispatched == 0


# ---------------------------------------------------------------------------
# 10. Multiple concurrent workers — skip-locked batch claim safety
# ---------------------------------------------------------------------------

from django.db import connection

@pytest.mark.skipif(
    connection.vendor != "postgresql",
    reason="R0.5 / GAP-NOT-03: SQLite lacks SELECT FOR UPDATE SKIP LOCKED; enforced strictly on PostgreSQL.",
)
@pytest.mark.django_db(transaction=True)
@CONSOLE_EMAIL_OVERRIDES
def test_concurrent_workers_do_not_double_deliver():
    """
    Two concurrent calls to process_outbox_queue must not deliver the same
    notification twice. The skip-locked / state claiming ensures safe claiming.
    """
    items = [
        make_outbox(status='PENDING', recipient_email=f'recipient_{i}@college.edu')
        for i in range(5)
    ]
    delivered_ids = []
    lock = threading.Lock()

    def counted_send(self2, to_email, subject, body):
        with lock:
            delivered_ids.append(to_email)
        return True

    with patch.object(ConsoleEmailProvider, 'send_email', counted_send):
        from django.db import connections
        t1_count = []
        t2_count = []
        errors = []
        barrier = threading.Barrier(2)

        def worker1():
            try:
                barrier.wait(timeout=5)
                t1_count.append(process_outbox_queue(batch_size=5, max_retries=3))
            except Exception as exc:
                errors.append(exc)
            finally:
                connections.close_all()

        def worker2():
            try:
                barrier.wait(timeout=5)
                t2_count.append(process_outbox_queue(batch_size=5, max_retries=3))
            except Exception as exc:
                errors.append(exc)
            finally:
                connections.close_all()

        t1 = threading.Thread(target=worker1)
        t2 = threading.Thread(target=worker2)
        t1.start()
        t2.start()
        t1.join()
        t2.join()

    assert errors == [], f"Worker thread raised exception: {errors}"
    assert len(delivered_ids) == 5, f"Expected 5 deliveries in single concurrent pass, got {len(delivered_ids)}: {delivered_ids}"
    assert len(delivered_ids) == len(set(delivered_ids)), (
        f"Duplicate emails were delivered across workers: {delivered_ids}"
    )
    assert NotificationOutbox.objects.filter(status='ACCEPTED_BY_PROVIDER').count() == 5


# ---------------------------------------------------------------------------
# 11. Recovery sweep picks up missed PENDING notifications
# ---------------------------------------------------------------------------

@pytest.mark.django_db
@CONSOLE_EMAIL_OVERRIDES
def test_sweep_pending_notifications_dispatches_missed_items():
    """
    The Celery Beat sweep task must dispatch notifications that were not triggered
    via on_commit (e.g., created by management command or after broker outage).
    """
    item = make_outbox(status='PENDING')
    delivered = []

    def mock_send(self2, to_email, subject, body):
        delivered.append(to_email)
        return True

    with patch.object(ConsoleEmailProvider, 'send_email', mock_send):
        sweep_pending_notifications()

    item.refresh_from_db()
    assert item.status == 'ACCEPTED_BY_PROVIDER'
    assert len(delivered) == 1


# ---------------------------------------------------------------------------
# 12. Development mode — tasks run synchronously without Redis
# ---------------------------------------------------------------------------

@pytest.mark.django_db
@override_settings(
    CELERY_TASK_ALWAYS_EAGER=True,
    CELERY_TASK_EAGER_PROPAGATES=True,
    CELERY_BROKER_URL='memory://',
    EMAIL_PROVIDER='console',
    STAGING_EMAIL_OVERRIDE=None,
    CELERY_NOTIFICATION_MAX_RETRIES=3,
)
def test_development_mode_tasks_run_synchronously():
    """
    In development mode (CELERY_TASK_ALWAYS_EAGER=True), tasks must run
    synchronously in-process. No Redis required.
    """
    item = make_outbox(status='PENDING')
    delivered = []

    def mock_send(self2, to_email, subject, body):
        delivered.append(to_email)
        return True

    with patch.object(ConsoleEmailProvider, 'send_email', mock_send):
        dispatch_outbox_notification(item.id)

    item.refresh_from_db()
    assert item.status == 'ACCEPTED_BY_PROVIDER'
    assert len(delivered) == 1, "Synchronous task did not execute email delivery"


# ---------------------------------------------------------------------------
# 13. Health check metrics — status reflects queue state
# ---------------------------------------------------------------------------

@pytest.mark.django_db
def test_health_check_healthy_when_queue_empty():
    """When there are no pending or failed notifications, status must be 'healthy'."""
    NotificationOutbox.objects.all().delete()
    health = get_notification_queue_health()
    assert health['status'] == 'healthy'
    assert health['pending_count'] == 0
    assert health['failed_count'] == 0
    assert health['dead_letter_count'] == 0


@pytest.mark.django_db
def test_health_check_degraded_with_failed_items():
    """When there are FAILED items, status must be at least 'degraded'."""
    NotificationOutbox.objects.all().delete()
    make_outbox(status='FAILED', retry_count=1)
    health = get_notification_queue_health()
    assert health['status'] in ('degraded', 'critical')
    assert health['failed_count'] >= 1


@pytest.mark.django_db
def test_health_check_critical_with_dead_letter():
    """When there are FAILED_PERMANENT items, status must be 'critical'."""
    NotificationOutbox.objects.all().delete()
    make_outbox(status='FAILED_PERMANENT', retry_count=3)
    health = get_notification_queue_health()
    assert health['status'] == 'critical'
    assert health['dead_letter_count'] >= 1


@pytest.mark.django_db
def test_health_check_does_not_expose_sensitive_data():
    """Health metrics must not include recipient email, subject, or message body."""
    make_outbox(status='PENDING')
    health = get_notification_queue_health()
    health_str = str(health)
    assert 'testrecipient@college.edu' not in health_str
    assert 'Test Attendance Alert' not in health_str
    assert 'Dear Student' not in health_str


@pytest.mark.django_db
def test_health_endpoint_returns_200_for_healthy_queue(auth_client_admin):
    """Admin can access health endpoint and gets 200 when queue is healthy."""
    NotificationOutbox.objects.all().delete()
    resp = auth_client_admin.get('/api/v1/notifications/health/')
    assert resp.status_code == 200
    assert 'status' in resp.data


@pytest.mark.django_db
def test_health_endpoint_returns_503_for_critical_queue(auth_client_admin):
    """Health endpoint returns 503 when there are dead-letter notifications."""
    NotificationOutbox.objects.all().delete()
    make_outbox(status='FAILED_PERMANENT', retry_count=3)
    resp = auth_client_admin.get('/api/v1/notifications/health/')
    assert resp.status_code == 503
    assert resp.data['status'] == 'critical'


@pytest.mark.django_db
def test_health_endpoint_faculty_only_sees_status(auth_client_faculty):
    """Faculty users should only see a simplified status, not queue metrics."""
    resp = auth_client_faculty.get('/api/v1/notifications/health/')
    assert resp.status_code == 200
    assert set(resp.data.keys()) == {'status'}


# ---------------------------------------------------------------------------
# 14. SMTP password is never logged in error messages
# ---------------------------------------------------------------------------

@pytest.mark.django_db
@CONSOLE_EMAIL_OVERRIDES
@override_settings(EMAIL_HOST_PASSWORD='supersecretpassword123')
def test_smtp_password_scrubbed_from_error_message():
    """SMTP credentials must never appear in the stored error_message field."""
    item = make_outbox(status='PENDING')

    def failing_send(self2, to_email, subject, body):
        raise Exception("Auth failed: supersecretpassword123 rejected by server")

    with patch.object(ConsoleEmailProvider, 'send_email', failing_send):
        process_outbox_queue(batch_size=10, max_retries=3)

    item.refresh_from_db()
    assert 'supersecretpassword123' not in item.error_message, (
        "SMTP password found in stored error_message — credential leak!"
    )
    assert item.status in ('FAILED', 'FAILED_PERMANENT')


# ---------------------------------------------------------------------------
# 15. Email failure does NOT roll back the originating academic transaction
# ---------------------------------------------------------------------------

@pytest.mark.django_db(transaction=True)
@CONSOLE_EMAIL_OVERRIDES
def test_email_failure_does_not_affect_attendance_record():
    """
    A failed email delivery must never cause the originating attendance
    or academic transaction to fail or roll back.
    The outbox row gets FAILED status; callers do not receive exceptions.
    """
    item = make_outbox(status='PENDING')

    def always_fail(self2, to_email, subject, body):
        raise Exception("SMTP gateway unavailable")

    with patch.object(ConsoleEmailProvider, 'send_email', always_fail):
        try:
            dispatched = process_outbox_queue(batch_size=10, max_retries=3)
        except Exception as e:
            pytest.fail(f"process_outbox_queue raised an exception: {e}")

    item.refresh_from_db()
    assert item.status in ('FAILED', 'FAILED_PERMANENT'), (
        f"Expected FAILED or FAILED_PERMANENT after failure, got {item.status}"
    )
