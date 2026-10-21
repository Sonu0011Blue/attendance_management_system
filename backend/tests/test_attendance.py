import pytest
from datetime import date, time
from apps.timetable.models import LectureSession
from apps.attendance.models import AttendanceRecord, AttendanceSessionState
from apps.attendance.services import record_roster_attendance

@pytest.fixture
def test_session(db, academic_setup, faculty_user):
    return LectureSession.objects.create(
        division=academic_setup['division'],
        subject=academic_setup['subject_theory'],
        faculty=faculty_user,
        room=academic_setup['room_class'],
        session_date=date(2026, 10, 18),
        start_time=time(10, 0),
        end_time=time(11, 0),
        status='SCHEDULED'
    )

@pytest.mark.django_db
def test_attendance_roster_view(auth_client_faculty, test_session, academic_setup):
    resp = auth_client_faculty.get(f'/api/v1/attendance/sessions/{test_session.id}/roster/')
    assert resp.status_code == 200
    assert resp.data['success'] is True
    assert resp.data['total_students'] == 4
    first_student = resp.data['roster'][0]
    assert first_student['classroom_display'] == '1001 — Student 1'
    assert 'prn' not in first_student

@pytest.mark.django_db
def test_conservative_finalization_refuses_to_guess_unrecorded(test_session, academic_setup, faculty_user):
    students = academic_setup['students'] # 4 students

    # Submit attendance for only 2 out of 4 students, with finalize=True
    partial_records = [
        {'student_id': students[0].id, 'status': 'PRESENT'},
        {'student_id': students[1].id, 'status': 'ABSENT'},
    ]

    res = record_roster_attendance(
        session=test_session,
        records_data=partial_records,
        user=faculty_user,
        finalize=True
    )

    # Invariant: Must NOT guess missing students!
    assert res['success'] is False
    assert res['code'] == 'INCOMPLETE_RECORDS'
    assert res['unmarked_count'] == 2

    state = AttendanceSessionState.objects.get(session=test_session)
    assert state.status == 'INCOMPLETE_RECORDS'
    test_session.refresh_from_db()
    assert test_session.status != 'CONDUCTED' # Session is not marked conducted

@pytest.mark.django_db
def test_full_finalization_marks_conducted(test_session, academic_setup, faculty_user):
    students = academic_setup['students'] # 4 students

    all_records = [
        {'student_id': students[0].id, 'status': 'PRESENT'},
        {'student_id': students[1].id, 'status': 'PRESENT'},
        {'student_id': students[2].id, 'status': 'PRESENT'},
        {'student_id': students[3].id, 'status': 'ABSENT'},
    ]

    res = record_roster_attendance(
        session=test_session,
        records_data=all_records,
        user=faculty_user,
        finalize=True
    )

    assert res['success'] is True
    assert res['state'] == 'FINALIZED'
    assert res['unmarked_count'] == 0

    state = AttendanceSessionState.objects.get(session=test_session)
    assert state.status == 'FINALIZED'
    assert state.finalized_by == faculty_user
    assert state.finalized_at is not None

    test_session.refresh_from_db()
    assert test_session.status == 'CONDUCTED'

@pytest.mark.django_db
def test_submit_attendance_api_success(auth_client_faculty, test_session, academic_setup):
    students = academic_setup['students']
    payload = {
        'mode': 'MODE_1_ALL_PRESENT',
        'records': [
            {'student_id': students[0].id, 'status': 'PRESENT'},
            {'student_id': students[1].id, 'status': 'PRESENT'},
            {'student_id': students[2].id, 'status': 'PRESENT'},
            {'student_id': students[3].id, 'status': 'ABSENT'},
        ],
        'finalize': True,
        'structured_topic': 'B-Trees and Indexing Mechanisms',
        'free_text_notes': 'Covered index leaf nodes, splits, and rebalancing'
    }
    resp = auth_client_faculty.post(f'/api/v1/attendance/sessions/{test_session.id}/submit/', payload, format='json')
    assert resp.status_code == 200
    assert resp.data['success'] is True
    assert resp.data['state'] == 'FINALIZED'
    assert resp.data['total_marked'] == 4

    # Verify database persistence
    assert AttendanceRecord.objects.filter(session=test_session).count() == 4
    absent_rec = AttendanceRecord.objects.get(session=test_session, student=students[3])
    assert absent_rec.status == 'ABSENT'

    # Verify topic persistence
    assert hasattr(test_session, 'topic_log')
    test_session.refresh_from_db()
    assert test_session.topic_log.structured_topic == 'B-Trees and Indexing Mechanisms'

