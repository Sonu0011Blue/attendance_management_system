import pytest

@pytest.mark.django_db
def test_unauthenticated_access_denied(api_client):
    resp = api_client.get('/api/v1/academics/departments/')
    assert resp.status_code == 401

@pytest.mark.django_db
def test_user_management_rbac(auth_client_admin, auth_client_hod, auth_client_faculty):
    # Admin can list users
    resp_admin = auth_client_admin.get('/api/v1/auth/users/')
    assert resp_admin.status_code == 200

    # HOD cannot manage users
    resp_hod = auth_client_hod.get('/api/v1/auth/users/')
    assert resp_hod.status_code == 403

    # Faculty cannot manage users
    resp_faculty = auth_client_faculty.get('/api/v1/auth/users/')
    assert resp_faculty.status_code == 403

@pytest.mark.django_db
def test_department_creation_restricted_to_admin(auth_client_admin, auth_client_hod, auth_client_faculty):
    payload = {'name': 'Mechanical Engineering', 'code': 'ME'}

    # Faculty cannot create department
    resp_faculty = auth_client_faculty.post('/api/v1/academics/departments/', payload)
    assert resp_faculty.status_code == 403

    # HOD cannot create department
    resp_hod = auth_client_hod.post('/api/v1/academics/departments/', payload)
    assert resp_hod.status_code == 403

    # Admin can create department
    resp_admin = auth_client_admin.post('/api/v1/academics/departments/', payload)
    assert resp_admin.status_code == 201
    assert resp_admin.data['code'] == 'ME'

@pytest.mark.django_db
def test_faculty_forbidden_from_hod_admin_endpoints(auth_client_faculty, auth_client_hod, auth_client_admin):
    """
    Direct HTTP request tests: Server-side DRF permission classes reject Faculty callers
    attempting to access HOD/Admin-only endpoints directly.
    """
    # 1. Audit log inspection (HOD/Admin only)
    resp_audit_fac = auth_client_faculty.get('/api/v1/audit/logs/')
    assert resp_audit_fac.status_code == 403

    resp_audit_hod = auth_client_hod.get('/api/v1/audit/logs/')
    assert resp_audit_hod.status_code == 200

    resp_audit_adm = auth_client_admin.get('/api/v1/audit/logs/')
    assert resp_audit_adm.status_code == 200

    # 2. Student CSV/Excel bulk import (Admin only)
    resp_import_fac = auth_client_faculty.post('/api/v1/students/import/', {})
    assert resp_import_fac.status_code == 403

    resp_import_hod = auth_client_hod.post('/api/v1/students/import/', {})
    assert resp_import_hod.status_code == 403

    # 3. Notification Outbox queue trigger (Admin only)
    resp_outbox_fac = auth_client_faculty.post('/api/v1/notifications/outbox/process/')
    assert resp_outbox_fac.status_code == 403

    resp_outbox_hod = auth_client_hod.post('/api/v1/notifications/outbox/process/')
    assert resp_outbox_hod.status_code == 403

    resp_outbox_adm = auth_client_admin.post('/api/v1/notifications/outbox/process/')
    assert resp_outbox_adm.status_code == 200

    # 4. Correction request review/approval (HOD/Admin only)
    resp_review_fac = auth_client_faculty.post('/api/v1/corrections/requests/1/review/', {'approved': True})
    assert resp_review_fac.status_code == 403

    # 5. Timetable slot creation (HOD/Admin only)
    resp_slot_fac = auth_client_faculty.post('/api/v1/timetable/slots/', {})
    assert resp_slot_fac.status_code == 403

    # 6. Lecture session direct creation (HOD/Admin only)
    resp_session_fac = auth_client_faculty.post('/api/v1/timetable/sessions/', {})
    assert resp_session_fac.status_code == 403

