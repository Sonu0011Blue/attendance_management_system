"""
Phase 3: PostgreSQL Concurrency Suite, Audit Trigger, Safe User Deactivation (SEC-V-08),
and Timetable Versioning Regression Tests (R7.5/R7.6).
"""

import threading
from datetime import date, time, timedelta

import pytest
from django.db import connection, connections
from django.utils import timezone
from rest_framework.test import APIClient

from apps.academics.models import AcademicYear, Department, Division, Program, Semester, Subject
from apps.accounts.models import User
from apps.attendance.models import AttendanceRecord
from apps.audit.models import AuditEntry
from apps.corrections.models import CorrectionRequest
from apps.corrections.services import StaleCorrectionError, review_correction_request
from apps.institutions.models import Institution
from apps.notifications.models import NotificationOutbox
from apps.notifications.services import ConsoleEmailProvider, process_outbox_queue
from apps.rooms.models import Room
from apps.students.models import Student
from apps.timetable.models import (
    DepartmentTimetableProposal,
    LectureSession,
    TimetableSlot,
    TimetableVersion,
)
from apps.timetable.proposal_services import (
    IllegalProposalTransitionError,
    finalize_department_proposal,
    publish_timetable_proposal,
    submit_proposal_for_institutional_review,
)


def _pg_only():
    return pytest.mark.skipif(
        connection.vendor != "postgresql",
        reason="PostgreSQL-only concurrency verification (GAP-DB-01 / R5.4)",
    )


@pytest.fixture
def pg_base_env(db):
    inst = Institution.objects.get_or_create(
        code="GCOEK", defaults={"name": "GCOEK", "slug": "gcoek"}
    )[0]
    dept = Department.objects.create(name="CSE-PG", code="CSEPG", institution=inst)
    ay = AcademicYear.objects.create(
        institution=inst, name="2026-27", start_date=date(2026, 7, 1), end_date=date(2027, 5, 31)
    )
    prog = Program.objects.create(department=dept, name="BTech CSE", code="BTCSEPG")
    sem = Semester.objects.create(program=prog, academic_year=ay, semester_number=3, term_type="ODD")
    div = Division.objects.create(semester=sem, name="PG-A")
    subj = Subject.objects.create(institution=inst, department=dept, semester=sem, name="DBMS", code="CS301PG")
    room = Room.objects.create(institution=inst, name="PG101", room_type="CLASSROOM", capacity=60)
    fac = User.objects.create_user(email="fac_pg@gcoek.edu", full_name="Fac PG", role="FACULTY", institution=inst, department=dept)
    hod = User.objects.create_user(email="hod_pg@gcoek.edu", full_name="HOD PG", role="HOD", institution=inst, department=dept)
    office = User.objects.create_user(email="off_pg@gcoek.edu", full_name="Office PG", role="INSTITUTE_OFFICE", institution=inst)
    admin = User.objects.create_user(email="adm_pg@gcoek.edu", full_name="Admin PG", role="ADMIN", institution=inst)
    student = Student.objects.create(
        institution=inst, prn="24PG01", roll_number="01", full_name="Stud PG", official_email="spg@gcoek.edu", division=div
    )
    return {
        "inst": inst, "dept": dept, "ay": ay, "prog": prog, "sem": sem, "div": div,
        "subj": subj, "room": room, "fac": fac, "hod": hod, "office": office, "admin": admin, "student": student,
    }


@_pg_only()
@pytest.mark.django_db(transaction=True)
def test_pg_concurrent_timetable_finalize(pg_base_env):
    d = pg_base_env
    prop = DepartmentTimetableProposal.objects.create(
        institution=d["inst"],
        department=d["dept"],
        academic_year=d["ay"],
        semester=d["sem"],
        division=d["div"],
        title="Concurrent Finalize",
        created_by=d["hod"],
        status="FACULTY_COORDINATION",
        proposed_slots=[{
            "id": "s1",
            "subject_id": d["subj"].id,
            "faculty_id": d["fac"].id,
            "room_id": d["room"].id,
            "day_of_week": 1,
            "start_time": "09:00",
            "end_time": "10:00",
            "session_type": "THEORY",
            "batch": "",
        }],
    )

    barrier = threading.Barrier(2)
    outcomes = []
    lock = threading.Lock()

    def worker():
        try:
            barrier.wait(timeout=5)
            p = DepartmentTimetableProposal.objects.get(pk=prop.pk)
            finalize_department_proposal(p, d["hod"])
            with lock:
                outcomes.append("OK")
        except IllegalProposalTransitionError:
            with lock:
                outcomes.append("CONFLICT")
        except Exception as exc:
            with lock:
                outcomes.append(f"ERR:{type(exc).__name__}:{exc}")
        finally:
            connections.close_all()

    t1 = threading.Thread(target=worker)
    t2 = threading.Thread(target=worker)
    t1.start()
    t2.start()
    t1.join()
    t2.join()

    prop.refresh_from_db()
    assert prop.status == "DEPARTMENT_FINALIZATION"
    assert outcomes.count("OK") >= 1
    assert all(o in ("OK", "CONFLICT") for o in outcomes), f"Unexpected outcomes: {outcomes}"


