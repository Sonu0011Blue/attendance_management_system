import math
import logging
from django.utils import timezone
from django.db import transaction
from django.db.models import Q
from django.core.validators import validate_email
from django.core.exceptions import ValidationError
from rest_framework import permissions, status
from rest_framework.views import APIView
from rest_framework.response import Response

from apps.common.permissions import IsFacultyOrHODOrAdminRole, IsAcademicLeadershipRole
from apps.students.models import Student
from apps.academics.models import Subject, Department
from apps.accounts.models import User
from apps.faculty.models import FacultyAssignment
from apps.timetable.models import LectureSession
from apps.attendance.services import calculate_student_attendance
from .models import AttendanceIntervention, AppNotification, NotificationOutbox
from .serializers import AttendanceInterventionSerializer
from .services import enqueue_outbox_dispatch

logger = logging.getLogger(__name__)

STANDARD_TEMPLATES = {
    'PARENT_ALERT': {
        'name': 'Parent Attendance Alert',
        'default_recipient': 'PARENT',
        'subject': 'Urgent Attendance Defaulter Alert: {student_name} (Roll: {roll_number}) Below {statutory_threshold}% Requirement',
        'body': (
            'Dear {recipient_name},\n\n'
            'This is an official statutory notice from Government College of Engineering Kolhapur regarding the academic attendance of your ward, '
            '{student_name} (Roll No: {roll_number}, PRN: ...{last_4_prn}), currently enrolled in {division_name} ({department_name}).\n\n'
            'As of today, {student_name}\'s cumulative attendance has dropped to {attendance_pct}%, which is strictly below the statutory '
            'institutional threshold of {statutory_threshold}%. Out of {lectures_conducted} conducted lecture and laboratory sessions, '
            '{student_name} has attended {lectures_attended} sessions (absent for {total_absent} sessions).\n\n'
            'Statutory Recovery Requirement:\n'
            'To restore compliant standing above {statutory_threshold}%, {student_name} must attend the next {recovery_lectures} consecutive '
            'scheduled sessions without absence.\n\n'
            'Under university and institutional regulations, students failing to satisfy the mandatory {statutory_threshold}% attendance '
            'requirement face detention and disbarment from semester-end examinations.\n\n'
            'Please discuss this urgent matter with your ward and contact the department office or class coordinator if there are '
            'substantiated extenuating circumstances.\n\n'
            'Sincerely,\n'
            '{sender_name}\n'
            '{sender_role}, Government College of Engineering Kolhapur'
        ),
    },
    'STUDENT_WARNING': {
        'name': 'Student Attendance Warning',
        'default_recipient': 'STUDENT',
        'subject': 'Official Attendance Deficiency Notice: Action Required ({roll_number})',
        'body': (
            'Dear {student_name},\n\n'
            'Your cumulative attendance has been flagged in the institutional compliance register at {attendance_pct}%, which fails to meet '
            'the statutory threshold of {statutory_threshold}% mandated by college ordinances.\n\n'
            'Official Attendance Record:\n'
            '- Total Sessions Conducted: {lectures_conducted}\n'
            '- Sessions Attended: {lectures_attended}\n'
            '- Sessions Absent: {total_absent}\n'
            '- Current Attendance Percentage: {attendance_pct}%\n'
            '- Mandatory Recovery Target: Must attend next {recovery_lectures} consecutive scheduled classes\n\n'
            'Consequences of Non-Compliance:\n'
            'Continued deficiency below {statutory_threshold}% will lead to automatic inclusion in the published semester Defaulter List '
            'and withdrawal of examination clearance.\n\n'
            'You are advised to meet your Class Coordinator and subject teachers immediately to review your remediation plan.\n\n'
            'Office of Academic Affairs\n'
            'Government College of Engineering Kolhapur'
        ),
    },
    'TEACHER_NOTICE': {
        'name': 'Subject Teacher Consultation Notice',
        'default_recipient': 'FACULTY_SUBJECT',
        'subject': 'Attendance Intervention Advisory: {student_name} ({roll_number}) - {subject_name}',
        'body': (
            'Dear Prof. {recipient_name},\n\n'
            'This is an attendance intervention notice regarding student {student_name} (Roll No: {roll_number}, Division: {division_name}).\n\n'
            'The student currently has an attendance of {attendance_pct}% in your course {subject_name} ({subject_code}), having attended '
            '{lectures_attended} of {lectures_conducted} conducted classes.\n\n'
            'Please review the student\'s lab and theory engagement during upcoming contact hours and counsel them regarding required attendance recovery.\n\n'
            'Office of the Principal / HOD\n'
            'Government College of Engineering Kolhapur'
        ),
    },
    'COORDINATOR_NOTICE': {
        'name': 'Class Coordinator Review Notice',
        'default_recipient': 'CLASS_COORDINATOR',
        'subject': 'Class Coordinator Advisory: Attendance Defaulter Flag for {student_name} ({roll_number})',
        'body': (
            'Dear Class Coordinator {recipient_name},\n\n'
            'Student {student_name} (Roll No: {roll_number}, Division: {division_name}, PRN: ...{last_4_prn}) is currently deficient with '
            '{attendance_pct}% overall attendance ({lectures_attended}/{lectures_conducted} conducted sessions).\n\n'
            'Please conduct an academic counseling session with the student, review their attendance log across all enrolled subjects, '
            'and submit an intervention update to the Head of Department.\n\n'
            'Office of Academic Monitoring\n'
            'Government College of Engineering Kolhapur'
        ),
    },
    'HOD_ESCALATION': {
        'name': 'HOD Escalation Notice',
        'default_recipient': 'HOD',
        'subject': 'Administrative Escalation: Severe Attendance Deficiency - {student_name} ({department_code})',
        'body': (
            'Respected Head of Department ({department_name}),\n\n'
            'Student {student_name} (Roll No: {roll_number}, Division: {division_name}, PRN: ...{last_4_prn}) has accumulated critical attendance '
            'deficiency at {attendance_pct}% (attended: {lectures_attended}, conducted: {lectures_conducted}).\n\n'
            'This case has been formally flagged in the Executive Defaulter Monitor for departmental hearing and parent communication pursuant '
            'to statutory college guidelines.\n\n'
            'Office of the Principal\n'
            'Government College of Engineering Kolhapur'
        ),
    },
    'REMINDER': {
        'name': 'Follow-up Reminder',
        'default_recipient': 'PARENT',
        'subject': 'Follow-up Notice: Unresolved Attendance Deficiency for {student_name} ({roll_number})',
        'body': (
            'Dear {recipient_name},\n\n'
            'This is an official follow-up notification regarding {student_name} (Roll: {roll_number}, Division: {division_name}). '
            'Their cumulative attendance remains below compliance at {attendance_pct}% (threshold: {statutory_threshold}%).\n\n'
            'Immediate remedial attendance is required to avoid examination withholding.\n\n'
            'Academic Compliance Cell\n'
            'Government College of Engineering Kolhapur'
        ),
    },
    'DISCREPANCY_REVIEW': {
        'name': 'Record Discrepancy Review',
        'default_recipient': 'FACULTY_SUBJECT',
        'subject': 'Attendance Record Verification Request: {student_name} ({roll_number})',
        'body': (
            'Dear {recipient_name},\n\n'
            'An attendance record review has been requested for student {student_name} (Roll: {roll_number}, Division: {division_name}). '
            'Current system calculation shows {attendance_pct}% based on {lectures_attended} attended out of {lectures_conducted} conducted sessions.\n\n'
            'Please verify recent session rosters against your physical register or offline log and submit any necessary corrections.\n\n'
            'Institutional Compliance Desk\n'
            'Government College of Engineering Kolhapur'
        ),
    },
}

