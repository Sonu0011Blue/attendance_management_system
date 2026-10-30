from rest_framework.views import APIView
from rest_framework.response import Response
from rest_framework import status, permissions, serializers
from drf_spectacular.utils import extend_schema, inline_serializer
from apps.timetable.models import LectureSession, LectureTopic
from apps.students.models import Student
from .models import AttendanceRecord, AttendanceSessionState
from .serializers import (
    SubmitAttendanceSerializer, AttendanceRecordDetailSerializer,
    AttendanceCalculationSerializer
)
from .services import record_roster_attendance, calculate_student_attendance, initialize_session_attendance

class SessionRosterView(APIView):
    """
    Returns the student roster for a session's division, along with any existing marks and topic logs.
    """
    permission_classes = [permissions.IsAuthenticated]

    @extend_schema(
        responses={
            200: inline_serializer(
                name='SessionRosterResponse',
                fields={
                    'success': serializers.BooleanField(),
                    'session': serializers.DictField(),
                    'total_students': serializers.IntegerField(),
                    'roster': serializers.ListField(child=serializers.DictField())
                }
            )
        }
    )
    def get(self, request, session_id):
        try:
            session = LectureSession.objects.select_related(
                'division', 'subject', 'faculty', 'room'
            ).get(id=session_id)
        except LectureSession.DoesNotExist:
            return Response({'success': False, 'error': {'code': 'NOT_FOUND', 'message': 'Lecture session not found.'}}, status=status.HTTP_404_NOT_FOUND)

        if request.user.role != 'PLATFORM_ADMIN' and session.institution_id and request.user.institution_id and session.institution_id != request.user.institution_id:
            return Response({'success': False, 'error': {'code': 'PERMISSION_DENIED', 'message': 'You do not belong to this institution.'}}, status=status.HTTP_403_FORBIDDEN)

        # Faculty can view their assigned sessions; HOD/Admin can view all
        if request.user.role == 'FACULTY' and session.faculty != request.user:
            return Response({'success': False, 'error': {'code': 'PERMISSION_DENIED', 'message': 'You are not assigned to this session.'}}, status=status.HTTP_403_FORBIDDEN)

        state, _ = AttendanceSessionState.objects.get_or_create(session=session)
        students_qs = Student.objects.filter(division=session.division, status='ACTIVE')
        if getattr(session, 'batch', None) and session.batch.strip():
            students_qs = students_qs.filter(batch=session.batch.strip())
        students = students_qs.order_by('roll_number')

        existing_records = {
            r.student_id: r
            for r in AttendanceRecord.objects.filter(session=session)
        }
        # Resolve institution default attendance policy (RULE-ATT-001)
        inst = getattr(session, 'institution', None)
        if not inst and hasattr(session, 'division') and hasattr(session.division, 'department'):
            inst = getattr(session.division.department, 'institution', None)
        if not inst:
            from apps.institutions.models import Institution
            inst = Institution.objects.first()
        policy = getattr(inst, 'default_attendance_status', 'PRESENT') if inst else 'PRESENT'

        is_new_session = len(existing_records) == 0 and state.status == 'DRAFT'

        roster = []
        for s in students:
            rec = existing_records.get(s.id)
            if rec:
                stud_status = rec.status
            elif policy == 'ABSENT' or state.mode == 'MODE_2_ALL_ABSENT':
                stud_status = 'ABSENT'
            elif policy == 'UNMARKED':
                stud_status = 'UNMARKED'
            else:
                stud_status = 'PRESENT'

            roster.append({
                'student_id': s.id,
                'record_id': rec.id if rec else None,
                'roll_number': s.roll_number,
                'classroom_display': s.classroom_display,
                'last_4_prn': s.last_4_prn,
                'full_name': s.full_name,
                'status': stud_status,
                'is_recorded': rec is not None
            })

        topic_data = {}
        if hasattr(session, 'topic_log'):
            topic_data = {
                'structured_topic': session.topic_log.structured_topic,
                'free_text_notes': session.topic_log.free_text_notes,
            }

        return Response({
            'success': True,
            'session': {
                'id': session.id,
                'session_date': session.session_date,
                'start_time': session.start_time.strftime('%H:%M'),
                'end_time': session.end_time.strftime('%H:%M'),
                'subject_code': session.subject.code,
                'subject_name': session.subject.name,
                'division_name': session.division.name,
                'faculty_name': session.faculty.full_name,
                'room_name': session.room.name,
                'session_type': session.session_type,
                'status': session.status,
                'state': state.status,
                'mode': state.mode,
                'default_attendance_policy': policy,
                'is_new': is_new_session,
                'recorded_count': len(existing_records),
                'enrolled_count': len(roster),
                'topic': topic_data
            },
            'total_students': len(roster),
            'roster': roster
        })

