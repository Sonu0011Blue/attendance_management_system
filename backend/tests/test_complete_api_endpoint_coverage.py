import uuid
from datetime import date, time, timedelta
import pytest
from rest_framework import status
from rest_framework.test import APIClient
from django.utils import timezone
from apps.accounts.models import EmailOTP, User, UserToken
from apps.academics.models import Department, Program, AcademicYear, Semester, Division, Subject
from apps.rooms.models import Room
from apps.students.models import Student
from apps.faculty.models import FacultyAssignment
from apps.timetable.models import TimetableSlot, LectureSession
from apps.attendance.models import AttendanceRecord, AttendanceSessionState
from apps.corrections.models import CorrectionRequest
from apps.audit.models import AuditEntry
from apps.notifications.models import NotificationOutbox

@pytest.fixture
def base_test_data(db, academic_setup, faculty_user, other_faculty_user, hod_user, admin_user):
    div = academic_setup['division']
    sub = academic_setup['subject_theory']
    room = academic_setup['room_class']
    today = date(2026, 10, 20)

    # Create slot
    slot = TimetableSlot.objects.create(
        academic_year=academic_setup['academic_year'],
        division=div,
        subject=sub,
        faculty=faculty_user,
        room=room,
        day_of_week=1,
        start_time=time(10, 0),
        end_time=time(11, 0),
        session_type='THEORY'
    )

    # Create assigned session
    session = LectureSession.objects.create(
        division=div,
        subject=sub,
        faculty=faculty_user,
        room=room,
        slot=slot,
        session_date=today,
        start_time=time(10, 0),
        end_time=time(11, 0),
        status='SCHEDULED',
        session_type='THEORY'
    )

    # Create attendance record
    st = academic_setup['students'][0]
    rec = AttendanceRecord.objects.create(
        session=session,
        student=st,
        status='PRESENT',
        marked_by=faculty_user
    )

    # Create assignment
    assignment = FacultyAssignment.objects.create(
        faculty=faculty_user,
        subject=sub,
        division=div,
        academic_year=academic_setup['academic_year'],
        is_primary=True
    )

    # Create correction request
    corr = CorrectionRequest.objects.create(
        attendance_record=rec,
        requested_by=faculty_user,
        original_status='PRESENT',
        new_status='ABSENT',
        reason='Marked by mistake during roll call',
        status='PENDING'
    )

    # Create audit entry
    audit = AuditEntry.objects.create(
        actor=admin_user,
        action_type='CREATE',
        entity_name='Student',
        entity_id=str(st.id),
        reason='Initial enrollment'
    )

    # Create notification outbox item
    outbox = NotificationOutbox.objects.create(
        recipient_email="student.test@college.edu",
        student=st,
        subject_line='Attendance Alert',
        body_text='Your attendance is below 75%',
        notification_type='THRESHOLD_75_WARNING'
    )

    return {
        'div': div,
        'sub': sub,
        'room': room,
        'today': today,
        'slot': slot,
        'session': session,
        'record': rec,
        'student': st,
        'assignment': assignment,
        'correction': corr,
        'audit': audit,
        'outbox': outbox,
    }


# ============================================================================
# 1. Core & Operational Health / Metrics
# ============================================================================
class TestCoreAndOperationalEndpoints:
    def test_health_check_endpoint(self, db, api_client):
        res = api_client.get('/api/v1/health/')
        assert res.status_code == status.HTTP_200_OK
        data = res.json()
        assert data.get('status') == 'healthy'
        assert 'database' in data
        assert 'version' in data

    def test_metrics_endpoint_anonymous_forbidden(self, api_client):
        res = api_client.get('/api/v1/metrics/')
        assert res.status_code in (status.HTTP_401_UNAUTHORIZED, status.HTTP_403_FORBIDDEN)

    def test_metrics_endpoint_admin_allowed(self, auth_client_admin):
        res = auth_client_admin.get('/api/v1/metrics/')
        assert res.status_code == status.HTTP_200_OK
        data = res.json()
        assert 'metrics' in data or 'uptime_seconds' in data or 'timestamp' in data

    def test_schema_endpoint(self, api_client):
        res = api_client.get('/api/v1/schema/')
        assert res.status_code == status.HTTP_200_OK
        assert b'openapi' in res.content


# ============================================================================
# 2. Authentication & Session Endpoints (/api/v1/auth/)
# ============================================================================
class TestAuthEndpoints:
    def test_otp_request_and_verify(self, api_client, faculty_user):
        # 1. Request OTP
        req_res = api_client.post('/api/v1/auth/otp/request/', {'email': faculty_user.email}, format='json')
        assert req_res.status_code == status.HTTP_200_OK
        assert req_res.json()['success'] is True

        # Generate OTP
        plain_otp = EmailOTP.create_for_user(faculty_user)

        # 2. Verify with invalid OTP -> 401
        inv_res = api_client.post('/api/v1/auth/otp/verify/', {'email': faculty_user.email, 'otp': '999999'}, format='json')
        assert inv_res.status_code == status.HTTP_401_UNAUTHORIZED

        # 3. Verify with valid OTP -> 200
        val_res = api_client.post('/api/v1/auth/otp/verify/', {'email': faculty_user.email, 'otp': plain_otp}, format='json')
        assert val_res.status_code == status.HTTP_200_OK
        assert 'token' in val_res.json()
        assert val_res.json()['user']['email'] == faculty_user.email

    def test_current_user_me_endpoint(self, api_client, auth_client_faculty, faculty_user):
        # Anonymous -> 401
        anon_res = api_client.get('/api/v1/auth/me/')
        assert anon_res.status_code == status.HTTP_401_UNAUTHORIZED

        # Authenticated -> 200 with user envelope
        res = auth_client_faculty.get('/api/v1/auth/me/')
        assert res.status_code == status.HTTP_200_OK
        data = res.json()
        assert data['success'] is True
        assert data['user']['email'] == faculty_user.email
        assert data['user']['role'] == 'FACULTY'

    def test_logout_endpoint(self, auth_client_faculty):
        res = auth_client_faculty.post('/api/v1/auth/logout/')
        assert res.status_code == status.HTTP_200_OK
        assert res.json()['success'] is True

    def test_users_crud_rbac(self, auth_client_faculty, auth_client_admin):
        # Faculty -> 403 Forbidden (IsAdminRole only)
        fac_res = auth_client_faculty.get('/api/v1/auth/users/')
        assert fac_res.status_code == status.HTTP_403_FORBIDDEN

        # Admin -> 200 OK
        adm_res = auth_client_admin.get('/api/v1/auth/users/')
        assert adm_res.status_code == status.HTTP_200_OK
        assert 'results' in adm_res.json()

        # Admin query with role filter
        fac_query = auth_client_admin.get('/api/v1/auth/users/?role=FACULTY')
        assert fac_query.status_code == status.HTTP_200_OK
        for u in fac_query.json()['results']:
            assert u['role'] == 'FACULTY'


