"""
R1.10 Authorization Matrix & Security Probe Regression Suite.

Covers Probes P02, P04, P05, P07 and cross-role / cross-department /
cross-institution / null-institution fail-closed invariants (GAP-SEC-01..10).
"""

import uuid
from datetime import date, time
import pytest
from rest_framework.test import APIClient
from apps.academics.models import AcademicYear, Department, Division, Program, Semester, Subject
from apps.accounts.models import User, UserToken
from apps.audit.models import AuditEntry
from apps.institutions.models import Institution
from apps.rooms.models import Room
from apps.timetable.models import DepartmentTimetableProposal, LectureSession


def _client_for(user):
    token = UserToken.generate(user)
    client = APIClient()
    client.credentials(HTTP_AUTHORIZATION=f"Bearer {token.key}")
    return client


@pytest.mark.django_db
def test_probe_p02_unrelated_hod_and_non_faculty_cannot_write_attendance():
    inst = Institution.objects.get_or_create(code="GCOEK", defaults={"name": "GCOEK", "slug": "gcoek"})[0]
    dept_cs = Department.objects.create(name="CS", code="CS", institution=inst)
    dept_civ = Department.objects.create(name="Civil", code="CIV", institution=inst)
    ay = AcademicYear.objects.create(institution=inst, name="2026-27", start_date=date(2026, 7, 1), end_date=date(2027, 5, 31))
    prog = Program.objects.create(department=dept_cs, name="BTech CS", code="BTCS")
    sem = Semester.objects.create(program=prog, academic_year=ay, semester_number=3, term_type="ODD")
    div = Division.objects.create(semester=sem, name="CS-A")
    subj = Subject.objects.create(institution=inst, department=dept_cs, semester=sem, name="DSA", code="CS201")
    room = Room.objects.create(institution=inst, name="R101", room_type="CLASSROOM", capacity=60)

    fac_cs = User.objects.create_user(email="fac.cs@gcoek.edu", full_name="Fac CS", role="FACULTY", institution=inst, department=dept_cs)
    hod_civ = User.objects.create_user(email="hod.civ@gcoek.edu", full_name="HOD Civil", role="HOD", institution=inst, department=dept_civ)
    admin = User.objects.create_user(email="adm@gcoek.edu", full_name="Admin", role="ADMIN", institution=inst)

    sess = LectureSession.objects.create(
        institution=inst, division=div, subject=subj, faculty=fac_cs, room=room,
        session_date=date(2026, 10, 15), start_time=time(10, 0), end_time=time(11, 0), status="SCHEDULED"
    )

    for actor in (hod_civ, admin):
        c = _client_for(actor)
        r_init = c.post(f"/api/v1/attendance/sessions/{sess.id}/initialize/")
        assert r_init.status_code == 403
        r_sub = c.post(f"/api/v1/attendance/sessions/{sess.id}/submit/", {"records": [], "finalize": False}, format="json")
        assert r_sub.status_code == 403
        r_sync = c.post(
            "/api/v1/sync/attendance/",
            {"idempotency_key": str(uuid.uuid4()), "session_id": sess.id, "records": [], "finalize": False},
            format="json",
        )
        assert r_sync.status_code == 403


