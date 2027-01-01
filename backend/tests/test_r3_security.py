"""
R3 File Security, Configuration Hardening & Session Security Regression Suite.

Covers Probe P10 (no unauthenticated /media/ evidence access), R3.1 (authenticated
download + audit log), R3.3 (escalation upload validation & UUID filenames),
and R3.5 (atomic OTP verification).
"""

from datetime import date, time, timedelta
import pytest
from django.core.files.uploadedfile import SimpleUploadedFile
from django.utils import timezone
from rest_framework.test import APIClient
from apps.academics.models import AcademicYear, Department, Division, Program, Semester, Subject
from apps.accounts.models import EmailOTP, User, UserToken
from apps.attendance.models import AttendanceRecord
from apps.audit.models import AuditEntry
from apps.corrections.models import CorrectionAttachment, CorrectionRequest
from apps.escalations.models import EscalationAttachment, EscalationCase
from apps.institutions.models import Institution
from apps.rooms.models import Room
from apps.students.models import Student
from apps.timetable.models import LectureSession


def _client(user):
    c = APIClient()
    c.credentials(HTTP_AUTHORIZATION=f"Bearer {UserToken.generate(user).key}")
    return c


@pytest.mark.django_db
def test_probe_p10_evidence_not_publicly_accessible_via_media(api_client):
    inst = Institution.objects.get_or_create(code="GCOEK", defaults={"name": "GCOEK", "slug": "gcoek"})[0]
    dept = Department.objects.create(name="CS", code="CS", institution=inst)
    ay = AcademicYear.objects.create(institution=inst, name="2026-27", start_date=date(2026, 7, 1), end_date=date(2027, 5, 31))
    prog = Program.objects.create(department=dept, name="BTech CS", code="BTCS")
    sem = Semester.objects.create(program=prog, academic_year=ay, semester_number=3, term_type="ODD")
    div = Division.objects.create(semester=sem, name="CS-A")
    subj = Subject.objects.create(institution=inst, department=dept, semester=sem, name="DSA", code="CS201")
    room = Room.objects.create(institution=inst, name="R101", room_type="CLASSROOM", capacity=60)
    fac = User.objects.create_user(email="fac@gcoek.edu", full_name="Fac", role="FACULTY", institution=inst, department=dept)
    hod_other = User.objects.create_user(email="hod2@gcoek.edu", full_name="HOD Other", role="HOD", institution=inst, department=Department.objects.create(name="CIV", code="CIV", institution=inst))
    stud = Student.objects.create(institution=inst, prn="2301", roll_number="1", full_name="S1", official_email="s1@gcoek.edu", division=div)
    sess = LectureSession.objects.create(institution=inst, division=div, subject=subj, faculty=fac, room=room, session_date=date(2026, 10, 15), start_time=time(10, 0), end_time=time(11, 0))
    rec = AttendanceRecord.objects.create(session=sess, student=stud, status="ABSENT", marked_by=fac)
    corr = CorrectionRequest.objects.create(attendance_record=rec, requested_by=fac, original_status="ABSENT", new_status="PRESENT", reason="Medical", status="PENDING")
    pdf = SimpleUploadedFile("secret_med.pdf", b"%PDF-1.4 secret %%EOF", content_type="application/pdf")
    att = CorrectionAttachment.objects.create(correction_request=corr, uploaded_by=fac, file=pdf, original_filename="secret_med.pdf", file_size=len(pdf), content_type="application/pdf", sha256_hash="0" * 64)

    # Probe P10: anonymous GET to /media/... must return 404
    r_anon_media = api_client.get(f"/media/{att.file.name}")
    assert r_anon_media.status_code == 404

    # Anonymous GET to authenticated download endpoint -> 401
    r_anon_api = api_client.get(f"/api/v1/corrections/attachments/{att.id}/download/")
    assert r_anon_api.status_code == 401

    # Unrelated HOD -> 403
    c_other = _client(hod_other)
    assert c_other.get(f"/api/v1/corrections/attachments/{att.id}/download/").status_code == 403

    # Authorized requester -> 200 and logged in AuditEntry
    c_fac = _client(fac)
    r_ok = c_fac.get(f"/api/v1/corrections/attachments/{att.id}/download/")
    assert r_ok.status_code == 200
    assert AuditEntry.objects.filter(action_type="EVIDENCE_ACCESS", entity_id=str(att.id)).exists()


