"""
Automated Test Suite for Reliability, Error Reporting & Fail-Safe Framework (RELIAB-VERIFY-01).

Validates:
1. Request correlation ID propagation and sensitive data redaction.
2. Unified error envelope and incident ID generation.
3. Database lock contention handling (503 retryable response).
4. Circuit breaker states (CLOSED -> OPEN -> HALF_OPEN -> CLOSED).
5. Downstream isolation (email failure does not roll back attendance transaction).
6. Attendance submission reconciliation endpoint.
7. System Incident recording, admin RBAC, and triage resolution.
8. Liveness and Readiness health probes.
"""
import pytest
import sqlite3
from unittest.mock import patch, MagicMock
from django.utils import timezone
from django.urls import reverse
from rest_framework import status, permissions
from rest_framework.test import APIClient
from rest_framework.views import APIView
from rest_framework.response import Response

from apps.accounts.models import User
from apps.institutions.models import Institution
from apps.academics.models import Department, Program, AcademicYear, Semester, Division, Subject
from apps.rooms.models import Room
from apps.timetable.models import LectureSession
from apps.students.models import Student
from apps.attendance.models import AttendanceRecord, AttendanceSessionState
from apps.common.circuit_breaker import CircuitBreaker, CircuitOpenException, get_circuit_breaker
from apps.common.logging_middleware import redact_sensitive_dict
from apps.common.exceptions import is_database_locked_error, generate_incident_id
from apps.operations.models import SystemIncident
from apps.operations.services.incidents import record_system_incident, list_system_incidents


@pytest.fixture
def institution(db):
    inst, _ = Institution.objects.get_or_create(
        slug="gcoek-reliab",
        defaults={"name": "GCOEK Kolhapur", "code": "GCOEK-R"}
    )
    return inst


@pytest.fixture
def admin_user(db, institution):
    user, _ = User.objects.get_or_create(
        email="admin_reliab@gcoek.ac.in",
        defaults={
            "full_name": "Admin Reliab",
            "role": "ADMIN",
            "institution": institution,
        }
    )
    user.set_password("ValidPassword123!")
    user.save()
    return user


@pytest.fixture
def faculty_user(db, institution):
    user, _ = User.objects.get_or_create(
        email="faculty_reliab@gcoek.ac.in",
        defaults={
            "full_name": "Faculty Reliab",
            "role": "FACULTY",
            "institution": institution,
        }
    )
    user.set_password("ValidPassword123!")
    user.save()
    return user


@pytest.fixture
def academic_setup(db, institution, faculty_user):
    dept, _ = Department.objects.get_or_create(
        institution=institution,
        code="CSER",
        defaults={"name": "Computer Science Reliability"}
    )
    prog, _ = Program.objects.get_or_create(
        department=dept,
        code="BTCSE-R",
        defaults={"name": "B.Tech CSE Reliability"}
    )
    ay, _ = AcademicYear.objects.get_or_create(
        institution=institution,
        name="2026-2027-R",
        defaults={"start_date": "2026-07-01", "end_date": "2027-05-31", "is_current": True}
    )
    sem, _ = Semester.objects.get_or_create(program=prog, academic_year=ay, semester_number=5)
    div, _ = Division.objects.get_or_create(semester=sem, name="Div R")
    sub, _ = Subject.objects.get_or_create(
        semester=sem,
        code="CS501R",
        defaults={"name": "Operating Systems R", "department": dept, "institution": institution}
    )

    student1, _ = Student.objects.get_or_create(institution=institution, prn="REL-01", defaults={"division": div, "roll_number": "CSER01", "full_name": "Aarav Sharma", "official_email": "rel01@gcoek.edu", "status": "ACTIVE"})
    student2, _ = Student.objects.get_or_create(institution=institution, prn="REL-02", defaults={"division": div, "roll_number": "CSER02", "full_name": "Bhavna Patil", "official_email": "rel02@gcoek.edu", "status": "ACTIVE"})

    room, _ = Room.objects.get_or_create(
        institution=institution,
        name="LH101R",
        defaults={"capacity": 60}
    )

    session = LectureSession.objects.create(
        institution=institution,
        division=div,
        subject=sub,
        faculty=faculty_user,
        room=room,
        session_date=timezone.now().date(),
        start_time="09:00:00",
        end_time="10:00:00",
        status="SCHEDULED"
    )

    return {
        'dept': dept,
        'prog': prog,
        'ay': ay,
        'sem': sem,
        'div': div,
        'sub': sub,
        'session': session,
        'students': [student1, student2],
    }


