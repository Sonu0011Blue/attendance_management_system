import os
import uuid
from PIL import Image
from django.conf import settings
from rest_framework import views, status, permissions
from rest_framework.response import Response
from rest_framework.parsers import MultiPartParser, FormParser
from django.db import transaction
from django.shortcuts import get_object_or_404
from drf_spectacular.utils import extend_schema

from .models import Institution
from .serializers import (
    InstitutionSerializer,
    PublicInstitutionConfigSerializer,
    InstitutionOnboardingSerializer,
    InstitutionSettingsSerializer,
)
from .permissions import IsPlatformAdmin, IsInstitutionAdmin
from .middleware import get_current_institution
from apps.accounts.models import User
from apps.academics.models import Department, AcademicYear
from apps.audit.models import AuditEntry
from apps.students.models import Student
from apps.timetable.models import LectureSession

class CurrentInstitutionPublicView(views.APIView):
    """
    Public endpoint providing current institutional branding, display name,
    accent color, logo URL, and statutory attendance thresholds.
    """
    permission_classes = [permissions.AllowAny]

    @extend_schema(responses={200: PublicInstitutionConfigSerializer})
    def get(self, request):
        inst = get_current_institution(request)
        if not inst:
            inst = Institution.objects.filter(code='GCOEK').first() or Institution.objects.first()

        if not inst:
            return Response({
                'name': 'Government College of Engineering, Kolhapur',
                'code': 'GCOEK',
                'slug': 'gcoek',
                'short_name': 'GCOE',
                'active_department': 'Computer Science & Engineering',
                'semester_type': 'Odd',
                'semester_number': 'Sem V',
                'academic_year': '2026–27',
                'session_start_date': '2026-08-01',
                'session_end_date': '2026-12-31',
                'footer_text': 'Government College of Engineering, Kolhapur • Affiliated to Dr. Babasaheb Ambedkar Technological University',
                'logo_url': '',
                'brand_color': '#1E3A8A',
                'statutory_attendance_threshold': 75.00,
                'default_attendance_status': 'PRESENT',
                'faculty_correction_window_hours': 24,
                'academic_calendar_type': 'SEMESTER',
                'status': 'ACTIVE',
            })

        return Response(PublicInstitutionConfigSerializer(inst).data)


class InstitutionListView(views.APIView):
    """
    Lists registered colleges.
    - Platform Administrators view all colleges with tenant metrics.
    - College Administrators view their own authorized college.
    """
    permission_classes = [permissions.IsAuthenticated]

    @extend_schema(responses={200: InstitutionSerializer(many=True)})
    def get(self, request):
        user = request.user
        is_platform_admin = getattr(user, 'role', '') == 'PLATFORM_ADMIN' or (
            user.is_superuser and getattr(user, 'institution_id', None) is None
        )

        if is_platform_admin:
            institutions = Institution.objects.all().order_by('name')
        else:
            institutions = Institution.objects.filter(id=user.institution_id)

        serializer = InstitutionSerializer(institutions, many=True)
        return Response({
            'success': True,
            'count': institutions.count(),
            'results': serializer.data,
        })


class InstitutionDetailView(views.APIView):
    """Retrieves and updates institutional configuration."""
    permission_classes = [IsInstitutionAdmin]

    @extend_schema(responses={200: InstitutionSerializer})
    def get(self, request, pk):
        user = request.user
        is_platform_admin = getattr(user, 'role', '') == 'PLATFORM_ADMIN' or user.is_superuser

        if is_platform_admin:
            inst = get_object_or_404(Institution, pk=pk)
        else:
            inst = get_object_or_404(Institution, pk=pk, id=user.institution_id)

        return Response({
            'success': True,
            'institution': InstitutionSerializer(inst).data,
        })

    @extend_schema(request=InstitutionSerializer, responses={200: InstitutionSerializer})
    def patch(self, request, pk):
        user = request.user
        is_platform_admin = getattr(user, 'role', '') == 'PLATFORM_ADMIN' or user.is_superuser

        if is_platform_admin:
            inst = get_object_or_404(Institution, pk=pk)
        else:
            inst = get_object_or_404(Institution, pk=pk, id=user.institution_id)

        serializer = InstitutionSerializer(inst, data=request.data, partial=True)
        serializer.is_valid(raise_exception=True)
        serializer.save()

        AuditEntry.objects.create(
            institution=inst,
            actor=user,
            action_type='UPDATE',
            entity_name='Institution',
            entity_id=str(inst.id),
            new_values=serializer.validated_data,
            reason=f"Institutional profile & branding updated by {user.email}",
        )

        return Response({
            'success': True,
            'institution': serializer.data,
            'message': 'Institutional configuration updated successfully.',
        })


