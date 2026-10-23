from rest_framework import serializers
from .models import CorrectionRequest
from apps.attendance.models import AttendanceRecord

class SubmitCorrectionSerializer(serializers.Serializer):
    attendance_record_id = serializers.IntegerField(required=False, allow_null=True)
    session_id = serializers.IntegerField(required=False, allow_null=True)
    student_id = serializers.IntegerField(required=False, allow_null=True)
    # Use the model's STATUS_CHOICES so drf-spectacular maps this field to the shared
    # AttendanceRecordStatusEnum, eliminating the auto-generated "NewStatusEnum" collision.
    new_status = serializers.ChoiceField(choices=AttendanceRecord.STATUS_CHOICES)
    reason = serializers.CharField(min_length=3, max_length=500)

    def validate(self, attrs):
        if not attrs.get('attendance_record_id') and not (attrs.get('session_id') and attrs.get('student_id')):
            raise serializers.ValidationError(
                "Either 'attendance_record_id' or both 'session_id' and 'student_id' must be provided."
            )
        return attrs

class ReviewCorrectionSerializer(serializers.Serializer):
    approved = serializers.BooleanField()
    remarks = serializers.CharField(required=False, allow_blank=True, default="")

class CorrectionRequestSerializer(serializers.ModelSerializer):
    requested_by_name = serializers.CharField(source='requested_by.full_name', read_only=True)
    reviewed_by_name = serializers.CharField(source='reviewed_by.full_name', read_only=True)
    student_display = serializers.CharField(source='attendance_record.student.classroom_display', read_only=True)
    student_roll = serializers.CharField(source='attendance_record.student.roll_number', read_only=True)
    student_prn = serializers.CharField(source='attendance_record.student.prn', read_only=True)
    session_id = serializers.IntegerField(source='attendance_record.session_id', read_only=True)
    session_info = serializers.CharField(source='attendance_record.session.__str__', read_only=True)

    class Meta:
        model = CorrectionRequest
        fields = '__all__'
