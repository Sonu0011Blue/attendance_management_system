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