@pytest.mark.django_db
def test_faculty_cannot_submit_or_view_unassigned_session(auth_client_faculty, academic_setup, faculty_user):
    """
    Faculty A cannot view roster or submit attendance for a session assigned to Faculty B.
    """
    from datetime import date, time
    from apps.accounts.models import User
    from apps.timetable.models import LectureSession

    other_faculty = User.objects.create_user(
        email='other.prof@gcoek.ac.in',
        full_name='Prof. Other Faculty',
        role='FACULTY'
    )
    other_session = LectureSession.objects.create(
        division=academic_setup['division'],
        subject=academic_setup['subject_theory'],
        faculty=other_faculty,
        room=academic_setup['room_class'],
        session_date=date(2026, 10, 20),
        start_time=time(9, 0),
        end_time=time(10, 0),
        status='SCHEDULED'
    )

    # Faculty A attempts to view Faculty B's session roster -> 403
    resp_roster = auth_client_faculty.get(f'/api/v1/attendance/sessions/{other_session.id}/roster/')
    assert resp_roster.status_code == 403
    assert resp_roster.data['error']['code'] == 'PERMISSION_DENIED'

    # Faculty A attempts to submit attendance for Faculty B's session -> 403
    resp_submit = auth_client_faculty.post(
        f'/api/v1/attendance/sessions/{other_session.id}/submit/',
        {'records': [{'student_id': academic_setup['students'][0].id, 'status': 'PRESENT'}], 'finalize': False},
        format='json'
    )
    assert resp_submit.status_code == 403
    assert resp_submit.data['error']['code'] == 'PERMISSION_DENIED'


@pytest.mark.django_db
def test_timetable_sessions_list_rbac_isolation(auth_client_faculty, auth_client_hod, api_client, academic_setup, faculty_user, other_faculty_user):
    """
    GET /api/v1/timetable/sessions/:
    - Anonymous gets 401
    - Faculty gets only their own assigned sessions
    - HOD gets all sessions
    """
    from datetime import date, time
    from apps.timetable.models import LectureSession

    # Session for faculty_user
    sess_fac1 = LectureSession.objects.create(
        division=academic_setup['division'], subject=academic_setup['subject_theory'],
        faculty=faculty_user, room=academic_setup['room_class'],
        session_date=date(2026, 11, 2), start_time=time(10, 0), end_time=time(11, 0), status='SCHEDULED'
    )
    # Session for other_faculty_user
    sess_fac2 = LectureSession.objects.create(
        division=academic_setup['division'], subject=academic_setup['subject_theory'],
        faculty=other_faculty_user, room=academic_setup['room_class'],
        session_date=date(2026, 11, 2), start_time=time(11, 0), end_time=time(12, 0), status='SCHEDULED'
    )

    # 1. Anonymous -> 401
    resp_anon = api_client.get('/api/v1/timetable/sessions/')
    assert resp_anon.status_code == 401

    # 2. Faculty -> only own session
    resp_fac = auth_client_faculty.get('/api/v1/timetable/sessions/')
    assert resp_fac.status_code == 200
    results_fac = resp_fac.data.get('results', resp_fac.data)
    fac_ids = [s['id'] for s in results_fac]
    assert sess_fac1.id in fac_ids
    assert sess_fac2.id not in fac_ids

    # 3. HOD -> all sessions
    resp_hod = auth_client_hod.get('/api/v1/timetable/sessions/')
    assert resp_hod.status_code == 200
    results_hod = resp_hod.data.get('results', resp_hod.data)
    hod_ids = [s['id'] for s in results_hod]
    assert sess_fac1.id in hod_ids
    assert sess_fac2.id in hod_ids


