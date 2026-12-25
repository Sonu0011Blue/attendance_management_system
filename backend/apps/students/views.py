from datetime import date
from django.http import HttpResponse
from django.db.models import Q
from django.utils import timezone
from rest_framework import viewsets, permissions, status
from rest_framework.decorators import action
from rest_framework.views import APIView
from rest_framework.response import Response
from rest_framework.parsers import MultiPartParser, FormParser
from rest_framework.renderers import JSONRenderer
from drf_spectacular.utils import extend_schema

from apps.common.permissions import IsAdminRole, IsStaffRole, IsAuditViewerRole
from apps.institutions.middleware import get_current_institution
from apps.academics.models import AcademicYear, Department, Program, Semester, Division
from .models import Student, StudentImportLog, GuardianContact
from .serializers import (
    ClassroomStudentSerializer, AdminStudentSerializer,
    StudentImportSerializer, StudentImportLogSerializer, GuardianContactSerializer,
)
from .services import parse_student_file
from .history_services import (
    check_student_access,
    get_student_detailed_profile,
    get_student_timeline,
    generate_student_csv_export,
    generate_student_pdf_export
)


class StudentViewSet(viewsets.ModelViewSet):
    queryset = Student.objects.all().select_related(
        'division',
        'division__semester',
        'division__semester__academic_year',
        'division__semester__program',
        'division__semester__program__department'
    )
    filterset_fields = ['division', 'status']
    search_fields = ['roll_number', 'full_name', 'prn']

    def get_queryset(self):
        user = getattr(self.request, 'user', None)
        qs = Student.objects.all().select_related(
            'division',
            'division__semester',
            'division__semester__academic_year',
            'division__semester__program',
            'division__semester__program__department'
        )

        # Multi-tenancy isolation
        if user and getattr(user, 'institution', None):
            qs = qs.filter(institution=user.institution)
        elif self.request.headers.get('X-Institution-Context'):
            inst = get_current_institution(self.request)
            if inst:
                qs = qs.filter(institution=inst)

        # Role-based scoping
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
                qs = qs.filter(division_id__in=assigned_div_ids)
            elif getattr(user, 'department', None):
                qs = qs.filter(division__semester__program__department=user.department)
        elif user and getattr(user, 'role', None) == 'HOD' and getattr(user, 'department_id', None):
            qs = qs.filter(division__semester__program__department_id=user.department_id)

        # Extended filters from query params
        req = getattr(self, 'request', None)
        if req:
            dept_param = req.query_params.get('department') or req.query_params.get('department_id')
            if dept_param:
                if str(dept_param).isdigit():
                    qs = qs.filter(division__semester__program__department_id=int(dept_param))
                else:
                    qs = qs.filter(division__semester__program__department__code__iexact=dept_param)

            prog_param = req.query_params.get('program') or req.query_params.get('program_id')
            if prog_param:
                if str(prog_param).isdigit():
                    qs = qs.filter(division__semester__program_id=int(prog_param))
                else:
                    qs = qs.filter(division__semester__program__code__iexact=prog_param)

            ay_param = req.query_params.get('academic_year') or req.query_params.get('academic_year_id')
            if ay_param:
                if str(ay_param).isdigit():
                    qs = qs.filter(division__semester__academic_year_id=int(ay_param))
                else:
                    qs = qs.filter(division__semester__academic_year__name__iexact=ay_param)

            sem_param = req.query_params.get('semester') or req.query_params.get('semester_id')
            if sem_param:
                if str(sem_param).isdigit():
                    qs = qs.filter(Q(division__semester_id=int(sem_param)) | Q(division__semester__semester_number=int(sem_param)))

            yos_param = req.query_params.get('year_of_study')
            if yos_param and str(yos_param).isdigit():
                yos = int(yos_param)
                # Year 1: Sem 1, 2; Year 2: Sem 3, 4; Year 3: Sem 5, 6; Year 4: Sem 7, 8
                min_sem = (yos * 2) - 1
                max_sem = yos * 2
                qs = qs.filter(division__semester__semester_number__in=[min_sem, max_sem])

            div_param = req.query_params.get('division') or req.query_params.get('division_id')
            if div_param:
                if str(div_param).isdigit():
                    qs = qs.filter(division_id=int(div_param))
                else:
                    qs = qs.filter(division__name__iexact=div_param)

            batch_param = req.query_params.get('batch')
            if batch_param and batch_param.strip() and batch_param.upper() != 'ALL':
                qs = qs.filter(batch__iexact=batch_param.strip())

            status_param = req.query_params.get('status')
            if status_param and status_param.upper() != 'ALL':
                qs = qs.filter(status=status_param.upper())

            # Search across roll number, full name, PRN, email
            q_param = req.query_params.get('q') or req.query_params.get('search')
            if q_param and q_param.strip():
                term = q_param.strip()
                qs = qs.filter(
                    Q(roll_number__icontains=term) |
                    Q(full_name__icontains=term) |
                    Q(prn__icontains=term) |
                    Q(official_email__icontains=term)
                )

        return qs

    def perform_create(self, serializer):
        inst = get_current_institution(self.request)
        serializer.save(institution=inst)

    def get_serializer(self, *args, **kwargs):
        if kwargs.get('many') and args:
            # Calculate the whole page at once; per-student calculation takes ~1,600 queries for 200 rows.
            from apps.attendance.services import calculate_bulk_student_attendance
            students = list(args[0])
            by_institution = {}
            for student in students:
                by_institution.setdefault(student.institution_id, []).append(student)
            metrics = {}
            for group in by_institution.values():
                metrics.update(calculate_bulk_student_attendance(group))
            kwargs['context'] = {**self.get_serializer_context(), 'attendance_metrics': metrics}
            args = (students, *args[1:])
        return super().get_serializer(*args, **kwargs)

    def get_serializer_class(self):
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