def calculate_recovery_lectures(conducted: int, attended: int, threshold_pct: float) -> int:
    """
    Computes exact minimum consecutive sessions needed to reach or exceed threshold_pct:
    (attended + x) / (conducted + x) >= T  ==>  x >= (T * conducted - attended) / (1 - T)
    """
    if conducted == 0:
        return 0
    t = threshold_pct / 100.0
    current_pct = (attended / conducted) * 100.0
    if current_pct >= threshold_pct:
        return 0
    numerator = t * conducted - attended
    denominator = 1.0 - t
    if denominator <= 0:
        return 0
    return max(0, math.ceil(numerator / denominator))


def check_user_student_access(user: User, student: Student) -> bool:
    """Enforces strict RBAC for accessing or contacting a student."""
    if not user or not user.is_authenticated:
        return False
    if user.is_superuser or user.role in ['ADMIN', 'PRINCIPAL', 'INSTITUTE_OFFICE']:
        # If institution is set, ensure multi-tenant boundary
        if getattr(user, 'institution', None) and getattr(student, 'institution', None):
            return user.institution_id == student.institution_id
        return True

    if user.role == 'HOD':
        dept = getattr(getattr(getattr(student.division, 'semester', None), 'program', None), 'department', None)
        return dept is not None and user.department_id == dept.id

    if user.role == 'FACULTY':
        # Faculty must teach this student's division or have conducted sessions for them
        has_assignment = FacultyAssignment.objects.filter(
            faculty=user,
            division=student.division,
            is_active=True
        ).exists()
        has_session = LectureSession.objects.filter(
            faculty=user,
            division=student.division
        ).exists()
        return has_assignment or has_session

    return False


