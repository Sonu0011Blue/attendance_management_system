from rest_framework import viewsets, permissions
from apps.common.permissions import IsHODOrAdminRole, IsAdminRole
from apps.institutions.middleware import get_current_institution
from .models import Department, Program, AcademicYear, Semester, Division, Subject
from .serializers import (
    DepartmentSerializer, ProgramSerializer, AcademicYearSerializer,
    SemesterSerializer, DivisionSerializer, SubjectSerializer
)

class MasterDataCacheHeaderMixin:
    """
    PERF-02: Adds Cache-Control: public, max-age=3600 to static master data endpoints.
    Allows clients and proxies to cache academic departments, programs, semesters, and subjects.
    """
    def finalize_response(self, request, response, *args, **kwargs):
        response = super().finalize_response(request, response, *args, **kwargs)
        if request.method in ('GET', 'HEAD') and response.status_code == 200:
            response['Cache-Control'] = 'public, max-age=3600'
        return response

class BaseAcademicViewSet(MasterDataCacheHeaderMixin, viewsets.ModelViewSet):
    def get_permissions(self):
        if self.action in ['create', 'update', 'partial_update', 'destroy']:
            return [IsHODOrAdminRole()]
        return [permissions.IsAuthenticated()]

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
        serializer.save(institution=inst)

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
        serializer.save(institution=inst)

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
    queryset = Division.objects.all().select_related('semester')
    serializer_class = DivisionSerializer
    filterset_fields = ['semester']

    def get_queryset(self):
        user = getattr(self.request, 'user', None)
        qs = Division.objects.all().select_related('semester')
        if user and getattr(user, 'institution', None):
            qs = qs.filter(semester__academic_year__institution=user.institution)
        elif self.request.headers.get('X-Institution-Context'):
            inst = get_current_institution(self.request)
            if inst:
                qs = qs.filter(semester__academic_year__institution=inst)
        return qs

class SubjectViewSet(BaseAcademicViewSet):
    queryset = Subject.objects.all().select_related('department', 'semester')
    serializer_class = SubjectSerializer
    filterset_fields = ['department', 'semester', 'subject_type', 'is_active']
    search_fields = ['name', 'code']

    def get_queryset(self):
        user = getattr(self.request, 'user', None)
        qs = Subject.objects.all().select_related('department', 'semester')
        if user and getattr(user, 'institution', None):
            qs = qs.filter(institution=user.institution)
        elif self.request.headers.get('X-Institution-Context'):
            inst = get_current_institution(self.request)
            if inst:
                qs = qs.filter(institution=inst)
        return qs

    def perform_create(self, serializer):
        inst = get_current_institution(self.request)
        serializer.save(institution=inst)
