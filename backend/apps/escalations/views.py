from datetime import timedelta
from django.db.models import Q, Count
from django.utils import timezone
from django.shortcuts import get_object_or_404
from django.core.exceptions import ValidationError as DjangoValidationError, PermissionDenied as DjangoPermissionDenied
from rest_framework import status
from rest_framework.views import APIView
from rest_framework.response import Response
from rest_framework.permissions import IsAuthenticated
from rest_framework.parsers import MultiPartParser, FormParser, JSONParser
from rest_framework.exceptions import PermissionDenied, ValidationError as DRFValidationError

from apps.students.models import Student
from apps.academics.models import Subject, Division, Department
from apps.faculty.models import FacultyAssignment
from apps.attendance.services import calculate_student_attendance
from .models import (
    EscalationCase,
    EscalationActionDirective,
    EscalationAuditLog,
    EscalationComment,
    EscalationAttachment,
)
from .serializers import (
    EscalationCaseListSerializer,
    EscalationCaseDetailSerializer,
    CreateEscalationCaseSerializer,
    TransitionEscalationSerializer,
    AddCommentSerializer,
    EscalationCommentSerializer,
    EscalationAttachmentSerializer,
    EscalationActionDirectiveSerializer,
)
from .services import EscalationWorkflowService, HierarchyResolutionError


