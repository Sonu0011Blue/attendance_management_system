import json
from rest_framework import viewsets, permissions, status
from rest_framework.views import APIView
from rest_framework.response import Response
from rest_framework.parsers import MultiPartParser, FormParser, JSONParser
from django.http import FileResponse, Http404
from drf_spectacular.utils import extend_schema
from apps.common.permissions import IsHODOrAdminRole
from apps.attendance.models import AttendanceRecord
from .models import CorrectionRequest, CorrectionAttachment
from .serializers import (
    SubmitCorrectionSerializer, ReviewCorrectionSerializer,
    RespondCorrectionSerializer, CorrectionRequestSerializer,
    CorrectionAttachmentSerializer
)
from .services import (
    submit_correction_request, review_correction_request,
    respond_to_info_request, add_attachments_to_correction
)


class SubmitCorrectionView(APIView):
    permission_classes = [permissions.IsAuthenticated]
    parser_classes = [MultiPartParser, FormParser, JSONParser]

    @extend_schema(request=SubmitCorrectionSerializer, responses={200: CorrectionRequestSerializer, 400: dict})
    def post(self, request):
        serializer = SubmitCorrectionSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        data = serializer.validated_data

        rec_id = data.get('attendance_record_id')
        session_id = data.get('session_id')
        student_id = data.get('student_id')

        try:
            if rec_id:
                record = AttendanceRecord.objects.select_related(
                    'session__division__semester__program__department',
                    'session__subject'
                ).get(id=rec_id)
            else:
                record = AttendanceRecord.objects.select_related(
                    'session__division__semester__program__department',
                    'session__subject'
                ).get(session_id=session_id, student_id=student_id)
        except AttendanceRecord.DoesNotExist:
            return Response({
                'success': False,
                'error': {'code': 'NOT_FOUND', 'message': 'Attendance record not found.'}
            }, status=status.HTTP_404_NOT_FOUND)

        # Parse attached files
        files = (
            request.FILES.getlist('files')
            or request.FILES.getlist('attachments')
            or request.FILES.getlist('evidence_files')
        )
        if not files:
            single = request.FILES.get('files') or request.FILES.get('file') or request.FILES.get('evidence_files') or request.FILES.get('attachment')
            if single:
                files = [single]

        raw_desc = (
            request.data.get('descriptions')
            or request.data.get('file_descriptions')
            or request.data.get('evidence_descriptions')
        )
        descriptions = {}
        if raw_desc:
            if isinstance(raw_desc, str):
                try:
                    descriptions = json.loads(raw_desc)
                except Exception:
                    descriptions = [raw_desc]
            elif isinstance(raw_desc, (dict, list)):
                descriptions = raw_desc

        try:
            req = submit_correction_request(
                record=record,
                new_status=data['new_status'],
                reason=data['reason'],
                user=request.user,
                files=files,
                descriptions=descriptions
            )
            return Response({
                'success': True,
                'message': 'Correction processed.' if req.status == 'AUTO_APPLIED' else 'Correction submitted for HOD review.',
                'correction': CorrectionRequestSerializer(req, context={'request': request}).data
            }, status=status.HTTP_200_OK)
        except PermissionError as pe:
            return Response({
                'success': False,
                'error': {'code': 'PERMISSION_DENIED', 'message': str(pe)}
            }, status=status.HTTP_403_FORBIDDEN)
        except ValueError as ve:
            return Response({
                'success': False,
                'error': {'code': 'VALIDATION_ERROR', 'message': str(ve)}
            }, status=status.HTTP_400_BAD_REQUEST)


class CorrectionRequestViewSet(viewsets.ReadOnlyModelViewSet):
    queryset = CorrectionRequest.objects.all()
    serializer_class = CorrectionRequestSerializer
    filterset_fields = ['status', 'requested_by']

    def get_queryset(self):
        user = self.request.user
        qs = CorrectionRequest.objects.all().select_related(
            'attendance_record__student',
            'attendance_record__session__division__semester__program__department',
            'attendance_record__session__subject',
            'requested_by',
            'reviewed_by'
        ).prefetch_related('attachments')

        if not user or not user.is_authenticated:
            return qs.none()
        if user.role == 'PLATFORM_ADMIN':
            return qs
        if not getattr(user, 'institution_id', None):
            return qs.none()
        qs = qs.filter(attendance_record__session__institution_id=user.institution_id)

        if user.role in ['ADMIN', 'PRINCIPAL']:
            return qs
        elif user.role == 'FACULTY':
            return qs.filter(requested_by=user)
        elif user.role == 'HOD' and user.department_id:
            return qs.filter(
                attendance_record__session__division__semester__program__department_id=user.department_id
            )
        return qs.none()


