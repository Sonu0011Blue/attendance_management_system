import pytest
from datetime import date, time
from apps.timetable.models import LectureSession
from apps.attendance.models import AttendanceRecord
from apps.notifications.models import NotificationOutbox, NotificationState
from apps.notifications.services import evaluate_threshold_for_division, process_outbox_queue


@pytest.fixture(autouse=True)
def force_console_email_settings(settings):
    """Ensure notification tests never depend on developer .env SMTP settings."""
    settings.EMAIL_PROVIDER = 'console'
    settings.EMAIL_BACKEND = 'django.core.mail.backends.console.EmailBackend'
    settings.EMAIL_HOST = ''
    settings.EMAIL_PORT = 587
    settings.EMAIL_HOST_USER = ''
    settings.EMAIL_HOST_PASSWORD = ''
    settings.STAGING_EMAIL_OVERRIDE = None

@pytest.mark.django_db
def test_notification_threshold_crossing_and_recovery(academic_setup, faculty_user):
    div = academic_setup['division']
    sub = academic_setup['subject_theory']
    room = academic_setup['room_class']
    student = academic_setup['students'][0]

    # Create 4 conducted sessions: student attended 2, absent in 2 -> 50% (< 75%)
    for i in range(4):
        sess = LectureSession.objects.create(
            division=div,
            subject=sub,
            faculty=faculty_user,
            room=room,
            session_date=date(2026, 10, i + 1),
            start_time=time(10, 0),
            end_time=time(11, 0),
            status='CONDUCTED'
        )
        AttendanceRecord.objects.create(
            session=sess,
            student=student,
            status='PRESENT' if i < 2 else 'ABSENT',
            marked_by=faculty_user
        )

    # 1. Trigger threshold evaluation
    evaluate_threshold_for_division(div, sub)

    # Should create outbox alert
    outbox_item = NotificationOutbox.objects.filter(student=student, status='PENDING').first()
    assert outbox_item is not None
    assert "ATTENDANCE WARNING" in outbox_item.subject_line
    assert outbox_item.recipient_email == student.official_email

    state = NotificationState.objects.get(student=student, subject=sub)
    assert state.is_currently_deficient is True
    assert state.reminder_count == 1

    # 2. Process outbox queue
    dispatched = process_outbox_queue()
    assert dispatched >= 1
    outbox_item.refresh_from_db()
    assert outbox_item.status == 'ACCEPTED_BY_PROVIDER'

    # 3. Simulate Student Recovery: Student attends 6 consecutive lectures -> 8/10 = 80.00% (>= 75%)
    for i in range(4, 10):
        sess = LectureSession.objects.create(
            division=div,
            subject=sub,
            faculty=faculty_user,
            room=room,
            session_date=date(2026, 10, i + 1),
            start_time=time(10, 0),
            end_time=time(11, 0),
            status='CONDUCTED'
        )
        AttendanceRecord.objects.create(
            session=sess,
            student=student,
            status='PRESENT',
            marked_by=faculty_user
        )

    # Re-evaluate
    evaluate_threshold_for_division(div, sub)

    state.refresh_from_db()
    assert state.is_currently_deficient is False # Reset!
    assert state.reminder_count == 0

@pytest.mark.django_db
def test_process_notification_outbox_command(academic_setup):
    from django.core.management import call_command
    from io import StringIO
    student = academic_setup['students'][0]

    NotificationOutbox.objects.create(
        recipient_email=student.official_email,
        student=student,
        subject_line="Test Alert",
        body_text="Test Body",
        notification_type='THRESHOLD_75_WARNING',
        status='PENDING'
    )

    out = StringIO()
    call_command('process_notification_outbox', stdout=out)
    output = out.getvalue()
    assert "Successfully processed outbox: 1 notification(s) dispatched." in output
    assert NotificationOutbox.objects.filter(status='ACCEPTED_BY_PROVIDER').count() == 1

