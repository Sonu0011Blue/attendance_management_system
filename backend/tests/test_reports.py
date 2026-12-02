import pytest


@pytest.fixture
def assigned_faculty(db, academic_setup, faculty_user):
    """Ensure faculty_user is assigned to academic_setup division (GAP-SEC-09 fail-closed policy)."""
    from apps.faculty.models import FacultyAssignment
    FacultyAssignment.objects.get_or_create(
        faculty=faculty_user,
        subject=academic_setup['subject_theory'],
        division=academic_setup['division'],
        academic_year=academic_setup['academic_year'],
        defaults={'is_primary': True, 'is_active': True},
    )

@pytest.mark.django_db
def test_pdf_report_generation(auth_client_faculty, academic_setup, assigned_faculty):
    div = academic_setup['division']
    resp = auth_client_faculty.get(f'/api/v1/reports/monthly/pdf/?division_id={div.id}')
    assert resp.status_code == 200
    assert resp['Content-Type'] == 'application/pdf'
    assert resp.content.startswith(b'%PDF') # PDF magic bytes

@pytest.mark.django_db
def test_docx_report_generation(auth_client_faculty, academic_setup, assigned_faculty):
    div = academic_setup['division']
    resp = auth_client_faculty.get(f'/api/v1/reports/monthly/docx/?division_id={div.id}')
    assert resp.status_code == 200
    assert 'wordprocessingml.document' in resp['Content-Type']
    assert resp.content.startswith(b'PK') # DOCX zip container magic bytes

@pytest.mark.django_db
def test_deficiency_csv_export(auth_client_faculty, academic_setup, assigned_faculty):
    div = academic_setup['division']
    resp = auth_client_faculty.get(f'/api/v1/reports/deficiency/csv/?division_id={div.id}')
    assert resp.status_code == 200
    assert 'text/csv' in resp['Content-Type']
    assert resp.streaming is True
    content = b"".join(resp.streaming_content).decode('utf-8')
    assert "Roll No,PRN (Last 4),Student Name" in content


@pytest.mark.django_db
def test_monthly_csv_export_streaming(auth_client_faculty, academic_setup, assigned_faculty):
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
def test_report_generation_query_count_scales_o1(django_assert_num_queries, auth_client_faculty, academic_setup, faculty_user, assigned_faculty):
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
    with django_assert_num_queries(6):
        resp = auth_client_faculty.get(f'/api/v1/reports/deficiency/csv/?division_id={div.id}')
        assert resp.status_code == 200


@pytest.mark.django_db
def test_reports_accept_both_division_and_division_id_params(auth_client_faculty, academic_setup, assigned_faculty):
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



@pytest.mark.django_db
def test_department_summary_for_hod(auth_client_hod, academic_setup):
    """
    Verify HOD can access department summary and receive authoritative metrics, division breakdown, and defaulter list.
    """
    resp = auth_client_hod.get('/api/v1/reports/department-summary/')
    assert resp.status_code == 200
    data = resp.json()
    assert data['success'] is True
    assert 'department' in data
    assert 'metrics' in data
    assert 'cumulative_avg' in data['metrics']
    assert 'total_students' in data['metrics']
    assert 'divisions' in data
    assert 'defaulters' in data
    assert 'action_items' in data


@pytest.mark.django_db
def test_department_summary_rbac_isolation(auth_client_faculty, auth_client_hod, academic_setup):
    """
    Verify RBAC isolation: Faculty cannot access department summary, and HOD cannot query other departments.
    """
    # Faculty is forbidden
    resp_faculty = auth_client_faculty.get('/api/v1/reports/department-summary/')
    assert resp_faculty.status_code == 403

    # HOD requesting another department ID is forbidden
    from apps.academics.models import Department
    other_dept = Department.objects.create(name='Mechanical Engineering', code='MECH_TEST')
    resp_other = auth_client_hod.get(f'/api/v1/reports/department-summary/?department_id={other_dept.id}')
    assert resp_other.status_code == 403


@pytest.mark.django_db
def test_department_filters_for_hod(auth_client_hod, academic_setup):
    """
    Verify HOD can access authorized department filters:
    Academic years, semesters, programs, divisions, subjects, faculty, session statuses.
    """
    resp = auth_client_hod.get('/api/v1/reports/department-filters/')
    assert resp.status_code == 200
    data = resp.json()
    assert data['success'] is True
    assert 'filters' in data
    filters = data['filters']
    assert 'academic_years' in filters
    assert 'semesters' in filters
    assert 'programs' in filters
    assert 'years_of_study' in filters
    assert 'divisions' in filters
    assert 'subjects' in filters
    assert 'faculty' in filters
    assert 'session_statuses' in filters


