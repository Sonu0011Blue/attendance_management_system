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
        is_new_session = len(existing_records) == 0 and state.status == 'DRAFT'

        roster = []
        for s in students:
            rec = existing_records.get(s.id)
            roster.append({
                'student_id': s.id,
                'record_id': rec.id if rec else None,
                'roll_number': s.roll_number,
                'classroom_display': s.classroom_display,
                'last_4_prn': s.last_4_prn,
                'full_name': s.full_name,
                'status': rec.status if rec else ('PRESENT' if (is_new_session or state.mode == 'MODE_1_ALL_PRESENT') else 'ABSENT'),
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

        if request.user.role == 'FACULTY' and session.faculty != request.user:
            return Response({'success': False, 'error': {'code': 'PERMISSION_DENIED', 'message': 'You are not authorized to initialize attendance for this session.'}}, status=status.HTTP_403_FORBIDDEN)

        try:
            mode = request.data.get('mode', 'MODE_1_ALL_PRESENT') if isinstance(request.data, dict) else 'MODE_1_ALL_PRESENT'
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
        metrics = calculate_student_attendance(student, subject_id=int(subject_id) if subject_id else None)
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

        students = Student.objects.filter(division_id=division_id, status='ACTIVE').order_by('roll_number')
        summaries = [
            calculate_student_attendance(s, subject_id=sub_id)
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
