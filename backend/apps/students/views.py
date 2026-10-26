from rest_framework import viewsets, permissions, status
from rest_framework.views import APIView
from rest_framework.response import Response
from rest_framework.parsers import MultiPartParser, FormParser
from drf_spectacular.utils import extend_schema
from apps.common.permissions import IsAdminRole, IsHODOrAdminRole, IsAuditViewerRole
from .models import Student, StudentImportLog
from .serializers import (
    ClassroomStudentSerializer, AdminStudentSerializer,
    StudentImportSerializer, StudentImportLogSerializer
)
from .services import parse_student_file

class StudentViewSet(viewsets.ModelViewSet):
    queryset = Student.objects.all().select_related('division')
    filterset_fields = ['division', 'status']
    search_fields = ['roll_number', 'full_name', 'prn']

    def get_queryset(self):
        user = getattr(self.request, 'user', None)
        qs = Student.objects.all().select_related('division')

        # Filter by query parameters
        req = getattr(self, 'request', None)
        if req:
            div_param = req.query_params.get('division')
            if div_param:
                qs = qs.filter(division_id=div_param)
            status_param = req.query_params.get('status')
            if status_param:
                qs = qs.filter(status=status_param)

        if user and getattr(user, 'role', None) == 'FACULTY':
            from apps.faculty.models import FacultyAssignment
            from apps.timetable.models import LectureSession, TimetableSlot

            assigned_div_ids = set(
                FacultyAssignment.objects.filter(faculty=user).values_list('division_id', flat=True)
            ) | set(
                LectureSession.objects.filter(faculty=user).values_list('division_id', flat=True)
            ) | set(
                TimetableSlot.objects.filter(faculty=user).values_list('division_id', flat=True)
            )
            if assigned_div_ids:
                return qs.filter(division_id__in=assigned_div_ids)
            elif getattr(user, 'department', None):
                return qs.filter(division__semester__program__department=user.department)
        return qs

    def get_serializer_class(self):
        # Faculty receives privacy-protected classroom serializer (no full PRN)
        user = getattr(self.request, 'user', None)
        if user and getattr(user, 'role', None) == 'FACULTY':
            return ClassroomStudentSerializer
        return AdminStudentSerializer

    def get_permissions(self):
        if self.action in ['create', 'update', 'partial_update', 'destroy']:
            return [IsAdminRole()]
        return [permissions.IsAuthenticated()]

    def get_object(self):
        lookup_url_kwarg = self.lookup_url_kwarg or self.lookup_field
        val = self.kwargs.get(lookup_url_kwarg)
        qs = self.filter_queryset(self.get_queryset())
        if str(val).isdigit():
            obj = qs.filter(pk=int(val)).first()
            if obj:
                self.check_object_permissions(self.request, obj)
                return obj
        obj = qs.filter(prn=val).first()
        if obj:
            self.check_object_permissions(self.request, obj)
            return obj
        from rest_framework.exceptions import NotFound
        raise NotFound(f"Student with identifier '{val}' not found.")

    def perform_update(self, serializer):
        instance = self.get_object()
        old_status = instance.status
        updated = serializer.save()
        if old_status != updated.status:
            from apps.audit.services import log_audit_entry
            reason = self.request.data.get('reason', '') if hasattr(self, 'request') and self.request else ''
            client_ip = self.request.META.get('REMOTE_ADDR', '') if hasattr(self, 'request') and self.request else ''
            log_audit_entry(
                actor=self.request.user if hasattr(self, 'request') and self.request else None,
                action_type='UPDATE',
                entity_name='Student',
                entity_id=updated.prn,
                old_values={'status': old_status},
                new_values={'status': updated.status},
                reason=reason or f"Student status changed from {old_status} to {updated.status}",
                client_ip=client_ip
            )

class StudentImportView(APIView):
    permission_classes = [IsAdminRole]
    parser_classes = [MultiPartParser, FormParser]

    @extend_schema(request=StudentImportSerializer, responses={200: dict, 400: dict})
    def post(self, request):
        serializer = StudentImportSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        file_obj = serializer.validated_data['file']
        division_id = serializer.validated_data.get('division_id')
        dry_run = serializer.validated_data.get('dry_run', False)

        try:
            result = parse_student_file(
                file_obj=file_obj,
                default_division_id=division_id,
                uploaded_by=request.user,
                dry_run=dry_run
            )
            return Response({'success': True, 'data': result}, status=status.HTTP_200_OK)
        except Exception as e:
            return Response({
                'success': False,
                'error': {
                    'code': 'IMPORT_FAILED',
                    'message': f"Failed to parse student roster: {str(e)}"
                }
            }, status=status.HTTP_400_BAD_REQUEST)

class StudentImportLogViewSet(viewsets.ReadOnlyModelViewSet):
    queryset = StudentImportLog.objects.all().select_related('uploaded_by')
    serializer_class = StudentImportLogSerializer
    permission_classes = [IsAuditViewerRole]