@pytest.mark.django_db
def test_r3_3_escalation_upload_validation_and_uuid_storage():
    inst = Institution.objects.get_or_create(code="GCOEK", defaults={"name": "GCOEK", "slug": "gcoek"})[0]
    dept = Department.objects.create(name="CS", code="CS", institution=inst)
    ay = AcademicYear.objects.create(institution=inst, name="2026-27", start_date=date(2026, 7, 1), end_date=date(2027, 5, 31))
    prog = Program.objects.create(department=dept, name="BTech CS", code="BTCS")
    sem = Semester.objects.create(program=prog, academic_year=ay, semester_number=3, term_type="ODD")
    div = Division.objects.create(semester=sem, name="CS-A")
    fac = User.objects.create_user(email="fac@gcoek.edu", full_name="Fac", role="FACULTY", institution=inst, department=dept)
    stud = Student.objects.create(institution=inst, prn="2301", roll_number="1", full_name="S1", official_email="s1@gcoek.edu", division=div)
    case = EscalationCase.objects.create(institution=inst, department=dept, division=div, student=stud, initiator=fac, current_owner=fac, title="Absence", description="Desc")

    c_fac = _client(fac)
    # Disallowed executable rejected
    bad_file = SimpleUploadedFile("evil.exe", b"MZ\x90\x00", content_type="application/octet-stream")
    r_bad = c_fac.post(f"/api/v1/escalations/cases/{case.id}/attachments/", {"file": bad_file}, format="multipart")
    assert r_bad.status_code == 400

    # Valid PDF stored with randomized UUID name under private/escalation_evidence/
    good_pdf = SimpleUploadedFile("real_name.pdf", b"%PDF-1.4 valid %%EOF", content_type="application/pdf")
    r_ok = c_fac.post(f"/api/v1/escalations/cases/{case.id}/attachments/", {"file": good_pdf}, format="multipart")
    assert r_ok.status_code == 201
    att = EscalationAttachment.objects.get(case=case)
    assert att.file.name.startswith("private/escalation_evidence/")
    assert "real_name" not in att.file.name
    assert att.mime_type == "application/pdf"
    assert r_ok.data["file_url"] == f"/api/v1/escalations/attachments/{att.id}/download/"

    # SEC-V-06: Authorized download succeeds and audits; anonymous and unrelated faculty rejected
    r_anon = APIClient().get(r_ok.data["file_url"])
    assert r_anon.status_code == 401
    other_fac = User.objects.create_user(email="other_fac@gcoek.edu", full_name="Other", role="FACULTY", institution=inst, department=dept)
    r_other = _client(other_fac).get(r_ok.data["file_url"])
    assert r_other.status_code == 403
    r_dl = c_fac.get(r_ok.data["file_url"])
    assert r_dl.status_code == 200


@pytest.mark.django_db
def test_r3_5_atomic_otp_single_success_and_attempt_decrement():
    inst = Institution.objects.get_or_create(code="GCOEK", defaults={"name": "GCOEK", "slug": "gcoek"})[0]
    user = User.objects.create_user(email="otp@gcoek.edu", full_name="OTP User", role="FACULTY", institution=inst)
    plain = EmailOTP.create_for_user(user)
    otp_obj = EmailOTP.objects.filter(user=user, is_used=False).first()
    assert otp_obj.verify("000000") is False
    otp_obj.refresh_from_db()
    assert otp_obj.attempts_remaining == 2
    assert otp_obj.verify(plain) is True
    assert otp_obj.verify(plain) is False


@pytest.mark.django_db
def test_sec_v05_institution_logo_saved_under_public_logos():
    import io
    from PIL import Image
    inst = Institution.objects.get_or_create(code="GCOEK", defaults={"name": "GCOEK", "slug": "gcoek"})[0]
    admin = User.objects.create_user(email="admin_logo@gcoek.edu", full_name="Admin Logo", role="ADMIN", institution=inst)
    c_admin = _client(admin)
    buf = io.BytesIO()
    Image.new("RGB", (64, 64), (15, 23, 42)).save(buf, format="PNG")
    logo = SimpleUploadedFile("crest.png", buf.getvalue(), content_type="image/png")
    resp = c_admin.post("/api/v1/institutions/logo/", {"logo": logo}, format="multipart")
    assert resp.status_code == 200, resp.content
    assert resp.data["logo_url"].startswith("/media/public/logos/")


def test_requirements_lock_includes_all_runtime_packages():
    from pathlib import Path
    import re
    root = Path(__file__).resolve().parents[2]
    req_lines = (root / "requirements.txt").read_text(encoding="utf-8").splitlines()
    lock_text = (root / "requirements.lock").read_text(encoding="utf-8").lower()
    for line in req_lines:
        line = line.split("#", 1)[0].strip()
        if not line:
            continue
        pkg = re.split(r"[<>=!~;\[]", line, maxsplit=1)[0].strip().lower()
        assert f"{pkg}==" in lock_text, f"Missing '{pkg}' in requirements.lock"


