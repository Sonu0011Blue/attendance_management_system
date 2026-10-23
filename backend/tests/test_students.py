import io
import pytest
from apps.students.models import Student
from apps.students.services import parse_student_file

@pytest.mark.django_db
def test_student_prn_privacy_in_classroom_view(auth_client_faculty, auth_client_admin, academic_setup):
    div = academic_setup['division']

    # Faculty list: should only expose last_4_prn and classroom_display
    resp_faculty = auth_client_faculty.get(f'/api/v1/students/records/?division={div.id}')
    assert resp_faculty.status_code == 200
    first_student = resp_faculty.data['results'][0]
    assert 'prn' not in first_student # Full PRN hidden from classroom view
    assert 'last_4_prn' in first_student
    assert 'classroom_display' in first_student
    assert first_student['last_4_prn'] == '1001'
    assert first_student['classroom_display'] == '1001 — Student 1'

    # Admin list: exposes full PRN
    resp_admin = auth_client_admin.get(f'/api/v1/students/records/?division={div.id}')
    assert resp_admin.status_code == 200
    admin_student = resp_admin.data['results'][0]
    assert 'prn' in admin_student
    assert admin_student['prn'] == '23060361241001'

@pytest.mark.django_db
def test_student_csv_import_service(academic_setup, admin_user):
    div = academic_setup['division']
    csv_content = (
        "prn,roll_number,full_name,official_email,division\n"
        "23060361242001,IT-21,Rohan Kulkarni,rohan.k@college.edu,Division A\n"
        "23060361242002,IT-22,Pooja Patil,pooja.p@college.edu,Division A\n"
    )
    file_obj = io.BytesIO(csv_content.encode('utf-8'))
    file_obj.name = "roster.csv"

    res = parse_student_file(file_obj, default_division_id=div.id, uploaded_by=admin_user)
    assert res['total_rows'] == 2
    assert res['imported'] == 2
    assert res['errors'] == 0

    student1 = Student.objects.get(prn="23060361242001")
    assert student1.full_name == "Rohan Kulkarni"
    assert student1.last_4_prn == "2001"
    assert student1.classroom_display == "2001 — Rohan Kulkarni"

@pytest.mark.django_db
def test_student_import_api_permissions_and_upload(
    auth_client_admin, auth_client_faculty, academic_setup
):
    from django.core.files.uploadedfile import SimpleUploadedFile
    div = academic_setup['division']

    csv_data = (
        "prn,roll_number,full_name,official_email,division\n"
        "23060361243001,IT-31,Sameer Joshi,sameer.j@college.edu,Division A\n"
    ).encode('utf-8')
    upload_file = SimpleUploadedFile("roster_api.csv", csv_data, content_type="text/csv")

    # Faculty forbidden -> 403
    resp_fac = auth_client_faculty.post(
        '/api/v1/students/import/',
        {'file': upload_file, 'division_id': div.id},
        format='multipart'
    )
    assert resp_fac.status_code == 403

    # Admin allowed -> 200
    upload_file.seek(0)
    resp_adm = auth_client_admin.post(
        '/api/v1/students/import/',
        {'file': upload_file, 'division_id': div.id},
        format='multipart'
    )
    assert resp_adm.status_code == 200
    assert resp_adm.data['success'] is True
    assert resp_adm.data['data']['imported'] == 1
    assert Student.objects.filter(prn="23060361243001").exists()

@pytest.mark.django_db
def test_import_student_invalid_division_rejected_without_fallback(academic_setup, admin_user):
    """
    TASK-P1-05: When a CSV row specifies an invalid division and no valid default division
    is supplied, the row must be rejected with an error rather than silently assigned to Division.objects.first().
    """
    csv_content = (
        "prn,roll_number,full_name,official_email,division\n"
        "23060361244001,IT-41,Invalid Div Student,invalid@college.edu,NonexistentDivisionXYZ\n"
    )
    file_obj = io.BytesIO(csv_content.encode('utf-8'))
    file_obj.name = "roster_invalid.csv"

    res = parse_student_file(file_obj, default_division_id=None, uploaded_by=admin_user)
    assert res['total_rows'] == 1
    assert res['imported'] == 0
    assert res['errors'] == 1
    assert not Student.objects.filter(prn="23060361244001").exists()