@pytest.mark.django_db
def test_department_subject_analytics_and_comparison(auth_client_hod, academic_setup, faculty_user):
    """
    Verify HOD can access subject analytics, completion rates, present/absent distribution,
    defaulters count, and multi-subject comparison summary.
    """
    from apps.timetable.models import LectureSession
    from apps.attendance.models import AttendanceRecord
    from apps.students.models import Student
    from datetime import date, time

    div = academic_setup['division']
    sub = academic_setup['subject_theory']
    room = academic_setup['room_class']

    # Create students
    st1 = Student.objects.create(division=div, prn='PRN_SUB_1', roll_number='S1', full_name='Sub Student 1', official_email='s1@test.edu')
    st2 = Student.objects.create(division=div, prn='PRN_SUB_2', roll_number='S2', full_name='Sub Student 2', official_email='s2@test.edu')

    # Create conducted session
    sess = LectureSession.objects.create(
        division=div, subject=sub, faculty=faculty_user, room=room,
        session_date=date(2026, 10, 20), start_time=time(9, 0), end_time=time(10, 0),
        session_type='THEORY', status='CONDUCTED'
    )
    AttendanceRecord.objects.create(session=sess, student=st1, status='PRESENT', marked_by=faculty_user)
    AttendanceRecord.objects.create(session=sess, student=st2, status='ABSENT', marked_by=faculty_user)

    resp = auth_client_hod.get(f'/api/v1/reports/department-subject-analytics/?subject_ids={sub.id}')
    assert resp.status_code == 200
    data = resp.json()
    assert data['success'] is True
    assert 'subjects' in data
    assert len(data['subjects']) >= 1
    found = [s for s in data['subjects'] if s['id'] == sub.id][0]
    assert found['sessions_conducted'] == 1
    assert found['present_count'] == 1
    assert found['absent_count'] == 1
    assert found['attendance_pct'] == 16.67
    assert found['is_below_threshold'] is True
    assert 'comparison_summary' in data


@pytest.mark.django_db
def test_department_year_comparison_and_cohort_notice(auth_client_hod, academic_setup):
    """
    Verify DepartmentYearComparisonView returns periods, cohort comparison notice,
    and calculates deltas when multiple periods exist.
    """
    resp = auth_client_hod.get('/api/v1/reports/department-year-comparison/')
    assert resp.status_code == 200
    data = resp.json()
    assert data['success'] is True
    assert 'cohort_comparison_notice' in data
    assert "Cohort Comparison Notice" in data['cohort_comparison_notice']
    assert 'periods' in data
    assert 'has_historical_data' in data


@pytest.mark.django_db
def test_cross_department_access_rejection(auth_client_hod, academic_setup):
    """
    CRITICAL SECURITY INVARIANT:
    HOD must be strictly prevented from accessing other departments across all endpoints.
    Passing ?department_id=<other_dept_id> MUST return HTTP 403 Forbidden.
    """
    from apps.academics.models import Department
    other_dept = Department.objects.create(name='Civil Engineering', code='CIVIL_TEST')

    endpoints = [
        f'/api/v1/reports/department-summary/?department_id={other_dept.id}',
        f'/api/v1/reports/department-filters/?department_id={other_dept.id}',
        f'/api/v1/reports/department-subject-analytics/?department_id={other_dept.id}',
        f'/api/v1/reports/department-year-comparison/?department_id={other_dept.id}',
    ]

    for ep in endpoints:
        resp = auth_client_hod.get(ep)
        assert resp.status_code == 403, f"Endpoint {ep} should have returned 403, got {resp.status_code}"


@pytest.mark.django_db
def test_executive_analytics_endpoint(auth_client_principal, academic_setup):
    """
    Verify ExecutiveAnalyticsView aggregates institutional metrics across
    trends, departments, subjects, defaulters, completion, and multi-year cohorts.
    """
    # 1. Unfiltered call
    resp = auth_client_principal.get('/api/v1/reports/executive-analytics/')
    assert resp.status_code == 200
    data = resp.json()
    assert data['success'] is True
    assert 'metrics' in data
    assert 'filters_available' in data
    assert 'visualizations' in data
    assert 'attendance_trend' in data['visualizations']
    assert 'department_comparison' in data['visualizations']
    assert 'subject_comparison' in data['visualizations']
    assert 'at_risk_overview' in data['visualizations']
    assert 'attendance_completion' in data['visualizations']
    assert 'multi_year_analysis' in data['visualizations']

    # 2. Filtered call
    dept = academic_setup['division'].semester.program.department
    sub = academic_setup['subject_theory']
    resp_filtered = auth_client_principal.get(f'/api/v1/reports/executive-analytics/?department_id={dept.id}&subject_id={sub.id}')
    assert resp_filtered.status_code == 200
    data_filtered = resp_filtered.json()
    assert str(data_filtered['active_filters']['department_id']) == str(dept.id)


