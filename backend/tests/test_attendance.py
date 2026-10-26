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

@pytest.mark.django_db
def test_submit_attendance_api_blocks_finalization_with_unmarked_students(auth_client_faculty, test_session, academic_setup):
    """
    RULE-ATT-004 Conservative Finalization:
    POST with finalize=True must be strictly rejected with HTTP 400 and INCOMPLETE_RECORDS
    when enrolled students remain unmarked. Session status must not transition to CONDUCTED.
    """
    students = academic_setup['students']  # 4 students
    payload = {
        'mode': 'MODE_1_ALL_PRESENT',
        'records': [
            {'student_id': students[0].id, 'status': 'PRESENT'},
            {'student_id': students[1].id, 'status': 'ABSENT'},
        ],
        'finalize': True,
        'structured_topic': 'Incomplete Topic Coverage',
    }
    resp = auth_client_faculty.post(f'/api/v1/attendance/sessions/{test_session.id}/submit/', payload, format='json')
    assert resp.status_code == 400
    assert resp.data['success'] is False
    assert resp.data['error']['code'] == 'INCOMPLETE_RECORDS'
    assert resp.data['error']['unmarked_count'] == 2

    # Verify session and state were not marked finalized/conducted
    test_session.refresh_from_db()
    assert test_session.status != 'CONDUCTED'
    state = AttendanceSessionState.objects.get(session=test_session)
    assert state.status == 'INCOMPLETE_RECORDS'

@pytest.mark.django_db
def test_submit_attendance_api_draft_save_allows_unmarked_students(auth_client_faculty, test_session, academic_setup):
    """
    Saving as draft (finalize=False) is explicitly permitted with unmarked students.
    Returns HTTP 200, saves marks, and sets state to DRAFT without finalizing session.
    """
    students = academic_setup['students']
    payload = {
        'mode': 'MODE_1_ALL_PRESENT',
        'records': [
            {'student_id': students[0].id, 'status': 'PRESENT'},
            {'student_id': students[1].id, 'status': 'ABSENT'},
        ],
        'finalize': False,
        'structured_topic': 'Draft In-Progress Topic',
    }
    resp = auth_client_faculty.post(f'/api/v1/attendance/sessions/{test_session.id}/submit/', payload, format='json')
    assert resp.status_code == 200
    assert resp.data['success'] is True
    assert resp.data['state'] == 'DRAFT'
    assert resp.data['unmarked_count'] == 2

    test_session.refresh_from_db()
    assert test_session.status != 'CONDUCTED'
    state = AttendanceSessionState.objects.get(session=test_session)
    assert state.status == 'DRAFT'

@pytest.mark.django_db
def test_submit_attendance_api_rejects_duplicate_student_id_in_payload(auth_client_faculty, test_session, academic_setup):
    """
    Submitting multiple records for the same student_id in a single payload must be rejected
    with a VALIDATION_ERROR to prevent ambiguous or contradictory marks.
    """
    students = academic_setup['students']
    payload = {
        'mode': 'MODE_1_ALL_PRESENT',
        'records': [
            {'student_id': students[0].id, 'status': 'PRESENT'},
            {'student_id': students[0].id, 'status': 'ABSENT'},
        ],
        'finalize': False,
    }
    resp = auth_client_faculty.post(f'/api/v1/attendance/sessions/{test_session.id}/submit/', payload, format='json')
    assert resp.status_code == 400
    assert resp.data['success'] is False
    assert resp.data['error']['code'] == 'VALIDATION_ERROR'
    assert 'Duplicate student ID' in resp.data['error']['message']


@pytest.mark.django_db
def test_submit_attendance_rejects_missing_or_non_positive_student_id(auth_client_faculty, test_session):
    """
    P0-01 Verification: Submitting non-positive or missing student IDs must be rejected
    as a validation error without guessing ID 1 or any other student.
    """
    payload_invalid = {
        'records': [
            {'student_id': 0, 'status': 'PRESENT'},
        ],
        'finalize': False
    }
    resp = auth_client_faculty.post(f'/api/v1/attendance/sessions/{test_session.id}/submit/', payload_invalid, format='json')
    assert resp.status_code == 400
    assert resp.data['success'] is False
    assert resp.data['error']['code'] == 'VALIDATION_ERROR'
    assert 'authoritative positive integer' in resp.data['error']['message']

    # Confirm zero records written to database
    assert AttendanceRecord.objects.filter(session=test_session).count() == 0