class EscalationCaseListView(APIView):
    """
    List & Create Academic Escalation Cases.
    Strictly RBAC-scoped by User Role and Academic Assignments.
    """
    permission_classes = [IsAuthenticated]
    parser_classes = [JSONParser, FormParser]

    def get_queryset(self):
        user = self.request.user
        qs = EscalationCase.objects.select_related(
            'student', 'subject', 'division', 'department', 'initiator', 'current_owner', 'resolved_by'
        ).prefetch_related('directives')

        # 1. RBAC Isolation
        if user.role in ['ADMIN', 'PRINCIPAL', 'INSTITUTE_OFFICE']:
            # Institutional scope
            pass
        elif user.role == 'HOD':
            # Strictly departmental scope
            if user.department_id:
                qs = qs.filter(department_id=user.department_id)
            else:
                qs = qs.none()
        else:
            # Faculty scope: cases initiated by faculty, assigned to faculty, or in faculty's teaching assignments
            assigned_div_ids = FacultyAssignment.objects.filter(
                faculty=user, is_active=True
            ).values_list('division_id', flat=True)

            qs = qs.filter(
                Q(initiator=user) |
                Q(current_owner=user) |
                Q(division_id__in=assigned_div_ids)
            )

        # 2. View Type Filtering
        view_type = self.request.query_params.get('view_type')
        now = timezone.now()

        if view_type in ['active', 'total_active', 'all_active']:
            qs = qs.exclude(status__in=[EscalationCase.Status.RESOLVED, EscalationCase.Status.ARCHIVED])
        elif view_type == 'my_cases':
            qs = qs.filter(initiator=user)
        elif view_type == 'assigned_to_me':
            qs = qs.filter(current_owner=user)
        elif view_type == 'incoming':
            # Incoming escalations awaiting review by current role
            if user.role in ['PRINCIPAL', 'ADMIN']:
                qs = qs.filter(status=EscalationCase.Status.ESCALATED_PRINCIPAL)
            elif user.role == 'HOD':
                qs = qs.filter(status__in=[EscalationCase.Status.SUBMITTED, EscalationCase.Status.ESCALATED_HOD])
            else:
                qs = qs.filter(current_owner=user, status__in=[EscalationCase.Status.ACTION_ASSIGNED, EscalationCase.Status.INFO_REQUESTED])
        elif view_type == 'outgoing':
            qs = qs.filter(initiator=user, status__in=[EscalationCase.Status.ESCALATED_HOD, EscalationCase.Status.ESCALATED_PRINCIPAL])
        elif view_type == 'awaiting_action':
            qs = qs.filter(
                current_owner=user,
                status__in=[
                    EscalationCase.Status.SUBMITTED,
                    EscalationCase.Status.UNDER_REVIEW,
                    EscalationCase.Status.INFO_REQUESTED,
                    EscalationCase.Status.ACTION_ASSIGNED,
                    EscalationCase.Status.ESCALATED_HOD,
                    EscalationCase.Status.ESCALATED_PRINCIPAL,
                    EscalationCase.Status.DIRECTIVE_ISSUED,
                ]
            )
        elif view_type == 'overdue':
            qs = qs.filter(deadline__lt=now).exclude(status__in=[EscalationCase.Status.RESOLVED, EscalationCase.Status.ARCHIVED])
        elif view_type in ['urgent_high', 'urgent_or_high']:
            qs = qs.filter(
                severity__in=[EscalationCase.Severity.URGENT, EscalationCase.Severity.HIGH]
            ).exclude(status__in=[EscalationCase.Status.RESOLVED, EscalationCase.Status.ARCHIVED])
        elif view_type == 'directives':
            if user.role in ['ADMIN', 'PRINCIPAL']:
                qs = qs.filter(directives__isnull=False)
            elif user.role == 'HOD':
                qs = qs.filter(
                    Q(directives__assigned_to=user) | Q(directives__issued_by=user) | Q(department_id=user.department_id, directives__isnull=False)
                )
            else:
                qs = qs.filter(
                    Q(directives__assigned_to=user) | Q(directives__issued_by=user)
                )
        elif view_type == 'resolved':
            qs = qs.filter(status=EscalationCase.Status.RESOLVED)
        elif view_type == 'archived':
            qs = qs.filter(status=EscalationCase.Status.ARCHIVED)

        # 3. Parameter Filters
        severity = self.request.query_params.get('severity')
        if severity:
            severities = [s.strip() for s in severity.split(',') if s.strip()]
            if len(severities) == 1:
                qs = qs.filter(severity=severities[0])
            elif len(severities) > 1:
                qs = qs.filter(severity__in=severities)

        status_param = self.request.query_params.get('status')
        if status_param:
            qs = qs.filter(status=status_param)

        category = self.request.query_params.get('category')
        if category:
            qs = qs.filter(concern_category=category)

        dept_id = self.request.query_params.get('department_id')
        if dept_id and user.role in ['ADMIN', 'PRINCIPAL', 'INSTITUTE_OFFICE']:
            qs = qs.filter(department_id=dept_id)

        search = self.request.query_params.get('search')
        if search:
            search = search.strip()
            qs = qs.filter(
                Q(reference_number__icontains=search) |
                Q(student__full_name__icontains=search) |
                Q(student__roll_number__icontains=search) |
                Q(student__prn__icontains=search) |
                Q(title__icontains=search)
            )

        return qs.distinct()

    def get(self, request):
        qs = self.get_queryset()
        serializer = EscalationCaseListSerializer(qs, many=True, context={'request': request})
        return Response(serializer.data, status=status.HTTP_200_OK)

    def post(self, request):
        serializer = CreateEscalationCaseSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        data = serializer.validated_data

        student = get_object_or_404(Student, id=data['student_id'])
        subject = Subject.objects.filter(id=data.get('subject_id')).first() if data.get('subject_id') else None
        division = Division.objects.filter(id=data.get('division_id')).first() if data.get('division_id') else student.division

        # Compute attendance stats if not supplied
        att_pct = data.get('attendance_percentage')
        lectures_cond = data.get('lectures_conducted', 0)
        lectures_att = data.get('lectures_attended', 0)

        if att_pct is None:
            calc = calculate_student_attendance(student)
            att_pct = calc.get('percentage')
            lectures_cond = calc.get('conducted_lectures', 0)
            lectures_att = calc.get('attended_lectures', 0)

        try:
            case = EscalationWorkflowService.create_case(
                initiator=request.user,
                student=student,
                concern_category=data['concern_category'],
                severity=data.get('severity', EscalationCase.Severity.MEDIUM),
                title=data['title'],
                description=data['description'],
                subject=subject,
                division=division,
                actions_attempted=data.get('actions_attempted', ''),
                recommended_action=data.get('recommended_action', ''),
                intended_recipient_role=data.get('intended_recipient_role', EscalationCase.EscalationLevel.HOD),
                is_confidential=data.get('is_confidential', False),
                attendance_percentage=att_pct,
                lectures_conducted=lectures_cond,
                lectures_attended=lectures_att,
                evidence_summary=data.get('evidence_summary', ''),
                ip_address=request.META.get('REMOTE_ADDR')
            )
        except HierarchyResolutionError as hre:
            return Response(
                {'detail': str(hre), 'code': 'HIERARCHY_NOT_CONFIGURED'},
                status=status.HTTP_422_UNPROCESSABLE_ENTITY,
            )

        detail_serializer = EscalationCaseDetailSerializer(case, context={'request': request})
        return Response(detail_serializer.data, status=status.HTTP_201_CREATED)