class StudentFilterOptionsView(APIView):
    """
    Returns available filter dimensions (academic years, departments, programs,
    semesters, divisions, batches, statuses, risk categories) strictly scoped to user role.
    """
    permission_classes = [permissions.IsAuthenticated]

    def get(self, request):
        user = request.user
        role = getattr(user, 'role', 'FACULTY')

        inst = getattr(user, 'institution', None) or get_current_institution(request)

        # Academic Years
        ay_qs = AcademicYear.objects.all()
        if inst:
            ay_qs = ay_qs.filter(institution=inst)
        academic_years = [
            {'id': ay.id, 'name': ay.name, 'is_current': ay.is_current}
            for ay in ay_qs.order_by('-start_date')
        ]

        # Departments
        dept_qs = Department.objects.filter(is_active=True)
        if inst:
            dept_qs = dept_qs.filter(institution=inst)
        if role == 'HOD' and getattr(user, 'department_id', None):
            dept_qs = dept_qs.filter(id=user.department_id)
        departments = [
            {'id': d.id, 'code': d.code, 'name': d.name}
            for d in dept_qs.order_by('name')
        ]

        # Programs
        prog_qs = Program.objects.filter(is_active=True)
        if inst:
            prog_qs = prog_qs.filter(department__institution=inst)
        if role == 'HOD' and getattr(user, 'department_id', None):
            prog_qs = prog_qs.filter(department_id=user.department_id)
        programs = [
            {'id': p.id, 'code': p.code, 'name': p.name, 'department_id': p.department_id}
            for p in prog_qs.order_by('name')
        ]

        # Semesters
        sem_qs = Semester.objects.all().select_related('program', 'academic_year')
        if inst:
            sem_qs = sem_qs.filter(program__department__institution=inst)
        if role == 'HOD' and getattr(user, 'department_id', None):
            sem_qs = sem_qs.filter(program__department_id=user.department_id)
        semesters = [
            {
                'id': s.id,
                'semester_number': s.semester_number,
                'term_type': s.term_type,
                'is_current': s.is_current,
                'program_id': s.program_id,
                'academic_year_id': s.academic_year_id,
            }
            for s in sem_qs.order_by('semester_number')
        ]

        # Divisions
        div_qs = Division.objects.all().select_related('semester__program__department')
        if inst:
            div_qs = div_qs.filter(semester__program__department__institution=inst)
        if role == 'HOD' and getattr(user, 'department_id', None):
            div_qs = div_qs.filter(semester__program__department_id=user.department_id)
        elif role == 'FACULTY':
            from apps.faculty.models import FacultyAssignment
            from apps.timetable.models import LectureSession, TimetableSlot
            assigned_div_ids = set(
                FacultyAssignment.objects.filter(faculty=user).values_list('division_id', flat=True)
            ) | set(
                LectureSession.objects.filter(faculty=user).values_list('division_id', flat=True)
            ) | set(
                TimetableSlot.objects.filter(faculty=user).values_list('division_id', flat=True)
            )
            div_qs = div_qs.filter(id__in=assigned_div_ids)

        divisions = [
            {
                'id': d.id,
                'name': d.name,
                'semester_id': d.semester_id,
            }
            for d in div_qs.order_by('name')
        ]

        # Batches
        batches = list(
            Student.objects.exclude(batch='').values_list('batch', flat=True).distinct().order_by('batch')
        )
        if not batches:
            batches = ['B1', 'B2', 'B3']

        return Response({
            'success': True,
            'academic_years': academic_years,
            'departments': departments,
            'programs': programs,
            'semesters': semesters,
            'divisions': divisions,
            'batches': batches,
            'statuses': ['ACTIVE', 'INACTIVE', 'ARCHIVED'],
            'risk_categories': [
                {'value': 'ALL', 'label': 'All Risk Categories'},
                {'value': 'DEFAULTER', 'label': 'Statutory Defaulter (< 75%)'},
                {'value': 'WARNING', 'label': 'Warning / At-Risk (75% - 79.99%)'},
                {'value': 'COMPLIANT', 'label': 'Compliant (≥ 80%)'}
            ]
        })