@pytest.mark.django_db
def test_timetable_sessions_create_and_delete_rbac(auth_client_faculty, auth_client_hod, academic_setup, faculty_user):
    """
    POST & DELETE /api/v1/timetable/sessions/:
    - Faculty gets 403 Forbidden
    - HOD gets 201 Created and 204 No Content
    """
    from datetime import date, time

    payload = {
        'division': academic_setup['division'].id,
        'subject': academic_setup['subject_theory'].id,
        'faculty': faculty_user.id,
        'room': academic_setup['room_class'].id,
        'session_date': '2026-11-05',
        'start_time': '14:00',
        'end_time': '15:00',
        'duration_minutes': 60,
        'session_type': 'THEORY',
        'status': 'SCHEDULED'
    }

    # Faculty cannot create -> 403
    resp_fac_create = auth_client_faculty.post('/api/v1/timetable/sessions/', payload, format='json')
    assert resp_fac_create.status_code == 403

    # HOD can create -> 201
    resp_hod_create = auth_client_hod.post('/api/v1/timetable/sessions/', payload, format='json')
    assert resp_hod_create.status_code == 201
    created_id = resp_hod_create.data['id']

    # Faculty cannot delete -> 403
    resp_fac_del = auth_client_faculty.delete(f'/api/v1/timetable/sessions/{created_id}/')
    assert resp_fac_del.status_code == 403

    # HOD can delete -> 204
    resp_hod_del = auth_client_hod.delete(f'/api/v1/timetable/sessions/{created_id}/')
    assert resp_hod_del.status_code == 204


@pytest.mark.django_db
def test_timetable_session_cancel_rbac(auth_client_faculty, auth_client_hod, academic_setup, faculty_user, other_faculty_user):
    """
    POST /api/v1/timetable/sessions/{id}/cancel/:
    - Faculty can cancel their own session
    - Faculty cannot cancel another faculty's session (403)
    - HOD can cancel any session
    """
    from datetime import date, time
    from apps.timetable.models import LectureSession

    own_sess = LectureSession.objects.create(
        division=academic_setup['division'], subject=academic_setup['subject_theory'],
        faculty=faculty_user, room=academic_setup['room_class'],
        session_date=date(2026, 11, 3), start_time=time(9, 0), end_time=time(10, 0), status='SCHEDULED'
    )
    other_sess = LectureSession.objects.create(
        division=academic_setup['division'], subject=academic_setup['subject_theory'],
        faculty=other_faculty_user, room=academic_setup['room_class'],
        session_date=date(2026, 11, 3), start_time=time(10, 0), end_time=time(11, 0), status='SCHEDULED'
    )

    # Faculty tries to cancel other faculty's session -> 403
    resp_fac_other = auth_client_faculty.post(
        f'/api/v1/timetable/sessions/{other_sess.id}/cancel/',
        {'reason': 'Unauthorized cancellation attempt'}, format='json'
    )
    assert resp_fac_other.status_code == 403
    assert resp_fac_other.data['error']['code'] == 'PERMISSION_DENIED'

    # Faculty cancels own session -> 200
    resp_fac_own = auth_client_faculty.post(
        f'/api/v1/timetable/sessions/{own_sess.id}/cancel/',
        {'reason': 'Medical emergency'}, format='json'
    )
    assert resp_fac_own.status_code == 200
    assert resp_fac_own.data['success'] is True

    # HOD cancels other faculty's session -> 200
    resp_hod = auth_client_hod.post(
        f'/api/v1/timetable/sessions/{other_sess.id}/cancel/',
        {'reason': 'Department meeting scheduled'}, format='json'
    )
    assert resp_hod.status_code == 200
    assert resp_hod.data['success'] is True


@pytest.mark.django_db
def test_reports_endpoints_rbac(api_client, auth_client_faculty, auth_client_hod, auth_client_admin, academic_setup, faculty_user):
    """
    GET /api/v1/reports/* endpoints:
    - Anonymous rejected with 401
    - Authenticated roles (assigned Faculty, HOD, Admin) permitted access
    """
    from apps.faculty.models import FacultyAssignment
    FacultyAssignment.objects.get_or_create(
        faculty=faculty_user,
        subject=academic_setup['subject_theory'],
        division=academic_setup['division'],
        academic_year=academic_setup['academic_year'],
        defaults={'is_primary': True, 'is_active': True},
    )
    div_id = academic_setup['division'].id

    for report_url in ['/api/v1/reports/monthly/pdf/', '/api/v1/reports/monthly/docx/', '/api/v1/reports/deficiency/csv/']:
        # Anonymous -> 401
        resp_anon = api_client.get(f'{report_url}?division_id={div_id}')
        assert resp_anon.status_code == 401

        # Faculty -> 200
        resp_fac = auth_client_faculty.get(f'{report_url}?division_id={div_id}')
        assert resp_fac.status_code == 200

        # HOD -> 200
        resp_hod = auth_client_hod.get(f'{report_url}?division_id={div_id}')
        assert resp_hod.status_code == 200

        # Admin -> 200
        resp_adm = auth_client_admin.get(f'{report_url}?division_id={div_id}')
        assert resp_adm.status_code == 200