class StudentInterventionContextView(APIView):
    """
    Returns complete, authoritative attendance intervention context for a student:
    - Overall attendance %, attended, conducted, threshold
    - Subject-wise deficiency breakdown with teacher names
    - Verified contact channels (Student, Parent, Subject Teachers, Class Coordinator, HOD, Admin)
    - Recovery targets & provisional data warning
    - 7 pre-populated standardized communication templates
    - Prior intervention history timeline
    """
    permission_classes = [permissions.IsAuthenticated, IsFacultyOrHODOrAdminRole]

    def get(self, request):
        student_id = request.query_params.get('student_id')
        if not student_id:
            return Response({'error': 'student_id query parameter is required.'}, status=status.HTTP_400_BAD_REQUEST)

        try:
            student = Student.objects.select_related(
                'institution',
                'division__semester__program__department',
                'division__semester__academic_year'
            ).get(id=student_id)
        except Student.DoesNotExist:
            return Response({'error': 'Student not found.'}, status=status.HTTP_404_NOT_FOUND)

        if not check_user_student_access(request.user, student):
            return Response({'error': 'Access denied: You are not authorized to view intervention details for this student.'}, status=status.HTTP_403_FORBIDDEN)

        # 1. Authoritative Overall Attendance
        att_data = calculate_student_attendance(student, use_cache=False)
        total_conducted = att_data.get('total_conducted', 0)
        total_attended = att_data.get('total_attended', 0)
        total_absent = att_data.get('total_absent', 0)
        overall_percentage = att_data.get('overall_percentage', 100.0)
        statutory_threshold = float(att_data.get('statutory_threshold', 75.0))
        is_deficient = (overall_percentage < statutory_threshold) if total_conducted > 0 else False

        recovery_lectures = calculate_recovery_lectures(total_conducted, total_attended, statutory_threshold)

        # Check for provisional status (incomplete or pending scheduled sessions in student division)
        today = timezone.now().date()
        has_pending_sessions = LectureSession.objects.filter(
            division=student.division,
            session_date__lte=today,
            status='SCHEDULED'
        ).exists()

        division = student.division
        semester = getattr(division, 'semester', None)
        program = getattr(semester, 'program', None)
        department = getattr(program, 'department', None)

        # 2. Subject-wise Breakdown
        subjects = Subject.objects.filter(semester=semester, is_active=True).order_by('code')
        subject_breakdown = []
        deficient_subjects = []

        for subj in subjects:
            s_data = calculate_student_attendance(student, subject_id=subj.id, use_cache=False)
            s_cond = s_data.get('total_conducted', 0)
            s_att = s_data.get('total_attended', 0)
            s_pct = s_data.get('overall_percentage', 100.0)
            s_def = (s_pct < statutory_threshold) if s_cond > 0 else False

            # Find assigned faculty for this subject and division
            assignment = FacultyAssignment.objects.filter(
                division=division,
                subject=subj,
                is_active=True
            ).select_related('faculty').first()

            teacher_name = assignment.faculty.full_name if assignment and assignment.faculty else None
            teacher_email = assignment.faculty.email if assignment and assignment.faculty else None

            # Fallback to recent conducted session faculty
            if not teacher_email:
                sess = LectureSession.objects.filter(
                    division=division,
                    subject=subj,
                    status='CONDUCTED'
                ).select_related('faculty').order_by('-session_date').first()
                if sess and sess.faculty:
                    teacher_name = sess.faculty.full_name
                    teacher_email = sess.faculty.email

            subj_info = {
                'subject_id': subj.id,
                'subject_name': subj.name,
                'subject_code': subj.code,
                'subject_type': subj.subject_type,
                'conducted': s_cond,
                'attended': s_att,
                'absent': s_cond - s_att,
                'percentage': s_pct,
                'is_deficient': s_def,
                'recovery_lectures': calculate_recovery_lectures(s_cond, s_att, statutory_threshold),
                'teacher_name': teacher_name or 'Unassigned Faculty',
                'teacher_email': teacher_email,
                'has_teacher_contact': bool(teacher_email),
            }
            subject_breakdown.append(subj_info)
            if s_def:
                deficient_subjects.append(subj_info)

        # 3. Resolve Verified Communication Contacts
        # Contact 1: Student
        student_contact = {
            'type': 'STUDENT',
            'name': student.full_name,
            'email': student.official_email,
            'phone': '',
            'available': bool(student.official_email),
            'label': 'Student (Official Email)',
            'description': 'Official institutional student inbox',
        }

        # Contact 2: Parent / Legal Guardian (Strictly verified + consented GuardianContact only, SEC-V-02)
        verified_guardian = student.guardian_contacts.filter(
            is_verified=True, consent_given=True
        ).exclude(email='').first()
        parent_contact = {
            'type': 'PARENT',
            'name': (verified_guardian.full_name if verified_guardian else '') or f"Parent / Guardian of {student.full_name}",
            'email': verified_guardian.email.strip() if verified_guardian else None,
            'phone': verified_guardian.phone if verified_guardian else '',
            'available': bool(verified_guardian),
            'label': 'Parent / Legal Guardian',
            'description': 'Verified emergency and statutory guardian contact with consent',
            'missing_reason': 'No verified parent/guardian contact with consent registered' if not verified_guardian else None,
        }

        # Contact 3: Subject Teachers
        teacher_contacts = []
        for d_subj in (deficient_subjects if deficient_subjects else subject_breakdown):
            if d_subj['has_teacher_contact']:
                teacher_contacts.append({
                    'type': 'FACULTY_SUBJECT',
                    'name': d_subj['teacher_name'],
                    'email': d_subj['teacher_email'],
                    'subject_id': d_subj['subject_id'],
                    'subject_name': d_subj['subject_name'],
                    'subject_code': d_subj['subject_code'],
                    'available': True,
                    'label': f"Subject Teacher: {d_subj['subject_code']}",
                    'description': f"Course instructor for {d_subj['subject_name']}",
                })

        # Contact 4: Class Coordinator / Faculty Adviser
        coord_assign = FacultyAssignment.objects.filter(
            division=division,
            is_primary=True,
            is_active=True
        ).select_related('faculty').first()
        if not coord_assign:
            coord_assign = FacultyAssignment.objects.filter(
                division=division,
                is_active=True
            ).select_related('faculty').first()

        coord_name = coord_assign.faculty.full_name if coord_assign and coord_assign.faculty else None
        coord_email = coord_assign.faculty.email if coord_assign and coord_assign.faculty else None
        coordinator_contact = {
            'type': 'CLASS_COORDINATOR',
            'name': coord_name or 'Division Coordinator',
            'email': coord_email,
            'available': bool(coord_email),
            'label': f"Class Coordinator ({division.name})",
            'description': 'Division faculty adviser and academic mentor',
            'missing_reason': 'No class coordinator currently assigned to division' if not coord_email else None,
        }

        # Contact 5: Head of Department (HOD)
        hod_user = User.objects.filter(role='HOD', department=department, is_active=True).first() if department else None
        hod_contact = {
            'type': 'HOD',
            'name': hod_user.full_name if hod_user else (f"HOD {department.name}" if department else "Head of Department"),
            'email': hod_user.email if hod_user else None,
            'available': bool(hod_user and hod_user.email),
            'label': f"Head of Department ({department.code if department else 'General'})",
            'description': 'Departmental statutory escalation authority',
            'missing_reason': 'No active HOD account found for department' if not (hod_user and hod_user.email) else None,
        }

        # Contact 6: Principal / Administrative Escalation
        principal_user = User.objects.filter(role='PRINCIPAL', is_active=True).first()
        admin_contact = {
            'type': 'ADMIN',
            'name': principal_user.full_name if principal_user else 'Principal Office',
            'email': principal_user.email if principal_user else 'principal@gcoek.ac.in',
            'available': True,
            'label': 'Office of the Principal',
            'description': 'Institutional executive leadership',
        }

        # 4. Pre-populated Standard Templates
        sender_name = request.user.full_name or request.user.email
        sender_role = request.user.role.title()

        rendered_templates = {}
        for key, tpl in STANDARD_TEMPLATES.items():
            context_vars = {
                'student_name': student.full_name,
                'roll_number': student.roll_number,
                'last_4_prn': student.last_4_prn,
                'division_name': division.name,
                'department_name': department.name if department else 'General Engineering',
                'department_code': department.code if department else 'GEN',
                'attendance_pct': f"{overall_percentage:.1f}" if overall_percentage is not None else "No sessions held",
                'lectures_attended': total_attended,
                'lectures_conducted': total_conducted,
                'total_absent': total_absent,
                'statutory_threshold': f"{statutory_threshold:.0f}",
                'recovery_lectures': recovery_lectures,
                'sender_name': sender_name,
                'sender_role': sender_role,
                'recipient_name': parent_contact['name'] if tpl['default_recipient'] == 'PARENT' else student.full_name,
                'subject_name': deficient_subjects[0]['subject_name'] if deficient_subjects else (subjects.first().name if subjects.exists() else 'Course'),
                'subject_code': deficient_subjects[0]['subject_code'] if deficient_subjects else (subjects.first().code if subjects.exists() else 'SUB'),
            }
            try:
                subj_str = tpl['subject'].format(**context_vars)
                body_str = tpl['body'].format(**context_vars)
            except Exception as e:
                logger.error("Template rendering error for %s: %s", key, e)
                subj_str = tpl['subject']
                body_str = tpl['body']

            rendered_templates[key] = {
                'id': key,
                'name': tpl['name'],
                'default_recipient': tpl['default_recipient'],
                'subject': subj_str,
                'body': body_str,
            }

        # 5. Prior Intervention History
        prior_interventions = AttendanceIntervention.objects.filter(
            student=student
        ).select_related('initiated_by', 'subject').order_by('-created_at')[:15]
        history_data = AttendanceInterventionSerializer(prior_interventions, many=True).data

        return Response({
            'success': True,
            'student': {
                'id': student.id,
                'full_name': student.full_name,
                'roll_number': student.roll_number,
                'prn': student.prn,
                'last_4_prn': student.last_4_prn,
                'classroom_display': student.classroom_display,
                'division_name': division.name,
                'department_name': department.name if department else 'General Engineering',
                'department_code': department.code if department else 'GEN',
                'program_name': program.name if program else 'Engineering',
                'academic_year': str(getattr(semester, 'academic_year', 'Current')),
                'batch': student.batch or 'All Batches',
            },
            'attendance': {
                'total_conducted': total_conducted,
                'total_attended': total_attended,
                'total_absent': total_absent,
                'overall_percentage': overall_percentage,
                'statutory_threshold': statutory_threshold,
                'is_deficient': is_deficient,
                'recovery_lectures_needed': recovery_lectures,
                'gap_percentage': round(max(0.0, statutory_threshold - overall_percentage), 2) if overall_percentage is not None else 0.0,
                'is_provisional': has_pending_sessions,
                'provisional_note': 'Some past sessions are still marked as SCHEDULED. Figures may adjust after faculty finalize rosters.' if has_pending_sessions else None,
            },
            'subjects': subject_breakdown,
            'contacts': {
                'student': student_contact,
                'parent': parent_contact,
                'teachers': teacher_contacts,
                'class_coordinator': coordinator_contact,
                'hod': hod_contact,
                'admin': admin_contact,
            },
            'templates': rendered_templates,
            'prior_interventions': history_data,
        }, status=status.HTTP_200_OK)


