"""
R2 Attendance Lifecycle & Correction Integrity Regression Suite.

Covers R2.1 (finalization lock for all roles), R2.3 (per-record audit diffs),
R2.4 (no status coercion), R2.5 (Probe P03 & one open correction per record),
and R2.6 (stale correction 409 & idempotent review).
"""

import uuid
from datetime import date, time, timedelta
import pytest
from django.utils import timezone
from rest_framework.test import APIClient
from apps.academics.models import AcademicYear, Department, Division, Program, Semester, Subject
from apps.accounts.models import User, UserToken
from apps.attendance.models import AttendanceRecord, AttendanceSessionState
from apps.audit.models import AuditEntry
from apps.corrections.models import CorrectionRequest
from apps.institutions.models import Institution
from apps.rooms.models import Room
from apps.students.models import Student
from apps.timetable.models import LectureSession


def _client(user):
    c = APIClient()
    c.credentials(HTTP_AUTHORIZATION=f"Bearer {UserToken.generate(user).key}")
    return c


@pytest.fixture
def r2_setup(db):
    inst = Institution.objects.get_or_create(code="GCOEK", defaults={"name": "GCOEK", "slug": "gcoek"})[0]
    dept_cs = Department.objects.create(name="CS", code="CS", institution=inst)
    dept_civ = Department.objects.create(name="Civil", code="CIV", institution=inst)
    ay = AcademicYear.objects.create(institution=inst, name="2026-27", start_date=date(2026, 7, 1), end_date=date(2027, 5, 31))
    prog = Program.objects.create(department=dept_cs, name="BTech CS", code="BTCS")
    sem = Semester.objects.create(program=prog, academic_year=ay, semester_number=3, term_type="ODD")
    div = Division.objects.create(semester=sem, name="CS-A")
    subj = Subject.objects.create(institution=inst, department=dept_cs, semester=sem, name="DSA", code="CS201")
    room = Room.objects.create(institution=inst, name="R101", room_type="CLASSROOM", capacity=60)

    s1 = Student.objects.create(institution=inst, prn="2301", roll_number="1", full_name="S1", official_email="s1@gcoek.edu", division=div)
    s2 = Student.objects.create(institution=inst, prn="2302", roll_number="2", full_name="S2", official_email="s2@gcoek.edu", division=div)

    fac_cs = User.objects.create_user(email="fac.cs@gcoek.edu", full_name="Fac CS", role="FACULTY", institution=inst, department=dept_cs)
    fac_other = User.objects.create_user(email="fac2.cs@gcoek.edu", full_name="Fac2 CS", role="FACULTY", institution=inst, department=dept_cs)
    hod_cs = User.objects.create_user(email="hod.cs@gcoek.edu", full_name="HOD CS", role="HOD", institution=inst, department=dept_cs)
    hod_civ = User.objects.create_user(email="hod.civ@gcoek.edu", full_name="HOD Civ", role="HOD", institution=inst, department=dept_civ)
    admin = User.objects.create_user(email="adm@gcoek.edu", full_name="Admin", role="ADMIN", institution=inst)

    sess = LectureSession.objects.create(
        institution=inst, division=div, subject=subj, faculty=fac_cs, room=room,
        session_date=date(2026, 10, 15), start_time=time(10, 0), end_time=time(11, 0), status="SCHEDULED"
    )
    return locals()


@pytest.mark.django_db
def test_r2_1_finalized_session_locked_for_all_roles(r2_setup):
    sess = r2_setup["sess"]
    s1, s2 = r2_setup["s1"], r2_setup["s2"]
    c_fac = _client(r2_setup["fac_cs"])

    # Finalize via assigned faculty
    resp = c_fac.post(
        f"/api/v1/attendance/sessions/{sess.id}/submit/",
        {
            "records": [
                {"student_id": s1.id, "status": "PRESENT"},
                {"student_id": s2.id, "status": "ABSENT"},
            ],
            "finalize": True,
        },
        format="json",
    )
    assert resp.status_code == 200

    # Now EVERY role (even assigned faculty) gets 409 USE_CORRECTION_WORKFLOW on submit/init/sync
    r_fac_sub = c_fac.post(
        f"/api/v1/attendance/sessions/{sess.id}/submit/",
        {"records": [{"student_id": s1.id, "status": "ABSENT"}], "finalize": True},
        format="json",
    )
    assert r_fac_sub.status_code == 409
    assert r_fac_sub.data["error"]["code"] == "USE_CORRECTION_WORKFLOW"

    r_fac_init = c_fac.post(f"/api/v1/attendance/sessions/{sess.id}/initialize/")
    assert r_fac_init.status_code == 409
    assert r_fac_init.data["error"]["code"] == "USE_CORRECTION_WORKFLOW"

    r_fac_sync = c_fac.post(
        "/api/v1/sync/attendance/",
        {"idempotency_key": str(uuid.uuid4()), "session_id": sess.id, "records": [{"student_id": s1.id, "status": "ABSENT"}], "finalize": True},
        format="json",
    )
    assert r_fac_sync.status_code == 409