class StudentProfileView(APIView):
    """
    Returns complete student profile, authoritative attendance metrics,
    subject breakdown, statutory risk categorization, and recent activity.
    Strictly enforces RBAC boundary across Faculty, HOD, and Institution.
    """
    permission_classes = [permissions.IsAuthenticated]

    def get(self, request, student_id):
        student = Student.objects.select_related(
            'division__semester__academic_year',
            'division__semester__program__department__institution'
        ).filter(id=student_id).first()

        if not student:
            # Fallback check by PRN lookup
            student = Student.objects.select_related(
                'division__semester__academic_year',
                'division__semester__program__department__institution'
            ).filter(prn=str(student_id)).first()

        if not student:
            return Response({
                'success': False,
                'error': {'code': 'NOT_FOUND', 'message': f"Student with ID '{student_id}' does not exist."}
            }, status=status.HTTP_404_NOT_FOUND)

        # RBAC and isolation check
        authorized, err_msg = check_student_access(request.user, student)
        if not authorized:
            return Response({
                'success': False,
                'error': {'code': 'PERMISSION_DENIED', 'message': err_msg or "Permission denied."}
            }, status=status.HTTP_403_FORBIDDEN)

        data = get_student_detailed_profile(student, user=request.user)
        return Response(data, status=status.HTTP_200_OK)


class StudentTimelineView(APIView):
    """
    Returns chronological lecture attendance ledger for a student with filtering and pagination.
    """
    permission_classes = [permissions.IsAuthenticated]

    def get(self, request, student_id):
        student = Student.objects.select_related(
            'division__semester__program__department'
        ).filter(id=student_id).first()

        if not student:
            student = Student.objects.select_related(
                'division__semester__program__department'
            ).filter(prn=str(student_id)).first()

        if not student:
            return Response({
                'success': False,
                'error': {'code': 'NOT_FOUND', 'message': f"Student with ID '{student_id}' not found."}
            }, status=status.HTTP_404_NOT_FOUND)

        authorized, err_msg = check_student_access(request.user, student)
        if not authorized:
            return Response({
                'success': False,
                'error': {'code': 'PERMISSION_DENIED', 'message': err_msg or "Permission denied."}
            }, status=status.HTTP_403_FORBIDDEN)

        filters = {
            'subject_id': request.query_params.get('subject_id'),
            'session_type': request.query_params.get('session_type'),
            'status': request.query_params.get('status'),
            'start_date': request.query_params.get('start_date'),
            'end_date': request.query_params.get('end_date'),
        }

        try:
            page = int(request.query_params.get('page', 1))
        except ValueError:
            page = 1

        try:
            page_size = int(request.query_params.get('page_size', 25))
        except ValueError:
            page_size = 25

        timeline_data = get_student_timeline(student, filters=filters, page=page, page_size=page_size)
        return Response(timeline_data, status=status.HTTP_200_OK)


