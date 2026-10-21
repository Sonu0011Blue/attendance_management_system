import pytest
import json
import datetime
from io import StringIO
from django.core.management import call_command, CommandError
from apps.academics.models import Department, AcademicYear, Semester, Division, Subject
from apps.rooms.models import Room
from apps.students.models import Student
from apps.attendance.models import AttendanceRecord
from apps.timetable.models import LectureSession
from apps.accounts.models import User

@pytest.fixture
def rollover_setup(db):
    dept = Department.objects.create(name="Computer Engineering", code="COMP")
    program = dept.programs.create(name="B.Tech Computer", code="BTECH-CS", duration_years=4)

    # Academic Year 2025-2026 (Semesters 1 and 8)
    ay_from = AcademicYear.objects.create(
        name="2025-2026",
        start_date=datetime.date(2025, 7, 1),
        end_date=datetime.date(2026, 6, 30),
        is_current=True
    )
    sem1 = Semester.objects.create(program=program, academic_year=ay_from, semester_number=1, term_type='ODD')
    div1_a = Division.objects.create(semester=sem1, name="A")
    div1_b = Division.objects.create(semester=sem1, name="B")

    # Graduating semester (Sem 8)
    sem8 = Semester.objects.create(program=program, academic_year=ay_from, semester_number=8, term_type='EVEN')
    div8_a = Division.objects.create(semester=sem8, name="A")

    # Academic Year 2026-2027 (Semester 2)
    ay_to = AcademicYear.objects.create(
        name="2026-2027",
        start_date=datetime.date(2026, 7, 1),
        end_date=datetime.date(2027, 6, 30),
        is_current=False
    )
    sem2 = Semester.objects.create(program=program, academic_year=ay_to, semester_number=2, term_type='EVEN')
    div2_a = Division.objects.create(semester=sem2, name="A")
    div2_b = Division.objects.create(semester=sem2, name="B")

    # Create students with valid fields
    s1 = Student.objects.create(
        prn="2025COMP001", roll_number="101", full_name="Student One",
        official_email="s1@test.com", division=div1_a, status='ACTIVE'
    )
    s2 = Student.objects.create(
        prn="2025COMP002", roll_number="102", full_name="Student Two",
        official_email="s2@test.com", division=div1_b, status='ACTIVE'
    )
    s_grad = Student.objects.create(
        prn="2022COMP801", roll_number="801", full_name="Student Graduating",
        official_email="sgrad@test.com", division=div8_a, status='ACTIVE'
    )

    return {
        "dept": dept, "program": program,
        "ay_from": ay_from, "ay_to": ay_to,
        "sem1": sem1, "sem2": sem2, "sem8": sem8,
        "div1_a": div1_a, "div1_b": div1_b, "div2_a": div2_a, "div2_b": div2_b,
        "div8_a": div8_a,
        "s1": s1, "s2": s2, "s_grad": s_grad
    }

@pytest.mark.django_db
def test_rollover_success_and_graduate_archival(rollover_setup):
    data = rollover_setup
    out = StringIO()
    call_command(
        'rollover_academic_year',
        from_year_id=data['ay_from'].id,
        to_year_id=data['ay_to'].id,
        stdout=out
    )

    data['s1'].refresh_from_db()
    data['s2'].refresh_from_db()
    data['s_grad'].refresh_from_db()

    assert data['s1'].division == data['div2_a']
    assert data['s1'].status == 'ACTIVE'
    assert data['s2'].division == data['div2_b']
    assert data['s2'].status == 'ACTIVE'

    # Graduate is archived
    assert data['s_grad'].status == 'ARCHIVED'
    assert data['s_grad'].division == data['div8_a'] # Historical division preserved

    # Year statuses updated
    data['ay_from'].refresh_from_db()
    data['ay_to'].refresh_from_db()
    assert data['ay_from'].is_current is False
    assert data['ay_to'].is_current is True

@pytest.mark.django_db
def test_rollover_missing_target_division_aborts(rollover_setup):
    data = rollover_setup
    # Delete div2_b so Student Two cannot be mapped unambiguously
    data['div2_b'].delete()

    out = StringIO()
    with pytest.raises(CommandError) as exc_info:
        call_command(
            'rollover_academic_year',
            from_year_id=data['ay_from'].id,
            to_year_id=data['ay_to'].id,
            stdout=out
        )
    assert "Unmapped division: no unambiguous match for division 'B'" in str(exc_info.value)

    # Verify transaction rollback: Student One should NOT be promoted!
    data['s1'].refresh_from_db()
    data['s2'].refresh_from_db()
    data['s_grad'].refresh_from_db()
    assert data['s1'].division == data['div1_a']
    assert data['s2'].division == data['div1_b']
    assert data['s_grad'].status == 'ACTIVE'

