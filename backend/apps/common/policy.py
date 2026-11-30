"""
Centralized, fail-closed, object-level authorization policy (R1.2).

Enforces docs/requirements/AUTHORIZATION_MATRIX.md across all AMS subsystems.
Any missing institution or department scope attribute on a non-PLATFORM_ADMIN
actor or target object fails closed (returns False).
"""

from __future__ import annotations

from dataclasses import dataclass
from typing import Any, FrozenSet, Optional


@dataclass(frozen=True)
class UserScope:
    user_id: Optional[int]
    role: str
    is_authenticated: bool
    is_platform_admin: bool
    institution_id: Optional[int]
    primary_department_id: Optional[int]
    department_ids: FrozenSet[int]
    taught_division_ids: FrozenSet[int]
    advised_division_ids: FrozenSet[int]
    taught_subject_ids: FrozenSet[int]


def user_scope(user: Any) -> UserScope:
    """Compute the immutable authorization scope for a user."""
    if not user or not getattr(user, "is_authenticated", False):
        return UserScope(
            user_id=None,
            role="ANONYMOUS",
            is_authenticated=False,
            is_platform_admin=False,
            institution_id=None,
            primary_department_id=None,
            department_ids=frozenset(),
            taught_division_ids=frozenset(),
            advised_division_ids=frozenset(),
            taught_subject_ids=frozenset(),
        )

    role = getattr(user, "role", "FACULTY") or "FACULTY"
    is_platform_admin = role == "PLATFORM_ADMIN"
    inst_id = getattr(user, "institution_id", None)
    primary_dept_id = getattr(user, "department_id", None)

    dept_ids = set()
    if primary_dept_id is not None:
        dept_ids.add(primary_dept_id)

    taught_divs = set()
    advised_divs = set()
    taught_subjs = set()

    if role == "FACULTY" and getattr(user, "id", None) is not None:
        try:
            from apps.faculty.models import FacultyAssignment

            assignments = FacultyAssignment.objects.filter(
                faculty_id=user.id, is_active=True
            ).select_related("division", "subject")
            for a in assignments:
                if a.division_id:
                    taught_divs.add(a.division_id)
                    if getattr(a, "is_primary", False):
                        advised_divs.add(a.division_id)
                    if a.division and getattr(a.division, "department_id", None):
                        dept_ids.add(a.division.department_id)
                if a.subject_id:
                    taught_subjs.add(a.subject_id)
        except Exception:
            pass

        # Explicit FacultyAdviserAssignment if present (R6.1)
        try:
            from apps.academics.models import FacultyAdviserAssignment

            for adv in FacultyAdviserAssignment.objects.filter(
                faculty_id=user.id, is_active=True
            ):
                if adv.division_id:
                    advised_divs.add(adv.division_id)
        except Exception:
            pass

    return UserScope(
        user_id=getattr(user, "id", None),
        role=role,
        is_authenticated=True,
        is_platform_admin=is_platform_admin,
        institution_id=inst_id,
        primary_department_id=primary_dept_id,
        department_ids=frozenset(dept_ids),
        taught_division_ids=frozenset(taught_divs),
        advised_division_ids=frozenset(advised_divs),
        taught_subject_ids=frozenset(taught_subjs),
    )


def resolve_object_institution_id(obj: Any) -> Optional[int]:
    """Resolve institution_id for any domain object. Returns None if unresolvable."""
    if obj is None:
        return None
    # Institution itself
    if obj.__class__.__name__ == "Institution":
        return getattr(obj, "id", None)
    inst_id = getattr(obj, "institution_id", None)
    if inst_id is not None:
        return inst_id
    # Traverse common relations
    for attr in ("department", "session", "correction_request", "attendance_record", "record", "division", "program", "semester", "student", "proposal"):
        rel = getattr(obj, attr, None)
        if rel is not None and rel is not obj:
            res = resolve_object_institution_id(rel)
            if res is not None:
                return res
    return None