@pytest.mark.django_db
def test_offline_sync_user_isolation_rbac(api_client, auth_client_faculty, other_faculty_user, faculty_user, academic_setup):
    """
    POST /api/v1/sync/attendance/:
    - Anonymous rejected with 401
    - Faculty cannot sync attendance for session assigned to another faculty (403)
    - Cross-user replay of another user's idempotency key rejected (403)
    """
    import uuid
    from datetime import date, time
    from rest_framework.test import APIClient
    from apps.accounts.models import UserToken
    from apps.timetable.models import LectureSession

    other_token = UserToken.generate(other_faculty_user)
    auth_client_other = APIClient()
    auth_client_other.credentials(HTTP_AUTHORIZATION=f"Bearer {other_token.key}")

    sess_fac = LectureSession.objects.create(
        division=academic_setup['division'], subject=academic_setup['subject_theory'],
        faculty=faculty_user, room=academic_setup['room_class'],
        session_date=date(2026, 11, 4), start_time=time(10, 0), end_time=time(11, 0), status='SCHEDULED'
    )
    sess_other = LectureSession.objects.create(
        division=academic_setup['division'], subject=academic_setup['subject_theory'],
        faculty=other_faculty_user, room=academic_setup['room_class'],
        session_date=date(2026, 11, 4), start_time=time(11, 0), end_time=time(12, 0), status='SCHEDULED'
    )

    records = [{'student_id': s.id, 'status': 'PRESENT'} for s in academic_setup['students']]
    idem_key1 = str(uuid.uuid4())

    # 1. Anonymous -> 401
    resp_anon = api_client.post('/api/v1/sync/attendance/', {
        'idempotency_key': idem_key1,
        'session_id': sess_fac.id,
        'records': records,
        'finalize': True
    }, format='json')
    assert resp_anon.status_code == 401

    # 2. Faculty A tries to sync session assigned to Faculty B -> 403
    resp_unauth = auth_client_faculty.post('/api/v1/sync/attendance/', {
        'idempotency_key': idem_key1,
        'session_id': sess_other.id,
        'records': records,
        'finalize': True
    }, format='json')
    assert resp_unauth.status_code == 403

    # 3. Faculty A syncs own session -> 200
    resp_sync_ok = auth_client_faculty.post('/api/v1/sync/attendance/', {
        'idempotency_key': idem_key1,
        'session_id': sess_fac.id,
        'records': records,
        'finalize': True
    }, format='json')
    assert resp_sync_ok.status_code == 200
    assert resp_sync_ok.data['success'] is True

    # 4. Faculty B attempts to replay Faculty A's idempotency key -> 403
    resp_replay = auth_client_other.post('/api/v1/sync/attendance/', {
        'idempotency_key': idem_key1,
        'session_id': sess_fac.id,
        'records': records,
        'finalize': True
    }, format='json')
    assert resp_replay.status_code == 403


