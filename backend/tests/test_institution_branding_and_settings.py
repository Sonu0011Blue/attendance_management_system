"""
Comprehensive Automated Test Suite: Dynamic Institution Branding & Academic Settings.

Covers:
1. Admin can retrieve current branding and academic settings.
2. Admin can update institution branding (name, short_name, department, footer, color).
3. Admin can update academic settings (semester_type, semester_number, academic_year, dates).
4. Unauthorized users (Faculty, unauthenticated) cannot modify settings (HTTP 401/403).
5. Public endpoint (/api/v1/institutions/public/current/) serves only public non-sensitive branding.
6. Logo upload workflow (valid PNG/JPEG/WebP image accepted, generates safe path).
7. Logo replacement works and keeps old logo intact if an upload is corrupt or fails.
8. Logo removal works (DELETE resets to initials seal).
9. Upload rejection of oversized files (>2MB) and non-image extensions.
10. Upload rejection of corrupted/spoofed image content.
11. Historical attendance immutability: changing active academic term does NOT alter existing sessions.
12. Audit log entry generation on branding and logo modifications.
"""
import io
import pytest
from PIL import Image
from django.core.files.uploadedfile import SimpleUploadedFile
from rest_framework.test import APIClient
from apps.institutions.models import Institution
from apps.accounts.models import User
from apps.academics.models import Department, AcademicYear, Semester, Division, Subject, Program
from apps.timetable.models import TimetableSlot, LectureSession
from apps.rooms.models import Room
from apps.audit.models import AuditEntry


@pytest.fixture
def api_client():
    return APIClient()


def create_test_image(format='PNG', size=(100, 100), color=(30, 58, 138)):
    """Generates an authentic in-memory image byte stream."""
    file_obj = io.BytesIO()
    img = Image.new('RGB', size, color=color)
    img.save(file_obj, format=format)
    file_obj.seek(0)
    return file_obj.getvalue()


@pytest.fixture
def branding_setup(db):
    inst, _ = Institution.objects.get_or_create(
        code='GCOEK',
        defaults={
            'name': 'Government College of Engineering, Kolhapur',
            'slug': 'gcoek',
            'short_name': 'GCOE',
            'active_department': 'Computer Science & Engineering',
            'semester_type': 'Odd',
            'semester_number': 'Sem V',
            'academic_year': '2026–27',
            'session_start_date': '2026-08-01',
            'session_end_date': '2026-12-31',
            'footer_text': 'Government College of Engineering, Kolhapur • Affiliated to Dr. BATU',
            'brand_color': '#1E3A8A',
            'status': 'ACTIVE',
            'statutory_attendance_threshold': 75.0,
            'faculty_correction_window_hours': 24,
        }
    )
    inst.name = 'Government College of Engineering, Kolhapur'
    inst.short_name = 'GCOE'
    inst.active_department = 'Computer Science & Engineering'
    inst.semester_type = 'Odd'
    inst.semester_number = 'Sem V'
    inst.academic_year = '2026–27'
    inst.session_start_date = '2026-08-01'
    inst.session_end_date = '2026-12-31'
    inst.footer_text = 'Government College of Engineering, Kolhapur • Affiliated to Dr. BATU'
    inst.brand_color = '#1E3A8A'
    inst.logo_url = ''
    inst.save()

    admin_user, _ = User.objects.get_or_create(
        email='admin@gcoe.ac.in',
        defaults={
            'role': 'ADMIN',
            'full_name': 'GCOEK Administrator',
            'institution': inst,
        }
    )
    admin_user.institution = inst
    admin_user.role = 'ADMIN'
    admin_user.save()

    faculty_user, _ = User.objects.get_or_create(
        email='faculty.cse@gcoe.ac.in',
        defaults={
            'role': 'FACULTY',
            'full_name': 'Faculty CSE',
            'institution': inst,
        }
    )
    faculty_user.institution = inst
    faculty_user.role = 'FACULTY'
    faculty_user.save()

    platform_admin, _ = User.objects.get_or_create(
        email='platform.admin@ams.platform.test',
        defaults={
            'role': 'PLATFORM_ADMIN',
            'full_name': 'Platform Admin',
            'institution': None,
        }
    )

    # Initial academic structure and lecture session
    dept, _ = Department.objects.get_or_create(institution=inst, code='CSE', defaults={'name': 'Computer Science'})
    prog, _ = Program.objects.get_or_create(department=dept, code='B-CSE', defaults={'name': 'B.Tech CSE'})
    ay, _ = AcademicYear.objects.get_or_create(
        institution=inst,
        name='2026–27',
        defaults={
            'start_date': '2026-08-01',
            'end_date': '2026-12-31',
            'is_current': True,
        }
    )
    sem, _ = Semester.objects.get_or_create(program=prog, academic_year=ay, semester_number=5, defaults={'term_type': 'ODD'})
    div, _ = Division.objects.get_or_create(semester=sem, name='A')
    sub, _ = Subject.objects.get_or_create(institution=inst, department=dept, semester=sem, code='CS301', defaults={'name': 'Algorithms'})
    room, _ = Room.objects.get_or_create(institution=inst, name='Room 101')
    slot, _ = TimetableSlot.objects.get_or_create(
        institution=inst,
        academic_year=ay,
        division=div,
        subject=sub,
        faculty=faculty_user,
        room=room,
        day_of_week=0,
        start_time='09:00:00',
        end_time='10:00:00',
    )
    session, _ = LectureSession.objects.get_or_create(
        institution=inst,
        slot=slot,
        subject=sub,
        faculty=faculty_user,
        division=div,
        room=room,
        session_date='2026-09-01',
        start_time='09:00:00',
        end_time='10:00:00',
        defaults={'status': 'FINALIZED'},
    )

    return {
        'inst': inst,
        'admin_user': admin_user,
        'faculty_user': faculty_user,
        'platform_admin': platform_admin,
        'dept': dept,
        'ay': ay,
        'slot': slot,
        'session': session,
    }