def _assert_case_access(user, case):
    """Fail-closed object-level authorization check for escalation cases (R1.9 / GAP-SEC-05)."""
    from apps.common.policy import same_institution, user_scope
    scope = user_scope(user)
    if not same_institution(scope, case):
        raise PermissionDenied('Cross-institution access prohibited.')
    if user.role in ['ADMIN', 'PRINCIPAL', 'PLATFORM_ADMIN']:
        return
    if user.role == 'INSTITUTE_OFFICE':
        if case.initiator_id != user.id and case.current_owner_id != user.id:
            raise PermissionDenied('Unauthorized case access.')
        return
    if user.role == 'HOD':
        if not user.department_id or case.department_id != user.department_id:
            raise PermissionDenied('Department access prohibited.')
        return
    assigned_div_ids = set(
        FacultyAssignment.objects.filter(faculty=user, is_active=True).values_list('division_id', flat=True)
    )
    if (
        case.initiator_id != user.id
        and case.current_owner_id != user.id
        and case.division_id not in assigned_div_ids
    ):
        raise PermissionDenied('Unauthorized case inspection.')


class EscalationCaseDetailView(APIView):
    """
    Retrieve single escalation case details with full audit journal,
    directives, discussion comments, and attachments.
    """
    permission_classes = [IsAuthenticated]

    def get_object(self, pk):
        case = get_object_or_404(
            EscalationCase.objects.select_related(
                'student', 'subject', 'division', 'department', 'initiator', 'current_owner', 'resolved_by'
            ).prefetch_related(
                'directives', 'comments', 'attachments', 'audit_logs'
            ),
            id=pk
        )
        _assert_case_access(self.request.user, case)
        return case

    def get(self, request, pk):
        case = self.get_object(pk)
        serializer = EscalationCaseDetailSerializer(case, context={'request': request})
        return Response(serializer.data, status=status.HTTP_200_OK)


class TransitionCaseView(APIView):
    """
    Execute a validated state transition on an escalation case.
    """
    permission_classes = [IsAuthenticated]

    def post(self, request, pk):
        case = get_object_or_404(EscalationCase, id=pk)
        _assert_case_access(request.user, case)
        serializer = TransitionEscalationSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        data = serializer.validated_data

        reassign_user = None
        if data.get('reassign_to_id'):
            from apps.accounts.models import User
            reassign_user = get_object_or_404(User, id=data['reassign_to_id'])

        new_deadline = None
        if data.get('deadline_days'):
            new_deadline = timezone.now() + timedelta(days=data['deadline_days'])

        try:
            updated_case = EscalationWorkflowService.transition_status(
                case=case,
                actor=request.user,
                new_status=data['new_status'],
                reason=data.get('reason', ''),
                reassign_to=reassign_user,
                reassign_role=data.get('reassign_role'),
                directive_text=data.get('directive_text'),
                action_type=data.get('action_type'),
                new_deadline=new_deadline,
                resolution_outcome=data.get('resolution_outcome', ''),
                ip_address=request.META.get('REMOTE_ADDR')
            )
        except (DjangoValidationError, DRFValidationError) as e:
            return Response({'error': str(e)}, status=status.HTTP_400_BAD_REQUEST)
        except (DjangoPermissionDenied, PermissionDenied) as e:
            return Response({'error': str(e)}, status=status.HTTP_403_FORBIDDEN)

        detail_serializer = EscalationCaseDetailSerializer(updated_case, context={'request': request})
        return Response(detail_serializer.data, status=status.HTTP_200_OK)


class AddCommentView(APIView):
    """
    Add a comment or clarification to the discussion thread.
    """
    permission_classes = [IsAuthenticated]

    def post(self, request, pk):
        case = get_object_or_404(EscalationCase, id=pk)
        _assert_case_access(request.user, case)
        serializer = AddCommentSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        data = serializer.validated_data

        comment = EscalationWorkflowService.add_comment(
            case=case,
            author=request.user,
            message=data['message'],
            comment_type=data.get('comment_type', EscalationComment.CommentType.GENERAL),
            is_internal=data.get('is_internal', False)
        )

        return Response(EscalationCommentSerializer(comment).data, status=status.HTTP_201_CREATED)