@pytest.mark.django_db
def test_faculty_cannot_access_other_division_students_via_filter(auth_client_faculty, academic_setup, faculty_user):
    """
    Faculty member cannot retrieve students from a division not their own by manipulating ?division= filter.
    """
    from datetime import date, time
    from apps.academics.models import Division
    from apps.students.models import Student
    from apps.timetable.models import LectureSession

    own_div = academic_setup['division']
    # Explicitly assign faculty_user to own_div
    LectureSession.objects.create(
        division=own_div, subject=academic_setup['subject_theory'],
        faculty=faculty_user, room=academic_setup['room_class'],
        session_date=date(2026, 11, 10), start_time=time(10, 0), end_time=time(11, 0),
        status='SCHEDULED'
    )

    other_div = Division.objects.create(
        semester=academic_setup['semester'],
        name="Division B",
        code="DIV-B"
    )
    other_student = Student.objects.create(
        prn="23060361249999",
        roll_number="IT-99",
        full_name="Other Division Student",
        official_email="other.student@college.edu",
        division=other_div,
        status='ACTIVE'
    )

    # 1. Faculty queries own division -> receives results
    resp_own = auth_client_faculty.get(f'/api/v1/students/records/?division={own_div.id}')
    assert resp_own.status_code == 200
    own_ids = [s['id'] for s in resp_own.data['results']]
    assert len(own_ids) > 0

    # 2. Faculty attempts to retrieve other division's students by passing ?division=other_div.id
    resp_other = auth_client_faculty.get(f'/api/v1/students/records/?division={other_div.id}')
    assert resp_other.status_code == 200
    other_results = resp_other.data.get('results', resp_other.data)
    assert len(other_results) == 0
    assert other_student.id not in [s.get('id') for s in other_results]

    # 3. Faculty queries full list without filter -> other division students are excluded
    resp_all = auth_client_faculty.get('/api/v1/students/records/')
    assert resp_all.status_code == 200
    all_results = resp_all.data.get('results', resp_all.data)
    assert other_student.id not in [s.get('id') for s in all_results]


@pytest.mark.django_db
def test_faculty_cannot_pull_other_division_reports(auth_client_faculty, academic_setup, faculty_user):
    """
    Faculty cannot retrieve report data for a division they are not assigned to.
    """
    from datetime import date, time
    from apps.academics.models import Division
    from apps.timetable.models import LectureSession

    own_div = academic_setup['division']
    LectureSession.objects.create(
        division=own_div, subject=academic_setup['subject_theory'],
        faculty=faculty_user, room=academic_setup['room_class'],
        session_date=date(2026, 11, 10), start_time=time(10, 0), end_time=time(11, 0),
        status='SCHEDULED'
    )

    other_div = Division.objects.create(
        semester=academic_setup['semester'],
        name="Division B",
        code="DIV-B"
    )

    for report_url in ['/api/v1/reports/monthly/pdf/', '/api/v1/reports/monthly/docx/', '/api/v1/reports/deficiency/csv/']:
        resp = auth_client_faculty.get(f'{report_url}?division_id={other_div.id}')
        assert resp.status_code == 403
        assert resp.data['error']['code'] == 'PERMISSION_DENIED'


@pytest.mark.django_db
def test_faculty_retrieve_other_faculty_session_returns_403(auth_client_faculty, other_faculty_user, academic_setup):
    """
    Step 4d: Verify a faculty member gets 403 (not 404) when calling
    GET /api/v1/timetable/sessions/{other_faculty_session_id}/.
    """
    from datetime import date, time
    from apps.timetable.models import LectureSession

    other_sess = LectureSession.objects.create(
        division=academic_setup['division'],
        subject=academic_setup['subject_theory'],
        faculty=other_faculty_user,
        room=academic_setup['room_class'],
        session_date=date(2026, 11, 12),
        start_time=time(10, 0),
        end_time=time(11, 0),
        status='SCHEDULED'
    )

    resp = auth_client_faculty.get(f'/api/v1/timetable/sessions/{other_sess.id}/')
    assert resp.status_code == 403
    assert resp.data['error']['code'] == 'PERMISSION_DENIED'
    assert resp.data['error']['message'] == 'You are not assigned to this session.'