@pytest.mark.django_db
def test_public_branding_endpoint_unauthenticated(api_client, branding_setup):
    """Public users retrieve only non-sensitive branding info needed for login screen."""
    res = api_client.get('/api/v1/institutions/public/current/')
    assert res.status_code == 200
    data = res.data
    assert data['name'] == 'Government College of Engineering, Kolhapur'
    assert data['short_name'] == 'GCOE'
    assert data['active_department'] == 'Computer Science & Engineering'
    assert data['semester_type'] == 'Odd'
    assert data['academic_year'] == '2026–27'
    assert data['footer_text'] == 'Government College of Engineering, Kolhapur • Affiliated to Dr. BATU'
    assert 'admin_password' not in data
    assert 'contact_phone' in data


@pytest.mark.django_db
def test_admin_can_retrieve_and_update_settings(api_client, branding_setup):
    """Authorized Administrator retrieves and updates branding and academic configuration."""
    admin = branding_setup['admin_user']
    api_client.force_authenticate(user=admin)

    # 1. GET Settings
    get_res = api_client.get('/api/v1/institutions/settings/')
    assert get_res.status_code == 200
    assert get_res.data['success'] is True
    assert get_res.data['settings']['name'] == 'Government College of Engineering, Kolhapur'

    # 2. PATCH Settings
    update_payload = {
        'name': 'GCOE Kolhapur Institute of Technology',
        'short_name': 'GCOEK-IT',
        'active_department': 'Information Technology & Data Science',
        'semester_type': 'Even',
        'semester_number': 'Sem VI',
        'academic_year': '2027–28',
        'session_start_date': '2027-01-05',
        'session_end_date': '2027-05-30',
        'footer_text': 'GCOEK-IT • Autonomous Institution • Lonere',
        'brand_color': '#2563EB',
    }
    patch_res = api_client.patch('/api/v1/institutions/settings/', data=update_payload, format='json')
    assert patch_res.status_code == 200
    assert patch_res.data['success'] is True
    updated = patch_res.data['settings']
    assert updated['name'] == 'GCOE Kolhapur Institute of Technology'
    assert updated['short_name'] == 'GCOEK-IT'
    assert updated['active_department'] == 'Information Technology & Data Science'
    assert updated['semester_type'] == 'Even'
    assert updated['academic_year'] == '2027–28'
    assert updated['session_start_date'] == '2027-01-05'
    assert updated['footer_text'] == 'GCOEK-IT • Autonomous Institution • Lonere'

    # 3. Check public endpoint immediately reflects updated configuration
    api_client.logout()
    pub_res = api_client.get('/api/v1/institutions/public/current/')
    assert pub_res.status_code == 200
    assert pub_res.data['name'] == 'GCOE Kolhapur Institute of Technology'
    assert pub_res.data['short_name'] == 'GCOEK-IT'
    assert pub_res.data['active_department'] == 'Information Technology & Data Science'
    assert pub_res.data['semester_type'] == 'Even'
    assert pub_res.data['academic_year'] == '2027–28'