@pytest.mark.django_db
def test_student_csv_import_prn_duplicate_upsert(academic_setup, admin_user):
    """
    Verify that importing a student with an existing PRN updates the existing record
    instead of throwing a duplicate key error or creating a duplicate row.
    """
    div = academic_setup['division']
    initial_csv = (
        "prn,roll_number,full_name,official_email,division,batch\n"
        "23060361249999,IT-99,Initial Name,initial@college.edu,Division A,B1\n"
    )
    res1 = parse_student_file(io.BytesIO(initial_csv.encode('utf-8')), default_division_id=div.id, uploaded_by=admin_user)
    assert res1['imported'] == 1
    assert res1['updated'] == 0

    student = Student.objects.get(prn="23060361249999")
    assert student.full_name == "Initial Name"
    assert student.batch == "B1"

    update_csv = (
        "prn,roll_number,full_name,official_email,division,batch\n"
        "23060361249999,IT-99-UPDATED,Updated Name,updated@college.edu,Division A,B2\n"
    )
    res2 = parse_student_file(io.BytesIO(update_csv.encode('utf-8')), default_division_id=div.id, uploaded_by=admin_user)
    assert res2['imported'] == 0
    assert res2['updated'] == 1
    assert res2['errors'] == 0

    student.refresh_from_db()
    assert student.full_name == "Updated Name"
    assert student.roll_number == "IT-99-UPDATED"
    assert student.official_email == "updated@college.edu"
    assert student.batch == "B2"
    assert Student.objects.filter(prn="23060361249999").count() == 1


@pytest.mark.django_db
def test_rollover_academic_year_promotes_students_and_archives_graduates(academic_setup):
    """
    TASK-P3-01: Academic Year rollover promotes active student cohorts to the next semester/division
    and archives graduating students without modifying historical attendance records.
    """
    from datetime import date
    from django.core.management import call_command
    from io import StringIO
    from apps.academics.models import AcademicYear, Semester, Division

    ay_from = academic_setup['academic_year']
    program = academic_setup['program'] # 4-year duration (8 semesters max)
    div_sem5 = academic_setup['division'] # Sem 5

    # Target Academic Year 2027-2028
    ay_to = AcademicYear.objects.create(
        name="2027-2028",
        start_date=date(2027, 7, 1),
        end_date=date(2028, 6, 30),
        is_current=False
    )
    # Target Sem 6 Division A
    sem6 = Semester.objects.create(
        program=program,
        academic_year=ay_to,
        semester_number=6,
        term_type='EVEN'
    )
    div_sem6 = Division.objects.create(semester=sem6, name=div_sem5.name)

    # Student 1 in Sem 5: should be promoted to Sem 6
    st_promote = Student.objects.create(
        division=div_sem5,
        prn='2024BCS9001',
        roll_number='P-01',
        full_name='Student To Promote',
        official_email='promote@college.edu',
        status='ACTIVE'
    )

    # Student 2 in Sem 8 (Final semester of 4-year program): should graduate -> ARCHIVED
    sem8_old = Semester.objects.create(
        program=program,
        academic_year=ay_from,
        semester_number=8,
        term_type='EVEN'
    )
    div_sem8 = Division.objects.create(semester=sem8_old, name="Division Final")
    st_graduate = Student.objects.create(
        division=div_sem8,
        prn='2024BCS9002',
        roll_number='G-01',
        full_name='Student To Graduate',
        official_email='graduate@college.edu',
        status='ACTIVE'
    )

    out = StringIO()
    call_command(
        'rollover_academic_year',
        from_year_id=ay_from.id,
        to_year_id=ay_to.id,
        stdout=out
    )
    output = out.getvalue()
    assert "5 student(s) promoted" in output
    assert "1 graduate(s) archived" in output

    st_promote.refresh_from_db()
    assert st_promote.division == div_sem6
    assert st_promote.status == 'ACTIVE'

    st_graduate.refresh_from_db()
    assert st_graduate.status == 'ARCHIVED'


