"""
Comprehensive Multi-Tenancy & Tenant Isolation Verification Tests.
Verifies:
1. Row-level tenant namespace isolation (unique_together scoped by institution).
2. Cross-tenant access denial (HTTP 403 Forbidden on foreign tenant resources).
3. Dynamic Public Branding endpoint (/api/v1/institutions/public/current/).
4. Platform Admin onboarding and multi-institution oversight.
"""
import pytest
from django.db import IntegrityError, transaction
from rest_framework.test import APIClient
from apps.institutions.models import Institution
from apps.accounts.models import User
from apps.academics.models import Department, AcademicYear, Semester, Division, Subject, Program
from apps.students.models import Student
from apps.timetable.models import TimetableSlot, LectureSession
from apps.rooms.models import Room


@pytest.fixture
def api_client():
    return APIClient()


@pytest.fixture
def institutions_setup(db):
    inst_a = Institution.objects.create(
        name='College Alpha',
        code='ALPHA',
        slug='alpha',
        status='ACTIVE',
        brand_color='#1E3A8A',
        statutory_attendance_threshold=75.0,
        faculty_correction_window_hours=24
    )
    inst_b = Institution.objects.create(
        name='College Beta',
        code='BETA',
        slug='beta',
        status='ACTIVE',
        brand_color='#059669',
        statutory_attendance_threshold=80.0,
        faculty_correction_window_hours=48
    )

    # Users
    user_alpha = User.objects.create_user(
        email='faculty@alpha.test',
        password='Password123!',
        role='FACULTY',
        full_name='Alpha Faculty',
        institution=inst_a
    )
    user_beta = User.objects.create_user(
        email='faculty@beta.test',
        password='Password123!',
        role='FACULTY',
        full_name='Beta Faculty',
        institution=inst_b
    )
    admin_alpha = User.objects.create_user(
        email='admin@alpha.test',
        password='Password123!',
        role='ADMIN',
        full_name='Alpha Admin',
        institution=inst_a
    )
    platform_admin = User.objects.create_user(
        email='platform@ams.test',
        password='Password123!',
        role='PLATFORM_ADMIN',
        full_name='Platform Admin',
        institution=None,
        is_staff=True,
        is_superuser=True
    )

    # Academics
    dept_a = Department.objects.create(institution=inst_a, name='Computer Engineering', code='CSE')
    dept_b = Department.objects.create(institution=inst_b, name='Computer Science', code='CSE')  # Same code!

    prog_a = Program.objects.create(department=dept_a, name='B.Tech Alpha CSE', code='A-CSE')
    prog_b = Program.objects.create(department=dept_b, name='B.Tech Beta CSE', code='B-CSE')

    ay_a = AcademicYear.objects.create(institution=inst_a, name='2026-2027', start_date='2026-07-01', end_date='2027-06-30')
    ay_b = AcademicYear.objects.create(institution=inst_b, name='2026-2027', start_date='2026-07-01', end_date='2027-06-30')

    sem_a = Semester.objects.create(program=prog_a, academic_year=ay_a, semester_number=1, term_type='ODD')
    sem_b = Semester.objects.create(program=prog_b, academic_year=ay_b, semester_number=1, term_type='ODD')

    div_a = Division.objects.create(semester=sem_a, name='Div-A')
    div_b = Division.objects.create(semester=sem_b, name='Div-A')

    sub_a = Subject.objects.create(institution=inst_a, department=dept_a, semester=sem_a, name='Data Structures', code='CS101')
    sub_b = Subject.objects.create(institution=inst_b, department=dept_b, semester=sem_b, name='Data Structures', code='CS101')

    # Students with identical PRN
    stud_a = Student.objects.create(institution=inst_a, division=div_a, prn='PRN001', roll_number='01', full_name='Alice Alpha', official_email='alice@alpha.test')
    stud_b = Student.objects.create(institution=inst_b, division=div_b, prn='PRN001', roll_number='01', full_name='Bob Beta', official_email='bob@beta.test')

    room_a = Room.objects.create(institution=inst_a, name='Room 101')
    room_b = Room.objects.create(institution=inst_b, name='Room 101')

    sess_a = LectureSession.objects.create(
        institution=inst_a,
        division=div_a,
        subject=sub_a,
        faculty=user_alpha,
        session_date='2026-10-26',
        start_time='10:00:00',
        end_time='11:00:00',
        room=room_a,
        status='SCHEDULED'
    )
    sess_b = LectureSession.objects.create(
        institution=inst_b,
        division=div_b,
        subject=sub_b,
        faculty=user_beta,
        session_date='2026-10-26',
        start_time='10:00:00',
        end_time='11:00:00',
        room=room_b,
        status='SCHEDULED'
    )

    return {
        'inst_a': inst_a,
        'inst_b': inst_b,
        'user_alpha': user_alpha,
        'user_beta': user_beta,
        'admin_alpha': admin_alpha,
        'platform_admin': platform_admin,
        'dept_a': dept_a,
        'dept_b': dept_b,
        'sub_a': sub_a,
        'sub_b': sub_b,
        'stud_a': stud_a,
        'stud_b': stud_b,
        'sess_a': sess_a,
        'sess_b': sess_b,
    }