@pytest.mark.django_db
def test_submit_attendance_rejects_cross_division_student(auth_client_faculty, test_session, academic_setup):
    """
    P0-01 Verification: Server-side validation must ensure that students belong to the session's
    authorized division roster. Cross-division student IDs must fail safely.
    """
    from apps.academics.models import Division
    from apps.students.models import Student

    other_div = Division.objects.create(
        semester=academic_setup['semester'],
        name='Division B'
    )
    other_student = Student.objects.create(
        division=other_div,
        prn='2024BCS9999',
        roll_number='99',
        full_name='Cross Division Student',
        status='ACTIVE'
    )

    payload = {
        'records': [
            {'student_id': other_student.id, 'status': 'PRESENT'}
        ],
        'finalize': False
    }
    resp = auth_client_faculty.post(f'/api/v1/attendance/sessions/{test_session.id}/submit/', payload, format='json')
    assert resp.status_code == 400
    assert resp.data['success'] is False
    assert resp.data['error']['code'] == 'VALIDATION_ERROR'
    assert 'not an active student enrolled in division' in resp.data['error']['message']

    # Confirm no record was created for other_student
    assert AttendanceRecord.objects.filter(session=test_session, student=other_student).count() == 0


@pytest.mark.django_db
def test_lab_batch_finalization_with_partial_division(academic_setup, faculty_user, auth_client_faculty):
    """
    TASK-P1-01: Laboratory sessions assigned to a specific batch (e.g. B1) must only
    require marks for active students enrolled in that batch to finalize.
    Students in other batches (e.g. B2) must not block finalization with INCOMPLETE_RECORDS.
    """
    from datetime import date, time
    from apps.students.models import Student
    from apps.timetable.models import LectureSession
    from apps.attendance.models import AttendanceSessionState

    div = academic_setup['division']
    sub_lab = academic_setup['subject_lab']
    room = academic_setup['room_lab']

    # Create 2 students in Batch B1, 2 in Batch B2
    s_b1_1 = Student.objects.create(division=div, prn='2024BCS0101', roll_number='B1-01', full_name='Student B1 1', official_email='b1_1@college.edu', batch='B1')
    s_b1_2 = Student.objects.create(division=div, prn='2024BCS0102', roll_number='B1-02', full_name='Student B1 2', official_email='b1_2@college.edu', batch='B1')
    s_b2_1 = Student.objects.create(division=div, prn='2024BCS0201', roll_number='B2-01', full_name='Student B2 1', official_email='b2_1@college.edu', batch='B2')
    s_b2_2 = Student.objects.create(division=div, prn='2024BCS0202', roll_number='B2-02', full_name='Student B2 2', official_email='b2_2@college.edu', batch='B2')

    lab_sess = LectureSession.objects.create(
        division=div,
        subject=sub_lab,
        faculty=faculty_user,
        room=room,
        session_date=date(2026, 10, 28),
        start_time=time(14, 0),
        end_time=time(16, 0),
        session_type='LAB',
        batch='B1',
        status='SCHEDULED'
    )

    # Roster view should only return the 2 students belonging to Batch B1
    roster_resp = auth_client_faculty.get(f'/api/v1/attendance/sessions/{lab_sess.id}/roster/')
    assert roster_resp.status_code == 200
    roster_student_ids = [r['student_id'] for r in roster_resp.data['roster']]
    assert s_b1_1.id in roster_student_ids
    assert s_b1_2.id in roster_student_ids
    assert s_b2_1.id not in roster_student_ids
    assert s_b2_2.id not in roster_student_ids

    # Submit attendance for only Batch B1 with finalize=True
    payload = {
        'records': [
            {'student_id': s_b1_1.id, 'status': 'PRESENT'},
            {'student_id': s_b1_2.id, 'status': 'PRESENT'}
        ],
        'finalize': True
    }
    submit_resp = auth_client_faculty.post(f'/api/v1/attendance/sessions/{lab_sess.id}/submit/', payload, format='json')
    assert submit_resp.status_code == 200
    assert submit_resp.data['success'] is True
    assert submit_resp.data['state'] == 'FINALIZED'

    state = AttendanceSessionState.objects.get(session=lab_sess)
    assert state.status == 'FINALIZED'
    lab_sess.refresh_from_db()
    assert lab_sess.status == 'CONDUCTED'

