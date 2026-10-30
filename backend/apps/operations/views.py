import io
import csv
from django.http import HttpResponse
from rest_framework import status, views, viewsets
from rest_framework.response import Response
from drf_spectacular.utils import extend_schema

from apps.common.permissions import IsAdminRole
from apps.institutions.middleware import get_current_institution
from apps.accounts.models import User
from apps.academics.models import Department, Division, Subject, AcademicYear, Semester
from apps.audit.models import AuditEntry
from .models import DataImportJob, DatabaseBackupRecord
from .serializers import (
    DataImportJobSerializer,
    DataImportJobDetailSerializer,
    FileUploadSerializer,
    ExtractionReviewSerializer,
    ImportConfirmSerializer,
    UserAdminSerializer,
    UserRoleChangeSerializer,
    UserStatusChangeSerializer,
    DatabaseBackupRecordSerializer,
)
from .services.extraction import extract_rows_from_file
from .services.validation import validate_and_preview_data
from .services.importer import execute_import_job
from .services.data_quality import run_data_quality_audit
from .services.backup import create_safe_database_snapshot, get_file_sha256, PROTECTED_DB_HASH
from .services.incidents import list_system_incidents, record_system_incident, update_system_incident
from django.conf import settings
from django.utils import timezone
import os

class AdminOverviewView(views.APIView):
    """
    Returns real-time administrative metrics, system health, recent jobs, and data quality warnings.
    """
    permission_classes = [IsAdminRole]

    @extend_schema(responses={200: dict})
    def get(self, request):
        audit_res = run_data_quality_audit()
        inst = get_current_institution(request)
        is_global_platform = request.user.role == 'PLATFORM_ADMIN' and not (
            request.headers.get('X-Institution-Context') or request.query_params.get('institution')
        )

        jobs_qs = DataImportJob.objects.all()
        audits_qs = AuditEntry.objects.all()
        if inst and not is_global_platform:
            jobs_qs = jobs_qs.filter(institution=inst)
            audits_qs = audits_qs.filter(institution=inst)

        recent_jobs = jobs_qs[:5]
        recent_audits = audits_qs[:6].values(
            'id', 'action_type', 'entity_name', 'entity_id', 'created_at', 'reason'
        )

        return Response({
            'success': True,
            'system_health': audit_res['status'],
            'metrics': audit_res['summary'],
            'anomalies_count': audit_res['anomalies_count'],
            'recent_jobs': DataImportJobSerializer(recent_jobs, many=True).data,
            'recent_audit_events': list(recent_audits),
        })


class DataUploadView(views.APIView):
    """
    Uploads file, performs extraction & schema detection, and generates validation diff preview.
    Creates a DataImportJob in AWAITING_CONFIRMATION status.
    """
    permission_classes = [IsAdminRole]

    @extend_schema(request=FileUploadSerializer, responses={201: dict, 400: dict})
    def post(self, request):
        serializer = FileUploadSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)

        file_obj = serializer.validated_data['file']
        dataset_type = serializer.validated_data['dataset_type']
        policy = serializer.validated_data.get('import_policy', 'UPDATE_EXISTING')
        inst = get_current_institution(request)

        try:
            raw_rows, headers, column_mapping, file_hash = extract_rows_from_file(file_obj, dataset_type)
        except Exception as exc:
            return Response({
                'success': False,
                'error': {
                    'code': 'EXTRACTION_FAILED',
                    'message': f"Failed to extract records from file: {str(exc)}"
                }
            }, status=status.HTTP_400_BAD_REQUEST)

        # Generate validation and preview diff
        preview_res = validate_and_preview_data(
            dataset_type=dataset_type,
            raw_rows=raw_rows,
            column_mapping=column_mapping,
            import_policy=policy,
            institution=inst
        )

        # Create tracking job
        job = DataImportJob.objects.create(
            institution=inst,
            source_filename=file_obj.name,
            file_hash=file_hash,
            dataset_type=dataset_type,
            status='AWAITING_CONFIRMATION',
            import_policy=policy,
            uploaded_by=request.user,
            total_rows=preview_res['total_rows'],
            valid_rows=preview_res['valid_rows'],
            invalid_rows=preview_res['invalid_rows'],
            new_records=preview_res['new_records'],
            updated_records=preview_res['updated_records'],
            duplicate_records=preview_res['duplicate_records'],
            conflicting_records=preview_res['conflicting_records'],
            skipped_records=preview_res['skipped_records'],
            extracted_data=raw_rows,
            validation_report=preview_res['validation_report'],
            diff_summary=preview_res['diff_summary'],
            column_mapping=column_mapping,
        )

        return Response({
            'success': True,
            'job': DataImportJobSerializer(job).data,
            'detected_headers': headers,
            'column_mapping': column_mapping,
            'preview': preview_res,
        }, status=status.HTTP_201_CREATED)


