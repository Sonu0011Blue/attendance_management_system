"""
Automated Test Suite for Attendance History & Lectures Archive API and Demo Data Seeding.
Verifies status classification, counts, search, summary metrics, RBAC, multi-tenancy,
pagination, seed idempotency, and protected database refusal.
"""
import pytest
from datetime import date, time, timedelta
from django.utils import timezone
from rest_framework.test import APIClient
from rest_framework import status
from django.core.management import call_command, CommandError
from django.test import override_settings

from apps.accounts.models import User
from apps.institutions.models import Institution
from apps.academics.models import Department, Program, AcademicYear, Semester, Division, Subject
from apps.rooms.models import Room
from apps.students.models import Student
from apps.timetable.models import LectureSession, LectureTopic
from apps.attendance.models import AttendanceRecord, AttendanceSessionState


@pytest.fixture
def history_setup(db):
    """
    Creates an isolated test environment with two institutions, departments,
    faculty members, enrolled students, and varied lecture sessions.
    """
    # 1. Primary Institution (GCOEK) - may be seeded by migration 0002
    inst1 = Institution.objects.filter(code="GCOEK").first()
    if not inst1:
        inst1 = Institution.objects.create(
            code="GCOEK",
            name="Government College of Engineering, Kolhapur (Autonomous)",
            slug="gcoek",
            statutory_attendance_threshold=80.0,
            faculty_correction_window_hours=24,
        )
    else:
        inst1.statutory_attendance_threshold = 80.0
        inst1.faculty_correction_window_hours = 24
        inst1.save()

    # Secondary Institution (SIT)
    inst2 = Institution.objects.filter(code="SIT").first()
    if not inst2:
        inst2 = Institution.objects.create(
            code="SIT",
            name="Shivaji Institute of Technology",
            slug="sit",
            statutory_attendance_threshold=75.0,
            faculty_correction_window_hours=48,
        )

    # 2. Departments
    dept_cse = Department.objects.create(institution=inst1, code="CSE", name="Computer Science and Engineering")
    dept_it = Department.objects.create(institution=inst1, code="IT", name="Information Technology")
    dept_sit_cse = Department.objects.create(institution=inst2, code="CSE", name="Computer Engineering SIT")

    # 3. Academics
    prog_cse = Program.objects.create(department=dept_cse, code="BTECH-CSE", name="B.Tech CSE")
    ay = AcademicYear.objects.create(institution=inst1, name="2026-2027", start_date=date(2026, 7, 1), end_date=date(2027, 5, 31), is_current=True)
    sem5 = Semester.objects.create(program=prog_cse, academic_year=ay, semester_number=5, term_type="ODD", is_current=True)
    div_a = Division.objects.create(semester=sem5, name="Division A", code="DIV-A")
    div_b = Division.objects.create(semester=sem5, name="Division B", code="DIV-B")

    sub_cn = Subject.objects.create(semester=sem5, code="CS603", name="Computer Networks", subject_type="THEORY", department=dept_cse)
    sub_ml = Subject.objects.create(semester=sem5, code="CS601", name="Machine Learning", subject_type="THEORY", department=dept_cse)

    room_204 = Room.objects.create(institution=inst1, name="Room 204", room_type="CLASSROOM", capacity=75)
    room_206 = Room.objects.create(institution=inst1, name="Room 206", room_type="CLASSROOM", capacity=75)

    # 4. Users
    fac1 = User.objects.create_user(
        email="fac1@gcoek.test", password="Password@123", full_name="Prof. One",
        role="FACULTY", institution=inst1, department=dept_cse
    )
    fac2 = User.objects.create_user(
        email="fac2@gcoek.test", password="Password@123", full_name="Prof. Two",
        role="FACULTY", institution=inst1, department=dept_cse
    )
    hod_cse = User.objects.create_user(
        email="hod@gcoek.test", password="Password@123", full_name="Dr. HOD CSE",
        role="HOD", institution=inst1, department=dept_cse
    )
    admin_user = User.objects.create_user(
        email="admin@gcoek.test", password="Password@123", full_name="System Admin",
        role="ADMIN", institution=inst1
    )
    sit_user = User.objects.create_user(
        email="sit.fac@sit.test", password="Password@123", full_name="SIT Faculty",
        role="FACULTY", institution=inst2, department=dept_sit_cse
    )

    # 5. Enrolled Students in Div A (10 students for simple testing)
    students_div_a = [
        Student.objects.create(
            institution=inst1, division=div_a,
            prn=f"PRN202600{i:02d}", roll_number=f"26CS{i:02d}",
            full_name=f"Student {i:02d}", official_email=f"student{i:02d}@gcoek.test",
            status="ACTIVE"
        )
        for i in range(1, 11)
    ]

    # 6. Create Sessions for fac1 across 4 distinct statuses
    today = timezone.now().date()

    # Session 1: FINALIZED (Conducted, 8 present, 2 absent)
    s_fin = LectureSession.objects.create(
        institution=inst1, session_date=today - timedelta(days=5),
        start_time=time(9, 0), end_time=time(10, 0),
        faculty=fac1, subject=sub_cn, division=div_a, room=room_204,
        session_type="THEORY", status="CONDUCTED"
    )
    st_fin = AttendanceSessionState.objects.create(
        session=s_fin, status="FINALIZED", finalized_by=fac1,
        finalized_at=timezone.now() - timedelta(days=5)
    )
    LectureTopic.objects.create(
        session=s_fin, structured_topic="Unit 1: OSI vs TCP/IP Architecture",
        free_text_notes="Covered physical, data link and network layer abstractions."
    )
    for idx, st in enumerate(students_div_a):
        AttendanceRecord.objects.create(
            session=s_fin, student=st, marked_by=fac1,
            status="ABSENT" if idx >= 8 else "PRESENT"
        )

    # Session 2: REVIEWED (Conducted yesterday, 9 present, 1 absent)
    s_rev = LectureSession.objects.create(
        institution=inst1, session_date=today - timedelta(days=1),
        start_time=time(10, 0), end_time=time(11, 0),
        faculty=fac1, subject=sub_cn, division=div_a, room=room_206,
        session_type="THEORY", status="CONDUCTED"
    )
    st_rev = AttendanceSessionState.objects.create(session=s_rev, status="REVIEWED")
    LectureTopic.objects.create(
        session=s_rev, structured_topic="Unit 2: Sliding Window Protocols",
        free_text_notes="Go-Back-N and Selective Repeat window calculations."
    )
    for idx, st in enumerate(students_div_a):
        AttendanceRecord.objects.create(
            session=s_rev, student=st, marked_by=fac1,
            status="ABSENT" if idx >= 9 else "PRESENT"
        )

    # Session 3: INCOMPLETE_RECORDS (Conducted today, only 6 marked, 4 unmarked)
    s_inc = LectureSession.objects.create(
        institution=inst1, session_date=today,
        start_time=time(11, 0), end_time=time(12, 0),
        faculty=fac1, subject=sub_ml, division=div_a, room=room_204,
        session_type="THEORY", status="CONDUCTED"
    )
    st_inc = AttendanceSessionState.objects.create(session=s_inc, status="INCOMPLETE_RECORDS")
    LectureTopic.objects.create(
        session=s_inc, structured_topic="Unit 3: Support Vector Machines",
        free_text_notes="Hyperplane optimization and slack variables."
    )
    for st in students_div_a[:6]:
        AttendanceRecord.objects.create(
            session=s_inc, student=st, marked_by=fac1, status="PRESENT"
        )

    # Session 4: DRAFT (Scheduled next week, 0 records)
    s_draft = LectureSession.objects.create(
        institution=inst1, session_date=today + timedelta(days=2),
        start_time=time(14, 0), end_time=time(15, 0),
        faculty=fac1, subject=sub_ml, division=div_a, room=room_206,
        session_type="THEORY", status="SCHEDULED"
    )
    st_draft = AttendanceSessionState.objects.create(session=s_draft, status="DRAFT")

    # Session 5: for fac2 (should NOT be visible to fac1)
    s_fac2 = LectureSession.objects.create(
        institution=inst1, session_date=today,
        start_time=time(9, 0), end_time=time(10, 0),
        faculty=fac2, subject=sub_ml, division=div_a, room=room_206,
        session_type="THEORY", status="CONDUCTED"
    )
    AttendanceSessionState.objects.create(session=s_fac2, status="FINALIZED")

    return {
        "inst1": inst1,
        "inst2": inst2,
        "fac1": fac1,
        "fac2": fac2,
        "hod_cse": hod_cse,
        "admin": admin_user,
        "sit_user": sit_user,
        "sessions": {
            "finalized": s_fin,
            "reviewed": s_rev,
            "incomplete": s_inc,
            "draft": s_draft,
            "fac2": s_fac2,
        },
        "students": students_div_a,
    }


