from rest_framework import viewsets, permissions
from rest_framework.exceptions import PermissionDenied
from apps.common.permissions import IsHODOrAdminRole
from apps.common.policy import can
from .models import FacultyAssignment
from .serializers import FacultyAssignmentSerializer


class FacultyAssignmentViewSet(viewsets.ModelViewSet):
    queryset = FacultyAssignment.objects.all()
    serializer_class = FacultyAssignmentSerializer
    filterset_fields = ['faculty', 'subject', 'division', 'academic_year', 'is_primary']

    def get_queryset(self):
        user = self.request.user
        qs = FacultyAssignment.objects.all().select_related(
            'faculty', 'subject', 'subject__department', 'division', 'academic_year'
        )
        if not user or not user.is_authenticated:
            return FacultyAssignment.objects.none()
        if user.role == 'PLATFORM_ADMIN':
            return qs
        if not user.institution_id:
            return FacultyAssignment.objects.none()
        qs = qs.filter(subject__department__institution_id=user.institution_id)
        if user.role == 'FACULTY':
            return qs.filter(faculty=user)
        if user.role == 'HOD':
            if not user.department_id:
                return FacultyAssignment.objects.none()
            return qs.filter(subject__department_id=user.department_id)
        return qs

    def get_permissions(self):
        if self.action in ['create', 'update', 'partial_update', 'destroy']:
            return [IsHODOrAdminRole()]
        return [permissions.IsAuthenticated()]

    def perform_create(self, serializer):
        subject = serializer.validated_data.get('subject')
        if not can(self.request.user, 'write_master_data', subject):
            raise PermissionDenied("You are not authorized to create faculty assignments outside your department.")
        serializer.save()

    def perform_update(self, serializer):
        instance = self.get_object()
        if not can(self.request.user, 'write_master_data', instance.subject):
            raise PermissionDenied("You are not authorized to modify faculty assignments outside your department.")
        new_subject = serializer.validated_data.get('subject')
        if new_subject is not None and not can(self.request.user, 'write_master_data', new_subject):
            raise PermissionDenied("You are not authorized to reassign faculty outside your department.")
        serializer.save()

    def perform_destroy(self, instance):
        if not can(self.request.user, 'write_master_data', instance.subject):
            raise PermissionDenied("You are not authorized to delete faculty assignments outside your department.")
        instance.delete()