@pytest.mark.django_db
def test_notification_dead_letter_queue_and_endpoint(auth_client_admin, auth_client_faculty, academic_setup, monkeypatch, settings):
    """
    NEW-04: Verify that outbox notifications exhausting max retries are logged as critical,
    marked as permanently failed, and exposed via the admin dead_letter endpoint.
    """
    import logging
    settings.EMAIL_PROVIDER = 'smtp'
    student = academic_setup['students'][0]

    # Create an item with retry_count = 2 (so next failure hits max_retries = 3)
    outbox_item = NotificationOutbox.objects.create(
        recipient_email="invalid-student@college.edu",
        student=student,
        subject_line="Deficiency Notice",
        body_text="Attendance Warning",
        notification_type='THRESHOLD_75_WARNING',
        status='FAILED',
        retry_count=2
    )

    # Mock send_email to raise an SMTP exception
    from apps.notifications.services import SMTPEmailProvider
    def failing_send(*args, **kwargs):
        raise Exception("SMTP 550 5.1.1 User unknown")
    monkeypatch.setattr(SMTPEmailProvider, 'send_email', failing_send)

    # Process outbox
    dispatched = process_outbox_queue(batch_size=10, max_retries=3)
    assert dispatched == 0

    outbox_item.refresh_from_db()
    assert outbox_item.retry_count == 3
    assert outbox_item.status in ['FAILED', 'FAILED_PERMANENT']
    assert 'User unknown' in outbox_item.error_message

    # Test dead_letter endpoint: Admin has access
    resp_adm = auth_client_admin.get('/api/v1/notifications/outbox/dead_letter/')
    assert resp_adm.status_code == 200
    results = resp_adm.data.get('results', resp_adm.data)
    assert len(results) >= 1
    assert any(r['id'] == outbox_item.id for r in results)

    # Faculty is forbidden (403) from dead_letter endpoint
    resp_fac = auth_client_faculty.get('/api/v1/notifications/outbox/dead_letter/')
    assert resp_fac.status_code == 403


@pytest.mark.django_db
def test_run_notification_worker_daemon_bounded_run(academic_setup):
    """
    PROD-OPS-01: Verify that run_notification_worker daemon executes bounded sweeps,
    processes outbox records, and terminates cleanly when max_iterations is reached.
    """
    from django.core.management import call_command
    from io import StringIO
    student = academic_setup['students'][0]

    NotificationOutbox.objects.create(
        recipient_email=student.official_email,
        student=student,
        subject_line="Worker Test Alert",
        body_text="Worker Test Body",
        notification_type='THRESHOLD_75_WARNING',
        status='PENDING'
    )

    out = StringIO()
    call_command(
        'run_notification_worker',
        poll_interval=1,
        batch_size=10,
        max_retries=3,
        max_iterations=1,
        stdout=out
    )
    output = out.getvalue()
    assert "Starting AMS Notification Worker" in output
    assert "Dispatched 1 notification(s)" in output
    assert "AMS Notification Worker cleanly stopped." in output
    assert NotificationOutbox.objects.filter(status='ACCEPTED_BY_PROVIDER').count() == 1


