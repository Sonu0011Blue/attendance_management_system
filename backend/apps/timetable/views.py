from rest_framework import viewsets, permissions, status, serializers
from rest_framework.decorators import action
from rest_framework.response import Response
from django.db import IntegrityError, transaction
from drf_spectacular.utils import extend_schema
from apps.common.permissions import IsAdminRole, IsHODOrAdminRole, IsFacultyOrHODOrAdminRole
from apps.common.client_ip import get_client_ip
from apps.academics.models import AcademicYear
from apps.institutions.middleware import get_current_institution
from .models import TimetableSlot, LectureSession, LectureTopic, TimetableChangeRequest, TimetableChangeRequestComment
from .serializers import (
    TimetableSlotSerializer, LectureSessionSerializer,
    CancelSessionSerializer, RescheduleSessionSerializer, LectureTopicSerializer,
    TimetableChangeRequestSerializer, TimetableChangeRequestCommentSerializer,
    SuggestSlotsQuerySerializer, ReviewTimetableChangeRequestSerializer,
    ClarifyTimetableChangeRequestSerializer, GenerateSessionsSerializer
)
from .services import (
    find_timetable_conflicts, find_slot_conflicts, cancel_lecture_session, ensure_teaching_assignment, generate_lecture_sessions,
    reschedule_lecture_session, suggest_alternative_slots,
    review_timetable_change_request, implement_timetable_change_request,
    notify_timetable_request_submitted, check_timetable_change_conflicts
)
from apps.audit.models import AuditEntry
from .concurrency import lock_session_schedule, lock_slot_schedule

SAME_START = 'This teacher or room already has a class starting at that time. Choose another time, teacher or room.'


class TimetableSlotViewSet(viewsets.ModelViewSet):
    queryset = TimetableSlot.objects.all().select_related(
        'division__semester__program__department',
        'division__semester__academic_year',
        'subject__department',
        'faculty',
        'room',
        'academic_year',
        'assignment'
    )
    serializer_class = TimetableSlotSerializer
    filterset_fields = ['division', 'subject', 'faculty', 'room', 'day_of_week', 'is_active', 'session_type']

    def get_queryset(self):
        user = getattr(self.request, 'user', None)
        qs = TimetableSlot.objects.all().select_related(
            'division__semester__program__department',
            'division__semester__academic_year',
            'subject__department',
            'faculty',
            'room',
            'academic_year',
            'assignment__department',
        )
        if user and getattr(user, 'institution', None):
            qs = qs.filter(institution=user.institution)
        elif self.request.headers.get('X-Institution-Context'):
            inst = get_current_institution(self.request)
            if inst:
                qs = qs.filter(institution=inst)

        if user and getattr(user, 'role', None) == 'FACULTY':
            qs = qs.filter(faculty=user)
        if self.action == 'list' and 'is_active' not in self.request.query_params:
            qs = qs.filter(is_active=True)  # replaced timetable versions stay in the table as history
        return qs

    def get_permissions(self):
        if self.action == 'generate_sessions':
            return [IsAdminRole()]
        if self.action in ['create', 'update', 'partial_update', 'destroy']:
            return [IsHODOrAdminRole()]
        return [permissions.IsAuthenticated()]

    def perform_create(self, serializer):
        """
        DATA-03: Concurrency protection for TimetableSlot creation.
        Acquires resource locks for faculty, room, and division before re-checking conflicts
        and inserting, preventing concurrent overlapping slot insertions even on empty schedules.
        """
        inst = get_current_institution(self.request)
        data = serializer.validated_data
        ay = data.get('academic_year')
        ay_id = ay.id if hasattr(ay, 'id') else ay
        faculty = data.get('faculty')
        faculty_id = faculty.id if hasattr(faculty, 'id') else faculty
        room = data.get('room')
        room_id = room.id if hasattr(room, 'id') else room
        division = data.get('division')
        division_id = division.id if hasattr(division, 'id') else division
        day_of_week = data.get('day_of_week')
        override = self.request.data.get('override_conflicts', False) if self.request else False

        with lock_slot_schedule(ay_id, day_of_week, faculty_id=faculty_id, room_id=room_id, division_id=division_id):
            if not override:
                conflicts = find_slot_conflicts(
                    academic_year_id=ay_id,
                    day_of_week=day_of_week,
                    start_time=data.get('start_time'),
                    end_time=data.get('end_time'),
                    faculty_id=faculty_id,
                    division_id=division_id,
                    room_id=room_id,
                    batch=data.get('batch') or '',
                )
                if conflicts:
                    raise serializers.ValidationError({
                        "non_field_errors": [c['message'] for c in conflicts],
                        "conflicts": conflicts
                    })
            try:
                with transaction.atomic():
                    slot = serializer.save(institution=inst)
                    ensure_teaching_assignment(slot)
            except IntegrityError:
                # Two classes for one teacher or room at the same start time cannot be stored, even with an override.
                raise serializers.ValidationError({"non_field_errors": [SAME_START]})
            if override:
                AuditEntry.objects.create(
                    institution=inst, actor=self.request.user, action_type='CREATE', entity_name='TimetableSlot',
                    entity_id=str(slot.id), new_values={'override_conflicts': True},
                    reason=str(self.request.data.get('override_reason') or 'Clash overridden')[:500],
                    client_ip=get_client_ip(self.request))

    @action(detail=False, methods=['post'], url_path='generate-sessions')
    def generate_sessions(self, request):
        """Creates the dated lectures teachers mark attendance on, from the weekly timetable."""
        inst = get_current_institution(request)
        serializer = GenerateSessionsSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        data = serializer.validated_data
        year = AcademicYear.objects.filter(institution=inst, is_current=True).first()
        if not year:
            raise serializers.ValidationError({'academic_year': ['No academic year is marked as current.']})
        with transaction.atomic():
            counts = generate_lecture_sessions(year, data['start_date'], data['end_date'], dry_run=data['dry_run'])
            if not data['dry_run']:
                AuditEntry.objects.create(
                    institution=inst, actor=request.user, action_type='CREATE', entity_name='LectureSession',
                    entity_id=f'{data["start_date"]}..{data["end_date"]}', new_values=counts,
                    reason='Lectures generated from the weekly timetable', client_ip=get_client_ip(request))
        return Response({'success': True, 'academic_year': year.name, **counts})

    def perform_update(self, serializer):
        """
        DATA-03: Concurrency protection for TimetableSlot update.
        """
        instance = serializer.instance
        data = serializer.validated_data
        ay = data.get('academic_year', instance.academic_year)
        ay_id = ay.id if hasattr(ay, 'id') else ay
        faculty = data.get('faculty', instance.faculty)
        faculty_id = faculty.id if hasattr(faculty, 'id') else faculty
        room = data.get('room', instance.room)
        room_id = room.id if hasattr(room, 'id') else room
        division = data.get('division', instance.division)
        division_id = division.id if hasattr(division, 'id') else division
        day_of_week = data.get('day_of_week', instance.day_of_week)
        override = self.request.data.get('override_conflicts', False) if self.request else False

        with lock_slot_schedule(ay_id, day_of_week, faculty_id=faculty_id, room_id=room_id, division_id=division_id):
            if not override:
                conflicts = find_slot_conflicts(
                    academic_year_id=ay_id,
                    day_of_week=day_of_week,
                    start_time=data.get('start_time', instance.start_time),
                    end_time=data.get('end_time', instance.end_time),
                    faculty_id=faculty_id,
                    division_id=division_id,
                    room_id=room_id,
                    exclude_slot_id=instance.id,
                    batch=data.get('batch', instance.batch) or '',
                )
                if conflicts:
                    raise serializers.ValidationError({
                        "non_field_errors": [c['message'] for c in conflicts],
                        "conflicts": conflicts
                    })
            try:
                with transaction.atomic():
                    ensure_teaching_assignment(serializer.save())
            except IntegrityError:
                raise serializers.ValidationError({"non_field_errors": [SAME_START]})

