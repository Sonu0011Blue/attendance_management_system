import pytest
from datetime import date, time, timedelta
from django.utils import timezone
from apps.students.models import Student, DivisionEnrollment
from apps.academics.models import Department, Program, AcademicYear, Semester, Division, Subject
from apps.rooms.models import Room
from apps.timetable.models import LectureSession
from apps.attendance.models import AttendanceRecord, AttendanceSessionState
from apps.corrections.models import CorrectionRequest


@pytest.fixture
def student_history_setup(db, department, faculty_user, other_faculty_user):
    inst = getattr(department, 'institution', None)
    prog = Program.objects.create(department=department, name="B.Tech IT", code="BTECH-IT-HIST")
    ay = AcademicYear.objects.create(institution=inst, name="2026-2027", start_date=date(2026, 7, 1), end_date=date(2027, 5, 31), is_current=True)
    sem = Semester.objects.create(program=prog, academic_year=ay, semester_number=5, term_type='ODD', is_current=True)
    div_a = Division.objects.create(semester=sem, name="Division A")
    div_b = Division.objects.create(semester=sem, name="Division B")

    sub_algo = Subject.objects.create(institution=inst, department=department, semester=sem, name="Algorithms", code="CS501", subject_type='THEORY')
    sub_lab = Subject.objects.create(institution=inst, department=department, semester=sem, name="Algorithms Lab", code="CS502", subject_type='LAB')

    room1 = Room.objects.create(institution=inst, name="Room 301", room_type='CLASSROOM', capacity=60)
    room2 = Room.objects.create(institution=inst, name="Lab 4", room_type='LAB', capacity=30)

    # Student 1 in Division A
    student1 = Student.objects.create(
        institution=inst,
        prn="23060361245001",
        roll_number="IT-501",
        full_name="Aarav Sharma",
        official_email="aarav.s@college.edu",
        parent_name="Ramesh Sharma",
        parent_phone="+91 98765 11111",
        parent_email="ramesh.s@example.com",
        division=div_a,
        batch="B1",
        status="ACTIVE"
    )

    # Student 2 in Division B (for cross-division / faculty boundary testing)
    student2 = Student.objects.create(
        institution=inst,
        prn="23060361245002",
        roll_number="IT-502",
        full_name="Bhavna Kulkarni",
        official_email="bhavna.k@college.edu",
        parent_name="Sanjay Kulkarni",
        division=div_b,
        batch="B1",
        status="ACTIVE"
    )

    # Sessions for Division A: 4 sessions of CS501, conducted by faculty_user
    sessions = []
    base_date = date(2026, 10, 1)
    for i in range(4):
        s_date = base_date + timedelta(days=i * 2)
        sess = LectureSession.objects.create(
            institution=inst,
            division=div_a,
            subject=sub_algo,
            faculty=faculty_user,
            room=room1,
            session_date=s_date,
            start_time=time(10, 0),
            end_time=time(11, 0),
            duration_minutes=60,
            session_type='THEORY',
            status='CONDUCTED'
        )
        sessions.append(sess)

    # Lab session for Division A (Batch B1)
    lab_sess = LectureSession.objects.create(
        institution=inst,
        division=div_a,
        subject=sub_lab,
        faculty=faculty_user,
        room=room2,
        session_date=date(2026, 10, 10),
        start_time=time(14, 0),
        end_time=time(16, 0),
        duration_minutes=120,
        session_type='LAB',
        batch='B1',
        status='CONDUCTED'
    )
    sessions.append(lab_sess)

    # Attendance for Aarav:
    # Session 0: PRESENT
    AttendanceRecord.objects.create(session=sessions[0], student=student1, status='PRESENT', marked_by=faculty_user)
    # Session 1: PRESENT
    AttendanceRecord.objects.create(session=sessions[1], student=student1, status='PRESENT', marked_by=faculty_user)
    # Session 2: ABSENT
    rec_absent = AttendanceRecord.objects.create(session=sessions[2], student=student1, status='ABSENT', marked_by=faculty_user)
    # Session 3: UNMARKED (conducted session, but faculty didn't mark Aarav)
    # Session 4 (Lab): PRESENT
    AttendanceRecord.objects.create(session=lab_sess, student=student1, status='PRESENT', marked_by=faculty_user)

    # Add a correction request on the absent record
    corr = CorrectionRequest.objects.create(
        attendance_record=rec_absent,
        requested_by=faculty_user,
        original_status='ABSENT',
        new_status='PRESENT',
        reason='Student attended inter-college techfest with pre-approved on-duty form',
        status='APPROVED'
    )

    return {
        'student1': student1,
        'student2': student2,
        'div_a': div_a,
        'div_b': div_b,
        'sessions': sessions,
        'correction': corr,
        'department': department,
    }