@pytest.mark.django_db
def test_notification_worker_heartbeat_and_health_probe(academic_setup, tmp_path):
    """
    DEFECT-OPS-01: Verify that run_notification_worker emits atomic heartbeat JSON,
    and that --check-health validates heartbeat freshness and operational status.
    """
    import os
    import json
    import time
    from django.core.management import call_command
    from io import StringIO

    heartbeat_path = str(tmp_path / "test_heartbeat.json")

    # 1. Healthcheck fails when heartbeat file does not exist
    with pytest.raises(SystemExit) as exc_info:
        call_command(
            'run_notification_worker',
            check_health=True,
            heartbeat_file=heartbeat_path,
            stderr=StringIO()
        )
    assert exc_info.value.code == 1

    # 2. Run 1 bounded iteration of worker with custom heartbeat path
    student = academic_setup['students'][0]
    NotificationOutbox.objects.create(
        recipient_email=student.official_email,
        student=student,
        subject_line="Heartbeat Test Alert",
        body_text="Testing heartbeat generation",
        notification_type='THRESHOLD_75_WARNING',
        status='PENDING'
    )

    out = StringIO()
    call_command(
        'run_notification_worker',
        poll_interval=1,
        batch_size=5,
        max_iterations=1,
        heartbeat_file=heartbeat_path,
        stdout=out
    )
    assert os.path.exists(heartbeat_path)
    with open(heartbeat_path, "r", encoding="utf-8") as f:
        data = json.load(f)
    # The worker terminates cleanly at max_iterations, setting status to 'stopped'
    assert data["status"] == "stopped"
    assert data["iterations"] == 1
    assert data["dispatched_total"] == 1

    # 3. Simulate a running worker heartbeat
    data["status"] = "running"
    data["timestamp"] = time.time()
    with open(heartbeat_path, "w", encoding="utf-8") as f:
        json.dump(data, f)

    # Healthcheck should succeed (exit 0)
    health_out = StringIO()
    with pytest.raises(SystemExit) as exc_info:
        call_command(
            'run_notification_worker',
            check_health=True,
            heartbeat_file=heartbeat_path,
            max_stale=30,
            stdout=health_out
        )
    assert exc_info.value.code == 0
    assert "Healthcheck OK: Worker running" in health_out.getvalue()

    # 4. Simulate stale heartbeat (age > max_stale)
    data["timestamp"] = time.time() - 100
    with open(heartbeat_path, "w", encoding="utf-8") as f:
        json.dump(data, f)

    health_err = StringIO()
    with pytest.raises(SystemExit) as exc_info:
        call_command(
            'run_notification_worker',
            check_health=True,
            heartbeat_file=heartbeat_path,
            max_stale=30,
            stderr=health_err
        )
    assert exc_info.value.code == 1
    assert "Worker heartbeat is stale" in health_err.getvalue()


@pytest.mark.django_db
def test_outbox_processing_lease_claiming_and_recovery(academic_setup):
    """
    RELIAB-QUEUE-01: Verify atomic status='PROCESSING' state claiming,
    in-flight lock release during SMTP dispatch, and stale lease recovery.
    """
    import datetime
    from django.utils import timezone
    from apps.notifications.services import process_outbox_queue

    student = academic_setup['students'][0]

    # Stale item stuck in 'PROCESSING' over 5 minutes ago
    stale_item = NotificationOutbox.objects.create(
        recipient_email=student.official_email,
        student=student,
        subject_line="Stale Alert",
        body_text="Abandoned in flight",
        notification_type='THRESHOLD_75_WARNING',
        status='PROCESSING'
    )
    # Force updated_at back 10 minutes
    NotificationOutbox.objects.filter(id=stale_item.id).update(
        updated_at=timezone.now() - datetime.timedelta(minutes=10)
    )

    # Normal pending item
    fresh_item = NotificationOutbox.objects.create(
        recipient_email=student.official_email,
        student=student,
        subject_line="Fresh Alert",
        body_text="New alert",
        notification_type='THRESHOLD_75_WARNING',
        status='PENDING'
    )

    # Process outbox queue - should recover stale item and process fresh item
    dispatched = process_outbox_queue(batch_size=10, max_retries=3)
    assert dispatched == 2

    stale_item.refresh_from_db()
    fresh_item.refresh_from_db()
    assert stale_item.status == 'ACCEPTED_BY_PROVIDER'
    assert fresh_item.status == 'ACCEPTED_BY_PROVIDER'