class ExtractionReviewView(views.APIView):
    """
    Inspects or updates extracted rows and column mapping for a job before confirmation.
    Re-runs validation preview without modifying database records.
    """
    permission_classes = [IsAdminRole]

    @extend_schema(responses={200: dict})
    def get(self, request, job_id):
        try:
            job = DataImportJob.objects.get(id=job_id)
        except DataImportJob.DoesNotExist:
            return Response({'success': False, 'error': {'code': 'NOT_FOUND', 'message': 'Job not found'}}, status=status.HTTP_404_NOT_FOUND)

        if request.user.role != 'PLATFORM_ADMIN' and job.institution_id and request.user.institution_id and job.institution_id != request.user.institution_id:
            return Response({'success': False, 'error': {'code': 'PERMISSION_DENIED', 'message': 'You do not belong to this institution.'}}, status=status.HTTP_403_FORBIDDEN)

        preview_res = validate_and_preview_data(
            dataset_type=job.dataset_type,
            raw_rows=job.extracted_data,
            column_mapping=job.column_mapping,
            import_policy=job.import_policy
        )

        return Response({
            'success': True,
            'job': DataImportJobDetailSerializer(job).data,
            'preview': preview_res,
        })

    @extend_schema(request=ExtractionReviewSerializer, responses={200: dict})
    def post(self, request, job_id):
        return self.put(request, job_id)

    @extend_schema(request=ExtractionReviewSerializer, responses={200: dict})
    def put(self, request, job_id):
        try:
            job = DataImportJob.objects.get(id=job_id)
        except DataImportJob.DoesNotExist:
            return Response({'success': False, 'error': {'code': 'NOT_FOUND', 'message': 'Job not found'}}, status=status.HTTP_404_NOT_FOUND)

        if request.user.role != 'PLATFORM_ADMIN' and job.institution_id and request.user.institution_id and job.institution_id != request.user.institution_id:
            return Response({'success': False, 'error': {'code': 'PERMISSION_DENIED', 'message': 'You do not belong to this institution.'}}, status=status.HTTP_403_FORBIDDEN)

        serializer = ExtractionReviewSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)

        rows = serializer.validated_data['rows']
        mapping = serializer.validated_data.get('column_mapping', job.column_mapping)
        policy = serializer.validated_data.get('import_policy', job.import_policy)

        preview_res = validate_and_preview_data(
            dataset_type=job.dataset_type,
            raw_rows=rows,
            column_mapping=mapping,
            import_policy=policy
        )

        job.extracted_data = rows
        job.column_mapping = mapping
        job.import_policy = policy
        job.total_rows = preview_res['total_rows']
        job.valid_rows = preview_res['valid_rows']
        job.invalid_rows = preview_res['invalid_rows']
        job.new_records = preview_res['new_records']
        job.updated_records = preview_res['updated_records']
        job.duplicate_records = preview_res['duplicate_records']
        job.conflicting_records = preview_res['conflicting_records']
        job.skipped_records = preview_res['skipped_records']
        job.validation_report = preview_res['validation_report']
        job.diff_summary = preview_res['diff_summary']
        job.save()

        return Response({
            'success': True,
            'job': DataImportJobDetailSerializer(job).data,
            'preview': preview_res,
        })