@pytest.mark.django_db
def test_probe_p04_admin_cannot_escalate_to_platform_admin_or_cross_tenant():
    inst1 = Institution.objects.get_or_create(code="GCOEK", defaults={"name": "GCOEK", "slug": "gcoek"})[0]
    inst2 = Institution.objects.create(name="Other Inst", code="OTHER", slug="other")

    admin1 = User.objects.create_user(email="adm1@gcoek.edu", full_name="Admin 1", role="ADMIN", institution=inst1)
    fac1 = User.objects.create_user(email="fac1@gcoek.edu", full_name="Fac 1", role="FACULTY", institution=inst1)
    fac2 = User.objects.create_user(email="fac2@other.edu", full_name="Fac 2", role="FACULTY", institution=inst2)

    c = _client_for(admin1)
    # Cannot escalate existing user to PLATFORM_ADMIN
    r_esc = c.patch(f"/api/v1/auth/users/{fac1.id}/", {"role": "PLATFORM_ADMIN"}, format="json")
    assert r_esc.status_code == 403
    fac1.refresh_from_db()
    assert fac1.role == "FACULTY"

    # Cannot create PLATFORM_ADMIN
    r_create_pa = c.post(
        "/api/v1/auth/users/",
        {"email": "newpa@gcoek.edu", "full_name": "New PA", "role": "PLATFORM_ADMIN"},
        format="json",
    )
    assert r_create_pa.status_code == 403

    # Cannot see or modify user from another institution
    r_other = c.get(f"/api/v1/auth/users/{fac2.id}/")
    assert r_other.status_code == 404

    # Legitimate role update creates AuditEntry
    r_ok = c.patch(f"/api/v1/auth/users/{fac1.id}/", {"role": "HOD"}, format="json")
    assert r_ok.status_code == 200
    assert AuditEntry.objects.filter(entity_name="User", entity_id=str(fac1.id), action_type="UPDATE").exists()

    # Cannot demote last active ADMIN
    r_demote = c.patch(f"/api/v1/auth/users/{admin1.id}/", {"role": "FACULTY"}, format="json")
    assert r_demote.status_code == 400


@pytest.mark.django_db
def test_probe_p05_proposal_permissions_and_cross_department_isolation():
    inst = Institution.objects.get_or_create(code="GCOEK", defaults={"name": "GCOEK", "slug": "gcoek"})[0]
    dept_cs = Department.objects.create(name="CS", code="CS", institution=inst)
    dept_civ = Department.objects.create(name="Civil", code="CIV", institution=inst)
    ay = AcademicYear.objects.create(institution=inst, name="2026-27", start_date=date(2026, 7, 1), end_date=date(2027, 5, 31))
    prog = Program.objects.create(department=dept_cs, name="BTech CS", code="BTCS")
    sem = Semester.objects.create(program=prog, academic_year=ay, semester_number=3, term_type="ODD")
    div = Division.objects.create(semester=sem, name="CS-A")

    fac_cs = User.objects.create_user(email="fac.cs@gcoek.edu", full_name="Fac CS", role="FACULTY", institution=inst, department=dept_cs)
    hod_cs = User.objects.create_user(email="hod.cs@gcoek.edu", full_name="HOD CS", role="HOD", institution=inst, department=dept_cs)
    hod_civ = User.objects.create_user(email="hod.civ@gcoek.edu", full_name="HOD Civil", role="HOD", institution=inst, department=dept_civ)

    prop = DepartmentTimetableProposal.objects.create(
        institution=inst, department=dept_cs, academic_year=ay, semester=sem, division=div,
        title="CS Sem 3", created_by=hod_cs,
    )

    c_fac = _client_for(fac_cs)
    assert c_fac.post("/api/v1/timetable/proposals/", {"department": dept_cs.id, "academic_year": ay.id, "semester": sem.id, "division": div.id, "title": "Hack"}, format="json").status_code == 403
    assert c_fac.delete(f"/api/v1/timetable/proposals/{prop.id}/").status_code == 403

    c_civ = _client_for(hod_civ)
    assert c_civ.delete(f"/api/v1/timetable/proposals/{prop.id}/").status_code in (403, 404)


@pytest.mark.django_db
def test_probe_p07_audit_log_department_and_role_isolation():
    inst = Institution.objects.get_or_create(code="GCOEK", defaults={"name": "GCOEK", "slug": "gcoek"})[0]
    dept_cs = Department.objects.create(name="CS", code="CS", institution=inst)
    dept_civ = Department.objects.create(name="Civil", code="CIV", institution=inst)

    hod_cs = User.objects.create_user(email="hod.cs@gcoek.edu", full_name="HOD CS", role="HOD", institution=inst, department=dept_cs)
    hod_civ = User.objects.create_user(email="hod.civ@gcoek.edu", full_name="HOD Civil", role="HOD", institution=inst, department=dept_civ)
    office = User.objects.create_user(email="office@gcoek.edu", full_name="Office", role="INSTITUTE_OFFICE", institution=inst)

    AuditEntry.objects.create(institution=inst, actor=hod_cs, action_type="CREATE", entity_name="Test", entity_id="1", reason="CS event")
    AuditEntry.objects.create(institution=inst, actor=hod_civ, action_type="CREATE", entity_name="Test", entity_id="2", reason="Civil event")

    c_civ = _client_for(hod_civ)
    resp = c_civ.get("/api/v1/audit/logs/")
    assert resp.status_code == 200
    reasons = [item["reason"] for item in resp.data.get("results", resp.data)]
    assert "Civil event" in reasons
    assert "CS event" not in reasons

    c_office = _client_for(office)
    assert c_office.get("/api/v1/audit/logs/").status_code == 403


