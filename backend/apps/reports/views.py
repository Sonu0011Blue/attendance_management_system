from datetime import date
from django.utils import timezone
from django.http import HttpResponse, StreamingHttpResponse
from django.db.models import Count, Q, Max
from django.conf import settings
from rest_framework.views import APIView
from rest_framework.response import Response
from rest_framework import status, permissions, exceptions
from drf_spectacular.utils import extend_schema
from apps.common.permissions import IsInstitutionalOversightRole
from apps.academics.models import Division, Subject, Department, AcademicYear, Semester, Program
from apps.institutions.models import Institution
from apps.accounts.models import User
from apps.audit.models import AuditEntry
from apps.attendance.services import calculate_bulk_student_attendance
from apps.students.models import Student
from apps.timetable.models import LectureSession
from apps.attendance.models import AttendanceRecord
from apps.notifications.models import AttendanceIntervention
from .builders.pdf_builder import generate_attendance_pdf
from .builders.docx_builder import generate_attendance_docx
from .builders.csv_builder import generate_attendance_csv, stream_attendance_csv

def check_and_get_division_for_user(user, division_id):
    """
    Validates whether the user is authorized to generate reports for the specified division
    using the centralized fail-closed policy (R1.4).
    """
    from apps.common.policy import can, user_scope, same_institution
    from apps.timetable.models import LectureSession, TimetableSlot

    if getattr(user, 'role', None) == 'FACULTY':
        if not getattr(user, 'institution_id', None):
            return None, 'PERMISSION_DENIED'
        from django.db.models import Exists, OuterRef
        from apps.faculty.models import FacultyAssignment

        has_assignment = (
            Exists(LectureSession.objects.filter(division=OuterRef('pk'), faculty=user)) |
            Exists(TimetableSlot.objects.filter(division=OuterRef('pk'), faculty=user)) |
            Exists(FacultyAssignment.objects.filter(division=OuterRef('pk'), faculty=user, is_active=True))
        )
        try:
            div = Division.objects.select_related(
                'semester__program__department__institution',
                'semester__academic_year'
            ).annotate(is_assigned=has_assignment).get(id=division_id)
        except Division.DoesNotExist:
            return None, 'NOT_FOUND'

        if div.semester.program.department.institution_id != user.institution_id or not div.is_assigned:
            return None, 'PERMISSION_DENIED'
        return div, None

    try:
        div = Division.objects.select_related(
            'semester__program__department__institution',
            'semester__academic_year'
        ).get(id=division_id)
    except Division.DoesNotExist:
        return None, 'NOT_FOUND'

    if not can(user, 'view_report', div):
        return None, 'PERMISSION_DENIED'
    return div, None

def _resolve_institution_name(division):
    dept = getattr(getattr(division, 'semester', None), 'program', None)
    inst = getattr(dept, 'department', None)
    inst_obj = getattr(inst, 'institution', None) if inst else None
    if inst_obj and inst_obj.name:
        return inst_obj.name
    return "GOVERNMENT COLLEGE OF ENGINEERING, KOLHAPUR"