# ============================================================================
# 3. Academics Master Data Endpoints (/api/v1/academics/)
# ============================================================================
class TestAcademicsEndpoints:
    def test_academics_list_endpoints(self, auth_client_faculty):
        for path in ['departments', 'programs', 'academic-years', 'semesters', 'divisions', 'subjects']:
            res = auth_client_faculty.get(f'/api/v1/academics/{path}/')
            assert res.status_code == status.HTTP_200_OK, f"Failed on /academics/{path}/"
            assert 'results' in res.json()

    def test_academics_write_rbac(self, auth_client_faculty, auth_client_admin, academic_setup):
        # Faculty cannot create divisions (IsHODOrAdminRole)
        fac_res = auth_client_faculty.post('/api/v1/academics/divisions/', {
            'semester': academic_setup['semester'].id,
            'name': 'Division Forbidden'
        }, format='json')
        assert fac_res.status_code == status.HTTP_403_FORBIDDEN

        # Admin can create divisions
        adm_res = auth_client_admin.post('/api/v1/academics/divisions/', {
            'semester': academic_setup['semester'].id,
            'name': 'Division Allowed'
        }, format='json')
        assert adm_res.status_code == status.HTTP_201_CREATED


# ============================================================================
# 4. Students Endpoints (/api/v1/students/)
# ============================================================================
class TestStudentsEndpoints:
    def test_students_records_list_and_search(self, auth_client_faculty, base_test_data):
        st = base_test_data['student']
        res = auth_client_faculty.get(f'/api/v1/students/records/?search={st.roll_number}')
        assert res.status_code == status.HTTP_200_OK
        results = res.json()['results']
        assert len(results) >= 1
        assert results[0]['roll_number'] == st.roll_number

    def test_student_detail_and_patch_status(self, auth_client_faculty, auth_client_admin, base_test_data):
        st = base_test_data['student']
        # Read detail -> 200
        get_res = auth_client_faculty.get(f'/api/v1/students/records/{st.id}/')
        assert get_res.status_code == status.HTTP_200_OK

        # Faculty cannot change status (IsAdminRole only)
        fac_patch = auth_client_faculty.patch(f'/api/v1/students/records/{st.id}/', {'status': 'INACTIVE'}, format='json')
        assert fac_patch.status_code == status.HTTP_403_FORBIDDEN

        # Admin can update status
        adm_patch = auth_client_admin.patch(f'/api/v1/students/records/{st.id}/', {'status': 'INACTIVE'}, format='json')
        assert adm_patch.status_code == status.HTTP_200_OK
        assert adm_patch.json()['status'] == 'INACTIVE'

    def test_student_import_rbac(self, auth_client_faculty, auth_client_admin):
        # Faculty import -> 403
        fac_res = auth_client_faculty.post('/api/v1/students/import/', {}, format='multipart')
        assert fac_res.status_code == status.HTTP_403_FORBIDDEN


# ============================================================================
# 5. Rooms Endpoints (/api/v1/rooms/)
# ============================================================================
class TestRoomsEndpoints:
    def test_rooms_list_and_create(self, auth_client_faculty, auth_client_admin):
        # List rooms -> 200
        list_res = auth_client_faculty.get('/api/v1/rooms/rooms/')
        assert list_res.status_code == status.HTTP_200_OK
        assert 'results' in list_res.json()

        # Faculty cannot create rooms
        fac_res = auth_client_faculty.post('/api/v1/rooms/rooms/', {
            'name': 'Lab 404', 'room_type': 'LAB', 'capacity': 30
        }, format='json')
        assert fac_res.status_code == status.HTTP_403_FORBIDDEN

        # Admin creates room -> 201
        adm_res = auth_client_admin.post('/api/v1/rooms/rooms/', {
            'name': 'Lab 404', 'room_type': 'LAB', 'capacity': 30
        }, format='json')
        assert adm_res.status_code == status.HTTP_201_CREATED


# ============================================================================
# 6. Timetable Endpoints (/api/v1/timetable/)
# ============================================================================
class TestTimetableEndpoints:
    def test_slots_list_and_create(self, auth_client_faculty, auth_client_admin, base_test_data, academic_setup, faculty_user):
        # List slots -> 200
        res = auth_client_faculty.get('/api/v1/timetable/slots/')
        assert res.status_code == status.HTTP_200_OK
        assert 'results' in res.json()

        # Admin create slot
        create_res = auth_client_admin.post('/api/v1/timetable/slots/', {
            'academic_year': academic_setup['academic_year'].id,
            'division': base_test_data['div'].id,
            'subject': base_test_data['sub'].id,
            'faculty': faculty_user.id,
            'room': base_test_data['room'].id,
            'day_of_week': 2,
            'start_time': '11:00:00',
            'end_time': '12:00:00',
            'session_type': 'THEORY',
        }, format='json')
        assert create_res.status_code == status.HTTP_201_CREATED

    def test_sessions_list_and_actions(self, auth_client_faculty, other_faculty_user, base_test_data):
        session = base_test_data['session']
        # List sessions
        res = auth_client_faculty.get('/api/v1/timetable/sessions/')
        assert res.status_code == status.HTTP_200_OK
        assert 'results' in res.json()

        # Cancel session as assigned faculty -> 200
        cancel_res = auth_client_faculty.post(f'/api/v1/timetable/sessions/{session.id}/cancel/', {'reason': 'Conference'}, format='json')
        assert cancel_res.status_code == status.HTTP_200_OK
        assert cancel_res.json()['success'] is True

        # Topic log update -> 200
        topic_res = auth_client_faculty.post(f'/api/v1/timetable/sessions/{session.id}/topic/', {
            'structured_topic': 'Relational Algebra',
            'free_text_notes': 'Covered selection and projection operations.'
        }, format='json')
        assert topic_res.status_code == status.HTTP_200_OK

        # Reschedule session as assigned faculty -> 200
        resched_res = auth_client_faculty.post(f'/api/v1/timetable/sessions/{session.id}/reschedule/', {
            'new_date': '2026-10-25',
            'new_start_time': '14:00:00',
            'new_end_time': '15:00:00',
            'reason': 'Guest Lecture reordering'
        }, format='json')
        assert resched_res.status_code == status.HTTP_200_OK
        assert resched_res.json()['success'] is True


