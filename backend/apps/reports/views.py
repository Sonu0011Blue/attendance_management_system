from django.http import HttpResponse
from django.db.models import Count, Q
from rest_framework.views import APIView
from rest_framework.response import Response
from rest_framework import status, permissions
from drf_spectacular.utils import extend_schema
from apps.academics.models import Division, Subject
from apps.students.models import Student
from apps.timetable.models import LectureSession
from apps.attendance.models import AttendanceRecord
from .builders.pdf_builder import generate_attendance_pdf
from .builders.docx_builder import generate_attendance_docx
from .builders.csv_builder import generate_attendance_csv

def build_report_data(division_id, subject_id=None):
    """
    Optimized bulk report aggregation (TASK-P2-01).
    Executes in O(1) database queries (total ~3 queries) instead of O(N) query storms.
    """
    division = Division.objects.select_related('semester').get(id=division_id)
    subject = Subject.objects.get(id=subject_id) if subject_id else None

    sub_title = f"{division.name} ({division.semester})"
    if subject:
        sub_title += f" | {subject.code} - {subject.name}"

    students = list(Student.objects.filter(division=division, status='ACTIVE').order_by('roll_number'))
    headers = ["Roll No", "PRN (Last 4)", "Student Name", "Conducted", "Attended", "Absent", "Theory %", "Lab %", "Overall %", "Status"]

    # 1. Bulk aggregate conducted sessions
    base_sessions = LectureSession.objects.filter(division=division, status='CONDUCTED')
    if subject:
        base_sessions = base_sessions.filter(subject=subject)

    theory_conducted = base_sessions.filter(session_type='THEORY').count()
    lab_counts = {
        item['batch']: item['count']
        for item in base_sessions.filter(session_type='LAB').values('batch').annotate(count=Count('id'))
    }

    # 2. Bulk aggregate attendance records
    attended_records = (
        AttendanceRecord.objects.filter(
            session__in=base_sessions,
            student__division=division,
            student__status='ACTIVE',
            status='PRESENT'
        )
        .values('student_id', 'session__session_type')
        .annotate(attended=Count('id'))
    )

    attended_map = {}
    for rec in attended_records:
        sid = rec['student_id']
        stype = rec['session__session_type']
        if sid not in attended_map:
            attended_map[sid] = {'THEORY': 0, 'LAB': 0}
        attended_map[sid][stype] = rec['attended']

    rows = []
    for s in students:
        th_cond = theory_conducted
        s_batch = (s.batch or '').strip()
        lab_cond = (lab_counts.get(s_batch, 0) if s_batch else 0) + lab_counts.get('', 0)
        tot_cond = th_cond + lab_cond

        st_data = attended_map.get(s.id, {})
        th_att = st_data.get('THEORY', 0)
        lab_att = st_data.get('LAB', 0)
        tot_att = th_att + lab_att

        th_pct = round((th_att / th_cond) * 100, 2) if th_cond > 0 else 100.00
        lab_pct = round((lab_att / lab_cond) * 100, 2) if lab_cond > 0 else 100.00
        tot_pct = round((tot_att / tot_cond) * 100, 2) if tot_cond > 0 else 100.00
        stat = "DEFICIENT" if tot_pct < 75.00 else "NORMAL"

        rows.append([
            s.roll_number,
            s.last_4_prn,
            s.full_name,
            tot_cond,
            tot_att,
            max(0, tot_cond - tot_att),
            f"{th_pct}%",
            f"{lab_pct}%",
            f"{tot_pct}%",
            stat
        ])

    return division, subject, sub_title, headers, rows

class MonthlyAttendanceReportPDFView(APIView):
    permission_classes = [permissions.IsAuthenticated]

    @extend_schema(responses={(200, 'application/pdf'): bytes})
    def get(self, request):
        div_id = request.query_params.get('division_id')
        sub_id = request.query_params.get('subject_id')
        if not div_id:
            return Response({'success': False, 'error': {'code': 'MISSING_PARAM', 'message': 'division_id query parameter is required.'}}, status=status.HTTP_400_BAD_REQUEST)

        try:
            division, subject, sub_title, headers, rows = build_report_data(div_id, sub_id)
            pdf_buf = generate_attendance_pdf(
                report_title="MONTHLY ATTENDANCE STATEMENT",
                subtitle=sub_title,
                headers=headers,
                rows=rows,
                is_landscape=True
            )
            response = HttpResponse(pdf_buf.getvalue(), content_type='application/pdf')
            response['Content-Disposition'] = f'attachment; filename="Monthly_Attendance_{division.name.replace(" ", "_")}.pdf"'
            return response
        except Division.DoesNotExist:
            return Response({'success': False, 'error': {'code': 'NOT_FOUND', 'message': 'Division not found.'}}, status=status.HTTP_404_NOT_FOUND)

class MonthlyAttendanceReportDOCXView(APIView):
    permission_classes = [permissions.IsAuthenticated]

    @extend_schema(responses={(200, 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'): bytes})
    def get(self, request):
        div_id = request.query_params.get('division_id')
        sub_id = request.query_params.get('subject_id')
        if not div_id:
            return Response({'success': False, 'error': {'code': 'MISSING_PARAM', 'message': 'division_id query parameter is required.'}}, status=status.HTTP_400_BAD_REQUEST)

        try:
            division, subject, sub_title, headers, rows = build_report_data(div_id, sub_id)
            docx_buf = generate_attendance_docx(
                report_title="OFFICIAL ATTENDANCE REPORT",
                subtitle=sub_title,
                headers=headers,
                rows=rows
            )
            response = HttpResponse(docx_buf.getvalue(), content_type='application/vnd.openxmlformats-officedocument.wordprocessingml.document')
            response['Content-Disposition'] = f'attachment; filename="Attendance_Report_{division.name.replace(" ", "_")}.docx"'
            return response
        except Division.DoesNotExist:
            return Response({'success': False, 'error': {'code': 'NOT_FOUND', 'message': 'Division not found.'}}, status=status.HTTP_404_NOT_FOUND)

class DeficiencyReportCSVView(APIView):
    permission_classes = [permissions.IsAuthenticated]

    @extend_schema(responses={(200, 'text/csv'): str})
    def get(self, request):
        div_id = request.query_params.get('division_id')
        sub_id = request.query_params.get('subject_id')
        if not div_id:
            return Response({'success': False, 'error': {'code': 'MISSING_PARAM', 'message': 'division_id query parameter is required.'}}, status=status.HTTP_400_BAD_REQUEST)

        try:
            division, subject, sub_title, headers, rows = build_report_data(div_id, sub_id)
            # Filter strictly for deficient rows (< 75%)
            deficient_rows = [r for r in rows if r[-1] == 'DEFICIENT']
            csv_stream = generate_attendance_csv(headers, deficient_rows)

            response = HttpResponse(csv_stream.getvalue(), content_type='text/csv')
            response['Content-Disposition'] = f'attachment; filename="Deficiency_Warning_Report_{division.name.replace(" ", "_")}.csv"'
            return response
        except Division.DoesNotExist:
            return Response({'success': False, 'error': {'code': 'NOT_FOUND', 'message': 'Division not found.'}}, status=status.HTTP_404_NOT_FOUND)
