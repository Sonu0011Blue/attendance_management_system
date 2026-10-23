import pytest
from datetime import date, time, timedelta
from django.utils import timezone
from apps.timetable.models import LectureSession
from apps.attendance.models import AttendanceRecord
from apps.corrections.services import submit_correction_request, review_correction_request
from apps.audit.models import AuditEntry

@pytest.fixture
def sample_record(db, academic_setup, faculty_user):
    sess = LectureSession.objects.create(
        division=academic_setup['division'],
        subject=academic_setup['subject_theory'],
        faculty=faculty_user,
        room=academic_setup['room_class'],
        session_date=date(2026, 10, 10),
        start_time=time(10, 0),
        end_time=time(11, 0),
        status='CONDUCTED'
    )
    rec = AttendanceRecord.objects.create(
        session=sess,
        student=academic_setup['students'][0],
        status='ABSENT',
        marked_by=faculty_user
    )
    return rec

@pytest.mark.django_db
def test_faculty_correction_within_24h_is_auto_applied(sample_record, faculty_user):
    assert sample_record.status == 'ABSENT'

    # Correction requested immediately (within 24h window)
    req = submit_correction_request(
        record=sample_record,
        new_status='PRESENT',
        reason="Student was late due to college bus delay, permitted to attend.",
        user=faculty_user
    )

    assert req.status == 'AUTO_APPLIED'
    sample_record.refresh_from_db()
    assert sample_record.status == 'PRESENT'

    # Audit entry must be created
    audit = AuditEntry.objects.filter(entity_name='AttendanceRecord', entity_id=str(sample_record.id)).first()
    assert audit is not None
    assert audit.action_type == 'CORRECT'

@pytest.mark.django_db
def test_faculty_correction_older_than_24h_requires_hod_approval(sample_record, faculty_user, hod_user):
    # Simulate record created 48 hours ago
    sample_record.created_at = timezone.now() - timedelta(hours=48)
    sample_record.save(update_fields=['created_at'])

    req = submit_correction_request(
        record=sample_record,
        new_status='PRESENT',
        reason="Administrative reconciliation after paper roster verification.",
        user=faculty_user
    )

    # Must be routed to HOD
    assert req.status == 'PENDING'
    sample_record.refresh_from_db()
    assert sample_record.status == 'ABSENT' # Not updated yet!

    # HOD reviews and approves
    reviewed = review_correction_request(
        correction=req,
        approved=True,
        reviewer=hod_user,
        remarks="Verified against paper sign-in sheet."
    )
    assert reviewed.status == 'APPROVED'
    sample_record.refresh_from_db()
    assert sample_record.status == 'PRESENT'

@pytest.mark.django_db
def test_submit_correction_api_flow(auth_client_faculty, sample_record):
    payload = {
        'attendance_record_id': sample_record.id,
        'new_status': 'PRESENT',
        'reason': 'Student was marked absent by mistake due to roll call mishearing.'
    }
    resp = auth_client_faculty.post('/api/v1/corrections/request/', payload, format='json')
    assert resp.status_code == 200
    assert resp.data['success'] is True
    assert resp.data['correction']['status'] == 'AUTO_APPLIED'
    sample_record.refresh_from_db()
    assert sample_record.status == 'PRESENT'

@pytest.mark.django_db
def test_review_correction_api_permissions(
    auth_client_faculty, auth_client_hod, sample_record, faculty_user
):
    # Create older record requiring HOD approval
    sample_record.created_at = timezone.now() - timedelta(hours=36)
    sample_record.save(update_fields=['created_at'])

    req = submit_correction_request(
        record=sample_record,
        new_status='PRESENT',
        reason='Historical correction requiring HOD review.',
        user=faculty_user
    )
    assert req.status == 'PENDING'

    # Faculty cannot review -> 403 Forbidden
    review_payload = {'approved': True, 'remarks': 'Faculty trying to self-approve.'}
    resp_fac = auth_client_faculty.post(f'/api/v1/corrections/requests/{req.id}/review/', review_payload, format='json')
    assert resp_fac.status_code == 403

    # HOD can review -> 200 OK
    resp_hod = auth_client_hod.post(f'/api/v1/corrections/requests/{req.id}/review/', review_payload, format='json')
    assert resp_hod.status_code == 200
    assert resp_hod.data['success'] is True
    assert resp_hod.data['correction']['status'] == 'APPROVED'
    sample_record.refresh_from_db()
    assert sample_record.status == 'PRESENT'