@pytest.mark.django_db
def test_student_import_dry_run_prevalidation(academic_setup, admin_user, auth_client_admin):
    """
    NEW-05: Verify dry_run=True previews errors, duplicate PRNs, and counts
    without persisting any records to the database.
    """
    from django.core.files.uploadedfile import SimpleUploadedFile
    div = academic_setup['division']

    # CSV containing:
    # Row 1: Valid new student
    # Row 2: Duplicate PRN within the file (same as row 1)
    # Row 3: Missing email
    # Row 4: Non-existent division
    csv_content = (
        "prn,roll_number,full_name,official_email,division\n"
        "23060361245555,IT-55,Valid Student,valid.student@college.edu,Division A\n"
        "23060361245555,IT-55,Duplicate PRN Student,dup.student@college.edu,Division A\n"
        "23060361246666,IT-66,No Email Student,,Division A\n"
        "23060361247777,IT-77,Bad Div Student,bad.div@college.edu,NonExistentDiv\n"
    )

    # 1. Test via Service with dry_run=True
    file_obj = io.BytesIO(csv_content.encode('utf-8'))
    file_obj.name = "dry_run_test.csv"
    res = parse_student_file(file_obj, uploaded_by=admin_user, dry_run=True)

    assert res['is_dry_run'] is True
    assert res['total_rows'] == 4
    assert res['valid_rows'] == 1
    assert res['would_import'] == 1
    assert res['errors'] == 3
    # Check that nothing was saved to DB
    assert not Student.objects.filter(prn="23060361245555").exists()

    # 2. Test via API endpoint with dry_run=True
    upload_file = SimpleUploadedFile("api_dry_run.csv", csv_content.encode('utf-8'), content_type="text/csv")
    resp = auth_client_admin.post(
        '/api/v1/students/import/',
        {'file': upload_file, 'dry_run': 'true'},
        format='multipart'
    )
    assert resp.status_code == 200
    assert resp.data['success'] is True
    assert resp.data['data']['is_dry_run'] is True
    assert resp.data['data']['would_import'] == 1
    assert resp.data['data']['errors'] == 3
    assert not Student.objects.filter(prn="23060361245555").exists()


@pytest.mark.django_db
def test_student_status_update_and_audit(academic_setup, auth_client_admin, auth_client_faculty):
    """
    Verify student status modification persists, supports both PK and PRN lookups,
    creates immutable AuditEntry, and rejects unauthorized modifications.
    """
    from apps.audit.models import AuditEntry
    div = academic_setup['division']
    student = Student.objects.create(
        prn="23060361249999",
        roll_number="IT-99",
        full_name="Persistent Test Student",
        official_email="persist.test@college.edu",
        division=div,
        status="ACTIVE"
    )

    # 1. Faculty attempt -> 403 Forbidden
    resp_faculty = auth_client_faculty.patch(
        f'/api/v1/students/records/{student.id}/',
        {'status': 'INACTIVE', 'reason': 'Faculty cannot change status'},
        format='json'
    )
    assert resp_faculty.status_code == 403

    # 2. Admin update via integer PK -> 200 OK
    resp_admin_pk = auth_client_admin.patch(
        f'/api/v1/students/records/{student.id}/',
        {'status': 'INACTIVE', 'reason': 'Medical leave approved'},
        format='json'
    )
    assert resp_admin_pk.status_code == 200
    student.refresh_from_db()
    assert student.status == 'INACTIVE'

    audit_entry = AuditEntry.objects.filter(entity_name='Student', entity_id=student.prn).order_by('id').first()
    assert audit_entry.action_type == 'UPDATE'
    assert audit_entry.old_values == {'status': 'ACTIVE'}
    assert audit_entry.new_values == {'status': 'INACTIVE'}
    assert 'Medical leave' in audit_entry.reason

    # 3. Admin update via string PRN -> 200 OK
    resp_admin_prn = auth_client_admin.patch(
        f'/api/v1/students/records/{student.prn}/',
        {'status': 'ARCHIVED', 'reason': 'Student graduated'},
        format='json'
    )
    assert resp_admin_prn.status_code == 200
    student.refresh_from_db()
    assert student.status == 'ARCHIVED'

    latest_audit = AuditEntry.objects.filter(entity_name='Student', entity_id=student.prn).order_by('id').last()
    assert latest_audit.old_values == {'status': 'INACTIVE'}
    assert latest_audit.new_values == {'status': 'ARCHIVED'}
    assert 'graduated' in latest_audit.reason


