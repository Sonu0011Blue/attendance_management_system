from rest_framework import viewsets, permissions
from rest_framework.exceptions import PermissionDenied
from apps.common.permissions import IsHODOrAdminRole, IsAdminRole
from apps.common.policy import can
from apps.institutions.middleware import get_current_institution
from .models import (
    Department, Program, AcademicYear, Semester, Division, Subject,
    FacultyAdviserAssignment, TimeSlotDefinition, AcademicCalendarEvent,
)
from .serializers import (
    DepartmentSerializer, ProgramSerializer, AcademicYearSerializer,
    SemesterSerializer, DivisionSerializer, SubjectSerializer,
    FacultyAdviserAssignmentSerializer, TimeSlotDefinitionSerializer,
    AcademicCalendarEventSerializer,
)

class MasterDataCacheHeaderMixin:
    """
    PERF-02 / GAP-SEC-10: Adds Cache-Control: private, max-age=3600 to authenticated master data endpoints.
    """
    def finalize_response(self, request, response, *args, **kwargs):
        response = super().finalize_response(request, response, *args, **kwargs)
        if request.method in ('GET', 'HEAD') and response.status_code == 200:
            response['Cache-Control'] = 'private, max-age=3600'
        return response

class BaseAcademicViewSet(MasterDataCacheHeaderMixin, viewsets.ModelViewSet):
    def get_permissions(self):
        if self.action in ['create', 'update', 'partial_update', 'destroy']:
            return [IsHODOrAdminRole()]
        return [permissions.IsAuthenticated()]

    def _resolve_scope_target(self, validated_data):
        for key in ('department', 'program', 'semester'):
            if key in validated_data and validated_data[key] is not None:
                return validated_data[key]
        return None

    def perform_create(self, serializer):
        target = self._resolve_scope_target(serializer.validated_data)
        if not can(self.request.user, 'write_master_data', target):
            raise PermissionDenied("You are not authorized to create academic master data outside your scope.")
        serializer.save()

    def perform_update(self, serializer):
        instance = self.get_object()
        if not can(self.request.user, 'write_master_data', instance):
            raise PermissionDenied("You are not authorized to modify academic master data outside your scope.")
        target = self._resolve_scope_target(serializer.validated_data)
        if target is not None and not can(self.request.user, 'write_master_data', target):
            raise PermissionDenied("You are not authorized to move academic master data outside your scope.")
        serializer.save()

    def perform_destroy(self, instance):
        if not can(self.request.user, 'write_master_data', instance):
            raise PermissionDenied("You are not authorized to delete academic master data outside your scope.")
        instance.delete()

class DepartmentViewSet(MasterDataCacheHeaderMixin, viewsets.ModelViewSet):
    queryset = Department.objects.all()
    serializer_class = DepartmentSerializer

    def get_queryset(self):
        user = getattr(self.request, 'user', None)
        qs = Department.objects.all()
        if user and getattr(user, 'institution', None):
            qs = qs.filter(institution=user.institution)
        elif self.request.headers.get('X-Institution-Context'):
            inst = get_current_institution(self.request)
            if inst:
                qs = qs.filter(institution=inst)
        return qs

    def perform_create(self, serializer):
        inst = get_current_institution(self.request)
        if not can(self.request.user, 'write_master_data', inst):
            raise PermissionDenied("You are not authorized to create academic years.")
        serializer.save(institution=inst)

    def perform_update(self, serializer):
        instance = self.get_object()
        if not can(self.request.user, 'write_master_data', instance):
            raise PermissionDenied("You are not authorized to modify academic years.")
        serializer.save(institution=instance.institution or get_current_institution(self.request))

    def get_permissions(self):
        if self.action in ['create', 'update', 'partial_update', 'destroy']:
            return [IsAdminRole()]
        return [permissions.IsAuthenticated()]