class InitializeSessionAttendanceView(APIView):
    """
    Idempotently initializes default PRESENT attendance records for all enrolled students in a new session.
    """
    permission_classes = [permissions.IsAuthenticated]

    @extend_schema(responses={200: dict, 400: dict, 403: dict, 404: dict})
    def post(self, request, session_id):
        try:
            session = LectureSession.objects.select_related('division', 'faculty').get(id=session_id)
        except LectureSession.DoesNotExist:
            return Response({'success': False, 'error': {'code': 'NOT_FOUND', 'message': 'Lecture session not found.'}}, status=status.HTTP_404_NOT_FOUND)

        if request.user.role != 'PLATFORM_ADMIN' and session.institution_id and request.user.institution_id and session.institution_id != request.user.institution_id:
            return Response({'success': False, 'error': {'code': 'PERMISSION_DENIED', 'message': 'You do not belong to this institution.'}}, status=status.HTTP_403_FORBIDDEN)

        if request.user.role == 'FACULTY' and session.faculty != request.user:
            return Response({'success': False, 'error': {'code': 'PERMISSION_DENIED', 'message': 'You are not authorized to initialize attendance for this session.'}}, status=status.HTTP_403_FORBIDDEN)

        try:
            mode = request.data.get('mode', None) if isinstance(request.data, dict) else None
            res = initialize_session_attendance(session=session, user=request.user, mode=mode)
            return Response({'success': True, 'data': res}, status=status.HTTP_200_OK)
        except ValueError as e:
            return Response({'success': False, 'error': {'code': 'INITIALIZATION_FAILED', 'message': str(e)}}, status=status.HTTP_400_BAD_REQUEST)

class SubmitSessionAttendanceView(APIView):
    permission_classes = [permissions.IsAuthenticated]

    @extend_schema(request=SubmitAttendanceSerializer, responses={200: dict, 400: dict})
    def post(self, request, session_id):
        try:
            session = LectureSession.objects.select_related('division', 'faculty').get(id=session_id)
        except LectureSession.DoesNotExist:
            return Response({'success': False, 'error': {'code': 'NOT_FOUND', 'message': 'Lecture session not found.'}}, status=status.HTTP_404_NOT_FOUND)

        if request.user.role != 'PLATFORM_ADMIN' and session.institution_id and request.user.institution_id and session.institution_id != request.user.institution_id:
            return Response({'success': False, 'error': {'code': 'PERMISSION_DENIED', 'message': 'You do not belong to this institution.'}}, status=status.HTTP_403_FORBIDDEN)

        if request.user.role == 'FACULTY' and session.faculty != request.user:
            return Response({'success': False, 'error': {'code': 'PERMISSION_DENIED', 'message': 'You are not authorized to mark attendance for this session.'}}, status=status.HTTP_403_FORBIDDEN)

        serializer = SubmitAttendanceSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        data = serializer.validated_data

        # Update topic log if provided
        structured_topic = data.get('structured_topic', '').strip()
        free_text = data.get('free_text_notes', '').strip()
        if structured_topic or free_text:
            LectureTopic.objects.update_or_create(
                session=session,
                defaults={
                    'structured_topic': structured_topic,
                    'free_text_notes': free_text
                }
            )

        try:
            client_ip = request.META.get('REMOTE_ADDR', '')
            res = record_roster_attendance(
                session=session,
                records_data=data['records'],
                user=request.user,
                mode=data.get('mode', 'MODE_1_ALL_PRESENT'),
                finalize=data.get('finalize', False),
                client_ip=client_ip
            )
            if not res.get('success'):
                return Response({
                    'success': False,
                    'error': {
                        'code': res.get('code', 'INCOMPLETE_RECORDS'),
                        'message': res.get('message', f"Cannot finalize session: {res.get('unmarked_count', 0)} student(s) remain unmarked. Mark each student Present or Absent before submitting."),
                        'unmarked_count': res.get('unmarked_count', 0),
                        'recorded_count': res.get('recorded_count', 0)
                    }
                }, status=status.HTTP_400_BAD_REQUEST)
            return Response(res, status=status.HTTP_200_OK)
        except ValueError as ve:
            return Response({
                'success': False,
                'error': {'code': 'VALIDATION_ERROR', 'message': str(ve)}
            }, status=status.HTTP_400_BAD_REQUEST)


class SessionReconcileView(APIView):
    """
    Fail-Safe Attendance Submission Reconciliation Endpoint (RELIAB-ATT-01).

    Allows clients to reconcile the durable backend state of a session after an uncertain
    network outcome, socket disconnect, or gateway timeout, without creating duplicate submissions.
    """
    permission_classes = [permissions.IsAuthenticated]

    @extend_schema(
        summary="Reconcile Session Attendance Submission State",
        description="Inspects the authoritative backend state of a session to confirm whether attendance was committed.",
        responses={200: dict, 404: dict}
    )
    def get(self, request, session_id):
        try:
            session = LectureSession.objects.select_related('division', 'faculty').get(id=session_id)
        except LectureSession.DoesNotExist:
            return Response({'success': False, 'error': {'code': 'NOT_FOUND', 'message': 'Lecture session not found.'}}, status=status.HTTP_404_NOT_FOUND)

        if request.user.role != 'PLATFORM_ADMIN' and session.institution_id and request.user.institution_id and session.institution_id != request.user.institution_id:
            return Response({'success': False, 'error': {'code': 'PERMISSION_DENIED', 'message': 'You do not belong to this institution.'}}, status=status.HTTP_403_FORBIDDEN)

        if request.user.role == 'FACULTY' and session.faculty != request.user:
            return Response({'success': False, 'error': {'code': 'PERMISSION_DENIED', 'message': 'You are not authorized to inspect this session.'}}, status=status.HTTP_403_FORBIDDEN)

        state = AttendanceSessionState.objects.filter(session=session).first()
        records_qs = AttendanceRecord.objects.filter(session=session)
        total_recorded = records_qs.count()
        present_count = records_qs.filter(status='PRESENT').count()
        absent_count = records_qs.filter(status='ABSENT').count()

        students_qs = Student.objects.filter(division=session.division, status='ACTIVE')
        if getattr(session, 'batch', None) and session.batch.strip():
            students_qs = students_qs.filter(batch=session.batch.strip())
        total_students = students_qs.count()

        status_str = state.status if state else ('CONDUCTED' if session.status == 'CONDUCTED' else 'DRAFT')
        is_finalized = (status_str == 'FINALIZED' or session.status == 'CONDUCTED')

        return Response({
            'success': True,
            'session_id': session.id,
            'status': status_str,
            'is_finalized': is_finalized,
            'mode': state.mode if state else 'MODE_1_ALL_PRESENT',
            'total_students': total_students,
            'recorded_count': total_recorded,
            'present_count': present_count,
            'absent_count': absent_count,
            'unmarked_count': max(0, total_students - total_recorded),
            'last_updated_at': (state.updated_at if state else session.updated_at).isoformat(),
            'finalized_at': (state.finalized_at.isoformat() if state and state.finalized_at else None),
        }, status=status.HTTP_200_OK)