@pytest.mark.django_db
def test_statutory_calculation_scopes_lab_sessions_to_batch(academic_setup, faculty_user):
    """
    TASK-P1-01: When calculating attendance percentages, lab sessions must be scoped
    to the student's assigned batch. Students must not be penalized for lab sessions
    conducted for other batches.
    """
    from datetime import date, time
    from apps.students.models import Student
    from apps.timetable.models import LectureSession
    from apps.attendance.models import AttendanceRecord
    from apps.attendance.services import calculate_student_attendance

    div = academic_setup['division']
    sub_th = academic_setup['subject_theory']
    sub_lab = academic_setup['subject_lab']
    room = academic_setup['room_class']

    st_b1 = Student.objects.create(division=div, prn='2024BCS0301', roll_number='B1-11', full_name='Student B1 X', official_email='b1_x@college.edu', batch='B1')
    st_b2 = Student.objects.create(division=div, prn='2024BCS0302', roll_number='B2-22', full_name='Student B2 Y', official_email='b2_y@college.edu', batch='B2')

    # 1. Two Theory sessions conducted (both attended)
    for i in range(2):
        s_th = LectureSession.objects.create(
            division=div, subject=sub_th, faculty=faculty_user, room=room,
            session_date=date(2026, 10, i + 1), start_time=time(10, 0), end_time=time(11, 0),
            session_type='THEORY', status='CONDUCTED'
        )
        AttendanceRecord.objects.create(session=s_th, student=st_b1, status='PRESENT', marked_by=faculty_user)
        AttendanceRecord.objects.create(session=s_th, student=st_b2, status='PRESENT', marked_by=faculty_user)

    # 2. Two Lab sessions conducted for Batch B1 (st_b1 attended)
    for i in range(2):
        s_l1 = LectureSession.objects.create(
            division=div, subject=sub_lab, faculty=faculty_user, room=room,
            session_date=date(2026, 10, i + 5), start_time=time(14, 0), end_time=time(16, 0),
            session_type='LAB', batch='B1', status='CONDUCTED'
        )
        AttendanceRecord.objects.create(session=s_l1, student=st_b1, status='PRESENT', marked_by=faculty_user)

    # 3. Two Lab sessions conducted for Batch B2 (st_b2 attended)
    for i in range(2):
        s_l2 = LectureSession.objects.create(
            division=div, subject=sub_lab, faculty=faculty_user, room=room,
            session_date=date(2026, 10, i + 8), start_time=time(14, 0), end_time=time(16, 0),
            session_type='LAB', batch='B2', status='CONDUCTED'
        )
        AttendanceRecord.objects.create(session=s_l2, student=st_b2, status='PRESENT', marked_by=faculty_user)

    # st_b1 calculation: conducted = 2 theory + 2 lab (B1) = 4 (NOT 6!). Attended = 4.
    metrics_b1 = calculate_student_attendance(st_b1)
    assert metrics_b1['theory_conducted'] == 2
    assert metrics_b1['theory_attended'] == 2
    assert metrics_b1['lab_conducted'] == 2
    assert metrics_b1['lab_attended'] == 2
    assert metrics_b1['total_conducted'] == 4
    assert metrics_b1['total_attended'] == 4
    assert metrics_b1['overall_percentage'] == 100.00
    assert metrics_b1['is_deficient'] is False

    # st_b2 calculation: conducted = 2 theory + 2 lab (B2) = 4. Attended = 4.
    metrics_b2 = calculate_student_attendance(st_b2)
    assert metrics_b2['lab_conducted'] == 2
    assert metrics_b2['lab_attended'] == 2
    assert metrics_b2['total_conducted'] == 4
    assert metrics_b2['overall_percentage'] == 100.00