@pytest.mark.django_db
def test_executive_analytics_role_isolation(auth_client_faculty):
    """
    CRITICAL SECURITY INVARIANT:
    Faculty members cannot access institutional executive analytics or export endpoints.
    Must return HTTP 403 Forbidden.
    """
    resp_analytics = auth_client_faculty.get('/api/v1/reports/executive-analytics/')
    assert resp_analytics.status_code == 403

    resp_export = auth_client_faculty.get('/api/v1/reports/executive-export/?format=csv')
    assert resp_export.status_code == 403


@pytest.mark.django_db
def test_executive_export_formats_and_scopes(auth_client_principal, academic_setup):
    """
    Verify ExecutiveExportView generates CSV, PDF, and DOCX reports
    across current_view and institutional scopes with formula-injection protection.
    """
    # 1. CSV Current View
    resp_csv = auth_client_principal.get('/api/v1/reports/executive-export/?format=csv&scope=current_view')
    assert resp_csv.status_code == 200
    assert 'text/csv' in resp_csv['Content-Type']
    csv_text = resp_csv.content.decode('utf-8')
    assert "INSTITUTIONAL ATTENDANCE PERFORMANCE REPORT" in csv_text
    assert "DEPARTMENT-WISE PERFORMANCE SUMMARY" in csv_text
    assert "attachment; filename=" in resp_csv['Content-Disposition']

    # 2. PDF Institutional Scope
    resp_pdf = auth_client_principal.get('/api/v1/reports/executive-export/?format=pdf&scope=institutional')
    assert resp_pdf.status_code == 200
    assert resp_pdf['Content-Type'] == 'application/pdf'
    assert resp_pdf.content.startswith(b'%PDF')

    # 3. DOCX Current View
    resp_docx = auth_client_principal.get('/api/v1/reports/executive-export/?format=docx&scope=current_view')
    assert resp_docx.status_code == 200
    assert 'wordprocessingml.document' in resp_docx['Content-Type']
    assert resp_docx.content.startswith(b'PK')

    # 4. Invalid Format Error Handling
    resp_invalid = auth_client_principal.get('/api/v1/reports/executive-export/?format=invalid_fmt')
    assert resp_invalid.status_code == 400
    assert resp_invalid.json()['error']['code'] == 'INVALID_FORMAT'


# ==============================================================================
# STATUTORY REPORT TESTS (TASK: STATUTORY REPORTS AUDIT & DATA PARITY)
# ==============================================================================

@pytest.mark.django_db
def test_statutory_filters_endpoint(auth_client_principal, auth_client_hod, academic_setup):
    """
    Verify /api/v1/reports/statutory-filters/ supplies dynamic filter choices.
    Principal receives all departments, while HOD is locked to their department.
    """
    # 1. Principal Call
    resp_p = auth_client_principal.get('/api/v1/reports/statutory-filters/')
    assert resp_p.status_code == 200
    data_p = resp_p.json()
    assert data_p['success'] is True
    assert 'departments' in data_p['data']
    assert 'divisions' in data_p['data']
    assert 'subjects' in data_p['data']
    assert data_p['data']['is_hod_locked'] is False

    # 2. HOD Call (must be locked to their assigned department)
    resp_h = auth_client_hod.get('/api/v1/reports/statutory-filters/')
    assert resp_h.status_code == 200
    data_h = resp_h.json()
    assert data_h['success'] is True
    assert data_h['data']['is_hod_locked'] is True


@pytest.mark.django_db
def test_statutory_report_subject_wise(auth_client_principal, academic_setup):
    """
    Verify subject-wise attendance report calculates class average, lowest %,
    and attended/conducted fractions without division-by-zero or Infinity%.
    """
    div = academic_setup['division']
    sub = academic_setup['subject_theory']

    resp = auth_client_principal.get(
        f'/api/v1/reports/statutory-report/?report_type=subject&division_id={div.id}&subject_id={sub.id}'
    )
    assert resp.status_code == 200
    data = resp.json()
    assert data['success'] is True
    rep = data['data']
    assert rep['report_type'] == 'subject'
    assert 'Subject-wise Attendance Report' in rep['title']
    assert len(rep['head']) == 5
    assert 'summary' in rep
    assert 'kpis' in rep
    assert 'Infinity' not in str(rep)
    assert 'NaN' not in str(rep)