class StudentExportView(APIView):
    """
    Exports official student academic attendance dossier in CSV or PDF format.
    """
    permission_classes = [permissions.IsAuthenticated]

    def perform_content_negotiation(self, request, force=False):
        return (JSONRenderer(), 'application/json')

    def get(self, request, student_id):
        student = Student.objects.select_related(
            'division__semester__academic_year',
            'division__semester__program__department__institution'
        ).filter(id=student_id).first()

        if not student:
            student = Student.objects.filter(prn=str(student_id)).first()

        if not student:
            return Response({
                'success': False,
                'error': {'code': 'NOT_FOUND', 'message': f"Student with ID '{student_id}' not found."}
            }, status=status.HTTP_404_NOT_FOUND)

        authorized, err_msg = check_student_access(request.user, student)
        if not authorized:
            return Response({
                'success': False,
                'error': {'code': 'PERMISSION_DENIED', 'message': err_msg or "Permission denied."}
            }, status=status.HTTP_403_FORBIDDEN)

        export_format = (request.query_params.get('export_format') or request.query_params.get('format') or 'pdf').lower()

        profile_data = get_student_detailed_profile(student, user=request.user)
        timeline_data = get_student_timeline(student, filters={}, page=1, page_size=500)

        safe_roll = student.roll_number.replace(' ', '_').replace('/', '-')
        filename_base = f"attendance_dossier_{safe_roll}_{date.today().isoformat()}"

        if export_format == 'csv':
            csv_content = generate_student_csv_export(student, profile_data, timeline_data)
            # Prepend UTF-8 BOM so Excel on Windows recognizes encoding properly
            response = HttpResponse('\ufeff' + csv_content, content_type='text/csv; charset=utf-8')
            response['Content-Disposition'] = f'attachment; filename="{filename_base}.csv"'
            return response

        # Default PDF
        inst_name = "Government College of Engineering Karad"
        if getattr(student, 'institution', None) and student.institution.name:
            inst_name = student.institution.name

        pdf_buffer = generate_student_pdf_export(student, profile_data, timeline_data, institution_name=inst_name)
        response = HttpResponse(pdf_buffer.getvalue(), content_type='application/pdf')
        response['Content-Disposition'] = f'attachment; filename="{filename_base}.pdf"'
        return response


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


class GuardianContactViewSet(viewsets.ModelViewSet):
    """R6.3: Guardian contact CRUD + verification/consent endpoints."""
    queryset = GuardianContact.objects.all().select_related('student', 'verified_by', 'institution')
    serializer_class = GuardianContactSerializer
    filterset_fields = ['student', 'is_verified', 'consent_given', 'is_primary']

    def get_permissions(self):
        if self.action in ['create', 'update', 'partial_update', 'destroy', 'verify', 'record_consent']:
            return [IsAdminRole()]
        return [IsStaffRole()]

    def get_queryset(self):
        user = getattr(self.request, 'user', None)
        qs = GuardianContact.objects.all().select_related('student', 'verified_by', 'institution')
        if user and getattr(user, 'institution_id', None):
            qs = qs.filter(institution_id=user.institution_id)
        return qs

    def perform_create(self, serializer):
        inst = get_current_institution(self.request)
        serializer.save(institution=inst)

    @action(detail=True, methods=['post'])
    def verify(self, request, pk=None):
        contact = self.get_object()
        contact.is_verified = True
        contact.verified_at = timezone.now()
        contact.verified_by = request.user
        contact.save(update_fields=['is_verified', 'verified_at', 'verified_by', 'updated_at'])
        return Response({'success': True, 'data': GuardianContactSerializer(contact).data})

    @action(detail=True, methods=['post'])
    def record_consent(self, request, pk=None):
        contact = self.get_object()
        consent = bool(request.data.get('consent_given', True))
        contact.consent_given = consent
        contact.consent_recorded_at = timezone.now()
        contact.save(update_fields=['consent_given', 'consent_recorded_at', 'updated_at'])
        return Response({'success': True, 'data': GuardianContactSerializer(contact).data})
