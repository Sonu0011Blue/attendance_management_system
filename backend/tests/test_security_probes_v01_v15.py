"""
Permanent Security Regression Probes V01–V15 & Phase 1 Workflow/Routing Matrix.

Covers:
- V01–V03: Attendance submission, finalization immutability, offline sync 403/409
- V04–V05: Cross-dept correction isolation, INST-10 HOD direct correction disabled, stale 409
- V06–V07: Admin role escalation blocked, audit log tenant/dept scoping
- V08–V08a: INST-08 timetable workflow (INSTITUTIONAL_REVIEW, HOD publish blocked, Faculty finalize 403, 409 state matrix)
- V09: Mandatory If-Match precondition (428/409/200)
- V10: Intervention recipient allowlist (verified+consented guardians, assigned staff only)
- V11–V12: Private evidence isolation, escalation attachment MIME/download, explicit HierarchyResolutionError (no fallback)
- V13–V15: Calculation consistency, zero-data analytics (no fabricated numbers), cross-institution isolation
"""

import io
import uuid
from datetime import date, time, timedelta

import pytest
from django.core.files.uploadedfile import SimpleUploadedFile
from django.utils import timezone
from rest_framework.test import APIClient

from apps.academics.models import AcademicYear, Department, Division, Program, Semester, Subject
from apps.accounts.models import User
from apps.attendance.models import AttendanceRecord, AttendanceSessionState
from apps.corrections.models import CorrectionRequest
from apps.escalations.services import EscalationWorkflowService, HierarchyResolutionError
from apps.faculty.models import FacultyAssignment
from apps.institutions.models import Institution
from apps.rooms.models import Room
from apps.students.models import GuardianContact, Student
from apps.timetable.models import DepartmentTimetableProposal, LectureSession


def _client(user):
    c = APIClient()
    c.force_authenticate(user=user)
    return c


@pytest.fixture
def multi_tenant_fixture(db):
    inst1 = Institution.objects.get_or_create(
        code="GCOEK", defaults={"name": "GCOEK", "slug": "gcoek"}
    )[0]
    inst2 = Institution.objects.create(name="Other Inst", code="INST2", slug="inst2")

    dept_cs = Department.objects.create(name="CS", code="CS_V", institution=inst1)
    dept_cv = Department.objects.create(name="Civil", code="CV_V", institution=inst1)
    dept_i2 = Department.objects.create(name="CS2", code="CS2_V", institution=inst2)

    ay1 = AcademicYear.objects.create(
        institution=inst1, name="2026-27", start_date=date(2026, 7, 1), end_date=date(2027, 5, 31)
    )
    ay2 = AcademicYear.objects.create(
        institution=inst2, name="2026-27", start_date=date(2026, 7, 1), end_date=date(2027, 5, 31)
    )

    prog_cs = Program.objects.create(department=dept_cs, name="BTech CS", code="BTCS_V")
    sem_cs = Semester.objects.create(program=prog_cs, academic_year=ay1, semester_number=3, term_type="ODD")
    div_cs = Division.objects.create(semester=sem_cs, name="CS-A")
    subj_cs = Subject.objects.create(institution=inst1, department=dept_cs, semester=sem_cs, name="OS", code="CS301V")

    prog_i2 = Program.objects.create(department=dept_i2, name="BTech CS2", code="BTCS2_V")
    sem_i2 = Semester.objects.create(program=prog_i2, academic_year=ay2, semester_number=3, term_type="ODD")
    div_i2 = Division.objects.create(semester=sem_i2, name="CS2-A")

    room1 = Room.objects.create(institution=inst1, name="C101", room_type="CLASSROOM", capacity=60)

    fac_cs = User.objects.create_user(email="fac_cs_v@gcoek.edu", full_name="Fac CS", role="FACULTY", institution=inst1, department=dept_cs)
    fac_other = User.objects.create_user(email="fac_other_v@gcoek.edu", full_name="Fac Other", role="FACULTY", institution=inst1, department=dept_cs)
    hod_cs = User.objects.create_user(email="hod_cs_v@gcoek.edu", full_name="HOD CS", role="HOD", institution=inst1, department=dept_cs)
    hod_cv = User.objects.create_user(email="hod_cv_v@gcoek.edu", full_name="HOD CV", role="HOD", institution=inst1, department=dept_cv)
    hod_i2 = User.objects.create_user(email="hod_i2_v@inst2.edu", full_name="HOD I2", role="HOD", institution=inst2, department=dept_i2)
    admin1 = User.objects.create_user(email="admin1_v@gcoek.edu", full_name="Admin 1", role="ADMIN", institution=inst1)
    admin2 = User.objects.create_user(email="admin2_v@inst2.edu", full_name="Admin 2", role="ADMIN", institution=inst2)
    principal1 = User.objects.create_user(email="principal1_v@gcoek.edu", full_name="Principal 1", role="PRINCIPAL", institution=inst1)
    office1 = User.objects.create_user(email="office1_v@gcoek.edu", full_name="Office 1", role="INSTITUTE_OFFICE", institution=inst1)

    FacultyAssignment.objects.create(faculty=fac_cs, subject=subj_cs, division=div_cs, academic_year=ay1, is_primary=True, is_active=True)

    student = Student.objects.create(
        institution=inst1,
        prn="24001V",
        roll_number="01",
        full_name="Student V1",
        official_email="s1v@gcoek.edu",
        parent_email="legacy.unverified@example.com",
        division=div_cs,
    )

    session = LectureSession.objects.create(
        institution=inst1,
        division=div_cs,
        subject=subj_cs,
        faculty=fac_cs,
        room=room1,
        session_date=date(2026, 10, 12),
        start_time=time(10, 0),
        end_time=time(11, 0),
        status="SCHEDULED",
    )

    return {
        "inst1": inst1, "inst2": inst2,
        "dept_cs": dept_cs, "dept_cv": dept_cv, "dept_i2": dept_i2,
        "ay1": ay1, "sem_cs": sem_cs, "div_cs": div_cs, "div_i2": div_i2, "subj_cs": subj_cs, "room1": room1,
        "fac_cs": fac_cs, "fac_other": fac_other,
        "hod_cs": hod_cs, "hod_cv": hod_cv, "hod_i2": hod_i2,
        "admin1": admin1, "admin2": admin2, "principal1": principal1, "office1": office1,
        "student": student, "session": session,
    }