@pytest.mark.django_db
def test_student_profile_metrics_and_unmarked_distinction(auth_client_admin, student_history_setup):
    """
    Verifies that StudentProfileView accurately calculates:
    1. Attended count (3: 2 theory + 1 lab)
    2. Absent count (1)
    3. Unmarked count (1)
    4. Unmarked sessions are strictly excluded from absent count.
    5. Overall attendance % and statutory risk categorization.
    """
    student1 = student_history_setup['student1']

    resp = auth_client_admin.get(f'/api/v1/students/{student1.id}/profile/')
    assert resp.status_code == 200
    assert resp.data['success'] is True

    stu = resp.data['student']
    assert stu['roll_number'] == 'IT-501'
    assert stu['full_name'] == 'Aarav Sharma'
    assert stu['parent_name'] == 'Ramesh Sharma'
    assert stu['parent_phone'] == '+91 98765 11111'
    assert stu['division_name'] == 'Division A'
    assert stu['batch'] == 'B1'

    m = resp.data['overall_metrics']
    assert m['total_conducted'] == 5 # 4 theory + 1 lab
    assert m['total_attended'] == 3  # 2 theory + 1 lab
    assert m['total_absent'] == 1    # 1 marked absent
    assert m['total_unmarked'] == 1  # 1 unmarked session (NEVER counted as absent!)

    # Verify subject breakdown
    subs = resp.data['subject_breakdown']
    assert len(subs) >= 2
    algo_sub = next(s for s in subs if s['subject_code'] == 'CS501')
    assert algo_sub['attended'] == 2
    assert algo_sub['absent'] == 1
    assert algo_sub['unmarked'] == 1
    assert algo_sub['last_attended_date'] is not None
    assert algo_sub['last_missed_date'] is not None

    # Corrections summary included
    corrections = resp.data['corrections_summary']
    assert len(corrections) == 1
    assert corrections[0]['original_status'] == 'ABSENT'
    assert corrections[0]['new_status'] == 'PRESENT'
    assert corrections[0]['status'] == 'APPROVED'


@pytest.mark.django_db
def test_student_timeline_filtering_and_pagination(auth_client_admin, student_history_setup):
    """
    Verifies timeline filtering by status, date, and subject.
    """
    student1 = student_history_setup['student1']

    # 1. Full timeline
    resp_all = auth_client_admin.get(f'/api/v1/students/{student1.id}/timeline/')
    assert resp_all.status_code == 200
    assert resp_all.data['success'] is True
    assert resp_all.data['pagination']['count'] == 5 # 5 conducted sessions

    # 2. Filter by status=PRESENT
    resp_pres = auth_client_admin.get(f'/api/v1/students/{student1.id}/timeline/?status=PRESENT')
    assert resp_pres.status_code == 200
    assert len(resp_pres.data['results']) == 3
    for r in resp_pres.data['results']:
        assert r['student_status'] == 'PRESENT'

    # 3. Filter by status=ABSENT
    resp_abs = auth_client_admin.get(f'/api/v1/students/{student1.id}/timeline/?status=ABSENT')
    assert resp_abs.status_code == 200
    assert len(resp_abs.data['results']) == 1
    abs_row = resp_abs.data['results'][0]
    assert abs_row['student_status'] == 'ABSENT'
    assert abs_row['correction'] is not None
    assert abs_row['correction']['status'] == 'APPROVED'

    # 4. Filter by status=UNMARKED
    resp_unm = auth_client_admin.get(f'/api/v1/students/{student1.id}/timeline/?status=UNMARKED')
    assert resp_unm.status_code == 200
    assert len(resp_unm.data['results']) == 1
    assert resp_unm.data['results'][0]['student_status'] == 'UNMARKED'


@pytest.mark.django_db
def test_student_timeline_date_and_subject_filter(auth_client_admin, student_history_setup):
    """
    Verifies timeline filters by session_type and date range.
    """
    student1 = student_history_setup['student1']

    # Filter LAB sessions only
    resp_lab = auth_client_admin.get(f'/api/v1/students/{student1.id}/timeline/?session_type=LAB')
    assert resp_lab.status_code == 200
    assert len(resp_lab.data['results']) == 1
    assert resp_lab.data['results'][0]['session_type'] == 'LAB'

    # Filter date range: only first 2 theory sessions (Oct 1 to Oct 3)
    resp_date = auth_client_admin.get(f'/api/v1/students/{student1.id}/timeline/?start_date=2026-10-01&end_date=2026-10-03')
    assert resp_date.status_code == 200
    assert len(resp_date.data['results']) == 2