class LectureSessionViewSet(viewsets.ModelViewSet):
    http_method_names = ['get', 'post', 'delete', 'head', 'options']
    serializer_class = LectureSessionSerializer
    filterset_fields = ['division', 'subject', 'faculty', 'room', 'session_date', 'status', 'session_type']
    search_fields = ['subject__name', 'subject__code', 'faculty__full_name']

    def get_queryset(self):
        user = getattr(self.request, 'user', None)
        qs = LectureSession.objects.all().select_related(
            'division__semester__program__department',
            'division__semester__academic_year',
            'subject__department',
            'faculty',
            'room',
            'topic_log',
            'lifecycle_state',
            'assignment__department',
        )
        if user and getattr(user, 'institution', None):
            qs = qs.filter(institution=user.institution)
        elif self.request.headers.get('X-Institution-Context'):
            inst = get_current_institution(self.request)
            if inst:
                qs = qs.filter(institution=inst)

        if self.action in ['list'] and user and getattr(user, 'role', None) == 'FACULTY':
            return qs.filter(faculty=user)
        return qs

    def retrieve(self, request, *args, **kwargs):
        session = self.get_object()
        if request.user.role != 'PLATFORM_ADMIN' and session.institution_id and request.user.institution_id and session.institution_id != request.user.institution_id:
            return Response({
                'success': False,
                'error': {'code': 'PERMISSION_DENIED', 'message': 'You do not belong to this institution.'}
            }, status=status.HTTP_403_FORBIDDEN)

        if request.user.role == 'FACULTY' and session.faculty != request.user:
            return Response({
                'success': False,
                'error': {'code': 'PERMISSION_DENIED', 'message': 'You are not assigned to this session.'}
            }, status=status.HTTP_403_FORBIDDEN)
        return super().retrieve(request, *args, **kwargs)

    def get_permissions(self):
        if self.action in ['create', 'update', 'partial_update', 'destroy']:
            return [IsHODOrAdminRole()]
        return [IsFacultyOrHODOrAdminRole()]

    def destroy(self, request, *args, **kwargs):
        instance = self.get_object()

        # 1. State check: Never delete a COMPLETED, CANCELLED, or non-SCHEDULED session
        if instance.status != 'SCHEDULED':
            return Response({
                'success': False,
                'error': {
                    'code': 'SESSION_DELETE_FORBIDDEN',
                    'message': f"Cannot delete lecture session with status '{instance.status}'. Completed or cancelled sessions are preserved for statutory audit records."
                }
            }, status=status.HTTP_409_CONFLICT)

        # 2. Historical attendance check: Never delete if attendance records exist
        if instance.attendance_records.exists():
            return Response({
                'success': False,
                'error': {
                    'code': 'PROTECTED_RELATION_ERROR',
                    'message': 'Cannot delete lecture session because attendance records have already been recorded.'
                }
            }, status=status.HTTP_409_CONFLICT)

        # 3. Audit trail: record deletion of scheduled session
        from apps.audit.models import AuditEntry
        session_id = instance.id
        old_data = {
            "session_date": str(instance.session_date),
            "start_time": str(instance.start_time),
            "faculty": instance.faculty.full_name if instance.faculty else None,
            "subject": instance.subject.code if instance.subject else None,
            "division": instance.division.name if instance.division else None,
            "status": instance.status,
        }

        self.perform_destroy(instance)

        try:
            AuditEntry.objects.create(
                actor=request.user if request.user and request.user.is_authenticated else None,
                action_type='DELETE',
                entity_name='LectureSession',
                entity_id=str(session_id),
                old_values=old_data,
                new_values={},
                reason="HOD/Admin deleted pre-attendance SCHEDULED session"
            )
        except Exception:
            pass

        return Response(status=status.HTTP_204_NO_CONTENT)

    def perform_create(self, serializer):
        """
        DATA-03: Concurrency protection for LectureSession creation.
        Acquires resource-scoped locks (faculty, room, division) before checking conflicts
        and inserting, serializing concurrent writes even when the target date is initially empty.
        """
        data = serializer.validated_data
        session_date = data.get('session_date')
        faculty = data.get('faculty')
        faculty_id = faculty.id if hasattr(faculty, 'id') else faculty
        room = data.get('room')
        room_id = room.id if hasattr(room, 'id') else room
        division = data.get('division')
        division_id = division.id if hasattr(division, 'id') else division
        override = self.request.data.get('override_conflicts', False) if self.request else False

        with lock_session_schedule(session_date, faculty_id=faculty_id, room_id=room_id, division_id=division_id):
            if not override:
                conflicts = find_timetable_conflicts(
                    session_date=session_date,
                    start_time=data.get('start_time'),
                    end_time=data.get('end_time'),
                    faculty_id=faculty_id,
                    division_id=division_id,
                    room_id=room_id,
                    batch=data.get('batch') or '',
                )
                if conflicts:
                    raise serializers.ValidationError({
                        "non_field_errors": [c['message'] for c in conflicts],
                        "conflicts": conflicts
                    })
            serializer.save()

    def perform_update(self, serializer):
        """
        DATA-03: Concurrency protection for LectureSession update.
        """
        instance = serializer.instance
        data = serializer.validated_data
        session_date = data.get('session_date', instance.session_date)
        faculty = data.get('faculty', instance.faculty)
        faculty_id = faculty.id if hasattr(faculty, 'id') else faculty
        room = data.get('room', instance.room)
        room_id = room.id if hasattr(room, 'id') else room
        division = data.get('division', instance.division)
        division_id = division.id if hasattr(division, 'id') else division
        override = self.request.data.get('override_conflicts', False) if self.request else False

        with lock_session_schedule(session_date, faculty_id=faculty_id, room_id=room_id, division_id=division_id):
            if not override:
                conflicts = find_timetable_conflicts(
                    session_date=session_date,
                    start_time=data.get('start_time', instance.start_time),
                    end_time=data.get('end_time', instance.end_time),
                    faculty_id=faculty_id,
                    division_id=division_id,
                    room_id=room_id,
                    exclude_session_id=instance.id,
                    batch=data.get('batch', instance.batch) or '',
                )
                if conflicts:
                    raise serializers.ValidationError({
                        "non_field_errors": [c['message'] for c in conflicts],
                        "conflicts": conflicts
                    })
            serializer.save()

    @extend_schema(request=CancelSessionSerializer, responses={200: dict, 400: dict, 403: dict})
    @action(detail=True, methods=['post'])
    def cancel(self, request, pk=None):
        session = self.get_object()
        user = request.user

        # Faculty can cancel their own sessions; HOD/Admin can cancel any
        if user.role == 'FACULTY' and session.faculty != user:
            return Response({
                'success': False,
                'error': {'code': 'PERMISSION_DENIED', 'message': 'Faculty can only cancel their own sessions.'}
            }, status=status.HTTP_403_FORBIDDEN)

        serializer = CancelSessionSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        reason = serializer.validated_data['reason']

        cancelled_session = cancel_lecture_session(session, user, reason)
        return Response({
            'success': True,
            'message': 'Lecture session cancelled successfully.',
            'session': LectureSessionSerializer(cancelled_session).data
        })

    @extend_schema(request=RescheduleSessionSerializer, responses={200: dict, 409: dict})
    @action(detail=True, methods=['post'])
    def reschedule(self, request, pk=None):
        session = self.get_object()
        user = request.user

        if user.role == 'FACULTY' and session.faculty != user:
            return Response({
                'success': False,
                'error': {'code': 'PERMISSION_DENIED', 'message': 'Faculty can only reschedule their own sessions.'}
            }, status=status.HTTP_403_FORBIDDEN)

        serializer = RescheduleSessionSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        data = serializer.validated_data
        target_date = data['new_date']
        target_room_id = data.get('new_room_id') or session.room_id
        override = data.get('override_conflicts', False)

        with lock_session_schedule(
            target_date,
            faculty_id=session.faculty_id,
            room_id=target_room_id,
            division_id=session.division_id
        ):
            # Check for scheduling collisions under the acquired lock
            conflicts = find_timetable_conflicts(
                session_date=target_date,
                start_time=data['new_start_time'],
                end_time=data['new_end_time'],
                faculty_id=session.faculty_id,
                division_id=session.division_id,
                room_id=target_room_id,
                exclude_session_id=session.id,
                batch=session.batch,
            )

            if conflicts and not (override and (user.role in ['HOD', 'ADMIN'] or user.is_superuser)):
                return Response({
                    'success': False,
                    'error': {
                        'code': 'TIMETABLE_CONFLICT',
                        'message': 'Cannot reschedule due to scheduling collisions.',
                        'conflicts': conflicts
                    }
                }, status=status.HTTP_409_CONFLICT)

            new_session = reschedule_lecture_session(
                original_session=session,
                new_date=target_date,
                new_start_time=data['new_start_time'],
                new_end_time=data['new_end_time'],
                user=user,
                new_room_id=data.get('new_room_id'),
                reason=data.get('reason', '')
            )

            return Response({
                'success': True,
                'message': 'Lecture session rescheduled successfully.',
                'new_session': LectureSessionSerializer(new_session).data
            })

    @extend_schema(request=LectureTopicSerializer, responses={200: dict})
    @action(detail=True, methods=['post'])
    def topic(self, request, pk=None):
        session = self.get_object()
        user = request.user

        if user.role == 'FACULTY' and session.faculty != user:
            return Response({
                'success': False,
                'error': {'code': 'PERMISSION_DENIED', 'message': 'Faculty can only update topics for their own sessions.'}
            }, status=status.HTTP_403_FORBIDDEN)

        serializer = LectureTopicSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)

        topic_log, _ = LectureTopic.objects.update_or_create(
            session=session,
            defaults=serializer.validated_data
        )

        return Response({
            'success': True,
            'topic_log': LectureTopicSerializer(topic_log).data
        })


