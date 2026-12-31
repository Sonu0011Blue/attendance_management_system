import io
import csv
from datetime import datetime, timezone as dt_timezone
from django.db.models import Q
from django.http import HttpResponse
from rest_framework import status, views, viewsets
from rest_framework.response import Response
from drf_spectacular.utils import extend_schema

from apps.common.permissions import IsAdminRole
from apps.common.policy import can
from apps.accounts.views import get_client_ip
from apps.academics.serializers import (
    AcademicYearSerializer, DepartmentSerializer, DivisionSerializer, SemesterSerializer, SubjectSerializer,
)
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

        summary = audit_res['summary']
        active_statuses = ['QUEUED', 'EXTRACTED', 'VALIDATED', 'AWAITING_CONFIRMATION', 'IMPORTING']
        now_iso = timezone.now().isoformat()
        severity_to_alert = {'CRITICAL': 'critical', 'HIGH': 'critical', 'WARNING': 'warning', 'INFO': 'info'}

        # Structured payload consumed by the Admin dashboard (`data`); flat keys are kept for existing clients.
        db_path = settings.DATABASES['default'].get('NAME')
        # None = the protected baseline file is not deployed here (normal on PostgreSQL environments).
        baseline_path = settings.BASE_DIR / 'db.sqlite3'
        try:
            baseline_verified = (
                get_file_sha256(str(baseline_path)).upper() == PROTECTED_DB_HASH if baseline_path.exists() else None
            )
        except OSError:
            baseline_verified = False

        return Response({
            'success': True,
            'data': {
                'system_status': audit_res['status'],
                'active_database': os.path.basename(str(db_path)) if db_path else '',
                'baseline_verified': baseline_verified,
                'counts': {
                    'users': summary.get('users_by_role', {}),
                    'students_total': summary.get('students_total', 0),
                    'students_active': summary.get('students_active', 0),
                    'faculty_count': summary.get('faculty_count', 0),
                    'departments': summary.get('departments_count', 0),
                    'divisions': summary.get('divisions_count', 0),
                    'subjects': summary.get('subjects_count', 0),
                    'rooms': summary.get('rooms_count', 0),
                    'timetable_slots': summary.get('timetable_slots_count', 0),
                    'sessions_conducted': summary.get('sessions_conducted', 0),
                    'attendance_records': summary.get('attendance_records_total', 0),
                },
                'jobs': {
                    'total_imports': jobs_qs.count(),
                    'active_jobs': jobs_qs.filter(status__in=active_statuses).count(),
                    'recent_jobs': DataImportJobSerializer(recent_jobs, many=True).data,
                    'failed_jobs': jobs_qs.filter(status='FAILED').count(),
                },
                'alerts': [
                    {
                        'id': a.get('code', f'anomaly-{i}'),
                        'type': severity_to_alert.get(str(a.get('severity', '')).upper(), 'info'),
                        'title': a.get('title', ''),
                        'message': a.get('description', ''),
                        'timestamp': now_iso,
                    }
                    for i, a in enumerate(audit_res.get('anomalies', []))
                ],
            },
            'system_health': audit_res['status'],
            'metrics': summary,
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

    def perform_content_negotiation(self, request, force=False):
        # ?format=csv names the file type here, not a DRF renderer
        return (self.get_renderers()[0], self.get_renderers()[0].media_type)

    def get(self, request, dataset_type):
        dtype = dataset_type.upper()
        fmt = request.query_params.get('format', 'csv').lower()

        # These files work together: import them in the order departments, divisions, subjects, faculty, students, timetable.
        templates = {
            'DEPARTMENTS': [
                ['code', 'name'],
                ['CSE', 'Computer Science & Engineering'],
                ['MECH', 'Mechanical Engineering'],
            ],
            'DIVISIONS': [
                ['name', 'department', 'semester', 'academic_year'],
                ['TY-A', 'CSE', '5', ''],
                ['TY-B', 'CSE', '5', ''],
            ],
            'SUBJECTS': [
                ['code', 'name', 'department', 'semester', 'type'],
                ['CS505', 'Cloud Computing', 'CSE', '5', 'THEORY'],
                ['CS555', 'Cloud Computing Lab', 'CSE', '5', 'LAB'],
            ],
            'FACULTY': [
                ['full_name', 'email', 'department', 'phone'],
                ['Example Teacher One', 'teacher.one@example.test', 'CSE', ''],
                ['Example Teacher Two', 'teacher.two@example.test', 'CSE', ''],
            ],
            'STUDENTS': [
                ['prn', 'roll_number', 'full_name', 'official_email', 'division', 'batch', 'department', 'semester'],
                ['EXAMPLE0001', '1', 'Example Student One', 'student.one@example.test', 'TY-A', 'A1', 'CSE', '5'],
                ['EXAMPLE0002', '2', 'Example Student Two', 'student.two@example.test', 'TY-A', 'A2', 'CSE', '5'],
            ],
            'TIMETABLE': [
                ['day', 'start_time', 'end_time', 'subject_code', 'division', 'room', 'batch', 'faculty_email', 'department', 'semester'],
                ['Monday', '09:15', '10:15', 'CS505', 'TY-A', 'Room 204', '', 'teacher.one@example.test', 'CSE', '5'],
                ['Tuesday', '14:15', '16:15', 'CS555', 'TY-A', 'Lab 3', 'A1', 'teacher.one@example.test', 'CSE', '5'],
                ['Tuesday', '14:15', '16:15', 'CS555', 'TY-A', 'Lab 4', 'A2', 'teacher.two@example.test', 'CSE', '5'],
            ],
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


def _user_management_denial(actor, target):
    """Returns why `actor` may not change `target`'s role or status, or None when allowed. Fails closed."""
    if actor.id == target.id:
        return 'You cannot change your own role or status. Ask another administrator.'
    if actor.role == 'PLATFORM_ADMIN':
        return None
    if target.role == 'PLATFORM_ADMIN' or not actor.institution_id or target.institution_id != actor.institution_id:
        return 'You cannot manage users of another institution.'
    return None


class UserAdminListView(views.APIView):
    """Lists and searches all users with account and MFA status."""
    permission_classes = [IsAdminRole]

    @extend_schema(responses={200: dict})
    def get(self, request):
        qs = User.objects.select_related('department', 'mfa_profile').order_by('role', 'email')
        inst = get_current_institution(request)
        is_global_platform = request.user.role == 'PLATFORM_ADMIN' and not (
            request.headers.get('X-Institution-Context') or request.query_params.get('institution')
        )
        if not is_global_platform:
            qs = qs.filter(institution=inst) if inst else qs.none()

        search = request.query_params.get('search')
        role_filter = request.query_params.get('role')

        if search:
            qs = qs.filter(Q(email__icontains=search) | Q(full_name__icontains=search))
        if role_filter:
            qs = qs.filter(role=role_filter.upper())

        return Response({
            'success': True,
            'count': qs.count(),
            'results': UserAdminSerializer(qs[:2000], many=True).data,
        })


class UserRoleChangeView(views.APIView):
    """Changes user role with strict audit logging."""
    permission_classes = [IsAdminRole]

    @extend_schema(request=UserRoleChangeSerializer, responses={200: dict})
    def post(self, request, user_id):
        try:
            target_user = User.objects.get(id=user_id)
        except User.DoesNotExist:
            return Response({'success': False, 'error': {'code': 'NOT_FOUND', 'message': 'User not found'}}, status=status.HTTP_404_NOT_FOUND)

        denied = _user_management_denial(request.user, target_user)
        if denied:
            return Response({'success': False, 'error': {'code': 'PERMISSION_DENIED', 'message': denied}}, status=status.HTTP_403_FORBIDDEN)

        serializer = UserRoleChangeSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)

        old_role = target_user.role
        new_role = serializer.validated_data['role']
        reason = serializer.validated_data['reason']

        # Without this, a college administrator could grant themselves or others cross-college access.
        if not can(request.user, 'assign_role', extra={'target_role': new_role}):
            return Response({'success': False, 'error': {'code': 'PERMISSION_DENIED', 'message': f"You are not authorized to assign the role '{new_role}'."}}, status=status.HTTP_403_FORBIDDEN)

        target_user.role = new_role
        target_user.save(update_fields=['role', 'updated_at'])

        AuditEntry.objects.create(
            actor=request.user,
            institution=target_user.institution,
            action_type='UPDATE',
            entity_name='User',
            entity_id=str(target_user.id),
            old_values={'role': old_role},
            new_values={'role': new_role},
            reason=reason,
            client_ip=get_client_ip(request)
        )

        return Response({
            'success': True,
            'message': f"User {target_user.email} role updated from {old_role} to {new_role}.",
            'user': UserAdminSerializer(target_user).data,
        })

    @extend_schema(exclude=True)
    def patch(self, request, user_id):
        return self.post(request, user_id)


class UserStatusChangeView(views.APIView):
    """Enables or disables a user account with strict audit logging."""
    permission_classes = [IsAdminRole]

    @extend_schema(request=UserStatusChangeSerializer, responses={200: dict})
    def post(self, request, user_id):
        try:
            target_user = User.objects.get(id=user_id)
        except User.DoesNotExist:
            return Response({'success': False, 'error': {'code': 'NOT_FOUND', 'message': 'User not found'}}, status=status.HTTP_404_NOT_FOUND)

        denied = _user_management_denial(request.user, target_user)
        if denied:
            return Response({'success': False, 'error': {'code': 'PERMISSION_DENIED', 'message': denied}}, status=status.HTTP_403_FORBIDDEN)

        serializer = UserStatusChangeSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)

        is_active = serializer.validated_data['is_active']
        reason = serializer.validated_data['reason']

        old_status = target_user.is_active
        target_user.is_active = is_active
        target_user.save(update_fields=['is_active', 'updated_at'])

        AuditEntry.objects.create(
            actor=request.user,
            institution=target_user.institution,
            action_type='UPDATE',
            entity_name='User',
            entity_id=str(target_user.id),
            old_values={'is_active': old_status},
            new_values={'is_active': is_active},
            reason=reason,
            client_ip=get_client_ip(request)
        )

        status_str = "activated" if is_active else "disabled"
        return Response({
            'success': True,
            'message': f"Account for {target_user.email} was successfully {status_str}.",
            'user': UserAdminSerializer(target_user).data,
        })

    @extend_schema(exclude=True)
    def patch(self, request, user_id):
        return self.post(request, user_id)


class AcademicConfigView(views.APIView):
    """Lists and manages academic structure configuration."""
    permission_classes = [IsAdminRole]

    @extend_schema(responses={200: dict})
    def get(self, request):
        inst = get_current_institution(request)
        if inst is None:
            return Response({'success': False, 'error': {'code': 'INSTITUTION_REQUIRED', 'message': 'Your account is not linked to an institution.'}}, status=status.HTTP_403_FORBIDDEN)

        return Response({
            'success': True,
            'data': {
                'academic_years': AcademicYearSerializer(AcademicYear.objects.filter(institution=inst), many=True).data,
                'semesters': SemesterSerializer(
                    Semester.objects.filter(academic_year__institution=inst).select_related('program', 'academic_year'), many=True
                ).data,
                'departments': DepartmentSerializer(Department.objects.filter(institution=inst), many=True).data,
                'divisions': [
                    {**DivisionSerializer(d).data, 'department': d.semester.program.department_id, 'display_name': str(d)}
                    for d in Division.objects.filter(semester__academic_year__institution=inst).select_related('semester__program', 'semester__academic_year')
                ],
                'subjects': SubjectSerializer(
                    Subject.objects.filter(institution=inst).select_related('department', 'semester__program', 'semester__academic_year'), many=True
                ).data,
                'statutory_threshold': float(inst.statutory_attendance_threshold),
                'correction_window_hours': inst.faculty_correction_window_hours,
            },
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

        from .services.backup import get_backup_dir, verify_backup_records
        newest = max((f.stat().st_mtime for f in get_backup_dir().glob('ams_*') if f.suffix != '.sha256'), default=None)

        active_db = settings.DATABASES['default']['NAME']
        active_size = os.path.getsize(active_db) if os.path.exists(active_db) else 0

        return Response({
            'success': True,
            'baseline_verified': baseline_verified,
            'baseline_hash': baseline_hash,
            **verify_backup_records(DatabaseBackupRecord.objects.all()[:20]),
            'latest_backup_at': datetime.fromtimestamp(newest, tz=dt_timezone.utc).isoformat() if newest else None,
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