class SendInterventionView(APIView):
    """
    Dispatches a single attendance intervention email to a verified recipient.
    - Validates email and RBAC
    - Dispatches email via configured backend email service
    - Records persistent AttendanceIntervention audit record
    - Triggers internal AppNotification if recipient is a system user
    """
    permission_classes = [permissions.IsAuthenticated, IsFacultyOrHODOrAdminRole]

    def post(self, request):
        data = request.data
        student_id = data.get('student_id')
        recipient_type = data.get('recipient_type', 'STUDENT')
        recipient_name = data.get('recipient_name', '').strip()
        recipient_email = data.get('recipient_email', '').strip()
        template_type = data.get('template_type', 'STUDENT_WARNING')
        subject_line = data.get('subject_line', '').strip()
        message_body = data.get('message_body', '').strip()
        subject_id = data.get('subject_id')

        if not student_id or not recipient_email or not subject_line or not message_body:
            return Response({
                'error': 'Missing required fields: student_id, recipient_email, subject_line, and message_body are required.'
            }, status=status.HTTP_400_BAD_REQUEST)

        try:
            validate_email(recipient_email)
        except ValidationError:
            return Response({'error': f"Invalid email format: '{recipient_email}'"}, status=status.HTTP_400_BAD_REQUEST)

        try:
            student = Student.objects.select_related('institution', 'division__semester__program__department').get(id=student_id)
        except Student.DoesNotExist:
            return Response({'error': 'Student not found.'}, status=status.HTTP_404_NOT_FOUND)

        if not check_user_student_access(request.user, student):
            return Response({'error': 'Access denied for this student.'}, status=status.HTTP_403_FORBIDDEN)

        # SEC-V-02 / R8.2: Server-side verified recipient allowlist scoped strictly by recipient_type
        rtype = (recipient_type or 'STUDENT').upper()
        allowed_emails = set()
        if rtype == 'STUDENT':
            if student.official_email:
                allowed_emails.add(student.official_email.strip().lower())
        elif rtype in ('PARENT', 'GUARDIAN'):
            for gc_email in student.guardian_contacts.filter(
                is_verified=True, consent_given=True
            ).exclude(email='').values_list('email', flat=True):
                if gc_email:
                    allowed_emails.add(gc_email.strip().lower())
        elif rtype in ('FACULTY', 'FACULTY_SUBJECT', 'FACULTY_ADVISER', 'ADVISER', 'HOD', 'PRINCIPAL', 'COUNSELOR'):
            from apps.academics.models import FacultyAdviserAssignment
            assigned_faculty_emails = FacultyAssignment.objects.filter(
                division=student.division, is_active=True
            ).values_list('faculty__email', flat=True)
            adviser_emails = FacultyAdviserAssignment.objects.filter(
                division=student.division, is_active=True
            ).values_list('faculty__email', flat=True)
            dept_id = student.division.semester.program.department_id if student.division_id else None
            hod_emails = User.objects.filter(
                institution_id=student.institution_id, role='HOD', department_id=dept_id, is_active=True
            ).values_list('email', flat=True) if dept_id else []
            principal_emails = User.objects.filter(
                institution_id=student.institution_id, role='PRINCIPAL', is_active=True
            ).values_list('email', flat=True)
            for em in list(assigned_faculty_emails) + list(adviser_emails) + list(hod_emails) + list(principal_emails):
                if em:
                    allowed_emails.add(em.strip().lower())

        if recipient_email.lower() not in allowed_emails:
            return Response({
                'error': 'Recipient email is not an authorized, verified contact for the selected recipient type.'
            }, status=status.HTTP_400_BAD_REQUEST)

        # Snapshot current attendance metrics
        att_data = calculate_student_attendance(student, subject_id=subject_id, use_cache=False)
        conducted = att_data.get('total_conducted', 0)
        attended = att_data.get('total_attended', 0)
        percentage = att_data.get('overall_percentage', 100.0)
        threshold = float(att_data.get('statutory_threshold', 75.0))

        subject_obj = None
        if subject_id:
            subject_obj = Subject.objects.filter(id=subject_id).first()

        # Route through transactional NotificationOutbox (R8.1) — never synchronous send
        with transaction.atomic():
            outbox_item = NotificationOutbox.objects.create(
                recipient_email=recipient_email,
                student=student,
                subject_line=subject_line,
                body_text=message_body,
                notification_type='SYSTEM_ALERT',
                status='PENDING',
            )
            intervention = AttendanceIntervention.objects.create(
                institution=student.institution,
                student=student,
                initiated_by=request.user,
                recipient_type=recipient_type,
                recipient_name=recipient_name or recipient_email,
                recipient_email=recipient_email,
                template_type=template_type,
                subject_line=subject_line,
                message_body=message_body,
                attendance_percentage=percentage if percentage is not None else 0.0,
                lectures_conducted=conducted,
                lectures_attended=attended,
                statutory_threshold=threshold,
                subject=subject_obj,
                outbox_item=outbox_item,
                status='QUEUED',
            )
            enqueue_outbox_dispatch(outbox_item.id)

        intervention.refresh_from_db()

        # In-app notification for internal system users
        target_user = User.objects.filter(email=recipient_email, is_active=True).first()
        if target_user and intervention.status in ('QUEUED', 'ACCEPTED_BY_PROVIDER', 'DELIVERED'):
            try:
                pct_label = f"{percentage:.1f}%" if percentage is not None else "No sessions held"
                AppNotification.objects.create(
                    institution=student.institution,
                    recipient=target_user,
                    category='ATTENDANCE',
                    severity='WARNING' if (percentage is not None and percentage < threshold) else 'INFO',
                    title=f"Attendance Intervention: {student.full_name} ({pct_label})",
                    description=f"An official attendance intervention has been logged by {request.user.full_name or request.user.email} regarding {student.classroom_display}.",
                    context_label=f"{student.roll_number} · {student.division.name}",
                    resource_type='ATTENDANCE_INTERVENTION',
                    resource_id=str(intervention.id),
                    action_url=f"/principal/defaulters?student_id={student.id}",
                    action_label='View Defaulter Roster',
                    dedup_key=f"intervention_{intervention.id}_{target_user.id}"
                )
            except Exception as e:
                logger.warning("Could not create in-app notification: %s", e)

        serializer = AttendanceInterventionSerializer(intervention)
        is_ok = intervention.status != 'FAILED'
        return Response({
            'success': is_ok,
            'message': (
                'Intervention notice queued/accepted by provider.'
                if is_ok else f"Failed to send email: {intervention.error_message}"
            ),
            'intervention': serializer.data
        }, status=status.HTTP_201_CREATED if is_ok else status.HTTP_500_INTERNAL_SERVER_ERROR)


