"""
Tests for Phase 4.5: High-Performance Ingestion, Calculation Caching, and Master Data HTTP Headers.
Validates:
- DATA-02: Student CSV import batch chunking (batch_size=500), bulk creation/updates, and bulk enrollments.
- PERF-01: calculate_student_attendance result caching and cache invalidation on mark/correction.
- PERF-02: HTTP Cache-Control: public, max-age=3600 on master data endpoints.
"""

import io
import pytest
from django.core.cache import cache
from django.utils import timezone
from rest_framework.test import APIClient
from apps.accounts.models import User
from apps.academics.models import Department, Program, AcademicYear, Semester, Division, Subject
from apps.rooms.models import Room
from apps.students.models import Student, DivisionEnrollment
from apps.timetable.models import LectureSession
from apps.attendance.models import AttendanceRecord, AttendanceSessionState
from apps.attendance.services import (
    calculate_student_attendance,
    record_roster_attendance,
    invalidate_student_attendance_cache
)
from apps.students.services import parse_student_file
from apps.corrections.services import submit_correction_request, review_correction_request

@pytest.fixture
def setup_perf_env(db):
    cache.clear()
    dept = Department.objects.create(name="Computer Science & Engineering", code="CSE")
    prog = Program.objects.create(name="B.Tech Computer Science", code="BT-CSE", department=dept)
    ay = AcademicYear.objects.create(name="2026-2027", start_date="2026-06-01", end_date="2027-05-31")
    sem = Semester.objects.create(program=prog, academic_year=ay, semester_number=5, term_type="ODD")
    div = Division.objects.create(semester=sem, name="TY-A")
    subj = Subject.objects.create(name="Operating Systems", code="CS501", department=dept, semester=sem, subject_type="THEORY")

    faculty = User.objects.create(
        email="faculty.perf@gcoek.ac.in",
        full_name="Prof. Perf Faculty",
        role="FACULTY",
        department=dept
    )
    admin = User.objects.create(
        email="admin.perf@gcoek.ac.in",
        full_name="Admin Perf",
        role="ADMIN",
        department=dept
    )
    student = Student.objects.create(
        prn="2026BTECS00999",
        roll_number="999",
        full_name="Performance Student",
        official_email="stu.perf@gcoek.ac.in",
        division=div
    )
    DivisionEnrollment.objects.create(
        student=student,
        division=div,
        academic_year=ay,
        start_date=timezone.now().date()
    )

    room = Room.objects.create(name="LH-101", room_type="CLASSROOM", capacity=60)

    session = LectureSession.objects.create(
        division=div,
        subject=subj,
        faculty=faculty,
        room=room,
        session_date=timezone.now().date(),
        start_time="10:00:00",
        end_time="11:00:00",
        session_type="THEORY",
        status="SCHEDULED"
    )

    return {
        "dept": dept,
        "div": div,
        "subj": subj,
        "faculty": faculty,
        "admin": admin,
        "student": student,
        "room": room,
        "session": session,
    }

@pytest.mark.django_db
def test_data_02_student_csv_import_batch_chunking(setup_perf_env):
    """DATA-02: Test that bulk student import correctly chunks and processes new and existing students."""
    div = setup_perf_env["div"]
    admin = setup_perf_env["admin"]

    # Generate synthetic student CSV content
    lines = ["prn,roll_number,full_name,official_email,division,batch"]
    for i in range(1, 26):
        lines.append(f"2026BATCH{i:04d},{i},Batch Student {i},batch.stu{i}@gcoek.ac.in,{div.name},A1")

    # Add the pre-existing student from fixture to verify update behavior in batch
    lines.append(f"{setup_perf_env['student'].prn},999,Performance Student Updated,{setup_perf_env['student'].official_email},{div.name},A2")

    csv_bytes = "\n".join(lines).encode('utf-8')
    file_obj = io.BytesIO(csv_bytes)
    file_obj.name = "batch_test.csv"

    res = parse_student_file(
        file_obj=file_obj,
        default_division_id=div.id,
        uploaded_by=admin,
        dry_run=False
    )

    assert res["is_dry_run"] is False
    assert res["errors"] == 0
    assert res["imported"] == 25
    assert res["updated"] == 1

    # Verify updated student attributes
    stu = Student.objects.get(prn=setup_perf_env["student"].prn)
    assert stu.full_name == "Performance Student Updated"
    assert stu.batch == "A2"

    # Verify enrollments were created in bulk
    new_stu = Student.objects.get(prn="2026BATCH0001")
    assert new_stu.enrollments.filter(division=div, end_date__isnull=True).exists()