class UploadAttachmentView(APIView):
    """
    Upload a supporting evidence attachment to an escalation case.
    """
    permission_classes = [IsAuthenticated]
    parser_classes = [MultiPartParser, FormParser]

    def post(self, request, pk):
        from apps.corrections.services import validate_uploaded_evidence
        case = get_object_or_404(EscalationCase, id=pk)
        _assert_case_access(request.user, case)
        file_obj = request.FILES.get('file')
        if not file_obj:
            return Response({'error': 'No file attachment provided.'}, status=status.HTTP_400_BAD_REQUEST)

        try:
            detected_mime, _sha256 = validate_uploaded_evidence(file_obj)
        except ValueError as ve:
            return Response({'error': str(ve)}, status=status.HTTP_400_BAD_REQUEST)

        attachment = EscalationAttachment.objects.create(
            case=case,
            uploaded_by=request.user,
            file=file_obj,
            original_filename=file_obj.name,
            file_size=file_obj.size,
            mime_type=detected_mime or file_obj.content_type or 'application/octet-stream',
            description=request.data.get('description', ''),
            is_confidential=request.data.get('is_confidential', 'false').lower() == 'true'
        )

        return Response(EscalationAttachmentSerializer(attachment).data, status=status.HTTP_201_CREATED)


class DownloadEscalationAttachmentView(APIView):
    """
    SEC-V-06: Authenticated, case-scoped download endpoint for escalation attachments.
    """
    permission_classes = [IsAuthenticated]

    def get(self, request, attachment_id):
        import os
        from django.conf import settings
        from django.http import FileResponse, HttpResponse
        from apps.audit.services import log_audit_entry

        attachment = get_object_or_404(
            EscalationAttachment.objects.select_related(
                'case', 'case__student', 'case__department', 'case__institution', 'uploaded_by'
            ),
            id=attachment_id,
        )
        case = attachment.case
        _assert_case_access(request.user, case)

        role = getattr(request.user, 'role', '')
        if attachment.is_confidential and role not in ('ADMIN', 'PRINCIPAL', 'PLATFORM_ADMIN', 'HOD'):
            if request.user.id not in (attachment.uploaded_by_id, case.initiator_id, case.current_owner_id):
                raise PermissionDenied("You are not authorized to download confidential escalation attachments.")

        if not attachment.file:
            return Response({'error': 'Attachment file not found.'}, status=status.HTTP_404_NOT_FOUND)

        log_audit_entry(
            actor=request.user,
            action_type='EVIDENCE_ACCESS',
            entity_name='EscalationAttachment',
            entity_id=str(attachment.id),
            institution=case.institution,
            reason=f"Downloaded escalation attachment for case #{case.id}",
        )

        mime = attachment.mime_type or 'application/octet-stream'
        if mime.startswith("('"):
            mime = 'application/octet-stream'
        filename = os.path.basename(attachment.original_filename or attachment.file.name)

        if getattr(settings, 'USE_X_ACCEL_REDIRECT', False):
            resp = HttpResponse(content_type=mime)
            resp['X-Accel-Redirect'] = f"/_protected_media/{attachment.file.name}"
            resp['Content-Disposition'] = f'attachment; filename="{filename}"'
            return resp

        if not os.path.exists(attachment.file.path):
            return Response({'error': 'Attachment file missing from storage.'}, status=status.HTTP_404_NOT_FOUND)
        return FileResponse(
            attachment.file.open('rb'),
            content_type=mime,
            as_attachment=True,
            filename=filename,
        )