class BulkSendInterventionView(APIView):
    """
    Mass-dispatches attendance interventions to multiple selected at-risk students.
    - Supports recipient category: 'PARENT' or 'STUDENT'
    - Skips students with missing verified contacts and reports them
    - Automatically populates per-student attendance figures
    - Returns comprehensive counts: total, sent, skipped_missing, failed
    """
    permission_classes = [permissions.IsAuthenticated, IsAcademicLeadershipRole]

    def post(self, request):
        data = request.data
        student_ids = data.get('student_ids', [])
        recipient_category = data.get('recipient_category', 'PARENT').upper()
        template_type = data.get('template_type', 'PARENT_ALERT')
        custom_subject = data.get('custom_subject', '').strip()
        custom_body = data.get('custom_body', '').strip()

        if not student_ids or not isinstance(student_ids, list):
            return Response({'error': 'student_ids must be a non-empty list of student IDs.'}, status=status.HTTP_400_BAD_REQUEST)

        MAX_BULK_INTERVENTION_RECIPIENTS = 100
        if len(student_ids) > MAX_BULK_INTERVENTION_RECIPIENTS:
            return Response(
                {
                    'error': 'BULK_LIMIT_EXCEEDED',
                    'message': f'Bulk intervention is capped at {MAX_BULK_INTERVENTION_RECIPIENTS} students per request.',
                },
                status=status.HTTP_400_BAD_REQUEST,
            )

        students = Student.objects.filter(id__in=student_ids).select_related(
            'institution',
            'division__semester__program__department'
        )
        if getattr(request.user, 'role', '') != 'PLATFORM_ADMIN' and getattr(request.user, 'institution_id', None):
            students = students.filter(institution_id=request.user.institution_id)

        sent_records = []
        skipped_missing = []
        failed_records = []

        template_cfg = STANDARD_TEMPLATES.get(template_type, STANDARD_TEMPLATES['PARENT_ALERT'])
        sender_name = request.user.full_name or request.user.email
        sender_role = request.user.role.title()

        for student in students:
            if not check_user_student_access(request.user, student):
                continue

            # Determine target email and name (SEC-V-02: strictly verified + consented GuardianContact only)
            if recipient_category == 'PARENT':
                verified_guardian = student.guardian_contacts.filter(
                    is_verified=True, consent_given=True
                ).exclude(email='').first()
                if verified_guardian:
                    target_email = verified_guardian.email.strip()
                    target_name = verified_guardian.full_name or f"Parent / Guardian of {student.full_name}"
                else:
                    target_email = ''
                    target_name = f"Parent / Guardian of {student.full_name}"
            else:
                target_email = (student.official_email or '').strip()
                target_name = student.full_name

            if not target_email:
                skipped_missing.append({
                    'student_id': student.id,
                    'full_name': student.full_name,
                    'roll_number': student.roll_number,
                    'last_4_prn': student.last_4_prn,
                    'division_name': student.division.name if student.division else 'N/A',
                    'reason': f"No verified {recipient_category.lower()} email registered in student record",
                })
                continue

            # Compute student attendance
            att_data = calculate_student_attendance(student, use_cache=False)
            conducted = att_data.get('total_conducted', 0)
            attended = att_data.get('total_attended', 0)
            absent = att_data.get('total_absent', 0)
            pct = att_data.get('overall_percentage', 100.0)
            threshold = float(att_data.get('statutory_threshold', 75.0))
            recovery = calculate_recovery_lectures(conducted, attended, threshold)

            dept = getattr(getattr(getattr(student.division, 'semester', None), 'program', None), 'department', None)

            context_vars = {
                'student_name': student.full_name,
                'roll_number': student.roll_number,
                'last_4_prn': student.last_4_prn,
                'division_name': student.division.name if student.division else 'N/A',
                'department_name': dept.name if dept else 'General Engineering',
                'department_code': dept.code if dept else 'GEN',
                'attendance_pct': f"{pct:.1f}" if pct is not None else "No sessions held",
                'lectures_attended': attended,
                'lectures_conducted': conducted,
                'total_absent': absent,
                'statutory_threshold': f"{threshold:.0f}",
                'recovery_lectures': recovery,
                'sender_name': sender_name,
                'sender_role': sender_role,
                'recipient_name': target_name,
                'subject_name': 'Enrolled Courses',
                'subject_code': 'ALL',
            }

            # Render message subject and body
            subject_tpl = custom_subject if custom_subject else template_cfg['subject']
            body_tpl = custom_body if custom_body else template_cfg['body']

            try:
                final_subj = subject_tpl.format(**context_vars)
                final_body = body_tpl.format(**context_vars)
            except Exception:
                final_subj = subject_tpl
                final_body = body_tpl

            with transaction.atomic():
                outbox_item = NotificationOutbox.objects.create(
                    recipient_email=target_email,
                    student=student,
                    subject_line=final_subj,
                    body_text=final_body,
                    notification_type='SYSTEM_ALERT',
                    status='PENDING',
                )
                intervention = AttendanceIntervention.objects.create(
                    institution=student.institution,
                    student=student,
                    initiated_by=request.user,
                    recipient_type=recipient_category,
                    recipient_name=target_name,
                    recipient_email=target_email,
                    template_type=template_type,
                    subject_line=final_subj,
                    message_body=final_body,
                    attendance_percentage=pct if pct is not None else 0.0,
                    lectures_conducted=conducted,
                    lectures_attended=attended,
                    statutory_threshold=threshold,
                    outbox_item=outbox_item,
                    status='QUEUED',
                )
                enqueue_outbox_dispatch(outbox_item.id)

            intervention.refresh_from_db()

            if intervention.status != 'FAILED':
                sent_records.append({
                    'intervention_id': intervention.id,
                    'student_id': student.id,
                    'student_name': student.full_name,
                    'recipient_email': target_email,
                })
            else:
                failed_records.append({
                    'student_id': student.id,
                    'student_name': student.full_name,
                    'recipient_email': target_email,
                    'error': err_msg,
                })

        return Response({
            'success': True,
            'summary': {
                'total_requested': len(student_ids),
                'sent_count': len(sent_records),
                'skipped_missing_count': len(skipped_missing),
                'failed_count': len(failed_records),
            },
            'sent': sent_records,
            'skipped_missing': skipped_missing,
            'failed': failed_records,
        }, status=status.HTTP_200_OK)


