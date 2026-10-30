from typing import Optional
from django.utils.deprecation import MiddlewareMixin
from django.core.exceptions import PermissionDenied
from .models import Institution

def get_current_institution(request) -> Optional[Institution]:
    """
    Returns the resolved Institution instance for the current HTTP request.
    Handles DRF token-authenticated requests where request.user is populated after standard middleware.
    """
    user = getattr(request, 'user', None)
    if user and user.is_authenticated:
        is_platform_admin = getattr(user, 'role', '') == 'PLATFORM_ADMIN' or (
            user.is_superuser and getattr(user, 'institution_id', None) is None
        )
        if not is_platform_admin:
            if getattr(user, 'institution_id', None):
                inst = Institution.objects.filter(id=user.institution_id).first()
                request.institution = inst
                return inst
            request.institution = None
            return None
        else:
            requested_context = (
                request.headers.get('X-Institution-Context') or
                request.GET.get('institution_code') or
                request.GET.get('institution')
            )
            if requested_context:
                try:
                    if str(requested_context).isdigit():
                        inst = Institution.objects.filter(id=int(requested_context)).first()
                    else:
                        inst = Institution.objects.filter(code__iexact=requested_context).first() or \
                               Institution.objects.filter(slug__iexact=requested_context).first()
                    if inst:
                        request.institution = inst
                        return inst
                except Exception:
                    pass

    inst = getattr(request, 'institution', None)
    if inst:
        return inst
    
    # Public endpoint or fallback
    try:
        fallback = Institution.objects.filter(code='GCOEK').first() or Institution.objects.first()
        request.institution = fallback
        return fallback
    except Exception:
        return None

class TenantContextMiddleware(MiddlewareMixin):
    """
    Resolves and enforces the institutional tenant boundary for every HTTP request.
    Strictly prevents cross-tenant spoofing:
    - Normal institutional users (Admin, Principal, HOD, Faculty, Office) are strictly bound
      to their assigned request.user.institution.
    - Global Platform Administrators may specify an active institutional context via the
      'X-Institution-Context' header or 'institution' query parameter.
    """

    def process_request(self, request):
        request.institution = None

        # Never query DB in middleware for health, metrics, or schema endpoints
        if request.path.startswith('/api/v1/health/') or request.path.startswith('/api/v1/metrics/') or request.path.startswith('/api/v1/schema/'):
            return None

        try:
            user = getattr(request, 'user', None)
            if user and user.is_authenticated:
                is_platform_admin = getattr(user, 'role', '') == 'PLATFORM_ADMIN' or (
                    user.is_superuser and getattr(user, 'institution_id', None) is None
                )

                requested_context = (
                    request.headers.get('X-Institution-Context') or
                    request.GET.get('institution_code') or
                    request.GET.get('institution')
                )

                if is_platform_admin and requested_context:
                    if str(requested_context).isdigit():
                        inst = Institution.objects.filter(id=int(requested_context)).first()
                    else:
                        inst = Institution.objects.filter(code__iexact=requested_context).first() or \
                               Institution.objects.filter(slug__iexact=requested_context).first()
                    request.institution = inst
                elif is_platform_admin:
                    request.institution = user.institution or Institution.objects.filter(code='GCOEK').first()
                else:
                    request.institution = getattr(user, 'institution', None)
            elif request.path.startswith('/api/v1/institutions/public/current/'):
                requested_context = (
                    request.headers.get('X-Institution-Context') or
                    request.GET.get('institution_code') or
                    request.GET.get('institution')
                )
                if requested_context:
                    if str(requested_context).isdigit():
                        inst = Institution.objects.filter(id=int(requested_context)).first()
                    else:
                        inst = Institution.objects.filter(code__iexact=requested_context).first() or \
                               Institution.objects.filter(slug__iexact=requested_context).first()
                    request.institution = inst
                else:
                    request.institution = Institution.objects.filter(code='GCOEK').first()
        except Exception:
            request.institution = None