class ImportConfirmView(views.APIView):
    """
    Explicitly executes transactional database import for an approved job.
    """
    permission_classes = [IsAdminRole]

    @extend_schema(request=ImportConfirmSerializer, responses={200: dict, 400: dict})
    def post(self, request, job_id):
        try:
            job = DataImportJob.objects.get(id=job_id)
        except DataImportJob.DoesNotExist:
            return Response({'success': False, 'error': {'code': 'NOT_FOUND', 'message': 'Job not found'}}, status=status.HTTP_404_NOT_FOUND)

        if request.user.role != 'PLATFORM_ADMIN' and job.institution_id and request.user.institution_id and job.institution_id != request.user.institution_id:
            return Response({'success': False, 'error': {'code': 'PERMISSION_DENIED', 'message': 'You do not belong to this institution.'}}, status=status.HTTP_403_FORBIDDEN)

        serializer = ImportConfirmSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)

        approved_rows = serializer.validated_data.get('approved_rows')
        override_policy = serializer.validated_data.get('override_policy')

        try:
            result = execute_import_job(
                job=job,
                approved_rows=approved_rows,
                override_policy=override_policy,
                actor_user=request.user
            )
            return Response({
                'success': True,
                'result': result,
                'job': DataImportJobSerializer(job).data,
            })
        except Exception as exc:
            return Response({
                'success': False,
                'error': {
                    'code': 'IMPORT_EXECUTION_ERROR',
                    'message': str(exc)
                }
            }, status=status.HTTP_400_BAD_REQUEST)


class ImportJobListView(views.APIView):
    """Lists import jobs with filtering and pagination."""
    permission_classes = [IsAdminRole]

    @extend_schema(responses={200: dict})
    def get(self, request):
        qs = DataImportJob.objects.all()
        inst = get_current_institution(request)
        is_global_platform = request.user.role == 'PLATFORM_ADMIN' and not (
            request.headers.get('X-Institution-Context') or request.query_params.get('institution')
        )
        if inst and not is_global_platform:
            qs = qs.filter(institution=inst)

        dataset = request.query_params.get('dataset_type')
        status_filter = request.query_params.get('status')

        if dataset:
            qs = qs.filter(dataset_type=dataset.upper())
        if status_filter:
            qs = qs.filter(status=status_filter.upper())

        jobs = qs[:50]
        return Response({
            'success': True,
            'count': qs.count(),
            'results': DataImportJobSerializer(jobs, many=True).data,
        })


class ImportJobDetailView(views.APIView):
    """Full detail of an import job."""
    permission_classes = [IsAdminRole]

    @extend_schema(responses={200: dict})
    def get(self, request, job_id):
        try:
            job = DataImportJob.objects.get(id=job_id)
        except DataImportJob.DoesNotExist:
            return Response({'success': False, 'error': {'code': 'NOT_FOUND', 'message': 'Job not found'}}, status=status.HTTP_404_NOT_FOUND)

        if request.user.role != 'PLATFORM_ADMIN' and job.institution_id and request.user.institution_id and job.institution_id != request.user.institution_id:
            return Response({'success': False, 'error': {'code': 'PERMISSION_DENIED', 'message': 'You do not belong to this institution.'}}, status=status.HTTP_403_FORBIDDEN)

        return Response({
            'success': True,
            'job': DataImportJobDetailSerializer(job).data,
        })


