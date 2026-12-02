"""
R7 & R8 Security Probe Regression Suite (Probes P06 & P09).
"""

from datetime import date
import pytest
from rest_framework.test import APIClient
from apps.academics.models import AcademicYear, Department, Division, Program, Semester, Subject
from apps.accounts.models import User, UserToken
from apps.faculty.models import FacultyAssignment
from apps.institutions.models import Institution
from apps.students.models import Student
from apps.timetable.models import DepartmentTimetableProposal


def _client(user):
    c = APIClient()
    c.credentials(HTTP_AUTHORIZATION=f"Bearer {UserToken.generate(user).key}")
    return c


@pytest.mark.django_db
def test_probe_p06_cannot_publish_proposal_from_draft():
    inst = Institution.objects.get_or_create(code="GCOEK", defaults={"name": "GCOEK", "slug": "gcoek"})[0]
    dept = Department.objects.create(name="CS", code="CS", institution=inst)
    ay = AcademicYear.objects.create(institution=inst, name="2026-27", start_date=date(2026, 7, 1), end_date=date(2027, 5, 31))
    prog = Program.objects.create(department=dept, name="BTech CS", code="BTCS")
    sem = Semester.objects.create(program=prog, academic_year=ay, semester_number=3, term_type="ODD")
    div = Division.objects.create(semester=sem, name="CS-A")
    hod = User.objects.create_user(email="hod@gcoek.edu", full_name="HOD CS", role="HOD", institution=inst, department=dept)

    office = User.objects.create_user(email="office@gcoek.edu", full_name="Office", role="INSTITUTE_OFFICE", institution=inst)

    prop = DepartmentTimetableProposal.objects.create(
        institution=inst, department=dept, academic_year=ay, semester=sem, division=div,
        title="Draft Proposal", created_by=hod, status="DEPARTMENT_DRAFT",
    )

    c_hod = _client(hod)
    resp_hod = c_hod.post(f"/api/v1/timetable/proposals/{prop.id}/publish/")
    assert resp_hod.status_code == 403

    c_office = _client(office)
    resp = c_office.post(f"/api/v1/timetable/proposals/{prop.id}/publish/")
    assert resp.status_code == 409
    assert resp.data["code"] == "ILLEGAL_TRANSITION"
    prop.refresh_from_db()
    assert prop.status == "DEPARTMENT_DRAFT"


@pytest.mark.django_db
def test_probe_p09_intervention_rejects_arbitrary_external_email(settings):
    settings.EMAIL_PROVIDER = "console"
    settings.EMAIL_BACKEND = "django.core.mail.backends.console.EmailBackend"
    inst = Institution.objects.get_or_create(code="GCOEK", defaults={"name": "GCOEK", "slug": "gcoek"})[0]
    dept = Department.objects.create(name="CS", code="CS", institution=inst)
    ay = AcademicYear.objects.create(institution=inst, name="2026-27", start_date=date(2026, 7, 1), end_date=date(2027, 5, 31))
    prog = Program.objects.create(department=dept, name="BTech CS", code="BTCS")
    sem = Semester.objects.create(program=prog, academic_year=ay, semester_number=3, term_type="ODD")
    div = Division.objects.create(semester=sem, name="CS-A")
    subj = Subject.objects.create(institution=inst, department=dept, semester=sem, name="DSA", code="CS201")
    fac = User.objects.create_user(email="fac@gcoek.edu", full_name="Fac", role="FACULTY", institution=inst, department=dept)
    FacultyAssignment.objects.create(faculty=fac, subject=subj, division=div, academic_year=ay, is_primary=True, is_active=True)
    stud = Student.objects.create(institution=inst, prn="2301", roll_number="1", full_name="S1", official_email="s1@gcoek.edu", division=div)

    c_fac = _client(fac)
    r_bad = c_fac.post(
        "/api/v1/notifications/intervention/send/",
        {
            "student_id": stud.id,
            "recipient_type": "STUDENT",
            "recipient_email": "anyone@external-example.invalid",
            "subject_line": "Notice",
            "message_body": "Arbitrary external body",
        },
        format="json",
    )
    assert r_bad.status_code == 400

    r_ok = c_fac.post(
        "/api/v1/notifications/intervention/send/",
        {
            "student_id": stud.id,
            "recipient_type": "STUDENT",
            "recipient_email": "s1@gcoek.edu",
            "subject_line": "Attendance Notice",
            "message_body": "Please meet your faculty adviser.",
        },
        format="json",
    )
    assert r_ok.status_code == 201