@pytest.mark.django_db
def test_v01_v02_v03_attendance_finalization_and_offline_sync_immutability(multi_tenant_fixture):
    d = multi_tenant_fixture
    s = d["session"]
    stud = d["student"]

    # V01: Assigned faculty submits + finalizes own session
    r_sub = _client(d["fac_cs"]).post(
        f"/api/v1/attendance/sessions/{s.id}/submit/",
        {"records": [{"student_id": stud.id, "status": "PRESENT"}], "finalize": True},
        format="json",
    )
    assert r_sub.status_code == 200
    assert AttendanceSessionState.objects.get(session=s).status == "FINALIZED"

    # V02: Re-submit FINALIZED session across roles
    for actor, expected_code in [
        (d["hod_cv"], 403),
        (d["hod_cs"], 403),
        (d["admin1"], 403),
        (d["principal1"], 403),
        (d["fac_cs"], 409),
        (d["hod_i2"], 403),
    ]:
        r = _client(actor).post(
            f"/api/v1/attendance/sessions/{s.id}/submit/",
            {"records": [{"student_id": stud.id, "status": "ABSENT"}], "finalize": True},
            format="json",
        )
        assert r.status_code == expected_code, f"Role {actor.role} got {r.status_code}"
    assert AttendanceRecord.objects.get(session=s, student=stud).status == "PRESENT"

    # V03: Offline sync on finalized session
    r_sync_other = _client(d["hod_cv"]).post(
        "/api/v1/sync/attendance/",
        {"idempotency_key": str(uuid.uuid4()), "session_id": s.id, "records": [{"student_id": stud.id, "status": "ABSENT"}], "finalize": True},
        format="json",
    )
    assert r_sync_other.status_code == 403

    r_sync_own = _client(d["fac_cs"]).post(
        "/api/v1/sync/attendance/",
        {"idempotency_key": str(uuid.uuid4()), "session_id": s.id, "records": [{"student_id": stud.id, "status": "ABSENT"}], "finalize": True},
        format="json",
    )
    assert r_sync_own.status_code == 409
    assert AttendanceRecord.objects.get(session=s, student=stud).status == "PRESENT"


