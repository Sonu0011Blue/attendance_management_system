"""
Phase 7 Verification Tests:
- R5.5: Timezone boundary accuracy (Asia/Kolkata midnight boundaries).
- R5.6: Migration reversibility for recent migrations.
- R12.4: 3,000-student bulk attendance calculation & report generation < 2.0s,
         plus 150 concurrent attendance submissions.
"""

import time
from concurrent.futures import ThreadPoolExecutor
from datetime import date, time as dtime, datetime
from zoneinfo import ZoneInfo

import pytest
from django.conf import settings
from django.core.management import call_command
from django.db import connections
from django.utils import timezone

from apps.academics.models import Department, Program, AcademicYear, Semester, Division, Subject
from apps.accounts.models import User
from apps.attendance.models import AttendanceRecord
from apps.attendance.services import calculate_bulk_student_attendance
from apps.rooms.models import Room
from apps.students.models import Student
from apps.timetable.models import LectureSession


@pytest.mark.django_db
def test_timezone_ist_midnight_boundary_accuracy():
    assert settings.USE_TZ is True
    assert settings.TIME_ZONE == "Asia/Kolkata"

    ist = ZoneInfo("Asia/Kolkata")
    dt_late = datetime(2026, 10, 20, 23, 55, 0, tzinfo=ist)
    dt_early = datetime(2026, 10, 21, 0, 5, 0, tzinfo=ist)

    # In UTC, 23:55 IST is 18:25 UTC (same UTC date 20), 00:05 IST is 18:35 UTC (still UTC date 20!)
    assert timezone.localtime(dt_late, ist).date() == date(2026, 10, 20)
    assert timezone.localtime(dt_early, ist).date() == date(2026, 10, 21)


@pytest.mark.django_db(transaction=True)
def test_migration_reversibility_notifications_and_audit():
    # Reverse notifications 0006 -> 0005 and re-apply 0006
    call_command("migrate", "notifications", "0005", verbosity=0)
    call_command("migrate", "notifications", "0006", verbosity=0)

    # Reverse audit 0005 -> 0004 and re-apply 0005
    call_command("migrate", "audit", "0004", verbosity=0)
    call_command("migrate", "audit", "0005", verbosity=0)


@pytest.mark.django_db
def test_scale_3000_students_bulk_calculation_under_2s():
    dept = Department.objects.create(name="Scale Dept", code="SCL_P7")
    prog = Program.objects.create(name="B.Tech Scale", code="BT_SCL_P7", department=dept)
    ay = AcademicYear.objects.create(name="2026-27", start_date="2026-07-01", end_date="2027-06-30", is_current=True)
    sem = Semester.objects.create(program=prog, academic_year=ay, semester_number=5, is_current=True)
    div = Division.objects.create(semester=sem, name="TY-SCALE")
    subj = Subject.objects.create(
        department=dept, semester=sem, code="CS799", name="Scale Testing",
        subject_type="THEORY", institution=dept.institution,
    )
    room = Room.objects.create(name="R-SCALE", capacity=120, institution=dept.institution)
    fac = User.objects.create(email="fac.scale@gcoek.ac.in", full_name="Scale Faculty", role="FACULTY", department=dept, institution=dept.institution)

    students = [
        Student(
            prn=f"2026SCL{i:04d}",
            roll_number=f"{i:04d}",
            full_name=f"Scale Student {i}",
            official_email=f"scl{i}@gcoek.ac.in",
            division=div,
            institution=dept.institution,
        )
        for i in range(3000)
    ]
    Student.objects.bulk_create(students, batch_size=500)
    created_students = list(Student.objects.filter(division=div))

    sessions = [
        LectureSession.objects.create(
            institution=dept.institution,
            division=div,
            subject=subj,
            faculty=fac,
            room=room,
            session_date=date(2026, 9, 1 + idx),
            start_time=dtime(9, 15),
            end_time=dtime(10, 15),
            status="CONDUCTED",
        )
        for idx in range(5)
    ]

    records = []
    for ses in sessions:
        for idx, st in enumerate(created_students):
            records.append(
                AttendanceRecord(
                    session=ses,
                    student=st,
                    status="PRESENT" if (idx % 4 != 0) else "ABSENT",
                    marked_by=fac,
                )
            )
    AttendanceRecord.objects.bulk_create(records, batch_size=2000)

    t0 = time.perf_counter()
    results = calculate_bulk_student_attendance(created_students)
    elapsed = time.perf_counter() - t0
    print(f"[SCALE-3000] calculate_bulk_student_attendance elapsed={elapsed:.4f}s")

    assert len(results) == 3000
    assert elapsed < 2.0, f"3,000-student bulk calculation took {elapsed:.3f}s (>= 2.0s)"


@pytest.mark.django_db(transaction=True)
def test_150_concurrent_attendance_submissions():
    dept = Department.objects.create(name="Conc Dept", code="CNC_P7")
    prog = Program.objects.create(name="B.Tech Conc", code="BT_CNC_P7", department=dept)
    ay = AcademicYear.objects.create(name="2026-27", start_date="2026-07-01", end_date="2027-06-30", is_current=True)
    sem = Semester.objects.create(program=prog, academic_year=ay, semester_number=5, is_current=True)
    div = Division.objects.create(semester=sem, name="TY-CONC")
    subj = Subject.objects.create(
        department=dept, semester=sem, code="CS798", name="Concurrency",
        subject_type="THEORY", institution=dept.institution,
    )
    room = Room.objects.create(name="R-CONC", capacity=200, institution=dept.institution)
    fac = User.objects.create(email="fac.conc@gcoek.ac.in", full_name="Conc Faculty", role="FACULTY", department=dept, institution=dept.institution)
    session = LectureSession.objects.create(
        institution=dept.institution,
        division=div,
        subject=subj,
        faculty=fac,
        room=room,
        session_date=date(2026, 9, 10),
        start_time=dtime(10, 15),
        end_time=dtime(11, 15),
        status="CONDUCTED",
    )

    students = [
        Student.objects.create(
            prn=f"2026CNC{i:04d}",
            roll_number=f"{i:04d}",
            full_name=f"Conc Student {i}",
            official_email=f"cnc{i}@gcoek.ac.in",
            division=div,
            institution=dept.institution,
        )
        for i in range(150)
    ]

    is_pg = connections["default"].vendor == "postgresql"
    max_workers = 16 if is_pg else 1  # SQLite serializes writes; PG exercises true parallel connections

    def _submit_one(st: Student):
        try:
            AttendanceRecord.objects.update_or_create(
                session=session,
                student=st,
                defaults={"status": "PRESENT", "marked_by": fac},
            )
        finally:
            connections.close_all()

    t0 = time.perf_counter()
    with ThreadPoolExecutor(max_workers=max_workers) as pool:
        list(pool.map(_submit_one, students))
    elapsed = time.perf_counter() - t0

    assert AttendanceRecord.objects.filter(session=session).count() == 150
    assert elapsed < 15.0