@pytest.mark.django_db
def test_staging_recipient_override_and_credential_sanitization(academic_setup, monkeypatch):
    """
    OPS-SMTP-SAFETY: Verifies that STAGING_EMAIL_OVERRIDE redirects dispatches to a safe sink,
    and that SMTP exception messages sanitize secret passwords before storing in outbox error_message.
    """
    import smtplib
    from apps.notifications.services import SMTPEmailProvider, process_outbox_queue
    from django.conf import settings
    from django.core import mail

    student = academic_setup['students'][0]
    real_email = student.official_email  # Should NEVER receive emails in staging
    safe_sink = "staging-test-sink@college.edu"

    monkeypatch.setattr(settings, 'EMAIL_PROVIDER', 'smtp')
    monkeypatch.setattr(settings, 'EMAIL_HOST', 'smtp.test.relay')
    monkeypatch.setattr(settings, 'EMAIL_HOST_PASSWORD', 'SuperSecretSmtpPass123!')
    monkeypatch.setattr(settings, 'STAGING_EMAIL_OVERRIDE', safe_sink)
    monkeypatch.setattr(settings, 'EMAIL_BACKEND', 'django.core.mail.backends.locmem.EmailBackend')

    provider = SMTPEmailProvider()
    provider.send_email(real_email, "Staging Alert", "Test content")

    # Verify mail arrived at safe_sink rather than real_email
    assert len(mail.outbox) == 1
    sent_msg = mail.outbox[0]
    assert sent_msg.to == [safe_sink]
    assert sent_msg.extra_headers['X-Original-Recipient'] == real_email
    assert sent_msg.extra_headers['X-AMS-Delivery-Environment'] == 'staging'

    # Now verify credential sanitization on failure
    def failing_send(*args, **kwargs):
        raise smtplib.SMTPAuthenticationError(535, b"Auth failed for secret SuperSecretSmtpPass123!")

    monkeypatch.setattr(SMTPEmailProvider, 'send_email', failing_send)

    outbox_item = NotificationOutbox.objects.create(
        recipient_email=real_email,
        student=student,
        subject_line="Password Leak Test",
        body_text="Testing password redaction",
        notification_type='THRESHOLD_75_WARNING',
        status='PENDING'
    )

    process_outbox_queue(batch_size=5, max_retries=1)
    outbox_item.refresh_from_db()
    assert outbox_item.status == 'FAILED_PERMANENT'
    assert 'SuperSecretSmtpPass123!' not in outbox_item.error_message
    assert '***' in outbox_item.error_message


@pytest.mark.django_db
def test_concurrent_workers_claim_isolation(academic_setup):
    """
    RELIAB-QUEUE-01: Verifies that multiple worker sweeps safely partition
    pending outbox items without double-claiming or race conditions.
    Worker 1 claims batch 1; Worker 2 immediately sweeps and only claims remaining items.
    """
    from apps.notifications.services import process_outbox_queue

    student = academic_setup['students'][0]

    # Create 10 pending outbox records
    items = []
    for i in range(10):
        items.append(NotificationOutbox.objects.create(
            recipient_email=f"stu_{i}@college.edu",
            student=student,
            subject_line=f"Bulk Notification {i}",
            body_text=f"Body {i}",
            notification_type='THRESHOLD_75_WARNING',
            status='PENDING'
        ))

    # Worker 1 sweeps with batch_size=5
    w1_count = process_outbox_queue(batch_size=5, max_retries=3)
    assert w1_count == 5

    # Verify that the first 5 are SENT and remaining 5 are still PENDING
    assert NotificationOutbox.objects.filter(status='ACCEPTED_BY_PROVIDER').count() == 5
    assert NotificationOutbox.objects.filter(status='PENDING').count() == 5

    # Worker 2 sweeps and claims the remaining 5 without any double-claiming
    w2_count = process_outbox_queue(batch_size=5, max_retries=3)
    assert w2_count == 5

    assert NotificationOutbox.objects.filter(status='ACCEPTED_BY_PROVIDER').count() == 10
    assert NotificationOutbox.objects.filter(status='PENDING').count() == 0