@pytest.mark.django_db
def test_tenant_aware_uniqueness_and_isolation(institutions_setup):
    """Verifies duplicate codes exist in different institutions, but clash within the same institution."""
    data = institutions_setup
    inst_a = data['inst_a']

    # Identical code within the same institution must fail
    with pytest.raises(IntegrityError):
        with transaction.atomic():
            Department.objects.create(institution=inst_a, name='Another CSE', code='CSE')

    with pytest.raises(IntegrityError):
        with transaction.atomic():
            Student.objects.create(institution=inst_a, division=data['sess_a'].division, prn='PRN001', roll_number='99', full_name='Clash Student', official_email='clash@alpha.test')


@pytest.mark.django_db
def test_cross_tenant_session_roster_access_denied(api_client, institutions_setup):
    """Verifies that user from College Beta cannot access session roster of College Alpha."""
    data = institutions_setup
    api_client.force_authenticate(user=data['user_beta'])

    # User Beta attempts to access Session Alpha's roster
    url = f"/api/v1/attendance/sessions/{data['sess_a'].id}/roster/"
    response = api_client.get(url)

    assert response.status_code == 403
    assert response.data.get('error', {}).get('code') == 'PERMISSION_DENIED'


@pytest.mark.django_db
def test_public_institution_branding_endpoint(api_client, institutions_setup):
    """Verifies that public dynamic branding returns the correct institution configuration."""
    data = institutions_setup

    # Default fallback
    response = api_client.get('/api/v1/institutions/public/current/')
    assert response.status_code == 200

    # Explicit context header for Beta
    response_beta = api_client.get('/api/v1/institutions/public/current/', HTTP_X_INSTITUTION_CONTEXT='BETA')
    assert response_beta.status_code == 200
    assert response_beta.data['code'] == 'BETA'
    assert response_beta.data['brand_color'] == '#059669'
    assert float(response_beta.data['statutory_attendance_threshold']) == 80.0


@pytest.mark.django_db
def test_platform_admin_institution_onboarding(api_client, institutions_setup):
    """Verifies that platform administrator can onboard a new institution end-to-end."""
    data = institutions_setup
    api_client.force_authenticate(user=data['platform_admin'])

    onboard_payload = {
        'code': 'IITK',
        'slug': 'iitk',
        'name': 'Indian Institute of Technology, Kolhapur',
        'contact_email': 'admin@iitk.ams.test',
        'contact_phone': '+91 231 2555555',
        'address': 'Campus Road, Kolhapur',
        'website': 'https://www.iitk.ams.test',
        'brand_color': '#7C3AED',
        'statutory_attendance_threshold': 85.0,
        'faculty_correction_window_hours': 12,
        'admin_email': 'admin@iitk.ams.test',
        'admin_full_name': 'IITK Administrator',
        'departments': [
            {'name': 'Computer Science and Artificial Intelligence', 'code': 'CSAI'}
        ],
        'academic_year_name': '2026-2027'
    }

    response = api_client.post('/api/v1/institutions/onboard/', onboard_payload, format='json')
    assert response.status_code == 201
    assert response.data['success'] is True
    assert response.data['institution']['code'] == 'IITK'
    assert response.data['admin_account']['email'] == 'admin@iitk.ams.test'

    # Verify database persistence
    new_inst = Institution.objects.filter(code='IITK').first()
    assert new_inst is not None
    assert Department.objects.filter(institution=new_inst, code='CSAI').exists()