class InstitutionOnboardingView(views.APIView):
    """
    Atomic 8-Step Institution Onboarding endpoint.
    Restricted to Platform Administrators.
    Creates Institution, initial Academic Year, Departments, and initial Staff accounts.
    """
    permission_classes = [IsPlatformAdmin]

    @extend_schema(request=InstitutionOnboardingSerializer, responses={201: dict, 400: dict})
    def post(self, request):
        serializer = InstitutionOnboardingSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        d = serializer.validated_data

        with transaction.atomic():
            # 1. Create Institution
            institution = Institution.objects.create(
                name=d['name'],
                code=d['code'],
                slug=d['slug'],
                status=d.get('status', 'ACTIVE'),
                contact_email=d.get('contact_email', ''),
                contact_phone=d.get('contact_phone', ''),
                address=d.get('address', ''),
                website=d.get('website', ''),
                logo_url=d.get('logo_url', ''),
                brand_color=d.get('brand_color', '#1E3A8A'),
                statutory_attendance_threshold=d.get('statutory_attendance_threshold', 75.00),
                faculty_correction_window_hours=d.get('faculty_correction_window_hours', 24),
                academic_calendar_type=d.get('academic_calendar_type', 'SEMESTER'),
            )

            # 2. Create Initial Academic Year
            academic_year = AcademicYear.objects.create(
                institution=institution,
                name=d.get('academic_year_name', '2026-2027'),
                start_date=d.get('academic_year_start', '2026-06-15'),
                end_date=d.get('academic_year_end', '2027-05-31'),
                is_current=True,
            )

            # 3. Create Initial Departments
            created_depts = []
            for dept_data in d.get('departments', []):
                dept = Department.objects.create(
                    institution=institution,
                    name=dept_data['name'],
                    code=dept_data['code'].upper(),
                    description=dept_data.get('description', ''),
                )
                created_depts.append(dept)

            # 4. Create Initial Administrator Account
            admin_user = User.objects.create_user(
                email=d['admin_email'],
                full_name=d.get('admin_full_name', f"Admin {institution.code}"),
                role='ADMIN',
                institution=institution,
                is_staff=True,
                password=d.get('admin_password') or None,
            )

            # 5. Create Principal Account if provided
            principal_user = None
            if d.get('principal_email'):
                principal_user = User.objects.create_user(
                    email=d['principal_email'],
                    full_name=d.get('principal_full_name', f"Principal {institution.code}"),
                    role='PRINCIPAL',
                    institution=institution,
                    is_staff=False,
                )

            # 6. Audit Trail
            AuditEntry.objects.create(
                institution=institution,
                actor=request.user if request.user.is_authenticated else None,
                action_type='CREATE',
                entity_name='Institution',
                entity_id=str(institution.id),
                new_values={'name': institution.name, 'code': institution.code, 'admin': admin_user.email},
                reason=f"New institution onboarded: {institution.name} ({institution.code})",
            )

        return Response({
            'success': True,
            'message': f"Institution '{institution.name}' onboarded successfully.",
            'institution': InstitutionSerializer(institution).data,
            'admin_account': {
                'id': admin_user.id,
                'email': admin_user.email,
                'full_name': admin_user.full_name,
                'role': admin_user.role,
            },
            'academic_year': {
                'id': academic_year.id,
                'name': academic_year.name,
            },
            'departments_count': len(created_depts),
        }, status=status.HTTP_201_CREATED)


class InstitutionStatusToggleView(views.APIView):
    """Toggles institution state (ACTIVE / SUSPENDED)."""
    permission_classes = [IsPlatformAdmin]

    @extend_schema(responses={200: dict})
    def post(self, request, pk):
        inst = get_object_or_404(Institution, pk=pk)
        new_status = request.data.get('status')
        if new_status not in dict(Institution.STATUS_CHOICES):
            return Response(
                {'success': False, 'message': 'Invalid status parameter.'},
                status=status.HTTP_400_BAD_REQUEST
            )

        old_status = inst.status
        inst.status = new_status
        inst.save(update_fields=['status'])

        AuditEntry.objects.create(
            institution=inst,
            actor=request.user,
            action_type='UPDATE',
            entity_name='Institution',
            entity_id=str(inst.id),
            old_values={'status': old_status},
            new_values={'status': new_status},
            reason=request.data.get('reason', f"Institution status changed to {new_status}"),
        )

        return Response({
            'success': True,
            'institution_id': inst.id,
            'old_status': old_status,
            'new_status': new_status,
            'message': f"Institution status updated to {new_status}.",
        })