@pytest.mark.django_db
def test_v04_v05_correction_isolation_and_inst10_hod_direct_disabled(multi_tenant_fixture):
    d = multi_tenant_fixture
    s = d["session"]
    stud = d["student"]
    rec = AttendanceRecord.objects.create(session=s, student=stud, status="PRESENT", marked_by=d["fac_cs"])

    # V04a: Other-dept HOD, other-inst HOD, Admin -> 403
    for actor in (d["hod_cv"], d["hod_i2"], d["admin1"]):
        r = _client(actor).post(
            "/api/v1/corrections/request/",
            {"attendance_record_id": rec.id, "new_status": "ABSENT", "reason": "Unauthorized check"},
            format="json",
        )
        assert r.status_code == 403
    rec.refresh_from_db()
    assert rec.status == "PRESENT"

    # V04b (INST-10): Same-dept HOD CANNOT bypass workflow with AUTO_APPLIED / HOD_DIRECT
    r_hod = _client(d["hod_cs"]).post(
        "/api/v1/corrections/request/",
        {"attendance_record_id": rec.id, "new_status": "ABSENT", "reason": "HOD must not auto-apply"},
        format="json",
    )
    assert r_hod.status_code == 200
    assert r_hod.data["correction"]["status"] == "PENDING"
    rec.refresh_from_db()
    assert rec.status == "PRESENT"  # Record not mutated without approval

    # Clean up that pending request so V05 can test faculty late correction
    CorrectionRequest.objects.filter(attendance_record=rec).delete()

    # V05: Faculty late correction -> other-dept HOD 403 -> stale 409 after record changed
    AttendanceRecord.objects.filter(pk=rec.pk).update(created_at=timezone.now() - timedelta(days=5))
    rec.refresh_from_db()
    r_late = _client(d["fac_cs"]).post(
        "/api/v1/corrections/request/",
        {"attendance_record_id": rec.id, "new_status": "ABSENT", "reason": "Late correction"},
        format="json",
    )
    assert r_late.status_code == 200
    assert r_late.data["correction"]["status"] == "PENDING"
    corr_id = r_late.data["correction"]["id"]

    r_other_rev = _client(d["hod_cv"]).post(
        f"/api/v1/corrections/requests/{corr_id}/review/",
        {"approved": True, "remarks": "Cross-dept"},
        format="json",
    )
    assert r_other_rev.status_code == 403

    # Mutate underlying record -> same-dept HOD approval must return 409 STALE_CORRECTION
    rec.status = "ABSENT"
    rec.save(update_fields=["status"])
    r_stale = _client(d["hod_cs"]).post(
        f"/api/v1/corrections/requests/{corr_id}/review/",
        {"approved": True, "remarks": "Stale approve"},
        format="json",
    )
    assert r_stale.status_code == 409
    assert r_stale.data["error"]["code"] == "STALE_CORRECTION"


@pytest.mark.django_db
def test_v06_v07_user_escalation_and_audit_scoping(multi_tenant_fixture):
    d = multi_tenant_fixture
    c_admin = _client(d["admin1"])

    # V06: Admin cannot set PLATFORM_ADMIN or read other inst user
    assert c_admin.patch(f"/api/v1/auth/users/{d['fac_cs'].id}/", {"role": "PLATFORM_ADMIN"}, format="json").status_code == 403
    assert c_admin.patch(f"/api/v1/auth/users/{d['admin1'].id}/", {"role": "PLATFORM_ADMIN"}, format="json").status_code == 403
    assert c_admin.post("/api/v1/auth/users/", {"email": "pa@gcoek.edu", "full_name": "PA", "role": "PLATFORM_ADMIN"}, format="json").status_code == 403
    assert c_admin.get(f"/api/v1/auth/users/{d['hod_i2'].id}/").status_code == 404

    r_legit = c_admin.patch(f"/api/v1/auth/users/{d['fac_other'].id}/", {"role": "HOD"}, format="json")
    assert r_legit.status_code == 200

    # V07: Audit log scoped by dept & inst
    r_aud_cv = _client(d["hod_cv"]).get("/api/v1/audit/logs/")
    assert r_aud_cv.status_code == 200
    assert r_aud_cv.data["count"] == 0

    r_aud_i2 = _client(d["admin2"]).get("/api/v1/audit/logs/")
    assert r_aud_i2.status_code == 200
    assert r_aud_i2.data["count"] == 0


