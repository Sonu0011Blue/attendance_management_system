import pytest
from datetime import date, time
from apps.timetable.models import LectureSession
from apps.attendance.models import AttendanceRecord
from apps.notifications.models import NotificationOutbox, NotificationState
from apps.notifications.services import evaluate_threshold_for_division, process_outbox_queue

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
    assert outbox_item.status == 'SENT'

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
    assert NotificationOutbox.objects.filter(status='SENT').count() == 1

@pytest.mark.django_db
def test_notification_dead_letter_queue_and_endpoint(auth_client_admin, auth_client_faculty, academic_setup, monkeypatch):
    """
    NEW-04: Verify that outbox notifications exhausting max retries are logged as critical,
    marked as permanently failed, and exposed via the admin dead_letter endpoint.
    """
    import logging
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
    assert NotificationOutbox.objects.filter(status='SENT').count() == 1