@_pg_only()
@pytest.mark.django_db(transaction=True)
def test_pg_concurrent_correction_approval(pg_base_env):
    d = pg_base_env
    sess = LectureSession.objects.create(
        institution=d["inst"], division=d["div"], subject=d["subj"], faculty=d["fac"], room=d["room"],
        session_date=date(2026, 10, 15), start_time=time(10, 0), end_time=time(11, 0), status="CONDUCTED",
    )
    rec = AttendanceRecord.objects.create(session=sess, student=d["student"], status="ABSENT", marked_by=d["fac"])
    corr = CorrectionRequest.objects.create(
        attendance_record=rec, requested_by=d["fac"], original_status="ABSENT", new_status="PRESENT",
        reason="Concurrent review test", status="PENDING",
    )

    hod2 = User.objects.create_user(email="hod2_pg@gcoek.edu", full_name="HOD2 PG", role="HOD", institution=d["inst"], department=d["dept"])
    barrier = threading.Barrier(2)
    outcomes = []
    lock = threading.Lock()

    def worker(reviewer_user):
        try:
            barrier.wait(timeout=5)
            c = CorrectionRequest.objects.get(pk=corr.pk)
            review_correction_request(c, approved=True, reviewer=reviewer_user, remarks="Approved")
            with lock:
                outcomes.append("APPROVED")
        except (StaleCorrectionError, ValueError):
            with lock:
                outcomes.append("REJECTED_STALE")
        except Exception as exc:
            with lock:
                outcomes.append(f"ERR:{type(exc).__name__}:{exc}")
        finally:
            connections.close_all()

    t1 = threading.Thread(target=worker, args=(d["hod"],))
    t2 = threading.Thread(target=worker, args=(hod2,))
    t1.start()
    t2.start()
    t1.join()
    t2.join()

    assert outcomes.count("APPROVED") == 1, f"Expected exactly 1 approval, got: {outcomes}"
    assert outcomes.count("REJECTED_STALE") == 1, f"Expected 1 stale/rejected, got: {outcomes}"
    rec.refresh_from_db()
    assert rec.status == "PRESENT"


@_pg_only()
@pytest.mark.django_db(transaction=True)
def test_pg_concurrent_outbox_claim(pg_base_env, settings):
    from unittest.mock import patch

    settings.EMAIL_PROVIDER = "console"
    settings.EMAIL_BACKEND = "django.core.mail.backends.console.EmailBackend"
    d = pg_base_env

    for i in range(6):
        NotificationOutbox.objects.create(
            student=d["student"],
            recipient_email=f"outbox_pg_{i}@gcoek.edu",
            subject_line="Alert",
            body_text="Body",
            status="PENDING",
        )

    delivered = []
    lock = threading.Lock()
    barrier = threading.Barrier(2)
    errors = []

    def fake_send(self2, to_email, subject, body):
        with lock:
            delivered.append(to_email)
        return True

    def worker():
        try:
            barrier.wait(timeout=5)
            process_outbox_queue(batch_size=6, max_retries=3)
        except Exception as exc:
            with lock:
                errors.append(exc)
        finally:
            connections.close_all()

    with patch.object(ConsoleEmailProvider, "send_email", fake_send):
        t1 = threading.Thread(target=worker)
        t2 = threading.Thread(target=worker)
        t1.start()
        t2.start()
        t1.join()
        t2.join()

    assert errors == []
    assert len(delivered) == 6
    assert len(set(delivered)) == 6
    assert NotificationOutbox.objects.filter(status="ACCEPTED_BY_PROVIDER").count() == 6


