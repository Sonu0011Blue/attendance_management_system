from django.core.exceptions import ObjectDoesNotExist
from rest_framework import serializers
from drf_spectacular.utils import extend_schema_field
from .models import TimetableSlot, LectureSession, LectureTopic, TimetableChangeRequest, TimetableChangeRequestComment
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

    department_id = serializers.SerializerMethodField()
    department_name = serializers.SerializerMethodField()
    department_code = serializers.SerializerMethodField()
    program_name = serializers.SerializerMethodField()
    program_code = serializers.SerializerMethodField()
    academic_year_name = serializers.SerializerMethodField()
    academic_year_level = serializers.SerializerMethodField()
    semester_number = serializers.SerializerMethodField()
    academic_term = serializers.SerializerMethodField()

    class Meta:
        model = TimetableSlot
        fields = '__all__'
        # The clash check below says which class is in the way; the generated check only lists column names.
        validators = []

    def _get_dept(self, obj):
        if getattr(obj, 'assignment', None) and obj.assignment.department:
            return obj.assignment.department
        if obj.subject and getattr(obj.subject, 'department', None):
            return obj.subject.department
        if obj.division and getattr(obj.division, 'semester', None) and getattr(obj.division.semester, 'program', None):
            return obj.division.semester.program.department
        return None

    def get_department_id(self, obj):
        dept = self._get_dept(obj)
        return dept.id if dept else None

    def get_department_name(self, obj):
        dept = self._get_dept(obj)
        return dept.name if dept else None

    def get_department_code(self, obj):
        dept = self._get_dept(obj)
        return dept.code if dept else None

    def get_program_name(self, obj):
        if obj.division and getattr(obj.division, 'semester', None) and getattr(obj.division.semester, 'program', None):
            return obj.division.semester.program.name
        return None

    def get_program_code(self, obj):
        if obj.division and getattr(obj.division, 'semester', None) and getattr(obj.division.semester, 'program', None):
            return obj.division.semester.program.code
        return None

    def get_academic_year_name(self, obj):
        if obj.academic_year:
            return obj.academic_year.name
        if obj.division and getattr(obj.division, 'semester', None) and getattr(obj.division.semester, 'academic_year', None):
            return obj.division.semester.academic_year.name
        return None

    def get_semester_number(self, obj):
        if obj.division and getattr(obj.division, 'semester', None):
            return obj.division.semester.semester_number
        return None

    def get_academic_year_level(self, obj):
        sem = self.get_semester_number(obj)
        if not sem:
            return "General"
        if sem in (1, 2):
            return "First Year"
        if sem in (3, 4):
            return "Second Year"
        if sem in (5, 6):
            return "Third Year"
        if sem in (7, 8):
            return "Final Year"
        return f"Year {((sem - 1) // 2) + 1}"

    def get_academic_term(self, obj):
        if obj.division and getattr(obj.division, 'semester', None):
            return obj.division.semester.term_type
        return "ODD"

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
                    exclude_slot_id=instance.id if instance else None,
                    batch=attrs.get('batch', getattr(instance, 'batch', '')) or '',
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

    department_id = serializers.SerializerMethodField()
    department_name = serializers.SerializerMethodField()
    department_code = serializers.SerializerMethodField()
    program_name = serializers.SerializerMethodField()
    program_code = serializers.SerializerMethodField()
    academic_year_name = serializers.SerializerMethodField()
    academic_year_level = serializers.SerializerMethodField()
    semester_number = serializers.SerializerMethodField()
    academic_term = serializers.SerializerMethodField()

    class Meta:
        model = LectureSession
        fields = '__all__'
        read_only_fields = ['status', 'cancelled_reason', 'cancelled_at', 'cancelled_by', 'rescheduled_from']

    def _get_dept(self, obj):
        if getattr(obj, 'assignment', None) and obj.assignment.department:
            return obj.assignment.department
        if obj.subject and getattr(obj.subject, 'department', None):
            return obj.subject.department
        if obj.division and getattr(obj.division, 'semester', None) and getattr(obj.division.semester, 'program', None):
            return obj.division.semester.program.department
        return None

    def get_department_id(self, obj):
        dept = self._get_dept(obj)
        return dept.id if dept else None

    def get_department_name(self, obj):
        dept = self._get_dept(obj)
        return dept.name if dept else None

    def get_department_code(self, obj):
        dept = self._get_dept(obj)
        return dept.code if dept else None

    def get_program_name(self, obj):
        if obj.division and getattr(obj.division, 'semester', None) and getattr(obj.division.semester, 'program', None):
            return obj.division.semester.program.name
        return None

    def get_program_code(self, obj):
        if obj.division and getattr(obj.division, 'semester', None) and getattr(obj.division.semester, 'program', None):
            return obj.division.semester.program.code
        return None

    def get_academic_year_name(self, obj):
        if obj.division and getattr(obj.division, 'semester', None) and getattr(obj.division.semester, 'academic_year', None):
            return obj.division.semester.academic_year.name
        return None

    def get_semester_number(self, obj):
        if obj.division and getattr(obj.division, 'semester', None):
            return obj.division.semester.semester_number
        return None

    def get_academic_year_level(self, obj):
        sem = self.get_semester_number(obj)
        if not sem:
            return "General"
        if sem in (1, 2):
            return "First Year"
        if sem in (3, 4):
            return "Second Year"
        if sem in (5, 6):
            return "Third Year"
        if sem in (7, 8):
            return "Final Year"
        return f"Year {((sem - 1) // 2) + 1}"

    def get_academic_term(self, obj):
        if obj.division and getattr(obj.division, 'semester', None):
            return obj.division.semester.term_type
        return "ODD"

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
                    exclude_session_id=instance.id if instance else None,
                    batch=attrs.get('batch', getattr(instance, 'batch', '')) or '',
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