class TemplateDownloadView(views.APIView):
    """Downloads sample CSV/XLSX template with headers and realistic dummy data."""
    permission_classes = [IsAdminRole]

    def get(self, request, dataset_type):
        dtype = dataset_type.upper()
        fmt = request.query_params.get('format', 'csv').lower()

        templates = {
            'STUDENTS': [
                ['prn', 'roll_number', 'full_name', 'official_email', 'division', 'batch'],
                ['2024BCS0901', '101', 'Synthetic Aarav Sharma', 'aarav.sharma@gcoek.ac.in', 'TY-A', 'A1'],
                ['2024BCS0902', '102', 'Synthetic Priya Deshmukh', 'priya.deshmukh@gcoek.ac.in', 'TY-A', 'A2'],
            ],
            'FACULTY': [
                ['faculty_id', 'full_name', 'email', 'department', 'designation'],
                ['FAC-CS-091', 'Dr. Anand Kulkarni', 'anand.kulkarni@gcoek.ac.in', 'CSE', 'Associate Professor'],
                ['FAC-CS-092', 'Prof. Sneha Patil', 'sneha.patil@gcoek.ac.in', 'CSE', 'Assistant Professor'],
            ],
            'SUBJECTS': [
                ['code', 'name', 'department', 'semester', 'credits', 'type'],
                ['CS605', 'Cloud Native Computing', 'CSE', '6', '4', 'THEORY'],
                ['CS655', 'Cloud Native Computing Lab', 'CSE', '6', '2', 'LAB'],
            ],
            'DEPARTMENTS': [
                ['code', 'name'],
                ['CSE', 'Computer Science & Engineering'],
                ['ETC', 'Electronics & Telecommunication Engineering'],
                ['MECH', 'Mechanical Engineering'],
            ],
            'DIVISIONS': [
                ['name', 'department', 'semester', 'academic_year'],
                ['TY-A', 'CSE', 'VI', '2024-25'],
                ['TY-B', 'CSE', 'VI', '2024-25'],
            ],
            'TIMETABLE': [
                ['day', 'period', 'subject_code', 'division', 'room', 'batch', 'faculty_email'],
                ['1', '1', 'CS605', 'TY-A', 'Room 204', '', 'demo.faculty@example.test'],
                ['2', '2', 'CS655', 'TY-A', 'Lab 3', 'A1', 'demo.faculty@example.test'],
            ]
        }

        data = templates.get(dtype)
        if not data:
            return Response({'error': f"Unknown template type '{dtype}'"}, status=status.HTTP_400_BAD_REQUEST)

        filename = f"{dtype.lower()}_template.{fmt}"

        if fmt == 'xlsx':
            import openpyxl
            wb = openpyxl.Workbook()
            ws = wb.active
            ws.title = dtype
            for r in data:
                ws.append(r)
            stream = io.BytesIO()
            wb.save(stream)
            stream.seek(0)
            response = HttpResponse(
                stream.getvalue(),
                content_type='application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
            )
            response['Content-Disposition'] = f'attachment; filename="{filename}"'
            return response
        else:
            stream = io.StringIO()
            writer = csv.writer(stream)
            for r in data:
                writer.writerow(r)
            response = HttpResponse(stream.getvalue(), content_type='text/csv')
            response['Content-Disposition'] = f'attachment; filename="{filename}"'
            return response


class DataQualityView(views.APIView):
    """Returns database quality audit diagnostics."""
    permission_classes = [IsAdminRole]

    @extend_schema(responses={200: dict})
    def get(self, request):
        audit_res = run_data_quality_audit()
        return Response({'success': True, 'data': audit_res})


class UserAdminListView(views.APIView):
    """Lists and searches all users with account and MFA status."""
    permission_classes = [IsAdminRole]

    @extend_schema(responses={200: dict})
    def get(self, request):
        qs = User.objects.all().order_by('role', 'email')
        inst = get_current_institution(request)
        is_global_platform = request.user.role == 'PLATFORM_ADMIN' and not (
            request.headers.get('X-Institution-Context') or request.query_params.get('institution')
        )
        if inst and not is_global_platform:
            qs = qs.filter(institution=inst)

        search = request.query_params.get('search')
        role_filter = request.query_params.get('role')

        if search:
            qs = qs.filter(email__icontains=search) | qs.filter(username__icontains=search)
        if role_filter:
            qs = qs.filter(role=role_filter.upper())

        return Response({
            'success': True,
            'count': qs.count(),
            'results': UserAdminSerializer(qs[:100], many=True).data,
        })