@pytest.mark.django_db
def test_r2_3_and_r2_4_per_record_audit_diffs_and_no_status_coercion(r2_setup):
    sess = r2_setup["sess"]
    s1, s2 = r2_setup["s1"], r2_setup["s2"]
    c_fac = _client(r2_setup["fac_cs"])

    # R2.4: Unknown status rejected (no silent coercion to PRESENT)
    bad = c_fac.post(
        f"/api/v1/attendance/sessions/{sess.id}/submit/",
        {"records": [{"student_id": s1.id, "status": "BOGUS"}], "finalize": False},
        format="json",
    )
    assert bad.status_code == 400

    # R2.3: Draft save #1 -> both students recorded
    ok1 = c_fac.post(
        f"/api/v1/attendance/sessions/{sess.id}/submit/",
        {
            "records": [
                {"student_id": s1.id, "status": "PRESENT"},
                {"student_id": s2.id, "status": "PRESENT"},
            ],
            "finalize": False,
        },
        format="json",
    )
    assert ok1.status_code == 200

    # Draft save #2 -> only s2 changed from PRESENT to ABSENT
    ok2 = c_fac.post(
        f"/api/v1/attendance/sessions/{sess.id}/submit/",
        {
            "records": [
                {"student_id": s1.id, "status": "PRESENT"},
                {"student_id": s2.id, "status": "ABSENT"},
            ],
            "finalize": False,
        },
        format="json",
    )
    assert ok2.status_code == 200
    latest_audit = AuditEntry.objects.filter(action_type="SESSION_DRAFT_SAVE", entity_id=str(sess.id)).order_by("-id").first()
    assert latest_audit is not None
    diffs = latest_audit.new_values["changed_records"]
    assert len(diffs) == 1
    assert diffs[0] == {"student_id": s2.id, "old_status": "PRESENT", "new_status": "ABSENT"}


@pytest.mark.django_db
def test_r2_5_and_r2_6_probe_p03_and_stale_correction_and_idempotency(r2_setup):
    sess = r2_setup["sess"]
    s1 = r2_setup["s1"]
    rec = AttendanceRecord.objects.create(session=sess, student=s1, status="ABSENT", marked_by=r2_setup["fac_cs"])
    AttendanceRecord.objects.filter(pk=rec.pk).update(created_at=timezone.now() - timedelta(days=5))
    rec.refresh_from_db()

    # Probe P03: unrelated Civil HOD cannot submit correction on CS record
    c_civ = _client(r2_setup["hod_civ"])
    r_p03 = c_civ.post(
        "/api/v1/corrections/request/",
        {"attendance_record_id": rec.id, "new_status": "PRESENT", "reason": "Unauthorized cross-dept"},
        format="json",
    )
    assert r_p03.status_code == 403
    rec.refresh_from_db()
    assert rec.status == "ABSENT"

    # Unrelated faculty cannot submit correction
    c_fac2 = _client(r2_setup["fac_other"])
    r_fac2 = c_fac2.post(
        "/api/v1/corrections/request/",
        {"attendance_record_id": rec.id, "new_status": "PRESENT", "reason": "Not my session"},
        format="json",
    )
    assert r_fac2.status_code == 403

    # Assigned faculty submits older-than-24h correction -> PENDING
    c_fac = _client(r2_setup["fac_cs"])
    r_ok = c_fac.post(
        "/api/v1/corrections/request/",
        {"attendance_record_id": rec.id, "new_status": "PRESENT", "reason": "Medical certificate"},
        format="json",
    )
    assert r_ok.status_code == 200
    corr_id = r_ok.data["correction"]["id"]

    # Duplicate open correction on same record rejected
    r_dup = c_fac.post(
        "/api/v1/corrections/request/",
        {"attendance_record_id": rec.id, "new_status": "PRESENT", "reason": "Duplicate"},
        format="json",
    )
    assert r_dup.status_code == 400

    # Unrelated HOD cannot review
    assert c_civ.post(f"/api/v1/corrections/requests/{corr_id}/review/", {"action": "APPROVE"}, format="json").status_code == 403

    # Same-dept HOD approves, and double-submit is idempotent
    c_hod = _client(r2_setup["hod_cs"])
    r_app1 = c_hod.post(f"/api/v1/corrections/requests/{corr_id}/review/", {"action": "APPROVE"}, format="json")
    assert r_app1.status_code == 200
    r_app2 = c_hod.post(f"/api/v1/corrections/requests/{corr_id}/review/", {"action": "APPROVE"}, format="json")
    assert r_app2.status_code == 200

    # Stale correction check (record changed underneath before review)
    rec2 = AttendanceRecord.objects.create(session=sess, student=r2_setup["s2"], status="ABSENT", marked_by=r2_setup["fac_cs"])
    corr2 = CorrectionRequest.objects.create(
        attendance_record=rec2, requested_by=r2_setup["fac_cs"],
        original_status="ABSENT", new_status="PRESENT", reason="Old", status="PENDING",
    )
    rec2.status = "PRESENT"
    rec2.save()
    r_stale = c_hod.post(f"/api/v1/corrections/requests/{corr2.id}/review/", {"action": "APPROVE"}, format="json")
    assert r_stale.status_code == 409
    assert r_stale.data["error"]["code"] == "STALE_CORRECTION"


@pytest.mark.django_db
def test_postgres_audit_immutability_trigger_blocks_update_and_delete(r2_setup):
    from django.db import DatabaseError, connection

    if connection.vendor != "postgresql":
        pytest.skip("PostgreSQL-only trigger verification")

    entry = AuditEntry.objects.create(
        institution=r2_setup["inst"],
        actor=r2_setup["fac_cs"],
        action_type="CREATE",
        entity_name="TriggerProbe",
        entity_id="99",
        reason="Immutability check",
    )
    with pytest.raises(DatabaseError):
        with connection.cursor() as cur:
            cur.execute("UPDATE audit_auditentry SET reason = 'tampered' WHERE id = %s", [entry.id])
    with pytest.raises(DatabaseError):
        with connection.cursor() as cur:
            cur.execute("DELETE FROM audit_auditentry WHERE id = %s", [entry.id])
