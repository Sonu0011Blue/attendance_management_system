from rest_framework import viewsets
from apps.common.permissions import IsAuditViewerRole
from .models import AuditEntry
from .serializers import AuditEntrySerializer

class AuditEntryViewSet(viewsets.ReadOnlyModelViewSet):
    queryset = AuditEntry.objects.all().select_related('actor', 'actor__department', 'institution')
    serializer_class = AuditEntrySerializer
    permission_classes = [IsAuditViewerRole]
    filterset_fields = ['action_type', 'entity_name', 'actor']
    search_fields = ['reason', 'entity_id']

    def get_queryset(self):
        user = getattr(self.request, 'user', None)
        if not user or not user.is_authenticated:
            return AuditEntry.objects.none()
        qs = AuditEntry.objects.all().select_related('actor', 'actor__department', 'institution')
        if user.role == 'PLATFORM_ADMIN':
            return qs
        if not user.institution_id:
            return AuditEntry.objects.none()
        qs = qs.filter(institution_id=user.institution_id)
        if user.role in ('ADMIN', 'PRINCIPAL'):
            return qs
        if user.role == 'HOD':
            if not user.department_id:
                return AuditEntry.objects.none()
            return qs.filter(actor__department_id=user.department_id)
        return AuditEntry.objects.none()
