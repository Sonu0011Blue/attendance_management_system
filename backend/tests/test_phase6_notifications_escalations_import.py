"""
Phase 6 Verification Tests:
- R8.1: All intervention notifications routed through NotificationOutbox (no synchronous send).
- R8.5: Truthful delivery states (ACCEPTED_BY_PROVIDER) & explicit simulated console labeling.
- R9.4 / R9.5: Escalation overdue SLA scheduler & directive acknowledgement/completion audit trail.
- R6.5: CSV/XLSX strict import safety (duplicate detection & partial-import abort).
- R1.10: Automated authorization matrix generation.
"""

import io
from datetime import timedelta
import pytest
from django.core.files.uploadedfile import SimpleUploadedFile
from django.core.management import call_command
from django.utils import timezone
from rest_framework.test import APIClient

from apps.accounts.models import User, UserToken
from apps.academics.models import Department, Program, AcademicYear, Semester, Division
from apps.escalations.models import (
    EscalationCase,
    EscalationActionDirective,
    EscalationAuditLog,
)
from apps.escalations.tasks import scan_overdue_escalations
from apps.notifications.models import NotificationOutbox, AttendanceIntervention, AppNotification
from apps.students.models import Student, GuardianContact
from apps.students.services import parse_student_file


@pytest.mark.django_db(transaction=True)
def test_intervention_routed_through_outbox_with_simulated_label(settings):
    settings.EMAIL_PROVIDER = "console"
    dept = Department.objects.create(name="CSE", code="CSE_P6")
    prog = Program.objects.create(name="B.Tech CSE", code="BT_CSE_P6", department=dept)
    ay = AcademicYear.objects.create(name="2026-27", start_date="2026-07-01", end_date="2027-06-30", is_current=True)
    sem = Semester.objects.create(program=prog, academic_year=ay, semester_number=5, is_current=True)
    div = Division.objects.create(semester=sem, name="TY-A-P6")
    student = Student.objects.create(
        prn="2026BCS9001", roll_number="01", full_name="Phase6 Student",
        official_email="p6.stu@gcoek.ac.in", division=div, institution=dept.institution,
    )
    GuardianContact.objects.create(
        student=student, relationship="FATHER", full_name="Parent P6",
        email="parent.p6@example.com", is_verified=True, consent_given=True,
    )
    hod = User.objects.create(email="hod.p6@gcoek.ac.in", full_name="HOD P6", role="HOD", department=dept, institution=dept.institution)
    token = UserToken.generate(hod).key

    client = APIClient()
    client.credentials(HTTP_AUTHORIZATION=f"Bearer {token}")
    resp = client.post(
        "/api/v1/notifications/intervention/send/",
        {
            "student_id": student.id,
            "recipient_type": "PARENT",
            "recipient_name": "Parent P6",
            "recipient_email": "parent.p6@example.com",
            "template_type": "PARENT_ALERT",
            "subject_line": "Attendance Alert",
            "message_body": "Please review attendance.",
        },
        format="json",
    )
    assert resp.status_code == 201, resp.data
    intervention = AttendanceIntervention.objects.get(id=resp.data["intervention"]["id"])
    assert intervention.outbox_item is not None
    if intervention.status == "QUEUED":
        from apps.notifications.tasks import dispatch_outbox_notification
        dispatch_outbox_notification(intervention.outbox_item_id)
        intervention.refresh_from_db()
    assert intervention.status == "ACCEPTED_BY_PROVIDER"
    assert intervention.is_simulated is True
    assert intervention.outbox_item.status == "ACCEPTED_BY_PROVIDER"
    assert intervention.outbox_item.provider_name == "SIMULATED_CONSOLE"
    assert intervention.outbox_item.is_simulated is True