class UserRoleChangeView(views.APIView):
    """Changes user role with strict audit logging."""
    permission_classes = [IsAdminRole]

    @extend_schema(request=UserRoleChangeSerializer, responses={200: dict})
    def patch(self, request, user_id):
        try:
            target_user = User.objects.get(id=user_id)
        except User.DoesNotExist:
            return Response({'success': False, 'error': {'code': 'NOT_FOUND', 'message': 'User not found'}}, status=status.HTTP_404_NOT_FOUND)

        if request.user.role != 'PLATFORM_ADMIN' and target_user.institution_id and request.user.institution_id and target_user.institution_id != request.user.institution_id:
            return Response({'success': False, 'error': {'code': 'PERMISSION_DENIED', 'message': 'You cannot manage users of another institution.'}}, status=status.HTTP_403_FORBIDDEN)

        serializer = UserRoleChangeSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)

        old_role = target_user.role
        new_role = serializer.validated_data['role']
        reason = serializer.validated_data['reason']

        target_user.role = new_role
        target_user.save(update_fields=['role'])

        AuditEntry.objects.create(
            actor=request.user,
            institution=target_user.institution,
            action_type='UPDATE',
            entity_name='User',
            entity_id=str(target_user.id),
            old_values={'role': old_role},
            new_values={'role': new_role},
            reason=reason,
            client_ip='127.0.0.1'
        )

        return Response({
            'success': True,
            'message': f"User {target_user.email} role updated from {old_role} to {new_role}.",
            'user': UserAdminSerializer(target_user).data,
        })


class UserStatusChangeView(views.APIView):
    """Enables or disables a user account with strict audit logging."""
    permission_classes = [IsAdminRole]

    @extend_schema(request=UserStatusChangeSerializer, responses={200: dict})
    def patch(self, request, user_id):
        try:
            target_user = User.objects.get(id=user_id)
        except User.DoesNotExist:
            return Response({'success': False, 'error': {'code': 'NOT_FOUND', 'message': 'User not found'}}, status=status.HTTP_404_NOT_FOUND)

        if request.user.role != 'PLATFORM_ADMIN' and target_user.institution_id and request.user.institution_id and target_user.institution_id != request.user.institution_id:
            return Response({'success': False, 'error': {'code': 'PERMISSION_DENIED', 'message': 'You cannot manage users of another institution.'}}, status=status.HTTP_403_FORBIDDEN)

        serializer = UserStatusChangeSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)

        is_active = serializer.validated_data['is_active']
        reason = serializer.validated_data['reason']

        old_status = target_user.is_active
        target_user.is_active = is_active
        target_user.save(update_fields=['is_active'])

        AuditEntry.objects.create(
            actor=request.user,
            action_type='UPDATE',
            entity_name='User',
            entity_id=str(target_user.id),
            old_values={'is_active': old_status},
            new_values={'is_active': is_active},
            reason=reason,
            client_ip='127.0.0.1'
        )

        status_str = "activated" if is_active else "disabled"
        return Response({
            'success': True,
            'message': f"Account for {target_user.email} was successfully {status_str}.",
            'user': UserAdminSerializer(target_user).data,
        })


class AcademicConfigView(views.APIView):
    """Lists and manages academic structure configuration."""
    permission_classes = [IsAdminRole]

    @extend_schema(responses={200: dict})
    def get(self, request):
        years = AcademicYear.objects.all().values('id', 'name', 'start_date', 'end_date', 'is_active')
        semesters = Semester.objects.all().values('id', 'number', 'academic_year__name', 'term', 'is_active')
        departments = Department.objects.all().values('id', 'code', 'name')
        divisions = Division.objects.all().values('id', 'name', 'department__code', 'semester__number')
        subjects = Subject.objects.all().values('id', 'code', 'name', 'department__code', 'subject_type')

        return Response({
            'success': True,
            'academic_years': list(years),
            'semesters': list(semesters),
            'departments': list(departments),
            'divisions': list(divisions),
            'subjects': list(subjects),
            'policies': {
                'statutory_threshold_percent': 75.0,
                'correction_window_hours': 24,
                'offline_sync_retry_limit': 5,
            }
        })


