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

    prop = DepartmentTimetableProposal.objects.create(
        institution=inst, department=dept, academic_year=ay, semester=sem, division=div,
        title="Draft Proposal", created_by=hod, status="DEPARTMENT_DRAFT",
    )

    c_hod = _client(hod)
    resp = c_hod.post(f"/api/v1/timetable/proposals/{prop.id}/publish/")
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