from apps.reports.views import check_and_get_division_for_user

class StudentAttendanceMetricView(APIView):
    permission_classes = [permissions.IsAuthenticated]

    @extend_schema(responses={200: AttendanceCalculationSerializer})
    def get(self, request, student_id):
        try:
            student = Student.objects.select_related('division__semester__program').get(id=student_id)
        except Student.DoesNotExist:
            return Response({'success': False, 'error': {'code': 'NOT_FOUND', 'message': 'Student not found.'}}, status=status.HTTP_404_NOT_FOUND)

        # Faculty boundary check: faculty can only view metrics of students in divisions they teach
        user = request.user
        if getattr(user, 'role', None) == 'FACULTY':
            if not student.division_id:
                return Response({'success': False, 'error': {'code': 'PERMISSION_DENIED', 'message': 'Student has no division assigned.'}}, status=status.HTTP_403_FORBIDDEN)
            _, err_code = check_and_get_division_for_user(user, student.division_id)
            if err_code:
                return Response({'success': False, 'error': {'code': 'PERMISSION_DENIED', 'message': 'You are not authorized to view attendance metrics for this student.'}}, status=status.HTTP_403_FORBIDDEN)
        elif getattr(user, 'role', None) == 'HOD' and getattr(user, 'department_id', None):
            # HOD can only view students within their academic department
            student_dept_id = getattr(getattr(getattr(student.division, 'semester', None), 'program', None), 'department_id', None)
            if student_dept_id and student_dept_id != user.department_id:
                return Response({'success': False, 'error': {'code': 'PERMISSION_DENIED', 'message': 'You are not authorized to view attendance metrics for students in another department.'}}, status=status.HTTP_403_FORBIDDEN)

        subject_id = request.query_params.get('subject_id')
        threshold = request.query_params.get('threshold')
        th_val = float(threshold) if threshold else None
        metrics = calculate_student_attendance(student, subject_id=int(subject_id) if subject_id else None, threshold=th_val)
        return Response({'success': True, 'metrics': metrics})

from apps.common.throttling import HeavyAggregationThrottle

class DivisionAttendanceSummaryView(APIView):
    permission_classes = [permissions.IsAuthenticated]
    throttle_classes = [HeavyAggregationThrottle]

    @extend_schema(
        responses={
            200: inline_serializer(
                name='DivisionAttendanceSummaryResponse',
                fields={
                    'success': serializers.BooleanField(),
                    'division_id': serializers.IntegerField(),
                    'subject_id': serializers.IntegerField(allow_null=True),
                    'total_students': serializers.IntegerField(),
                    'deficient_students_count': serializers.IntegerField(),
                    'students': serializers.ListField(child=serializers.DictField())
                }
            )
        }
    )
    def get(self, request, division_id):
        # RBAC division boundary validation (NEW-01)
        division, err_code = check_and_get_division_for_user(request.user, division_id)
        if err_code == 'NOT_FOUND':
            return Response({'success': False, 'error': {'code': 'NOT_FOUND', 'message': 'Division not found.'}}, status=status.HTTP_404_NOT_FOUND)
        if err_code == 'PERMISSION_DENIED':
            return Response({'success': False, 'error': {'code': 'PERMISSION_DENIED', 'message': 'You are not authorized to view attendance summary for this division.'}}, status=status.HTTP_403_FORBIDDEN)

        # Departmental boundary validation for HODs
        user = request.user
        if getattr(user, 'role', None) == 'HOD' and getattr(user, 'department_id', None):
            div_dept_id = getattr(getattr(division.semester, 'program', None), 'department_id', None)
            if div_dept_id and div_dept_id != user.department_id:
                return Response({'success': False, 'error': {'code': 'PERMISSION_DENIED', 'message': 'You are not authorized to view attendance summary for another department.'}}, status=status.HTTP_403_FORBIDDEN)

        subject_id = request.query_params.get('subject_id')
        sub_id = int(subject_id) if subject_id else None
        threshold = request.query_params.get('threshold')
        th_val = float(threshold) if threshold else None
        if th_val is None:
            dept = getattr(getattr(division, 'semester', None), 'program', None)
            inst = getattr(dept, 'department', None)
            inst_obj = getattr(inst, 'institution', None) if inst else None
            if inst_obj and getattr(inst_obj, 'statutory_attendance_threshold', None) is not None:
                th_val = float(inst_obj.statutory_attendance_threshold)

        students = Student.objects.filter(division_id=division_id, status='ACTIVE').order_by('roll_number')
        summaries = [
            calculate_student_attendance(s, subject_id=sub_id, threshold=th_val)
            for s in students
        ]
        deficient_count = sum(1 for m in summaries if m['is_deficient'])

        return Response({
            'success': True,
            'division_id': division_id,
            'subject_id': sub_id,
            'total_students': len(summaries),
            'deficient_students_count': deficient_count,
            'students': summaries
        })