@_pg_only()
@pytest.mark.django_db(transaction=True)
def test_pg_concurrent_slot_creation_advisory_lock(pg_base_env):
    d = pg_base_env
    barrier = threading.Barrier(2)
    outcomes = []
    lock = threading.Lock()

    payload = {
        "academic_year": d["ay"].id,
        "division": d["div"].id,
        "subject": d["subj"].id,
        "faculty": d["fac"].id,
        "room": d["room"].id,
        "day_of_week": 2,
        "start_time": "11:00:00",
        "end_time": "12:00:00",
        "session_type": "THEORY",
        "batch": "",
    }

    def worker():
        try:
            barrier.wait(timeout=5)
            c = APIClient()
            c.force_authenticate(user=d["admin"])
            resp = c.post("/api/v1/timetable/slots/", payload, format="json")
            with lock:
                outcomes.append(resp.status_code)
        except Exception as exc:
            with lock:
                outcomes.append(f"ERR:{type(exc).__name__}:{exc}")
        finally:
            connections.close_all()

    t1 = threading.Thread(target=worker)
    t2 = threading.Thread(target=worker)
    t1.start()
    t2.start()
    t1.join()
    t2.join()

    assert outcomes.count(201) == 1, f"Expected 1 created slot (201), got: {outcomes}"
    assert any(code in (400, 409) for code in outcomes), f"Expected collision (400/409), got: {outcomes}"
    assert TimetableSlot.objects.filter(division=d["div"], day_of_week=2, is_active=True).count() == 1


@pytest.mark.django_db
def test_sec_v08_user_deactivation_returns_200_with_audit_entries(pg_base_env):
    d = pg_base_env
    target = d["fac"]
    AuditEntry.objects.create(
        institution=d["inst"],
        actor=target,
        action_type="CREATE",
        entity_name="AttendanceRecord",
        entity_id="42",
        reason="Historical audit row",
    )

    c_admin = APIClient()
    c_admin.force_authenticate(user=d["admin"])
    resp = c_admin.delete(f"/api/v1/auth/users/{target.id}/")
    assert resp.status_code == 200
    assert resp.data["is_active"] is False
    target.refresh_from_db()
    assert target.is_active is False
    assert AuditEntry.objects.filter(actor=target).exists()


@pytest.mark.django_db
def test_r7_5_r7_6_timetable_versioning_and_future_session_reconciliation(pg_base_env):
    d = pg_base_env
    today = timezone.localdate()

    # Historical conducted session (must NEVER be touched)
    past_conducted = LectureSession.objects.create(
        institution=d["inst"], division=d["div"], subject=d["subj"], faculty=d["fac"], room=d["room"],
        session_date=today - timedelta(days=2), start_time=time(9, 0), end_time=time(10, 0), status="CONDUCTED",
    )
    # Future scheduled session without attendance records (must be reconciled -> CANCELLED)
    future_unmarked = LectureSession.objects.create(
        institution=d["inst"], division=d["div"], subject=d["subj"], faculty=d["fac"], room=d["room"],
        session_date=today + timedelta(days=3), start_time=time(9, 0), end_time=time(10, 0), status="SCHEDULED",
    )

    prop = DepartmentTimetableProposal.objects.create(
        institution=d["inst"], department=d["dept"], academic_year=d["ay"], semester=d["sem"], division=d["div"],
        title="Versioned Publish", created_by=d["hod"], status="FACULTY_COORDINATION",
        proposed_slots=[{
            "id": "s1",
            "subject_id": d["subj"].id,
            "faculty_id": d["fac"].id,
            "room_id": d["room"].id,
            "day_of_week": 3,
            "start_time": "10:00",
            "end_time": "11:00",
            "session_type": "THEORY",
            "batch": "",
        }],
    )
    finalize_department_proposal(prop, d["hod"])
    submit_proposal_for_institutional_review(prop, d["hod"])
    publish_timetable_proposal(prop, d["office"])

    v1 = TimetableVersion.objects.get(division=d["div"], academic_year=d["ay"], version_number=1)
    assert v1.is_active is True
    assert v1.effective_from == today

    past_conducted.refresh_from_db()
    future_unmarked.refresh_from_db()
    assert past_conducted.status == "CONDUCTED"
    assert future_unmarked.status == "CANCELLED"
