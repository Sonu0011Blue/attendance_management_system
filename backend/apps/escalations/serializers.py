from rest_framework import serializers
from apps.accounts.models import User
from apps.students.models import Student
from apps.academics.models import Subject, Division
from .models import (
    EscalationCase,
    EscalationActionDirective,
    EscalationComment,
    EscalationAttachment,
    EscalationAuditLog,
)


class EscalationCommentSerializer(serializers.ModelSerializer):
    author_name = serializers.CharField(source='author.full_name', read_only=True)
    author_email = serializers.CharField(source='author.email', read_only=True)
    comment_type_display = serializers.CharField(source='get_comment_type_display', read_only=True)

    class Meta:
        model = EscalationComment
        fields = [
            'id',
            'author',
            'author_name',
            'author_email',
            'author_role',
            'comment_type',
            'comment_type_display',
            'message',
            'is_internal',
            'created_at',
        ]
        read_only_fields = ['id', 'author', 'author_name', 'author_email', 'author_role', 'created_at']


class EscalationAttachmentSerializer(serializers.ModelSerializer):
    uploaded_by_name = serializers.CharField(source='uploaded_by.full_name', read_only=True)
    file_url = serializers.SerializerMethodField()

    class Meta:
        model = EscalationAttachment
        fields = [
            'id',
            'original_filename',
            'file_url',
            'file_size',
            'mime_type',
            'description',
            'is_confidential',
            'uploaded_by_name',
            'created_at',
        ]
        read_only_fields = ['id', 'uploaded_by_name', 'created_at']

    def get_file_url(self, obj) -> str:
        if obj.file and obj.id:
            return f"/api/v1/escalations/attachments/{obj.id}/download/"
        return ''


class EscalationActionDirectiveSerializer(serializers.ModelSerializer):
    issued_by_name = serializers.CharField(source='issued_by.full_name', read_only=True)
    assigned_to_name = serializers.CharField(source='assigned_to.full_name', read_only=True)
    action_type_display = serializers.CharField(source='get_action_type_display', read_only=True)
    status_display = serializers.CharField(source='get_status_display', read_only=True)
    is_overdue = serializers.BooleanField(read_only=True)

    class Meta:
        model = EscalationActionDirective
        fields = [
            'id',
            'issued_by',
            'issued_by_name',
            'assigned_to',
            'assigned_to_name',
            'assigned_role',
            'action_type',
            'action_type_display',
            'directive_text',
            'deadline',
            'status',
            'status_display',
            'is_overdue',
            'completion_notes',
            'completed_at',
            'created_at',
        ]
        read_only_fields = ['id', 'issued_by', 'issued_by_name', 'assigned_to_name', 'created_at']


class EscalationAuditLogSerializer(serializers.ModelSerializer):
    actor_name = serializers.CharField(source='actor.full_name', read_only=True)

    class Meta:
        model = EscalationAuditLog
        fields = [
            'id',
            'actor',
            'actor_name',
            'actor_role',
            'action',
            'from_status',
            'to_status',
            'details',
            'created_at',
        ]
        read_only_fields = ['id', 'actor', 'actor_name', 'created_at']


class EscalationCaseListSerializer(serializers.ModelSerializer):
    student_name = serializers.CharField(source='student.full_name', read_only=True)
    student_roll = serializers.CharField(source='student.roll_number', read_only=True)
    last_4_prn = serializers.SerializerMethodField()
    department_name = serializers.CharField(source='department.name', read_only=True)
    department_code = serializers.CharField(source='department.code', read_only=True)
    division_name = serializers.CharField(source='division.name', read_only=True, default='')
    subject_code = serializers.CharField(source='subject.code', read_only=True, default='')
    subject_name = serializers.CharField(source='subject.name', read_only=True, default='')
    initiator_name = serializers.CharField(source='initiator.full_name', read_only=True)
    current_owner_name = serializers.CharField(source='current_owner.full_name', read_only=True, default='Unassigned')
    concern_category_display = serializers.CharField(source='get_concern_category_display', read_only=True)
    severity_display = serializers.CharField(source='get_severity_display', read_only=True)
    status_display = serializers.CharField(source='get_status_display', read_only=True)
    is_overdue = serializers.BooleanField(read_only=True)
    pending_directives_count = serializers.SerializerMethodField()

    class Meta:
        model = EscalationCase
        fields = [
            'id',
            'reference_number',
            'student',
            'student_name',
            'student_roll',
            'last_4_prn',
            'department',
            'department_name',
            'department_code',
            'division',
            'division_name',
            'subject',
            'subject_code',
            'subject_name',
            'initiator',
            'initiator_name',
            'initiator_role',
            'current_owner',
            'current_owner_name',
            'current_role',
            'concern_category',
            'concern_category_display',
            'severity',
            'severity_display',
            'status',
            'status_display',
            'title',
            'attendance_percentage',
            'lectures_conducted',
            'lectures_attended',
            'is_confidential',
            'is_overdue',
            'deadline',
            'pending_directives_count',
            'created_at',
            'updated_at',
        ]

    def get_last_4_prn(self, obj) -> str:
        prn = getattr(obj.student, 'prn', '')
        return f"...{prn[-4:]}" if len(prn) >= 4 else prn

    def get_pending_directives_count(self, obj) -> int:
        return obj.directives.filter(status=EscalationActionDirective.Status.PENDING).count()