# ============================================================================
# 7. Attendance Endpoints (/api/v1/attendance/)
# ============================================================================
class TestAttendanceEndpoints:
    def test_session_roster_object_permissions(self, auth_client_faculty, auth_client_hod, other_faculty_user, base_test_data):
        session = base_test_data['session']

        # 1. Assigned faculty can access roster
        res = auth_client_faculty.get(f'/api/v1/attendance/sessions/{session.id}/roster/')
        assert res.status_code == status.HTTP_200_OK
        data = res.json()
        assert data['success'] is True
        assert 'roster' in data
        assert len(data['roster']) > 0

        # 2. HOD can access roster
        hod_res = auth_client_hod.get(f'/api/v1/attendance/sessions/{session.id}/roster/')
        assert hod_res.status_code == status.HTTP_200_OK

        # 3. Unassigned faculty is forbidden (HTTP 403)
        client_other = APIClient()
        token = UserToken.generate(other_faculty_user)
        client_other.credentials(HTTP_AUTHORIZATION=f"Bearer {token.key}")
        other_res = client_other.get(f'/api/v1/attendance/sessions/{session.id}/roster/')
        assert other_res.status_code == status.HTTP_403_FORBIDDEN

    def test_attendance_submit_validation(self, auth_client_faculty, base_test_data):
        session = base_test_data['session']
        st = base_test_data['student']

        # Valid submit -> 200
        submit_res = auth_client_faculty.post(f'/api/v1/attendance/sessions/{session.id}/submit/', {
            'mode': 'MODE_1_ALL_PRESENT',
            'records': [{'student_id': st.id, 'status': 'PRESENT'}],
            'finalize': False,
            'topic': 'Normalization'
        }, format='json')
        assert submit_res.status_code == status.HTTP_200_OK

        # Invalid student ID -> 400
        inv_res = auth_client_faculty.post(f'/api/v1/attendance/sessions/{session.id}/submit/', {
            'records': [{'student_id': -999, 'status': 'PRESENT'}],
        }, format='json')
        assert inv_res.status_code == status.HTTP_400_BAD_REQUEST

    def test_student_metrics_and_division_summary(self, auth_client_faculty, base_test_data):
        st = base_test_data['student']
        div = base_test_data['div']

        # Metrics -> 200
        m_res = auth_client_faculty.get(f'/api/v1/attendance/students/{st.id}/metrics/')
        assert m_res.status_code == status.HTTP_200_OK
        assert 'metrics' in m_res.json()
        assert m_res.json()['metrics']['statutory_threshold'] == 75.0

        # Division summary -> 200
        d_res = auth_client_faculty.get(f'/api/v1/attendance/divisions/{div.id}/summary/')
        assert d_res.status_code == status.HTTP_200_OK
        assert 'deficient_students_count' in d_res.json()


# ============================================================================
# 8. Corrections Endpoints (/api/v1/corrections/)
# ============================================================================
class TestCorrectionsEndpoints:
    def test_correction_request_and_review_lifecycle(self, auth_client_faculty, auth_client_hod, base_test_data, academic_setup, faculty_user):
        from apps.attendance.models import AttendanceRecord
        session = base_test_data['session']
        st2 = academic_setup['students'][1]
        AttendanceRecord.objects.get_or_create(session=session, student=st2, defaults={'status': 'PRESENT', 'marked_by': faculty_user})
        corr = base_test_data['correction']

        # 1. Faculty submits correction for st2 (st1 already has open pending `corr`)
        req_res = auth_client_faculty.post('/api/v1/corrections/request/', {
            'session_id': session.id,
            'student_id': st2.id,
            'new_status': 'ABSENT',
            'reason': 'Verified medical leave certificate'
        }, format='json')
        assert req_res.status_code == status.HTTP_200_OK
        assert req_res.json()['success'] is True

        # 2. List requests
        list_res = auth_client_hod.get('/api/v1/corrections/requests/')
        assert list_res.status_code == status.HTTP_200_OK
        assert 'results' in list_res.json()

        # 3. Faculty cannot approve correction (IsHODOrAdminRole only) -> 403
        fac_rev = auth_client_faculty.post(f'/api/v1/corrections/requests/{corr.id}/review/', {
            'approved': True, 'remarks': 'Self review'
        }, format='json')
        assert fac_rev.status_code == status.HTTP_403_FORBIDDEN

        # 4. HOD approves correction -> 200
        hod_rev = auth_client_hod.post(f'/api/v1/corrections/requests/{corr.id}/review/', {
            'approved': True, 'remarks': 'Approved per HoD review'
        }, format='json')
        assert hod_rev.status_code == status.HTTP_200_OK
        assert hod_rev.json()['success'] is True


# ============================================================================
# 9. Offline Synchronization (/api/v1/sync/)
# ============================================================================
class TestSyncEndpoints:
    def test_sync_idempotency_and_conflict(self, auth_client_faculty, base_test_data):
        session = base_test_data['session']
        st = base_test_data['student']
        idempotency_key = str(uuid.uuid4())

        payload = {
            'idempotency_key': idempotency_key,
            'session_id': session.id,
            'mode': 'MODE_1_ALL_PRESENT',
            'records': [{'student_id': st.id, 'status': 'PRESENT'}],
            'finalize': False
        }

        # First sync -> 200
        res1 = auth_client_faculty.post('/api/v1/sync/attendance/', payload, format='json')
        assert res1.status_code == status.HTTP_200_OK

        # Duplicate sync with same idempotency_key -> 200 idempotent
        res2 = auth_client_faculty.post('/api/v1/sync/attendance/', payload, format='json')
        assert res2.status_code == status.HTTP_200_OK

        # Conflict on cancelled session -> 409
        session.status = 'CANCELLED'
        session.save()
        res_conflict = auth_client_faculty.post('/api/v1/sync/attendance/', {
            'idempotency_key': str(uuid.uuid4()),
            'session_id': session.id,
            'records': [{'student_id': st.id, 'status': 'PRESENT'}]
        }, format='json')
        assert res_conflict.status_code == status.HTTP_409_CONFLICT


# ============================================================================
# 10. Reports Endpoints (/api/v1/reports/)
# ============================================================================
class TestReportsEndpoints:
    def test_reports_generation(self, auth_client_faculty, base_test_data):
        div_id = base_test_data['div'].id

        # PDF report
        pdf_res = auth_client_faculty.get(f'/api/v1/reports/monthly/pdf/?division={div_id}&month=10&year=2026')
        assert pdf_res.status_code == status.HTTP_200_OK
        assert pdf_res['Content-Type'] == 'application/pdf'

        # CSV report
        csv_res = auth_client_faculty.get(f'/api/v1/reports/monthly/csv/?division={div_id}&month=10&year=2026')
        assert csv_res.status_code == status.HTTP_200_OK
        assert 'text/csv' in csv_res['Content-Type']

        # Deficiency CSV
        def_res = auth_client_faculty.get(f'/api/v1/reports/deficiency/csv/?division={div_id}')
        assert def_res.status_code == status.HTTP_200_OK
        assert 'text/csv' in def_res['Content-Type']


