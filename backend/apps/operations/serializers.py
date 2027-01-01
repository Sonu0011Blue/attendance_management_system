from rest_framework import serializers
from apps.accounts.models import User
from .models import DataImportJob, DatabaseBackupRecord

class DataImportJobSerializer(serializers.ModelSerializer):
    uploaded_by_email = serializers.EmailField(source='uploaded_by.email', read_only=True)
    imported_rows = serializers.IntegerField(read_only=True)

    class Meta:
        model = DataImportJob
        fields = [
            'id',
            'source_filename',
            'file_hash',
            'dataset_type',
            'status',
            'import_policy',
            'uploaded_by_email',
            'total_rows',
            'valid_rows',
            'invalid_rows',
            'imported_rows',
            'new_records',
            'updated_records',
            'duplicate_records',
            'conflicting_records',
            'skipped_records',
            'error_message',
            'created_at',
            'updated_at',
            'completed_at',
        ]
        read_only_fields = fields


class DataImportJobDetailSerializer(serializers.ModelSerializer):
    uploaded_by_email = serializers.EmailField(source='uploaded_by.email', read_only=True)
    imported_rows = serializers.IntegerField(read_only=True)

    class Meta:
        model = DataImportJob
        fields = [
            'id',
            'source_filename',
            'file_hash',
            'dataset_type',
            'status',
            'import_policy',
            'uploaded_by_email',
            'total_rows',
            'valid_rows',
            'invalid_rows',
            'imported_rows',
            'new_records',
            'updated_records',
            'duplicate_records',
            'conflicting_records',
            'skipped_records',
            'extracted_data',
            'validation_report',
            'diff_summary',
            'column_mapping',
            'error_message',
            'created_at',
            'updated_at',
            'completed_at',
        ]
        read_only_fields = fields


class FileUploadSerializer(serializers.Serializer):
    file = serializers.FileField(required=True)
    dataset_type = serializers.ChoiceField(choices=DataImportJob.DATASET_CHOICES, required=True)
    import_policy = serializers.ChoiceField(
        choices=DataImportJob.POLICY_CHOICES,
        default='UPDATE_EXISTING',
        required=False
    )


class ExtractionReviewSerializer(serializers.Serializer):
    rows = serializers.ListField(child=serializers.DictField(), required=True)
    column_mapping = serializers.DictField(required=False)
    import_policy = serializers.ChoiceField(
        choices=DataImportJob.POLICY_CHOICES,
        default='UPDATE_EXISTING',
        required=False
    )


class ImportConfirmSerializer(serializers.Serializer):
    approved_rows = serializers.ListField(child=serializers.DictField(), required=False)
    override_policy = serializers.ChoiceField(
        choices=DataImportJob.POLICY_CHOICES,
        required=False
    )


class UserAdminSerializer(serializers.ModelSerializer):
    mfa_enabled = serializers.SerializerMethodField()
    department = serializers.SerializerMethodField()

    class Meta:
        model = User
        fields = [
            'id',
            'email',
            'full_name',
            'role',
            'department',
            'phone_number',
            'is_active',
            'is_staff',
            'mfa_enabled',
            'last_login',
            'created_at',
        ]
        read_only_fields = fields

    def get_department(self, obj):
        if not obj.department:
            return None
        return {'id': obj.department.id, 'name': obj.department.name, 'code': obj.department.code}

    def get_mfa_enabled(self, obj):
        return getattr(obj, 'mfa_profile', None) is not None and obj.mfa_profile.is_enabled


class UserRoleChangeSerializer(serializers.Serializer):
    role = serializers.ChoiceField(choices=User.ROLE_CHOICES, required=True)
    reason = serializers.CharField(max_length=255, required=True)


class UserStatusChangeSerializer(serializers.Serializer):
    is_active = serializers.BooleanField(required=True)
    reason = serializers.CharField(max_length=255, required=True)


class DatabaseBackupRecordSerializer(serializers.ModelSerializer):
    created_by_email = serializers.EmailField(source='created_by.email', read_only=True)

    class Meta:
        model = DatabaseBackupRecord
        fields = [
            'id',
            'filename',
            'sha256_hash',
            'size_bytes',
            'record_counts',
            'created_by_email',
            'notes',
            'is_verified',
            'created_at',
        ]
        read_only_fields = fields
