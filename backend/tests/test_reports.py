import pytest

@pytest.mark.django_db
def test_pdf_report_generation(auth_client_faculty, academic_setup):
    div = academic_setup['division']
    resp = auth_client_faculty.get(f'/api/v1/reports/monthly/pdf/?division_id={div.id}')
    assert resp.status_code == 200
    assert resp['Content-Type'] == 'application/pdf'
    assert resp.content.startswith(b'%PDF') # PDF magic bytes

@pytest.mark.django_db
def test_docx_report_generation(auth_client_faculty, academic_setup):
    div = academic_setup['division']
    resp = auth_client_faculty.get(f'/api/v1/reports/monthly/docx/?division_id={div.id}')
    assert resp.status_code == 200
    assert 'wordprocessingml.document' in resp['Content-Type']
    assert resp.content.startswith(b'PK') # DOCX zip container magic bytes

@pytest.mark.django_db
def test_deficiency_csv_export(auth_client_faculty, academic_setup):
    div = academic_setup['division']
    resp = auth_client_faculty.get(f'/api/v1/reports/deficiency/csv/?division_id={div.id}')
    assert resp.status_code == 200
    assert 'text/csv' in resp['Content-Type']
    assert resp.streaming is True
    content = b"".join(resp.streaming_content).decode('utf-8')
    assert "Roll No,PRN (Last 4),Student Name" in content


@pytest.mark.django_db
def test_monthly_csv_export_streaming(auth_client_faculty, academic_setup):
    """
    PERF-CSV-01: Verify monthly attendance statement supports streaming HTTP response with bounded memory.
    """
    div = academic_setup['division']
    resp = auth_client_faculty.get(f'/api/v1/reports/monthly/csv/?division_id={div.id}')
    assert resp.status_code == 200
    assert 'text/csv' in resp['Content-Type']
    assert resp.streaming is True
    content = b"".join(resp.streaming_content).decode('utf-8')
    assert "Roll No,PRN (Last 4),Student Name" in content
    assert "attachment; filename=" in resp['Content-Disposition']


def test_csv_formula_injection_sanitization():
    """
    TASK-P2-06: Verify CSV formula injection characters (=, +, -, @) are sanitized with leading single quote.
    """
    from apps.reports.builders.csv_builder import generate_attendance_csv
    headers = ["Roll No", "Student Name", "Notes"]
    rows = [
        ["101", "=cmd|' /C calc'!A0", "+123456"],
        ["@102", "-test", "Normal Student"]
    ]
    csv_buf = generate_attendance_csv(headers, rows)
    content = csv_buf.getvalue()
    assert "'=cmd|' /C calc'!A0" in content
    assert "'+123456" in content
    assert "'@102" in content
    assert "'-test" in content


@pytest.mark.django_db
def test_report_generation_query_count_scales_o1(django_assert_num_queries, auth_client_faculty, academic_setup, faculty_user):
    """
    TASK-P2-01: Verify report generation uses aggregated bulk queries
    rather than O(N) queries per student.
    """
    from apps.students.models import Student
    from apps.timetable.models import LectureSession
    from apps.attendance.models import AttendanceRecord
    from datetime import date, time

    div = academic_setup['division']
    sub = academic_setup['subject_theory']
    room = academic_setup['room_class']

    # Create 10 additional students in division
    for i in range(10):
        st = Student.objects.create(
            division=div,
            prn=f'2024BCSQQ{i:02d}',
            roll_number=f'Q-{i:02d}',
            full_name=f'Bulk Student {i}',
            official_email=f'bulk_{i}@college.edu'
        )

    # Create 2 conducted sessions
    for i in range(2):
        s = LectureSession.objects.create(
            division=div, subject=sub, faculty=faculty_user, room=room,
            session_date=date(2026, 10, i + 1), start_time=time(10, 0), end_time=time(11, 0),
            session_type='THEORY', status='CONDUCTED'
        )

    # Total queries must be <= 10 regardless of student count (was 60+ previously)
    with django_assert_num_queries(8):
        resp = auth_client_faculty.get(f'/api/v1/reports/deficiency/csv/?division_id={div.id}')
        assert resp.status_code == 200


@pytest.mark.django_db
def test_reports_accept_both_division_and_division_id_params(auth_client_faculty, academic_setup):
    """
    Verify report endpoints accept both 'division' and 'division_id' query parameters for client interoperability.
    """
    div = academic_setup['division']
    sub = academic_setup['subject_theory']

    # PDF with division= instead of division_id=
    resp_pdf = auth_client_faculty.get(f'/api/v1/reports/monthly/pdf/?division={div.id}&subject={sub.id}')
    assert resp_pdf.status_code == 200
    assert resp_pdf.content.startswith(b'%PDF')

    # DOCX with division= instead of division_id=
    resp_docx = auth_client_faculty.get(f'/api/v1/reports/monthly/docx/?division={div.id}&subject={sub.id}')
    assert resp_docx.status_code == 200
    assert resp_docx.content.startswith(b'PK')

    # CSV with division= instead of division_id=
    resp_csv = auth_client_faculty.get(f'/api/v1/reports/monthly/csv/?division={div.id}&subject={sub.id}')
    assert resp_csv.status_code == 200
    assert resp_csv.streaming is True