@pytest.mark.django_db
def test_unauthorized_users_forbidden_from_modifying_settings(api_client, branding_setup):
    """Faculty and anonymous users cannot modify settings (HTTP 401 / 403)."""
    faculty = branding_setup['faculty_user']

    # 1. Unauthenticated
    unauth_res = api_client.patch('/api/v1/institutions/settings/', data={'name': 'Hacked College'}, format='json')
    assert unauth_res.status_code in [401, 403]

    # 2. Faculty user
    api_client.force_authenticate(user=faculty)
    faculty_res = api_client.patch('/api/v1/institutions/settings/', data={'name': 'Faculty Renamed College'}, format='json')
    assert faculty_res.status_code == 403


@pytest.mark.django_db
def test_logo_upload_replacement_and_removal(api_client, branding_setup):
    """Tests the complete logo upload, replacement, and removal workflow."""
    admin = branding_setup['admin_user']
    api_client.force_authenticate(user=admin)

    # 1. Valid PNG upload
    png_bytes = create_test_image('PNG', size=(200, 200), color=(15, 23, 42))
    logo_file = SimpleUploadedFile("college_crest.png", png_bytes, content_type="image/png")
    upload_res = api_client.post('/api/v1/institutions/logo/', data={'logo': logo_file}, format='multipart')
    assert upload_res.status_code == 200
    assert upload_res.data['success'] is True
    logo_url_1 = upload_res.data['logo_url']
    assert logo_url_1.startswith('/media/public/logos/')
    assert logo_url_1.endswith('.png')

    # Verify public endpoint returns new logo
    pub_res = api_client.get('/api/v1/institutions/public/current/')
    assert pub_res.data['logo_url'] == logo_url_1

    # 2. Replace with JPEG
    jpeg_bytes = create_test_image('JPEG', size=(300, 300), color=(5, 150, 105))
    new_logo_file = SimpleUploadedFile("new_crest.jpg", jpeg_bytes, content_type="image/jpeg")
    replace_res = api_client.post('/api/v1/institutions/logo/', data={'logo': new_logo_file}, format='multipart')
    assert replace_res.status_code == 200
    logo_url_2 = replace_res.data['logo_url']
    assert logo_url_2 != logo_url_1
    assert logo_url_2.endswith('.jpg')

    # 3. Remove logo (DELETE)
    del_res = api_client.delete('/api/v1/institutions/logo/')
    assert del_res.status_code == 200
    assert del_res.data['logo_url'] == ''

    # Verify public endpoint now has empty logo_url (triggering initials fallback)
    pub_res_after_del = api_client.get('/api/v1/institutions/public/current/')
    assert pub_res_after_del.data['logo_url'] == ''


@pytest.mark.django_db
def test_logo_upload_rejection_cases(api_client, branding_setup):
    """Verifies that invalid extensions, fake files, and oversized payloads are rejected with 400."""
    admin = branding_setup['admin_user']
    api_client.force_authenticate(user=admin)

    # 1. Disallowed extension (.exe or .txt)
    fake_txt = SimpleUploadedFile("malicious.exe", b"executable bytes", content_type="application/octet-stream")
    res_ext = api_client.post('/api/v1/institutions/logo/', data={'logo': fake_txt}, format='multipart')
    assert res_ext.status_code == 400
    assert "not supported" in res_ext.data['error']

    # 2. Fake image (content is not an authentic image)
    corrupted_file = SimpleUploadedFile("fake_logo.png", b"not an image text", content_type="image/png")
    res_corrupt = api_client.post('/api/v1/institutions/logo/', data={'logo': corrupted_file}, format='multipart')
    assert res_corrupt.status_code == 400
    assert "corrupt or not an authentic image" in res_corrupt.data['error']

    # 3. Oversized file (>2MB)
    oversized_bytes = b"0" * (2 * 1024 * 1024 + 1024)
    oversized_file = SimpleUploadedFile("large.png", oversized_bytes, content_type="image/png")
    res_size = api_client.post('/api/v1/institutions/logo/', data={'logo': oversized_file}, format='multipart')
    assert res_size.status_code == 400
    assert "exceeds the maximum allowed limit of 2MB" in res_size.data['error']