@pytest.mark.django_db
def test_r7_proposal_optimistic_concurrency_returns_409():
    inst = Institution.objects.get_or_create(code="GCOEK", defaults={"name": "GCOEK", "slug": "gcoek"})[0]
    dept = Department.objects.create(name="CS-OC", code="CSOC", institution=inst)
    ay = AcademicYear.objects.create(institution=inst, name="2026-27", start_date=date(2026, 7, 1), end_date=date(2027, 5, 31))
    prog = Program.objects.create(department=dept, name="BTech CS", code="BTCSOC")
    sem = Semester.objects.create(program=prog, academic_year=ay, semester_number=3, term_type="ODD")
    div = Division.objects.create(semester=sem, name="CS-A")
    hod = User.objects.create_user(email="hod_oc@gcoek.edu", full_name="HOD OC", role="HOD", institution=inst, department=dept)

    prop = DepartmentTimetableProposal.objects.create(
        institution=inst, department=dept, academic_year=ay, semester=sem, division=div,
        title="OC Proposal", created_by=hod, status="DEPARTMENT_DRAFT", version=2,
    )

    c_hod = _client(hod)
    r_missing = c_hod.patch(
        f"/api/v1/timetable/proposals/{prop.id}/",
        {"title": "Missing Precondition"},
        format="json",
    )
    assert r_missing.status_code == 428

    r_stale = c_hod.patch(
        f"/api/v1/timetable/proposals/{prop.id}/",
        {"title": "Stale Edit", "version": 1},
        format="json",
    )
    assert r_stale.status_code == 409

    r_ok = c_hod.patch(
        f"/api/v1/timetable/proposals/{prop.id}/",
        {"title": "Fresh Edit", "version": 2},
        format="json",
    )
    assert r_ok.status_code == 200
    prop.refresh_from_db()
    assert prop.version == 3


@pytest.mark.django_db
def test_r8_bulk_intervention_enforces_cap():
    inst = Institution.objects.get_or_create(code="GCOEK", defaults={"name": "GCOEK", "slug": "gcoek"})[0]
    dept = Department.objects.create(name="CS-BK", code="CSBK", institution=inst)
    hod = User.objects.create_user(email="hod_bk@gcoek.edu", full_name="HOD BK", role="HOD", institution=inst, department=dept)
    c_hod = _client(hod)

    resp = c_hod.post(
        "/api/v1/notifications/intervention/bulk-send/",
        {"student_ids": list(range(1, 105)), "recipient_category": "STUDENT"},
        format="json",
    )
    assert resp.status_code == 400
    assert resp.data["error"] == "BULK_LIMIT_EXCEEDED"


@pytest.mark.django_db
def test_sec_v01_cannot_bypass_workflow_or_finalize_as_faculty():
    inst = Institution.objects.get_or_create(code="GCOEK", defaults={"name": "GCOEK", "slug": "gcoek"})[0]
    dept = Department.objects.create(name="CS-V08", code="CSV08", institution=inst)
    ay = AcademicYear.objects.create(institution=inst, name="2026-27", start_date=date(2026, 7, 1), end_date=date(2027, 5, 31))
    prog = Program.objects.create(department=dept, name="BTech CS", code="BTCSV08")
    sem = Semester.objects.create(program=prog, academic_year=ay, semester_number=3, term_type="ODD")
    div = Division.objects.create(semester=sem, name="CS-A")
    hod = User.objects.create_user(email="hod_v08@gcoek.edu", full_name="HOD V08", role="HOD", institution=inst, department=dept)
    fac = User.objects.create_user(email="fac_v08@gcoek.edu", full_name="Fac V08", role="FACULTY", institution=inst, department=dept)

    prop = DepartmentTimetableProposal.objects.create(
        institution=inst,
        department=dept,
        academic_year=ay,
        semester=sem,
        division=div,
        title="Bypass Proposal",
        created_by=hod,
        status="DEPARTMENT_DRAFT",
        proposed_slots=[{"id": "s1", "faculty_id": fac.id}],
    )

    # V08: HOD cannot finalize_department from DEPARTMENT_DRAFT
    c_hod = _client(hod)
    r_hod = c_hod.post(f"/api/v1/timetable/proposals/{prop.id}/finalize_department/")
    assert r_hod.status_code == 409
    assert r_hod.data["code"] == "ILLEGAL_TRANSITION"

    # V08a: Faculty listed in proposed_slots cannot finalize_department even in FACULTY_COORDINATION
    prop.status = "FACULTY_COORDINATION"
    prop.save(update_fields=["status"])
    c_fac = _client(fac)
    r_fac = c_fac.post(f"/api/v1/timetable/proposals/{prop.id}/finalize_department/")
    assert r_fac.status_code == 403