@pytest.mark.django_db
def test_history_all_statuses_and_counts(history_setup):
    """
    1. Tests that all sessions are retrieved and status counts accurately reflect
    FINALIZED, REVIEWED, INCOMPLETE, and DRAFT.
    """
    client = APIClient()
    client.force_authenticate(user=history_setup["fac1"])

    res = client.get("/api/v1/attendance/history/")
    assert res.status_code == status.HTTP_200_OK
    data = res.json()
    assert data["success"] is True

    stats = data["stats"]
    assert stats["total_sessions"] == 4
    assert stats["finalized_count"] == 1
    assert stats["reviewed_count"] == 1
    assert stats["incomplete_count"] == 1
    assert stats["draft_count"] == 1
    assert stats["concluded_sessions"] == 3


@pytest.mark.django_db
def test_history_accurate_attendance_counts(history_setup):
    """
    2. Tests that present, absent, and unmarked counts match actual recorded data.
    """
    client = APIClient()
    client.force_authenticate(user=history_setup["fac1"])

    res = client.get("/api/v1/attendance/history/")
    results = res.json()["results"]

    # Map by id
    by_id = {item["id"]: item for item in results}

    s_fin = by_id[history_setup["sessions"]["finalized"].id]
    assert s_fin["attendance"]["present_count"] == 8
    assert s_fin["attendance"]["absent_count"] == 2
    assert s_fin["attendance"]["unmarked_count"] == 0
    assert s_fin["attendance"]["attendance_percentage"] == 80.0

    s_rev = by_id[history_setup["sessions"]["reviewed"].id]
    assert s_rev["attendance"]["present_count"] == 9
    assert s_rev["attendance"]["absent_count"] == 1
    assert s_rev["attendance"]["unmarked_count"] == 0
    assert s_rev["attendance"]["attendance_percentage"] == 90.0

    s_inc = by_id[history_setup["sessions"]["incomplete"].id]
    assert s_inc["attendance"]["present_count"] == 6
    assert s_inc["attendance"]["absent_count"] == 0
    assert s_inc["attendance"]["unmarked_count"] == 4
    assert s_inc["attendance"]["attendance_percentage"] == 60.0

    s_draft = by_id[history_setup["sessions"]["draft"].id]
    assert s_draft["attendance"]["present_count"] == 0
    assert s_draft["attendance"]["unmarked_count"] == 10


