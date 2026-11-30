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