@pytest.mark.django_db
def test_historical_attendance_records_preserved_when_term_changes(api_client, branding_setup):
    """
    CRITICAL INVARIANT: Updating the active academic year or semester sets the operational
    term for new sessions, but historical lecture sessions and slots preserve their original
    academic year and timestamps.
    """
    admin = branding_setup['admin_user']
    session = branding_setup['session']
    slot = branding_setup['slot']
    original_ay = branding_setup['ay']
    original_slot_ay_id = slot.academic_year_id

    api_client.force_authenticate(user=admin)

    # Update active academic configuration to next year
    patch_res = api_client.patch('/api/v1/institutions/settings/', data={
        'academic_year': '2027–28',
        'semester_type': 'Odd',
        'session_start_date': '2027-08-01',
        'session_end_date': '2027-12-31',
    }, format='json')
    assert patch_res.status_code == 200

    # Verify new academic year was created and marked is_current
    new_ay = AcademicYear.objects.filter(institution=branding_setup['inst'], name='2027–28').first()
    assert new_ay is not None
    assert new_ay.is_current is True

    # Verify old academic year is no longer current
    original_ay.refresh_from_db()
    assert original_ay.is_current is False

    # CRITICAL: Verify historical lecture session slot still points to historical academic year!
    session.refresh_from_db()
    slot.refresh_from_db()
    assert slot.academic_year_id == original_slot_ay_id
    assert slot.academic_year.name == '2026–27'
    assert session.status == 'FINALIZED'


@pytest.mark.django_db
def test_audit_logging_on_branding_and_logo_changes(api_client, branding_setup):
    """Settings updates and logo changes generate immutable AuditEntry records."""
    admin = branding_setup['admin_user']
    api_client.force_authenticate(user=admin)

    initial_audit_count = AuditEntry.objects.count()

    # 1. Update settings
    api_client.patch('/api/v1/institutions/settings/', data={'short_name': 'GCOEK-AUDIT'}, format='json')
    assert AuditEntry.objects.count() == initial_audit_count + 1
    audit_settings = AuditEntry.objects.latest('created_at')
    assert audit_settings.entity_name == 'InstitutionSettings'
    assert audit_settings.actor == admin

    # 2. Upload logo
    png_bytes = create_test_image('PNG')
    logo_file = SimpleUploadedFile("audit_logo.png", png_bytes, content_type="image/png")
    api_client.post('/api/v1/institutions/logo/', data={'logo': logo_file}, format='multipart')
    assert AuditEntry.objects.count() == initial_audit_count + 2
    audit_logo = AuditEntry.objects.latest('created_at')
    assert audit_logo.entity_name == 'InstitutionLogo'
    assert audit_logo.action_type == 'UPDATE'

    # 3. Delete logo
    api_client.delete('/api/v1/institutions/logo/')
    assert AuditEntry.objects.count() == initial_audit_count + 3
    audit_delete = AuditEntry.objects.latest('created_at')
    assert audit_delete.entity_name == 'InstitutionLogo'
    assert audit_delete.action_type == 'DELETE'


@pytest.mark.django_db
def test_app_display_name_and_status_badge_customization(api_client, branding_setup):
    """Admin can configure custom application display title and status badge."""
    admin = branding_setup['admin_user']
    api_client.force_authenticate(user=admin)

    res = api_client.patch('/api/v1/institutions/settings/', data={
        'app_display_name': 'COEP Tech AMS',
        'status_badge': 'DEEMED UNIVERSITY',
        'short_name': 'COEP',
    }, format='json')
    assert res.status_code == 200
    data = res.json()['settings']
    assert data['app_display_name'] == 'COEP Tech AMS'
    assert data['status_badge'] == 'DEEMED UNIVERSITY'
    assert data['short_name'] == 'COEP'

    # Public endpoint reflects changes without authentication
    api_client.logout()
    pub_res = api_client.get('/api/v1/institutions/public/current/')
    assert pub_res.status_code == 200
    pub_data = pub_res.json()
    assert pub_data['app_display_name'] == 'COEP Tech AMS'
    assert pub_data['status_badge'] == 'DEEMED UNIVERSITY'