class TimetableChangeRequestCommentSerializer(serializers.ModelSerializer):
    author_name = serializers.CharField(source='author.full_name', read_only=True)
    author_role = serializers.CharField(source='author.role', read_only=True)

    class Meta:
        model = TimetableChangeRequestComment
        fields = ['id', 'request', 'author', 'author_name', 'author_role', 'comment', 'is_internal', 'created_at']
        read_only_fields = ['author', 'created_at']


class TimetableChangeRequestSerializer(serializers.ModelSerializer):
    requester_name = serializers.CharField(source='requester.full_name', read_only=True)
    requester_email = serializers.CharField(source='requester.email', read_only=True)
    subject_code = serializers.CharField(source='subject.code', read_only=True)
    subject_name = serializers.CharField(source='subject.name', read_only=True)
    division_name = serializers.CharField(source='division.name', read_only=True)
    department_name = serializers.CharField(source='department.name', read_only=True)
    current_room_name = serializers.CharField(source='current_room.name', read_only=True)
    proposed_room_name = serializers.CharField(source='proposed_room.name', read_only=True)
    current_faculty_name = serializers.CharField(source='current_faculty.full_name', read_only=True)
    proposed_faculty_name = serializers.CharField(source='proposed_faculty.full_name', read_only=True)
    reviewed_by_name = serializers.CharField(source='reviewed_by.full_name', read_only=True)
    approved_by_name = serializers.CharField(source='approved_by.full_name', read_only=True)
    implemented_by_name = serializers.CharField(source='implemented_by.full_name', read_only=True)
    comments = TimetableChangeRequestCommentSerializer(many=True, read_only=True)

    class Meta:
        model = TimetableChangeRequest
        fields = '__all__'
        read_only_fields = [
            'status', 'requester', 'institution', 'reviewed_by', 'reviewed_at',
            'approved_by', 'approved_at', 'reviewer_decision', 'implemented_by',
            'implemented_at', 'implemented_session', 'conflict_audit_data',
            'failure_reason', 'affected_future_sessions_count', 'created_at', 'updated_at'
        ]

    def validate(self, attrs):
        s_time = attrs.get('proposed_start_time')
        e_time = attrs.get('proposed_end_time')
        if s_time and e_time and s_time >= e_time:
            raise serializers.ValidationError({"proposed_end_time": "Proposed end time must be strictly after start time."})
        return attrs


class GenerateSessionsSerializer(serializers.Serializer):
    start_date = serializers.DateField()
    end_date = serializers.DateField()
    dry_run = serializers.BooleanField(default=False)

    def validate(self, attrs):
        if attrs['start_date'] > attrs['end_date']:
            raise serializers.ValidationError({'end_date': 'The end date must not be before the start date.'})
        return attrs