@pytest.mark.django_db
def test_rate_throttling_on_division_attendance_summary(auth_client_faculty, academic_setup, faculty_user, settings):
    """
    NEW-06: Verify DRF rate throttling protects heavy aggregation endpoints.
    When request rate exceeds the configured limit, DRF returns HTTP 429 Too Many Requests.
    """
    from datetime import date, time
    from apps.timetable.models import LectureSession

    div = academic_setup['division']
    LectureSession.objects.create(
        division=div, subject=academic_setup['subject_theory'],
        faculty=faculty_user, room=academic_setup['room_class'],
        session_date=date(2026, 11, 20), start_time=time(9, 0), end_time=time(10, 0),
        status='SCHEDULED'
    )

    # Set rate to 3/minute for test verification
    settings.REST_FRAMEWORK['DEFAULT_THROTTLE_RATES']['heavy_aggregation'] = '3/minute'

    responses = []
    for _ in range(5):
        resp = auth_client_faculty.get(f'/api/v1/attendance/divisions/{div.id}/summary/')
        responses.append(resp.status_code)

    assert 200 in responses
    assert 429 in responses # Throttled!


@pytest.mark.django_db
def test_historical_data_preservation_and_deletion_protection(academic_setup, faculty_user):
    """
    DATA-02: Verify referential integrity, deletion protection, and historical preservation.
    - Hard deletion of students with attendance records is strictly prevented via ProtectedError.
    - Setting student status to 'INACTIVE' or 'ARCHIVED' preserves all attendance records and metrics.
    - Deleting a Division with enrolled students is strictly blocked by foreign key protection.
    - Deactivating a TimetableSlot retains past LectureSessions intact.
    """
    from django.db.models import ProtectedError
    from apps.attendance.services import calculate_student_attendance
    from apps.timetable.models import TimetableSlot

    div = academic_setup['division']
    sub = academic_setup['subject_theory']
    room = academic_setup['room_class']
    student = academic_setup['students'][0]

    # Create conducted session and mark attendance
    sess = LectureSession.objects.create(
        division=div, subject=sub, faculty=faculty_user, room=room,
        session_date=date(2026, 11, 25), start_time=time(10, 0), end_time=time(11, 0),
        status='CONDUCTED'
    )
    AttendanceRecord.objects.create(
        session=sess, student=student, status='PRESENT', marked_by=faculty_user
    )

    # 1. Attempting to delete student with attendance records must raise ProtectedError
    with pytest.raises(ProtectedError):
        student.delete()

    # 2. Deactivating student preserves historical marks and statistics
    student.status = 'INACTIVE'
    student.save()
    metrics = calculate_student_attendance(student)
    assert metrics['total_conducted'] == 1
    assert metrics['total_attended'] == 1
    assert metrics['overall_percentage'] == 100.00

    # 3. Attempting to delete division with students must raise ProtectedError
    with pytest.raises(ProtectedError):
        div.delete()

    # 4. Slot deactivation preserves past instantiated sessions
    slot = TimetableSlot.objects.create(
        academic_year=academic_setup['academic_year'],
        division=div, subject=sub, faculty=faculty_user, room=room,
        day_of_week=0, start_time=time(10, 0), end_time=time(11, 0),
        session_type='THEORY', is_active=True
    )
    sess.slot = slot
    sess.save()

    slot.is_active = False
    slot.save()

    sess.refresh_from_db()
    assert sess.slot_id == slot.id
    assert sess.status == 'CONDUCTED'
    assert AttendanceRecord.objects.filter(session=sess).count() == 1

@pytest.mark.django_db
def test_initialize_session_attendance_sets_all_students_present(test_session, academic_setup, faculty_user):
    """
    Present by Default:
    A new attendance session initializes all enrolled students as PRESENT.
    Total enrolled count matches created records, with 0 unmarked and 0 absent.
    """
    from apps.attendance.services import initialize_session_attendance
    students = academic_setup['students']  # 4 students

    res = initialize_session_attendance(test_session, faculty_user)
    assert res['success'] is True
    assert res['total_enrolled'] == len(students)
    assert res['initialized_count'] == len(students)
    assert res['existing_count'] == 0
    assert res['is_new'] is True

    records = list(AttendanceRecord.objects.filter(session=test_session))
    assert len(records) == 4
    for r in records:
        assert r.status == 'PRESENT'