class ProgramViewSet(BaseAcademicViewSet):
    queryset = Program.objects.all().select_related('department')
    serializer_class = ProgramSerializer
    filterset_fields = ['department', 'is_active']

    def get_queryset(self):
        user = getattr(self.request, 'user', None)
        qs = Program.objects.all().select_related('department')
        if user and getattr(user, 'institution', None):
            qs = qs.filter(department__institution=user.institution)
        elif self.request.headers.get('X-Institution-Context'):
            inst = get_current_institution(self.request)
            if inst:
                qs = qs.filter(department__institution=inst)
        return qs

class AcademicYearViewSet(BaseAcademicViewSet):
    queryset = AcademicYear.objects.all()
    serializer_class = AcademicYearSerializer

    def get_queryset(self):
        user = getattr(self.request, 'user', None)
        qs = AcademicYear.objects.all()
        if user and getattr(user, 'institution', None):
            qs = qs.filter(institution=user.institution)
        elif self.request.headers.get('X-Institution-Context'):
            inst = get_current_institution(self.request)
            if inst:
                qs = qs.filter(institution=inst)
        return qs

    def perform_create(self, serializer):
        inst = get_current_institution(self.request)
        if not can(self.request.user, 'write_master_data', inst):
            raise PermissionDenied("You are not authorized to create academic years.")
        serializer.save(institution=inst)

    def perform_update(self, serializer):
        instance = self.get_object()
        if not can(self.request.user, 'write_master_data', instance):
            raise PermissionDenied("You are not authorized to modify academic years.")
        serializer.save(institution=instance.institution or get_current_institution(self.request))

class SemesterViewSet(BaseAcademicViewSet):
    queryset = Semester.objects.all().select_related('program', 'academic_year')
    serializer_class = SemesterSerializer
    filterset_fields = ['program', 'academic_year', 'term_type', 'is_current']

    def get_queryset(self):
        user = getattr(self.request, 'user', None)
        qs = Semester.objects.all().select_related('program', 'academic_year')
        if user and getattr(user, 'institution', None):
            qs = qs.filter(academic_year__institution=user.institution)
        elif self.request.headers.get('X-Institution-Context'):
            inst = get_current_institution(self.request)
            if inst:
                qs = qs.filter(academic_year__institution=inst)
        return qs

class DivisionViewSet(BaseAcademicViewSet):
    queryset = Division.objects.all().select_related('semester__program', 'semester__academic_year')
    serializer_class = DivisionSerializer
    filterset_fields = ['semester']

    def get_queryset(self):
        user = getattr(self.request, 'user', None)
        qs = Division.objects.all().select_related('semester__program', 'semester__academic_year')
        if user and getattr(user, 'institution', None):
            qs = qs.filter(semester__academic_year__institution=user.institution)
        elif self.request.headers.get('X-Institution-Context'):
            inst = get_current_institution(self.request)
            if inst:
                qs = qs.filter(semester__academic_year__institution=inst)
        return qs

class SubjectViewSet(BaseAcademicViewSet):
    queryset = Subject.objects.all().select_related('department', 'semester__program', 'semester__academic_year')
    serializer_class = SubjectSerializer
    filterset_fields = ['department', 'semester', 'subject_type', 'is_active']
    search_fields = ['name', 'code']

    def get_queryset(self):
        user = getattr(self.request, 'user', None)
        qs = Subject.objects.all().select_related('department', 'semester__program', 'semester__academic_year')
        if user and getattr(user, 'institution', None):
            qs = qs.filter(institution=user.institution)
        elif self.request.headers.get('X-Institution-Context'):
            inst = get_current_institution(self.request)
            if inst:
                qs = qs.filter(institution=inst)
        return qs

    def perform_create(self, serializer):
        inst = get_current_institution(self.request)
        if not can(self.request.user, 'write_master_data', inst):
            raise PermissionDenied("You are not authorized to create academic years.")
        serializer.save(institution=inst)

    def perform_update(self, serializer):
        instance = self.get_object()
        if not can(self.request.user, 'write_master_data', instance):
            raise PermissionDenied("You are not authorized to modify academic years.")
        serializer.save(institution=instance.institution or get_current_institution(self.request))