@pytest.mark.django_db
def test_master_data_cross_department_write_blocked_and_cache_private():
    inst = Institution.objects.get_or_create(code="GCOEK", defaults={"name": "GCOEK", "slug": "gcoek"})[0]
    dept_cs = Department.objects.create(name="CS", code="CS", institution=inst)
    dept_civ = Department.objects.create(name="Civil", code="CIV", institution=inst)
    hod_civ = User.objects.create_user(email="hod.civ@gcoek.edu", full_name="HOD Civil", role="HOD", institution=inst, department=dept_civ)

    c_civ = _client_for(hod_civ)
    resp_get = c_civ.get("/api/v1/academics/departments/")
    assert resp_get.status_code == 200
    assert "private" in resp_get.get("Cache-Control", "")

    resp_post = c_civ.post("/api/v1/academics/programs/", {"department": dept_cs.id, "name": "Foreign Prog", "code": "FP"}, format="json")
    assert resp_post.status_code == 403


@pytest.mark.django_db
def test_sec_v08_user_delete_deactivates_without_breaking_audit():
    inst = Institution.objects.get_or_create(code="GCOEK", defaults={"name": "GCOEK", "slug": "gcoek"})[0]
    admin = User.objects.create_user(email="admin.del@gcoek.edu", full_name="Admin Del", role="ADMIN", institution=inst)
    target = User.objects.create_user(email="target.del@gcoek.edu", full_name="Target Del", role="FACULTY", institution=inst)
    AuditEntry.objects.create(institution=inst, actor=target, action_type="CREATE", entity_name="Test", entity_id="1", reason="Historical log")

    c_admin = _client_for(admin)
    resp = c_admin.delete(f"/api/v1/auth/users/{target.id}/")
    assert resp.status_code in (200, 204)
    target.refresh_from_db()
    assert target.is_active is False
    assert AuditEntry.objects.filter(actor=target).exists()


@pytest.mark.django_db
def test_r1_10_generated_url_matrix_blocks_anonymous_access():
    import re
    from django.urls import URLPattern, URLResolver, get_resolver

    PUBLIC_PREFIXES = (
        "/api/v1/health/",
        "/api/v1/auth/otp/",
        "/api/v1/auth/login/",
        "/api/v1/auth/mfa/",
        "/api/v1/institutions/public/",
        "/api/v1/schema/",
        "/api/v1/docs/",
        "/api/v1/redoc/",
    )

    def _collect(patterns, prefix="/"):
        urls = []
        for p in patterns:
            raw = str(p.pattern).lstrip("^").rstrip("$")
            full = prefix + raw
            if isinstance(p, URLResolver):
                urls.extend(_collect(p.url_patterns, full))
            elif isinstance(p, URLPattern):
                urls.append(full)
        return urls

    all_api_urls = [u for u in _collect(get_resolver().url_patterns) if u.startswith("/api/v1/")]
    anon = APIClient()
    checked = 0
    for pattern in all_api_urls:
        # Skip regex-only format suffixes and public endpoints
        if "(?P<format>" in pattern or "<drf_format_suffix" in pattern:
            continue
        if any(pattern.startswith(pub) for pub in PUBLIC_PREFIXES):
            continue
        # Substitute path converters with 1
        concrete = re.sub(r"<[^>]+>", "1", pattern)
        if "(" in concrete or "[" in concrete:
            continue
        resp = anon.get(concrete)
        assert resp.status_code in (401, 403, 405), f"Anonymous GET {concrete} returned {resp.status_code}"
        checked += 1
    assert checked >= 50