# ============================================================================
# 11. Audit Endpoints (/api/v1/audit/)
# ============================================================================
class TestAuditEndpoints:
    def test_audit_logs_rbac_and_immutability(self, auth_client_faculty, auth_client_admin, base_test_data):
        audit = base_test_data['audit']

        # Faculty -> 403 Forbidden
        fac_res = auth_client_faculty.get('/api/v1/audit/logs/')
        assert fac_res.status_code == status.HTTP_403_FORBIDDEN

        # Admin -> 200 OK
        adm_res = auth_client_admin.get('/api/v1/audit/logs/')
        assert adm_res.status_code == status.HTTP_200_OK
        assert 'results' in adm_res.json()

        # Read detail -> 200 OK
        det_res = auth_client_admin.get(f'/api/v1/audit/logs/{audit.id}/')
        assert det_res.status_code == status.HTTP_200_OK

        # Audit logs are ReadOnlyModelViewSet: POST -> 405 Method Not Allowed
        post_res = auth_client_admin.post('/api/v1/audit/logs/', {'action_type': 'TEST'}, format='json')
        assert post_res.status_code == status.HTTP_405_METHOD_NOT_ALLOWED


# ============================================================================
# 12. Notifications Endpoints (/api/v1/notifications/)
# ============================================================================
class TestNotificationsEndpoints:
    def test_notifications_rbac_and_processing(self, auth_client_faculty, auth_client_hod, auth_client_admin, base_test_data):
        # Faculty -> 403 Forbidden
        fac_res = auth_client_faculty.get('/api/v1/notifications/outbox/')
        assert fac_res.status_code == status.HTTP_403_FORBIDDEN

        # HOD -> 200 OK
        hod_res = auth_client_hod.get('/api/v1/notifications/outbox/')
        assert hod_res.status_code == status.HTTP_200_OK

        # Dead letter queue -> Admin only (Faculty/HOD 403, Admin 200)
        assert auth_client_faculty.get('/api/v1/notifications/outbox/dead_letter/').status_code == status.HTTP_403_FORBIDDEN
        assert auth_client_hod.get('/api/v1/notifications/outbox/dead_letter/').status_code == status.HTTP_403_FORBIDDEN
        dl_res = auth_client_admin.get('/api/v1/notifications/outbox/dead_letter/')
        assert dl_res.status_code == status.HTTP_200_OK

        # Process outbox (Admin only)
        fac_proc = auth_client_faculty.post('/api/v1/notifications/outbox/process/')
        assert fac_proc.status_code == status.HTTP_403_FORBIDDEN

        adm_proc = auth_client_admin.post('/api/v1/notifications/outbox/process/')
        assert adm_proc.status_code == status.HTTP_200_OK
        assert 'dispatched_count' in adm_proc.json()


# ============================================================================
# 13. Negative Cases, Method Rejection & Security Boundaries
# ============================================================================
class TestNegativeAndSecurityBoundaries:
    def test_anonymous_access_denied_across_protected_endpoints(self, api_client):
        """
        Verifies that all protected canonical domains strictly deny anonymous access with HTTP 401.
        """
        protected_endpoints = [
            '/api/v1/auth/me/',
            '/api/v1/academics/divisions/',
            '/api/v1/students/records/',
            '/api/v1/rooms/rooms/',
            '/api/v1/timetable/sessions/',
            '/api/v1/attendance/sessions/1/roster/',
            '/api/v1/corrections/requests/',
            '/api/v1/sync/attendance/',
            '/api/v1/audit/logs/',
            '/api/v1/notifications/outbox/',
        ]
        for url in protected_endpoints:
            res = api_client.get(url)
            assert res.status_code == status.HTTP_401_UNAUTHORIZED, f"Expected 401 on {url}, got {res.status_code}"

    def test_unsupported_http_methods_rejected_with_405(self, api_client, auth_client_admin, base_test_data):
        """
        Verifies that HTTP methods outside the resolved view definition return HTTP 405 Method Not Allowed.
        """
        # Health probe is GET only -> POST rejected
        res_health = api_client.post('/api/v1/health/', {'key': 'val'})
        assert res_health.status_code == status.HTTP_405_METHOD_NOT_ALLOWED

        # Audit logs are ReadOnlyModelViewSet -> POST, PUT, DELETE rejected
        res_audit = auth_client_admin.post('/api/v1/audit/logs/', {'action_type': 'TEST'})
        assert res_audit.status_code == status.HTTP_405_METHOD_NOT_ALLOWED

        audit_id = base_test_data['audit'].id
        res_audit_del = auth_client_admin.delete(f'/api/v1/audit/logs/{audit_id}/')
        assert res_audit_del.status_code == status.HTTP_405_METHOD_NOT_ALLOWED

        # Sync attendance is POST only -> GET rejected
        res_sync_get = auth_client_admin.get('/api/v1/sync/attendance/')
        assert res_sync_get.status_code == status.HTTP_405_METHOD_NOT_ALLOWED

    def test_malformed_and_missing_payloads_return_400(self, api_client, auth_client_faculty, base_test_data):
        """
        Verifies DRF schema validation rejects missing or invalid fields with HTTP 400 Bad Request.
        """
        # Empty OTP request payload
        otp_req = api_client.post('/api/v1/auth/otp/request/', {}, format='json')
        assert otp_req.status_code == status.HTTP_400_BAD_REQUEST

        # OTP verify missing otp field
        otp_ver = api_client.post('/api/v1/auth/otp/verify/', {'email': 'test@college.edu'}, format='json')
        assert otp_ver.status_code == status.HTTP_400_BAD_REQUEST

        session_id = base_test_data['session'].id

        # Cancel session missing reason field
        cancel_res = auth_client_faculty.post(f'/api/v1/timetable/sessions/{session_id}/cancel/', {}, format='json')
        assert cancel_res.status_code == status.HTTP_400_BAD_REQUEST

        # Attendance submit missing records field
        submit_res = auth_client_faculty.post(f'/api/v1/attendance/sessions/{session_id}/submit/', {}, format='json')
        assert submit_res.status_code == status.HTTP_400_BAD_REQUEST

    def test_user_filtering_cannot_bypass_rbac(self, auth_client_faculty, auth_client_hod, auth_client_admin):
        """
        Verifies that query parameter tampering (?role=FACULTY, ?role=ADMIN) on UserViewSet
        cannot bypass IsAdminRole permission enforcement.
        """
        # Faculty caller receives 403 regardless of query parameters
        assert auth_client_faculty.get('/api/v1/auth/users/?role=FACULTY').status_code == status.HTTP_403_FORBIDDEN
        assert auth_client_faculty.get('/api/v1/auth/users/?role=ADMIN').status_code == status.HTTP_403_FORBIDDEN
        assert auth_client_faculty.get('/api/v1/auth/users/?role=HOD').status_code == status.HTTP_403_FORBIDDEN

        # HOD caller receives 403 on UserViewSet
        assert auth_client_hod.get('/api/v1/auth/users/?role=FACULTY').status_code == status.HTTP_403_FORBIDDEN

        # Admin caller receives 200 with filtered results
        adm_fac = auth_client_admin.get('/api/v1/auth/users/?role=FACULTY')
        assert adm_fac.status_code == status.HTTP_200_OK
        for user in adm_fac.json()['results']:
            assert user['role'] == 'FACULTY'

        # Invalid role returns empty results without crashing or leaking
        adm_invalid = auth_client_admin.get('/api/v1/auth/users/?role=NONEXISTENT')
        assert adm_invalid.status_code == status.HTTP_200_OK
        assert adm_invalid.json()['count'] == 0

    def test_faculty_assignment_workload_rbac(self, auth_client_faculty, auth_client_hod, faculty_user, other_faculty_user, base_test_data, academic_setup):
        """
        Verifies that faculty can only read their assignments, whereas HOD can create assignments.
        """
        # Faculty can read assignments -> 200 OK
        fac_get = auth_client_faculty.get('/api/v1/faculty/assignments/')
        assert fac_get.status_code == status.HTTP_200_OK

        # Faculty cannot create assignments -> 403 Forbidden
        fac_post = auth_client_faculty.post('/api/v1/faculty/assignments/', {
            'faculty': faculty_user.id,
            'subject': base_test_data['sub'].id,
            'division': base_test_data['div'].id,
            'academic_year': academic_setup['academic_year'].id,
            'is_primary': True
        }, format='json')
        assert fac_post.status_code == status.HTTP_403_FORBIDDEN

        # HOD can create assignments -> 201 Created
        hod_post = auth_client_hod.post('/api/v1/faculty/assignments/', {
            'faculty': other_faculty_user.id,
            'subject': base_test_data['sub'].id,
            'division': base_test_data['div'].id,
            'academic_year': academic_setup['academic_year'].id,
            'is_primary': False
        }, format='json')
        assert hod_post.status_code == status.HTTP_201_CREATED


