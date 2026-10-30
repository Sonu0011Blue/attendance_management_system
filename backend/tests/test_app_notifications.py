import pytest
from datetime import date, time
from rest_framework.test import APIClient
from apps.accounts.models import User
from apps.timetable.models import TimetableSlot, LectureSession
from apps.attendance.models import AttendanceSessionState, AttendanceRecord
from apps.corrections.models import CorrectionRequest
from apps.operations.models import DataImportJob
from apps.notifications.models import AppNotification

@pytest.mark.django_db
def test_notification_requires_authentication():
    client = APIClient()
    res = client.get('/api/v1/notifications/')
    assert res.status_code == 401

@pytest.mark.django_db
def test_faculty_sync_creates_incomplete_session_notification(
    academic_setup, faculty_user
):
    div = academic_setup['division']
    sub = academic_setup['subject_theory']
    room = academic_setup['room_class']
    ay = academic_setup['academic_year']

    slot = TimetableSlot.objects.create(
        division=div,
        subject=sub,
        faculty=faculty_user,
        room=room,
        academic_year=ay,
        day_of_week=0,
        start_time=time(11, 30),
        end_time=time(12, 30),
    )
    session = LectureSession.objects.create(
        division=div,
        subject=sub,
        faculty=faculty_user,
        room=room,
        slot=slot,
        session_date=date(2026, 10, 26),
        start_time=time(11, 30),
        end_time=time(12, 30),
    )
    AttendanceSessionState.objects.create(
        session=session,
        status='INCOMPLETE_RECORDS',
    )

    client = APIClient()
    client.force_authenticate(user=faculty_user)
    res = client.get('/api/v1/notifications/')

    assert res.status_code == 200
    data = res.json()
    assert data['success'] is True
    assert data['unread_count'] >= 1
    assert data['action_required_count'] >= 1

    notifs = data['notifications']
    match = next((n for n in notifs if n['resource_id'] == str(session.id)), None)
    assert match is not None
    assert match['category'] == 'ACTION_REQUIRED'
    assert match['severity'] == 'CRITICAL'
    assert match['title'] == 'Attendance needs completion'
    assert 'Database Systems' in match['context_label']
    assert match['action_url'] == f"/faculty/session/{session.id}"
    assert match['is_read'] is False

@pytest.mark.django_db
def test_notification_deduplication_on_repeated_sync(
    academic_setup, faculty_user
):
    div = academic_setup['division']
    sub = academic_setup['subject_theory']
    room = academic_setup['room_class']

    session = LectureSession.objects.create(
        division=div,
        subject=sub,
        faculty=faculty_user,
        room=room,
        session_date=date(2026, 10, 26),
        start_time=time(11, 30),
        end_time=time(12, 30),
    )
    AttendanceSessionState.objects.create(
        session=session,
        status='INCOMPLETE_RECORDS',
    )

    client = APIClient()
    client.force_authenticate(user=faculty_user)

    # Call endpoint 3 times
    client.get('/api/v1/notifications/')
    client.get('/api/v1/notifications/')
    res = client.get('/api/v1/notifications/')

    data = res.json()
    matching_notes = [n for n in data['notifications'] if n['resource_id'] == str(session.id)]
    assert len(matching_notes) == 1, "Duplicate notification created on repeated sync"
    assert AppNotification.objects.filter(recipient=faculty_user, resource_id=str(session.id)).count() == 1

@pytest.mark.django_db
def test_notification_mark_single_as_read(faculty_user):
    notif = AppNotification.objects.create(
        recipient=faculty_user,
        category='ATTENDANCE',
        severity='INFO',
        title='Schedule reminder',
        description='Your upcoming lecture starts in 10 minutes.',
        is_read=False,
    )

    client = APIClient()
    client.force_authenticate(user=faculty_user)

    res = client.post(f'/api/v1/notifications/{notif.id}/read/')
    assert res.status_code == 200
    assert res.json()['success'] is True

    notif.refresh_from_db()
    assert notif.is_read is True
    assert notif.read_at is not None

@pytest.mark.django_db
def test_notification_mark_all_as_read(faculty_user):
    for i in range(3):
        AppNotification.objects.create(
            recipient=faculty_user,
            category='SYSTEM',
            severity='INFO',
            title=f'System Notice {i}',
            description='Test notice',
            is_read=False,
        )

    client = APIClient()
    client.force_authenticate(user=faculty_user)

    res = client.post('/api/v1/notifications/read-all/')
    assert res.status_code == 200
    assert res.json()['marked_count'] == 3

    assert AppNotification.objects.filter(recipient=faculty_user, is_read=False).count() == 0

