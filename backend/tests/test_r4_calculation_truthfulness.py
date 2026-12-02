"""
R4 Attendance Calculation Unification & Report Truthfulness Regression Suite.

Covers Probe P08 / GAP-RPT-01 (no fabricated analytics fallbacks),
unrounded threshold comparison, and cross-surface calculation parity.
"""

from datetime import date, time
import pytest
from apps.academics.models import AcademicYear, Department, Division, Program, Semester, Subject
from apps.accounts.models import User
from apps.attendance.models import AttendanceRecord
from apps.attendance.services import calculate_student_attendance
from apps.institutions.models import Institution
from apps.reports.services import build_executive_analytics
from apps.rooms.models import Room
from apps.students.history_services import get_student_detailed_profile
from apps.students.models import Student
from apps.timetable.models import LectureSession


@pytest.mark.django_db
def test_probe_p08_no_fabricated_fallbacks_when_empty():
    inst = Institution.objects.get_or_create(code="GCOEK", defaults={"name": "GCOEK", "slug": "gcoek"})[0]
    data = build_executive_analytics(institution=inst)
    viz = data["visualizations"]
    assert viz["attendance_trend"] == []
    for row in viz["multi_year_analysis"]:
        assert row["average_attendance"] is None


@pytest.mark.django_db
def test_r4_unrounded_threshold_and_cross_surface_parity():
    inst = Institution.objects.get_or_create(code="GCOEK", defaults={"name": "GCOEK", "slug": "gcoek"})[0]
    dept = Department.objects.create(name="CS", code="CS", institution=inst)
    ay = AcademicYear.objects.create(institution=inst, name="2026-27", start_date=date(2026, 7, 1), end_date=date(2027, 5, 31))
    prog = Program.objects.create(department=dept, name="BTech CS", code="BTCS")
    sem = Semester.objects.create(program=prog, academic_year=ay, semester_number=3, term_type="ODD")
    div = Division.objects.create(semester=sem, name="CS-A")
    subj = Subject.objects.create(institution=inst, department=dept, semester=sem, name="DSA", code="CS201")
    room = Room.objects.create(institution=inst, name="R101", room_type="CLASSROOM", capacity=60)
    fac = User.objects.create_user(email="fac@gcoek.edu", full_name="Fac", role="FACULTY", institution=inst, department=dept)
    stud = Student.objects.create(institution=inst, prn="2301", roll_number="1", full_name="S1", official_email="s1@gcoek.edu", division=div)

    # 3 attended out of 4 conducted = 75.00% -> compliant
    # Create 2 conducted sessions: 1 present, 1 unmarked -> 1/2 = 50.00% (not 100.00%!)
    for idx in range(2):
        sess = LectureSession.objects.create(
            institution=inst, division=div, subject=subj, faculty=fac, room=room,
            session_date=date(2026, 10, 10 + idx), start_time=time(10, 0), end_time=time(11, 0),
            status="CONDUCTED",
        )
        if idx == 0:
            AttendanceRecord.objects.create(session=sess, student=stud, status="PRESENT", marked_by=fac)

    calc = calculate_student_attendance(stud, subject_id=subj.id, use_cache=False)
    assert calc["overall_percentage"] == 50.00
    assert calc["is_deficient"] is True

    hist = get_student_detailed_profile(stud)
    sub_row = next(r for r in hist["subject_breakdown"] if r["subject_code"] == "CS201")
    assert sub_row["attendance_percentage"] == calc["overall_percentage"]

    # V13 cross-surface parity: executive analytics and statutory reports must agree (50.0%, 1 defaulter)
    from apps.reports.services import build_executive_analytics, build_statutory_report_data
    exec_data = build_executive_analytics(inst, filters={})
    assert exec_data["metrics"]["overall_attendance_percentage"] == 50.0
    assert exec_data["metrics"]["total_defaulters"] == 1

    def_report = build_statutory_report_data(inst, params={"report_type": "defaulter"})
    assert len(def_report["rows"]) == 1
    assert "50.00%" in def_report["rows"][0]["cells"][5]

    stud_report = build_statutory_report_data(inst, params={"report_type": "student", "division_id": div.id})
    assert len(stud_report["rows"]) == 1
    assert "50.00%" in stud_report["rows"][0]["cells"][-1]