@pytest.mark.django_db
def test_faculty_division_boundary_on_summary_and_metrics(auth_client_faculty, academic_setup, faculty_user):
    """
    NEW-01: Verify Faculty is denied access (HTTP 403) to DivisionAttendanceSummaryView
    and StudentAttendanceMetricView for unassigned divisions.
    """
    from datetime import date, time
    from apps.academics.models import Division
    from apps.timetable.models import LectureSession
    from apps.students.models import Student

    # Give faculty an assignment in academic_setup['division']
    LectureSession.objects.create(
        division=academic_setup['division'],
        subject=academic_setup['subject_theory'],
        faculty=faculty_user,
        room=academic_setup['room_class'],
        session_date=date(2026, 11, 10),
        start_time=time(10, 0),
        end_time=time(11, 0),
        status='SCHEDULED'
    )

    other_div = Division.objects.create(name='Division Unassigned', semester=academic_setup['semester'])
    other_student = Student.objects.create(
        prn='23060361249999',
        roll_number='UN-01',
        full_name='Unassigned Student',
        official_email='unassigned.student@gcoek.ac.in',
        division=other_div
    )

    # 1. Division summary for unassigned division -> 403
    resp_sum = auth_client_faculty.get(f'/api/v1/attendance/divisions/{other_div.id}/summary/')
    assert resp_sum.status_code == 403
    assert resp_sum.data['error']['code'] == 'PERMISSION_DENIED'

    # 2. Student metric for student in unassigned division -> 403
    resp_met = auth_client_faculty.get(f'/api/v1/attendance/students/{other_student.id}/metrics/')
    assert resp_met.status_code == 403
    assert resp_met.data['error']['code'] == 'PERMISSION_DENIED'

    # 3. Accessing student in assigned division -> 200
    assigned_student = academic_setup['students'][0]
    resp_assigned = auth_client_faculty.get(f'/api/v1/attendance/students/{assigned_student.id}/metrics/')
    assert resp_assigned.status_code == 200
    assert resp_assigned.data['success'] is True


@pytest.mark.django_db
def test_hod_departmental_isolation_on_corrections_and_summaries(auth_client_hod, academic_setup, faculty_user):
    """
    NEW-02: Verify HOD cannot approve corrections or inspect division metrics
    for divisions outside their academic department.
    """
    from datetime import date, time
    from apps.academics.models import Department, Program, Semester, Division
    from apps.timetable.models import LectureSession
    from apps.attendance.models import AttendanceRecord, AttendanceSessionState
    from apps.corrections.models import CorrectionRequest
    from apps.students.models import Student

    # Create foreign department
    foreign_dept = Department.objects.create(name='Civil Engineering', code='CIVIL')
    foreign_prog = Program.objects.create(name='B.Tech Civil', department=foreign_dept)
    foreign_sem = Semester.objects.create(program=foreign_prog, academic_year=academic_setup['academic_year'], semester_number=3)
    foreign_div = Division.objects.create(name='Div CE-A', semester=foreign_sem)
    foreign_student = Student.objects.create(
        prn='23060361248888',
        roll_number='CE-01',
        full_name='Civil Student',
        official_email='civil.student@gcoek.ac.in',
        division=foreign_div
    )

    foreign_session = LectureSession.objects.create(
        division=foreign_div,
        subject=academic_setup['subject_theory'],
        faculty=faculty_user,
        room=academic_setup['room_class'],
        session_date=date(2026, 11, 14),
        start_time=time(10, 0),
        end_time=time(11, 0),
        status='CONDUCTED'
    )
    rec = AttendanceRecord.objects.create(session=foreign_session, student=foreign_student, status='ABSENT', marked_by=faculty_user)
    corr = CorrectionRequest.objects.create(
        attendance_record=rec,
        requested_by=faculty_user,
        new_status='PRESENT',
        reason='Foreign correction test'
    )

    # HOD review on foreign department correction -> 403 Forbidden
    resp_rev = auth_client_hod.post(f'/api/v1/corrections/requests/{corr.id}/review/', {'approved': True, 'remarks': 'Denied'})
    assert resp_rev.status_code == 403
    assert resp_rev.data['error']['code'] == 'PERMISSION_DENIED'

    # HOD division summary on foreign department division -> 403 Forbidden
    resp_sum = auth_client_hod.get(f'/api/v1/attendance/divisions/{foreign_div.id}/summary/')
    assert resp_sum.status_code == 403
    assert resp_sum.data['error']['code'] == 'PERMISSION_DENIED'