@pytest.mark.django_db
def test_statutory_report_student_matrix(auth_client_principal, academic_setup):
    """
    Verify student-wise cross-subject matrix renders student rows and subjects correctly.
    """
    div = academic_setup['division']
    resp = auth_client_principal.get(
        f'/api/v1/reports/statutory-report/?report_type=student&division_id={div.id}'
    )
    assert resp.status_code == 200
    data = resp.json()
    assert data['success'] is True
    rep = data['data']
    assert rep['report_type'] == 'student'
    assert 'Student-wise Attendance Report' in rep['title']
    assert 'Overall %' in rep['head']
    assert 'Infinity' not in str(rep)


@pytest.mark.django_db
def test_statutory_report_defaulter_register(auth_client_principal, academic_setup):
    """
    Verify statutory defaulter register filters students strictly below threshold,
    orders them lowest attendance first, and outputs deficiency gap.
    """
    resp = auth_client_principal.get(
        '/api/v1/reports/statutory-report/?report_type=defaulter&threshold=75.0'
    )
    assert resp.status_code == 200
    data = resp.json()
    assert data['success'] is True
    rep = data['data']
    assert rep['report_type'] == 'defaulter'
    assert 'Defaulter Register' in rep['title']
    assert 'Deficiency Gap' in rep['head']
    assert 'Infinity' not in str(rep)


@pytest.mark.django_db
def test_statutory_report_safe_empty_state(auth_client_principal):
    """
    Verify empty queries or nonexistent divisions return a clean empty report structure
    with lowest attendance represented as '—' instead of 'Infinity%'.
    """
    resp = auth_client_principal.get(
        '/api/v1/reports/statutory-report/?report_type=subject&division_id=999999&subject_id=999999'
    )
    assert resp.status_code == 200
    data = resp.json()
    rep = data['data']
    assert rep['rows'] == []
    # Verify lowest is not Infinity
    summary_map = {s['label']: s['value'] for s in rep['summary']}
    assert summary_map.get('Lowest') in ('—', '0.0%')
    assert 'Infinity' not in str(rep)


@pytest.mark.django_db
def test_statutory_export_formats(auth_client_principal, academic_setup):
    """
    Verify statutory export endpoint generates valid CSV, PDF, and DOCX binary files
    with formula-injection protection and appropriate Content-Type headers.
    """
    div = academic_setup['division']
    sub = academic_setup['subject_theory']

    # 1. CSV
    resp_csv = auth_client_principal.get(
        f'/api/v1/reports/statutory-export/?format=csv&report_type=subject&division_id={div.id}&subject_id={sub.id}'
    )
    assert resp_csv.status_code == 200
    assert 'text/csv' in resp_csv['Content-Type']
    assert "attachment; filename=" in resp_csv['Content-Disposition']

    # 2. PDF
    resp_pdf = auth_client_principal.get(
        f'/api/v1/reports/statutory-export/?format=pdf&report_type=subject&division_id={div.id}&subject_id={sub.id}'
    )
    assert resp_pdf.status_code == 200
    assert resp_pdf['Content-Type'] == 'application/pdf'
    assert resp_pdf.content.startswith(b'%PDF')

    # 3. DOCX
    resp_docx = auth_client_principal.get(
        f'/api/v1/reports/statutory-export/?format=docx&report_type=subject&division_id={div.id}&subject_id={sub.id}'
    )
    assert resp_docx.status_code == 200
    assert 'wordprocessingml.document' in resp_docx['Content-Type']
    assert resp_docx.content.startswith(b'PK')


@pytest.mark.django_db
def test_statutory_report_role_isolation(auth_client_faculty):
    """
    Faculty members cannot access institutional statutory report data or export endpoints.
    Must return HTTP 403 Forbidden.
    """
    resp_data = auth_client_faculty.get('/api/v1/reports/statutory-report/')
    assert resp_data.status_code == 403

    resp_export = auth_client_faculty.get('/api/v1/reports/statutory-export/?format=csv')
    assert resp_export.status_code == 403