@pytest.mark.django_db
def test_b2_b3_golden_dataset_parity_and_verified_guardian_in_defaulter_report():
    from rest_framework.test import APIClient
    from apps.accounts.models import UserToken
    from apps.students.models import GuardianContact

    inst = Institution.objects.get_or_create(code="GCOEK", defaults={"name": "GCOEK", "slug": "gcoek"})[0]
    dept = Department.objects.create(name="IT", code="IT", institution=inst)
    ay = AcademicYear.objects.create(institution=inst, name="2026-27", start_date=date(2026, 7, 1), end_date=date(2027, 5, 31))
    prog = Program.objects.create(department=dept, name="BTech IT", code="BTIT")
    sem = Semester.objects.create(program=prog, academic_year=ay, semester_number=5, term_type="ODD")
    div = Division.objects.create(semester=sem, name="IT-A")
    subj = Subject.objects.create(institution=inst, department=dept, semester=sem, name="CN", code="IT501")
    room = Room.objects.create(institution=inst, name="R202", room_type="CLASSROOM", capacity=60)
    fac = User.objects.create_user(email="fac_g@gcoek.edu", full_name="Fac G", role="FACULTY", institution=inst, department=dept)
    principal = User.objects.create_user(email="prin_g@gcoek.edu", full_name="Prin G", role="PRINCIPAL", institution=inst)

    # s1 has ONLY unverified legacy parent_email -> must NOT appear as verified in defaulter report
    s1 = Student.objects.create(
        institution=inst, prn="230101", roll_number="1", full_name="Golden A",
        official_email="ga@gcoek.edu", parent_email="legacy.unverified@example.com", division=div,
    )
    # s2 has a verified + consented GuardianContact
    s2 = Student.objects.create(
        institution=inst, prn="230102", roll_number="2", full_name="Golden B",
        official_email="gb@gcoek.edu", division=div,
    )
    GuardianContact.objects.create(
        institution=inst, student=s2, relationship="MOTHER", full_name="Verified Mom",
        email="verified.mom@example.com", is_verified=True, consent_given=True, is_primary=True,
    )

    # 3 conducted sessions: s1 attends 2 (66.67% deficient), s2 attends 3 (100.00% compliant)
    for idx in range(3):
        sess = LectureSession.objects.create(
            institution=inst, division=div, subject=subj, faculty=fac, room=room,
            session_date=date(2026, 10, 1 + idx), start_time=time(10, 0), end_time=time(11, 0),
            status="CONDUCTED",
        )
        AttendanceRecord.objects.create(session=sess, student=s2, status="PRESENT", marked_by=fac)
        AttendanceRecord.objects.create(
            session=sess, student=s1, status="PRESENT" if idx < 2 else "ABSENT", marked_by=fac
        )

    # 1. Engine & Profile
    c1 = calculate_student_attendance(s1, use_cache=False)
    assert c1["overall_percentage"] == 66.67
    assert c1["is_deficient"] is True
    p1 = get_student_detailed_profile(s1)
    assert p1["overall_metrics"]["overall_percentage"] == 66.67

    # 2. Executive analytics (5/6 = 83.33%)
    exec_data = build_executive_analytics(inst, filters={})
    assert exec_data["metrics"]["overall_attendance_percentage"] == 83.33
    assert exec_data["metrics"]["total_defaulters"] == 1

    # 3. Institution summary / defaulter endpoint (B2 + B3)
    client = APIClient()
    client.credentials(HTTP_AUTHORIZATION=f"Bearer {UserToken.generate(principal).key}")
    resp = client.get("/api/v1/reports/institution-summary/")
    assert resp.status_code == 200
    body = resp.json()
    assert body["metrics"]["overall_attendance_percentage"] == 83.33
    assert body["metrics"]["total_defaulters"] == 1
    rows_by_prn = {r["prn"]: r for r in body["defaulters"]}
    assert rows_by_prn["230101"]["attendance_pct"] == 66.67
    assert rows_by_prn["230101"]["has_parent_email"] is False
    assert rows_by_prn["230101"]["parent_email"] is None
    assert "230102" not in rows_by_prn

    # Verify student_summaries (if present) or verified GuardianContact on s2
    if "student_summaries" in body:
        all_by_prn = {r["prn"]: r for r in body["student_summaries"]}
        assert all_by_prn["230102"]["attendance_pct"] == 100.0
        assert all_by_prn["230102"]["has_parent_email"] is True
        assert all_by_prn["230102"]["parent_email"] == "verified.mom@example.com"