@pytest.mark.django_db
def test_escalation_overdue_scheduler_and_directive_acknowledgement():
    dept = Department.objects.create(name="MECH", code="MECH_P6")
    prog = Program.objects.create(name="B.Tech Mech", code="BT_MECH_P6", department=dept)
    ay = AcademicYear.objects.create(name="2026-27", start_date="2026-07-01", end_date="2027-06-30", is_current=True)
    sem = Semester.objects.create(program=prog, academic_year=ay, semester_number=5, is_current=True)
    div = Division.objects.create(semester=sem, name="TY-M-P6")
    student = Student.objects.create(
        prn="2026BME9001", roll_number="01", full_name="Mech Student",
        official_email="mech.stu@gcoek.ac.in", division=div, institution=dept.institution,
    )
    hod = User.objects.create(email="hod.mech.p6@gcoek.ac.in", full_name="HOD Mech", role="HOD", department=dept, institution=dept.institution)
    principal = User.objects.create(email="principal.p6@gcoek.ac.in", full_name="Principal P6", role="PRINCIPAL", institution=dept.institution)

    case = EscalationCase.objects.create(
        institution=dept.institution,
        student=student,
        department=dept,
        division=div,
        initiator=hod,
        current_owner=hod,
        concern_category="ATTENDANCE_SHORTAGE",
        severity="HIGH",
        title="Overdue test case",
        description="Needs action",
        deadline=timezone.now() - timedelta(hours=3),
    )
    directive = EscalationActionDirective.objects.create(
        case=case,
        issued_by=principal,
        assigned_to=hod,
        assigned_role="HOD",
        action_type="COUNSELING",
        directive_text="Counsel student immediately",
    )

    flagged = scan_overdue_escalations()
    assert flagged == 1
    assert EscalationAuditLog.objects.filter(case=case, action="SLA_OVERDUE").exists()
    assert AppNotification.objects.filter(recipient=hod, dedup_key=f"esc_sla_overdue_{case.id}").exists()

    # Running a second time is idempotent
    assert scan_overdue_escalations() == 0

    # Acknowledge & Complete directive audit trail (R9.5)
    token = UserToken.generate(hod).key
    client = APIClient()
    client.credentials(HTTP_AUTHORIZATION=f"Bearer {token}")
    ack_resp = client.post(f"/api/v1/escalations/directives/{directive.id}/acknowledge/", {}, format="json")
    assert ack_resp.status_code == 200
    assert ack_resp.data["status"] == "IN_PROGRESS"
    assert EscalationAuditLog.objects.filter(case=case, action="DIRECTIVE_ACKNOWLEDGED").exists()

    comp_resp = client.post(
        f"/api/v1/escalations/directives/{directive.id}/complete/",
        {"completion_notes": "Counseling completed"},
        format="json",
    )
    assert comp_resp.status_code == 200
    assert comp_resp.data["status"] == "COMPLETED"
    assert EscalationAuditLog.objects.filter(case=case, action="DIRECTIVE_COMPLETED").exists()


@pytest.mark.django_db
def test_strict_student_import_aborts_on_partial_errors_and_detects_duplicates():
    dept = Department.objects.create(name="IT", code="IT_P6")
    prog = Program.objects.create(name="B.Tech IT", code="BT_IT_P6", department=dept)
    ay = AcademicYear.objects.create(name="2026-27", start_date="2026-07-01", end_date="2027-06-30", is_current=True)
    sem = Semester.objects.create(program=prog, academic_year=ay, semester_number=5, is_current=True)
    div = Division.objects.create(semester=sem, name="TY-IT-P6")

    csv_bytes = (
        "prn,roll_number,full_name,email,division\n"
        "2026BIT0001,1,Valid Student,valid@gcoek.ac.in,TY-IT-P6\n"
        "2026BIT0001,2,Duplicate PRN,dup@gcoek.ac.in,TY-IT-P6\n"
    ).encode("utf-8")
    f = SimpleUploadedFile("roster.csv", csv_bytes, content_type="text/csv")

    result = parse_student_file(f, default_division_id=div.id, strict=True)
    assert result["partial_aborted"] is True
    assert result["errors"] == 1
    assert result["duplicate_prns"] == ["2026BIT0001"]
    assert Student.objects.filter(division=div).count() == 0


@pytest.mark.django_db
def test_generate_auth_matrix_command(tmp_path):
    out_file = tmp_path / "MATRIX.md"
    call_command("generate_auth_matrix", output=str(out_file))
    content = out_file.read_text(encoding="utf-8")
    assert "/api/v1/" in content
    assert "Permission Classes" in content
