from rest_framework import viewsets, permissions, status, serializers
from rest_framework.decorators import action
from rest_framework.response import Response
from django.db import transaction
from drf_spectacular.utils import extend_schema
from apps.common.permissions import IsHODOrAdminRole, IsFacultyOrHODOrAdminRole
from .models import TimetableSlot, LectureSession, LectureTopic
from .serializers import (
    TimetableSlotSerializer, LectureSessionSerializer,
    CancelSessionSerializer, RescheduleSessionSerializer, LectureTopicSerializer
)
from .services import find_timetable_conflicts, find_slot_conflicts, cancel_lecture_session, reschedule_lecture_session
from .concurrency import lock_session_schedule, lock_slot_schedule

class TimetableSlotViewSet(viewsets.ModelViewSet):
    queryset = TimetableSlot.objects.all().select_related(
        'division', 'subject', 'faculty', 'room', 'academic_year'
    )
    serializer_class = TimetableSlotSerializer
    filterset_fields = ['division', 'subject', 'faculty', 'room', 'day_of_week', 'is_active']

    def get_permissions(self):
        if self.action in ['create', 'update', 'partial_update', 'destroy']:
            return [IsHODOrAdminRole()]
        return [permissions.IsAuthenticated()]

    def perform_create(self, serializer):
        """
        DATA-03: Concurrency protection for TimetableSlot creation.
        Acquires resource locks for faculty, room, and division before re-checking conflicts
        and inserting, preventing concurrent overlapping slot insertions even on empty schedules.
        """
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
                )
                if conflicts:
                    raise serializers.ValidationError({
                        "non_field_errors": [c['message'] for c in conflicts],
                        "conflicts": conflicts
                    })
            serializer.save()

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
                )
                if conflicts:
                    raise serializers.ValidationError({
                        "non_field_errors": [c['message'] for c in conflicts],
                        "conflicts": conflicts
                    })
            serializer.save()

class LectureSessionViewSet(viewsets.ModelViewSet):
    http_method_names = ['get', 'post', 'delete', 'head', 'options']
    serializer_class = LectureSessionSerializer
    filterset_fields = ['division', 'subject', 'faculty', 'room', 'session_date', 'status', 'session_type']
    search_fields = ['subject__name', 'subject__code', 'faculty__full_name']

    def get_queryset(self):
        user = getattr(self.request, 'user', None)
        qs = LectureSession.objects.all().select_related(
            'division', 'subject', 'faculty', 'room', 'topic_log', 'lifecycle_state'
        )
        if self.action in ['list'] and user and getattr(user, 'role', None) == 'FACULTY':
            return qs.filter(faculty=user)
        return qs

    def retrieve(self, request, *args, **kwargs):
        session = self.get_object()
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
                exclude_session_id=session.id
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