class AcknowledgeDirectiveView(APIView):
    """
    Acknowledge receipt of an assigned directive (R9.5) with immutable audit trail.
    """
    permission_classes = [IsAuthenticated]

    def post(self, request, pk):
        directive = get_object_or_404(EscalationActionDirective, id=pk)
        _assert_case_access(request.user, directive.case)
        if directive.assigned_to_id != request.user.id and request.user.role not in ['HOD', 'PRINCIPAL', 'ADMIN']:
            return Response({'error': 'Not authorized to acknowledge this directive.'}, status=status.HTTP_403_FORBIDDEN)

        if directive.status == EscalationActionDirective.Status.PENDING:
            directive.status = EscalationActionDirective.Status.IN_PROGRESS
            directive.save(update_fields=['status'])

        EscalationAuditLog.objects.create(
            case=directive.case,
            actor=request.user,
            actor_role=request.user.role,
            action='DIRECTIVE_ACKNOWLEDGED',
            from_status=directive.case.status,
            to_status=directive.case.status,
            details=f"Directive #{directive.id} ({directive.get_action_type_display()}) acknowledged by {request.user.full_name or request.user.email}.",
        )
        return Response(EscalationActionDirectiveSerializer(directive).data, status=status.HTTP_200_OK)


class CompleteDirectiveView(APIView):
    """
    Mark an assigned directive/action completed with outcome notes.
    """
    permission_classes = [IsAuthenticated]

    def post(self, request, pk):
        directive = get_object_or_404(EscalationActionDirective, id=pk)
        _assert_case_access(request.user, directive.case)
        if directive.assigned_to_id != request.user.id and request.user.role not in ['HOD', 'PRINCIPAL', 'ADMIN']:
            return Response({'error': 'Not authorized to complete this directive.'}, status=status.HTTP_403_FORBIDDEN)

        notes = request.data.get('completion_notes', '')
        directive.status = EscalationActionDirective.Status.COMPLETED
        directive.completion_notes = notes
        directive.completed_at = timezone.now()
        directive.save()

        EscalationAuditLog.objects.create(
            case=directive.case,
            actor=request.user,
            actor_role=request.user.role,
            action='DIRECTIVE_COMPLETED',
            from_status=directive.case.status,
            to_status=directive.case.status,
            details=f"Directive #{directive.id} ({directive.get_action_type_display()}) completed: {notes}",
        )

        # Add comment to case
        EscalationWorkflowService.add_comment(
            case=directive.case,
            author=request.user,
            message=f"Directive '{directive.get_action_type_display()}' completed: {notes}",
            comment_type=EscalationComment.CommentType.STATUS_CHANGE
        )

        return Response(EscalationActionDirectiveSerializer(directive).data, status=status.HTTP_200_OK)