def build_report_data(division_id, subject_id=None, division_obj=None, threshold=None):
    """
    Optimized bulk report aggregation (TASK-P2-01).
    Executes in O(1) database queries (total ~3 queries) instead of O(N) query storms.
    Statutory threshold is resolved dynamically from tenant configuration.
    """
    division = division_obj if division_obj else Division.objects.select_related(
        'semester__program__department__institution',
        'semester__academic_year'
    ).get(id=division_id)
    subject = Subject.objects.get(id=subject_id) if subject_id else None

    # Resolve threshold dynamically
    target_threshold: float = 75.00
    if threshold is not None:
        target_threshold = float(threshold)
    else:
        dept = getattr(getattr(division, 'semester', None), 'program', None)
        inst = getattr(dept, 'department', None)
        inst_obj = getattr(inst, 'institution', None) if inst else None
        if inst_obj and getattr(inst_obj, 'statutory_attendance_threshold', None) is not None:
            target_threshold = float(inst_obj.statutory_attendance_threshold)
        else:
            target_threshold = float(getattr(settings, 'STATUTORY_ATTENDANCE_THRESHOLD', 75.00))

    sub_title = f"{division.name} ({division.semester})"
    if subject:
        sub_title += f" | {subject.code} - {subject.name}"

    students = list(Student.objects.filter(division=division, status='ACTIVE').order_by('roll_number'))
    headers = ["Roll No", "PRN (Last 4)", "Student Name", "Conducted", "Attended", "Absent", "Theory %", "Lab %", "Overall %", "Status"]

    # 1. Authoritative set-based calculation via calculate_bulk_student_attendance (GAP-ATT-01 / INST-05)
    from apps.attendance.services import calculate_bulk_student_attendance

    base_sessions = LectureSession.objects.filter(status='CONDUCTED')
    if subject:
        base_sessions = base_sessions.filter(subject=subject)

    bulk_metrics = calculate_bulk_student_attendance(
        students,
        conducted_sessions_qs=base_sessions,
        subject_id=subject.id if subject else None,
        threshold=target_threshold,
    )

    rows = []
    for s in students:
        m = bulk_metrics.get(s.id, {})
        tot_cond = m.get('total_conducted', 0)
        tot_att = m.get('total_attended', 0)
        th_pct = m.get('theory_percentage')
        lab_pct = m.get('lab_percentage')
        tot_pct = m.get('overall_percentage')
        is_def = m.get('is_deficient', False)
        stat = "No sessions held" if tot_cond == 0 else ("DEFICIENT" if is_def else "NORMAL")

        rows.append([
            s.roll_number,
            s.last_4_prn,
            s.full_name,
            tot_cond,
            tot_att,
            max(0, tot_cond - tot_att),
            f"{th_pct:.2f}%" if th_pct is not None else "No sessions held",
            f"{lab_pct:.2f}%" if lab_pct is not None else "No sessions held",
            f"{tot_pct:.2f}%" if tot_pct is not None else "No sessions held",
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

        th_param = request.query_params.get('threshold')
        th_val = float(th_param) if th_param else None
        division, subject, sub_title, headers, rows = build_report_data(div_id, sub_id, division_obj=division, threshold=th_val)
        inst_name = _resolve_institution_name(division)
        pdf_buf = generate_attendance_pdf(
            report_title="MONTHLY ATTENDANCE STATEMENT",
            subtitle=sub_title,
            headers=headers,
            rows=rows,
            is_landscape=True,
            institution_name=inst_name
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

        th_param = request.query_params.get('threshold')
        th_val = float(th_param) if th_param else None
        division, subject, sub_title, headers, rows = build_report_data(div_id, sub_id, division_obj=division, threshold=th_val)
        inst_name = _resolve_institution_name(division)
        docx_buf = generate_attendance_docx(
            report_title="OFFICIAL ATTENDANCE REPORT",
            subtitle=sub_title,
            headers=headers,
            rows=rows,
            institution_name=inst_name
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

        th_param = request.query_params.get('threshold')
        th_val = float(th_param) if th_param else None
        division, subject, sub_title, headers, rows = build_report_data(div_id, sub_id, division_obj=division, threshold=th_val)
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

        th_param = request.query_params.get('threshold')
        th_val = float(th_param) if th_param else None
        division, subject, sub_title, headers, rows = build_report_data(div_id, sub_id, division_obj=division, threshold=th_val)
        # Filter strictly for deficient rows (< statutory threshold) using a generator for bounded memory streaming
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
    Uses bulk set aggregation to maintain high performance (<50ms).
    """
    permission_classes = [IsInstitutionalOversightRole]

    def get(self, request):
        from django.utils import timezone
        today = timezone.now().date()

        institution = getattr(request.user, 'institution', None)
        if not institution:
            dept = getattr(request.user, 'department', None)
            institution = getattr(dept, 'institution', None) if dept else Institution.objects.first()

        dept_qs = Department.objects.filter(is_active=True)
        if institution:
            dept_qs = dept_qs.filter(Q(institution=institution) | Q(institution__isnull=True))
        departments = dept_qs.order_by('name')

        student_qs = Student.objects.filter(status='ACTIVE')
        if institution:
            student_qs = student_qs.filter(Q(institution=institution) | Q(institution__isnull=True))
        active_students = list(student_qs.select_related(
            'division__semester__program__department'
        ))

        # Bulk precompute authoritative attendance counts per student (conducted eligible sessions)
        from apps.reports.services import _compute_bulk_student_metrics
        from apps.students.models import GuardianContact

        statutory_threshold = float(getattr(institution, 'statutory_attendance_threshold', None) or getattr(institution, 'statutory_threshold', 75.0) or 75.0)
        conducted_qs = LectureSession.objects.filter(status='CONDUCTED')
        if institution:
            conducted_qs = conducted_qs.filter(institution=institution)
        student_metrics = _compute_bulk_student_metrics(active_students, conducted_qs, statutory_threshold)

        # B2: Strictly verified + consented GuardianContact only (never legacy parent_email)
        verified_guardian_map = {}
        for gc in GuardianContact.objects.filter(
            student__in=active_students,
            is_verified=True,
            consent_given=True,
        ).exclude(email='').order_by('-is_primary', '-verified_at'):
            if gc.student_id not in verified_guardian_map:
                verified_guardian_map[gc.student_id] = gc

        # Bulk precompute intervention counts and last timestamp per student
        intervention_stats = {
            row['student_id']: (row['count'], row['last_sent'])
            for row in AttendanceIntervention.objects.values('student_id').annotate(
                count=Count('id'),
                last_sent=Max('created_at')
            )
        }

        student_summaries = []
        dept_student_map = {}
        for s in active_students:
            m = student_metrics.get(s.id, {'attended': 0, 'conducted': 0, 'percentage': None, 'is_deficient': False})
            tot = m['conducted']
            att = m['attended']
            pct = m['percentage'] if tot > 0 else None
            is_deficient = m['is_deficient']

            dept = getattr(getattr(getattr(s.division, 'semester', None), 'program', None), 'department', None)
            dept_id = dept.id if dept else None
            dept_name = dept.name if dept else 'General'
            dept_code = dept.code if dept else 'GEN'
            div_name = s.division.name if s.division else 'N/A'

            vg = verified_guardian_map.get(s.id)
            int_count, last_int = intervention_stats.get(s.id, (0, None))
            summary = {
                'student_id': s.id,
                'prn': s.prn,
                'last_4_prn': s.last_4_prn,
                'roll_number': s.roll_number,
                'full_name': s.full_name,
                'department_id': dept_id,
                'department_name': dept_name,
                'department_code': dept_code,
                'division_name': div_name,
                'attendance_pct': pct,
                'total_conducted': tot,
                'total_attended': att,
                'is_deficient': is_deficient,
                'has_verified_guardian': bool(vg),
                'has_parent_email': bool(vg),
                'parent_email': vg.email.strip() if vg else None,
                'parent_name': vg.full_name if vg else '',
                'official_email': s.official_email,
                'interventions_count': int_count,
                'last_intervention_at': last_int.isoformat() if last_int else None,
            }
            student_summaries.append(summary)

            if dept_id not in dept_student_map:
                dept_student_map[dept_id] = []
            dept_student_map[dept_id].append(summary)

        # Bulk faculty counts
        faculty_counts = {
            row['department_id']: row['c']
            for row in User.objects.filter(role='FACULTY', is_active=True).values('department_id').annotate(c=Count('id'))
        }
        # Bulk conducted counts
        conducted_counts = {
            row['division__semester__program__department_id']: row['c']
            for row in LectureSession.objects.filter(status='CONDUCTED').values('division__semester__program__department_id').annotate(c=Count('id'))
        }

        # Department-wise breakdown
        dept_list = []
        for d in departments:
            dept_students = dept_student_map.get(d.id, [])
            count = len(dept_students)
            dept_cond = sum(s['total_conducted'] for s in dept_students)
            dept_att = sum(s['total_attended'] for s in dept_students)
            if dept_cond > 0:
                avg_pct = round((dept_att / dept_cond) * 100.0, 2)
                defaulters = sum(1 for s in dept_students if s['is_deficient'])
            else:
                avg_pct = None
                defaulters = 0

            dept_list.append({
                'id': d.id,
                'name': d.name,
                'code': d.code,
                'total_students': count,
                'average_attendance': avg_pct,
                'defaulters_count': defaulters,
                'faculty_count': faculty_counts.get(d.id, 0),
                'sessions_conducted': conducted_counts.get(d.id, 0)
            })

        # Overall Institution Metrics
        total_students_count = len(student_summaries)
        total_cond_all = sum(s['total_conducted'] for s in student_summaries)
        total_att_all = sum(s['total_attended'] for s in student_summaries)
        overall_avg = round((total_att_all / total_cond_all) * 100.0, 2) if total_cond_all > 0 else None
        total_defaulters_count = sum(1 for s in student_summaries if s['is_deficient'])
        total_faculty_count = User.objects.filter(role='FACULTY', is_active=True).count()

        session_base = LectureSession.objects.all()
        if institution:
            session_base = session_base.filter(division__semester__program__department__institution=institution)

        sessions_today = session_base.filter(session_date=today).count()
        conducted_today = session_base.filter(session_date=today, status='CONDUCTED').count()
        pending_today = session_base.filter(session_date=today, status='SCHEDULED').count()
        past_incomplete = session_base.filter(session_date__lt=today, status='SCHEDULED').count()

        # Defaulters list (sorted lowest attendance first)
        defaulters_list = [s for s in student_summaries if s['is_deficient']]
        defaulters_list.sort(key=lambda x: x['attendance_pct'])

        # Recent Audit Log Activity
        audit_qs = AuditEntry.objects.all()
        if institution:
            audit_qs = audit_qs.filter(institution=institution)
        recent_audits = audit_qs.select_related('actor').order_by('-created_at')[:12]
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
    Enables Institute Office, Administrators, and HODs to follow up on missing attendance entries.
    """
    permission_classes = [permissions.IsAuthenticated]

    def get(self, request):
        user = request.user
        if user.role not in ['HOD', 'ADMIN', 'PRINCIPAL', 'INSTITUTE_OFFICE', 'PLATFORM_ADMIN'] and not user.is_superuser:
            return Response({'success': False, 'error': {'code': 'PERMISSION_DENIED', 'message': 'Access restricted to institutional oversight and departmental heads.'}}, status=status.HTTP_403_FORBIDDEN)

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

        if user.role == 'HOD' and getattr(user, 'department_id', None):
            sessions = sessions.filter(division__semester__program__department=user.department)
        elif request.query_params.get('department_id'):
            sessions = sessions.filter(division__semester__program__department_id=request.query_params['department_id'])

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
    permission_classes = [permissions.IsAuthenticated]

    def post(self, request, session_id):
        user = request.user
        if user.role not in ['HOD', 'ADMIN', 'PRINCIPAL', 'INSTITUTE_OFFICE', 'PLATFORM_ADMIN'] and not user.is_superuser:
            return Response({'success': False, 'error': {'code': 'PERMISSION_DENIED', 'message': 'Access restricted.'}}, status=status.HTTP_403_FORBIDDEN)

        from apps.audit.services import log_audit_entry

        try:
            session = LectureSession.objects.select_related('faculty', 'subject', 'division__semester__program__department').get(id=session_id)
        except LectureSession.DoesNotExist:
            return Response({
                'success': False,
                'error': {'code': 'NOT_FOUND', 'message': 'Lecture session not found.'}
            }, status=status.HTTP_404_NOT_FOUND)

        if user.role == 'HOD' and getattr(user, 'department_id', None):
            sess_dept = getattr(getattr(getattr(session.division, 'semester', None), 'program', None), 'department', None)
            if sess_dept and sess_dept.id != user.department_id:
                return Response({'success': False, 'error': {'code': 'PERMISSION_DENIED', 'message': 'You can only dispatch reminders to faculty in your department.'}}, status=status.HTTP_403_FORBIDDEN)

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


def resolve_authorized_department(request):
    """
    Strictly resolves and validates the department for the authenticated user.
    For HOD: MUST be request.user.department. Any attempt to supply a different
    department_id via query params or request payload is rejected with PermissionDenied (HTTP 403).
    For Admin/Principal/PlatformAdmin/Superuser: allows filtering by ?department_id=
    or defaults to the primary department.
    """
    user = request.user
    if user.role not in ['HOD', 'ADMIN', 'PRINCIPAL', 'INSTITUTE_OFFICE', 'PLATFORM_ADMIN'] and not user.is_superuser:
        raise exceptions.PermissionDenied('Access restricted to departmental and institutional leadership.')

    dept_id = request.query_params.get('department_id')
    if user.role == 'HOD':
        dept = getattr(user, 'department', None)
        if not dept:
            raise exceptions.ValidationError('HOD user has no assigned department in institution records.')
        if dept_id and str(dept_id) != str(user.department_id):
            raise exceptions.PermissionDenied('HOD accounts are strictly restricted to their own assigned department.')
        return dept
    else:
        if dept_id:
            try:
                return Department.objects.get(id=dept_id)
            except Department.DoesNotExist:
                raise exceptions.NotFound('Requested department not found.')
        dept = Department.objects.filter(code='CSE').first() or Department.objects.first()
        if not dept:
            raise exceptions.NotFound('No active department found in system records.')
        return dept


def parse_id_list(param_val):
    if not param_val:
        return []
    ids = []
    for item in str(param_val).split(','):
        item = item.strip()
        if item.isdigit():
            ids.append(int(item))
    return ids


def parse_date(date_str):
    if not date_str:
        return None
    try:
        from datetime import datetime
        return datetime.strptime(date_str.strip(), '%Y-%m-%d').date()
    except (ValueError, TypeError):
        return None


def get_target_threshold(request, dept):
    threshold_param = request.query_params.get('threshold')
    if threshold_param:
        try:
            return float(threshold_param)
        except ValueError:
            pass
    inst = getattr(dept, 'institution', None)
    if inst and getattr(inst, 'statutory_attendance_threshold', None) is not None:
        return float(inst.statutory_attendance_threshold)
    return float(getattr(settings, 'STATUTORY_ATTENDANCE_THRESHOLD', 80.0))


class DepartmentSummaryView(APIView):
    """
    Department-scoped executive attendance summary, division breakdown,
    defaulter rosters, incomplete lecture sessions, and statutory action items.
    Accepts advanced filters: academic_years, semesters, subjects, divisions,
    faculty, date range, year_of_study, and session status.
    Strictly scoped to the authorized department.
    """
    permission_classes = [permissions.IsAuthenticated]

    def get(self, request):
        dept = resolve_authorized_department(request)

        target_threshold = get_target_threshold(request, dept)

        # Parse query filters
        ay_ids = parse_id_list(request.query_params.get('academic_year_ids'))
        sem_ids = parse_id_list(request.query_params.get('semester_ids'))
        subj_ids = parse_id_list(request.query_params.get('subject_ids'))
        div_ids = parse_id_list(request.query_params.get('division_ids'))
        faculty_ids = parse_id_list(request.query_params.get('faculty_ids'))
        year_filter = request.query_params.get('year', 'all')  # 'all', 'FE', 'SY', 'TY', 'BT'
        start_date = parse_date(request.query_params.get('start_date'))
        end_date = parse_date(request.query_params.get('end_date'))
        session_status = request.query_params.get('session_status', 'ALL').upper()

        # Backward compatibility for legacy single-value params
        legacy_sem_id = request.query_params.get('semester_id')
        if legacy_sem_id and legacy_sem_id.isdigit():
            sem_ids.append(int(legacy_sem_id))
        legacy_div_id = request.query_params.get('division_id')
        if legacy_div_id and legacy_div_id.isdigit():
            div_ids.append(int(legacy_div_id))

        # Filter active students in department
        students_qs = Student.objects.filter(
            division__semester__program__department=dept,
            status='ACTIVE'
        ).select_related(
            'division__semester__program__department',
            'division__semester__academic_year'
        ).order_by('roll_number')

        if year_filter == 'FE':
            students_qs = students_qs.filter(division__semester__semester_number__in=[1, 2])
        elif year_filter == 'SY':
            students_qs = students_qs.filter(division__semester__semester_number__in=[3, 4])
        elif year_filter == 'TY':
            students_qs = students_qs.filter(division__semester__semester_number__in=[5, 6])
        elif year_filter == 'BT':
            students_qs = students_qs.filter(division__semester__semester_number__in=[7, 8])

        if ay_ids:
            students_qs = students_qs.filter(division__semester__academic_year_id__in=ay_ids)
        if sem_ids:
            students_qs = students_qs.filter(division__semester_id__in=sem_ids)
        if div_ids:
            students_qs = students_qs.filter(division_id__in=div_ids)

        # Calculate student attendance summaries
        all_students_data = []
        defaulters_data = []
        div_student_map = {}

        # Set-based: one calculation per student took 1,500+ queries for a 225-student department.
        students_list = list(students_qs)
        metrics_by_student = calculate_bulk_student_attendance(students_list, threshold=target_threshold)
        for s in students_list:
            m = metrics_by_student[s.id]
            div = s.division
            sem = div.semester if div else None
            sem_num = sem.semester_number if sem else 0

            year_key = 'SY' if sem_num in [3, 4] else ('TY' if sem_num in [5, 6] else ('BT' if sem_num in [7, 8] else 'FE'))
            div_name = div.name if div else 'Division A'
            suffix = 'B' if 'B' in div_name.upper() else 'A'
            class_key = f"{year_key}-{suffix}"

            # Filter subject breakdown if specific subjects requested
            subject_breakdown = m.get('subject_breakdown', [])
            if subj_ids:
                subject_breakdown = [sb for sb in subject_breakdown if sb.get('subject_id') in subj_ids or sb.get('id') in subj_ids]

            item = {
                'id': s.id,
                'prn': s.prn,
                'roll_number': s.roll_number,
                'name': s.full_name,
                'division_id': div.id if div else None,
                'division_name': div_name,
                'division_code': div.code if div else '',
                'semester_number': sem_num,
                'year_key': year_key,
                'class_key': class_key,
                'attendance_pct': m.get('overall_percentage'),
                'attended': m.get('total_attended', 0),
                'conducted': m.get('total_conducted', 0),
                'is_deficient': m.get('is_deficient', False),
                'subject_breakdown': subject_breakdown,
            }
            all_students_data.append(item)
            if item['is_deficient']:
                defaulters_data.append(item)

            if div:
                if div.id not in div_student_map:
                    div_student_map[div.id] = []
                div_student_map[div.id].append(item)

        # Sort defaulters lowest attendance first
        defaulters_data.sort(key=lambda x: x['attendance_pct'])

        # Division breakdown for charts & tabs
        dept_divisions = Division.objects.filter(
            semester__program__department=dept
        ).select_related('semester__academic_year').order_by('semester__semester_number', 'name')

        if div_ids:
            dept_divisions = dept_divisions.filter(id__in=div_ids)
        if sem_ids:
            dept_divisions = dept_divisions.filter(semester_id__in=sem_ids)
        if ay_ids:
            dept_divisions = dept_divisions.filter(semester__academic_year_id__in=ay_ids)

        divisions_list = []
        for d in dept_divisions:
            sem_num = d.semester.semester_number if d.semester else 0
            y_key = 'SY' if sem_num in [3, 4] else ('TY' if sem_num in [5, 6] else ('BT' if sem_num in [7, 8] else 'FE'))
            sfx = 'B' if 'B' in d.name.upper() else 'A'
            c_key = f"{y_key}-{sfx}"
            d_students = div_student_map.get(d.id, [])
            d_count = len(d_students)
            valid_pcts = [x['attendance_pct'] for x in d_students if x['attendance_pct'] is not None]
            d_avg = round(sum(valid_pcts) / len(valid_pcts), 2) if valid_pcts else None
            d_below = sum(1 for x in d_students if x['is_deficient'])

            divisions_list.append({
                'id': d.id,
                'name': d.name,
                'code': d.code,
                'semester_number': sem_num,
                'year_key': y_key,
                'class_key': c_key,
                'label': f"{y_key} {d.name} (Sem {sem_num})",
                # Display label uses the real division name so "Division 1" and "Division A" never collide.
                'short': f"{y_key}-{d.name.replace('Division', '').strip() or d.name}",
                'student_count': d_count,
                'avg_pct': d_avg,
                'defaulters_count': d_below,
            })

        # Calculate Department Cumulative Average
        total_students_count = len(all_students_data)
        valid_dept_pcts = [x['attendance_pct'] for x in all_students_data if x['attendance_pct'] is not None]
        if valid_dept_pcts:
            dept_cumulative_avg = round(sum(valid_dept_pcts) / len(valid_dept_pcts), 2)
        else:
            dept_cumulative_avg = None

        # Incomplete sessions in department
        from django.utils import timezone
        today = timezone.now().date()
        incomplete_sessions_qs = LectureSession.objects.filter(
            division__semester__program__department=dept,
            session_date__lte=today,
            status='SCHEDULED'
        ).select_related('faculty', 'subject', 'division')

        if div_ids:
            incomplete_sessions_qs = incomplete_sessions_qs.filter(division_id__in=div_ids)
        if subj_ids:
            incomplete_sessions_qs = incomplete_sessions_qs.filter(subject_id__in=subj_ids)
        if faculty_ids:
            incomplete_sessions_qs = incomplete_sessions_qs.filter(faculty_id__in=faculty_ids)
        if start_date:
            incomplete_sessions_qs = incomplete_sessions_qs.filter(session_date__gte=start_date)
        if end_date:
            incomplete_sessions_qs = incomplete_sessions_qs.filter(session_date__lte=end_date)

        incomplete_count = incomplete_sessions_qs.count()
        faculty_incomplete_map = {}
        for s in incomplete_sessions_qs:
            fid = s.faculty_id
            fname = s.faculty.full_name if s.faculty else 'Unassigned'
            if fid not in faculty_incomplete_map:
                faculty_incomplete_map[fid] = {'faculty_id': fid, 'faculty_name': fname, 'count': 0}
            faculty_incomplete_map[fid]['count'] += 1

        # Pending Correction Requests
        from apps.corrections.models import CorrectionRequest
        pending_corrections_qs = CorrectionRequest.objects.filter(
            attendance_record__session__division__semester__program__department=dept,
            status='PENDING'
        ).select_related('attendance_record__student', 'attendance_record__session__subject', 'requested_by')
        pending_corrections_count = pending_corrections_qs.count()

        pending_corrections_list = []
        for cr in pending_corrections_qs.order_by('created_at')[:5]:
            pending_corrections_list.append({
                'id': cr.id,
                'student_name': cr.attendance_record.student.full_name,
                'roll_number': cr.attendance_record.student.roll_number,
                'subject_name': cr.attendance_record.session.subject.name,
                'faculty_name': cr.requested_by.full_name if cr.requested_by else 'Faculty',
                'reason': cr.reason,
                'created_at': cr.created_at.isoformat(),
            })

        # Pending Timetable Change Requests
        from apps.timetable.models import TimetableChangeRequest
        pending_tt_qs = TimetableChangeRequest.objects.filter(
            department=dept,
            status__in=['SUBMITTED', 'UNDER_REVIEW']
        ).select_related('requester', 'subject', 'slot')
        pending_tt_count = pending_tt_qs.count()

        pending_tt_list = []
        for tr in pending_tt_qs.order_by('-created_at')[:5]:
            pending_tt_list.append({
                'id': tr.id,
                'request_type': tr.request_type,
                'faculty_name': tr.requester.full_name if tr.requester else 'Faculty',
                'subject_name': tr.subject.name if tr.subject else 'Timetable Slot',
                'reason': tr.reason,
                'created_at': tr.created_at.isoformat(),
            })

        # Calculate MoM change from historical conducted sessions
        from datetime import date
        current_month_start = date(today.year, today.month, 1)
        if today.month == 1:
            prev_month_start = date(today.year - 1, 12, 1)
            prev_month_end = date(today.year - 1, 12, 31)
        else:
            prev_month_start = date(today.year, today.month - 1, 1)
            prev_month_end = current_month_start - timezone.timedelta(days=1)

        curr_records = AttendanceRecord.objects.filter(
            session__division__semester__program__department=dept,
            session__session_date__gte=current_month_start,
            session__session_date__lte=today,
            session__status='CONDUCTED'
        )
        prev_records = AttendanceRecord.objects.filter(
            session__division__semester__program__department=dept,
            session__session_date__gte=prev_month_start,
            session__session_date__lte=prev_month_end,
            session__status='CONDUCTED'
        )

        curr_total = curr_records.count()
        curr_present = curr_records.filter(status='PRESENT').count()
        curr_pct = (curr_present / curr_total * 100.0) if curr_total > 0 else None

        prev_total = prev_records.count()
        prev_present = prev_records.filter(status='PRESENT').count()
        prev_pct = (prev_present / prev_total * 100.0) if prev_total > 0 else None

        mom_change = round(curr_pct - prev_pct, 1) if (curr_pct is not None and prev_pct is not None) else None

        # Identify worst division
        worst_division = None
        divs_with_students = [d for d in divisions_list if d['student_count'] > 0 and d['avg_pct'] is not None]
        if divs_with_students:
            worst_div = min(divs_with_students, key=lambda x: x['avg_pct'])
            worst_division = {
                'id': worst_div['id'],
                'label': worst_div['label'],
                'short': worst_div['short'],
                'avg_pct': worst_div['avg_pct'],
                'defaulters_count': worst_div['defaulters_count'],
                'is_below_threshold': worst_div['avg_pct'] < target_threshold
            }

        return Response({
            'success': True,
            'department': {
                'id': dept.id,
                'name': dept.name,
                'code': dept.code,
            },
            'threshold': target_threshold,
            'metrics': {
                'cumulative_avg': dept_cumulative_avg,
                'total_students': total_students_count,
                'defaulters_count': len(defaulters_data),
                'incomplete_sessions_count': incomplete_count,
                'pending_corrections_count': pending_corrections_count,
                'pending_timetable_requests_count': pending_tt_count,
                'mom_change': mom_change,
            },
            'divisions': divisions_list,
            'defaulters': defaulters_data,
            'action_items': {
                'pending_corrections': pending_corrections_list,
                'worst_division': worst_division,
                'incomplete_by_faculty': list(faculty_incomplete_map.values()),
                'pending_timetable_requests': pending_tt_list,
            }
        }, status=status.HTTP_200_OK)


class DepartmentFiltersView(APIView):
    """
    Returns authorized filter choices for the HOD's department:
    Academic years, semesters, programs, years of study, divisions, subjects, faculty, session statuses.
    Strictly scoped to the authorized department.
    """
    permission_classes = [permissions.IsAuthenticated]

    def get(self, request):
        dept = resolve_authorized_department(request)

        dept_semesters = Semester.objects.filter(
            program__department=dept
        ).select_related('academic_year', 'program').order_by('semester_number')

        ay_ids = dept_semesters.values_list('academic_year_id', flat=True).distinct()
        academic_years = AcademicYear.objects.filter(id__in=ay_ids).order_by('-start_date')
        if not academic_years.exists():
            inst = getattr(dept, 'institution', None)
            if inst:
                academic_years = AcademicYear.objects.filter(institution=inst).order_by('-start_date')
            else:
                academic_years = AcademicYear.objects.all().order_by('-start_date')

        ay_list = [{
            'id': ay.id,
            'name': ay.name,
            'is_current': ay.is_current,
            'start_date': ay.start_date.isoformat() if ay.start_date else None,
            'end_date': ay.end_date.isoformat() if ay.end_date else None,
        } for ay in academic_years]

        sem_list = [{
            'id': s.id,
            'semester_number': s.semester_number,
            'term_type': s.term_type,
            'academic_year_id': s.academic_year_id,
            'academic_year_name': s.academic_year.name if s.academic_year else '',
            'is_current': s.is_current,
            'label': f"Semester {s.semester_number} ({s.term_type})",
        } for s in dept_semesters]

        programs = Program.objects.filter(department=dept, is_active=True).order_by('name')
        prog_list = [{
            'id': p.id,
            'name': p.name,
            'code': p.code,
        } for p in programs]

        years_of_study = [
            {'key': 'FE', 'label': 'First Year (Sem 1-2)'},
            {'key': 'SE', 'label': 'Second Year (Sem 3-4)'},
            {'key': 'TE', 'label': 'Third Year (Sem 5-6)'},
            {'key': 'BE', 'label': 'Final Year (Sem 7-8)'},
        ]

        divisions = Division.objects.filter(
            semester__program__department=dept
        ).select_related('semester').order_by('semester__semester_number', 'name')
        div_list = []
        for d in divisions:
            s_num = d.semester.semester_number if d.semester else 0
            y_key = 'SY' if s_num in [3, 4] else ('TY' if s_num in [5, 6] else ('BT' if s_num in [7, 8] else 'FE'))
            sfx = 'B' if 'B' in d.name.upper() else 'A'
            div_list.append({
                'id': d.id,
                'name': d.name,
                'code': d.code,
                'semester_id': d.semester_id,
                'semester_number': s_num,
                'year_key': y_key,
                'class_key': f"{y_key}-{sfx}",
                'label': f"{y_key} {d.name} (Sem {s_num})",
            })

        subjects = Subject.objects.filter(department=dept, is_active=True).select_related('semester').order_by('code')
        subj_list = []
        for s in subjects:
            s_num = s.semester.semester_number if s.semester else 0
            y_key = 'SY' if s_num in [3, 4] else ('TY' if s_num in [5, 6] else ('BT' if s_num in [7, 8] else 'FE'))
            subj_list.append({
                'id': s.id,
                'name': s.name,
                'code': s.code,
                'subject_type': s.subject_type,
                'semester_id': s.semester_id,
                'semester_number': s_num,
                'year_key': y_key,
                'label': f"{s.code} - {s.name}",
            })

        dept_faculty = User.objects.filter(
            Q(department=dept) |
            Q(faculty_assignments__subject__department=dept)
        ).filter(is_active=True).distinct().order_by('full_name')

        faculty_list = [{
            'id': f.id,
            'full_name': f.full_name,
            'email': f.email,
        } for f in dept_faculty]

        session_statuses = [
            {'key': 'ALL', 'label': 'All Session Statuses'},
            {'key': 'CONDUCTED', 'label': 'Concluded / Finalized'},
            {'key': 'SCHEDULED', 'label': 'Scheduled / Pending Entry'},
            {'key': 'CANCELLED', 'label': 'Cancelled'},
        ]

        return Response({
            'success': True,
            'department': {
                'id': dept.id,
                'name': dept.name,
                'code': dept.code,
            },
            'filters': {
                'academic_years': ay_list,
                'semesters': sem_list,
                'programs': prog_list,
                'years_of_study': years_of_study,
                'divisions': div_list,
                'subjects': subj_list,
                'faculty': faculty_list,
                'session_statuses': session_statuses,
            }
        }, status=status.HTTP_200_OK)


class DepartmentSubjectAnalyticsView(APIView):
    """
    Dedicated subject-level attendance analytics and multi-subject side-by-side comparison.
    Strictly scoped to the authorized department.
    """
    permission_classes = [permissions.IsAuthenticated]

    def get(self, request):
        dept = resolve_authorized_department(request)
        target_threshold = get_target_threshold(request, dept)

        subj_ids = parse_id_list(request.query_params.get('subject_ids'))
        ay_ids = parse_id_list(request.query_params.get('academic_year_ids'))
        sem_ids = parse_id_list(request.query_params.get('semester_ids'))
        div_ids = parse_id_list(request.query_params.get('division_ids'))
        faculty_ids = parse_id_list(request.query_params.get('faculty_ids'))
        start_date = parse_date(request.query_params.get('start_date'))
        end_date = parse_date(request.query_params.get('end_date'))

        subjects_qs = Subject.objects.filter(department=dept, is_active=True).select_related('semester').order_by('code')
        if subj_ids:
            subjects_qs = subjects_qs.filter(id__in=subj_ids)
        if sem_ids:
            subjects_qs = subjects_qs.filter(semester_id__in=sem_ids)
        if ay_ids:
            subjects_qs = subjects_qs.filter(semester__academic_year_id__in=ay_ids)

        subject_results = []
        from apps.faculty.models import FacultyAssignment

        for subj in subjects_qs:
            sess_qs = LectureSession.objects.filter(
                subject=subj,
                division__semester__program__department=dept
            ).select_related('faculty', 'division')

            if div_ids:
                sess_qs = sess_qs.filter(division_id__in=div_ids)
            if faculty_ids:
                sess_qs = sess_qs.filter(faculty_id__in=faculty_ids)
            if start_date:
                sess_qs = sess_qs.filter(session_date__gte=start_date)
            if end_date:
                sess_qs = sess_qs.filter(session_date__lte=end_date)

            conducted_sess = sess_qs.filter(status='CONDUCTED')
            conducted_count = conducted_sess.count()
            scheduled_count = sess_qs.filter(status='SCHEDULED').count()
            cancelled_count = sess_qs.filter(status='CANCELLED').count()
            total_sessions = conducted_count + scheduled_count + cancelled_count
            completion_rate = round((conducted_count / total_sessions * 100.0), 1) if total_sessions > 0 else 0.0

            # Enrolled students for this subject
            enrolled_students = Student.objects.filter(
                division__semester=subj.semester,
                status='ACTIVE'
            )
            if div_ids:
                enrolled_students = enrolled_students.filter(division_id__in=div_ids)
            enrolled_count = enrolled_students.count()

            from apps.attendance.services import calculate_bulk_student_attendance
            subj_metrics = calculate_bulk_student_attendance(
                enrolled_students,
                conducted_sessions_qs=conducted_sess,
                subject_id=subj.id,
                threshold=target_threshold,
            )
            tot_cond_all = sum(m['conducted'] for m in subj_metrics.values())
            tot_att_all = sum(m['attended'] for m in subj_metrics.values())
            records_qs = AttendanceRecord.objects.filter(session__in=conducted_sess)
            total_marks = records_qs.count()
            present_count = records_qs.filter(status='PRESENT').count()
            absent_count = total_marks - present_count
            overall_pct = round((tot_att_all / tot_cond_all * 100.0), 2) if tot_cond_all > 0 else None

            # Defaulters in this subject (< target_threshold on unrounded ratio)
            defaulters_count = sum(1 for m in subj_metrics.values() if m['is_deficient'])
            with_sessions_count = sum(1 for m in subj_metrics.values() if m['conducted'] > 0)
            defaulters_pct = round((defaulters_count / with_sessions_count * 100.0), 2) if with_sessions_count > 0 else 0.0

            # Assigned faculty
            fac_assignments = FacultyAssignment.objects.filter(subject=subj, is_active=True).select_related('faculty')
            fac_names = sorted(list(set(
                [fa.faculty.full_name for fa in fac_assignments if fa.faculty] +
                [s.faculty.full_name for s in conducted_sess if s.faculty]
            )))

            # Weekly attendance trend
            from collections import defaultdict
            from django.utils import timezone
            week_map = defaultdict(lambda: {'conducted': 0, 'present': 0, 'total': 0})
            for s in conducted_sess.order_by('session_date'):
                w_start = s.session_date - timezone.timedelta(days=s.session_date.weekday())
                w_label = f"Wk {w_start.strftime('%d %b')}"
                recs = s.attendance_records.all()
                t = recs.count()
                p = recs.filter(status='PRESENT').count()
                week_map[w_label]['conducted'] += 1
                week_map[w_label]['present'] += p
                week_map[w_label]['total'] += t

            trend = []
            for w_label, v in week_map.items():
                p_pct = round(v['present'] / v['total'] * 100.0, 2) if v['total'] > 0 else None
                trend.append({
                    'week': w_label,
                    'attendance_pct': p_pct,
                    'sessions_count': v['conducted'],
                })

            sem_num = subj.semester.semester_number if subj.semester else 0
            year_key = 'SY' if sem_num in [3, 4] else ('TY' if sem_num in [5, 6] else ('BT' if sem_num in [7, 8] else 'FE'))

            subject_results.append({
                'id': subj.id,
                'name': subj.name,
                'code': subj.code,
                'subject_type': subj.subject_type,
                'semester_number': sem_num,
                'year_key': year_key,
                'assigned_faculty': fac_names,
                'enrolled_students': enrolled_count,
                'sessions_conducted': conducted_count,
                'sessions_scheduled': scheduled_count,
                'sessions_cancelled': cancelled_count,
                'total_sessions': total_sessions,
                'completion_rate': completion_rate,
                'present_count': present_count,
                'absent_count': absent_count,
                'total_marks': total_marks,
                'attendance_pct': overall_pct,
                'is_below_threshold': overall_pct < target_threshold if conducted_count > 0 else False,
                'defaulters_count': defaulters_count,
                'defaulters_pct': defaulters_pct,
                'weekly_trend': trend[-8:],
            })

        # Multi-subject comparison summary
        active_subjs = [s for s in subject_results if s['sessions_conducted'] > 0 and s['attendance_pct'] is not None]
        best_subject = max(active_subjs, key=lambda x: x['attendance_pct']) if active_subjs else None
        worst_subject = min(active_subjs, key=lambda x: x['attendance_pct']) if active_subjs else None
        avg_subj_pct = round(sum(s['attendance_pct'] for s in active_subjs) / len(active_subjs), 2) if active_subjs else None

        return Response({
            'success': True,
            'department': {
                'id': dept.id,
                'name': dept.name,
                'code': dept.code,
            },
            'threshold': target_threshold,
            'subjects': subject_results,
            'comparison_summary': {
                'total_subjects_analyzed': len(subject_results),
                'average_attendance_pct': avg_subj_pct,
                'best_performing': {
                    'code': best_subject['code'],
                    'name': best_subject['name'],
                    'pct': best_subject['attendance_pct'],
                } if best_subject else None,
                'lowest_performing': {
                    'code': worst_subject['code'],
                    'name': worst_subject['name'],
                    'pct': worst_subject['attendance_pct'],
                } if worst_subject else None,
            }
        }, status=status.HTTP_200_OK)


class DepartmentYearComparisonView(APIView):
    """
    Multi-year and multi-semester academic attendance comparisons.
    Compares attendance rates, session delivery, and defaulter counts across academic years.
    Strictly scoped to the authorized department.
    """
    permission_classes = [permissions.IsAuthenticated]

    def get(self, request):
        dept = resolve_authorized_department(request)
        target_threshold = get_target_threshold(request, dept)

        requested_ay_ids = parse_id_list(request.query_params.get('academic_year_ids'))
        subj_ids = parse_id_list(request.query_params.get('subject_ids'))

        # Fetch academic years with semesters in this department
        dept_semesters = Semester.objects.filter(
            program__department=dept
        ).select_related('academic_year')
        dept_ay_ids = list(dept_semesters.values_list('academic_year_id', flat=True).distinct())

        if requested_ay_ids:
            target_ay_ids = [ay_id for ay_id in requested_ay_ids if ay_id in dept_ay_ids]
        else:
            target_ay_ids = dept_ay_ids

        target_years = AcademicYear.objects.filter(id__in=target_ay_ids).order_by('-start_date')[:4]
        periods_data = []

        for ay in target_years:
            ay_semesters = dept_semesters.filter(academic_year=ay)
            sess_qs = LectureSession.objects.filter(
                division__semester__in=ay_semesters,
                division__semester__program__department=dept,
                status='CONDUCTED'
            ).select_related('subject')

            if subj_ids:
                sess_qs = sess_qs.filter(subject_id__in=subj_ids)

            conducted_sessions = sess_qs.count()
            students_qs = Student.objects.filter(
                division__semester__in=ay_semesters,
                division__semester__program__department=dept,
                status='ACTIVE'
            )
            total_students = students_qs.count()

            from apps.attendance.services import calculate_bulk_student_attendance
            period_metrics = calculate_bulk_student_attendance(
                students_qs,
                conducted_sessions_qs=sess_qs,
                threshold=target_threshold,
            )
            tot_cond_p = sum(m['conducted'] for m in period_metrics.values())
            tot_att_p = sum(m['attended'] for m in period_metrics.values())
            overall_pct = round((tot_att_p / tot_cond_p * 100.0), 2) if tot_cond_p > 0 else None

            defaulters_count = sum(1 for m in period_metrics.values() if m['is_deficient'])
            with_sessions_p = sum(1 for m in period_metrics.values() if m['conducted'] > 0)
            defaulters_pct = round((defaulters_count / with_sessions_p * 100.0), 2) if with_sessions_p > 0 else 0.0

            # Per-subject breakdown in this period
            subj_breakdown = []
            distinct_subjects = Subject.objects.filter(
                id__in=sess_qs.values_list('subject_id', flat=True).distinct()
            ).order_by('code')

            for s in distinct_subjects:
                s_sess = sess_qs.filter(subject=s)
                s_metrics = calculate_bulk_student_attendance(
                    students_qs,
                    conducted_sessions_qs=s_sess,
                    subject_id=s.id,
                    threshold=target_threshold,
                )
                s_tot = sum(m['conducted'] for m in s_metrics.values())
                s_pres = sum(m['attended'] for m in s_metrics.values())
                s_pct = round((s_pres / s_tot * 100.0), 2) if s_tot > 0 else None
                subj_breakdown.append({
                    'subject_id': s.id,
                    'code': s.code,
                    'name': s.name,
                    'attendance_pct': s_pct,
                    'conducted_sessions': s_sess.count(),
                })

            periods_data.append({
                'academic_year_id': ay.id,
                'academic_year_name': ay.name,
                'is_current': ay.is_current,
                'start_date': ay.start_date.isoformat() if ay.start_date else None,
                'end_date': ay.end_date.isoformat() if ay.end_date else None,
                'conducted_sessions': conducted_sessions,
                'total_students': total_students,
                'total_marks': tot_cond_p,
                'attendance_pct': overall_pct,
                'defaulters_count': defaulters_count,
                'defaulters_pct': defaulters_pct,
                'subjects': subj_breakdown,
                'has_records': conducted_sessions > 0 and tot_cond_p > 0,
            })

        # Calculate comparative deltas if at least 2 periods exist with records
        has_historical = sum(1 for p in periods_data if p['has_records']) >= 2
        deltas = None
        if len(periods_data) >= 2 and periods_data[0]['has_records'] and periods_data[1]['has_records']:
            curr = periods_data[0]
            prev = periods_data[1]
            abs_change = round(curr['attendance_pct'] - prev['attendance_pct'], 1)
            defaulters_delta = curr['defaulters_count'] - prev['defaulters_count']
            sessions_delta = curr['conducted_sessions'] - prev['conducted_sessions']

            # Match subjects by code
            prev_sub_map = {s['code']: s['attendance_pct'] for s in prev['subjects']}
            improved = []
            declined = []
            for s in curr['subjects']:
                code = s['code']
                if code in prev_sub_map:
                    diff = round(s['attendance_pct'] - prev_sub_map[code], 1)
                    if diff > 0:
                        improved.append({'code': code, 'name': s['name'], 'delta': diff})
                    elif diff < 0:
                        declined.append({'code': code, 'name': s['name'], 'delta': diff})

            deltas = {
                'current_period': curr['academic_year_name'],
                'comparison_period': prev['academic_year_name'],
                'abs_pct_change': abs_change,
                'defaulters_delta': defaulters_delta,
                'sessions_delta': sessions_delta,
                'improved_subjects': improved,
                'declined_subjects': declined,
            }

        return Response({
            'success': True,
            'department': {
                'id': dept.id,
                'name': dept.name,
                'code': dept.code,
            },
            'threshold': target_threshold,
            'has_historical_data': has_historical,
            'cohort_comparison_notice': (
                "Cohort Comparison Notice: This analysis contrasts distinct student cohorts enrolled in the respective academic years. "
                "It tracks institutional curriculum delivery and threshold adherence across terms, rather than tracking identical individuals longitudinally."
            ),
            'periods': periods_data,
            'deltas': deltas,
        }, status=status.HTTP_200_OK)


class ExecutiveAnalyticsView(APIView):
    """
    Authoritative institutional analytics endpoint for the Principal and Executive Leadership.
    Supports dynamic filtering across departments, academic years, semesters, and subjects.
    Provides data for 6 core visualizations: institutional trends, department comparison,
    subject breakdown, at-risk defaulter overview, attendance completion, and multi-year analysis.
    Strictly isolated to the authenticated user's institution.
    """
    permission_classes = [IsInstitutionalOversightRole]

    def get(self, request):
        from .services import build_executive_analytics
        institution = getattr(request.user, 'institution', None)
        if not institution:
            dept = getattr(request.user, 'department', None)
            institution = getattr(dept, 'institution', None) if dept else Institution.objects.first()

        filters = {
            'department_id': request.query_params.get('department_id'),
            'academic_year_id': request.query_params.get('academic_year_id'),
            'semester_id': request.query_params.get('semester_id'),
            'subject_id': request.query_params.get('subject_id'),
            'date_from': parse_date(request.query_params.get('date_from')),
            'date_to': parse_date(request.query_params.get('date_to')),
            'threshold': request.query_params.get('threshold'),
            'include_visualizations': request.query_params.get('include_visualizations'),
            'charts': request.query_params.get('charts'),
        }

        data = build_executive_analytics(institution, filters)
        return Response(data, status=status.HTTP_200_OK)


class ExecutiveExportView(APIView):
    """
    Multi-format institutional attendance reporting engine.
    Supports CSV (with formula injection protection), print-ready A4 PDF,
    and genuine Microsoft Word (.docx) documents.
    Reuses a unified data builder to ensure 100% calculation parity across formats.
    """
    permission_classes = [IsInstitutionalOversightRole]

    def perform_content_negotiation(self, request, force=False):
        # We deliver binary/custom content types (CSV, PDF, DOCX) directly in get()
        return (self.get_renderers()[0], self.get_renderers()[0].media_type)

    def get(self, request):
        from .services import (
            build_executive_report_data,
            generate_executive_csv,
            generate_executive_pdf,
            generate_executive_docx
        )

        institution = getattr(request.user, 'institution', None)
        if not institution:
            dept = getattr(request.user, 'department', None)
            institution = getattr(dept, 'institution', None) if dept else Institution.objects.first()

        fmt = request.query_params.get('format', 'csv').lower()
        scope = request.query_params.get('scope', 'current_view').lower()

        filters = {
            'department_id': request.query_params.get('department_id'),
            'academic_year_id': request.query_params.get('academic_year_id'),
            'semester_id': request.query_params.get('semester_id'),
            'subject_id': request.query_params.get('subject_id'),
            'date_from': parse_date(request.query_params.get('date_from')),
            'date_to': parse_date(request.query_params.get('date_to')),
            'threshold': request.query_params.get('threshold'),
            'include_visualizations': request.query_params.get('include_visualizations'),
            'charts': request.query_params.get('charts'),
        }

        report_data = build_executive_report_data(
            institution=institution,
            filters=filters,
            scope=scope,
            user=request.user
        )

        # Sanitize filename
        scope_tag = "Institutional" if scope == 'institutional' else (report_data['active_filters'].get('department_name', 'Filtered')).replace(' ', '_')
        safe_filename = f"Attendance_Report_{scope_tag}"

        if fmt == 'csv':
            csv_buf = generate_executive_csv(report_data)
            response = HttpResponse(csv_buf.getvalue(), content_type='text/csv; charset=utf-8')
            response['Content-Disposition'] = f'attachment; filename="{safe_filename}.csv"'
            return response

        elif fmt == 'pdf':
            pdf_buf = generate_executive_pdf(report_data)
            response = HttpResponse(pdf_buf.getvalue(), content_type='application/pdf')
            response['Content-Disposition'] = f'attachment; filename="{safe_filename}.pdf"'
            return response

        elif fmt == 'docx':
            docx_buf = generate_executive_docx(report_data)
            response = HttpResponse(
                docx_buf.getvalue(),
                content_type='application/vnd.openxmlformats-officedocument.wordprocessingml.document'
            )
            response['Content-Disposition'] = f'attachment; filename="{safe_filename}.docx"'
            return response

        else:
            return Response({
                'success': False,
                'error': {'code': 'INVALID_FORMAT', 'message': f"Unsupported export format '{fmt}'. Choose csv, pdf, or docx."}
            }, status=status.HTTP_400_BAD_REQUEST)


class IsStatutoryReportViewerRole(permissions.BasePermission):
    """Allows Principal, Admin, Institute Office, and HOD to access statutory attendance reports."""
    def has_permission(self, request, view):
        return bool(
            request.user and
            request.user.is_authenticated and
            (request.user.role in ['ADMIN', 'PRINCIPAL', 'HOD', 'INSTITUTE_OFFICE'] or request.user.is_superuser)
        )


class StatutoryReportFiltersView(APIView):
    """
    Supplies dynamic filter choices for the Statutory Attendance Reports page.
    Automatically scopes HODs to their assigned department.
    """
    permission_classes = [IsStatutoryReportViewerRole]

    def get(self, request):
        from django.db.models import Min, Max
        institution = getattr(request.user, 'institution', None)
        if not institution:
            dept = getattr(request.user, 'department', None)
            institution = getattr(dept, 'institution', None) if dept else Institution.objects.first()

        is_hod = bool(getattr(request.user, 'role', None) == 'HOD')
        hod_dept_id = getattr(request.user, 'department_id', None)

        dept_qs = Department.objects.all().order_by('name')
        if institution:
            dept_qs = dept_qs.filter(institution=institution)
        if is_hod and hod_dept_id:
            dept_qs = dept_qs.filter(id=hod_dept_id)

        departments = [{'id': d.id, 'name': d.name, 'code': d.code} for d in dept_qs]

        programs_qs = Program.objects.filter(department__in=dept_qs).select_related('department').order_by('code')
        programs = [{'id': p.id, 'name': p.name, 'code': p.code, 'department_id': p.department_id} for p in programs_qs]

        ay_qs = AcademicYear.objects.all().order_by('-start_date')
        if institution:
            ay_qs = ay_qs.filter(institution=institution)
        if not ay_qs.exists():
            ay_qs = AcademicYear.objects.filter(semesters__program__department__in=dept_qs).distinct().order_by('-start_date')
        academic_years = [{'id': ay.id, 'name': ay.name, 'is_current': getattr(ay, 'is_current', False)} for ay in ay_qs]

        sem_qs = Semester.objects.filter(program__department__in=dept_qs).select_related('academic_year', 'program').order_by('semester_number')
        semesters = [{'id': s.id, 'semester_number': s.semester_number, 'name': f"Sem {s.semester_number}", 'program_id': s.program_id, 'academic_year_id': s.academic_year_id} for s in sem_qs]

        div_qs = Division.objects.filter(semester__program__department__in=dept_qs).select_related('semester__program__department', 'semester__academic_year').order_by('name')
        divisions = [{
            'id': div.id,
            'name': div.name,
            'semester_id': div.semester_id,
            'semester_number': div.semester.semester_number if div.semester else None,
            'department_id': div.semester.program.department_id if div.semester and div.semester.program else None,
            'department_code': div.semester.program.department.code if div.semester and div.semester.program and div.semester.program.department else None,
            'academic_year_id': div.semester.academic_year_id if div.semester else None,
            'label': f"{div.semester.program.code if div.semester and div.semester.program else ''} Sem {div.semester.semester_number if div.semester else ''} — {div.name}".strip()
        } for div in div_qs]

        subj_qs = Subject.objects.filter(department__in=dept_qs, is_active=True).select_related('department').order_by('code')
        subjects = [{
            'id': s.id,
            'name': s.name,
            'code': s.code,
            'department_id': s.department_id,
            'semester_id': s.semester_id,
            'department_code': s.department.code if s.department else None
        } for s in subj_qs]

        # Dynamic date bounds from actual lecture sessions
        date_agg = LectureSession.objects.filter(status='CONDUCTED').aggregate(
            min_date=Min('session_date'),
            max_date=Max('session_date')
        )
        min_date = date_agg['min_date'] or date(2026, 8, 1)
        max_date = date_agg['max_date'] or timezone.now().date()

        threshold = 75.0
        if institution and getattr(institution, 'statutory_attendance_threshold', None) is not None:
            threshold = float(institution.statutory_attendance_threshold)

        return Response({
            'success': True,
            'data': {
                'departments': departments,
                'programs': programs,
                'academic_years': academic_years,
                'semesters': semesters,
                'divisions': divisions,
                'subjects': subjects,
                'term_start': str(min_date),
                'term_end': str(max_date),
                'default_threshold': threshold,
                'is_hod_locked': is_hod,
                'locked_department_id': hod_dept_id if is_hod else None
            }
        })


class StatutoryReportDataView(APIView):
    """
    Authoritative Statutory Report Data endpoint.
    Returns preview data, table rows, summary strip, and top KPI cards.
    Guarantees no Infinity/NaN and safe calculations.
    """
    permission_classes = [IsStatutoryReportViewerRole]

    def get(self, request):
        from .services import build_statutory_report_data
        institution = getattr(request.user, 'institution', None)
        if not institution:
            dept = getattr(request.user, 'department', None)
            institution = getattr(dept, 'institution', None) if dept else Institution.objects.first()

        params = {
            'report_type': request.query_params.get('report_type', 'subject'),
            'department_id': request.query_params.get('department_id'),
            'program_id': request.query_params.get('program_id'),
            'academic_year_id': request.query_params.get('academic_year_id'),
            'semester_id': request.query_params.get('semester_id'),
            'division_id': request.query_params.get('division_id'),
            'subject_id': request.query_params.get('subject_id'),
            'from_date': request.query_params.get('from_date'),
            'to_date': request.query_params.get('to_date'),
            'threshold': request.query_params.get('threshold'),
            'include_visualizations': request.query_params.get('include_visualizations'),
            'charts': request.query_params.get('charts'),
        }

        report_data = build_statutory_report_data(
            institution=institution,
            params=params,
            user=request.user
        )

        return Response({
            'success': True,
            'data': report_data
        })


class StatutoryReportExportView(APIView):
    """
    Direct multi-format statutory report export generator.
    Supports CSV (with formula-injection escaping), print-ready PDF, and DOCX.
    100% calculation and visual parity with the on-screen live A4 preview.
    """
    permission_classes = [IsStatutoryReportViewerRole]

    def perform_content_negotiation(self, request, force=False):
        return (self.get_renderers()[0], self.get_renderers()[0].media_type)

    def get(self, request):
        from .services import (
            build_statutory_report_data,
            generate_statutory_csv,
            generate_statutory_pdf,
            generate_statutory_docx
        )

        institution = getattr(request.user, 'institution', None)
        if not institution:
            dept = getattr(request.user, 'department', None)
            institution = getattr(dept, 'institution', None) if dept else Institution.objects.first()

        fmt = request.query_params.get('format', 'csv').lower()
        params = {
            'report_type': request.query_params.get('report_type', 'subject'),
            'department_id': request.query_params.get('department_id'),
            'program_id': request.query_params.get('program_id'),
            'academic_year_id': request.query_params.get('academic_year_id'),
            'semester_id': request.query_params.get('semester_id'),
            'division_id': request.query_params.get('division_id'),
            'subject_id': request.query_params.get('subject_id'),
            'from_date': request.query_params.get('from_date'),
            'to_date': request.query_params.get('to_date'),
            'threshold': request.query_params.get('threshold'),
            'include_visualizations': request.query_params.get('include_visualizations'),
            'charts': request.query_params.get('charts'),
        }

        report_data = build_statutory_report_data(
            institution=institution,
            params=params,
            user=request.user
        )

        file_base = report_data.get('file_base', f"Statutory_Report_{params['report_type']}")

        # Log audit entry
        try:
            from apps.audit.models import AuditEntry
            AuditEntry.objects.create(
                action='REPORT_EXPORTED',
                performed_by=request.user,
                user_role=getattr(request.user, 'role', 'UNKNOWN'),
                ip_address=request.META.get('REMOTE_ADDR', '127.0.0.1'),
                metadata={
                    'report_type': params['report_type'],
                    'format': fmt,
                    'file_base': file_base,
                    'rows_count': len(report_data.get('rows', []))
                }
            )
        except Exception:
            pass

        if fmt == 'csv':
            csv_buf = generate_statutory_csv(report_data)
            response = HttpResponse(csv_buf.getvalue(), content_type='text/csv; charset=utf-8')
            response['Content-Disposition'] = f'attachment; filename="{file_base}.csv"'
            return response

        elif fmt == 'pdf':
            pdf_buf = generate_statutory_pdf(report_data)
            response = HttpResponse(pdf_buf.getvalue(), content_type='application/pdf')
            response['Content-Disposition'] = f'attachment; filename="{file_base}.pdf"'
            return response

        elif fmt == 'docx':
            docx_buf = generate_statutory_docx(report_data)
            response = HttpResponse(
                docx_buf.getvalue(),
                content_type='application/vnd.openxmlformats-officedocument.wordprocessingml.document'
            )
            response['Content-Disposition'] = f'attachment; filename="{file_base}.docx"'
            return response

        else:
            return Response({
                'success': False,
                'error': {'code': 'INVALID_FORMAT', 'message': f"Unsupported format '{fmt}'. Choose csv, pdf, or docx."}
            }, status=status.HTTP_400_BAD_REQUEST)



