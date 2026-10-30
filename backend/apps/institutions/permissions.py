from rest_framework.permissions import BasePermission
from .middleware import get_current_institution

class IsPlatformAdmin(BasePermission):
    """
    Grants access exclusively to global Platform Administrators.
    Required for institution registration, onboarding, and platform-wide monitoring.
    """
    def has_permission(self, request, view):
        user = getattr(request, 'user', None)
        if not (user and user.is_authenticated):
            return False
        return bool(
            getattr(user, 'role', '') == 'PLATFORM_ADMIN' or
            (user.is_superuser and getattr(user, 'institution_id', None) is None)
        )


class IsInstitutionAdmin(BasePermission):
    """
    Grants access to Institution Administrators for their own college,
    or Platform Administrators acting within the college context.
    """
    def has_permission(self, request, view):
        user = getattr(request, 'user', None)
        if not (user and user.is_authenticated):
            return False

        if getattr(user, 'role', '') == 'PLATFORM_ADMIN' or user.is_superuser:
            return True

        if getattr(user, 'role', '') == 'ADMIN':
            inst = get_current_institution(request)
            return bool(inst and user.institution_id == inst.id)

        return False

    def has_object_permission(self, request, view, obj):
        user = getattr(request, 'user', None)
        if getattr(user, 'role', '') == 'PLATFORM_ADMIN' or user.is_superuser:
            return True

        obj_inst = getattr(obj, 'institution', None) or getattr(obj, 'institution_id', None)
        if obj_inst is not None:
            obj_inst_id = obj_inst.id if hasattr(obj_inst, 'id') else obj_inst
            return user.institution_id == obj_inst_id
        return True


class IsTenantMember(BasePermission):
    """
    Verifies that the authenticated user belongs to the active tenant institution.
    """
    def has_permission(self, request, view):
        user = getattr(request, 'user', None)
        if not (user and user.is_authenticated):
            return False

        if getattr(user, 'role', '') == 'PLATFORM_ADMIN' or user.is_superuser:
            return True

        inst = get_current_institution(request)
        return bool(inst and user.institution_id == inst.id)
