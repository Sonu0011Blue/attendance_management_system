from rest_framework import serializers
from .models import NotificationOutbox, NotificationState, AppNotification, AttendanceIntervention

class AppNotificationSerializer(serializers.ModelSerializer):
    created_at_formatted = serializers.SerializerMethodField()

    class Meta:
        model = AppNotification
        fields = [
            'id',
            'category',
            'severity',
            'title',
            'description',
            'context_label',
            'resource_type',
            'resource_id',
            'action_url',
            'action_label',
            'is_read',
            'read_at',
            'is_resolved',
            'resolved_at',
            'created_at',
            'created_at_formatted',
        ]
        read_only_fields = fields

    def get_created_at_formatted(self, obj):
        return obj.created_at.strftime('%Y-%m-%d %H:%M')

class NotificationOutboxSerializer(serializers.ModelSerializer):
    student_roll = serializers.CharField(source='student.roll_number', read_only=True)
    student_name = serializers.CharField(source='student.full_name', read_only=True)

    class Meta:
        model = NotificationOutbox
        fields = '__all__'

class NotificationStateSerializer(serializers.ModelSerializer):
    student_roll = serializers.CharField(source='student.roll_number', read_only=True)
    student_name = serializers.CharField(source='student.full_name', read_only=True)
    subject_code = serializers.CharField(source='subject.code', read_only=True)

    class Meta:
        model = NotificationState
        fields = '__all__'


class AttendanceInterventionSerializer(serializers.ModelSerializer):
    student_roll = serializers.CharField(source='student.roll_number', read_only=True)
    student_name = serializers.CharField(source='student.full_name', read_only=True)
    student_last_4_prn = serializers.CharField(source='student.last_4_prn', read_only=True)
    initiated_by_name = serializers.SerializerMethodField()
    initiated_by_role = serializers.SerializerMethodField()
    subject_name = serializers.CharField(source='subject.name', read_only=True, allow_null=True)
    subject_code = serializers.CharField(source='subject.code', read_only=True, allow_null=True)

    class Meta:
        model = AttendanceIntervention
        fields = [
            'id',
            'institution',
            'student',
            'student_id',
            'student_roll',
            'student_name',
            'student_last_4_prn',
            'initiated_by',
            'initiated_by_name',
            'initiated_by_role',
            'recipient_type',
            'recipient_name',
            'recipient_email',
            'template_type',
            'subject_line',
            'message_body',
            'attendance_percentage',
            'lectures_conducted',
            'lectures_attended',
            'statutory_threshold',
            'subject',
            'subject_name',
            'subject_code',
            'status',
            'error_message',
            'sent_at',
            'created_at',
        ]
        read_only_fields = ['id', 'created_at', 'sent_at']

    def get_initiated_by_name(self, obj):
        return obj.initiated_by.full_name if obj.initiated_by else 'Administrative Office'

    def get_initiated_by_role(self, obj):
        return obj.initiated_by.role if obj.initiated_by else 'SYSTEM'