class BackupManagementView(views.APIView):
    """Safe database snapshot backup creation and verification."""
    permission_classes = [IsAdminRole]

    @extend_schema(responses={200: dict})
    def get(self, request):
        backups = DatabaseBackupRecord.objects.all()[:20]
        return Response({
            'success': True,
            'count': backups.count(),
            'results': DatabaseBackupRecordSerializer(backups, many=True).data,
        })

    @extend_schema(responses={201: dict})
    def post(self, request):
        note = request.data.get('note', '')
        try:
            record = create_safe_database_snapshot(user=request.user, note=note)
            return Response({
                'success': True,
                'message': f"Safe database snapshot '{record.filename}' created successfully.",
                'backup': DatabaseBackupRecordSerializer(record).data,
            }, status=status.HTTP_201_CREATED)
        except Exception as exc:
            return Response({
                'success': False,
                'error': {
                    'code': 'BACKUP_FAILED',
                    'message': str(exc)
                }
            }, status=status.HTTP_400_BAD_REQUEST)


class BackupVerificationView(views.APIView):
    """Verifies database integrity and ensures protected baseline is unaltered."""
    permission_classes = [IsAdminRole]

    @extend_schema(responses={200: dict})
    def post(self, request):
        baseline_path = settings.BASE_DIR / 'db.sqlite3'
        baseline_verified = False
        baseline_hash = ""
        baseline_size = 0

        if os.path.exists(baseline_path):
            baseline_hash = get_file_sha256(baseline_path).upper()
            baseline_size = os.path.getsize(baseline_path)
            baseline_verified = (baseline_hash == PROTECTED_DB_HASH and baseline_size == 688128)

        active_db = settings.DATABASES['default']['NAME']
        active_size = os.path.getsize(active_db) if os.path.exists(active_db) else 0

        return Response({
            'success': True,
            'baseline_protected_db': {
                'path': str(baseline_path),
                'verified': baseline_verified,
                'sha256': baseline_hash,
                'size_bytes': baseline_size,
                'status': 'INTACT & PROTECTED' if baseline_verified else 'VIOLATION',
            },
            'active_runtime_db': {
                'path': str(active_db),
                'size_bytes': active_size,
                'status': 'ACTIVE',
            }
        })


class SystemIncidentListView(views.APIView):
    """
    Administrative overview of detected system faults, database contention events,
    and unhandled application failures (RELIAB-INC-02).
    """
    permission_classes = [IsAdminRole]

    @extend_schema(
        summary="List System Incidents",
        description="Returns recent system incidents with optional filtering by status, severity, and component.",
        responses={200: dict}
    )
    def get(self, request):
        status_filter = request.query_params.get('status')
        severity_filter = request.query_params.get('severity')
        component_filter = request.query_params.get('component')
        limit = min(int(request.query_params.get('limit', 50)), 200)

        incidents = list_system_incidents(
            status_filter=status_filter,
            severity_filter=severity_filter,
            component_filter=component_filter,
            limit=limit
        )

        return Response({
            'success': True,
            'count': len(incidents),
            'incidents': incidents,
        }, status=status.HTTP_200_OK)


class SystemIncidentDetailView(views.APIView):
    """
    Allows system administrators to triage, update notes, and mark incidents resolved (RELIAB-INC-03).
    """
    permission_classes = [IsAdminRole]

    @extend_schema(
        summary="Update System Incident",
        description="Updates incident triage status or resolution notes.",
        responses={200: dict, 404: dict}
    )
    def patch(self, request, incident_id):
        new_status = request.data.get('status')
        notes = request.data.get('notes')

        updated = update_system_incident(
            incident_id=incident_id,
            status=new_status,
            notes=notes,
            resolved_by=request.user
        )

        if not updated:
            return Response({
                'success': False,
                'error': {'code': 'NOT_FOUND', 'message': f"Incident '{incident_id}' not found."}
            }, status=status.HTTP_404_NOT_FOUND)

        return Response({
            'success': True,
            'incident': updated
        }, status=status.HTTP_200_OK)