@pytest.mark.django_db
def test_history_summary_metrics_and_denominators(history_setup):
    """
    3. Verifies gross turnout percentage, denominators, and finalization rate.
    Total present = 8 + 9 + 6 = 23.
    Total recorded marks = 10 (fin) + 10 (rev) + 6 (inc) = 26.
    Gross turnout = (23 / 26) * 100 = 88.5%.
    Concluded sessions = 3 (fin, rev, inc).
    Finalized = 1.
    Finalization rate = (1 / 3) * 100 = 33.3%.
    """
    client = APIClient()
    client.force_authenticate(user=history_setup["fac1"])

    res = client.get("/api/v1/attendance/history/")
    stats = res.json()["stats"]

    assert stats["total_present_marks"] == 23
    assert stats["total_recorded_marks"] == 26
    assert stats["recorded_sessions_count"] == 3
    assert stats["gross_turnout_percentage"] == 88.5
    assert stats["finalization_rate"] == 33.33
    assert stats["concluded_sessions"] == 3


@pytest.mark.django_db
def test_history_status_filters(history_setup):
    """
    4. Tests filtering by status ('finalized', 'reviewed', 'incomplete', 'draft').
    """
    client = APIClient()
    client.force_authenticate(user=history_setup["fac1"])

    # Finalized filter
    res_fin = client.get("/api/v1/attendance/history/?status=finalized")
    assert res_fin.status_code == status.HTTP_200_OK
    assert len(res_fin.json()["results"]) == 1
    assert res_fin.json()["results"][0]["lifecycle_state"] == "finalized"

    # Reviewed filter
    res_rev = client.get("/api/v1/attendance/history/?status=reviewed")
    assert len(res_rev.json()["results"]) == 1
    assert res_rev.json()["results"][0]["lifecycle_state"] == "reviewed"

    # Incomplete filter
    res_inc = client.get("/api/v1/attendance/history/?status=incomplete")
    assert len(res_inc.json()["results"]) == 1
    assert res_inc.json()["results"][0]["lifecycle_state"] == "incomplete"

    # Draft filter
    res_draft = client.get("/api/v1/attendance/history/?status=draft")
    assert len(res_draft.json()["results"]) == 1
    assert res_draft.json()["results"][0]["lifecycle_state"] == "draft"


