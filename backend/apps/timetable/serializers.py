from django.core.exceptions import ObjectDoesNotExist
from rest_framework import serializers
from drf_spectacular.utils import extend_schema_field
from .models import TimetableSlot, LectureSession, LectureTopic
from .services import find_timetable_conflicts, find_slot_conflicts

class LectureTopicSerializer(serializers.ModelSerializer):
    class Meta:
        model = LectureTopic
        fields = ['id', 'structured_topic', 'free_text_notes', 'created_at', 'updated_at']

class TimetableSlotSerializer(serializers.ModelSerializer):
    subject_code = serializers.CharField(source='subject.code', read_only=True)
    subject_name = serializers.CharField(source='subject.name', read_only=True)
    division_name = serializers.CharField(source='division.name', read_only=True)
    faculty_name = serializers.CharField(source='faculty.full_name', read_only=True)
    room_name = serializers.CharField(source='room.name', read_only=True)

    class Meta:
        model = TimetableSlot
        fields = '__all__'

    def validate(self, attrs):
        instance = getattr(self, 'instance', None)
        academic_year = attrs.get('academic_year', getattr(instance, 'academic_year', None))
        day_of_week = attrs.get('day_of_week', getattr(instance, 'day_of_week', None))
        start_time = attrs.get('start_time', getattr(instance, 'start_time', None))
        end_time = attrs.get('end_time', getattr(instance, 'end_time', None))
        faculty = attrs.get('faculty', getattr(instance, 'faculty', None))
        division = attrs.get('division', getattr(instance, 'division', None))
        room = attrs.get('room', getattr(instance, 'room', None))
        override_conflicts = self.context.get('request').data.get('override_conflicts', False) if self.context.get('request') else False

        if academic_year and day_of_week is not None and start_time and end_time and faculty and division and room:
            if start_time >= end_time:
                raise serializers.ValidationError({"end_time": "End time must be strictly after start time."})

            if not override_conflicts:
                conflicts = find_slot_conflicts(
                    academic_year_id=academic_year.id if hasattr(academic_year, 'id') else academic_year,
                    day_of_week=day_of_week,
                    start_time=start_time,
                    end_time=end_time,
                    faculty_id=faculty.id if hasattr(faculty, 'id') else faculty,
                    division_id=division.id if hasattr(division, 'id') else division,
                    room_id=room.id if hasattr(room, 'id') else room,
                    exclude_slot_id=instance.id if instance else None
                )
                if conflicts:
                    raise serializers.ValidationError({
                        "non_field_errors": [c['message'] for c in conflicts],
                        "conflicts": conflicts
                    })
        return attrs

class LectureSessionSerializer(serializers.ModelSerializer):
    subject_code = serializers.CharField(source='subject.code', read_only=True)
    subject_name = serializers.CharField(source='subject.name', read_only=True)
    division_name = serializers.CharField(source='division.name', read_only=True)
    faculty_name = serializers.CharField(source='faculty.full_name', read_only=True)
    room_name = serializers.CharField(source='room.name', read_only=True)
    topic_log = LectureTopicSerializer(read_only=True)
    session_state = serializers.SerializerMethodField()

    class Meta:
        model = LectureSession
        fields = '__all__'
        read_only_fields = ['status', 'cancelled_reason', 'cancelled_at', 'cancelled_by', 'rescheduled_from']

    def validate(self, attrs):
        instance = getattr(self, 'instance', None)
        session_date = attrs.get('session_date', getattr(instance, 'session_date', None))
        start_time = attrs.get('start_time', getattr(instance, 'start_time', None))
        end_time = attrs.get('end_time', getattr(instance, 'end_time', None))
        faculty = attrs.get('faculty', getattr(instance, 'faculty', None))
        division = attrs.get('division', getattr(instance, 'division', None))
        room = attrs.get('room', getattr(instance, 'room', None))
        override_conflicts = self.context.get('request').data.get('override_conflicts', False) if self.context.get('request') else False

        if session_date and start_time and end_time and faculty and division and room:
            if start_time >= end_time:
                raise serializers.ValidationError({"end_time": "End time must be strictly after start time."})

            if not override_conflicts:
                conflicts = find_timetable_conflicts(
                    session_date=session_date,
                    start_time=start_time,
                    end_time=end_time,
                    faculty_id=faculty.id if hasattr(faculty, 'id') else faculty,
                    division_id=division.id if hasattr(division, 'id') else division,
                    room_id=room.id if hasattr(room, 'id') else room,
                    exclude_session_id=instance.id if instance else None
                )
                if conflicts:
                    raise serializers.ValidationError({
                        "non_field_errors": [c['message'] for c in conflicts],
                        "conflicts": conflicts
                    })
        return attrs

    @extend_schema_field(serializers.CharField(allow_null=True))
    def get_session_state(self, obj):
        try:
            return obj.lifecycle_state.status
        except ObjectDoesNotExist:
            return 'DRAFT'

class CancelSessionSerializer(serializers.Serializer):
    reason = serializers.CharField(min_length=3, max_length=500)

class RescheduleSessionSerializer(serializers.Serializer):
    new_date = serializers.DateField()
    new_start_time = serializers.TimeField()
    new_end_time = serializers.TimeField()
    new_room_id = serializers.IntegerField(required=False, allow_null=True)
    reason = serializers.CharField(required=False, allow_blank=True, default="")
    override_conflicts = serializers.BooleanField(required=False, default=False)