from datetime import date, timedelta
from django.utils import timezone
from django.db.models import Count, Q
from django.core.paginator import Paginator, EmptyPage, PageNotAnInteger
from apps.institutions.middleware import get_current_institution
from apps.academics.models import AcademicYear, Semester, Subject, Division

class AttendanceHistoryOptionsView(APIView):
    """
    Returns available filter choices (academic years, semesters, subjects, divisions,
    date presets, completion levels, sort options) strictly scoped to the user's
    institution, department, and role. Never leaks cross-institution data.
    """
    permission_classes = [permissions.IsAuthenticated]

    def get(self, request):
        user = request.user
        role = getattr(user, 'role', 'FACULTY')

        inst = getattr(user, 'institution', None)
        if not inst:
            inst = get_current_institution(request)
        if not inst and hasattr(user, 'department') and user.department:
            inst = getattr(user.department, 'institution', None)

        base_qs = LectureSession.objects.all()
        if inst and role != 'PLATFORM_ADMIN':
            base_qs = base_qs.filter(
                Q(institution=inst) | Q(division__semester__program__department__institution=inst)
            )

        if role == 'FACULTY':
            base_qs = base_qs.filter(faculty=user)
        elif role == 'HOD' and getattr(user, 'department_id', None):
            base_qs = base_qs.filter(division__semester__program__department_id=user.department_id)

        # Subjects
        sub_ids = list(base_qs.values_list('subject_id', flat=True).distinct())
        subjects_qs = Subject.objects.filter(id__in=sub_ids)
        if not subjects_qs.exists() and inst:
            subjects_qs = Subject.objects.filter(institution=inst)
            if hasattr(user, 'department') and user.department:
                subjects_qs = subjects_qs.filter(department=user.department)
        subjects = list(subjects_qs.values('id', 'code', 'name', 'subject_type').order_by('code'))

        # Divisions
        div_ids = list(base_qs.values_list('division_id', flat=True).distinct())
        divisions_qs = Division.objects.filter(id__in=div_ids)
        if not divisions_qs.exists() and inst:
            divisions_qs = Division.objects.filter(semester__academic_year__institution=inst)
        divisions = list(divisions_qs.values('id', 'name', 'semester_id').order_by('name'))

        # Semesters
        sem_ids = list(divisions_qs.values_list('semester_id', flat=True).distinct())
        semesters_raw = Semester.objects.filter(id__in=sem_ids)
        if not semesters_raw.exists() and inst:
            semesters_raw = Semester.objects.filter(academic_year__institution=inst)
        semesters = [
            {
                'id': s.id,
                'semester_number': s.semester_number,
                'term_type': s.term_type,
                'academic_year_id': s.academic_year_id,
                'name': f"Semester {s.semester_number} ({s.get_term_type_display()})"
            }
            for s in semesters_raw.order_by('semester_number')
        ]

        # Academic Years
        ay_ids = list(semesters_raw.values_list('academic_year_id', flat=True).distinct())
        ays_qs = AcademicYear.objects.filter(id__in=ay_ids)
        if not ays_qs.exists() and inst:
            ays_qs = AcademicYear.objects.filter(institution=inst)
        ays = list(ays_qs.values('id', 'name', 'is_current').order_by('-name'))

        return Response({
            'success': True,
            'filter_options': {
                'academic_years': ays,
                'semesters': semesters,
                'subjects': subjects,
                'divisions': divisions,
                'date_presets': [
                    {'key': 'all', 'label': 'All Dates'},
                    {'key': 'today', 'label': 'Today'},
                    {'key': 'last_7_days', 'label': 'Last 7 Days'},
                    {'key': 'last_30_days', 'label': 'Last 30 Days'},
                    {'key': 'this_month', 'label': 'This Month'},
                    {'key': 'custom', 'label': 'Custom Range'},
                ],
                'completion_options': [
                    {'key': 'all', 'label': 'All Completion Levels'},
                    {'key': 'complete', 'label': 'Complete (0 unmarked)'},
                    {'key': 'partial', 'label': 'Partially Marked'},
                    {'key': 'unmarked', 'label': 'Unmarked (0 marks)'},
                ],
                'sort_options': [
                    {'key': 'newest', 'label': 'Newest First'},
                    {'key': 'oldest', 'label': 'Oldest First'},
                    {'key': 'subject_asc', 'label': 'Subject Code (A–Z)'},
                    {'key': 'subject_desc', 'label': 'Subject Code (Z–A)'},
                    {'key': 'turnout_desc', 'label': 'Turnout (High to Low)'},
                    {'key': 'turnout_asc', 'label': 'Turnout (Low to High)'},
                ],
            }
        })


