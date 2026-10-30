from rest_framework import serializers
from django.urls import reverse
from .models import CorrectionRequest, CorrectionAttachment
from apps.attendance.models import AttendanceRecord


class CorrectionAttachmentSerializer(serializers.ModelSerializer):
    uploaded_by_name = serializers.CharField(source='uploaded_by.full_name', read_only=True)
    preview_url = serializers.SerializerMethodField()
    download_url = serializers.SerializerMethodField()

    class Meta:
        model = CorrectionAttachment
        fields = [
            'id', 'original_filename', 'file_size', 'content_type',
            'description', 'sha256_hash', 'is_supplementary',
            'created_at', 'uploaded_by_name', 'preview_url', 'download_url'
        ]
        read_only_fields = fields

    def get_preview_url(self, obj):
        request = self.context.get('request')
        url = reverse('correction-attachment-preview', kwargs={'pk': obj.pk})
        return request.build_absolute_uri(url) if request else url

    def get_download_url(self, obj):
        request = self.context.get('request')
        url = reverse('correction-attachment-download', kwargs={'pk': obj.pk})
        return request.build_absolute_uri(url) if request else url


class SubmitCorrectionSerializer(serializers.Serializer):
    attendance_record_id = serializers.IntegerField(required=False, allow_null=True)
    session_id = serializers.IntegerField(required=False, allow_null=True)
    student_id = serializers.IntegerField(required=False, allow_null=True)
    new_status = serializers.ChoiceField(choices=AttendanceRecord.STATUS_CHOICES)
    reason = serializers.CharField(min_length=3, max_length=500)
    descriptions = serializers.CharField(required=False, allow_blank=True)

    def validate(self, attrs):
        if not attrs.get('attendance_record_id') and not (attrs.get('session_id') and attrs.get('student_id')):
            raise serializers.ValidationError(
                "Either 'attendance_record_id' or both 'session_id' and 'student_id' must be provided."
            )
        return attrs


class ReviewCorrectionSerializer(serializers.Serializer):
    action = serializers.ChoiceField(choices=['APPROVE', 'REJECT', 'REQUEST_INFO'], required=False)
    approved = serializers.BooleanField(required=False)
    remarks = serializers.CharField(required=False, allow_blank=True, default="")

    def validate(self, attrs):
        if 'action' not in attrs and 'approved' not in attrs:
            raise serializers.ValidationError("Either 'action' ('APPROVE', 'REJECT', 'REQUEST_INFO') or 'approved' (boolean) must be provided.")
        return attrs


class RespondCorrectionSerializer(serializers.Serializer):
    response_note = serializers.CharField(min_length=5, max_length=1000)
    descriptions = serializers.CharField(required=False, allow_blank=True)


class CorrectionRequestSerializer(serializers.ModelSerializer):
    requested_by_name = serializers.CharField(source='requested_by.full_name', read_only=True)
    requested_by_email = serializers.CharField(source='requested_by.email', read_only=True)
    reviewed_by_name = serializers.CharField(source='reviewed_by.full_name', read_only=True)
    student_display = serializers.CharField(source='attendance_record.student.classroom_display', read_only=True)
    student_name = serializers.CharField(source='attendance_record.student.full_name', read_only=True)
    student_roll = serializers.CharField(source='attendance_record.student.roll_number', read_only=True)
    student_prn = serializers.CharField(source='attendance_record.student.prn', read_only=True)
    session_id = serializers.IntegerField(source='attendance_record.session_id', read_only=True)
    session_info = serializers.CharField(source='attendance_record.session.__str__', read_only=True)
    
    # Detailed Contextual fields for Review Dialog
    subject_code = serializers.CharField(source='attendance_record.session.subject.code', read_only=True)
    subject_name = serializers.CharField(source='attendance_record.session.subject.name', read_only=True)
    department_name = serializers.CharField(
        source='attendance_record.session.division.semester.program.department.name',
        read_only=True
    )
    department_code = serializers.CharField(
        source='attendance_record.session.division.semester.program.department.code',
        read_only=True
    )
    division_name = serializers.CharField(source='attendance_record.session.division.name', read_only=True)
    session_date = serializers.DateField(source='attendance_record.session.session_date', read_only=True)
    
    # Attached Evidence
    attachments = CorrectionAttachmentSerializer(many=True, read_only=True)
    attachments_count = serializers.IntegerField(source='attachments.count', read_only=True)

    class Meta:
        model = CorrectionRequest
        fields = '__all__'