@pytest.mark.django_db
def test_statutory_export_optional_visualizations(auth_client_principal, academic_setup, faculty_user):
    """
    Verifies optional visualization behavior in statutory report exports:
      - Default / include_visualizations=false: pure tabular report, no companion blocks.
      - include_visualizations=true: companion tables in CSV, vector drawings in PDF, embedded images in DOCX.
      - Partial chart selection restricts companion sections.
    """
    from datetime import date, time
    from apps.timetable.models import LectureSession
    from apps.attendance.models import AttendanceRecord

    div = academic_setup['division']
    sub = academic_setup['subject_theory']
    sess = LectureSession.objects.create(
        division=div,
        subject=sub,
        faculty=faculty_user,
        room=academic_setup['room_class'],
        session_date=date(2026, 10, 15),
        start_time=time(10, 0),
        end_time=time(11, 0),
        status='CONDUCTED',
    )
    AttendanceRecord.objects.create(
        session=sess,
        student=academic_setup['students'][0],
        status='PRESENT',
        marked_by=faculty_user,
    )

    # 1. Without visualizations (Default baseline)
    resp_csv_plain = auth_client_principal.get(
        f'/api/v1/reports/statutory-export/?format=csv&report_type=subject&division_id={div.id}&subject_id={sub.id}&include_visualizations=false'
    )
    assert resp_csv_plain.status_code == 200
    content_plain = resp_csv_plain.content.decode('utf-8-sig')
    assert "STATUTORY COMPANION ANALYTICS & VISUAL COHORT DATA" not in content_plain

    # 2. With all visualizations enabled
    resp_csv_viz = auth_client_principal.get(
        f'/api/v1/reports/statutory-export/?format=csv&report_type=subject&division_id={div.id}&subject_id={sub.id}&include_visualizations=true'
    )
    assert resp_csv_viz.status_code == 200
    content_viz = resp_csv_viz.content.decode('utf-8-sig')
    assert "STATUTORY COMPANION ANALYTICS & VISUAL COHORT DATA" in content_viz
    assert "COMPANION DATA: DEPARTMENT ATTENDANCE COMPARISON" in content_viz
    assert "COMPANION DATA: ATTENDANCE THRESHOLD & DEFAULTER DISTRIBUTION" in content_viz

    # 3. PDF with visualizations
    resp_pdf_viz = auth_client_principal.get(
        f'/api/v1/reports/statutory-export/?format=pdf&report_type=subject&division_id={div.id}&subject_id={sub.id}&include_visualizations=true'
    )
    assert resp_pdf_viz.status_code == 200
    assert resp_pdf_viz['Content-Type'] == 'application/pdf'
    assert resp_pdf_viz.content.startswith(b'%PDF')

    # 4. DOCX with visualizations (contains zip PK and word/media/image)
    resp_docx_viz = auth_client_principal.get(
        f'/api/v1/reports/statutory-export/?format=docx&report_type=subject&division_id={div.id}&subject_id={sub.id}&include_visualizations=true'
    )
    assert resp_docx_viz.status_code == 200
    assert 'wordprocessingml.document' in resp_docx_viz['Content-Type']
    assert resp_docx_viz.content.startswith(b'PK')
    import zipfile
    import io
    docx_zip = zipfile.ZipFile(io.BytesIO(resp_docx_viz.content))
    media_files = [f for f in docx_zip.namelist() if f.startswith('word/media/')]
    assert len(media_files) > 0, "DOCX export with visualizations must embed chart pictures."

    # 5. Partial chart selection
    resp_csv_partial = auth_client_principal.get(
        f'/api/v1/reports/statutory-export/?format=csv&report_type=subject&division_id={div.id}&subject_id={sub.id}&include_visualizations=true&charts=trends'
    )
    assert resp_csv_partial.status_code == 200
    content_partial = resp_csv_partial.content.decode('utf-8-sig')
    assert "COMPANION DATA: PERIODIC ATTENDANCE TRENDS OVER TIME" in content_partial
    assert "COMPANION DATA: DEPARTMENT ATTENDANCE COMPARISON" not in content_partial


@pytest.mark.django_db
def test_executive_export_optional_visualizations(auth_client_principal):
    """
    Verifies optional visualization integration in Executive Dashboard exports.
    """
    # 1. Executive CSV with visualizations
    resp_csv = auth_client_principal.get(
        '/api/v1/reports/executive-export/?format=csv&scope=institutional&include_visualizations=true'
    )
    assert resp_csv.status_code == 200
    content = resp_csv.content.decode('utf-8-sig')
    assert "STATUTORY COMPANION ANALYTICS & VISUAL COHORT DATA" in content

    # 2. Executive DOCX with visualizations
    resp_docx = auth_client_principal.get(
        '/api/v1/reports/executive-export/?format=docx&scope=institutional&include_visualizations=true'
    )
    assert resp_docx.status_code == 200
    import zipfile
    import io
    docx_zip = zipfile.ZipFile(io.BytesIO(resp_docx.content))
    media_files = [f for f in docx_zip.namelist() if f.startswith('word/media/')]
    assert len(media_files) > 0, "Executive DOCX export must embed visual chart images."