def test_production_debug_defaults_false_and_fails_closed():
    import os
    import subprocess
    import sys
    from pathlib import Path
    backend_dir = Path(__file__).resolve().parents[1]
    env = {k: v for k, v in os.environ.items() if k not in ("DEBUG", "SECRET_KEY", "PYTEST_CURRENT_TEST")}
    # Pin DEBUG=False explicitly: an existing env var wins over backend/.env, so a developer's local
    # DEBUG=True file (copied from .env.example) cannot make this fail-closed check silently pass.
    env["DEBUG"] = "False"
    proc = subprocess.run(
        [sys.executable, "-c", "import config.settings"],
        cwd=str(backend_dir),
        env=env,
        capture_output=True,
        text=True,
    )
    assert proc.returncode != 0
    assert "PROD-ENV-01" in proc.stderr


@pytest.mark.django_db
def test_b5_csp_header_and_required_staging_secrets():
    from pathlib import Path
    resp = APIClient().get("/api/v1/health/")
    csp = resp.get("Content-Security-Policy", "")
    assert "default-src 'self'" in csp
    assert "frame-ancestors 'none'" in csp

    root = Path(__file__).resolve().parents[2]
    compose_txt = (root / "docker-compose.staging.yml").read_text(encoding="utf-8")
    assert "change_me_in_staging_secrets" not in compose_txt
    assert "staging-secret-key-must-be-at-least-50-characters-long-in-prod" not in compose_txt
    assert "${SECRET_KEY:?SECRET_KEY is required}" in compose_txt
    assert "${POSTGRES_PASSWORD:?POSTGRES_PASSWORD is required}" in compose_txt


@pytest.mark.django_db
def test_b6_migrate_legacy_evidence_and_rotate_mfa_key(settings):
    import os
    from django.core.management import call_command
    from cryptography.fernet import Fernet
    from apps.accounts.models import UserMFA
    from apps.accounts.crypto import encrypt_mfa_secret, decrypt_mfa_secret

    # 1. Legacy evidence migration
    inst = Institution.objects.get_or_create(code="GCOEK", defaults={"name": "GCOEK", "slug": "gcoek"})[0]
    dept = Department.objects.create(name="CS-MIG", code="CSMIG", institution=inst)
    ay = AcademicYear.objects.create(institution=inst, name="2026-27", start_date=date(2026, 7, 1), end_date=date(2027, 5, 31))
    prog = Program.objects.create(department=dept, name="BTech CS", code="BTCSMIG")
    sem = Semester.objects.create(program=prog, academic_year=ay, semester_number=3, term_type="ODD")
    div = Division.objects.create(semester=sem, name="CS-A")
    fac = User.objects.create_user(email="fac_mig@gcoek.edu", full_name="Fac Mig", role="FACULTY", institution=inst, department=dept)
    stud = Student.objects.create(institution=inst, prn="2399", roll_number="99", full_name="S99", official_email="s99@gcoek.edu", division=div)
    case = EscalationCase.objects.create(institution=inst, department=dept, division=div, student=stud, initiator=fac, current_owner=fac, title="Case", description="Desc")

    legacy_rel = "escalation_evidence/2026/01/legacy_doc.pdf"
    legacy_abs = os.path.join(str(settings.MEDIA_ROOT), legacy_rel)
    os.makedirs(os.path.dirname(legacy_abs), exist_ok=True)
    with open(legacy_abs, "wb") as f:
        f.write(b"%PDF-1.4 legacy %%EOF")

    att = EscalationAttachment.objects.create(
        case=case, uploaded_by=fac, file=legacy_rel,
        original_filename="legacy_doc.pdf", file_size=21, mime_type="application/pdf",
    )
    call_command("migrate_legacy_evidence")
    att.refresh_from_db()
    assert att.file.name.startswith("private/escalation_evidence/")
    assert not os.path.exists(legacy_abs)
    assert os.path.exists(os.path.join(str(settings.MEDIA_ROOT), att.file.name))

    # 2. MFA key rotation
    old_key = Fernet.generate_key().decode("utf-8")
    new_key = Fernet.generate_key().decode("utf-8")
    settings.MFA_ENCRYPTION_KEY = old_key
    mfa = UserMFA.objects.create(user=fac, is_enabled=True, encrypted_secret=encrypt_mfa_secret("JBSWY3DPEHPK3PXP"))

    settings.MFA_ENCRYPTION_KEY = new_key
    settings.MFA_ENCRYPTION_KEY_PREVIOUS = old_key
    call_command("rotate_mfa_key")
    mfa.refresh_from_db()

    settings.MFA_ENCRYPTION_KEY_PREVIOUS = ""
    assert decrypt_mfa_secret(mfa.encrypted_secret) == "JBSWY3DPEHPK3PXP"
