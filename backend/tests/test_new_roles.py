import pytest
from datetime import date, time, timedelta
from django.utils import timezone
from apps.accounts.models import User
from apps.timetable.models import LectureSession
from apps.audit.models import AuditEntry

@pytest.mark.django_db
def test_user_model_new_roles():
    """Verify User model supports PRINCIPAL and INSTITUTE_OFFICE roles and helper properties."""
    principal = User.objects.create_user(
        email="principal@college.edu",
        full_name="Dr. Principal",
        role="PRINCIPAL"
    )
    assert principal.role == "PRINCIPAL"
    assert principal.is_principal is True
    assert principal.is_office is False
    assert principal.is_faculty is False
    assert principal.is_hod is False

    office = User.objects.create_user(
        email="office@college.edu",
        full_name="Office Executive",
        role="INSTITUTE_OFFICE"
    )
    assert office.role == "INSTITUTE_OFFICE"
    assert office.is_office is True
    assert office.is_principal is False
    assert office.is_faculty is False

@pytest.mark.django_db
def test_institution_summary_rbac(api_client, auth_client_faculty, auth_client_principal, auth_client_office, auth_client_admin, academic_setup):
    """Test RBAC access control on /api/v1/reports/institution-summary/."""
    url = '/api/v1/reports/institution-summary/'

    # 1. Unauthenticated gets 401
    resp_unauth = api_client.get(url)
    assert resp_unauth.status_code == 401

    # 2. Faculty gets 403
    resp_fac = auth_client_faculty.get(url)
    assert resp_fac.status_code == 403

    # 3. Principal gets 200 with full structure
    resp_prin = auth_client_principal.get(url)
    assert resp_prin.status_code == 200
    assert resp_prin.data['success'] is True
    assert 'metrics' in resp_prin.data
    assert 'departments' in resp_prin.data
    assert 'defaulters' in resp_prin.data
    assert 'recent_activity' in resp_prin.data
    assert resp_prin.data['metrics']['total_students'] >= 4

    # 4. Office gets 200
    resp_off = auth_client_office.get(url)
    assert resp_off.status_code == 200

    # 5. Admin gets 200
    resp_adm = auth_client_admin.get(url)
    assert resp_adm.status_code == 200

@pytest.mark.django_db
def test_incomplete_sessions_and_reminder(auth_client_faculty, auth_client_office, auth_client_principal, academic_setup, faculty_user):
    """Test /api/v1/reports/incomplete-sessions/ and reminder workflow."""
    past_date = timezone.now().date() - timedelta(days=2)
    session = LectureSession.objects.create(
        division=academic_setup['division'],
        subject=academic_setup['subject_theory'],
        faculty=faculty_user,
        room=academic_setup['room_class'],
        session_date=past_date,
        start_time=time(10, 0),
        end_time=time(11, 0),
        session_type='THEORY',
        status='SCHEDULED'
    )

    url_list = '/api/v1/reports/incomplete-sessions/'

    # Faculty is forbidden
    assert auth_client_faculty.get(url_list).status_code == 403

    # Institute Office can inspect incomplete sessions
    resp = auth_client_office.get(url_list)
    assert resp.status_code == 200
    assert resp.data['success'] is True
    assert resp.data['total_incomplete'] >= 1
    session_item = next(s for s in resp.data['sessions'] if s['id'] == session.id)
    assert session_item['days_overdue'] == 2
    assert session_item['faculty_name'] == faculty_user.full_name

    # Send reminder
    url_remind = f'/api/v1/reports/incomplete-sessions/{session.id}/remind/'
    assert auth_client_faculty.post(url_remind).status_code == 403

    resp_remind = auth_client_office.post(url_remind)
    assert resp_remind.status_code == 200
    assert resp_remind.data['success'] is True
    assert "reminder sent" in resp_remind.data['message'].lower()

    # Verify immutable audit log created
    audit = AuditEntry.objects.filter(entity_name='LectureSession', entity_id=str(session.id), action_type='NOTIFY').first()
    assert audit is not None
    assert audit.actor.role == 'INSTITUTE_OFFICE'

@pytest.mark.django_db
def test_student_directory_access_for_office(auth_client_office, auth_client_faculty, academic_setup):
    """Institute Office can search & view students with full administrative details (PRN)."""
    resp = auth_client_office.get('/api/v1/students/records/')
    assert resp.status_code == 200
    results = resp.data['results'] if 'results' in resp.data else resp.data
    assert len(results) >= 4
    # Office has access to full PRN, not just last 4
    assert 'prn' in results[0]

    # Office cannot delete students (Admin only)
    st_id = results[0]['id']
    del_resp = auth_client_office.delete(f'/api/v1/students/records/{st_id}/')
    assert del_resp.status_code == 403

@pytest.mark.django_db
def test_audit_log_access_for_principal_and_office(auth_client_principal, auth_client_office, auth_client_faculty):
    """Principal can view audit logs, but faculty and Institute Office cannot (INST-11)."""
    url = '/api/v1/audit/logs/'
    assert auth_client_faculty.get(url).status_code == 403
    assert auth_client_principal.get(url).status_code == 200
    assert auth_client_office.get(url).status_code == 403

@pytest.mark.django_db
def test_timetable_and_space_allocation_inspection(auth_client_office, auth_client_principal, academic_setup):
    """Principal and Office can inspect timetable slots and lecture sessions across the institution."""
    resp_slots = auth_client_office.get('/api/v1/timetable/slots/')
    assert resp_slots.status_code == 200

    resp_sess = auth_client_principal.get('/api/v1/timetable/sessions/')
    assert resp_sess.status_code == 200