@pytest.mark.django_db
def test_sec_v02_interventions_reject_unverified_guardians_and_arbitrary_staff(settings):
    from apps.students.models import GuardianContact

    settings.EMAIL_PROVIDER = "console"
    settings.EMAIL_BACKEND = "django.core.mail.backends.console.EmailBackend"
    inst = Institution.objects.get_or_create(code="GCOEK", defaults={"name": "GCOEK", "slug": "gcoek"})[0]
    dept = Department.objects.create(name="CS-V10", code="CSV10", institution=inst)
    ay = AcademicYear.objects.create(institution=inst, name="2026-27", start_date=date(2026, 7, 1), end_date=date(2027, 5, 31))
    prog = Program.objects.create(department=dept, name="BTech CS", code="BTCSV10")
    sem = Semester.objects.create(program=prog, academic_year=ay, semester_number=3, term_type="ODD")
    div = Division.objects.create(semester=sem, name="CS-A")
    subj = Subject.objects.create(institution=inst, department=dept, semester=sem, name="OS", code="CS301")
    fac = User.objects.create_user(email="fac_v10@gcoek.edu", full_name="Fac V10", role="FACULTY", institution=inst, department=dept)
    unrelated_staff = User.objects.create_user(email="other_staff@gcoek.edu", full_name="Other Staff", role="FACULTY", institution=inst, department=dept)
    FacultyAssignment.objects.create(faculty=fac, subject=subj, division=div, academic_year=ay, is_primary=True, is_active=True)

    stud = Student.objects.create(
        institution=inst,
        prn="2310",
        roll_number="10",
        full_name="S10",
        official_email="s10@gcoek.edu",
        parent_email="legacy.unverified@example.com",
        division=div,
    )
    # Unconsented verified guardian should still be rejected
    GuardianContact.objects.create(
        institution=inst,
        student=stud,
        relationship="FATHER",
        full_name="Unconsented",
        email="unconsented@example.com",
        is_verified=True,
        consent_given=False,
    )

    c_fac = _client(fac)
    # 1. Legacy unverified parent_email rejected
    r1 = c_fac.post("/api/v1/notifications/intervention/send/", {
        "student_id": stud.id,
        "recipient_type": "PARENT",
        "recipient_email": "legacy.unverified@example.com",
        "subject_line": "Notice",
        "message_body": "Test",
    }, format="json")
    assert r1.status_code == 400

    # 2. Unconsented guardian rejected
    r2 = c_fac.post("/api/v1/notifications/intervention/send/", {
        "student_id": stud.id,
        "recipient_type": "PARENT",
        "recipient_email": "unconsented@example.com",
        "subject_line": "Notice",
        "message_body": "Test",
    }, format="json")
    assert r2.status_code == 400

    # 3. Unrelated staff rejected
    r3 = c_fac.post("/api/v1/notifications/intervention/send/", {
        "student_id": stud.id,
        "recipient_type": "FACULTY",
        "recipient_email": unrelated_staff.email,
        "subject_line": "Notice",
        "message_body": "Test",
    }, format="json")
    assert r3.status_code == 400

    # 4. Bulk PARENT skips student without verified+consented GuardianContact
    hod = User.objects.create_user(email="hod_v10@gcoek.edu", full_name="HOD V10", role="HOD", institution=inst, department=dept)
    c_hod = _client(hod)
    r_bulk = c_hod.post("/api/v1/notifications/intervention/bulk-send/", {
        "student_ids": [stud.id],
        "recipient_category": "PARENT",
    }, format="json")
    assert r_bulk.status_code == 200
    assert r_bulk.data["summary"]["sent_count"] == 0
    assert r_bulk.data["summary"]["skipped_missing_count"] == 1
