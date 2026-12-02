from typing import Optional, Dict, Any, Tuple
from django.db import transaction
from django.utils import timezone
from django.core.exceptions import PermissionDenied, ValidationError

from apps.accounts.models import User
from apps.academics.models import Department, Division, Subject
from apps.students.models import Student
from apps.faculty.models import FacultyAssignment
from apps.notifications.models import AppNotification
from .models import (
    EscalationCase,
    EscalationActionDirective,
    EscalationComment,
    EscalationAuditLog,
)


class HierarchyResolutionError(ValueError):
    """Raised when academic hierarchy (Department/HOD/Principal) is missing for escalation routing."""
    pass


class EscalationWorkflowService:
    """
    Core Business Logic & Validated State Machine for Academic Escalations.
    Enforces RBAC scoping, upward/downward routing, and audit persistence.
    """

    ALLOWED_TRANSITIONS: Dict[str, list[str]] = {
        EscalationCase.Status.DRAFT: [
            EscalationCase.Status.SUBMITTED,
        ],
        EscalationCase.Status.SUBMITTED: [
            EscalationCase.Status.UNDER_REVIEW,
            EscalationCase.Status.INFO_REQUESTED,
            EscalationCase.Status.ACTION_ASSIGNED,
            EscalationCase.Status.ESCALATED_HOD,
            EscalationCase.Status.ESCALATED_PRINCIPAL,
            EscalationCase.Status.RESOLVED,
        ],
        EscalationCase.Status.UNDER_REVIEW: [
            EscalationCase.Status.INFO_REQUESTED,
            EscalationCase.Status.ACTION_ASSIGNED,
            EscalationCase.Status.ESCALATED_HOD,
            EscalationCase.Status.ESCALATED_PRINCIPAL,
            EscalationCase.Status.DIRECTIVE_ISSUED,
            EscalationCase.Status.RESOLVED,
        ],
        EscalationCase.Status.INFO_REQUESTED: [
            EscalationCase.Status.UNDER_REVIEW,
            EscalationCase.Status.AWAITING_FOLLOWUP,
            EscalationCase.Status.ESCALATED_HOD,
        ],
        EscalationCase.Status.ACTION_ASSIGNED: [
            EscalationCase.Status.UNDER_REVIEW,
            EscalationCase.Status.AWAITING_FOLLOWUP,
            EscalationCase.Status.DIRECTIVE_ISSUED,
            EscalationCase.Status.RESOLVED,
            EscalationCase.Status.ESCALATED_HOD,
            EscalationCase.Status.ESCALATED_PRINCIPAL,
        ],
        EscalationCase.Status.AWAITING_FOLLOWUP: [
            EscalationCase.Status.UNDER_REVIEW,
            EscalationCase.Status.ACTION_ASSIGNED,
            EscalationCase.Status.RESOLVED,
            EscalationCase.Status.ESCALATED_PRINCIPAL,
        ],
        EscalationCase.Status.ESCALATED_HOD: [
            EscalationCase.Status.UNDER_REVIEW,
            EscalationCase.Status.INFO_REQUESTED,
            EscalationCase.Status.ACTION_ASSIGNED,
            EscalationCase.Status.ESCALATED_PRINCIPAL,
            EscalationCase.Status.RESOLVED,
            EscalationCase.Status.SUBMITTED,  # Return to teacher
        ],
        EscalationCase.Status.ESCALATED_PRINCIPAL: [
            EscalationCase.Status.UNDER_REVIEW,
            EscalationCase.Status.DIRECTIVE_ISSUED,
            EscalationCase.Status.INFO_REQUESTED,
            EscalationCase.Status.RESOLVED,
            EscalationCase.Status.ESCALATED_HOD,  # Return to HOD
        ],
        EscalationCase.Status.DIRECTIVE_ISSUED: [
            EscalationCase.Status.UNDER_REVIEW,
            EscalationCase.Status.ACTION_ASSIGNED,
            EscalationCase.Status.AWAITING_FOLLOWUP,
            EscalationCase.Status.RESOLVED,
        ],
        EscalationCase.Status.RESOLVED: [
            EscalationCase.Status.REOPENED,
            EscalationCase.Status.ARCHIVED,
        ],
        EscalationCase.Status.REOPENED: [
            EscalationCase.Status.UNDER_REVIEW,
            EscalationCase.Status.ACTION_ASSIGNED,
            EscalationCase.Status.ESCALATED_HOD,
            EscalationCase.Status.ESCALATED_PRINCIPAL,
        ],
        EscalationCase.Status.ARCHIVED: [],  # Terminal
    }

    @staticmethod
    def resolve_academic_hierarchy(student: Student, division: Optional[Division] = None) -> Dict[str, Any]:
        """
        Resolves authoritative academic reporting roles for a student.
        Fails explicitly (HierarchyResolutionError) if department, HOD, or Principal
        is missing — never falls back to arbitrary departments or institutions.
        """
        div = division or student.division
        dept = None
        if div and div.semester and div.semester.program:
            dept = div.semester.program.department
        if not dept:
            raise HierarchyResolutionError(
                f"Cannot resolve academic department for student '{student.roll_number}'."
            )

        institution_id = dept.institution_id

        # 1. Class Coordinator / Faculty Adviser
        coordinator = None
        if div:
            coord_assign = (
                FacultyAssignment.objects.filter(division=div, is_primary=True, is_active=True)
                .select_related('faculty')
                .first()
            )
            if not coord_assign:
                coord_assign = (
                    FacultyAssignment.objects.filter(division=div, is_active=True)
                    .select_related('faculty')
                    .first()
                )
            if coord_assign:
                coordinator = coord_assign.faculty

        # 2. Head of Department (HOD) — strictly scoped to department & institution
        hod = User.objects.filter(
            role='HOD',
            department=dept,
            institution_id=institution_id,
            is_active=True,
        ).first()
        if not hod:
            raise HierarchyResolutionError(
                f"No active HOD configured for department '{dept.name}'."
            )

        # 3. Principal / Institutional Authority — strictly scoped to institution
        principal = (
            User.objects.filter(
                role='PRINCIPAL',
                institution_id=institution_id,
                is_active=True,
            ).first()
            or User.objects.filter(
                role='ADMIN',
                institution_id=institution_id,
                is_active=True,
            ).first()
        )
        if not principal:
            raise HierarchyResolutionError(
                f"No active Principal or Admin configured for institution of department '{dept.name}'."
            )

        return {
            'department': dept,
            'division': div,
            'class_coordinator': coordinator,
            'hod': hod,
            'principal': principal,
        }

    @classmethod
    def validate_teacher_assignment(cls, teacher: User, student: Student, subject: Optional[Subject] = None) -> bool:
        """
        Verifies that a subject teacher has an active teaching assignment
        covering the target student's division or enrolled subject.
        Admins, Principals, and HODs (in-dept) bypass this check.
        """
        if teacher.role in ['ADMIN', 'PRINCIPAL', 'INSTITUTE_OFFICE']:
            return True

        student_dept_id = None
        if student.division and student.division.semester and student.division.semester.program:
            student_dept_id = student.division.semester.program.department_id

        if teacher.role == 'HOD' and teacher.department_id and teacher.department_id == student_dept_id:
            return True

        qs = FacultyAssignment.objects.filter(
            faculty=teacher,
            is_active=True,
            division=student.division
        )
        if subject:
            qs = qs.filter(subject=subject)
        return qs.exists()

    @classmethod
    @transaction.atomic
    def create_case(
        cls,
        initiator: User,
        student: Student,
        concern_category: str,
        severity: str,
        title: str,
        description: str,
        subject: Optional[Subject] = None,
        division: Optional[Division] = None,
        actions_attempted: str = '',
        recommended_action: str = '',
        intended_recipient_role: str = 'HOD',
        is_confidential: bool = False,
        attendance_percentage: Optional[float] = None,
        lectures_conducted: int = 0,
        lectures_attended: int = 0,
        evidence_summary: str = '',
        ip_address: Optional[str] = None
    ) -> EscalationCase:
        """
        Creates and routes a new escalation case.
        """
        # Validate teacher authorization
        if initiator.role == 'FACULTY':
            is_valid = cls.validate_teacher_assignment(initiator, student, subject)
            if not is_valid:
                raise PermissionDenied(
                    f"Faculty member {initiator.full_name} is not authorized to escalate "
                    f"student {student.roll_number} outside assigned classes."
                )

        hierarchy = cls.resolve_academic_hierarchy(student, division or student.division)
        dept = hierarchy['department']

        # Determine initial recipient owner
        if intended_recipient_role == EscalationCase.EscalationLevel.FACULTY_ADVISER and hierarchy['class_coordinator']:
            current_owner = hierarchy['class_coordinator']
            current_role = EscalationCase.EscalationLevel.FACULTY_ADVISER
        elif intended_recipient_role == EscalationCase.EscalationLevel.PRINCIPAL and (severity == EscalationCase.Severity.URGENT or initiator.role == 'HOD'):
            current_owner = hierarchy['principal']
            current_role = EscalationCase.EscalationLevel.PRINCIPAL
        else:
            current_owner = hierarchy['hod']
            current_role = EscalationCase.EscalationLevel.HOD

        ref_no = EscalationCase.generate_next_reference_number()
        deadline = EscalationCase.calculate_default_deadline(severity)

        initiator_role = (
            EscalationCase.EscalationLevel.HOD if initiator.role == 'HOD'
            else EscalationCase.EscalationLevel.PRINCIPAL if initiator.role in ['PRINCIPAL', 'ADMIN']
            else EscalationCase.EscalationLevel.TEACHER
        )

        case = EscalationCase.objects.create(
            reference_number=ref_no,
            institution=getattr(student, 'institution', None),
            student=student,
            subject=subject,
            division=division or student.division,
            department=dept,
            academic_year=getattr(student.division.semester, 'academic_year', None) if student.division and student.division.semester else None,
            initiator=initiator,
            initiator_role=initiator_role,
            current_owner=current_owner,
            current_role=current_role,
            concern_category=concern_category,
            severity=severity,
            status=EscalationCase.Status.SUBMITTED,
            title=title,
            description=description,
            actions_attempted=actions_attempted,
            recommended_action=recommended_action,
            evidence_summary=evidence_summary,
            attendance_percentage=attendance_percentage,
            lectures_conducted=lectures_conducted,
            lectures_attended=lectures_attended,
            is_confidential=is_confidential,
            deadline=deadline
        )

        # Audit event
        EscalationAuditLog.objects.create(
            case=case,
            actor=initiator,
            actor_role=initiator_role,
            action='CASE_CREATED',
            from_status='',
            to_status=case.status,
            details=f"Case raised by {initiator.full_name} ({initiator_role}) for student {student.roll_number}."
                    f" Routed to {current_owner.full_name if current_owner else 'Queue'} ({current_role}).",
            ip_address=ip_address
        )

        # In-app notification to initial recipient
        if current_owner:
            AppNotification.objects.create(
                recipient=current_owner,
                category='ACTION_REQUIRED',
                severity='CRITICAL' if severity in ['HIGH', 'URGENT'] else 'INFO',
                title=f"New Academic Escalation: {case.reference_number}",
                description=f"{initiator.full_name} raised a {case.get_severity_display()} concern regarding {student.full_name} ({student.roll_number}).",
                action_url=f"/escalations?case_id={case.id}"
            )

        return case

    @classmethod
    @transaction.atomic
    def transition_status(
        cls,
        case: EscalationCase,
        actor: User,
        new_status: str,
        reason: str = '',
        reassign_to: Optional[User] = None,
        reassign_role: Optional[str] = None,
        directive_text: Optional[str] = None,
        action_type: Optional[str] = None,
        new_deadline: Optional[timezone.datetime] = None,
        resolution_outcome: str = '',
        ip_address: Optional[str] = None
    ) -> EscalationCase:
        """
        Executes a validated state transition with RBAC enforcement and audit recording.
        """
        old_status = case.status
        allowed = cls.ALLOWED_TRANSITIONS.get(old_status, [])
        if new_status not in allowed:
            raise ValidationError(
                f"Invalid transition from {old_status} to {new_status}. Allowed: {allowed}"
            )

        actor_role = (
            'PRINCIPAL' if actor.role in ['PRINCIPAL', 'ADMIN']
            else 'HOD' if actor.role == 'HOD'
            else 'FACULTY'
        )

        # Department boundary check for HOD
        if actor.role == 'HOD' and actor.department_id and case.department_id != actor.department_id:
            raise PermissionDenied("HOD cannot modify escalations outside their department.")

        # Reopen check: only HOD or Principal can reopen resolved case
        if new_status == EscalationCase.Status.REOPENED and actor.role not in ['HOD', 'PRINCIPAL', 'ADMIN']:
            raise PermissionDenied("Only HOD or Principal is authorized to reopen a resolved case.")

        # Update case properties
        case.status = new_status
        if new_deadline:
            case.deadline = new_deadline

        if reassign_to:
            case.current_owner = reassign_to
            if reassign_role:
                case.current_role = reassign_role

        # If transitioning to RESOLVED
        if new_status == EscalationCase.Status.RESOLVED:
            case.resolved_at = timezone.now()
            case.resolved_by = actor
            case.resolution_notes = reason
            case.resolution_outcome = resolution_outcome or 'INTERVENTION_COMPLETED'

        case.save()

        # If directive issued, record EscalationActionDirective
        if new_status == EscalationCase.Status.DIRECTIVE_ISSUED or directive_text:
            directive_target = reassign_to or case.current_owner or actor
            directive_target_role = reassign_role or case.current_role or 'HOD'
            EscalationActionDirective.objects.create(
                case=case,
                issued_by=actor,
                assigned_to=directive_target,
                assigned_role=directive_target_role,
                action_type=action_type or EscalationActionDirective.ActionType.DIRECT_INTERVENTION,
                directive_text=directive_text or reason,
                deadline=new_deadline or case.deadline,
                status=EscalationActionDirective.Status.PENDING
            )

        # Discussion thread note
        EscalationComment.objects.create(
            case=case,
            author=actor,
            author_role=actor_role,
            comment_type=EscalationComment.CommentType.STATUS_CHANGE,
            message=f"Status changed from {old_status} to {new_status}. {reason}".strip(),
            is_internal=False
        )

        # Audit log entry
        EscalationAuditLog.objects.create(
            case=case,
            actor=actor,
            actor_role=actor_role,
            action=f"TRANSITION_{new_status}",
            from_status=old_status,
            to_status=new_status,
            details=f"Transitioned by {actor.full_name} ({actor_role}). Reason: {reason}",
            ip_address=ip_address
        )

        # Notification to current owner or initiator
        notify_user = case.current_owner if case.current_owner and case.current_owner != actor else case.initiator
        if notify_user and notify_user != actor:
            AppNotification.objects.create(
                recipient=notify_user,
                category='ACTION_REQUIRED',
                severity='INFO',
                title=f"Escalation Updated: {case.reference_number}",
                description=f"Case {case.reference_number} transitioned to {case.get_status_display()}: {reason[:120]}",
                action_url=f"/escalations?case_id={case.id}"
            )

        return case

    @classmethod
    @transaction.atomic
    def add_comment(
        cls,
        case: EscalationCase,
        author: User,
        message: str,
        comment_type: str = EscalationComment.CommentType.GENERAL,
        is_internal: bool = False
    ) -> EscalationComment:
        """
        Adds a message to the two-way discussion thread.
        Enforces internal note restrictions (only HOD, Principal, Admin).
        """
        if is_internal and author.role not in ['HOD', 'PRINCIPAL', 'ADMIN']:
            is_internal = False  # Faculty cannot create internal confidential notes

        author_role = (
            'PRINCIPAL' if author.role in ['PRINCIPAL', 'ADMIN']
            else 'HOD' if author.role == 'HOD'
            else 'FACULTY'
        )

        comment = EscalationComment.objects.create(
            case=case,
            author=author,
            author_role=author_role,
            comment_type=comment_type,
            message=message,
            is_internal=is_internal
        )

        # If clarification reply from initiator, update status to UNDER_REVIEW if INFO_REQUESTED
        if comment_type == EscalationComment.CommentType.INFO_REPLY and case.status == EscalationCase.Status.INFO_REQUESTED:
            case.status = EscalationCase.Status.UNDER_REVIEW
            case.save(update_fields=['status', 'updated_at'])
            EscalationAuditLog.objects.create(
                case=case,
                actor=author,
                actor_role=author_role,
                action='INFO_PROVIDED',
                from_status=EscalationCase.Status.INFO_REQUESTED,
                to_status=EscalationCase.Status.UNDER_REVIEW,
                details=f"Clarification submitted by {author.full_name}."
            )

        return comment
