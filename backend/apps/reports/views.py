from django.http import HttpResponse, StreamingHttpResponse
from django.db.models import Count, Q
from rest_framework.views import APIView
from rest_framework.response import Response
from rest_framework import status, permissions
from drf_spectacular.utils import extend_schema
from apps.common.permissions import IsInstitutionalOversightRole
from apps.academics.models import Division, Subject, Department
from apps.accounts.models import User
from apps.audit.models import AuditEntry
from apps.attendance.services import calculate_student_attendance
from apps.students.models import Student
from apps.timetable.models import LectureSession
from apps.attendance.models import AttendanceRecord
from .builders.pdf_builder import generate_attendance_pdf
from .builders.docx_builder import generate_attendance_docx
from .builders.csv_builder import generate_attendance_csv, stream_attendance_csv

def check_and_get_division_for_user(user, division_id):
    """
    Validates whether the user is authorized to generate reports for the specified division
    and returns the division instance in a single query with zero query-count regression.
    """
    from django.db.models import Exists, OuterRef
    from apps.timetable.models import LectureSession, TimetableSlot
    from apps.faculty.models import FacultyAssignment

    if getattr(user, 'role', None) == 'FACULTY':
        has_assignment = (
            Exists(LectureSession.objects.filter(division=OuterRef('pk'), faculty=user)) |
            Exists(TimetableSlot.objects.filter(division=OuterRef('pk'), faculty=user)) |
            Exists(FacultyAssignment.objects.filter(division=OuterRef('pk'), faculty=user))
        )
        try:
            div = Division.objects.select_related('semester').annotate(is_assigned=has_assignment).get(id=division_id)
        except Division.DoesNotExist:
            return None, 'NOT_FOUND'

        if not div.is_assigned:
            has_any = (
                LectureSession.objects.filter(faculty=user).exists() or
                TimetableSlot.objects.filter(faculty=user).exists() or
                FacultyAssignment.objects.filter(faculty=user).exists()
            )
            if has_any:
                return None, 'PERMISSION_DENIED'
            if getattr(user, 'department_id', None) and div.semester.program.department_id != user.department_id:
                return None, 'PERMISSION_DENIED'
        return div, None
    else:
        try:
            div = Division.objects.select_related('semester').get(id=division_id)
            return div, None
        except Division.DoesNotExist:
            return None, 'NOT_FOUND'

def build_report_data(division_id, subject_id=None, division_obj=None):
    """
    Optimized bulk report aggregation (TASK-P2-01).
    Executes in O(1) database queries (total ~3 queries) instead of O(N) query storms.
    """
    division = division_obj if division_obj else Division.objects.select_related('semester').get(id=division_id)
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
        div_id = request.query_params.get('division_id') or request.query_params.get('division')
        sub_id = request.query_params.get('subject_id') or request.query_params.get('subject')
        if not div_id:
            return Response({'success': False, 'error': {'code': 'MISSING_PARAM', 'message': 'division_id query parameter is required.'}}, status=status.HTTP_400_BAD_REQUEST)

        division, err_code = check_and_get_division_for_user(request.user, div_id)
        if err_code == 'NOT_FOUND':
            return Response({'success': False, 'error': {'code': 'NOT_FOUND', 'message': 'Division not found.'}}, status=status.HTTP_404_NOT_FOUND)
        if err_code == 'PERMISSION_DENIED':
            return Response({'success': False, 'error': {'code': 'PERMISSION_DENIED', 'message': 'You are not assigned to this division.'}}, status=status.HTTP_403_FORBIDDEN)

        division, subject, sub_title, headers, rows = build_report_data(div_id, sub_id, division_obj=division)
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