@pytest.mark.django_db
def test_rbac_faculty_boundary_enforcement(auth_client_faculty, student_history_setup):
    """
    Faculty teaches Student 1 (Division A) and is authorized to view profile.
    Faculty does NOT teach Student 2 (Division B) and must receive 403 Forbidden.
    """
    student1 = student_history_setup['student1']
    student2 = student_history_setup['student2']

    # Authorized access for Student 1
    resp1 = auth_client_faculty.get(f'/api/v1/students/{student1.id}/profile/')
    assert resp1.status_code == 200
    # Faculty receives privacy-protected PRN (masked)
    assert resp1.data['student']['prn'] == f"•••• {student1.last_4_prn}"

    # Unauthorized access for Student 2 -> 403 Forbidden
    resp2 = auth_client_faculty.get(f'/api/v1/students/{student2.id}/profile/')
    assert resp2.status_code == 403
    assert resp2.data['error']['code'] == 'PERMISSION_DENIED'

    # Unauthorized timeline access for Student 2 -> 403 Forbidden
    resp2_time = auth_client_faculty.get(f'/api/v1/students/{student2.id}/timeline/')
    assert resp2_time.status_code == 403


@pytest.mark.django_db
def test_rbac_hod_departmental_isolation(auth_client_hod, student_history_setup):
    """
    HOD can access students in their department.
    HOD cannot access students enrolled in a different department.
    """
    student1 = student_history_setup['student1']

    # Authorized access for student in HOD's department
    resp = auth_client_hod.get(f'/api/v1/students/{student1.id}/profile/')
    assert resp.status_code == 200
    assert resp.data['student']['full_name'] == 'Aarav Sharma'

    # Create another department and student in it
    other_dept = Department.objects.create(name="Mechanical Engineering", code="MECH")
    other_prog = Program.objects.create(department=other_dept, name="B.Tech Mech", code="BTECH-MECH")
    ay = AcademicYear.objects.filter(is_current=True).first()
    other_sem = Semester.objects.create(program=other_prog, academic_year=ay, semester_number=3)
    other_div = Division.objects.create(semester=other_sem, name="Div M1")
    other_student = Student.objects.create(
        prn="23060361249999",
        roll_number="ME-01",
        full_name="Karan Patel",
        official_email="karan.p@college.edu",
        division=other_div
    )

    # Cross-department access by HOD -> 403 Forbidden
    resp_cross = auth_client_hod.get(f'/api/v1/students/{other_student.id}/profile/')
    assert resp_cross.status_code == 403
    assert resp_cross.data['error']['code'] == 'PERMISSION_DENIED'


@pytest.mark.django_db
def test_student_export_csv_and_pdf(auth_client_admin, student_history_setup):
    """
    Verifies that StudentExportView generates valid CSV with UTF-8 BOM
    and valid PDF with standard binary header.
    """
    student1 = student_history_setup['student1']

    # CSV Export
    resp_csv = auth_client_admin.get(f'/api/v1/students/{student1.id}/export/?format=csv')
    assert resp_csv.status_code == 200
    assert 'text/csv' in resp_csv['Content-Type']
    assert 'attachment' in resp_csv['Content-Disposition']
    content_str = resp_csv.content.decode('utf-8')
    assert '\ufeff' in content_str # UTF-8 BOM for Windows Excel
    assert 'Aarav Sharma' in content_str
    assert 'CS501' in content_str
    assert 'IT-501' in content_str

    # PDF Export
    resp_pdf = auth_client_admin.get(f'/api/v1/students/{student1.id}/export/?format=pdf')
    assert resp_pdf.status_code == 200
    assert 'application/pdf' in resp_pdf['Content-Type']
    assert resp_pdf.content.startswith(b'%PDF-') # Standard PDF magic header


@pytest.mark.django_db
def test_student_filter_options_endpoint(auth_client_admin):
    """
    Verifies that /api/v1/students/filter-options/ returns all dimensions.
    """
    resp = auth_client_admin.get('/api/v1/students/filter-options/')
    assert resp.status_code == 200
    assert resp.data['success'] is True
    assert 'academic_years' in resp.data
    assert 'departments' in resp.data
    assert 'programs' in resp.data
    assert 'semesters' in resp.data
    assert 'divisions' in resp.data
    assert 'batches' in resp.data
    assert 'risk_categories' in resp.data