class FacultyAdviserAssignmentViewSet(BaseAcademicViewSet):
    """R6.1: Faculty Adviser assignments per division with history & effective dates."""
    queryset = FacultyAdviserAssignment.objects.all().select_related('division', 'faculty', 'institution')
    serializer_class = FacultyAdviserAssignmentSerializer
    filterset_fields = ['division', 'faculty', 'is_active']

    def get_queryset(self):
        user = getattr(self.request, 'user', None)
        qs = FacultyAdviserAssignment.objects.all().select_related('division', 'faculty', 'institution')
        if user and getattr(user, 'institution', None):
            qs = qs.filter(institution=user.institution)
        elif self.request.headers.get('X-Institution-Context'):
            inst = get_current_institution(self.request)
            if inst:
                qs = qs.filter(institution=inst)
        return qs

    def perform_create(self, serializer):
        inst = get_current_institution(self.request)
        if not can(self.request.user, 'write_master_data', inst):
            raise PermissionDenied("You are not authorized to assign faculty advisers.")
        serializer.save(institution=inst, assigned_by=self.request.user)

    def perform_update(self, serializer):
        instance = self.get_object()
        if not can(self.request.user, 'write_master_data', instance):
            raise PermissionDenied("You are not authorized to modify faculty adviser assignments.")
        serializer.save(institution=instance.institution or get_current_institution(self.request))


class TimeSlotDefinitionViewSet(BaseAcademicViewSet):
    """R6.2: Period/break master data per institution/semester."""
    queryset = TimeSlotDefinition.objects.all().select_related('semester', 'institution')
    serializer_class = TimeSlotDefinitionSerializer
    filterset_fields = ['semester', 'is_break', 'is_active']

    def get_queryset(self):
        user = getattr(self.request, 'user', None)
        qs = TimeSlotDefinition.objects.all().select_related('semester', 'institution')
        if user and getattr(user, 'institution', None):
            qs = qs.filter(institution=user.institution)
        elif self.request.headers.get('X-Institution-Context'):
            inst = get_current_institution(self.request)
            if inst:
                qs = qs.filter(institution=inst)
        return qs

    def perform_create(self, serializer):
        inst = get_current_institution(self.request)
        if not can(self.request.user, 'write_master_data', inst):
            raise PermissionDenied("You are not authorized to create time slot definitions.")
        serializer.save(institution=inst)

    def perform_update(self, serializer):
        instance = self.get_object()
        if not can(self.request.user, 'write_master_data', instance):
            raise PermissionDenied("You are not authorized to modify time slot definitions.")
        serializer.save(institution=instance.institution or get_current_institution(self.request))


class AcademicCalendarEventViewSet(BaseAcademicViewSet):
    """R6.4: Institutional academic calendar events (holidays, terms, exam periods)."""
    queryset = AcademicCalendarEvent.objects.all().select_related('academic_year', 'institution')
    serializer_class = AcademicCalendarEventSerializer
    filterset_fields = ['academic_year', 'event_type', 'blocks_classes', 'blocks_correction_clock']

    def get_queryset(self):
        user = getattr(self.request, 'user', None)
        qs = AcademicCalendarEvent.objects.all().select_related('academic_year', 'institution')
        if user and getattr(user, 'institution', None):
            qs = qs.filter(institution=user.institution)
        elif self.request.headers.get('X-Institution-Context'):
            inst = get_current_institution(self.request)
            if inst:
                qs = qs.filter(institution=inst)
        return qs

    def perform_create(self, serializer):
        inst = get_current_institution(self.request)
        if not can(self.request.user, 'write_master_data', inst):
            raise PermissionDenied("You are not authorized to create academic calendar events.")
        serializer.save(institution=inst)

    def perform_update(self, serializer):
        instance = self.get_object()
        if not can(self.request.user, 'write_master_data', instance):
            raise PermissionDenied("You are not authorized to modify academic calendar events.")
        serializer.save(institution=instance.institution or get_current_institution(self.request))