@pytest.mark.django_db
def test_perf_01_attendance_calculation_caching_and_invalidation(setup_perf_env):
    """PERF-01: Verifies calculation result is cached and invalidated when attendance is recorded or corrected."""
    div = setup_perf_env["div"]
    ay = setup_perf_env["div"].semester.academic_year
    dept = setup_perf_env["dept"]
    faculty = setup_perf_env["faculty"]
    room = setup_perf_env["room"]

    # Create fresh student with no sessions conducted yet
    student = Student.objects.create(
        prn="2026BTECS00888",
        roll_number="888",
        full_name="Cache Student",
        official_email="stu.cache@gcoek.ac.in",
        division=div
    )
    DivisionEnrollment.objects.create(
        student=student,
        division=div,
        academic_year=ay,
        start_date=timezone.now().date()
    )

    # Initial calculation (0 sessions conducted with marks) -> Zero session convention: 100.00%
    res0 = calculate_student_attendance(student)
    assert res0["total_conducted"] == 0
    assert res0["overall_percentage"] == 100.00

    session = setup_perf_env["session"]
    session.status = "CONDUCTED"
    session.save()

    # Mark attendance for all active division students as PRESENT to satisfy RULE-ATT-004
    active_students = list(Student.objects.filter(division=div, status="ACTIVE"))
    records_data = [{"student_id": s.id, "status": "PRESENT"} for s in active_students]

    record_roster_attendance(
        session=session,
        records_data=records_data,
        user=faculty,
        finalize=True
    )

    # Cache should be invalidated by record_roster_attendance
    res2 = calculate_student_attendance(student)
    assert res2["total_conducted"] == 1
    assert res2["total_attended"] == 1
    assert res2["overall_percentage"] == 100.00

    # Modify record in database directly without invalidation to prove cached response is returned
    AttendanceRecord.objects.filter(session=session, student=student).update(status="ABSENT")
    res_cached = calculate_student_attendance(student)
    assert res_cached["overall_percentage"] == 100.00 # Still cached!

    # Now invalidate cache explicitly
    invalidate_student_attendance_cache(student.id)
    res_fresh = calculate_student_attendance(student)
    assert res_fresh["overall_percentage"] == 0.00 # Fresh calculation picks up the change

@pytest.mark.django_db
def test_perf_02_master_data_cache_control_headers(setup_perf_env):
    """PERF-02: Verifies that academic and room master data endpoints return Cache-Control: public, max-age=3600."""
    admin = setup_perf_env["admin"]
    client = APIClient()
    client.force_authenticate(user=admin)

    # Test Department endpoint
    res_dept = client.get("/api/v1/academics/departments/")
    assert res_dept.status_code == 200
    assert "Cache-Control" in res_dept.headers
    assert res_dept.headers["Cache-Control"] == "public, max-age=3600"

    # Test Program endpoint
    res_prog = client.get("/api/v1/academics/programs/")
    assert res_prog.status_code == 200
    assert res_prog.headers.get("Cache-Control") == "public, max-age=3600"

    # Test Division endpoint
    res_div = client.get("/api/v1/academics/divisions/")
    assert res_div.status_code == 200
    assert res_div.headers.get("Cache-Control") == "public, max-age=3600"

    # Test Room endpoint
    res_room = client.get("/api/v1/rooms/rooms/")
    assert res_room.status_code == 200
    assert res_room.headers.get("Cache-Control") == "public, max-age=3600"


@pytest.mark.django_db
def test_perf_01_cross_worker_shared_cache_consistency():
    """
    PERF-01-PROD: Verifies that DatabaseCache ensures shared state and cache invalidation
    across separate Gunicorn worker processes / independent cache instances without Redis.
    """
    from django.core.management import call_command
    from django.core.cache.backends.db import DatabaseCache
    from django.db import connection

    table_name = "ams_test_worker_cache"
    # Create test cache table in the test database
    call_command("createcachetable", table_name)

    # Instantiate two separate cache client instances representing Worker 1 and Worker 2
    worker_1_cache = DatabaseCache(table_name, {"TIMEOUT": 300})
    worker_2_cache = DatabaseCache(table_name, {"TIMEOUT": 300})

    # Worker 1 computes and caches attendance calculation
    calc_payload = {
        "student_id": 999,
        "overall_percentage": 85.00,
        "is_deficient": False,
        "total_conducted": 20,
        "total_attended": 17,
    }
    cache_key = "ams:stu_att:999:all:s1:d1"
    worker_1_cache.set(cache_key, calc_payload, timeout=300)

    # Worker 2 retrieves the cached entry
    retrieved_by_worker_2 = worker_2_cache.get(cache_key)
    assert retrieved_by_worker_2 is not None
    assert retrieved_by_worker_2["overall_percentage"] == 85.00
    assert retrieved_by_worker_2["total_attended"] == 17

    # Worker 1 invalidates student cache version
    version_key = "ams:stu_ver:999"
    worker_1_cache.set(version_key, 2, timeout=86400)

    # Worker 2 sees the new version immediately
    assert worker_2_cache.get(version_key) == 2

    # Clean up test table
    with connection.cursor() as cursor:
        cursor.execute(f"DROP TABLE IF EXISTS {table_name}")


@pytest.mark.django_db
def test_metrics_endpoint_access_and_payload(setup_perf_env, monkeypatch):
    """
    PERF-METRICS-01: Verify /api/v1/metrics/ RBAC isolation, metric payloads,
    and token-based monitoring access.
    """
    admin = setup_perf_env["admin"]
    faculty = setup_perf_env["faculty"]

    client = APIClient()

    # 1. Anonymous access is forbidden
    resp = client.get('/api/v1/metrics/')
    assert resp.status_code in [401, 403]

    # 2. Faculty access is forbidden
    client.force_authenticate(user=faculty)
    resp = client.get('/api/v1/metrics/')
    assert resp.status_code == 403

    # 3. Admin access succeeds and returns complete operational metrics
    client.force_authenticate(user=admin)
    resp = client.get('/api/v1/metrics/')
    assert resp.status_code == 200
    data = resp.json()
    assert "system_status" in data
    assert "database" in data
    assert data["database"]["connected"] is True
    assert "outbox_queue" in data
    assert "pending" in data["outbox_queue"]
    assert "notification_worker" in data
    assert "backups" in data

    # 4. Token-based access works for external monitoring without user session
    client.force_authenticate(user=None)
    monkeypatch.setenv("METRICS_AUTH_TOKEN", "PrometheusMonitoringSecret2026")
    resp_token = client.get('/api/v1/metrics/', HTTP_X_METRICS_TOKEN="PrometheusMonitoringSecret2026")
    assert resp_token.status_code == 200
    assert resp_token.json()["database"]["connected"] is True