@pytest.mark.django_db
def test_initialize_session_attendance_is_idempotent(test_session, academic_setup, faculty_user):
    """
    Idempotent initialization:
    Calling initialize multiple times does NOT duplicate records or change existing counts.
    """
    from apps.attendance.services import initialize_session_attendance
    students = academic_setup['students']

    res1 = initialize_session_attendance(test_session, faculty_user)
    assert res1['initialized_count'] == 4
    assert AttendanceRecord.objects.filter(session=test_session).count() == 4

    res2 = initialize_session_attendance(test_session, faculty_user)
    assert res2['initialized_count'] == 0
    assert res2['existing_count'] == 4
    assert res2['is_new'] is False
    assert AttendanceRecord.objects.filter(session=test_session).count() == 4

@pytest.mark.django_db
def test_initialize_session_preserves_existing_absent_draft_records(test_session, academic_setup, faculty_user):
    """
    Draft Preservation Invariant:
    If a faculty member marked an enrolled student ABSENT and saved a draft,
    re-initialization MUST NEVER overwrite the ABSENT mark back to PRESENT.
    """
    from apps.attendance.services import initialize_session_attendance, record_roster_attendance
    students = academic_setup['students']

    # Faculty previously marked student 0 as ABSENT and student 1 as PRESENT
    record_roster_attendance(
        session=test_session,
        records_data=[
            {'student_id': students[0].id, 'status': 'ABSENT'},
            {'student_id': students[1].id, 'status': 'PRESENT'},
        ],
        user=faculty_user,
        finalize=False
    )

    # Now initialize runs (e.g. populating remaining students)
    res = initialize_session_attendance(test_session, faculty_user)
    assert res['initialized_count'] == 2  # Only the remaining 2 unrecorded students
    assert res['existing_count'] == 2

    # Verify student 0 is STILL ABSENT!
    r0 = AttendanceRecord.objects.get(session=test_session, student=students[0])
    assert r0.status == 'ABSENT'
    r1 = AttendanceRecord.objects.get(session=test_session, student=students[1])
    assert r1.status == 'PRESENT'

@pytest.mark.django_db
def test_initialize_session_rejects_finalized_session(test_session, academic_setup, faculty_user):
    """
    Finalized Session Protection:
    Attempting to reinitialize attendance on a finalized session must be strictly rejected.
    """
    from apps.attendance.services import initialize_session_attendance, record_roster_attendance
    students = academic_setup['students']

    # Finalize the session with all students marked
    record_roster_attendance(
        session=test_session,
        records_data=[{'student_id': s.id, 'status': 'PRESENT'} for s in students],
        user=faculty_user,
        finalize=True
    )

    with pytest.raises(ValueError, match="already finalized"):
        initialize_session_attendance(test_session, faculty_user)

@pytest.mark.django_db
def test_initialize_session_api_endpoint(auth_client_faculty, test_session, academic_setup):
    """
    POST /api/v1/attendance/sessions/{id}/initialize/ initializes enrolled students as PRESENT.
    """
    students = academic_setup['students']
    resp = auth_client_faculty.post(f'/api/v1/attendance/sessions/{test_session.id}/initialize/')
    assert resp.status_code == 200
    assert resp.data['success'] is True
    assert resp.data['data']['total_enrolled'] == len(students)
    assert resp.data['data']['initialized_count'] == len(students)

    # GET roster returns is_new = False, recorded_count = 4, all 4 PRESENT
    roster_resp = auth_client_faculty.get(f'/api/v1/attendance/sessions/{test_session.id}/roster/')
    assert roster_resp.status_code == 200
    assert roster_resp.data['session']['recorded_count'] == 4
    for item in roster_resp.data['roster']:
        assert item['status'] == 'PRESENT'
        assert item['is_recorded'] is True