@pytest.mark.django_db
def test_rollover_explicit_division_mapping(rollover_setup):
    data = rollover_setup
    # Remap division B students into division A via JSON map
    div_map = {data['div1_b'].id: data['div2_a'].id}
    out = StringIO()
    call_command(
        'rollover_academic_year',
        from_year_id=data['ay_from'].id,
        to_year_id=data['ay_to'].id,
        division_map_json=json.dumps(div_map),
        stdout=out
    )

    data['s1'].refresh_from_db()
    data['s2'].refresh_from_db()
    assert data['s1'].division == data['div2_a'] # Matched by name
    assert data['s2'].division == data['div2_a'] # Explicitly mapped

@pytest.mark.django_db
def test_rollover_dry_run_preserves_everything(rollover_setup):
    data = rollover_setup
    out = StringIO()
    call_command(
        'rollover_academic_year',
        from_year_id=data['ay_from'].id,
        to_year_id=data['ay_to'].id,
        dry_run=True,
        stdout=out
    )
    assert "[DRY-RUN]" in out.getvalue()

    data['s1'].refresh_from_db()
    data['s2'].refresh_from_db()
    data['s_grad'].refresh_from_db()
    assert data['s1'].division == data['div1_a']
    assert data['s2'].division == data['div1_b']
    assert data['s_grad'].status == 'ACTIVE'

    data['ay_from'].refresh_from_db()
    data['ay_to'].refresh_from_db()
    assert data['ay_from'].is_current is True
    assert data['ay_to'].is_current is False

@pytest.mark.django_db
def test_rollover_preserves_historical_attendance_records(rollover_setup):
    data = rollover_setup
    faculty = User.objects.create_user(
        email="prof@test.com", full_name="Professor X", password="pwd", role="FACULTY"
    )
    subj = Subject.objects.create(
        department=data['dept'], semester=data['sem1'], name="Intro to CS", code="CS101"
    )
    room = Room.objects.create(name="LH-101", capacity=60)
    lecture = LectureSession.objects.create(
        division=data['div1_a'], subject=subj, faculty=faculty, room=room,
        session_date=datetime.date(2025, 9, 1),
        start_time=datetime.time(9, 0), end_time=datetime.time(10, 0),
        status='SCHEDULED'
    )
    rec = AttendanceRecord.objects.create(
        session=lecture, student=data['s1'], status="PRESENT", marked_by=faculty
    )

    out = StringIO()
    call_command(
        'rollover_academic_year',
        from_year_id=data['ay_from'].id,
        to_year_id=data['ay_to'].id,
        stdout=out
    )

    # Historical record still points to student, session, and original lecture division
    rec.refresh_from_db()
    assert rec.status == "PRESENT"
    assert rec.student.prn == "2025COMP001"
    assert rec.session.division == data['div1_a']

@pytest.mark.django_db
def test_rollover_same_year_rejected():
    ay = AcademicYear.objects.create(
        name="2025-2026",
        start_date=datetime.date(2025, 7, 1),
        end_date=datetime.date(2026, 6, 30)
    )
    with pytest.raises(CommandError) as exc_info:
        call_command('rollover_academic_year', from_year_id=ay.id, to_year_id=ay.id)
    assert "cannot be the same" in str(exc_info.value)

@pytest.mark.django_db
def test_rollover_idempotent_repeated_execution(rollover_setup):
    data = rollover_setup
    out1 = StringIO()
    call_command(
        'rollover_academic_year',
        from_year_id=data['ay_from'].id,
        to_year_id=data['ay_to'].id,
        stdout=out1
    )

    # Running it again with same from_year should find 0 active students in source year
    out2 = StringIO()
    call_command(
        'rollover_academic_year',
        from_year_id=data['ay_from'].id,
        to_year_id=data['ay_to'].id,
        stdout=out2
    )
    assert "No active students found in AcademicYear" in out2.getvalue()
    assert "0 student(s) promoted" in out2.getvalue()