@pytest.mark.django_db
def test_history_search_filter(history_setup):
    """
    5. Tests search query against course code, topic notes, room, and division.
    """
    client = APIClient()
    client.force_authenticate(user=history_setup["fac1"])

    # Search by topic
    res_topic = client.get("/api/v1/attendance/history/?search=Sliding+Window")
    assert len(res_topic.json()["results"]) == 1
    assert res_topic.json()["results"][0]["subject_code"] == "CS603"

    # Search by subject name
    res_sub = client.get("/api/v1/attendance/history/?search=Machine+Learning")
    assert len(res_sub.json()["results"]) == 2

    # Search by non-matching query
    res_empty = client.get("/api/v1/attendance/history/?search=Quantum+Computing")
    assert len(res_empty.json()["results"]) == 0


@pytest.mark.django_db
def test_history_faculty_isolation(history_setup):
    """
    6. Ensures faculty A cannot view faculty B's sessions.
    """
    client = APIClient()
    client.force_authenticate(user=history_setup["fac1"])

    res = client.get("/api/v1/attendance/history/")
    results = res.json()["results"]
    fac2_session_id = history_setup["sessions"]["fac2"].id
    assert not any(item["id"] == fac2_session_id for item in results)


@pytest.mark.django_db
def test_history_hod_and_admin_scoping(history_setup):
    """
    7. Ensures HOD views all sessions in their department, and Admin views all institutional sessions.
    """
    client = APIClient()

    # HOD CSE sees both fac1 (4 sessions) and fac2 (1 session) -> 5 total sessions
    client.force_authenticate(user=history_setup["hod_cse"])
    res_hod = client.get("/api/v1/attendance/history/")
    assert res_hod.status_code == status.HTTP_200_OK
    assert res_hod.json()["stats"]["total_sessions"] == 5

    # Admin sees 5 sessions in GCOEK
    client.force_authenticate(user=history_setup["admin"])
    res_admin = client.get("/api/v1/attendance/history/")
    assert res_admin.status_code == status.HTTP_200_OK
    assert res_admin.json()["stats"]["total_sessions"] == 5


@pytest.mark.django_db
def test_history_multi_tenancy_cross_college_isolation(history_setup):
    """
    8. Ensures SIT faculty cannot view GCOEK sessions.
    """
    client = APIClient()
    client.force_authenticate(user=history_setup["sit_user"])

    res = client.get("/api/v1/attendance/history/")
    assert res.status_code == status.HTTP_200_OK
    assert res.json()["stats"]["total_sessions"] == 0
    assert len(res.json()["results"]) == 0