class ReviewCorrectionView(APIView):
    permission_classes = [IsHODOrAdminRole]

    @extend_schema(request=ReviewCorrectionSerializer, responses={200: CorrectionRequestSerializer, 400: dict})
    def post(self, request, pk):
        try:
            correction = CorrectionRequest.objects.select_related(
                'attendance_record__session__division__semester__program',
                'attendance_record__session__subject'
            ).get(id=pk)
        except CorrectionRequest.DoesNotExist:
            return Response({
                'success': False,
                'error': {'code': 'NOT_FOUND', 'message': 'Correction request not found.'}
            }, status=status.HTTP_404_NOT_FOUND)

        from apps.common.policy import can
        from .services import StaleCorrectionError

        if not can(request.user, 'review_correction', correction):
            return Response({
                'success': False,
                'error': {
                    'code': 'PERMISSION_DENIED',
                    'message': 'You are not authorized to review this correction request.'
                }
            }, status=status.HTTP_403_FORBIDDEN)

        serializer = ReviewCorrectionSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        vdata = serializer.validated_data

        action = vdata.get('action')
        if not action:
            action = 'APPROVE' if vdata.get('approved') else 'REJECT'

        try:
            updated = review_correction_request(
                correction=correction,
                action=action,
                reviewer=request.user,
                remarks=vdata.get('remarks', '')
            )
            return Response({
                'success': True,
                'message': f"Correction request {updated.status.lower().replace('_', ' ')}.",
                'correction': CorrectionRequestSerializer(updated, context={'request': request}).data
            })
        except StaleCorrectionError as sce:
            return Response({
                'success': False,
                'error': {'code': 'STALE_CORRECTION', 'message': str(sce)}
            }, status=status.HTTP_409_CONFLICT)
        except PermissionError as pe:
            return Response({
                'success': False,
                'error': {'code': 'PERMISSION_DENIED', 'message': str(pe)}
            }, status=status.HTTP_403_FORBIDDEN)
        except ValueError as ve:
            return Response({
                'success': False,
                'error': {'code': 'VALIDATION_ERROR', 'message': str(ve)}
            }, status=status.HTTP_400_BAD_REQUEST)


class RespondCorrectionView(APIView):
    permission_classes = [permissions.IsAuthenticated]
    parser_classes = [MultiPartParser, FormParser, JSONParser]

    @extend_schema(request=RespondCorrectionSerializer, responses={200: CorrectionRequestSerializer, 400: dict})
    def post(self, request, pk):
        try:
            correction = CorrectionRequest.objects.select_related(
                'attendance_record__session__division__semester__program',
                'requested_by'
            ).get(id=pk)
        except CorrectionRequest.DoesNotExist:
            return Response({
                'success': False,
                'error': {'code': 'NOT_FOUND', 'message': 'Correction request not found.'}
            }, status=status.HTTP_404_NOT_FOUND)

        serializer = RespondCorrectionSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)

        files = (
            request.FILES.getlist('files')
            or request.FILES.getlist('attachments')
            or request.FILES.getlist('evidence_files')
        )
        if not files:
            single = request.FILES.get('files') or request.FILES.get('file') or request.FILES.get('evidence_files') or request.FILES.get('attachment')
            if single:
                files = [single]

        raw_desc = (
            request.data.get('descriptions')
            or request.data.get('file_descriptions')
            or request.data.get('evidence_descriptions')
        )
        descriptions = {}
        if raw_desc:
            if isinstance(raw_desc, str):
                try:
                    descriptions = json.loads(raw_desc)
                except Exception:
                    descriptions = [raw_desc]
            elif isinstance(raw_desc, (dict, list)):
                descriptions = raw_desc

        try:
            updated = respond_to_info_request(
                correction=correction,
                user=request.user,
                response_note=serializer.validated_data['response_note'],
                files=files,
                descriptions=descriptions
            )
            return Response({
                'success': True,
                'message': 'Information and supplementary evidence submitted for HOD review.',
                'correction': CorrectionRequestSerializer(updated, context={'request': request}).data
            })
        except PermissionError as pe:
            return Response({
                'success': False,
                'error': {'code': 'PERMISSION_DENIED', 'message': str(pe)}
            }, status=status.HTTP_403_FORBIDDEN)
        except ValueError as ve:
            return Response({
                'success': False,
                'error': {'code': 'VALIDATION_ERROR', 'message': str(ve)}
            }, status=status.HTTP_400_BAD_REQUEST)