class PlatformOverviewView(views.APIView):
    """
    Platform-wide aggregate metrics for Platform Administrators.
    Overview across all registered institutional colleges.
    """
    permission_classes = [IsPlatformAdmin]

    @extend_schema(responses={200: dict})
    def get(self, request):
        institutions = Institution.objects.all().order_by('name')
        
        total_students = Student.objects.count()
        total_faculty = User.objects.filter(role='FACULTY').count()
        total_sessions = LectureSession.objects.count()

        inst_breakdown = []
        for inst in institutions:
            inst_breakdown.append({
                'id': inst.id,
                'name': inst.name,
                'code': inst.code,
                'slug': inst.slug,
                'status': inst.status,
                'brand_color': inst.brand_color,
                'students_count': inst.students.count(),
                'faculty_count': inst.users.filter(role='FACULTY').count(),
                'departments_count': inst.departments.count(),
                'created_at': inst.created_at,
            })

        return Response({
            'success': True,
            'summary': {
                'total_institutions': institutions.count(),
                'active_institutions': institutions.filter(status='ACTIVE').count(),
                'suspended_institutions': institutions.filter(status='SUSPENDED').count(),
                'total_students_across_platform': total_students,
                'total_faculty_across_platform': total_faculty,
                'total_sessions_across_platform': total_sessions,
            },
            'institutions': inst_breakdown,
        })


def _resolve_admin_institution(request):
    """Helper resolving the authorized target institution for an administrator."""
    user = getattr(request, 'user', None)
    if not (user and user.is_authenticated):
        return None

    if getattr(user, 'role', '') == 'PLATFORM_ADMIN' or user.is_superuser:
        context_inst = get_current_institution(request)
        if context_inst:
            return context_inst
        header_code = request.headers.get('X-Institution-Context')
        if header_code:
            inst = Institution.objects.filter(code=header_code).first()
            if inst:
                return inst
        return Institution.objects.first()

    if getattr(user, 'role', '') == 'ADMIN' and getattr(user, 'institution_id', None):
        return Institution.objects.filter(id=user.institution_id).first()

    return None


class InstitutionSettingsView(views.APIView):
    """
    Authenticated Admin endpoint to retrieve and configure branding and academic settings.
    Restricted to authorized Administrators (RULE-AUTH-002).
    """
    permission_classes = [IsInstitutionAdmin]

    @extend_schema(responses={200: InstitutionSettingsSerializer})
    def get(self, request):
        inst = _resolve_admin_institution(request)
        if not inst:
            return Response({'success': False, 'error': 'No active institutional context found.'}, status=status.HTTP_404_NOT_FOUND)

        return Response({
            'success': True,
            'settings': InstitutionSettingsSerializer(inst).data,
        })

    @extend_schema(request=InstitutionSettingsSerializer, responses={200: InstitutionSettingsSerializer})
    def patch(self, request):
        inst = _resolve_admin_institution(request)
        if not inst:
            return Response({'success': False, 'error': 'No active institutional context found.'}, status=status.HTTP_404_NOT_FOUND)

        serializer = InstitutionSettingsSerializer(inst, data=request.data, partial=True)
        serializer.is_valid(raise_exception=True)

        with transaction.atomic():
            updated_inst = serializer.save()

            # Synchronize active academic year for future sessions without mutating historical records
            ay_name = serializer.validated_data.get('academic_year')
            start_d = serializer.validated_data.get('session_start_date') or updated_inst.session_start_date
            end_d = serializer.validated_data.get('session_end_date') or updated_inst.session_end_date
            if ay_name:
                ay, created = AcademicYear.objects.get_or_create(
                    institution=updated_inst,
                    name=ay_name,
                    defaults={
                        'start_date': start_d or '2026-08-01',
                        'end_date': end_d or '2026-12-31',
                        'is_current': True,
                    }
                )
                if not created:
                    if start_d:
                        ay.start_date = start_d
                    if end_d:
                        ay.end_date = end_d
                    ay.is_current = True
                    ay.save()
                AcademicYear.objects.filter(institution=updated_inst).exclude(id=ay.id).update(is_current=False)

            AuditEntry.objects.create(
                institution=updated_inst,
                actor=request.user,
                action_type='UPDATE',
                entity_name='InstitutionSettings',
                entity_id=str(updated_inst.id),
                new_values={k: str(v) for k, v in serializer.validated_data.items()},
                reason=f"Institutional branding and academic configuration updated by {request.user.email}",
            )

        return Response({
            'success': True,
            'message': 'Institutional branding and academic settings saved successfully.',
            'settings': InstitutionSettingsSerializer(updated_inst).data,
        })