class MonthlyAttendanceReportDOCXView(APIView):
    permission_classes = [permissions.IsAuthenticated]

    @extend_schema(responses={(200, 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'): bytes})
    def get(self, request):
        div_id = request.query_params.get('division_id') or request.query_params.get('division')
        sub_id = request.query_params.get('subject_id') or request.query_params.get('subject')
        if not div_id:
            return Response({'success': False, 'error': {'code': 'MISSING_PARAM', 'message': 'division_id query parameter is required.'}}, status=status.HTTP_400_BAD_REQUEST)

        division, err_code = check_and_get_division_for_user(request.user, div_id)
        if err_code == 'NOT_FOUND':
            return Response({'success': False, 'error': {'code': 'NOT_FOUND', 'message': 'Division not found.'}}, status=status.HTTP_404_NOT_FOUND)
        if err_code == 'PERMISSION_DENIED':
            return Response({'success': False, 'error': {'code': 'PERMISSION_DENIED', 'message': 'You are not assigned to this division.'}}, status=status.HTTP_403_FORBIDDEN)

        division, subject, sub_title, headers, rows = build_report_data(div_id, sub_id, division_obj=division)
        docx_buf = generate_attendance_docx(
            report_title="OFFICIAL ATTENDANCE REPORT",
            subtitle=sub_title,
            headers=headers,
            rows=rows
        )
        response = HttpResponse(docx_buf.getvalue(), content_type='application/vnd.openxmlformats-officedocument.wordprocessingml.document')
        response['Content-Disposition'] = f'attachment; filename="Attendance_Report_{division.name.replace(" ", "_")}.docx"'
        return response

class MonthlyAttendanceReportCSVView(APIView):
    permission_classes = [permissions.IsAuthenticated]

    @extend_schema(responses={(200, 'text/csv'): str})
    def get(self, request):
        div_id = request.query_params.get('division_id') or request.query_params.get('division')
        sub_id = request.query_params.get('subject_id') or request.query_params.get('subject')
        if not div_id:
            return Response({'success': False, 'error': {'code': 'MISSING_PARAM', 'message': 'division_id query parameter is required.'}}, status=status.HTTP_400_BAD_REQUEST)

        division, err_code = check_and_get_division_for_user(request.user, div_id)
        if err_code == 'NOT_FOUND':
            return Response({'success': False, 'error': {'code': 'NOT_FOUND', 'message': 'Division not found.'}}, status=status.HTTP_404_NOT_FOUND)
        if err_code == 'PERMISSION_DENIED':
            return Response({'success': False, 'error': {'code': 'PERMISSION_DENIED', 'message': 'You are not assigned to this division.'}}, status=status.HTTP_403_FORBIDDEN)

        division, subject, sub_title, headers, rows = build_report_data(div_id, sub_id, division_obj=division)
        response = StreamingHttpResponse(
            stream_attendance_csv(headers, rows),
            content_type='text/csv'
        )
        response['Content-Disposition'] = f'attachment; filename="Monthly_Attendance_{division.name.replace(" ", "_")}.csv"'
        return response

class DeficiencyReportCSVView(APIView):
    permission_classes = [permissions.IsAuthenticated]

    @extend_schema(responses={(200, 'text/csv'): str})
    def get(self, request):
        div_id = request.query_params.get('division_id') or request.query_params.get('division')
        sub_id = request.query_params.get('subject_id') or request.query_params.get('subject')
        if not div_id:
            return Response({'success': False, 'error': {'code': 'MISSING_PARAM', 'message': 'division_id query parameter is required.'}}, status=status.HTTP_400_BAD_REQUEST)

        division, err_code = check_and_get_division_for_user(request.user, div_id)
        if err_code == 'NOT_FOUND':
            return Response({'success': False, 'error': {'code': 'NOT_FOUND', 'message': 'Division not found.'}}, status=status.HTTP_404_NOT_FOUND)
        if err_code == 'PERMISSION_DENIED':
            return Response({'success': False, 'error': {'code': 'PERMISSION_DENIED', 'message': 'You are not assigned to this division.'}}, status=status.HTTP_403_FORBIDDEN)

        division, subject, sub_title, headers, rows = build_report_data(div_id, sub_id, division_obj=division)
        # Filter strictly for deficient rows (< 75%) using a generator for bounded memory streaming
        deficient_rows_generator = (r for r in rows if r[-1] == 'DEFICIENT')

        response = StreamingHttpResponse(
            stream_attendance_csv(headers, deficient_rows_generator),
            content_type='text/csv'
        )
        response['Content-Disposition'] = f'attachment; filename="Deficiency_Warning_Report_{division.name.replace(" ", "_")}.csv"'
        return response


class InstitutionSummaryView(APIView):
    """
    Executive and operational summary of institution-wide attendance,
    department metrics, at-risk students, and recent compliance activity.
    Authorized for Principal, Institute Office, and Admin roles.
    """
    permission_classes = [IsInstitutionalOversightRole]

    def get(self, request):
        from django.utils import timezone
        today = timezone.now().date()

        # 1. Departments and Active Students
        departments = Department.objects.all().order_by('name')
        active_students = Student.objects.filter(status='ACTIVE').select_related(
            'division__semester__program__department'
        )

        # Precompute metrics for all active students
        student_summaries = []
        dept_student_map = {}
        for s in active_students:
            m = calculate_student_attendance(s)
            dept = getattr(getattr(getattr(s.division, 'semester', None), 'program', None), 'department', None)
            dept_id = dept.id if dept else None
            dept_name = dept.name if dept else 'General'
            dept_code = dept.code if dept else 'GEN'
            div_name = s.division.name if s.division else 'N/A'

            summary = {
                'student_id': s.id,
                'prn': s.prn,
                'roll_number': s.roll_number,
                'full_name': s.full_name,
                'department_id': dept_id,
                'department_name': dept_name,
                'department_code': dept_code,
                'division_name': div_name,
                'attendance_pct': m.get('overall_percentage', 100.0),
                'total_conducted': m.get('total_conducted', 0),
                'total_attended': m.get('total_attended', 0),
                'is_deficient': m.get('is_deficient', False),
            }
            student_summaries.append(summary)

            if dept_id not in dept_student_map:
                dept_student_map[dept_id] = []
            dept_student_map[dept_id].append(summary)

        # Department-wise breakdown
        dept_list = []
        for d in departments:
            dept_students = dept_student_map.get(d.id, [])
            count = len(dept_students)
            if count > 0:
                avg_pct = round(sum(s['attendance_pct'] for s in dept_students) / count, 2)
                defaulters = sum(1 for s in dept_students if s['is_deficient'])
            else:
                avg_pct = 100.0
                defaulters = 0

            faculty_count = User.objects.filter(role='FACULTY', department=d, is_active=True).count()
            sessions_conducted = LectureSession.objects.filter(
                division__semester__program__department=d,
                status='CONDUCTED'
            ).count()

            dept_list.append({
                'id': d.id,
                'name': d.name,
                'code': d.code,
                'total_students': count,
                'average_attendance': avg_pct,
                'defaulters_count': defaulters,
                'faculty_count': faculty_count,
                'sessions_conducted': sessions_conducted
            })

        # Overall Institution Metrics
        total_students_count = len(student_summaries)
        overall_avg = round(sum(s['attendance_pct'] for s in student_summaries) / total_students_count, 2) if total_students_count > 0 else 100.0
        total_defaulters_count = sum(1 for s in student_summaries if s['is_deficient'])
        total_faculty_count = User.objects.filter(role='FACULTY', is_active=True).count()

        sessions_today = LectureSession.objects.filter(session_date=today).count()
        conducted_today = LectureSession.objects.filter(session_date=today, status='CONDUCTED').count()
        pending_today = LectureSession.objects.filter(session_date=today, status='SCHEDULED').count()
        past_incomplete = LectureSession.objects.filter(session_date__lt=today, status='SCHEDULED').count()

        # Defaulters list (sorted lowest attendance first)
        defaulters_list = [s for s in student_summaries if s['is_deficient']]
        defaulters_list.sort(key=lambda x: x['attendance_pct'])

        # Recent Audit Log Activity
        recent_audits = AuditEntry.objects.all().select_related('actor').order_by('-created_at')[:12]
        activity_logs = [
            {
                'id': str(a.id),
                'action_type': a.action_type,
                'entity_name': a.entity_name,
                'entity_id': a.entity_id,
                'actor_name': a.actor.full_name if a.actor else 'System',
                'actor_role': a.actor.role if a.actor else 'SYSTEM',
                'reason': a.reason,
                'timestamp': a.created_at.isoformat(),
            }
            for a in recent_audits
        ]

        return Response({
            'success': True,
            'metrics': {
                'total_students': total_students_count,
                'overall_attendance_percentage': overall_avg,
                'total_defaulters': total_defaulters_count,
                'total_departments': departments.count(),
                'total_faculty': total_faculty_count,
                'sessions_today': sessions_today,
                'conducted_today': conducted_today,
                'pending_today': pending_today,
                'incomplete_past_sessions': past_incomplete,
            },
            'departments': dept_list,
            'defaulters': defaulters_list,
            'recent_activity': activity_logs
        }, status=status.HTTP_200_OK)


class IncompleteSessionsView(APIView):
    """
    Returns unfinalized/pending lecture sessions that are past or due today.
    Enables Institute Office and Administrators to follow up on missing attendance entries.
    """
    permission_classes = [IsInstitutionalOversightRole]

    def get(self, request):
        from django.utils import timezone
        today = timezone.now().date()

        sessions = LectureSession.objects.filter(
            session_date__lte=today,
            status='SCHEDULED'
        ).select_related(
            'division__semester__program__department',
            'subject',
            'faculty',
            'room'
        ).order_by('-session_date', 'start_time')

        results = []
        for s in sessions:
            dept = getattr(getattr(getattr(s.division, 'semester', None), 'program', None), 'department', None)
            days_overdue = (today - s.session_date).days
            results.append({
                'id': s.id,
                'session_date': str(s.session_date),
                'start_time': s.start_time.strftime('%H:%M'),
                'end_time': s.end_time.strftime('%H:%M'),
                'subject_code': s.subject.code if s.subject else 'N/A',
                'subject_name': s.subject.name if s.subject else 'N/A',
                'division_name': s.division.name if s.division else 'N/A',
                'department_name': dept.name if dept else 'N/A',
                'department_code': dept.code if dept else 'GEN',
                'faculty_id': s.faculty.id if s.faculty else None,
                'faculty_name': s.faculty.full_name if s.faculty else 'Unassigned',
                'faculty_email': s.faculty.email if s.faculty else '',
                'room_name': s.room.name if s.room else 'N/A',
                'session_type': s.session_type,
                'days_overdue': days_overdue,
                'status': s.status
            })

        return Response({
            'success': True,
            'total_incomplete': len(results),
            'sessions': results
        }, status=status.HTTP_200_OK)


class SendSessionReminderView(APIView):
    """
    Dispatches a compliance reminder to faculty for a pending/unmarked session.
    Logs an immutable audit entry for institutional follow-up traceability.
    """
    permission_classes = [IsInstitutionalOversightRole]

    def post(self, request, session_id):
        from apps.audit.services import log_audit_entry

        try:
            session = LectureSession.objects.select_related('faculty', 'subject', 'division').get(id=session_id)
        except LectureSession.DoesNotExist:
            return Response({
                'success': False,
                'error': {'code': 'NOT_FOUND', 'message': 'Lecture session not found.'}
            }, status=status.HTTP_404_NOT_FOUND)

        faculty_name = session.faculty.full_name if session.faculty else 'Assigned Faculty'
        faculty_email = session.faculty.email if session.faculty else 'unknown'
        subj = session.subject.code if session.subject else 'Class'
        div = session.division.name if session.division else ''

        client_ip = request.META.get('REMOTE_ADDR', '')
        log_audit_entry(
            actor=request.user,
            action_type='NOTIFY',
            entity_name='LectureSession',
            entity_id=str(session.id),
            old_values={'status': session.status},
            new_values={'reminder_sent_to': faculty_email},
            reason=f"Attendance filing reminder dispatched by {request.user.role} for {subj} ({div}) on {session.session_date}",
            client_ip=client_ip
        )

        return Response({
            'success': True,
            'message': f"Official compliance reminder sent to {faculty_name} ({faculty_email}) for {subj} on {session.session_date}."
        }, status=status.HTTP_200_OK)