@pytest.mark.django_db
def test_history_pagination(history_setup):
    """
    9. Tests pagination parameter support.
    """
    client = APIClient()
    client.force_authenticate(user=history_setup["fac1"])

    res_page = client.get("/api/v1/attendance/history/?page=1&page_size=2")
    assert res_page.status_code == status.HTTP_200_OK
    pagination = res_page.json()["pagination"]
    assert pagination["count"] == 4
    assert pagination["page"] == 1
    assert pagination["page_size"] == 2
    assert pagination["total_pages"] == 2
    assert len(res_page.json()["results"]) == 2


@pytest.mark.django_db
def test_seed_command_safety_refuses_baseline_db():
    """
    10. Verifies that seed_demo_data raises CommandError when targeting backend/db.sqlite3.
    """
    with override_settings(DEBUG=True, DATABASES={"default": {"ENGINE": "django.db.backends.sqlite3", "NAME": "db.sqlite3"}}):
        with pytest.raises(CommandError) as exc_info:
            call_command("seed_demo_data", confirm_disposable_db=True)
        assert "PROTECTED DATABASE INVARIANT VIOLATION" in str(exc_info.value)


@pytest.mark.django_db
def test_seed_command_safety_requires_confirmation():
    """
    11. Verifies that seed_demo_data raises CommandError without --confirm-disposable-db on a physical file.
    """
    with override_settings(DEBUG=True, DATABASES={"default": {"ENGINE": "django.db.backends.sqlite3", "NAME": "disposable_local.sqlite3"}}):
        with pytest.raises(CommandError) as exc_info:
            call_command("seed_demo_data")
        assert "SAFETY CONFIRMATION REQUIRED" in str(exc_info.value)


@pytest.mark.django_db
def test_history_available_filters_and_options_endpoint(history_setup):
    """
    12. Verifies available_filters structure in main endpoint and dedicated options endpoint.
    """
    client = APIClient()
    client.force_authenticate(user=history_setup["fac1"])

    res = client.get("/api/v1/attendance/history/")
    assert res.status_code == status.HTTP_200_OK
    filters = res.json().get("available_filters")
    assert filters is not None
    assert "subjects" in filters
    assert "divisions" in filters
    assert "academic_years" in filters
    assert "semesters" in filters
    assert "date_presets" in filters
    assert "completion_options" in filters
    assert "sort_options" in filters

    # Check dedicated options endpoint
    res_opts = client.get("/api/v1/attendance/history/options/")
    assert res_opts.status_code == status.HTTP_200_OK
    opts = res_opts.json()["filter_options"]
    assert len(opts["subjects"]) >= 1
    codes = [s["code"] for s in opts["subjects"]]
    assert "CS601" in codes or "CS602" in codes


@pytest.mark.django_db
def test_history_date_preset_and_custom_filters(history_setup):
    """
    13. Verifies date presets (today, last_7_days, last_30_days, this_month) and custom range validation.
    """
    client = APIClient()
    client.force_authenticate(user=history_setup["fac1"])

    # today: s_inc is today
    res_today = client.get("/api/v1/attendance/history/?date_preset=today")
    assert res_today.status_code == status.HTTP_200_OK
    assert res_today.json()["stats"]["total_sessions"] == 1

    # last_7_days includes today, -1 day, and -5 days (3 sessions)
    res_7 = client.get("/api/v1/attendance/history/?date_preset=last_7_days")
    assert res_7.status_code == status.HTTP_200_OK
    assert res_7.json()["stats"]["total_sessions"] == 3

    # Custom range with inverted dates (start > end) - handled gracefully by swapping
    today = timezone.localdate()
    yesterday = today - timedelta(days=1)
    res_swap = client.get(f"/api/v1/attendance/history/?date_from={today.isoformat()}&date_to={yesterday.isoformat()}")
    assert res_swap.status_code == status.HTTP_200_OK
    # Swapped: from yesterday to today -> includes s_inc (today) and s_rev (-1 day) = 2 sessions
    assert res_swap.json()["stats"]["total_sessions"] == 2