class DashboardStatsView(APIView):
    """
    Dynamically computed role-specific metrics for the Escalation Dashboard.
    """
    permission_classes = [IsAuthenticated]

    def get(self, request):
        user = request.user
        now = timezone.now()
        base_qs = EscalationCase.objects.all()

        if user.role in ['ADMIN', 'PRINCIPAL', 'INSTITUTE_OFFICE']:
            pass
        elif user.role == 'HOD':
            base_qs = base_qs.filter(department_id=user.department_id) if user.department_id else base_qs.none()
        else:
            assigned_div_ids = FacultyAssignment.objects.filter(
                faculty=user, is_active=True
            ).values_list('division_id', flat=True)
            base_qs = base_qs.filter(
                Q(initiator=user) | Q(current_owner=user) | Q(division_id__in=assigned_div_ids)
            )

        total_count = base_qs.count()
        total_active_count = base_qs.exclude(status__in=[EscalationCase.Status.RESOLVED, EscalationCase.Status.ARCHIVED]).count()
        my_cases_count = base_qs.filter(initiator=user).count()
        assigned_to_me_count = base_qs.filter(current_owner=user).count()
        awaiting_action_count = base_qs.filter(
            current_owner=user,
            status__in=[
                EscalationCase.Status.SUBMITTED,
                EscalationCase.Status.UNDER_REVIEW,
                EscalationCase.Status.INFO_REQUESTED,
                EscalationCase.Status.ACTION_ASSIGNED,
                EscalationCase.Status.ESCALATED_HOD,
                EscalationCase.Status.ESCALATED_PRINCIPAL,
                EscalationCase.Status.DIRECTIVE_ISSUED,
            ]
        ).count()

        overdue_count = base_qs.filter(
            deadline__lt=now
        ).exclude(status__in=[EscalationCase.Status.RESOLVED, EscalationCase.Status.ARCHIVED]).count()

        resolved_count = base_qs.filter(status=EscalationCase.Status.RESOLVED).count()

        # Severity counts (excluding resolved/archived)
        urgent_count = base_qs.filter(severity=EscalationCase.Severity.URGENT).exclude(status__in=[EscalationCase.Status.RESOLVED, EscalationCase.Status.ARCHIVED]).count()
        high_count = base_qs.filter(severity=EscalationCase.Severity.HIGH).exclude(status__in=[EscalationCase.Status.RESOLVED, EscalationCase.Status.ARCHIVED]).count()
        urgent_high_count = base_qs.filter(
            severity__in=[EscalationCase.Severity.URGENT, EscalationCase.Severity.HIGH]
        ).exclude(status__in=[EscalationCase.Status.RESOLVED, EscalationCase.Status.ARCHIVED]).count()

        # Directives cases count matching view_type='directives'
        if user.role in ['ADMIN', 'PRINCIPAL']:
            directives_cases_count = base_qs.filter(directives__isnull=False).distinct().count()
        elif user.role == 'HOD':
            directives_cases_count = base_qs.filter(
                Q(directives__assigned_to=user) | Q(directives__issued_by=user) | Q(department_id=user.department_id, directives__isnull=False)
            ).distinct().count()
        else:
            directives_cases_count = base_qs.filter(
                Q(directives__assigned_to=user) | Q(directives__issued_by=user)
            ).distinct().count()

        # Category breakdown
        category_counts = (
            base_qs.values('concern_category')
            .annotate(count=Count('id'))
            .order_by('-count')
        )

        return Response({
            'total_cases': total_count,
            'total_active_cases': total_active_count,
            'my_cases': my_cases_count,
            'assigned_to_me': assigned_to_me_count,
            'awaiting_action': awaiting_action_count,
            'overdue_cases': overdue_count,
            'resolved_cases': resolved_count,
            'urgent_cases': urgent_count,
            'high_priority_cases': high_count,
            'urgent_high_cases': urgent_high_count,
            'pending_directives': directives_cases_count,
            'directives_cases_count': directives_cases_count,
            'categories': list(category_counts),
        }, status=status.HTTP_200_OK)


class EligibleStudentsView(APIView):
    """
    Returns students the current user is authorized to raise escalations for.
    For Faculty: students in actively assigned divisions/subjects.
    For HOD: students in department.
    For Principal/Admin: all students.
    """
    permission_classes = [IsAuthenticated]

    def get(self, request):
        user = request.user
        qs = Student.objects.filter(status='ACTIVE').order_by('roll_number', 'id')
        if user.role != 'PLATFORM_ADMIN':
            # Fail closed: an account without an institution must not see any college's students.
            qs = qs.filter(institution_id=user.institution_id) if user.institution_id else qs.none()

        if user.role in ['PLATFORM_ADMIN', 'ADMIN', 'PRINCIPAL', 'INSTITUTE_OFFICE']:
            pass
        elif user.role == 'HOD':
            if user.department_id:
                qs = qs.filter(division__semester__program__department_id=user.department_id)
            else:
                qs = qs.none()
        else:
            assigned_div_ids = FacultyAssignment.objects.filter(
                faculty=user, is_active=True
            ).values_list('division_id', flat=True)
            qs = qs.filter(division_id__in=assigned_div_ids)

        search = request.query_params.get('search')
        if search:
            search = search.strip()
            qs = qs.filter(
                Q(full_name__icontains=search) |
                Q(roll_number__icontains=search) |
                Q(prn__icontains=search)
            )

        try:
            limit = max(1, min(int(request.query_params.get('limit', 50)), 100))
        except ValueError:
            limit = 50
        students = qs.select_related('division__semester__program__department')[:limit]

        data = []
        for s in students:
            prn = getattr(s, 'prn', '')
            dept = s.division.semester.program.department if s.division and s.division.semester and s.division.semester.program else None
            data.append({
                'id': s.id,
                'full_name': s.full_name,
                'roll_number': s.roll_number,
                'last_4_prn': f"...{prn[-4:]}" if len(prn) >= 4 else prn,
                'department_id': dept.id if dept else None,
                'department_name': dept.name if dept else '',
                'division_id': s.division_id,
                'division_name': s.division.name if s.division else '',
            })

        return Response(data, status=status.HTTP_200_OK)