def resolve_object_department_id(obj: Any) -> Optional[int]:
    """Resolve department_id for any domain object. Returns None if unresolvable."""
    if obj is None:
        return None
    if obj.__class__.__name__ == "Department":
        return getattr(obj, "id", None)
    dept_id = getattr(obj, "department_id", None)
    if dept_id is not None:
        return dept_id
    for attr in ("division", "subject", "program", "semester", "session", "correction_request", "attendance_record", "record", "student", "proposal", "actor"):
        rel = getattr(obj, attr, None)
        if rel is not None and rel is not obj:
            res = resolve_object_department_id(rel)
            if res is not None:
                return res
    return None


def same_institution(scope: UserScope, obj: Any) -> bool:
    """Fail-closed institution check."""
    if scope.is_platform_admin:
        return True
    obj_inst = resolve_object_institution_id(obj)
    if scope.institution_id is None or obj_inst is None:
        return False
    return scope.institution_id == obj_inst


def same_department(scope: UserScope, obj: Any) -> bool:
    """Fail-closed department check."""
    obj_dept = resolve_object_department_id(obj)
    if scope.primary_department_id is None or obj_dept is None:
        return False
    return scope.primary_department_id == obj_dept


def can(user: Any, action: str, obj: Any = None, *, extra: Optional[dict] = None) -> bool:
    """
    Central authorization predicate.
    Returns True if `user` is permitted to perform `action` on `obj`, else False.
    """
    scope = user_scope(user)
    if not scope.is_authenticated:
        return False

    role = scope.role
    extra = extra or {}

    # Global platform admin is allowed on platform-level and cross-inst reads,
    # but does NOT bypass academic finalized-attendance immutability.
    if scope.is_platform_admin and action not in (
        "write_attendance_draft",
        "submit_correction",
        "review_correction",
        "respond_proposal_slot",
    ):
        return True

    # Fail-closed institution check whenever an object is provided
    if obj is not None and not same_institution(scope, obj):
        return False

    # 1. LectureSession & Attendance
    if action == "view_session":
        if role in ("ADMIN", "PRINCIPAL", "INSTITUTE_OFFICE"):
            return True
        if role == "HOD":
            return same_department(scope, obj)
        if role == "FACULTY":
            return obj is not None and getattr(obj, "faculty_id", None) == scope.user_id
        return False

    if action == "write_attendance_draft":
        # Only assigned faculty (or explicitly authorized substitute) may write attendance
        if role != "FACULTY" or obj is None:
            return False
        return getattr(obj, "faculty_id", None) == scope.user_id

    # 2. Corrections
    if action == "submit_correction":
        if obj is None:
            return False
        # obj is AttendanceRecord or LectureSession
        session = getattr(obj, "session", obj)
        if role == "FACULTY":
            return getattr(session, "faculty_id", None) == scope.user_id
        if role == "HOD":
            return same_department(scope, session)
        return False

    if action == "review_correction":
        if obj is None:
            return False
        if role == "HOD":
            return same_department(scope, obj)
        if role == "PRINCIPAL":
            # Principal can review institution-scoped pending or escalated corrections
            return getattr(obj, "status", None) in ("PENDING", "INFO_REQUESTED", "ESCALATED")
        return False

    if action == "download_evidence":
        if obj is None:
            return False
        if role in ("ADMIN", "PRINCIPAL"):
            return True
        if role == "HOD":
            return same_department(scope, obj)
        if role == "FACULTY":
            req_by = getattr(obj, "requested_by_id", None)
            if req_by is None and hasattr(obj, "correction_request"):
                req_by = getattr(obj.correction_request, "requested_by_id", None)
            rec = getattr(obj, "attendance_record", None) or getattr(obj, "record", None)
            if rec is None and hasattr(obj, "correction_request"):
                rec = getattr(obj.correction_request, "attendance_record", None) or getattr(obj.correction_request, "record", None)
            sess_fac = getattr(getattr(rec, "session", None), "faculty_id", None)
            return scope.user_id in (req_by, sess_fac)
        return False

    # 3. Students & Reports
    if action in ("view_student", "view_report"):
        if role in ("ADMIN", "PRINCIPAL", "INSTITUTE_OFFICE"):
            return True
        if role == "HOD":
            return obj is None or same_department(scope, obj)
        if role == "FACULTY":
            if obj is None:
                return False
            div_id = getattr(obj, "division_id", None)
            if div_id is None and obj.__class__.__name__ == "Division":
                div_id = getattr(obj, "id", None)
            if div_id is not None:
                return div_id in scope.taught_division_ids or div_id in scope.advised_division_ids
            return False
        return False

    if action == "view_executive_report":
        return role in ("ADMIN", "PRINCIPAL")

    # 4. Academic Master Data & Faculty Assignments
    if action == "write_master_data":
        if role == "ADMIN":
            return True
        if role == "HOD":
            return obj is not None and same_department(scope, obj)
        return False

    if action == "manage_rooms":
        return role in ("ADMIN", "INSTITUTE_OFFICE")

    # 5. Timetable Proposals
    if action == "view_proposal":
        if role in ("ADMIN", "PRINCIPAL", "INSTITUTE_OFFICE"):
            return True
        if role == "HOD":
            return obj is not None and same_department(scope, obj)
        if role == "FACULTY":
            if obj is None:
                return False
            return any(
                isinstance(s, dict) and s.get("faculty_id") == scope.user_id
                for s in (getattr(obj, "proposed_slots", None) or [])
            )
        return False

    if action in ("create_proposal", "edit_proposal", "delete_proposal"):
        if role == "ADMIN":
            return True
        if role == "HOD":
            if obj is None:
                # Creating a proposal: check target department_id in extra
                target_dept = extra.get("department_id")
                return target_dept is not None and scope.primary_department_id == int(target_dept)
            return same_department(scope, obj)
        return False

    if action == "respond_proposal_slot":
        if role != "FACULTY" or obj is None:
            return False
        return getattr(obj, "faculty_id", None) == scope.user_id

    if action == "validate_proposal_rooms":
        return role in ("ADMIN", "INSTITUTE_OFFICE")

    if action == "publish_proposal":
        if role in ("ADMIN", "PRINCIPAL", "INSTITUTE_OFFICE"):
            return True
        if role == "HOD":
            return obj is not None and same_department(scope, obj)
        return False

    # 6. Interventions
    if action == "send_intervention":
        if role in ("ADMIN", "PRINCIPAL"):
            return True
        if role == "HOD":
            return obj is not None and same_department(scope, obj)
        if role == "FACULTY":
            if obj is None:
                return False
            div_id = getattr(obj, "division_id", None)
            return div_id in scope.taught_division_ids or div_id in scope.advised_division_ids
        return False

    # 7. Escalations
    if action in ("view_escalation", "mutate_escalation"):
        if obj is None:
            return False
        if role in ("ADMIN", "PRINCIPAL"):
            return True
        if role == "HOD":
            return same_department(scope, obj)
        if role == "INSTITUTE_OFFICE":
            return scope.user_id in (
                getattr(obj, "current_owner_id", None),
                getattr(obj, "initiator_id", None),
                getattr(obj, "assigned_to_id", None),
                getattr(obj, "created_by_id", None),
            )
        if role == "FACULTY":
            if scope.user_id in (
                getattr(obj, "current_owner_id", None),
                getattr(obj, "initiator_id", None),
                getattr(obj, "assigned_to_id", None),
                getattr(obj, "created_by_id", None),
            ):
                return True
            student = getattr(obj, "student", None)
            div_id = getattr(student, "division_id", None) if student else None
            return div_id is not None and div_id in scope.advised_division_ids
        return False

    # 8. Audit Logs
    if action == "view_audit":
        if role in ("ADMIN", "PRINCIPAL"):
            return True
        if role == "HOD":
            return obj is None or same_department(scope, obj)
        return False

    # 9. User Management & Role Assignment
    if action == "manage_user":
        return role == "ADMIN"

    if action == "assign_role":
        target_role = extra.get("target_role")
        if target_role == "PLATFORM_ADMIN":
            return scope.is_platform_admin
        return role == "ADMIN"

    return False