# ==============================================================================
# 1. Request Correlation & Sensitive Data Redaction
# ==============================================================================
@pytest.mark.django_db
def test_request_correlation_header_propagation():
    client = APIClient()
    custom_corr_id = "test-corr-uuid-12345"
    response = client.get('/api/v1/health/', HTTP_X_CORRELATION_ID=custom_corr_id)
    assert response.status_code == 200
    assert response.headers.get('X-Correlation-ID') == custom_corr_id


@pytest.mark.django_db
def test_sensitive_data_redaction():
    raw_payload = {
        'username': 'faculty_user',
        'password': 'SuperSecretPassword!',
        'auth_token': 'eyJh...token',
        'otp': '123456',
        'student_prn': 'PRN-2026-0001',
        'nested': {
            'cookie': 'session=abc',
            'public_field': 'visible_data'
        }
    }
    redacted = redact_sensitive_dict(raw_payload)
    assert redacted['username'] == 'faculty_user'
    assert redacted['password'] == '[REDACTED]'
    assert redacted['auth_token'] == '[REDACTED]'
    assert redacted['otp'] == '[REDACTED]'
    assert redacted['student_prn'] == '[REDACTED]'
    assert redacted['nested']['cookie'] == '[REDACTED]'
    assert redacted['nested']['public_field'] == 'visible_data'


# ==============================================================================
# 2. Unified Error Envelope & Incident Generation
# ==============================================================================
@pytest.mark.django_db
def test_404_error_envelope():
    client = APIClient()
    res = client.get('/api/v1/non_existent_route_404/')
    assert res.status_code == 404
    data = res.json()
    assert data['success'] is False
    assert 'error' in data
    assert data['error']['code'] == 'NOT_FOUND'
    assert data['error']['retryable'] is False
    assert 'timestamp' in data


@pytest.mark.django_db
def test_500_generates_incident_id_and_header():
    client = APIClient()

    class CrashingView(APIView):
        permission_classes = [permissions.AllowAny]

        def get(self, request):
            raise RuntimeError("Simulated crash in test endpoint")

    from django.urls import path
    from config.urls import urlpatterns
    test_pattern = path('api/v1/test-crash/', CrashingView.as_view())
    urlpatterns.insert(0, test_pattern)

    try:
        res = client.get('/api/v1/test-crash/')
        assert res.status_code == 500
        data = res.json()
        assert data['success'] is False
        assert data['error']['code'] == 'INTERNAL_SERVER_ERROR'
        assert data['error']['retryable'] is False
        assert data['error']['incident_id'] is not None
        assert data['error']['incident_id'].startswith('INC-')
        assert res.headers.get('X-Incident-ID') == data['error']['incident_id']
    finally:
        urlpatterns.remove(test_pattern)


# ==============================================================================
# 3. Database Lock Handling
# ==============================================================================
def test_database_locked_detection():
    lock_exc = sqlite3.OperationalError("database is locked")
    assert is_database_locked_error(lock_exc) is True

    normal_exc = sqlite3.OperationalError("no such table: foo")
    assert is_database_locked_error(normal_exc) is False


@pytest.mark.django_db
def test_database_locked_returns_503_retryable():
    client = APIClient()

    class LockedDbView(APIView):
        permission_classes = [permissions.AllowAny]

        def get(self, request):
            raise sqlite3.OperationalError("database is locked")

    from django.urls import path
    from config.urls import urlpatterns
    test_pattern = path('api/v1/test-db-lock/', LockedDbView.as_view())
    urlpatterns.insert(0, test_pattern)

    try:
        res = client.get('/api/v1/test-db-lock/')
        assert res.status_code == 503
        data = res.json()
        assert data['success'] is False
        assert data['error']['code'] == 'DATABASE_LOCKED'
        assert data['error']['retryable'] is True
        assert 'busy' in data['error']['message'].lower()
        assert data['error']['incident_id'] is not None
    finally:
        urlpatterns.remove(test_pattern)


# ==============================================================================
# 4. Circuit Breaker Behavior
# ==============================================================================
def test_circuit_breaker_lifecycle():
    cb = CircuitBreaker("test_service", failure_threshold=2, recovery_timeout=0.1)
    assert cb.state == "CLOSED"
    assert cb.can_execute() is True

    # First failure -> still CLOSED
    cb.record_failure(ValueError("Fail 1"))
    assert cb.state == "CLOSED"

    # Second failure -> trips to OPEN
    cb.record_failure(ValueError("Fail 2"))
    assert cb.state == "OPEN"
    assert cb.can_execute() is False

    # Wait for cooldown to test HALF_OPEN
    import time
    time.sleep(0.15)
    assert cb.state == "HALF_OPEN"
    assert cb.can_execute() is True

    # Successful call resets to CLOSED
    cb.record_success()
    assert cb.state == "CLOSED"