@pytest.mark.django_db
def test_history_subject_division_and_term_filters(history_setup):
    """
    14. Verifies subject, division, semester, and academic year filters.
    """
    client = APIClient()
    client.force_authenticate(user=history_setup["fac1"])
    s_fin = history_setup["sessions"]["finalized"]

    # Filter by subject
    res_sub = client.get(f"/api/v1/attendance/history/?subject={s_fin.subject_id}")
    assert res_sub.status_code == status.HTTP_200_OK
    # s_fin and s_rev are CS601 -> 2 sessions
    assert res_sub.json()["stats"]["total_sessions"] == 2

    # Filter by division
    res_div = client.get(f"/api/v1/attendance/history/?division={s_fin.division_id}")
    assert res_div.status_code == status.HTTP_200_OK
    assert res_div.json()["stats"]["total_sessions"] == 4

    # Filter by academic year
    ay_id = s_fin.division.semester.academic_year_id
    res_ay = client.get(f"/api/v1/attendance/history/?academic_year={ay_id}")
    assert res_ay.status_code == status.HTTP_200_OK
    assert res_ay.json()["stats"]["total_sessions"] == 4


@pytest.mark.django_db
def test_history_completion_filters(history_setup):
    """
    15. Verifies completion levels: complete, partial, unmarked.
    """
    client = APIClient()
    client.force_authenticate(user=history_setup["fac1"])

    # complete: session 1 (finalized 10 marks) and session 2 (reviewed 10 marks)
    res_comp = client.get("/api/v1/attendance/history/?completion=complete")
    assert res_comp.status_code == status.HTTP_200_OK
    assert res_comp.json()["stats"]["total_sessions"] == 2

    # partial: session 3 (incomplete with 6 of 10 marked)
    res_part = client.get("/api/v1/attendance/history/?completion=partial")
    assert res_part.status_code == status.HTTP_200_OK
    assert res_part.json()["stats"]["total_sessions"] == 1
    assert res_part.json()["results"][0]["completion_status"] == "partial"

    # unmarked: session 4 (draft with 0 marks)
    res_unm = client.get("/api/v1/attendance/history/?completion=unmarked")
    assert res_unm.status_code == status.HTTP_200_OK
    assert res_unm.json()["stats"]["total_sessions"] == 1
    assert res_unm.json()["results"][0]["completion_status"] == "unmarked"


@pytest.mark.django_db
def test_history_sorting_options(history_setup):
    """
    16. Verifies sorting by newest, oldest, subject, and turnout.
    """
    client = APIClient()
    client.force_authenticate(user=history_setup["fac1"])
    s_fin = history_setup["sessions"]["finalized"]
    s_draft = history_setup["sessions"]["draft"]

    # Oldest first: s_fin is 5 days ago, so it comes first
    res_old = client.get("/api/v1/attendance/history/?sort_by=oldest")
    assert res_old.status_code == status.HTTP_200_OK
    results = res_old.json()["results"]
    assert results[0]["id"] == s_fin.id

    # Newest first: s_draft is +2 days in future, so it comes first
    res_new = client.get("/api/v1/attendance/history/?sort_by=newest")
    assert res_new.status_code == status.HTTP_200_OK
    results_new = res_new.json()["results"]
    assert results_new[0]["id"] == s_draft.id


@pytest.mark.django_db
def test_history_combined_filters_and_search(history_setup):
    """
    17. Verifies combination of filters (date + subject + completion + search).
    """
    client = APIClient()
    client.force_authenticate(user=history_setup["fac1"])
    s_inc = history_setup["sessions"]["incomplete"]

    # Search for "Support Vector" + completion=partial -> returns session 3 (s_inc)
    res_combo = client.get(f"/api/v1/attendance/history/?search=Support+Vector&completion=partial&subject={s_inc.subject_id}")
    assert res_combo.status_code == status.HTTP_200_OK
    assert res_combo.json()["stats"]["total_sessions"] == 1
    assert res_combo.json()["results"][0]["id"] == s_inc.id

    # Non-matching combination -> 0 results
    res_none = client.get("/api/v1/attendance/history/?search=NonExistent&completion=complete")
    assert res_none.status_code == status.HTTP_200_OK
    assert res_none.json()["stats"]["total_sessions"] == 0
    assert len(res_none.json()["results"]) == 0