class TimetableChangeRequestViewSet(viewsets.ModelViewSet):
    queryset = TimetableChangeRequest.objects.all().select_related(
        'institution', 'department', 'academic_year', 'requester',
        'session', 'slot', 'division', 'subject',
        'current_room', 'current_faculty', 'proposed_room', 'proposed_faculty',
        'reviewed_by', 'implemented_by', 'implemented_session'
    ).prefetch_related('comments__author')
    serializer_class = TimetableChangeRequestSerializer
    permission_classes = [permissions.IsAuthenticated]

    def get_queryset(self):
        from django.db.models import Q
        user = getattr(self.request, 'user', None)
        if not user or not user.is_authenticated:
            return TimetableChangeRequest.objects.none()

        qs = TimetableChangeRequest.objects.all().select_related(
            'institution', 'department', 'academic_year', 'requester',
            'session', 'slot', 'division', 'subject',
            'current_room', 'current_faculty', 'proposed_room', 'proposed_faculty',
            'reviewed_by', 'implemented_by', 'implemented_session'
        ).prefetch_related('comments__author')

        # Institution scoping
        inst = getattr(user, 'institution', None) or get_current_institution(self.request)
        if inst and getattr(user, 'role', '') != 'PLATFORM_ADMIN':
            qs = qs.filter(institution=inst)

        role = getattr(user, 'role', '').upper()
        if role == 'FACULTY':
            qs = qs.filter(Q(requester=user) | Q(current_faculty=user) | Q(proposed_faculty=user))
        elif role == 'HOD':
            if getattr(user, 'department', None):
                qs = qs.filter(department=user.department)

        # Filters
        st = self.request.query_params.get('status')
        if st:
            qs = qs.filter(status=st)
        ct = self.request.query_params.get('change_type')
        if ct:
            qs = qs.filter(change_type=ct)
        urgency = self.request.query_params.get('urgency')
        if urgency:
            qs = qs.filter(urgency=urgency)
        dept_id = self.request.query_params.get('department')
        if dept_id:
            qs = qs.filter(department_id=dept_id)
        div_id = self.request.query_params.get('division')
        if div_id:
            qs = qs.filter(division_id=div_id)

        return qs

    def perform_create(self, serializer):
        user = self.request.user
        inst = getattr(user, 'institution', None) or get_current_institution(self.request)
        data = serializer.validated_data

        division = data.get('division')
        dept = None
        if division and getattr(division, 'semester', None) and getattr(division.semester, 'program', None):
            dept = division.semester.program.department
        elif data.get('subject') and getattr(data.get('subject'), 'department', None):
            dept = data.get('subject').department
        elif getattr(division, 'department', None):
            dept = division.department
        elif getattr(user, 'department', None):
            dept = user.department

        ay = getattr(division, 'academic_year', None)
        if not ay and division and getattr(division, 'semester', None):
            ay = division.semester.academic_year

        p_date = data.get('proposed_date')
        p_start = data.get('proposed_start_time')
        p_end = data.get('proposed_end_time')
        conflicts = []
        if p_date and p_start and p_end:
            target_fac = data.get('proposed_faculty') or data.get('current_faculty') or user
            target_room = data.get('proposed_room') or data.get('current_room')
            ses = data.get('session')
            conflicts = find_timetable_conflicts(
                session_date=p_date,
                start_time=p_start,
                end_time=p_end,
                faculty_id=target_fac.id if hasattr(target_fac, 'id') else target_fac,
                division_id=division.id if hasattr(division, 'id') else division,
                room_id=target_room.id if hasattr(target_room, 'id') else target_room,
                exclude_session_id=ses.id if ses else None,
                batch=getattr(data.get('slot') or ses, 'batch', '') or '',
            )

        client_ip = self.request.META.get('REMOTE_ADDR', '')
        instance = serializer.save(
            requester=user,
            institution=inst,
            department=dept,
            academic_year=ay,
            status='SUBMITTED'
        )
        # Compute and persist real-time collision audit based on change_type
        conflicts = check_timetable_change_conflicts(instance)
        instance.conflict_audit_data = conflicts
        instance.save(update_fields=['conflict_audit_data'])

        AuditEntry.objects.create(
            institution=inst,
            actor=user,
            action_type='REQUEST_TIMETABLE_CHANGE',
            entity_name='TimetableChangeRequest',
            entity_id=str(instance.id),
            new_values={
                'request_type': instance.request_type,
                'change_target': instance.change_target,
                'urgency': instance.urgency,
                'proposed_date': str(instance.proposed_date) if instance.proposed_date else None,
                'proposed_start_time': str(instance.proposed_start_time) if instance.proposed_start_time else None,
            },
            reason=instance.reason,
            client_ip=client_ip
        )

        notify_timetable_request_submitted(instance)

    @action(detail=False, methods=['post'], url_path='suggest-slots')
    def suggest_slots(self, request):
        ser = SuggestSlotsQuerySerializer(data=request.data)
        ser.is_valid(raise_exception=True)
        data = ser.validated_data

        session_id = data.get('session_id')
        session_obj = None
        division_id = data.get('division_id')
        faculty_id = data.get('faculty_id') or request.user.id
        subject_id = data.get('subject_id')
        session_type = data.get('session_type', 'THEORY')
        duration_minutes = data.get('duration_minutes', 60)

        if session_id:
            try:
                session_obj = LectureSession.objects.select_related('division', 'subject', 'faculty', 'room').get(id=session_id)
                division_id = division_id or session_obj.division_id
                faculty_id = faculty_id or session_obj.faculty_id
                subject_id = subject_id or session_obj.subject_id
                session_type = session_obj.session_type
                duration_minutes = session_obj.duration_minutes
            except LectureSession.DoesNotExist:
                return Response({'success': False, 'message': 'LectureSession not found'}, status=status.HTTP_404_NOT_FOUND)

        if not division_id:
            return Response({'success': False, 'message': 'division_id or session_id is required'}, status=status.HTTP_400_BAD_REQUEST)

        inst = getattr(request.user, 'institution', None) or get_current_institution(request)
        institution_id = inst.id if inst else None

        result = suggest_alternative_slots(
            division_id=division_id,
            faculty_id=faculty_id,
            subject_id=subject_id,
            session=session_obj,
            session_type=session_type,
            duration_minutes=duration_minutes,
            target_week_start=data.get('target_week_start'),
            target_date=data.get('target_date'),
            preferred_days=data.get('preferred_days'),
            preferred_room_id=data.get('preferred_room_id'),
            institution_id=institution_id,
            max_suggestions=data.get('max_suggestions', 5)
        )
        return Response(result)

    @action(detail=True, methods=['post'], url_path='review')
    def review(self, request, pk=None):
        instance = self.get_object()
        user = request.user
        role = getattr(user, 'role', '').upper()

        if role not in ['HOD', 'ADMIN', 'PRINCIPAL', 'PLATFORM_ADMIN']:
            return Response({
                'success': False,
                'message': 'Only HOD, Administrator, or Principal can review timetable change requests.'
            }, status=status.HTTP_403_FORBIDDEN)

        ser = ReviewTimetableChangeRequestSerializer(data=request.data)
        ser.is_valid(raise_exception=True)
        decision = ser.validated_data['decision']
        comments = ser.validated_data.get('comments', '')
        implement_now = ser.validated_data.get('implement_now', False)

        try:
            client_ip = request.META.get('REMOTE_ADDR', '')
            updated = review_timetable_change_request(
                instance,
                reviewer=user,
                decision=decision,
                comments=comments,
                implement_now=implement_now,
                client_ip=client_ip
            )
            return Response({
                'success': True,
                'message': f"Request successfully marked as {decision}.",
                'data': TimetableChangeRequestSerializer(updated).data
            })
        except Exception as e:
            return Response({'success': False, 'message': str(e)}, status=status.HTTP_400_BAD_REQUEST)

    @action(detail=True, methods=['post'], url_path='implement')
    def implement(self, request, pk=None):
        instance = self.get_object()
        user = request.user
        role = getattr(user, 'role', '').upper()

        if role not in ['HOD', 'ADMIN', 'PLATFORM_ADMIN', 'INSTITUTE_OFFICE']:
            return Response({
                'success': False,
                'message': 'Only authorized Timetable Administrator or HOD can implement timetable changes.'
            }, status=status.HTTP_403_FORBIDDEN)

        try:
            client_ip = request.META.get('REMOTE_ADDR', '')
            implemented = implement_timetable_change_request(instance, actor=user, client_ip=client_ip)
            return Response({
                'success': True,
                'message': "Timetable change successfully implemented in the official schedule.",
                'data': TimetableChangeRequestSerializer(implemented).data
            })
        except Exception as e:
            return Response({'success': False, 'message': str(e)}, status=status.HTTP_400_BAD_REQUEST)

    @action(detail=True, methods=['get'], url_path='conflicts')
    def conflicts(self, request, pk=None):
        instance = self.get_object()
        conflicts = check_timetable_change_conflicts(instance)
        return Response({
            'success': True,
            'change_type': instance.change_type,
            'has_conflicts': len(conflicts) > 0,
            'conflicts': conflicts
        })

    @action(detail=True, methods=['post'], url_path='withdraw')
    def withdraw(self, request, pk=None):
        instance = self.get_object()
        user = request.user

        if instance.requester != user and getattr(user, 'role', '') not in ['ADMIN', 'PLATFORM_ADMIN']:
            return Response({
                'success': False,
                'message': 'You can only withdraw your own requests.'
            }, status=status.HTTP_403_FORBIDDEN)

        if instance.status not in ['DRAFT', 'SUBMITTED', 'UNDER_REVIEW', 'MORE_INFO_REQUIRED']:
            return Response({
                'success': False,
                'message': f"Cannot withdraw request in status '{instance.status}'."
            }, status=status.HTTP_400_BAD_REQUEST)

        client_ip = request.META.get('REMOTE_ADDR', '')
        old_status = instance.status
        instance.status = 'WITHDRAWN'
        instance.save(update_fields=['status', 'updated_at'])

        AuditEntry.objects.create(
            institution=instance.institution,
            actor=user,
            action_type='WITHDRAW_TIMETABLE_CHANGE',
            entity_name='TimetableChangeRequest',
            entity_id=str(instance.id),
            old_values={'status': old_status},
            new_values={'status': 'WITHDRAWN'},
            reason=request.data.get('reason', 'Withdrawn by requester'),
            client_ip=client_ip
        )
        return Response({
            'success': True,
            'message': 'Timetable change request withdrawn successfully.',
            'data': TimetableChangeRequestSerializer(instance).data
        })

    @action(detail=True, methods=['post'], url_path='clarify')
    def clarify(self, request, pk=None):
        instance = self.get_object()
        user = request.user

        if instance.requester != user:
            return Response({
                'success': False,
                'message': 'Only the requester can respond to clarification requests.'
            }, status=status.HTTP_403_FORBIDDEN)

        if instance.status != 'MORE_INFO_REQUIRED':
            return Response({
                'success': False,
                'message': "Clarification can only be provided when status is 'MORE_INFO_REQUIRED'."
            }, status=status.HTTP_400_BAD_REQUEST)

        ser = ClarifyTimetableChangeRequestSerializer(data=request.data)
        ser.is_valid(raise_exception=True)
        response_text = ser.validated_data['response']

        instance.clarification_response = response_text
        instance.status = 'UNDER_REVIEW'
        instance.save(update_fields=['clarification_response', 'status', 'updated_at'])

        client_ip = request.META.get('REMOTE_ADDR', '')
        AuditEntry.objects.create(
            institution=instance.institution,
            actor=user,
            action_type='UPDATE',
            entity_name='TimetableChangeRequest',
            entity_id=str(instance.id),
            new_values={'clarification_response': response_text, 'status': 'UNDER_REVIEW'},
            reason="Clarification provided by faculty",
            client_ip=client_ip
        )
        notify_timetable_request_submitted(instance)
        return Response({
            'success': True,
            'message': 'Clarification provided and request resubmitted for review.',
            'data': TimetableChangeRequestSerializer(instance).data
        })

    @action(detail=True, methods=['post'], url_path='comment')
    def comment(self, request, pk=None):
        instance = self.get_object()
        user = request.user
        text = request.data.get('comment', '').strip()
        if not text:
            return Response({'success': False, 'message': 'Comment text cannot be empty.'}, status=status.HTTP_400_BAD_REQUEST)

        is_internal = request.data.get('is_internal', False) and getattr(user, 'role', '') in ['HOD', 'ADMIN', 'PRINCIPAL']

        comment_obj = TimetableChangeRequestComment.objects.create(
            request=instance,
            author=user,
            comment=text,
            is_internal=is_internal
        )
        return Response({
            'success': True,
            'comment': TimetableChangeRequestCommentSerializer(comment_obj).data
        }, status=status.HTTP_201_CREATED)