# ==============================================================================
# 5. Downstream Email Outage Isolation
# ==============================================================================
@pytest.mark.django_db
def test_email_outage_does_not_rollback_attendance(academic_setup, faculty_user):
    client = APIClient()
    client.force_authenticate(user=faculty_user)

    session = academic_setup['session']
    students = academic_setup['students']

    # Simulate email provider throwing an exception or circuit breaking
    with patch('apps.notifications.services.SMTPEmailProvider.send_email', side_effect=Exception("SMTP Connection Refused")):
        url = f"/api/v1/attendance/sessions/{session.id}/submit/"
        payload = {
            'records': [
                {'student_id': students[0].id, 'status': 'PRESENT'},
                {'student_id': students[1].id, 'status': 'PRESENT'},
            ],
            'mode': 'MODE_1_ALL_PRESENT',
            'finalize': True,
        }
        res = client.post(url, data=payload, format='json')
        assert res.status_code == 200
        assert res.json()['success'] is True

        # Verify attendance records exist in the database
        records_count = AttendanceRecord.objects.filter(session=session).count()
        assert records_count == 2
        state = AttendanceSessionState.objects.get(session=session)
        assert state.status == 'FINALIZED'


# ==============================================================================
# 6. Attendance Reconciliation Endpoint
# ==============================================================================
@pytest.mark.django_db
def test_attendance_reconcile_endpoint(academic_setup, faculty_user):
    client = APIClient()
    client.force_authenticate(user=faculty_user)

    session = academic_setup['session']
    students = academic_setup['students']

    # Submit attendance
    AttendanceRecord.objects.create(session=session, student=students[0], status='PRESENT', marked_by=faculty_user)
    AttendanceRecord.objects.create(session=session, student=students[1], status='ABSENT', marked_by=faculty_user)
    AttendanceSessionState.objects.create(session=session, status='FINALIZED', finalized_by=faculty_user, finalized_at=timezone.now())

    reconcile_url = f"/api/v1/attendance/sessions/{session.id}/reconcile/"
    res = client.get(reconcile_url)
    assert res.status_code == 200
    data = res.json()
    assert data['success'] is True
    assert data['session_id'] == session.id
    assert data['status'] == 'FINALIZED'
    assert data['is_finalized'] is True
    assert data['recorded_count'] == 2
    assert data['present_count'] == 1
    assert data['absent_count'] == 1
    assert data['unmarked_count'] == 0


# ==============================================================================
# 7. System Incident Tracking & Admin RBAC
# ==============================================================================
@pytest.mark.django_db
def test_system_incident_recording_and_triage(admin_user, faculty_user):
    incident_code = generate_incident_id()
    record = record_system_incident(
        incident_id=incident_code,
        error_code='GATEWAY_TIMEOUT',
        summary='External webhook timed out after 30s',
        sanitized_message='Timeout connecting to upstream host',
        severity='HIGH',
        component='INTEGRATION'
    )
    assert record['incident_id'] == incident_code

    # Faculty cannot list incidents (RBAC protection)
    faculty_client = APIClient()
    faculty_client.force_authenticate(user=faculty_user)
    res_fac = faculty_client.get('/api/v1/operations/incidents/')
    assert res_fac.status_code == 403

    # Admin can list incidents
    admin_client = APIClient()
    admin_client.force_authenticate(user=admin_user)
    res_adm = admin_client.get('/api/v1/operations/incidents/')
    assert res_adm.status_code == 200
    incidents = res_adm.json()['incidents']
    assert any(inc['incident_id'] == incident_code for inc in incidents)

    # Admin can resolve incident
    patch_url = f"/api/v1/operations/incidents/{incident_code}/"
    res_patch = admin_client.patch(patch_url, data={'status': 'RESOLVED', 'notes': 'Upstream link restored'}, format='json')
    assert res_patch.status_code == 200
    assert res_patch.json()['incident']['status'] == 'RESOLVED'


# ==============================================================================
# 8. Health and Readiness Probes
# ==============================================================================
@pytest.mark.django_db
def test_liveness_and_readiness_probes():
    client = APIClient()

    # Liveness probe
    live_res = client.get('/api/v1/health/live/')
    assert live_res.status_code == 200
    assert live_res.json()['status'] == 'healthy'

    # Readiness probe
    ready_res = client.get('/api/v1/health/ready/')
    assert ready_res.status_code == 200
    data = ready_res.json()
    assert data['status'] in ('ready', 'degraded')
    assert data['database']['connected'] is True
    assert 'circuit_breakers' in data
    assert 'disk' in data