# ============================================================================
# 14. Detailed Operations & Sub-Action Coverage (ModelViewSet Full Lifecycle)
# ============================================================================
class TestDetailedOperationsLifecycle:
    def test_documentation_interactive_sandboxes(self, api_client):
        # Swagger UI -> 200
        docs_res = api_client.get('/api/v1/docs/')
        assert docs_res.status_code == status.HTTP_200_OK
        assert b'swagger-ui' in docs_res.content

        # ReDoc -> 200
        redoc_res = api_client.get('/api/v1/redoc/')
        assert redoc_res.status_code == status.HTTP_200_OK
        assert b'redoc' in redoc_res.content

    def test_users_full_crud_lifecycle(self, auth_client_admin, department):
        # POST create user -> 201
        create_res = auth_client_admin.post('/api/v1/auth/users/', {
            'email': 'new.faculty@college.edu',
            'full_name': 'New Faculty Member',
            'role': 'FACULTY',
            'department': department.id,
            'is_active': True
        }, format='json')
        assert create_res.status_code == status.HTTP_201_CREATED
        new_user_id = create_res.json()['id']

        # GET detail -> 200
        get_res = auth_client_admin.get(f'/api/v1/auth/users/{new_user_id}/')
        assert get_res.status_code == status.HTTP_200_OK
        assert get_res.json()['email'] == 'new.faculty@college.edu'

        # PATCH update user -> 200
        patch_res = auth_client_admin.patch(f'/api/v1/auth/users/{new_user_id}/', {
            'full_name': 'Updated Faculty Member'
        }, format='json')
        assert patch_res.status_code == status.HTTP_200_OK
        assert patch_res.json()['full_name'] == 'Updated Faculty Member'

        # DELETE user -> 200 safe deactivation (SEC-V-08)
        del_res = auth_client_admin.delete(f'/api/v1/auth/users/{new_user_id}/')
        assert del_res.status_code == status.HTTP_200_OK

    def test_students_records_crud_and_import_logs(self, auth_client_admin, base_test_data):
        div = base_test_data['div']

        # POST create student -> 201
        create_res = auth_client_admin.post('/api/v1/students/records/', {
            'prn': '23060361248888',
            'roll_number': 'IT-88',
            'full_name': 'Lifecycle Student',
            'official_email': 'lifecycle.student@college.edu',
            'division': div.id,
            'status': 'ACTIVE'
        }, format='json')
        assert create_res.status_code == status.HTTP_201_CREATED
        st_id = create_res.json()['id']

        # DELETE student -> 204
        del_res = auth_client_admin.delete(f'/api/v1/students/records/{st_id}/')
        assert del_res.status_code == status.HTTP_204_NO_CONTENT

        # GET import-logs list -> 200
        log_res = auth_client_admin.get('/api/v1/students/import-logs/')
        assert log_res.status_code == status.HTTP_200_OK
        assert 'results' in log_res.json()

    def test_timetable_and_rooms_lifecycle(self, auth_client_admin, auth_client_faculty, base_test_data, academic_setup, faculty_user):
        div = base_test_data['div']
        sub = base_test_data['sub']
        room = base_test_data['room']
        session = base_test_data['session']

        # Create temporary slot -> 201
        slot_res = auth_client_admin.post('/api/v1/timetable/slots/', {
            'academic_year': academic_setup['academic_year'].id,
            'division': div.id,
            'subject': sub.id,
            'faculty': faculty_user.id,
            'room': room.id,
            'day_of_week': 5,
            'start_time': '16:00:00',
            'end_time': '17:00:00',
            'session_type': 'THEORY',
        }, format='json')
        assert slot_res.status_code == status.HTTP_201_CREATED
        slot_id = slot_res.json()['id']

        # PATCH slot -> 200
        slot_patch = auth_client_admin.patch(f'/api/v1/timetable/slots/{slot_id}/', {
            'is_active': False
        }, format='json')
        assert slot_patch.status_code == status.HTTP_200_OK

        # DELETE slot -> 204
        slot_del = auth_client_admin.delete(f'/api/v1/timetable/slots/{slot_id}/')
        assert slot_del.status_code == status.HTTP_204_NO_CONTENT

        # GET session detail -> 200
        ses_det = auth_client_faculty.get(f'/api/v1/timetable/sessions/{session.id}/')
        assert ses_det.status_code == status.HTTP_200_OK
        assert ses_det.json()['id'] == session.id

        # GET session topic -> 405 Method Not Allowed (topic endpoint is POST only)
        topic_get = auth_client_faculty.get(f'/api/v1/timetable/sessions/{session.id}/topic/')
        assert topic_get.status_code == status.HTTP_405_METHOD_NOT_ALLOWED

        # POST session topic -> 200 OK
        topic_post = auth_client_faculty.post(f'/api/v1/timetable/sessions/{session.id}/topic/', {
            'structured_topic': 'Relational Calculus'
        }, format='json')
        assert topic_post.status_code == status.HTTP_200_OK
        assert topic_post.json()['success'] is True

        # PATCH room -> 200
        room_patch = auth_client_admin.patch(f'/api/v1/rooms/rooms/{room.id}/', {
            'capacity': 75
        }, format='json')
        assert room_patch.status_code == status.HTTP_200_OK
        assert room_patch.json()['capacity'] == 75

    def test_notification_states_and_outbox_detail(self, auth_client_hod, base_test_data):
        outbox = base_test_data['outbox']

        # GET outbox detail -> 200
        out_res = auth_client_hod.get(f'/api/v1/notifications/outbox/{outbox.id}/')
        assert out_res.status_code == status.HTTP_200_OK
        assert out_res.json()['id'] == outbox.id

        # GET notification states list -> 200
        st_res = auth_client_hod.get('/api/v1/notifications/states/')
        assert st_res.status_code == status.HTTP_200_OK
        assert 'results' in st_res.json()

    def test_academics_lifecycle_operations(self, auth_client_admin, base_test_data, academic_setup, department):
        div = base_test_data['div']
        sub = base_test_data['sub']

        # PATCH division -> 200
        div_patch = auth_client_admin.patch(f'/api/v1/academics/divisions/{div.id}/', {
            'name': 'Division A (Updated)'
        }, format='json')
        assert div_patch.status_code == status.HTTP_200_OK
        assert div_patch.json()['name'] == 'Division A (Updated)'

        # PATCH subject -> 200
        sub_patch = auth_client_admin.patch(f'/api/v1/academics/subjects/{sub.id}/', {
            'name': 'Database Systems Advanced'
        }, format='json')
        assert sub_patch.status_code == status.HTTP_200_OK
        assert sub_patch.json()['name'] == 'Database Systems Advanced'

        # GET detail on academics entities -> 200
        for entity_path, entity_obj in [
            ('departments', department),
            ('programs', academic_setup['program']),
            ('academic-years', academic_setup['academic_year']),
            ('semesters', academic_setup['semester']),
            ('divisions', div),
            ('subjects', sub),
        ]:
            res = auth_client_admin.get(f'/api/v1/academics/{entity_path}/{entity_obj.id}/')
            assert res.status_code == status.HTTP_200_OK
            assert res.json()['id'] == entity_obj.id