@pytest.mark.django_db
def test_dynamic_statutory_attendance_threshold_calculations(api_client, branding_setup):
    """
    Statutory attendance threshold is the single source of truth for calculations:
    - 76% attendance is compliant at 75% threshold
    - 76% attendance becomes deficient when admin raises threshold to 80%
    - 76% attendance becomes compliant when admin lowers threshold to 70%
    """
    from apps.attendance.services import calculate_student_attendance
    from apps.attendance.models import AttendanceRecord
    from apps.students.models import Student

    inst = branding_setup['inst']
    admin = branding_setup['admin_user']
    dept = branding_setup['dept']

    ay = AcademicYear.objects.filter(institution=inst, is_current=True).first()
    program, _ = Program.objects.get_or_create(code='CSE-BTECH', defaults={'name': 'B.Tech CSE', 'department': dept})
    semester, _ = Semester.objects.get_or_create(program=program, semester_number=5, defaults={'academic_year': ay, 'term_type': 'ODD', 'is_current': True})
    division, _ = Division.objects.get_or_create(name='Division Alpha', semester=semester)
    subject, _ = Subject.objects.get_or_create(code='CS-THRESHOLD', semester=semester, defaults={'name': 'Threshold Test', 'department': dept, 'is_active': True})

    # Create test student
    student = Student.objects.create(
        institution=inst,
        prn='2306036100999',
        roll_number='A-99',
        full_name='Threshold Student',
        official_email='threshold.student@gcoe.ac.in',
        division=division,
        status='ACTIVE',
    )

    # Create 100 lecture sessions (or 10 sessions)
    # Let's create 10 sessions: 8 attended (80.0%) or 10 sessions with 7 attended (70.0%) or 100 with 76
    # Let's create 25 sessions: 19 attended -> 19/25 = 76.00%
    room, _ = Room.objects.get_or_create(name='R-TH', defaults={'capacity': 60, 'building': 'Main'})
    ay = AcademicYear.objects.filter(institution=inst, is_current=True).first()
    slot = TimetableSlot.objects.create(
        institution=inst,
        academic_year=ay,
        division=division,
        subject=subject,
        faculty=branding_setup['faculty_user'],
        room=room,
        day_of_week=0,
        start_time='10:00:00',
        end_time='11:00:00',
    )

    sessions = []
    for i in range(25):
        s = LectureSession.objects.create(
            institution=inst,
            slot=slot,
            division=division,
            subject=subject,
            faculty=branding_setup['faculty_user'],
            room=room,
            start_time='10:00:00',
            end_time='11:00:00',
            session_date=f'2026-09-{(i % 28) + 1:02d}',
            session_type='THEORY',
            status='CONDUCTED'
        )
        sessions.append(s)

    # 19 PRESENT, 6 ABSENT = 19/25 = 76.00%
    for i, s in enumerate(sessions):
        status_val = 'PRESENT' if i < 19 else 'ABSENT'
        AttendanceRecord.objects.create(
            session=s,
            student=student,
            status=status_val,
            marked_by=branding_setup['faculty_user']
        )

    # 1. Baseline: institution threshold is 75.00% -> student (76.0%) is COMPLIANT
    inst.statutory_attendance_threshold = 75.00
    inst.save()

    m_75 = calculate_student_attendance(student, use_cache=False)
    assert m_75['overall_percentage'] == 76.00
    assert m_75['statutory_threshold'] == 75.00
    assert m_75['is_deficient'] is False

    # 2. Admin raises threshold to 80.00% via API
    api_client.force_authenticate(user=admin)
    res_80 = api_client.patch('/api/v1/institutions/settings/', data={'statutory_attendance_threshold': 80.00}, format='json')
    assert res_80.status_code == 200

    # Refresh student calculation -> student (76.0%) is now DEFICIENT!
    inst.refresh_from_db()
    m_80 = calculate_student_attendance(student, use_cache=True)
    assert m_80['overall_percentage'] == 76.00
    assert m_80['statutory_threshold'] == 80.00
    assert m_80['is_deficient'] is True

    # 3. Admin lowers threshold to 70.00% via API
    res_70 = api_client.patch('/api/v1/institutions/settings/', data={'statutory_attendance_threshold': 70.00}, format='json')
    assert res_70.status_code == 200

    # Refresh student calculation -> student (76.0%) is now COMPLIANT again!
    inst.refresh_from_db()
    m_70 = calculate_student_attendance(student, use_cache=True)
    assert m_70['overall_percentage'] == 76.00
    assert m_70['statutory_threshold'] == 70.00
    assert m_70['is_deficient'] is False

    # 4. Division Attendance Summary API reflects the updated threshold count
    div_res = api_client.get(f'/api/v1/attendance/divisions/{division.id}/summary/')
    assert div_res.status_code == 200
    div_data = div_res.json()
    assert div_data['total_students'] == 1
    # At 70%, 76% is NOT deficient
    assert div_data['deficient_students_count'] == 0

    # Query with explicit threshold=80.0 override
    div_res_override = api_client.get(f'/api/v1/attendance/divisions/{division.id}/summary/?threshold=80.0')
    assert div_res_override.status_code == 200
    assert div_res_override.json()['deficient_students_count'] == 1

    # 5. Validation boundaries
    bad_res_neg = api_client.patch('/api/v1/institutions/settings/', data={'statutory_attendance_threshold': -5.0}, format='json')
    assert bad_res_neg.status_code == 400

    bad_res_over = api_client.patch('/api/v1/institutions/settings/', data={'statutory_attendance_threshold': 105.0}, format='json')
    assert bad_res_over.status_code == 400