class CorrectionAttachmentUploadView(APIView):
    permission_classes = [permissions.IsAuthenticated]
    parser_classes = [MultiPartParser, FormParser]

    def post(self, request, pk):
        try:
            correction = CorrectionRequest.objects.get(id=pk)
        except CorrectionRequest.DoesNotExist:
            return Response({
                'success': False,
                'error': {'code': 'NOT_FOUND', 'message': 'Correction request not found.'}
            }, status=status.HTTP_404_NOT_FOUND)

        if correction.requested_by_id != request.user.id and not (request.user.role in ['ADMIN'] or request.user.is_superuser):
            return Response({
                'success': False,
                'error': {'code': 'PERMISSION_DENIED', 'message': 'Only the requester can upload attachments.'}
            }, status=status.HTTP_403_FORBIDDEN)

        files = (
            request.FILES.getlist('files')
            or request.FILES.getlist('attachments')
            or request.FILES.getlist('evidence_files')
        )
        if not files:
            single = request.FILES.get('files') or request.FILES.get('file') or request.FILES.get('evidence_files') or request.FILES.get('attachment')
            if single:
                files = [single]
        if not files:
            return Response({
                'success': False,
                'error': {'code': 'VALIDATION_ERROR', 'message': 'No files provided.'}
            }, status=status.HTTP_400_BAD_REQUEST)

        raw_desc = (
            request.data.get('descriptions')
            or request.data.get('file_descriptions')
            or request.data.get('evidence_descriptions')
        )
        descriptions = {}
        if raw_desc:
            if isinstance(raw_desc, str):
                try:
                    descriptions = json.loads(raw_desc)
                except Exception:
                    descriptions = [raw_desc]
            elif isinstance(raw_desc, (dict, list)):
                descriptions = raw_desc

        try:
            attachments = add_attachments_to_correction(
                correction,
                request.user,
                files,
                descriptions=descriptions
            )
            return Response({
                'success': True,
                'attachments': CorrectionAttachmentSerializer(attachments, many=True, context={'request': request}).data
            })
        except PermissionError as pe:
            return Response({
                'success': False,
                'error': {'code': 'PERMISSION_DENIED', 'message': str(pe)}
            }, status=status.HTTP_403_FORBIDDEN)
        except ValueError as ve:
            return Response({
                'success': False,
                'error': {'code': 'VALIDATION_ERROR', 'message': str(ve)}
            }, status=status.HTTP_400_BAD_REQUEST)


def _check_attachment_authorization(user, attachment: CorrectionAttachment) -> bool:
    """
    Object-level security checker for evidence attachments (R3.1).
    Delegates to centralized fail-closed policy.
    """
    from apps.common.policy import can
    return can(user, 'download_evidence', attachment)


def _serve_protected_attachment(request, attachment: CorrectionAttachment, disposition: str):
    """Serve private evidence via X-Accel-Redirect in production or FileResponse in dev/tests."""
    from django.conf import settings
    from django.http import HttpResponse
    from apps.audit.services import log_audit_entry

    log_audit_entry(
        actor=request.user,
        action_type='EVIDENCE_ACCESS',
        entity_name='CorrectionAttachment',
        entity_id=attachment.id,
        new_values={'disposition': disposition, 'filename': attachment.original_filename},
        reason=f"Evidence attachment {disposition} accessed",
        client_ip=request.META.get('REMOTE_ADDR', ''),
    )

    if not settings.DEBUG and getattr(settings, 'USE_X_ACCEL_REDIRECT', False):
        resp = HttpResponse(content_type=attachment.content_type)
        resp['X-Accel-Redirect'] = f"/_protected_media/{attachment.file.name}"
        resp['Content-Disposition'] = f'{disposition}; filename="{attachment.original_filename}"'
        resp['X-Content-Type-Options'] = 'nosniff'
        resp['Cache-Control'] = 'private, no-store'
        return resp

    try:
        file_handle = attachment.file.open('rb')
    except (FileNotFoundError, ValueError):
        return Response({
            'success': False,
            'error': {'code': 'FILE_UNAVAILABLE', 'message': 'The attachment file is unavailable on storage.'}
        }, status=status.HTTP_404_NOT_FOUND)

    response = FileResponse(file_handle, content_type=attachment.content_type)
    response['Content-Disposition'] = f'{disposition}; filename="{attachment.original_filename}"'
    response['X-Content-Type-Options'] = 'nosniff'
    response['Cache-Control'] = 'private, no-store'
    return response


class CorrectionAttachmentPreviewView(APIView):
    permission_classes = [permissions.IsAuthenticated]

    def get(self, request, pk):
        try:
            attachment = CorrectionAttachment.objects.select_related(
                'correction_request__attendance_record__session__division__semester__program'
            ).get(id=pk)
        except CorrectionAttachment.DoesNotExist:
            raise Http404("Attachment not found.")

        if not _check_attachment_authorization(request.user, attachment):
            return Response({
                'success': False,
                'error': {
                    'code': 'PERMISSION_DENIED',
                    'message': 'You do not have authorization to view this supporting evidence attachment.'
                }
            }, status=status.HTTP_403_FORBIDDEN)

        return _serve_protected_attachment(request, attachment, 'inline')


class CorrectionAttachmentDownloadView(APIView):
    permission_classes = [permissions.IsAuthenticated]

    def get(self, request, pk):
        try:
            attachment = CorrectionAttachment.objects.select_related(
                'correction_request__attendance_record__session__division__semester__program'
            ).get(id=pk)
        except CorrectionAttachment.DoesNotExist:
            raise Http404("Attachment not found.")

        if not _check_attachment_authorization(request.user, attachment):
            return Response({
                'success': False,
                'error': {
                    'code': 'PERMISSION_DENIED',
                    'message': 'You do not have authorization to download this supporting evidence attachment.'
                }
            }, status=status.HTTP_403_FORBIDDEN)

        return _serve_protected_attachment(request, attachment, 'attachment')
