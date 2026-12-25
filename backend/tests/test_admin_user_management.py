"""Admin > Users & RBAC Roles, and Admin > Academic Structure."""
import pytest
from rest_framework.test import APIClient

from apps.accounts.models import User
from apps.audit.models import AuditEntry
from apps.institutions.models import Institution


@pytest.fixture
def admin_client(admin_user):
    client = APIClient()
    client.force_authenticate(admin_user)
    return client


def _role(client, user, role):
    return client.post(f'/api/v1/operations/users/{user.id}/role/', {'role': role, 'reason': 'Staff change'}, format='json')


def test_admin_lists_users_with_the_fields_the_page_shows(admin_client, faculty_user):
    response = admin_client.get('/api/v1/operations/users/?search=faculty')
    assert response.status_code == 200
    row = next(u for u in response.data['results'] if u['id'] == faculty_user.id)
    assert row['full_name'] == faculty_user.full_name
    assert row['department']['code'] == faculty_user.department.code


def test_admin_changes_role_and_status_with_audit(admin_client, faculty_user):
    assert _role(admin_client, faculty_user, 'HOD').status_code == 200
    response = admin_client.post(f'/api/v1/operations/users/{faculty_user.id}/status/', {'is_active': False, 'reason': 'Left'}, format='json')
    assert response.status_code == 200
    faculty_user.refresh_from_db()
    assert (faculty_user.role, faculty_user.is_active) == ('HOD', False)
    assert AuditEntry.objects.filter(entity_name='User', entity_id=str(faculty_user.id)).count() == 2


def test_admin_cannot_escalate_privileges(admin_client, admin_user, faculty_user):
    assert _role(admin_client, faculty_user, 'PLATFORM_ADMIN').status_code == 403
    assert _role(admin_client, admin_user, 'PLATFORM_ADMIN').status_code == 403
    faculty_user.refresh_from_db()
    admin_user.refresh_from_db()
    assert (faculty_user.role, admin_user.role) == ('FACULTY', 'ADMIN')


def test_admin_cannot_manage_users_outside_the_institution(admin_client):
    other = Institution.objects.create(name='Other', slug='other', code='OTHER', status='ACTIVE')
    foreign = User.objects.create_user(email='f@other.test', full_name='Foreign', role='FACULTY', institution=other)
    unassigned = User.objects.create_user(email='n@other.test', full_name='None', role='FACULTY')
    platform = User.objects.create_user(email='p@other.test', full_name='Platform', role='PLATFORM_ADMIN')
    for user in (foreign, unassigned, platform):
        assert _role(admin_client, user, 'HOD').status_code == 403


def test_academic_config_is_limited_to_own_institution(admin_client, academic_setup):
    from apps.academics.models import Department
    other = Institution.objects.create(name='Other', slug='other', code='OTHER', status='ACTIVE')
    Department.objects.create(name='Foreign Dept', code='FRN', institution=other)
    response = admin_client.get('/api/v1/operations/academic-config/')
    assert response.status_code == 200
    data = response.data['data']
    assert data['divisions'] and data['subjects'] and data['academic_years']
    assert 'FRN' not in [d['code'] for d in data['departments']]


def test_academic_structure_forms_match_the_api(admin_client, admin_user, faculty_user, academic_setup):
    """Sends exactly what AcademicConfiguration.tsx sends."""
    slot = admin_client.post('/api/v1/academics/time-slots/', {
        'label': 'Period 1', 'slot_number': 1, 'start_time': '09:15:00', 'end_time': '10:15:00'}, format='json')
    assert slot.status_code == 201, slot.data
    adviser = admin_client.post('/api/v1/academics/faculty-advisers/', {
        'faculty': faculty_user.id, 'division': academic_setup['division'].id,
        'effective_from': '2026-07-01', 'effective_to': '2027-05-31', 'is_active': True}, format='json')
    assert adviser.status_code == 201, adviser.data
    config = admin_client.get('/api/v1/operations/academic-config/').data['data']
    assert config['divisions'][0]['department'] in [d['id'] for d in config['departments']]