class InstitutionLogoUploadView(views.APIView):
    """
    Secure endpoint for uploading, validating, replacing, or removing college logos.
    Restricted to authorized Administrators (RULE-AUTH-002).
    """
    permission_classes = [IsInstitutionAdmin]
    parser_classes = [MultiPartParser, FormParser]

    @extend_schema(responses={200: dict, 400: dict})
    def post(self, request):
        inst = _resolve_admin_institution(request)
        if not inst:
            return Response({'success': False, 'error': 'No active institutional context found.'}, status=status.HTTP_404_NOT_FOUND)

        logo_file = request.FILES.get('logo') or request.FILES.get('file')
        if not logo_file:
            return Response({'success': False, 'error': 'No image file uploaded. Please select a valid logo file.'}, status=status.HTTP_400_BAD_REQUEST)

        # 1. Size constraint: 2MB max
        max_bytes = 2 * 1024 * 1024
        if logo_file.size > max_bytes:
            return Response(
                {'success': False, 'error': f"File size ({logo_file.size // 1024} KB) exceeds the maximum allowed limit of 2MB."},
                status=status.HTTP_400_BAD_REQUEST
            )

        # 2. Extension validation
        ext = os.path.splitext(logo_file.name)[1].lower()
        allowed_extensions = {'.png', '.jpg', '.jpeg', '.webp'}
        if ext not in allowed_extensions:
            return Response(
                {'success': False, 'error': f"Extension '{ext}' is not supported. Permitted extensions: PNG, JPEG, WebP."},
                status=status.HTTP_400_BAD_REQUEST
            )

        # 3. MIME type validation
        allowed_mimes = {'image/png', 'image/jpeg', 'image/pjpeg', 'image/webp'}
        if logo_file.content_type.lower() not in allowed_mimes:
            return Response(
                {'success': False, 'error': f"MIME type '{logo_file.content_type}' is invalid. Expected an image file."},
                status=status.HTTP_400_BAD_REQUEST
            )

        # 4. Strict real image verification via Pillow
        try:
            img = Image.open(logo_file)
            img.verify()
            logo_file.seek(0)
            img = Image.open(logo_file)
            fmt = (img.format or '').upper()
            if fmt not in {'PNG', 'JPEG', 'WEBP'}:
                return Response(
                    {'success': False, 'error': f"Image structure '{fmt}' is not permitted."},
                    status=status.HTTP_400_BAD_REQUEST
                )
            w, h = img.size
            if w < 16 or h < 16 or w > 4096 or h > 4096:
                return Response(
                    {'success': False, 'error': f"Image dimensions ({w}x{h}) must be between 16x16 and 4096x4096 pixels."},
                    status=status.HTTP_400_BAD_REQUEST
                )
        except Exception as err:
            return Response(
                {'success': False, 'error': f"Uploaded file is corrupt or not an authentic image: {str(err)}"},
                status=status.HTTP_400_BAD_REQUEST
            )

        # 5. Safe server-side filename generation
        safe_ext = '.jpg' if ext == '.jpeg' else ext
        safe_filename = f"logo_{inst.slug}_{inst.id}_{uuid.uuid4().hex[:12]}{safe_ext}"
        logos_dir = os.path.join(settings.MEDIA_ROOT, 'public', 'logos')
        os.makedirs(logos_dir, exist_ok=True)
        dest_path = os.path.join(logos_dir, safe_filename)

        # 6. Atomic write and persistence
        old_logo = inst.logo_url
        try:
            logo_file.seek(0)
            with open(dest_path, 'wb+') as dest:
                for chunk in logo_file.chunks():
                    dest.write(chunk)

            with transaction.atomic():
                inst.logo_url = f"/media/public/logos/{safe_filename}"
                inst.save()

                AuditEntry.objects.create(
                    institution=inst,
                    actor=request.user,
                    action_type='UPDATE',
                    entity_name='InstitutionLogo',
                    entity_id=str(inst.id),
                    old_values={'logo_url': old_logo},
                    new_values={'logo_url': inst.logo_url},
                    reason=f"College crest / logo updated by {request.user.email}",
                )
        except Exception as write_err:
            if os.path.exists(dest_path):
                os.remove(dest_path)
            inst.logo_url = old_logo
            return Response(
                {'success': False, 'error': f"Failed to persist logo file: {str(write_err)}"},
                status=status.HTTP_500_INTERNAL_SERVER_ERROR
            )

        return Response({
            'success': True,
            'message': 'Institutional logo uploaded and published successfully.',
            'logo_url': inst.logo_url,
        })

    @extend_schema(responses={200: dict})
    def delete(self, request):
        inst = _resolve_admin_institution(request)
        if not inst:
            return Response({'success': False, 'error': 'No active institutional context found.'}, status=status.HTTP_404_NOT_FOUND)

        old_logo = inst.logo_url
        inst.logo_url = ''
        inst.save()

        AuditEntry.objects.create(
            institution=inst,
            actor=request.user,
            action_type='DELETE',
            entity_name='InstitutionLogo',
            entity_id=str(inst.id),
            old_values={'logo_url': old_logo},
            new_values={'logo_url': ''},
            reason=f"College crest / logo removed by {request.user.email}",
        )

        return Response({
            'success': True,
            'message': 'Institutional logo removed successfully. System has reverted to the initials seal fallback.',
            'logo_url': '',
        })