@pytest.mark.django_db
def test_phase2_golden_dataset_full_surface_parity():
    """
    Phase 2 (GAP-ATT-01 / INST-05) Golden Dataset Parity Test:
    Covers:
    - Mid-term joiner (DivisionEnrollment start_date)
    - Batch change (prior LAB batch record preserved + current LAB batch)
    - Unmarked sessions (counted in denominator as non-attended)
    - Zero-session subject (returns None / 'No sessions held', never 100.0%, non-deficient)
    Asserts 100% identical percentages, counts, and defaulter sets across:
    engine (single + bulk), student metrics API, student profile API,
    institution-summary API, monthly CSV report, and statutory report.
    """
    from apps.academics.models import AcademicYear, Department, Division, Program, Semester, Subject
    from apps.accounts.models import User, UserToken
    from apps.attendance.models import AttendanceRecord
    from apps.attendance.services import calculate_bulk_student_attendance, calculate_student_attendance
    from apps.institutions.models import Institution
    from apps.reports.services import build_statutory_report_data
    from apps.reports.views import build_report_data
    from apps.rooms.models import Room
    from apps.students.models import DivisionEnrollment, Student
    from apps.timetable.models import LectureSession
    from rest_framework.test import APIClient

    inst = Institution.objects.get_or_create(
        code="GCOEK",
        defaults={"name": "GCOEK", "slug": "gcoek", "statutory_attendance_threshold": 75.0},
    )[0]
    dept = Department.objects.create(name="CSE-G", code="CSEG", institution=inst)
    ay = AcademicYear.objects.create(institution=inst, name="2026-27", start_date=date(2026, 7, 1), end_date=date(2027, 5, 31))
    prog = Program.objects.create(department=dept, name="BTech CSE", code="BTCSEG")
    sem = Semester.objects.create(program=prog, academic_year=ay, semester_number=3, term_type="ODD")
    div = Division.objects.create(semester=sem, name="CSE-G")
    sub_active = Subject.objects.create(institution=inst, department=dept, semester=sem, name="Algorithms", code="CS301G")
    sub_zero = Subject.objects.create(institution=inst, department=dept, semester=sem, name="Seminar", code="CS302G")
    room = Room.objects.create(institution=inst, name="G101", room_type="CLASSROOM", capacity=60)
    faculty = User.objects.create_user(email="fac_g@gcoek.edu", full_name="Fac G", role="FACULTY", institution=inst, department=dept)
    principal = User.objects.create_user(email="prin_g@gcoek.edu", full_name="Prin G", role="PRINCIPAL", institution=inst)

    # s1: regular student, batch B1, 3 conducted sessions (2 present, 1 unmarked) -> 66.67% DEFICIENT
    s1 = Student.objects.create(institution=inst, prn="24G01", roll_number="01", full_name="Regular", official_email="g1@gcoek.edu", division=div, batch="B1")
    # s2: mid-term joiner (joined 2026-10-05), batch B2, 2 conducted sessions after join (2 present) -> 100.0% COMPLIANT
    s2 = Student.objects.create(institution=inst, prn="24G02", roll_number="02", full_name="MidTerm", official_email="g2@gcoek.edu", division=div, batch="B2")
    DivisionEnrollment.objects.create(student=s2, division=div, academic_year=ay, start_date=date(2026, 10, 5))
    # s3: batch-changed student (now B2, had record in B1 lab session) -> 3 conducted (2 present, 1 absent) -> 66.67% DEFICIENT
    s3 = Student.objects.create(institution=inst, prn="24G03", roll_number="03", full_name="BatchChange", official_email="g3@gcoek.edu", division=div, batch="B2")
    # s4: student in zero-session division
    div_empty = Division.objects.create(semester=sem, name="CSE-EMPTY")
    s4 = Student.objects.create(institution=inst, prn="24G04", roll_number="04", full_name="ZeroSess", official_email="g4@gcoek.edu", division=div_empty, batch="B1")

    t1 = LectureSession.objects.create(institution=inst, division=div, subject=sub_active, faculty=faculty, room=room, session_date=date(2026, 10, 1), start_time=time(9, 0), end_time=time(10, 0), session_type="THEORY", status="CONDUCTED")
    t2 = LectureSession.objects.create(institution=inst, division=div, subject=sub_active, faculty=faculty, room=room, session_date=date(2026, 10, 6), start_time=time(9, 0), end_time=time(10, 0), session_type="THEORY", status="CONDUCTED")
    l1_b1 = LectureSession.objects.create(institution=inst, division=div, subject=sub_active, faculty=faculty, room=room, session_date=date(2026, 10, 7), start_time=time(11, 0), end_time=time(12, 0), session_type="LAB", batch="B1", status="CONDUCTED")
    l2_b2 = LectureSession.objects.create(institution=inst, division=div, subject=sub_active, faculty=faculty, room=room, session_date=date(2026, 10, 8), start_time=time(11, 0), end_time=time(12, 0), session_type="LAB", batch="B2", status="CONDUCTED")

    # Marks
    AttendanceRecord.objects.create(session=t1, student=s1, status="PRESENT", marked_by=faculty)
    AttendanceRecord.objects.create(session=t2, student=s1, status="PRESENT", marked_by=faculty)
    # l1_b1 unmarked for s1 -> counts in denominator (2/3 = 66.67%)

    AttendanceRecord.objects.create(session=t2, student=s2, status="PRESENT", marked_by=faculty)
    AttendanceRecord.objects.create(session=l2_b2, student=s2, status="PRESENT", marked_by=faculty)

    AttendanceRecord.objects.create(session=t1, student=s3, status="PRESENT", marked_by=faculty)
    AttendanceRecord.objects.create(session=t2, student=s3, status="ABSENT", marked_by=faculty)
    AttendanceRecord.objects.create(session=l1_b1, student=s3, status="PRESENT", marked_by=faculty)  # prior B1 lab
    AttendanceRecord.objects.create(session=l2_b2, student=s3, status="ABSENT", marked_by=faculty)  # current B2 lab -> 2/4 = 50.0%

    students = [s1, s2, s3, s4]
    bulk = calculate_bulk_student_attendance(students, threshold=75.0)

    expected_defaulters = set()
    for st in students:
        single = calculate_student_attendance(st, use_cache=False, threshold=75.0)
        b = bulk[st.id]
        assert b["total_conducted"] == single["total_conducted"]
        assert b["total_attended"] == single["total_attended"]
        assert b["overall_percentage"] == single["overall_percentage"]
        assert b["is_deficient"] == single["is_deficient"]
        if single["is_deficient"]:
            expected_defaulters.add(st.prn)

    assert expected_defaulters == {"24G01", "24G03"}
    assert bulk[s4.id]["overall_percentage"] is None
    assert bulk[s4.id]["display_status"] == "No sessions held"
    assert bulk[s4.id]["is_deficient"] is False

    # Zero-session subject on s1 must also return None / No sessions held
    zero_subj_metrics = calculate_student_attendance(s1, subject_id=sub_zero.id, use_cache=False)
    assert zero_subj_metrics["overall_percentage"] is None
    assert zero_subj_metrics["display_status"] == "No sessions held"
    assert zero_subj_metrics["is_deficient"] is False

    # API parity: student metrics + profile + institution-summary
    client = APIClient()
    client.credentials(HTTP_AUTHORIZATION=f"Bearer {UserToken.generate(principal).key}")

    for st in students:
        m_resp = client.get(f"/api/v1/attendance/students/{st.id}/metrics/").json()
        p_resp = client.get(f"/api/v1/students/{st.id}/profile/").json()
        assert m_resp["metrics"]["overall_percentage"] == bulk[st.id]["overall_percentage"]
        assert p_resp["overall_metrics"]["overall_percentage"] == bulk[st.id]["overall_percentage"]
        assert p_resp["overall_metrics"]["is_deficient"] == bulk[st.id]["is_deficient"]

    summary_resp = client.get("/api/v1/reports/institution-summary/").json()
    summary_defaulters = {d["prn"] for d in summary_resp["defaulters"]}
    assert summary_defaulters == expected_defaulters
    if "student_summaries" in summary_resp:
        all_summary = {r["prn"]: r for r in summary_resp["student_summaries"]}
        assert all_summary["24G04"]["attendance_pct"] is None

    # Monthly report builder parity
    _, _, _, _, rows_div = build_report_data(div.id)
    by_roll = {r[0]: r for r in rows_div}
    assert by_roll["01"][8] == "66.67%"
    assert by_roll["01"][9] == "DEFICIENT"
    assert by_roll["02"][8] == "100.00%"
    assert by_roll["02"][9] == "NORMAL"
    assert by_roll["03"][8] == "50.00%"
    assert by_roll["03"][9] == "DEFICIENT"

    _, _, _, _, rows_empty = build_report_data(div_empty.id)
    assert rows_empty[0][8] == "No sessions held"
    assert rows_empty[0][9] == "No sessions held"

    # Statutory defaulter report parity
    stat_def = build_statutory_report_data(inst, params={"report_type": "defaulter"}, user=principal)
    stat_prns = {r["cells"][1] for r in stat_def["rows"]}
    assert stat_prns == expected_defaulters