@pytest.mark.django_db
def test_submit_attendance_api_unauthorized_user(api_client, other_faculty_user, test_session, academic_setup):
    from rest_framework.test import APIClient
    from apps.accounts.models import UserToken

    # 1. Unauthenticated request -> 401
    resp = api_client.post(f'/api/v1/attendance/sessions/{test_session.id}/submit/', {}, format='json')
    assert resp.status_code == 401

    # 2. Authenticated as different faculty member not assigned to session -> 403
    other_token = UserToken.generate(other_faculty_user)
    other_client = APIClient()
    other_client.credentials(HTTP_AUTHORIZATION=f"Bearer {other_token.key}")

    students = academic_setup['students']
    payload = {
        'records': [{'student_id': students[0].id, 'status': 'PRESENT'}],
        'finalize': False
    }
    resp403 = other_client.post(f'/api/v1/attendance/sessions/{test_session.id}/submit/', payload, format='json')
    assert resp403.status_code == 403
    assert resp403.data['error']['code'] == 'PERMISSION_DENIED'

@pytest.mark.django_db
def test_submit_attendance_api_validation_errors(auth_client_faculty, test_session):
    # Invalid mode and invalid status
    bad_payload = {
        'mode': 'INVALID_MODE',
        'records': [{'student_id': 99999, 'status': 'NOT_A_VALID_STATUS'}]
    }
    resp = auth_client_faculty.post(f'/api/v1/attendance/sessions/{test_session.id}/submit/', bad_payload, format='json')
    assert resp.status_code == 400

@pytest.mark.django_db
def test_submit_attendance_api_duplicate_request_idempotent(auth_client_faculty, test_session, academic_setup):
    students = academic_setup['students']
    payload = {
        'mode': 'MODE_1_ALL_PRESENT',
        'records': [
            {'student_id': students[0].id, 'status': 'PRESENT'},
            {'student_id': students[1].id, 'status': 'ABSENT'}
        ],
        'finalize': False
    }
    # First submit
    resp1 = auth_client_faculty.post(f'/api/v1/attendance/sessions/{test_session.id}/submit/', payload, format='json')
    assert resp1.status_code == 200

    # Second submit (updating student 1 status to PRESENT)
    payload['records'][1]['status'] = 'PRESENT'
    resp2 = auth_client_faculty.post(f'/api/v1/attendance/sessions/{test_session.id}/submit/', payload, format='json')
    assert resp2.status_code == 200

    # No duplicate records created in DB
    assert AttendanceRecord.objects.filter(session=test_session).count() == 2
    assert AttendanceRecord.objects.get(session=test_session, student=students[1]).status == 'PRESENT'

@pytest.mark.django_db
def test_submit_attendance_persists_and_roster_reflects_marks(auth_client_faculty, test_session, academic_setup):
    students = academic_setup['students']
    payload = {
        'records': [
            {'student_id': students[0].id, 'status': 'PRESENT'},
            {'student_id': students[1].id, 'status': 'ABSENT'}
        ],
        'finalize': False
    }
    auth_client_faculty.post(f'/api/v1/attendance/sessions/{test_session.id}/submit/', payload, format='json')

    # Query roster endpoint
    roster_resp = auth_client_faculty.get(f'/api/v1/attendance/sessions/{test_session.id}/roster/')
    assert roster_resp.status_code == 200
    roster = roster_resp.data['roster']

    s0 = next(r for r in roster if r['student_id'] == students[0].id)
    s1 = next(r for r in roster if r['student_id'] == students[1].id)
    assert s0['is_recorded'] is True
    assert s0['status'] == 'PRESENT'
    assert s1['is_recorded'] is True
    assert s1['status'] == 'ABSENT'