# ==============================================================================
# Collaborative Department Timetable Planning & Coordination Views
# ==============================================================================

from django.utils import timezone
from rest_framework.views import APIView
from rest_framework.exceptions import PermissionDenied, ValidationError as DRFValidationError
from .models import (
    FacultySchedulingPreference,
    DepartmentTimetableProposal,
    TimetableProposalComment
)
from .serializers import (
    FacultySchedulingPreferenceSerializer,
    DepartmentTimetableProposalSerializer,
    TimetableProposalCommentSerializer,
    ReviewRoomValidationSerializer,
    FacultyResponseSerializer
)
from .proposal_services import (
    get_department_teaching_requirements,
    detect_proposal_conflicts,
    submit_proposal_for_room_validation,
    review_room_validation,
    send_proposal_to_faculty,
    record_faculty_response,
    finalize_department_proposal,
    submit_proposal_for_institutional_review,
    publish_timetable_proposal
)


class TeachingRequirementsView(APIView):
    """
    GET /api/v1/timetable/teaching-requirements/
    Assembles syllabus teaching requirements, subject teachers, workloads, and enrollment.
    Parameters:
    - department_id (mandatory)
    - semester_id (mandatory)
    - division_id (optional)
    """
    permission_classes = [permissions.IsAuthenticated]

    def get(self, request):
        user = request.user
        dept_id_param = request.query_params.get('department_id')
        sem_id_param = request.query_params.get('semester_id')
        div_id_param = request.query_params.get('division_id')

        if not dept_id_param or not sem_id_param:
            return Response(
                {'success': False, 'message': 'department_id and semester_id query parameters are required.'},
                status=status.HTTP_400_BAD_REQUEST
            )

        try:
            dept_id = int(dept_id_param)
            sem_id = int(sem_id_param)
            div_id = int(div_id_param) if div_id_param else None
        except ValueError:
            return Response({'success': False, 'message': 'Invalid integer IDs.'}, status=status.HTTP_400_BAD_REQUEST)

        # RBAC: If user is HOD, enforce department isolation
        if getattr(user, 'role', '') == 'HOD':
            user_dept_id = getattr(user, 'department_id', None)
            if user_dept_id and user_dept_id != dept_id:
                raise PermissionDenied("HOD can only inspect teaching requirements for their assigned department.")

        try:
            reqs = get_department_teaching_requirements(
                department_id=dept_id,
                semester_id=sem_id,
                division_id=div_id
            )
            return Response({'success': True, 'data': reqs})
        except ValueError as e:
            return Response({'success': False, 'message': str(e)}, status=status.HTTP_404_NOT_FOUND)