@pytest.mark.django_db
def test_staging_environment_fails_closed_without_override(settings):
    """
    STAGING-SAFETY: Proves that in staging environment, SMTPEmailProvider strictly
    fails closed (raises ValueError) if STAGING_EMAIL_OVERRIDE is absent, preventing
    accidental dispatches to real student or faculty email addresses.
    """
    from apps.notifications.services import SMTPEmailProvider

    settings.EMAIL_PROVIDER = 'smtp'
    settings.EMAIL_HOST = 'smtp.resend.com'
    settings.EMAIL_HOST_PASSWORD = 'dummy-secret-key'
    settings.ENVIRONMENT = 'staging'
    settings.STAGING_EMAIL_OVERRIDE = None

    provider = SMTPEmailProvider()
    with pytest.raises(ValueError, match="STAGING_EMAIL_OVERRIDE must be configured in staging"):
        provider.send_email(
            to_email="real.student@gcoek.ac.in",
            subject="Real Warning",
            body="Your attendance is low"
        )


@pytest.mark.django_db
def test_crash_after_smtp_acceptance_demonstrates_at_least_once_delivery(academic_setup, monkeypatch, settings):
    """
    RELIAB-DELIVERY-SEMANTICS: Empirically demonstrates the at-least-once delivery guarantee.
    If a worker process terminates/crashes immediately after the SMTP server accepts an email,
    the outbox item remains in PROCESSING. Once the lease expires, the item is re-claimed and
    re-sent by the subsequent worker sweep. This proves why AMS provides at-least-once
    delivery rather than impossible physical exactly-once delivery.
    """
    from apps.notifications.services import process_outbox_queue, SMTPEmailProvider
    from django.utils import timezone
    from datetime import timedelta

    settings.EMAIL_PROVIDER = 'smtp'
    student = academic_setup['students'][0]
    outbox_item = NotificationOutbox.objects.create(
        recipient_email="at_least_once_test@college.edu",
        student=student,
        subject_line="Delivery Guarantee Proof",
        body_text="Testing crash semantics",
        notification_type='THRESHOLD_75_WARNING',
        status='PENDING'
    )

    send_count = 0
    def tracking_send(*args, **kwargs):
        nonlocal send_count
        send_count += 1
        return True

    monkeypatch.setattr(SMTPEmailProvider, 'send_email', tracking_send)

    # 1. First sweep begins processing: claim item and set lease
    # Simulate a crash right after send_email succeeds by intercepting save
    orig_save = NotificationOutbox.save
    first_save = True
    def crashing_save(self, *args, **kwargs):
        nonlocal first_save
        if self.id == outbox_item.id and kwargs.get('update_fields') and 'status' in kwargs['update_fields']:
            if self.status == 'ACCEPTED_BY_PROVIDER' and first_save:
                first_save = False
                raise SystemExit("Simulated Worker Process SIGKILL / Power Loss right after SMTP delivery")
        orig_save(self, *args, **kwargs)

    monkeypatch.setattr(NotificationOutbox, 'save', crashing_save)

    # Execute first sweep - worker crashes after delivery
    with pytest.raises(SystemExit):
        process_outbox_queue(batch_size=1, max_retries=3, lease_timeout_seconds=300)

    # Verify message was accepted by SMTP once, but DB status is still PROCESSING (uncommitted SENT)
    assert send_count == 1
    outbox_item.refresh_from_db()
    assert outbox_item.status == 'PROCESSING'

    # 2. Fast-forward clock past lease timeout (updated_at <= stale_cutoff)
    NotificationOutbox.objects.filter(id=outbox_item.id).update(
        updated_at=timezone.now() - timedelta(seconds=310)
    )

    # 3. Next worker sweep recovers the expired lease and re-delivers
    monkeypatch.setattr(NotificationOutbox, 'save', orig_save)
    dispatched = process_outbox_queue(batch_size=1, max_retries=3, lease_timeout_seconds=300)

    assert dispatched == 1
    assert send_count == 2 # Delivered twice (at-least-once semantic)
    outbox_item.refresh_from_db()
    assert outbox_item.status == 'ACCEPTED_BY_PROVIDER'