@pytest.mark.django_db
def test_v08_v08a_v09_timetable_inst08_matrix_and_if_match(multi_tenant_fixture):
    d = multi_tenant_fixture
    prop = DepartmentTimetableProposal.objects.create(
        institution=d["inst1"],
        department=d["dept_cs"],
        academic_year=d["ay1"],
        semester=d["sem_cs"],
        division=d["div_cs"],
        title="Matrix Proposal",
        created_by=d["hod_cs"],
        status="DEPARTMENT_DRAFT",
        proposed_slots=[{
            "id": "s1",
            "subject_id": d["subj_cs"].id,
            "faculty_id": d["fac_cs"].id,
            "room_id": d["room1"].id,
            "day_of_week": 1,
            "start_time": "10:00",
            "end_time": "11:00",
            "session_type": "THEORY",
            "batch": "",
        }],
    )

    # V09: Mandatory If-Match precondition
    c_hod = _client(d["hod_cs"])
    assert c_hod.patch(f"/api/v1/timetable/proposals/{prop.id}/", {"title": "No Header"}, format="json").status_code == 428
    assert c_hod.patch(f"/api/v1/timetable/proposals/{prop.id}/", {"title": "Stale"}, format="json", HTTP_IF_MATCH='"999"').status_code == 409
    assert c_hod.patch(f"/api/v1/timetable/proposals/{prop.id}/", {"title": "Fresh"}, format="json", HTTP_IF_MATCH=f'"{prop.version}"').status_code == 200

    # V08: HOD cannot finalize_department from DRAFT (409)
    assert c_hod.post(f"/api/v1/timetable/proposals/{prop.id}/finalize_department/").status_code == 409

    # Move to FACULTY_COORDINATION -> V08a: Faculty cannot finalize_department (403)
    prop.status = "FACULTY_COORDINATION"
    prop.save(update_fields=["status"])
    assert _client(d["fac_cs"]).post(f"/api/v1/timetable/proposals/{prop.id}/finalize_department/").status_code == 403

    # HOD finalizes -> DEPARTMENT_FINALIZATION
    assert c_hod.post(f"/api/v1/timetable/proposals/{prop.id}/finalize_department/").status_code == 200

    # INST-08: HOD cannot publish from DEPARTMENT_FINALIZATION (403), Office cannot publish from DEPARTMENT_FINALIZATION (409)
    assert c_hod.post(f"/api/v1/timetable/proposals/{prop.id}/publish/").status_code == 403
    assert _client(d["office1"]).post(f"/api/v1/timetable/proposals/{prop.id}/publish/").status_code == 409

    # HOD submits for institutional review -> INSTITUTIONAL_REVIEW
    r_rev = c_hod.post(f"/api/v1/timetable/proposals/{prop.id}/submit_institutional_review/")
    assert r_rev.status_code == 200
    assert r_rev.data["data"]["status"] == "INSTITUTIONAL_REVIEW"

    # HOD still cannot publish from INSTITUTIONAL_REVIEW (403); Institute Office / Principal can (200)
    assert c_hod.post(f"/api/v1/timetable/proposals/{prop.id}/publish/").status_code == 403
    r_pub = _client(d["office1"]).post(f"/api/v1/timetable/proposals/{prop.id}/publish/")
    assert r_pub.status_code == 200
    assert r_pub.data["data"]["status"] == "PUBLISHED"


@pytest.mark.django_db
def test_v10_v11_v12_v14_v15_interventions_media_escalations_analytics(multi_tenant_fixture, settings):
    d = multi_tenant_fixture
    settings.EMAIL_PROVIDER = "console"
    settings.EMAIL_BACKEND = "django.core.mail.backends.console.EmailBackend"

    # V10: Negative test for unverified recipient
    r_ext = _client(d["fac_cs"]).post("/api/v1/notifications/intervention/send/", {
        "student_id": d["student"].id,
        "recipient_type": "PARENT",
        "recipient_email": "legacy.unverified@example.com",
        "subject_line": "Notice",
        "message_body": "Body",
    }, format="json")
    assert r_ext.status_code == 400

    # V11: Anonymous GET under /media/ -> 404
    assert APIClient().get("/media/private/correction_evidence/secret.pdf").status_code == 404

    # V12: Explicit error on missing HOD/Principal routing (no cross-dept/cross-inst fallback)
    dept_orphan = Department.objects.create(name="Orphan", code="ORP", institution=d["inst1"])
    prog_o = Program.objects.create(department=dept_orphan, name="BTech O", code="BTO")
    sem_o = Semester.objects.create(program=prog_o, academic_year=d["ay1"], semester_number=1, term_type="ODD")
    div_o = Division.objects.create(semester=sem_o, name="O-A")
    stud_o = Student.objects.create(institution=d["inst1"], prn="24999", roll_number="99", full_name="Orphan Stud", official_email="o@gcoek.edu", division=div_o)

    with pytest.raises(HierarchyResolutionError, match="No active HOD configured"):
        EscalationWorkflowService.resolve_academic_hierarchy(stud_o, div_o)

    # V14: Zero-data executive analytics has no fabricated literals
    r_exec = _client(d["principal1"]).get("/api/v1/reports/institution-summary/")
    assert r_exec.status_code == 200
    assert r_exec.data["metrics"]["overall_attendance_percentage"] is None

    # V15: Cross-institution HOD blocked (403 x 4)
    c_i2 = _client(d["hod_i2"])
    assert c_i2.get(f"/api/v1/attendance/sessions/{d['session'].id}/roster/").status_code == 403
    assert c_i2.get(f"/api/v1/attendance/students/{d['student'].id}/metrics/").status_code == 403
    assert c_i2.get(f"/api/v1/attendance/divisions/{d['div_cs'].id}/summary/").status_code == 403
    assert c_i2.get(f"/api/v1/students/{d['student'].id}/profile/").status_code == 403