class EscalationCaseDetailSerializer(EscalationCaseListSerializer):
    comments = serializers.SerializerMethodField()
    attachments = serializers.SerializerMethodField()
    directives = EscalationActionDirectiveSerializer(many=True, read_only=True)
    audit_logs = EscalationAuditLogSerializer(many=True, read_only=True)
    resolved_by_name = serializers.CharField(source='resolved_by.full_name', read_only=True, default='')

    class Meta(EscalationCaseListSerializer.Meta):
        fields = EscalationCaseListSerializer.Meta.fields + [
            'description',
            'actions_attempted',
            'recommended_action',
            'evidence_summary',
            'resolution_notes',
            'resolution_outcome',
            'resolved_at',
            'resolved_by',
            'resolved_by_name',
            'comments',
            'attachments',
            'directives',
            'audit_logs',
        ]

    def get_comments(self, obj):
        request = self.context.get('request')
        user = request.user if request else None
        qs = obj.comments.all()
        # Enforce confidentiality: internal notes visible only to HOD, Principal, Admins
        if not user or user.role not in ['HOD', 'PRINCIPAL', 'ADMIN']:
            qs = qs.filter(is_internal=False)
        return EscalationCommentSerializer(qs, many=True).data

    def get_attachments(self, obj):
        request = self.context.get('request')
        user = request.user if request else None
        qs = obj.attachments.all()
        if not user or user.role not in ['HOD', 'PRINCIPAL', 'ADMIN']:
            qs = qs.filter(is_confidential=False)
        return EscalationAttachmentSerializer(qs, many=True).data


class CreateEscalationCaseSerializer(serializers.Serializer):
    student_id = serializers.IntegerField()
    subject_id = serializers.IntegerField(required=False, allow_null=True)
    division_id = serializers.IntegerField(required=False, allow_null=True)
    concern_category = serializers.ChoiceField(choices=EscalationCase.ConcernCategory.choices)
    severity = serializers.ChoiceField(choices=EscalationCase.Severity.choices, default=EscalationCase.Severity.MEDIUM)
    title = serializers.CharField(max_length=255)
    description = serializers.CharField()
    actions_attempted = serializers.CharField(required=False, allow_blank=True, default='')
    recommended_action = serializers.CharField(required=False, allow_blank=True, default='')
    intended_recipient_role = serializers.ChoiceField(
        choices=EscalationCase.EscalationLevel.choices,
        default=EscalationCase.EscalationLevel.HOD
    )
    is_confidential = serializers.BooleanField(default=False)
    attendance_percentage = serializers.DecimalField(max_digits=5, decimal_places=2, required=False, allow_null=True)
    lectures_conducted = serializers.IntegerField(default=0)
    lectures_attended = serializers.IntegerField(default=0)
    evidence_summary = serializers.CharField(required=False, allow_blank=True, default='')


class TransitionEscalationSerializer(serializers.Serializer):
    new_status = serializers.ChoiceField(choices=EscalationCase.Status.choices)
    reason = serializers.CharField(required=False, allow_blank=True, default='')
    reassign_to_id = serializers.IntegerField(required=False, allow_null=True)
    reassign_role = serializers.ChoiceField(choices=EscalationCase.EscalationLevel.choices, required=False, allow_null=True)
    directive_text = serializers.CharField(required=False, allow_blank=True, default='')
    action_type = serializers.ChoiceField(choices=EscalationActionDirective.ActionType.choices, required=False, allow_null=True)
    deadline_days = serializers.IntegerField(required=False, allow_null=True)
    resolution_outcome = serializers.CharField(required=False, allow_blank=True, default='')


class AddCommentSerializer(serializers.Serializer):
    message = serializers.CharField()
    comment_type = serializers.ChoiceField(choices=EscalationComment.CommentType.choices, default=EscalationComment.CommentType.GENERAL)
    is_internal = serializers.BooleanField(default=False)