class SuggestSlotsQuerySerializer(serializers.Serializer):
    division_id = serializers.IntegerField(required=False)
    faculty_id = serializers.IntegerField(required=False)
    session_id = serializers.IntegerField(required=False)
    slot_id = serializers.IntegerField(required=False)
    subject_id = serializers.IntegerField(required=False)
    session_type = serializers.CharField(required=False, default='THEORY')
    duration_minutes = serializers.IntegerField(required=False, default=60)
    target_date = serializers.DateField(required=False)
    target_week_start = serializers.DateField(required=False)
    preferred_days = serializers.ListField(child=serializers.IntegerField(), required=False)
    preferred_room_id = serializers.IntegerField(required=False)
    max_suggestions = serializers.IntegerField(required=False, default=5)


class ReviewTimetableChangeRequestSerializer(serializers.Serializer):
    decision = serializers.ChoiceField(choices=['APPROVED', 'REJECTED', 'MORE_INFO_REQUIRED'])
    comments = serializers.CharField(required=False, allow_blank=True, default='')
    implement_now = serializers.BooleanField(required=False, default=False)


class ClarifyTimetableChangeRequestSerializer(serializers.Serializer):
    response = serializers.CharField(min_length=3, max_length=1000)


# ==============================================================================
# Collaborative Proposal Serializers
# ==============================================================================

class FacultySchedulingPreferenceSerializer(serializers.ModelSerializer):
    faculty_name = serializers.CharField(source='faculty.full_name', read_only=True)
    faculty_email = serializers.CharField(source='faculty.email', read_only=True)
    academic_year_name = serializers.CharField(source='academic_year.name', read_only=True)

    class Meta:
        from .models import FacultySchedulingPreference
        model = FacultySchedulingPreference
        fields = [
            'id', 'faculty', 'faculty_name', 'faculty_email',
            'academic_year', 'academic_year_name', 'preferred_days',
            'preferred_time_blocks', 'unavailable_slots', 'lab_preferences',
            'max_hours_per_day', 'notes', 'created_at', 'updated_at'
        ]
        read_only_fields = ['faculty', 'created_at', 'updated_at']


class TimetableProposalCommentSerializer(serializers.ModelSerializer):
    author_name = serializers.CharField(source='author.full_name', read_only=True)
    author_role = serializers.CharField(source='author.role', read_only=True)

    class Meta:
        from .models import TimetableProposalComment
        model = TimetableProposalComment
        fields = ['id', 'proposal', 'author', 'author_name', 'author_role', 'comment', 'action_type', 'is_internal', 'created_at']
        read_only_fields = ['author', 'created_at']


class DepartmentTimetableProposalSerializer(serializers.ModelSerializer):
    department_name = serializers.CharField(source='department.name', read_only=True)
    department_code = serializers.CharField(source='department.code', read_only=True)
    academic_year_name = serializers.CharField(source='academic_year.name', read_only=True)
    semester_number = serializers.IntegerField(source='semester.semester_number', read_only=True)
    division_name = serializers.CharField(source='division.name', read_only=True)
    created_by_name = serializers.CharField(source='created_by.full_name', read_only=True)
    reviewed_by_name = serializers.CharField(source='reviewed_by.full_name', read_only=True)
    published_by_name = serializers.CharField(source='published_by.full_name', read_only=True)
    comments = TimetableProposalCommentSerializer(many=True, read_only=True)

    class Meta:
        from .models import DepartmentTimetableProposal
        model = DepartmentTimetableProposal
        fields = '__all__'
        read_only_fields = [
            'status', 'version', 'room_validation_results', 'history',
            'created_by', 'reviewed_by', 'reviewed_at', 'published_by',
            'published_at', 'created_at', 'updated_at'
        ]


class ReviewRoomValidationSerializer(serializers.Serializer):
    is_approved = serializers.BooleanField()
    comments = serializers.CharField(required=False, allow_blank=True, default='')
    issues = serializers.ListField(child=serializers.DictField(), required=False, default=list)


class FacultyResponseSerializer(serializers.Serializer):
    slot_id = serializers.CharField()
    status = serializers.ChoiceField(choices=['ACCEPTED', 'PREFER_ALTERNATIVE', 'CONFLICT_REPORTED'])
    comment = serializers.CharField(required=False, allow_blank=True, default='')
    preferred_slots = serializers.ListField(child=serializers.CharField(), required=False, default=list)