@pytest.mark.django_db
def test_filter_unread_and_all(faculty_user):
    AppNotification.objects.create(
        recipient=faculty_user,
        category='SYSTEM',
        severity='INFO',
        title='Notice 1 (Unread)',
        description='Unread note',
        is_read=False,
    )
    AppNotification.objects.create(
        recipient=faculty_user,
        category='SYSTEM',
        severity='INFO',
        title='Notice 2 (Read)',
        description='Read note',
        is_read=True,
    )

    client = APIClient()
    client.force_authenticate(user=faculty_user)

    res_all = client.get('/api/v1/notifications/?filter=all')
    assert res_all.status_code == 200
    assert len(res_all.json()['notifications']) == 2

    res_unread = client.get('/api/v1/notifications/?filter=unread')
    assert res_unread.status_code == 200
    assert len(res_unread.json()['notifications']) == 1
    assert res_unread.json()['notifications'][0]['title'] == 'Notice 1 (Unread)'

@pytest.mark.django_db
def test_cross_user_isolation(faculty_user, other_faculty_user):
    notif = AppNotification.objects.create(
        recipient=faculty_user,
        category='ACTION_REQUIRED',
        severity='CRITICAL',
        title='Private Notice for Faculty 1',
        description='Confidential note',
        is_read=False,
    )

    client = APIClient()
    client.force_authenticate(user=other_faculty_user)

    # 1. Other faculty cannot see this notification
    res = client.get('/api/v1/notifications/')
    titles = [n['title'] for n in res.json()['notifications']]
    assert 'Private Notice for Faculty 1' not in titles

    # 2. Other faculty cannot mark it as read
    res_post = client.post(f'/api/v1/notifications/{notif.id}/read/')
    assert res_post.status_code == 404
    notif.refresh_from_db()
    assert notif.is_read is False

@pytest.mark.django_db
def test_auto_resolution_when_session_finalized(
    academic_setup, faculty_user
):
    div = academic_setup['division']
    sub = academic_setup['subject_theory']
    room = academic_setup['room_class']

    session = LectureSession.objects.create(
        division=div,
        subject=sub,
        faculty=faculty_user,
        room=room,
        session_date=date(2026, 10, 26),
        start_time=time(11, 30),
        end_time=time(12, 30),
    )
    state = AttendanceSessionState.objects.create(
        session=session,
        status='INCOMPLETE_RECORDS',
    )

    client = APIClient()
    client.force_authenticate(user=faculty_user)
    client.get('/api/v1/notifications/')

    notif = AppNotification.objects.get(recipient=faculty_user, resource_id=str(session.id))
    assert notif.is_resolved is False

    # Finalize the session
    state.status = 'FINALIZED'
    state.save()

    # Re-sync
    client.get('/api/v1/notifications/')
    notif.refresh_from_db()
    assert notif.is_resolved is True
    assert notif.resolved_at is not None

@pytest.mark.django_db
def test_hod_notification_pending_corrections(
    academic_setup, hod_user, faculty_user
):
    div = academic_setup['division']
    sub = academic_setup['subject_theory']
    student = academic_setup['students'][0]
    room = academic_setup['room_class']

    session = LectureSession.objects.create(
        division=div,
        subject=sub,
        faculty=faculty_user,
        room=room,
        session_date=date(2026, 10, 26),
        start_time=time(11, 30),
        end_time=time(12, 30),
    )
    att_rec = AttendanceRecord.objects.create(
        session=session,
        student=student,
        status='ABSENT',
        marked_by=faculty_user,
    )
    corr = CorrectionRequest.objects.create(
        attendance_record=att_rec,
        requested_by=faculty_user,
        original_status='ABSENT',
        new_status='PRESENT',
        reason='Student was present in laboratory.',
        status='PENDING',
    )

    client = APIClient()
    client.force_authenticate(user=hod_user)
    res = client.get('/api/v1/notifications/')

    assert res.status_code == 200
    data = res.json()
    corr_notif = next((n for n in data['notifications'] if n['resource_id'] == str(corr.id)), None)
    assert corr_notif is not None
    assert corr_notif['category'] == 'ACTION_REQUIRED'
    assert corr_notif['severity'] == 'WARNING'
    assert corr_notif['title'] == 'Correction awaiting approval'
    assert corr_notif['action_url'] == '/hod/approvals'

@pytest.mark.django_db
def test_admin_notification_failed_import(admin_user):
    job = DataImportJob.objects.create(
        source_filename='students_batch_invalid.csv',
        file_hash='abc123hash',
        dataset_type='STUDENTS',
        status='FAILED',
        error_message='Column PRN is missing in header row.',
        uploaded_by=admin_user,
    )

    client = APIClient()
    client.force_authenticate(user=admin_user)
    res = client.get('/api/v1/notifications/')

    assert res.status_code == 200
    data = res.json()
    job_notif = next((n for n in data['notifications'] if n['resource_id'] == str(job.id)), None)
    assert job_notif is not None
    assert job_notif['category'] == 'IMPORT_JOB'
    assert job_notif['severity'] == 'CRITICAL'
    assert job_notif['title'] == 'Data Import Job Failed'
    assert job_notif['action_url'] == '/admin/jobs'