class FacultySchedulingPreferenceViewSet(viewsets.ModelViewSet):
    """
    ViewSet for faculty scheduling preferences.
    Faculty can view and edit their own preferences; HOD can view assigned faculty preferences.
    """
    queryset = FacultySchedulingPreference.objects.all().select_related('faculty', 'academic_year')
    serializer_class = FacultySchedulingPreferenceSerializer
    permission_classes = [permissions.IsAuthenticated]

    def get_queryset(self):
        user = self.request.user
        qs = FacultySchedulingPreference.objects.all().select_related('faculty', 'academic_year')
        if getattr(user, 'role', '') == 'FACULTY':
            return qs.filter(faculty=user)
        return qs

    def perform_create(self, serializer):
        user = self.request.user
        inst = getattr(user, 'institution', None) or get_current_institution(self.request)
        serializer.save(faculty=user, institution=inst)

    @action(detail=False, methods=['get', 'post'], url_path='me')
    def my_preferences(self, request):
        user = request.user
        ay_id = request.query_params.get('academic_year_id') or request.data.get('academic_year')

        from apps.academics.models import AcademicYear
        ay = None
        if ay_id:
            ay = AcademicYear.objects.filter(id=ay_id).first()
        if not ay:
            ay = AcademicYear.objects.filter(is_current=True).first()

        if not ay:
            return Response({'success': False, 'message': 'No active academic year found.'}, status=status.HTTP_400_BAD_REQUEST)

        if request.method == 'GET':
            pref = FacultySchedulingPreference.objects.filter(faculty=user, academic_year=ay).first()
            if not pref:
                return Response({
                    'success': True,
                    'data': {
                        'faculty': user.id,
                        'faculty_name': user.full_name,
                        'academic_year': ay.id,
                        'academic_year_name': ay.name,
                        'preferred_days': [0, 1, 2, 3, 4],
                        'preferred_time_blocks': ['MORNING', 'MIDDAY'],
                        'unavailable_slots': [],
                        'lab_preferences': '',
                        'max_hours_per_day': 4,
                        'notes': '',
                    }
                })
            return Response({'success': True, 'data': FacultySchedulingPreferenceSerializer(pref).data})

        # POST / Update preferences
        pref, _ = FacultySchedulingPreference.objects.get_or_create(
            faculty=user,
            academic_year=ay,
            defaults={'institution': getattr(user, 'institution', None)}
        )
        serializer = FacultySchedulingPreferenceSerializer(pref, data=request.data, partial=True)
        serializer.is_valid(raise_exception=True)
        serializer.save()
        return Response({'success': True, 'message': 'Scheduling preferences updated successfully.', 'data': serializer.data})