class InterventionHistoryView(APIView):
    """
    Searchable, filterable audit log of sent attendance interventions.
    """
    permission_classes = [permissions.IsAuthenticated, IsFacultyOrHODOrAdminRole]

    def get(self, request):
        qs = AttendanceIntervention.objects.select_related(
            'student', 'initiated_by', 'subject'
        ).order_by('-created_at')

        # Scope by user role
        if request.user.role == 'HOD' and request.user.department_id:
            qs = qs.filter(student__division__semester__program__department_id=request.user.department_id)
        elif request.user.role == 'FACULTY':
            qs = qs.filter(
                Q(student__division__faculty_assignments__faculty=request.user) |
                Q(initiated_by=request.user)
            ).distinct()

        student_id = request.query_params.get('student_id')
        if student_id:
            qs = qs.filter(student_id=student_id)

        recipient_type = request.query_params.get('recipient_type')
        if recipient_type:
            qs = qs.filter(recipient_type=recipient_type.upper())

        status_param = request.query_params.get('status')
        if status_param:
            qs = qs.filter(status=status_param.upper())

        search = request.query_params.get('search', '').strip()
        if search:
            qs = qs.filter(
                Q(student__full_name__icontains=search) |
                Q(student__roll_number__icontains=search) |
                Q(student__prn__icontains=search) |
                Q(recipient_name__icontains=search) |
                Q(recipient_email__icontains=search) |
                Q(subject_line__icontains=search)
            )

        total_count = qs.count()
        serializer = AttendanceInterventionSerializer(qs[:100], many=True)
        return Response({
            'success': True,
            'total_count': total_count,
            'interventions': serializer.data,
        }, status=status.HTTP_200_OK)
