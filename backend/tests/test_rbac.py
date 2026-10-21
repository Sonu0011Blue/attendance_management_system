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
