from rest_framework.permissions import BasePermission

class IsAdminRole(BasePermission):
    """Allows access only to users with the ADMIN role or superusers."""
    def has_permission(self, request, view):
        return bool(
            request.user and
            request.user.is_authenticated and
            (request.user.role == 'ADMIN' or request.user.is_superuser)
        )

class IsHODRole(BasePermission):
    """Allows access only to users with the HOD role."""
    def has_permission(self, request, view):
        return bool(
            request.user and
            request.user.is_authenticated and
            (request.user.role == 'HOD' or request.user.is_superuser)
        )

class IsFacultyRole(BasePermission):
    """Allows access only to users with the FACULTY role."""
    def has_permission(self, request, view):
        return bool(
            request.user and
            request.user.is_authenticated and
            request.user.role == 'FACULTY'
        )

class IsPrincipalRole(BasePermission):
    """Allows access only to users with the PRINCIPAL role."""
    def has_permission(self, request, view):
        return bool(
            request.user and
            request.user.is_authenticated and
            (request.user.role == 'PRINCIPAL' or request.user.is_superuser)
        )

class IsInstituteOfficeRole(BasePermission):
    """Allows access only to users with the INSTITUTE_OFFICE role."""
    def has_permission(self, request, view):
        return bool(
            request.user and
            request.user.is_authenticated and
            (request.user.role == 'INSTITUTE_OFFICE' or request.user.is_superuser)
        )

class IsHODOrAdminRole(BasePermission):
    """Allows access to HOD or Admin roles."""
    def has_permission(self, request, view):
        return bool(
            request.user and
            request.user.is_authenticated and
            (request.user.role in ['ADMIN', 'HOD'] or request.user.is_superuser)
        )

class IsPrincipalOrAdminRole(BasePermission):
    """Allows access to Principal or Admin roles."""
    def has_permission(self, request, view):
        return bool(
            request.user and
            request.user.is_authenticated and
            (request.user.role in ['ADMIN', 'PRINCIPAL'] or request.user.is_superuser)
        )

class IsOfficeOrAdminRole(BasePermission):
    """Allows access to Institute Office or Admin roles."""
    def has_permission(self, request, view):
        return bool(
            request.user and
            request.user.is_authenticated and
            (request.user.role in ['ADMIN', 'INSTITUTE_OFFICE'] or request.user.is_superuser)
        )

class IsInstitutionalExecutiveRole(BasePermission):
    """Allows access to institutional executives: Admin and Principal."""
    def has_permission(self, request, view):
        return bool(
            request.user and
            request.user.is_authenticated and
            (request.user.role in ['ADMIN', 'PRINCIPAL'] or request.user.is_superuser)
        )

class IsAcademicLeadershipRole(BasePermission):
    """Allows access to Academic Leadership: Admin, Principal, HOD."""
    def has_permission(self, request, view):
        return bool(
            request.user and
            request.user.is_authenticated and
            (request.user.role in ['ADMIN', 'PRINCIPAL', 'HOD'] or request.user.is_superuser)
        )

class IsInstitutionalOversightRole(BasePermission):
    """Allows access to institution-wide oversight: Admin, Principal, Institute Office."""
    def has_permission(self, request, view):
        return bool(
            request.user and
            request.user.is_authenticated and
            (request.user.role in ['ADMIN', 'PRINCIPAL', 'INSTITUTE_OFFICE'] or request.user.is_superuser)
        )

class IsAuditViewerRole(BasePermission):
    """Allows viewing audit entries: Admin, Principal, HOD (scoped in queryset)."""
    def has_permission(self, request, view):
        return bool(
            request.user and
            request.user.is_authenticated and
            (request.user.role in ['ADMIN', 'PRINCIPAL', 'HOD', 'PLATFORM_ADMIN'] or request.user.is_superuser)
        )

class IsFacultyOrHODOrAdminRole(BasePermission):
    """Allows access to all valid institutional staff roles."""
    def has_permission(self, request, view):
        return bool(
            request.user and
            request.user.is_authenticated and
            (request.user.role in ['ADMIN', 'HOD', 'FACULTY', 'PRINCIPAL', 'INSTITUTE_OFFICE'] or request.user.is_superuser)
        )

IsStaffRole = IsFacultyOrHODOrAdminRole