@pytest.mark.django_db
def test_submit_correction_api_by_session_and_student_id(auth_client_faculty, sample_record):
    """
    TASK-P1-06: Submitting correction using (session_id, student_id) works reliably
    without requiring client to synthesize or guess attendance_record_id.
    """
    payload = {
        'session_id': sample_record.session.id,
        'student_id': sample_record.student.id,
        'new_status': 'PRESENT',
        'reason': 'Student arrived late with medical excuse.'
    }
    resp = auth_client_faculty.post('/api/v1/corrections/request/', payload, format='json')
    assert resp.status_code == 200
    assert resp.data['success'] is True
    assert resp.data['correction']['status'] == 'AUTO_APPLIED'
    sample_record.refresh_from_db()
    assert sample_record.status == 'PRESENT'


@pytest.mark.django_db
def test_correction_approval_touches_lecture_session_updated_at(sample_record, faculty_user, hod_user):
    """
    Phase 7 / Gap finding: Verify that approving a correction request touches
    the parent lecture_session.updated_at timestamp.
    """
    import time
    session = sample_record.session
    initial_updated_at = session.updated_at

    sample_record.created_at = timezone.now() - timedelta(hours=48)
    sample_record.save(update_fields=['created_at'])

    req = submit_correction_request(
        record=sample_record,
        new_status='PRESENT',
        reason="Administrative reconciliation after paper roster verification.",
        user=faculty_user
    )
    assert req.status == 'PENDING'

    # Ensure a measurable timestamp tick
    time.sleep(0.05)

    review_correction_request(
        correction=req,
        approved=True,
        reviewer=hod_user,
        remarks="Approved after physical audit."
    )

    session.refresh_from_db()
    assert session.updated_at > initial_updated_at


@pytest.mark.django_db
def test_faculty_correction_weekend_awareness(sample_record, faculty_user):
    """
    PROD-02: Verify that attendance marked on Friday afternoon maintains its 24-hour
    faculty correction grace period across Saturday and Sunday to Monday morning.
    """
    from apps.corrections.services import calculate_working_hours_elapsed
    import datetime

    # Friday 2026-10-16 16:00:00 (4:00 PM)
    fri_dt = timezone.make_aware(datetime.datetime(2026, 10, 16, 16, 0, 0))
    # Monday 2026-10-19 10:00:00 (10:00 AM)
    mon_dt = timezone.make_aware(datetime.datetime(2026, 10, 19, 10, 0, 0))

    # Elapsed real time is 66 hours, but working hours must be 18 hours (8h on Fri + 10h on Mon = 18h)
    working_hours = calculate_working_hours_elapsed(fri_dt, mon_dt)
    assert working_hours == 18.0
    assert working_hours <= 24.0

    # Tuesday 2026-10-20 10:00:00 (10:00 AM) -> 42 working hours > 24
    tue_dt = timezone.make_aware(datetime.datetime(2026, 10, 20, 10, 0, 0))
    working_hours_tue = calculate_working_hours_elapsed(fri_dt, tue_dt)
    assert working_hours_tue == 42.0
    assert working_hours_tue > 24.0


@pytest.mark.django_db
def test_correction_request_serializer_includes_session_and_student_prn(sample_record, faculty_user):
    """
    Verifies that CorrectionRequestSerializer exposes session_id, student_prn,
    student_roll, and requested_by_name for frontend HOD Review portal fidelity.
    """
    from apps.corrections.serializers import CorrectionRequestSerializer

    req = submit_correction_request(
        record=sample_record,
        new_status='PRESENT',
        reason="Testing serializer payload enrichment",
        user=faculty_user
    )
    ser = CorrectionRequestSerializer(req)
    data = ser.data

    assert data['session_id'] == sample_record.session.id
    assert data['student_prn'] == sample_record.student.prn
    assert data['student_roll'] == sample_record.student.roll_number
    assert data['requested_by_name'] == faculty_user.full_name