# ============================================================================
# 11. Master Data Integrity, Hardening and Complete Operation Closure
# ============================================================================
class TestMasterDataIntegrityAndHardening:
    def test_lecture_session_generic_updates_disabled_and_state_bypasses_blocked(self, auth_client_faculty, auth_client_admin, base_test_data):
        session = base_test_data['session']

        # 1. Generic PUT on session -> 405 Method Not Allowed (blocks state bypass)
        put_res = auth_client_admin.put(f'/api/v1/timetable/sessions/{session.id}/', {
            'session_date': '2026-10-25',
            'status': 'CONDUCTED'
        }, format='json')
        assert put_res.status_code == status.HTTP_405_METHOD_NOT_ALLOWED

        # 2. Generic PATCH on session -> 405 Method Not Allowed (blocks cancellation bypass)
        patch_res = auth_client_admin.patch(f'/api/v1/timetable/sessions/{session.id}/', {
            'status': 'CANCELLED'
        }, format='json')
        assert patch_res.status_code == status.HTTP_405_METHOD_NOT_ALLOWED

        # 3. Legitimate specialized actions remain fully operational
        topic_res = auth_client_faculty.post(f'/api/v1/timetable/sessions/{session.id}/topic/', {
            'structured_topic': 'State Transition Safety'
        }, format='json')
        assert topic_res.status_code == status.HTTP_200_OK

        # 4. Session Deletion Invariant Testing:
        # a) Faculty cannot delete any session -> 403 Forbidden
        del_fac = auth_client_faculty.delete(f'/api/v1/timetable/sessions/{session.id}/')
        assert del_fac.status_code == status.HTTP_403_FORBIDDEN

        # b) Admin cannot delete session with recorded attendance -> 409 Conflict
        del_adm_recorded = auth_client_admin.delete(f'/api/v1/timetable/sessions/{session.id}/')
        assert del_adm_recorded.status_code == status.HTTP_409_CONFLICT
        assert 'attendance records' in del_adm_recorded.json()['error']['message'].lower()

        # c) Admin cannot delete CANCELLED or COMPLETED sessions -> 409 Conflict
        from apps.timetable.models import LectureSession
        cancelled_sess = LectureSession.objects.create(
            division=base_test_data['div'],
            subject=base_test_data['sub'],
            faculty=session.faculty,
            room=base_test_data['room'],
            session_date='2026-11-20',
            start_time='09:00:00',
            end_time='10:00:00',
            status='CANCELLED'
        )
        del_cancelled = auth_client_admin.delete(f'/api/v1/timetable/sessions/{cancelled_sess.id}/')
        assert del_cancelled.status_code == status.HTTP_409_CONFLICT
        assert 'SESSION_DELETE_FORBIDDEN' in del_cancelled.json()['error']['code']

        # d) Clean, pre-attendance SCHEDULED session can be deleted by Admin -> 204 No Content + AuditEntry
        clean_sess = LectureSession.objects.create(
            division=base_test_data['div'],
            subject=base_test_data['sub'],
            faculty=session.faculty,
            room=base_test_data['room'],
            session_date='2026-11-22',
            start_time='11:00:00',
            end_time='12:00:00',
            status='SCHEDULED'
        )
        clean_sess_id = clean_sess.id
        del_clean = auth_client_admin.delete(f'/api/v1/timetable/sessions/{clean_sess_id}/')
        assert del_clean.status_code == status.HTTP_204_NO_CONTENT
        assert not LectureSession.objects.filter(id=clean_sess_id).exists()

        from apps.audit.models import AuditEntry
        assert AuditEntry.objects.filter(
            action_type='DELETE',
            entity_name='LectureSession',
            entity_id=str(clean_sess_id)
        ).exists()

    def test_master_data_destructive_delete_rejection_protects_historical_records(
        self, auth_client_admin, base_test_data, academic_setup, department
    ):
        div = base_test_data['div']
        sub = base_test_data['sub']
        room = base_test_data['room']
        st = base_test_data['student']
        prog = academic_setup['program']
        ay = academic_setup['academic_year']
        sem = academic_setup['semester']

        # 1. Attempt delete division with active students/slots/sessions -> 409 Conflict
        del_div = auth_client_admin.delete(f'/api/v1/academics/divisions/{div.id}/')
        assert del_div.status_code == status.HTTP_409_CONFLICT
        assert Division.objects.filter(id=div.id).exists()

        # 2. Attempt delete subject with active slots/sessions -> 409 Conflict
        del_sub = auth_client_admin.delete(f'/api/v1/academics/subjects/{sub.id}/')
        assert del_sub.status_code == status.HTTP_409_CONFLICT
        assert Subject.objects.filter(id=sub.id).exists()

        # 3. Attempt delete semester with active divisions -> 409 Conflict
        del_sem = auth_client_admin.delete(f'/api/v1/academics/semesters/{sem.id}/')
        assert del_sem.status_code == status.HTTP_409_CONFLICT
        assert Semester.objects.filter(id=sem.id).exists()

        # 4. Attempt delete academic year with active semesters -> 409 Conflict
        del_ay = auth_client_admin.delete(f'/api/v1/academics/academic-years/{ay.id}/')
        assert del_ay.status_code == status.HTTP_409_CONFLICT
        assert AcademicYear.objects.filter(id=ay.id).exists()

        # 5. Attempt delete program with active semesters -> 409 Conflict
        del_prog = auth_client_admin.delete(f'/api/v1/academics/programs/{prog.id}/')
        assert del_prog.status_code == status.HTTP_409_CONFLICT
        assert Program.objects.filter(id=prog.id).exists()

        # 6. Attempt delete department with active programs/subjects -> 409 Conflict
        del_dept = auth_client_admin.delete(f'/api/v1/academics/departments/{department.id}/')
        assert del_dept.status_code == status.HTTP_409_CONFLICT
        assert Department.objects.filter(id=department.id).exists()

        # 7. Attempt delete room with active slots/sessions -> 409 Conflict
        del_room = auth_client_admin.delete(f'/api/v1/rooms/rooms/{room.id}/')
        assert del_room.status_code == status.HTTP_409_CONFLICT
        assert Room.objects.filter(id=room.id).exists()

        # 8. Attempt delete student with active attendance records -> 409 Conflict
        del_st = auth_client_admin.delete(f'/api/v1/students/records/{st.id}/')
        assert del_st.status_code == status.HTTP_409_CONFLICT
        assert Student.objects.filter(id=st.id).exists()
        assert AttendanceRecord.objects.filter(student=st).exists()

    def test_all_remaining_crud_and_put_operations_verified(
        self, auth_client_admin, auth_client_faculty, auth_client_hod, base_test_data, academic_setup, department, other_faculty_user
    ):
        div = base_test_data['div']
        sub = base_test_data['sub']
        room = base_test_data['room']
        st = base_test_data['student']
        ay = academic_setup['academic_year']
        sem = academic_setup['semester']
        prog = academic_setup['program']
        assignment = base_test_data['assignment']
        corr = base_test_data['correction']
        slot = base_test_data['slot']

        # 1. POST academics/academic-years/ -> 201
        res = auth_client_admin.post('/api/v1/academics/academic-years/', {
            'name': '2027-2028',
            'start_date': '2027-07-01',
            'end_date': '2028-05-31',
            'is_current': False
        }, format='json')
        assert res.status_code == status.HTTP_201_CREATED
        new_ay_id = res.json()['id']

        # 2. PUT academics/academic-years/{id}/ -> 200
        res = auth_client_admin.put(f'/api/v1/academics/academic-years/{new_ay_id}/', {
            'name': '2027-2028 Revised',
            'start_date': '2027-07-01',
            'end_date': '2028-06-15',
            'is_current': False
        }, format='json')
        assert res.status_code == status.HTTP_200_OK
        assert res.json()['name'] == '2027-2028 Revised'

        # 3. PATCH academics/academic-years/{id}/ -> 200
        res = auth_client_admin.patch(f'/api/v1/academics/academic-years/{new_ay_id}/', {
            'is_current': False
        }, format='json')
        assert res.status_code == status.HTTP_200_OK

        # 4. PUT academics/departments/{id}/ -> 200
        res = auth_client_admin.put(f'/api/v1/academics/departments/{department.id}/', {
            'name': 'Information Technology Dept',
            'code': 'IT-UPDATED',
            'is_active': True
        }, format='json')
        assert res.status_code == status.HTTP_200_OK
        assert res.json()['code'] == 'IT-UPDATED'

        # 5. PATCH academics/departments/{id}/ -> 200
        res = auth_client_admin.patch(f'/api/v1/academics/departments/{department.id}/', {
            'name': 'Information Technology'
        }, format='json')
        assert res.status_code == status.HTTP_200_OK

        # 6. POST academics/programs/ -> 201
        res = auth_client_admin.post('/api/v1/academics/programs/', {
            'department': department.id,
            'name': 'M.Tech IT',
            'code': 'MTECH-IT',
            'is_active': True
        }, format='json')
        assert res.status_code == status.HTTP_201_CREATED
        new_prog_id = res.json()['id']

        # 7. PUT academics/programs/{id}/ -> 200
        res = auth_client_admin.put(f'/api/v1/academics/programs/{new_prog_id}/', {
            'department': department.id,
            'name': 'M.Tech Computer Technology',
            'code': 'MTECH-CT',
            'is_active': True
        }, format='json')
        assert res.status_code == status.HTTP_200_OK
        assert res.json()['code'] == 'MTECH-CT'

        # 8. PATCH academics/programs/{id}/ -> 200
        res = auth_client_admin.patch(f'/api/v1/academics/programs/{new_prog_id}/', {
            'name': 'M.Tech Information Technology'
        }, format='json')
        assert res.status_code == status.HTTP_200_OK

        # 9. POST academics/semesters/ -> 201
        res = auth_client_admin.post('/api/v1/academics/semesters/', {
            'program': prog.id,
            'academic_year': ay.id,
            'semester_number': 6,
            'term_type': 'EVEN',
            'is_current': False
        }, format='json')
        assert res.status_code == status.HTTP_201_CREATED
        new_sem_id = res.json()['id']

        # 10. PUT academics/semesters/{id}/ -> 200
        res = auth_client_admin.put(f'/api/v1/academics/semesters/{new_sem_id}/', {
            'program': prog.id,
            'academic_year': ay.id,
            'semester_number': 6,
            'term_type': 'EVEN',
            'is_current': False
        }, format='json')
        assert res.status_code == status.HTTP_200_OK

        # 11. PATCH academics/semesters/{id}/ -> 200
        res = auth_client_admin.patch(f'/api/v1/academics/semesters/{new_sem_id}/', {
            'is_current': False
        }, format='json')
        assert res.status_code == status.HTTP_200_OK

        # 12. PUT academics/divisions/{id}/ -> 200
        res = auth_client_admin.put(f'/api/v1/academics/divisions/{div.id}/', {
            'semester': sem.id,
            'name': 'Division A (Full Updated)'
        }, format='json')
        assert res.status_code == status.HTTP_200_OK
        assert res.json()['name'] == 'Division A (Full Updated)'

        # 13. POST academics/subjects/ -> 201
        res = auth_client_admin.post('/api/v1/academics/subjects/', {
            'department': department.id,
            'semester': sem.id,
            'name': 'Cloud Computing',
            'code': 'CS305',
            'subject_type': 'THEORY',
            'is_active': True
        }, format='json')
        assert res.status_code == status.HTTP_201_CREATED
        new_sub_id = res.json()['id']

        # 14. PUT academics/subjects/{id}/ -> 200
        res = auth_client_admin.put(f'/api/v1/academics/subjects/{new_sub_id}/', {
            'department': department.id,
            'semester': sem.id,
            'name': 'Cloud Computing Advanced',
            'code': 'CS305',
            'subject_type': 'THEORY',
            'is_active': True
        }, format='json')
        assert res.status_code == status.HTTP_200_OK
        assert res.json()['name'] == 'Cloud Computing Advanced'

        # 15. PUT auth/users/{id}/ -> 200 (Admin only, Faculty -> 403)
        user_to_update = other_faculty_user
        res = auth_client_faculty.put(f'/api/v1/auth/users/{user_to_update.id}/', {
            'email': user_to_update.email,
            'full_name': 'Hacked Name',
            'role': 'ADMIN'
        }, format='json')
        assert res.status_code == status.HTTP_403_FORBIDDEN

        res = auth_client_admin.put(f'/api/v1/auth/users/{user_to_update.id}/', {
            'email': user_to_update.email,
            'full_name': 'Other Faculty Updated',
            'role': 'FACULTY',
            'department': department.id
        }, format='json')
        assert res.status_code == status.HTTP_200_OK
        assert res.json()['full_name'] == 'Other Faculty Updated'

        # 16. GET corrections/requests/{id}/ -> 200
        res = auth_client_faculty.get(f'/api/v1/corrections/requests/{corr.id}/')
        assert res.status_code == status.HTTP_200_OK
        assert res.json()['id'] == corr.id

        # 17. GET faculty/assignments/{id}/ -> 200
        res = auth_client_faculty.get(f'/api/v1/faculty/assignments/{assignment.id}/')
        assert res.status_code == status.HTTP_200_OK
        assert res.json()['id'] == assignment.id

        # 18. PATCH faculty/assignments/{id}/ -> 200 (HOD allowed, Faculty -> 403)
        res = auth_client_faculty.patch(f'/api/v1/faculty/assignments/{assignment.id}/', {'is_primary': False}, format='json')
        assert res.status_code == status.HTTP_403_FORBIDDEN

        res = auth_client_hod.patch(f'/api/v1/faculty/assignments/{assignment.id}/', {'is_primary': False}, format='json')
        assert res.status_code == status.HTTP_200_OK
        assert res.json()['is_primary'] is False

        # 19. PUT faculty/assignments/{id}/ -> 200
        res = auth_client_hod.put(f'/api/v1/faculty/assignments/{assignment.id}/', {
            'faculty': base_test_data['session'].faculty.id,
            'subject': sub.id,
            'division': div.id,
            'academic_year': ay.id,
            'is_primary': True
        }, format='json')
        assert res.status_code == status.HTTP_200_OK

        # 20. DELETE faculty/assignments/{id}/ -> 204
        disp_assign = FacultyAssignment.objects.create(
            faculty=other_faculty_user,
            subject=sub,
            division=div,
            academic_year=ay,
            is_primary=False
        )
        res = auth_client_faculty.delete(f'/api/v1/faculty/assignments/{disp_assign.id}/')
        assert res.status_code == status.HTTP_403_FORBIDDEN
        res = auth_client_hod.delete(f'/api/v1/faculty/assignments/{disp_assign.id}/')
        assert res.status_code == status.HTTP_204_NO_CONTENT

        # 21. GET notifications/states/{id}/ -> 200
        from apps.notifications.models import NotificationState
        st_state = NotificationState.objects.create(
            student=st,
            subject=sub,
            is_currently_deficient=True,
            last_percentage=65.0
        )
        res = auth_client_hod.get(f'/api/v1/notifications/states/{st_state.id}/')
        assert res.status_code == status.HTTP_200_OK
        assert res.json()['id'] == st_state.id

        # 22. GET rooms/rooms/{id}/ and PUT rooms/rooms/{id}/ -> 200
        res = auth_client_faculty.get(f'/api/v1/rooms/rooms/{room.id}/')
        assert res.status_code == status.HTTP_200_OK
        assert res.json()['id'] == room.id

        res = auth_client_admin.put(f'/api/v1/rooms/rooms/{room.id}/', {
            'name': 'Room 204 Updated',
            'room_type': 'CLASSROOM',
            'capacity': 80,
            'is_active': True
        }, format='json')
        assert res.status_code == status.HTTP_200_OK
        assert res.json()['capacity'] == 80

        # 23. GET students/import-logs/{id}/ -> 200
        from apps.students.models import StudentImportLog
        imp_log = StudentImportLog.objects.create(
            uploaded_by=base_test_data['session'].faculty,
            file_name='test_import.csv',
            total_rows=10,
            imported_count=10,
            updated_count=0,
            error_count=0,
            error_details=[]
        )
        res = auth_client_admin.get(f'/api/v1/students/import-logs/{imp_log.id}/')
        assert res.status_code == status.HTTP_200_OK
        assert res.json()['id'] == imp_log.id

        # 24. PUT students/records/{id}/ -> 200 (Faculty -> 403)
        res = auth_client_faculty.put(f'/api/v1/students/records/{st.id}/', {
            'prn': st.prn,
            'roll_number': 'IT-01-PUT',
            'full_name': 'Student 1 PUT',
            'official_email': st.official_email,
            'division': div.id,
            'status': 'ACTIVE'
        }, format='json')
        assert res.status_code == status.HTTP_403_FORBIDDEN

        res = auth_client_admin.put(f'/api/v1/students/records/{st.id}/', {
            'prn': st.prn,
            'roll_number': 'IT-01-PUT',
            'full_name': 'Student 1 PUT',
            'official_email': st.official_email,
            'division': div.id,
            'status': 'ACTIVE'
        }, format='json')
        assert res.status_code == status.HTTP_200_OK
        assert res.json()['roll_number'] == 'IT-01-PUT'

        # 25. GET timetable/slots/{id}/ and PUT timetable/slots/{id}/ -> 200
        res = auth_client_faculty.get(f'/api/v1/timetable/slots/{slot.id}/')
        assert res.status_code == status.HTTP_200_OK
        assert res.json()['id'] == slot.id

        res = auth_client_admin.put(f'/api/v1/timetable/slots/{slot.id}/', {
            'academic_year': ay.id,
            'division': div.id,
            'subject': sub.id,
            'faculty': base_test_data['session'].faculty.id,
            'room': room.id,
            'day_of_week': 2,
            'start_time': '14:00:00',
            'end_time': '15:00:00',
            'session_type': 'THEORY',
            'is_active': True
        }, format='json')
        assert res.status_code == status.HTTP_200_OK
        assert res.json()['day_of_week'] == 2