class DepartmentTimetableProposalViewSet(viewsets.ModelViewSet):
    """
    Full collaborative Department Timetable Proposal workflow:
    DEPARTMENT_DRAFT -> ROOM_VALIDATION -> FACULTY_COORDINATION -> DEPARTMENT_FINALIZATION -> PUBLISHED
    """
    queryset = DepartmentTimetableProposal.objects.all().select_related(
        'department', 'academic_year', 'semester', 'division',
        'created_by', 'reviewed_by', 'published_by'
    ).prefetch_related('comments')
    serializer_class = DepartmentTimetableProposalSerializer
    filterset_fields = ['department', 'academic_year', 'semester', 'division', 'status']
    search_fields = ['title', 'department__name', 'department__code']

    def get_permissions(self):
        if self.action in ['create', 'update', 'partial_update', 'destroy']:
            return [IsHODOrAdminRole()]
        return [permissions.IsAuthenticated()]

    def get_queryset(self):
        user = self.request.user
        qs = DepartmentTimetableProposal.objects.all().select_related(
            'department', 'academic_year', 'semester', 'division',
            'created_by', 'reviewed_by', 'published_by'
        ).prefetch_related('comments')

        if not user or not user.is_authenticated:
            return qs.none()
        role = getattr(user, 'role', '')
        if role != 'PLATFORM_ADMIN':
            if not getattr(user, 'institution_id', None):
                return qs.none()
            qs = qs.filter(institution_id=user.institution_id)

        if role == 'HOD':
            user_dept_id = getattr(user, 'department_id', None)
            if not user_dept_id:
                return qs.none()
            qs = qs.filter(department_id=user_dept_id)
        elif role == 'FACULTY':
            # Faculty only see proposals where they are assigned in proposed_slots or created it
            matching_ids = [
                p.id for p in qs
                if p.created_by_id == user.id
                or any(
                    isinstance(s, dict) and s.get('faculty_id') == user.id
                    for s in (p.proposed_slots or [])
                )
            ]
            qs = qs.filter(id__in=matching_ids)

        return qs

    def perform_create(self, serializer):
        from apps.common.policy import can
        user = self.request.user
        dept = serializer.validated_data.get('department')
        if not can(user, 'create_proposal', extra={'department_id': dept.id if dept else None}):
            raise PermissionDenied("You are not authorized to create a timetable proposal for this department.")

        inst = getattr(user, 'institution', None) or get_current_institution(self.request)
        serializer.save(
            created_by=user,
            institution=inst,
            history=[{
                'action': 'CREATED_DRAFT',
                'actor': user.full_name,
                'timestamp': timezone.now().isoformat(),
                'summary': f"Created departmental timetable draft proposal: {serializer.validated_data.get('title')}"
            }]
        )

    def perform_update(self, serializer):
        from apps.common.policy import can
        user = self.request.user
        instance = self.get_object()

        if not can(user, 'edit_proposal', instance):
            raise PermissionDenied("You are not authorized to modify this timetable proposal.")

        # Only allow slot editing in DEPARTMENT_DRAFT or NEEDS_REVISION
        if instance.status not in ['DEPARTMENT_DRAFT', 'NEEDS_REVISION']:
            raise DRFValidationError(f"Cannot edit proposal slots while in status '{instance.get_status_display()}'.")

        # R7.2 / SEC-V-04: Mandatory optimistic concurrency check via If-Match header or version field
        expected_version_raw = self.request.headers.get('If-Match') or self.request.data.get('version')
        if expected_version_raw is None or str(expected_version_raw).strip() == '':
            from rest_framework.exceptions import APIException
            class PreconditionRequiredError(APIException):
                status_code = 428
                default_code = 'PRECONDITION_REQUIRED'
            raise PreconditionRequiredError({
                'error': 'PRECONDITION_REQUIRED',
                'message': 'If-Match header or version field is required for proposal updates.',
                'current_version': instance.version,
            })

        try:
            expected_version = int(str(expected_version_raw).strip().strip('"'))
        except (TypeError, ValueError):
            raise DRFValidationError("Invalid version precondition.")

        new_history = list(instance.history)
        new_history.append({
            'action': 'UPDATED_SLOTS',
            'actor': user.full_name,
            'timestamp': timezone.now().isoformat(),
            'summary': f"Updated proposed timetable slots (v{expected_version + 1})."
        })

        with transaction.atomic():
            updated_rows = DepartmentTimetableProposal.objects.filter(
                pk=instance.pk,
                version=expected_version,
            ).update(version=expected_version + 1)
            if updated_rows == 0:
                instance.refresh_from_db()
                from rest_framework.exceptions import APIException
                class StaleProposalError(APIException):
                    status_code = 409
                    default_code = 'STALE_PROPOSAL'
                raise StaleProposalError({
                    'error': 'STALE_PROPOSAL',
                    'message': f"Proposal was modified (expected version {expected_version}, current {instance.version}).",
                    'current_version': instance.version,
                })
            serializer.save(version=expected_version + 1, history=new_history)

    def perform_destroy(self, instance):
        from apps.common.policy import can
        if not can(self.request.user, 'delete_proposal', instance):
            raise PermissionDenied("You are not authorized to delete this timetable proposal.")
        if instance.status not in ['DEPARTMENT_DRAFT', 'NEEDS_REVISION']:
            raise DRFValidationError(f"Cannot delete proposal while in status '{instance.get_status_display()}'.")
        instance.delete()

    @action(detail=True, methods=['get'], url_path='detect_conflicts')
    def detect_conflicts(self, request, pk=None):
        """
        Runs comprehensive cross-department and room conflict analysis on the proposal.
        """
        proposal = self.get_object()
        report = detect_proposal_conflicts(proposal)
        return Response({'success': True, 'report': report})

    @action(detail=True, methods=['post'], url_path='submit_room_validation')
    def submit_room_validation(self, request, pk=None):
        """
        HOD submits proposal to Institute Office for room feasibility validation.
        """
        from .proposal_services import IllegalProposalTransitionError
        proposal = self.get_object()
        user = request.user
        try:
            updated = submit_proposal_for_room_validation(proposal, user)
            return Response({
                'success': True,
                'message': 'Proposal submitted to Institute Office for room feasibility validation.',
                'data': DepartmentTimetableProposalSerializer(updated).data
            })
        except IllegalProposalTransitionError as ite:
            return Response({'success': False, 'code': 'ILLEGAL_TRANSITION', 'message': str(ite)}, status=status.HTTP_409_CONFLICT)
        except PermissionDenied:
            raise
        except Exception as e:
            return Response({'success': False, 'message': str(e)}, status=status.HTTP_400_BAD_REQUEST)

    @action(detail=True, methods=['post'], url_path='validate_rooms')
    def validate_rooms(self, request, pk=None):
        """
        Institute Office reviews room feasibility: approve or request revision.
        """
        from .proposal_services import IllegalProposalTransitionError
        user = request.user
        role = getattr(user, 'role', '')
        if role not in ['INSTITUTE_OFFICE', 'ADMIN', 'PRINCIPAL', 'PLATFORM_ADMIN']:
            raise PermissionDenied("Only Institute Office and Administrators can validate room allocations.")

        proposal = self.get_object()
        ser = ReviewRoomValidationSerializer(data=request.data)
        ser.is_valid(raise_exception=True)

        is_approved = ser.validated_data['is_approved']
        comments = ser.validated_data.get('comments', '')
        issues = ser.validated_data.get('issues', [])

        try:
            updated = review_room_validation(proposal, user, is_approved, comments, issues)
            return Response({
                'success': True,
                'message': 'Room validation review recorded successfully.',
                'data': DepartmentTimetableProposalSerializer(updated).data
            })
        except IllegalProposalTransitionError as ite:
            return Response({'success': False, 'code': 'ILLEGAL_TRANSITION', 'message': str(ite)}, status=status.HTTP_409_CONFLICT)
        except PermissionDenied:
            raise
        except Exception as e:
            return Response({'success': False, 'message': str(e)}, status=status.HTTP_400_BAD_REQUEST)

    @action(detail=True, methods=['post'], url_path='send_faculty_coordination')
    def send_faculty_coordination(self, request, pk=None):
        """
        HOD sends proposed slots to assigned faculty members for feedback.
        """
        from .proposal_services import IllegalProposalTransitionError
        proposal = self.get_object()
        user = request.user
        try:
            updated = send_proposal_to_faculty(proposal, user)
            return Response({
                'success': True,
                'message': 'Proposal slots sent to subject teachers for coordination.',
                'data': DepartmentTimetableProposalSerializer(updated).data
            })
        except IllegalProposalTransitionError as ite:
            return Response({'success': False, 'code': 'ILLEGAL_TRANSITION', 'message': str(ite)}, status=status.HTTP_409_CONFLICT)
        except PermissionDenied:
            raise
        except Exception as e:
            return Response({'success': False, 'message': str(e)}, status=status.HTTP_400_BAD_REQUEST)

    @action(detail=True, methods=['post'], url_path='faculty_respond')
    def faculty_respond(self, request, pk=None):
        """
        Subject teacher responds with ACCEPTED, PREFER_ALTERNATIVE, or CONFLICT_REPORTED.
        """
        from .proposal_services import IllegalProposalTransitionError
        proposal = self.get_object()
        user = request.user
        ser = FacultyResponseSerializer(data=request.data)
        ser.is_valid(raise_exception=True)

        slot_id = ser.validated_data['slot_id']
        resp_status = ser.validated_data['status']
        comment = ser.validated_data.get('comment', '')
        preferred_slots = ser.validated_data.get('preferred_slots', [])

        try:
            updated = record_faculty_response(
                proposal,
                faculty_user=user,
                slot_id=slot_id,
                status=resp_status,
                comment=comment,
                preferred_slots=preferred_slots
            )
            return Response({
                'success': True,
                'message': f"Response '{resp_status}' recorded for slot #{slot_id}.",
                'data': DepartmentTimetableProposalSerializer(updated).data
            })
        except IllegalProposalTransitionError as ite:
            return Response({'success': False, 'code': 'ILLEGAL_TRANSITION', 'message': str(ite)}, status=status.HTTP_409_CONFLICT)
        except PermissionDenied:
            raise
        except Exception as e:
            return Response({'success': False, 'message': str(e)}, status=status.HTTP_400_BAD_REQUEST)

    @action(detail=True, methods=['post'], url_path='finalize_department')
    def finalize_department(self, request, pk=None):
        """
        HOD finalizes proposal after coordinating rooms and faculty feedback.
        """
        from .proposal_services import IllegalProposalTransitionError
        proposal = self.get_object()
        user = request.user
        try:
            updated = finalize_department_proposal(proposal, user)
            return Response({
                'success': True,
                'message': 'Departmental timetable proposal finalized successfully.',
                'data': DepartmentTimetableProposalSerializer(updated).data
            })
        except IllegalProposalTransitionError as ite:
            return Response({'success': False, 'code': 'ILLEGAL_TRANSITION', 'message': str(ite)}, status=status.HTTP_409_CONFLICT)
        except PermissionDenied:
            raise
        except Exception as e:
            return Response({'success': False, 'message': str(e)}, status=status.HTTP_400_BAD_REQUEST)

    @action(detail=True, methods=['post'], url_path='submit_institutional_review')
    def submit_institutional_review(self, request, pk=None):
        """
        HOD submits finalized departmental proposal for institutional review.
        """
        from .proposal_services import IllegalProposalTransitionError
        proposal = self.get_object()
        user = request.user
        try:
            updated = submit_proposal_for_institutional_review(proposal, user)
            return Response({
                'success': True,
                'message': 'Proposal submitted for institutional review.',
                'data': DepartmentTimetableProposalSerializer(updated).data
            })
        except IllegalProposalTransitionError as ite:
            return Response({'success': False, 'code': 'ILLEGAL_TRANSITION', 'message': str(ite)}, status=status.HTTP_409_CONFLICT)
        except PermissionDenied:
            raise
        except Exception as e:
            return Response({'success': False, 'message': str(e)}, status=status.HTTP_400_BAD_REQUEST)

    @action(detail=True, methods=['post'], url_path='publish')
    def publish(self, request, pk=None):
        """
        Atomic Publication of Approved Timetable Proposal into authoritative master timetable.
        """
        user = request.user
        role = getattr(user, 'role', '')
        if role not in ['INSTITUTE_OFFICE', 'ADMIN', 'PRINCIPAL', 'PLATFORM_ADMIN']:
            raise PermissionDenied("You do not have permission to publish authoritative timetables.")

        proposal = self.get_object()
        try:
            from .proposal_services import IllegalProposalTransitionError
            published = publish_timetable_proposal(proposal, user)
            return Response({
                'success': True,
                'message': f"Timetable '{published.title}' published successfully as authoritative schedule.",
                'data': DepartmentTimetableProposalSerializer(published).data
            })
        except IllegalProposalTransitionError as ite:
            return Response({'success': False, 'code': 'ILLEGAL_TRANSITION', 'message': str(ite)}, status=status.HTTP_409_CONFLICT)
        except PermissionDenied:
            raise
        except Exception as e:
            return Response({'success': False, 'message': str(e)}, status=status.HTTP_400_BAD_REQUEST)

    @action(detail=True, methods=['get', 'post'], url_path='comments')
    def comments(self, request, pk=None):
        proposal = self.get_object()
        user = request.user
        if request.method == 'GET':
            qs = proposal.comments.all()
            return Response(TimetableProposalCommentSerializer(qs, many=True).data)

        text = request.data.get('comment', '').strip()
        if not text:
            return Response({'success': False, 'message': 'Comment cannot be empty.'}, status=status.HTTP_400_BAD_REQUEST)

        action_type = request.data.get('action_type', 'COMMENT')
        comment_inst = TimetableProposalComment.objects.create(
            proposal=proposal,
            author=user,
            comment=text,
            action_type=action_type
        )
        return Response(TimetableProposalCommentSerializer(comment_inst).data, status=status.HTTP_201_CREATED)