class AttendanceHistoryView(APIView):
    """
    Authoritative Attendance History and Operational Lectures Archive endpoint.
    Returns dynamically calculated metrics, lifecycle counts, and paginated
    sessions filtered by role, institution, status, date range, subject, division,
    academic year, semester, completion level, sorting, and search query.
    Enforces strict RBAC and multi-tenancy isolation.
    """
    permission_classes = [permissions.IsAuthenticated]

    @extend_schema(
        responses={
            200: inline_serializer(
                name='AttendanceHistoryResponse',
                fields={
                    'success': serializers.BooleanField(),
                    'stats': serializers.DictField(),
                    'available_filters': serializers.DictField(),
                    'pagination': serializers.DictField(),
                    'results': serializers.ListField(child=serializers.DictField()),
                }
            )
        }
    )
    def get(self, request):
        user = request.user
        role = getattr(user, 'role', 'FACULTY')

        # Multi-tenancy institution scoping
        inst = getattr(user, 'institution', None)
        if not inst:
            inst = get_current_institution(request)
        if not inst and hasattr(user, 'department') and user.department:
            inst = getattr(user.department, 'institution', None)

        base_qs = LectureSession.objects.all().select_related(
            'division',
            'division__semester',
            'division__semester__academic_year',
            'subject',
            'faculty',
            'room',
            'lifecycle_state',
            'topic_log'
        )

        # Institutional isolation (except cross-institutional platform admin)
        if inst and role != 'PLATFORM_ADMIN':
            base_qs = base_qs.filter(
                Q(institution=inst) | Q(division__semester__program__department__institution=inst)
            )

        # Role-based scoping
        if role == 'FACULTY':
            base_qs = base_qs.filter(faculty=user)
        elif role == 'HOD' and getattr(user, 'department_id', None):
            base_qs = base_qs.filter(division__semester__program__department_id=user.department_id)

        # Optional faculty_id filter for HOD / Admin / Principal
        faculty_filter = request.query_params.get('faculty_id')
        if faculty_filter and role in ['HOD', 'ADMIN', 'PRINCIPAL', 'INSTITUTE_OFFICE', 'PLATFORM_ADMIN']:
            try:
                base_qs = base_qs.filter(faculty_id=int(faculty_filter))
            except ValueError:
                pass

        active_qs = base_qs.exclude(status='CANCELLED')

        # Active student counts per division and per batch
        total_div_students = dict(
            Student.objects.filter(status='ACTIVE')
            .values('division_id')
            .annotate(cnt=Count('id'))
            .values_list('division_id', 'cnt')
        )
        batch_students = {
            (row[0], row[1]): row[2]
            for row in Student.objects.filter(status='ACTIVE')
            .exclude(batch='')
            .values('division_id', 'batch')
            .annotate(cnt=Count('id'))
            .values_list('division_id', 'batch', 'cnt')
        }

        # Build available filter options strictly within authorized scope
        sub_ids = list(base_qs.values_list('subject_id', flat=True).distinct())
        subjects_qs = Subject.objects.filter(id__in=sub_ids)
        if not subjects_qs.exists() and inst:
            subjects_qs = Subject.objects.filter(institution=inst)
            if hasattr(user, 'department') and user.department:
                subjects_qs = subjects_qs.filter(department=user.department)
        avail_subjects = list(subjects_qs.values('id', 'code', 'name', 'subject_type').order_by('code'))

        div_ids = list(base_qs.values_list('division_id', flat=True).distinct())
        divisions_qs = Division.objects.filter(id__in=div_ids)
        if not divisions_qs.exists() and inst:
            divisions_qs = Division.objects.filter(semester__academic_year__institution=inst)
        avail_divisions = list(divisions_qs.values('id', 'name', 'semester_id').order_by('name'))

        sem_ids = list(divisions_qs.values_list('semester_id', flat=True).distinct())
        semesters_raw = Semester.objects.filter(id__in=sem_ids)
        if not semesters_raw.exists() and inst:
            semesters_raw = Semester.objects.filter(academic_year__institution=inst)
        avail_semesters = [
            {
                'id': s.id,
                'semester_number': s.semester_number,
                'term_type': s.term_type,
                'academic_year_id': s.academic_year_id,
                'name': f"Semester {s.semester_number} ({s.get_term_type_display()})"
            }
            for s in semesters_raw.order_by('semester_number')
        ]

        ay_ids = list(semesters_raw.values_list('academic_year_id', flat=True).distinct())
        ays_qs = AcademicYear.objects.filter(id__in=ay_ids)
        if not ays_qs.exists() and inst:
            ays_qs = AcademicYear.objects.filter(institution=inst)
        avail_ays = list(ays_qs.values('id', 'name', 'is_current').order_by('-name'))

        available_filters = {
            'academic_years': avail_ays,
            'semesters': avail_semesters,
            'subjects': avail_subjects,
            'divisions': avail_divisions,
            'date_presets': [
                {'key': 'all', 'label': 'All Dates'},
                {'key': 'today', 'label': 'Today'},
                {'key': 'last_7_days', 'label': 'Last 7 Days'},
                {'key': 'last_30_days', 'label': 'Last 30 Days'},
                {'key': 'this_month', 'label': 'This Month'},
                {'key': 'custom', 'label': 'Custom Range'},
            ],
            'completion_options': [
                {'key': 'all', 'label': 'All Completion Levels'},
                {'key': 'complete', 'label': 'Complete (0 unmarked)'},
                {'key': 'partial', 'label': 'Partially Marked'},
                {'key': 'unmarked', 'label': 'Unmarked (0 marks)'},
            ],
            'sort_options': [
                {'key': 'newest', 'label': 'Newest First'},
                {'key': 'oldest', 'label': 'Oldest First'},
                {'key': 'subject_asc', 'label': 'Subject Code (A–Z)'},
                {'key': 'subject_desc', 'label': 'Subject Code (Z–A)'},
                {'key': 'turnout_desc', 'label': 'Turnout (High to Low)'},
                {'key': 'turnout_asc', 'label': 'Turnout (Low to High)'},
            ],
        }

        # -------------------------------------------------------------------------
        # Apply contextual filters: Date range, AY, Semester, Subject, Division,
        # Attendance Completion, and Free-Text Search.
        # -------------------------------------------------------------------------
        context_qs = active_qs

        # Date range / preset
        date_preset = request.query_params.get('date_preset', '').strip().lower()
        date_from_str = request.query_params.get('date_from', '').strip()
        date_to_str = request.query_params.get('date_to', '').strip()
        today = timezone.localdate()

        if date_preset == 'today':
            context_qs = context_qs.filter(session_date=today)
        elif date_preset == 'last_7_days':
            context_qs = context_qs.filter(session_date__gte=today - timedelta(days=7), session_date__lte=today)
        elif date_preset == 'last_30_days':
            context_qs = context_qs.filter(session_date__gte=today - timedelta(days=30), session_date__lte=today)
        elif date_preset == 'this_month':
            first_day = today.replace(day=1)
            next_m = (first_day + timedelta(days=32)).replace(day=1)
            last_day = next_m - timedelta(days=1)
            context_qs = context_qs.filter(session_date__gte=first_day, session_date__lte=last_day)
        elif date_preset == 'custom' or date_from_str or date_to_str:
            parsed_from = None
            parsed_to = None
            if date_from_str:
                try:
                    parsed_from = date.fromisoformat(date_from_str)
                except (ValueError, TypeError):
                    pass
            if date_to_str:
                try:
                    parsed_to = date.fromisoformat(date_to_str)
                except (ValueError, TypeError):
                    pass
            if parsed_from and parsed_to and parsed_from > parsed_to:
                parsed_from, parsed_to = parsed_to, parsed_from
            if parsed_from:
                context_qs = context_qs.filter(session_date__gte=parsed_from)
            if parsed_to:
                context_qs = context_qs.filter(session_date__lte=parsed_to)

        # Academic Year
        ay_param = request.query_params.get('academic_year', '').strip()
        if ay_param and ay_param.lower() != 'all':
            try:
                context_qs = context_qs.filter(division__semester__academic_year_id=int(ay_param))
            except ValueError:
                context_qs = context_qs.filter(division__semester__academic_year__name__iexact=ay_param)

        # Semester
        sem_param = request.query_params.get('semester', '').strip()
        if sem_param and sem_param.lower() != 'all':
            try:
                context_qs = context_qs.filter(division__semester_id=int(sem_param))
            except ValueError:
                context_qs = context_qs.filter(
                    Q(division__semester__term_type__iexact=sem_param) |
                    Q(division__semester__semester_number__iexact=sem_param)
                )

        # Subject
        sub_param = request.query_params.get('subject', '').strip()
        if sub_param and sub_param.lower() != 'all':
            try:
                context_qs = context_qs.filter(subject_id=int(sub_param))
            except ValueError:
                context_qs = context_qs.filter(
                    Q(subject__code__iexact=sub_param) | Q(subject__name__icontains=sub_param)
                )

        # Division
        div_param = request.query_params.get('division', '').strip()
        if div_param and div_param.lower() != 'all':
            try:
                context_qs = context_qs.filter(division_id=int(div_param))
            except ValueError:
                context_qs = context_qs.filter(division__name__icontains=div_param)

        # Search
        search_q = request.query_params.get('search', '').strip()
        if search_q:
            context_qs = context_qs.filter(
                Q(subject__name__icontains=search_q) |
                Q(subject__code__icontains=search_q) |
                Q(division__name__icontains=search_q) |
                Q(room__name__icontains=search_q) |
                Q(topic_log__structured_topic__icontains=search_q) |
                Q(topic_log__free_text_notes__icontains=search_q)
            )

        # Attendance Completion
        completion_param = request.query_params.get('completion', 'all').strip().lower()
        if completion_param in ['complete', 'partial', 'unmarked']:
            eval_qs = context_qs.annotate(
                total_eval_marked=Count('attendance_records', distinct=True)
            ).select_related('lifecycle_state')
            matching_ids = []
            for s_eval in eval_qs:
                enrolled = (
                    batch_students.get((s_eval.division_id, s_eval.batch.strip()), total_div_students.get(s_eval.division_id, 0))
                    if (s_eval.batch and s_eval.batch.strip())
                    else total_div_students.get(s_eval.division_id, 0)
                )
                raw_st = (
                    s_eval.lifecycle_state.status
                    if hasattr(s_eval, 'lifecycle_state') and s_eval.lifecycle_state
                    else 'DRAFT'
                )
                if raw_st == 'FINALIZED' or (enrolled > 0 and s_eval.total_eval_marked >= enrolled):
                    comp = 'complete'
                elif s_eval.total_eval_marked == 0:
                    comp = 'unmarked'
                else:
                    comp = 'partial'
                if comp == completion_param:
                    matching_ids.append(s_eval.id)
            context_qs = context_qs.filter(id__in=matching_ids)

        # -------------------------------------------------------------------------
        # Contextual Statistics & Status Tab Counts
        # (Status tabs reflect the intersection of all filters except status itself)
        # -------------------------------------------------------------------------
        total_sessions_count = context_qs.count()

        finalized_count = context_qs.filter(lifecycle_state__status='FINALIZED').count()
        reviewed_count = context_qs.filter(lifecycle_state__status='REVIEWED').count()
        incomplete_count = context_qs.filter(lifecycle_state__status='INCOMPLETE_RECORDS').count()
        draft_count = context_qs.filter(
            Q(lifecycle_state__status='DRAFT') | Q(lifecycle_state__isnull=True)
        ).count()

        concluded_count = context_qs.filter(
            Q(status='CONDUCTED') | Q(lifecycle_state__status__in=['FINALIZED', 'REVIEWED'])
        ).count()

        # Turnout across context-filtered sessions
        rec_agg = AttendanceRecord.objects.filter(session__in=context_qs).aggregate(
            total_present=Count('id', filter=Q(status='PRESENT')),
            total_records=Count('id')
        )
        total_present_marks = rec_agg['total_present'] or 0
        total_recorded_marks = rec_agg['total_records'] or 0
        gross_turnout = (
            round((total_present_marks / total_recorded_marks) * 100, 1)
            if total_recorded_marks > 0
            else 0.0
        )

        recorded_sessions_count = (
            context_qs.filter(attendance_records__isnull=False).distinct().count()
        )

        finalization_rate = (
            round((finalized_count / concluded_count) * 100, 1)
            if concluded_count > 0
            else (100.0 if total_sessions_count == 0 else 0.0)
        )

        correction_window = getattr(inst, 'faculty_correction_window_hours', 24)
        statutory_thresh = float(getattr(inst, 'statutory_attendance_threshold', 80.0))
        inst_name = getattr(inst, 'name', 'Government College of Engineering, Kolhapur (Autonomous)')

        dept_name = 'General Academics'
        if hasattr(user, 'department') and user.department:
            dept_name = user.department.name
        elif inst and getattr(inst, 'active_department', None):
            dept_name = inst.active_department

        academic_term = 'Odd Semester 2026–27'
        first_session = context_qs.first() or active_qs.first()
        if first_session and hasattr(first_session.division, 'semester'):
            sem = first_session.division.semester
            ay_name = getattr(getattr(sem, 'academic_year', None), 'name', '2026-2027')
            term_type = getattr(sem, 'term_type', 'ODD').capitalize()
            academic_term = f"{term_type} Semester {ay_name}"

        # -------------------------------------------------------------------------
        # Apply Status Filter to derive results queryset
        # -------------------------------------------------------------------------
        status_filter = request.query_params.get('status', 'all').strip().lower()
        filtered_qs = context_qs

        if status_filter == 'finalized':
            filtered_qs = filtered_qs.filter(lifecycle_state__status='FINALIZED')
        elif status_filter == 'reviewed':
            filtered_qs = filtered_qs.filter(lifecycle_state__status='REVIEWED')
        elif status_filter in ['incomplete', 'incomplete_records']:
            filtered_qs = filtered_qs.filter(lifecycle_state__status='INCOMPLETE_RECORDS')
        elif status_filter == 'draft':
            filtered_qs = filtered_qs.filter(
                Q(lifecycle_state__status='DRAFT') | Q(lifecycle_state__isnull=True)
            )
        elif status_filter == 'cancelled':
            filtered_qs = base_qs.filter(status='CANCELLED')

        # Annotations for per-session present/absent/total
        annotated_qs = filtered_qs.annotate(
            present_count=Count('attendance_records', filter=Q(attendance_records__status='PRESENT'), distinct=True),
            absent_count=Count('attendance_records', filter=Q(attendance_records__status='ABSENT'), distinct=True),
            total_marked=Count('attendance_records', distinct=True),
        )

        # -------------------------------------------------------------------------
        # Sorting
        # -------------------------------------------------------------------------
        sort_by = request.query_params.get('sort_by', 'newest').strip().lower()
        if sort_by == 'oldest':
            annotated_qs = annotated_qs.order_by('session_date', 'start_time')
        elif sort_by in ['subject', 'subject_asc']:
            annotated_qs = annotated_qs.order_by('subject__code', 'subject__name', '-session_date', '-start_time')
        elif sort_by == 'subject_desc':
            annotated_qs = annotated_qs.order_by('-subject__code', '-subject__name', '-session_date', '-start_time')
        elif sort_by == 'turnout_desc':
            annotated_qs = annotated_qs.order_by('-present_count', '-session_date', '-start_time')
        elif sort_by == 'turnout_asc':
            annotated_qs = annotated_qs.order_by('present_count', 'session_date', 'start_time')
        else:
            annotated_qs = annotated_qs.order_by('-session_date', '-start_time')

        try:
            page_size = min(int(request.query_params.get('page_size', 20)), 100)
            page_num = int(request.query_params.get('page', 1))
        except (ValueError, TypeError):
            page_size = 20
            page_num = 1

        paginator = Paginator(annotated_qs, page_size)
        try:
            page_obj = paginator.page(page_num)
        except PageNotAnInteger:
            page_obj = paginator.page(1)
        except EmptyPage:
            page_obj = paginator.page(paginator.num_pages if paginator.num_pages > 0 else 1)

        results = []
        now = timezone.now()

        for s in page_obj.object_list:
            if s.batch and s.batch.strip():
                enrolled = batch_students.get(
                    (s.division_id, s.batch.strip()),
                    total_div_students.get(s.division_id, 0)
                )
            else:
                enrolled = total_div_students.get(s.division_id, 0)

            raw_state = 'DRAFT'
            if hasattr(s, 'lifecycle_state') and s.lifecycle_state:
                raw_state = s.lifecycle_state.status

            frontend_state = (
                'finalized' if raw_state == 'FINALIZED' else
                'reviewed' if raw_state == 'REVIEWED' else
                'incomplete' if raw_state == 'INCOMPLETE_RECORDS' else
                'draft'
            )

            if raw_state == 'FINALIZED':
                unmarked = 0
                total_eval = s.present_count + s.absent_count
            else:
                unmarked = max(0, enrolled - (s.present_count + s.absent_count))
                total_eval = enrolled if enrolled > 0 else (s.present_count + s.absent_count)

            pct = round((s.present_count / total_eval) * 100, 1) if total_eval > 0 else 0.0

            # Determine attendance completion category
            if raw_state == 'FINALIZED' or (enrolled > 0 and s.total_marked >= enrolled):
                completion_status = 'complete'
            elif s.total_marked == 0:
                completion_status = 'unmarked'
            else:
                completion_status = 'partial'

            is_frozen = False
            if raw_state == 'FINALIZED' and hasattr(s, 'lifecycle_state') and s.lifecycle_state.finalized_at:
                hours_since = (now - s.lifecycle_state.finalized_at).total_seconds() / 3600
                if hours_since > correction_window:
                    is_frozen = True

            class_key = 'TY-A'
            if s.division and hasattr(s.division, 'semester'):
                sem_num = getattr(s.division.semester, 'semester_number', 5)
                prefix = 'FY' if sem_num in [1, 2] else 'SY' if sem_num in [3, 4] else 'TY' if sem_num in [5, 6] else 'BT'
                div_letter = s.division.name.replace('Division', '').strip()
                class_key = f"{prefix}-{div_letter}"

            start_hr = s.start_time.hour
            period_idx = 0
            if start_hr == 9: period_idx = 0
            elif start_hr == 10: period_idx = 1
            elif start_hr == 11: period_idx = 2
            elif start_hr == 12: period_idx = 3
            elif start_hr == 14: period_idx = 4
            elif start_hr == 15: period_idx = 5

            topic_dict = None
            if hasattr(s, 'topic_log') and s.topic_log:
                topic_dict = {
                    'structured_topic': s.topic_log.structured_topic,
                    'free_text_notes': s.topic_log.free_text_notes,
                }

            results.append({
                'id': s.id,
                'session_date': str(s.session_date),
                'start_time': s.start_time.strftime('%H:%M'),
                'end_time': s.end_time.strftime('%H:%M'),
                'period': period_idx,
                'subject_id': s.subject_id,
                'subject_code': s.subject.code,
                'subject_name': s.subject.name,
                'division_id': s.division_id,
                'division_name': s.division.name,
                'class_key': class_key,
                'batch': s.batch or '',
                'room_id': s.room_id,
                'room_name': s.room.name,
                'session_type': s.session_type,
                'status': s.status,
                'lifecycle_state': frontend_state,
                'raw_state': raw_state,
                'completion_status': completion_status,
                'topic': topic_dict,
                'attendance': {
                    'present_count': s.present_count,
                    'absent_count': s.absent_count,
                    'unmarked_count': unmarked,
                    'total_enrolled': enrolled,
                    'attendance_percentage': pct,
                },
                'is_frozen': is_frozen,
                'can_edit': not is_frozen and s.status != 'CANCELLED',
            })

        return Response({
            'success': True,
            'stats': {
                'total_sessions': total_sessions_count,
                'concluded_sessions': concluded_count,
                'all_count': total_sessions_count,
                'incomplete_count': incomplete_count,
                'draft_count': draft_count,
                'reviewed_count': reviewed_count,
                'finalized_count': finalized_count,
                'gross_turnout_percentage': gross_turnout,
                'total_present_marks': total_present_marks,
                'total_recorded_marks': total_recorded_marks,
                'recorded_sessions_count': recorded_sessions_count,
                'finalization_rate': finalization_rate,
                'review_window_hours': correction_window,
                'statutory_threshold': statutory_thresh,
                'department_name': dept_name,
                'institution_name': inst_name,
                'faculty_name': getattr(user, 'full_name', ''),
                'academic_term': academic_term,
            },
            'available_filters': available_filters,
            'pagination': {
                'count': paginator.count,
                'page': page_obj.number,
                'page_size': page_size,
                'total_pages': paginator.num_pages,
            },
            'results': results,
        })
