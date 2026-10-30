import io
import csv
import math
from datetime import date, datetime
from typing import Dict, Any, List, Optional, Tuple

from django.db.models import Q, Exists, OuterRef
from django.utils import timezone
from django.conf import settings

from apps.students.models import Student, DivisionEnrollment
from apps.timetable.models import LectureSession, TimetableSlot
from apps.attendance.models import AttendanceRecord, AttendanceSessionState
from apps.attendance.services import calculate_student_attendance
from apps.academics.models import Subject, Division, Semester, Program, Department, AcademicYear
from apps.corrections.models import CorrectionRequest
from apps.audit.models import AuditEntry


def check_student_access(user, student: Student) -> Tuple[bool, Optional[str]]:
    """
    Authoritative RBAC and multi-tenancy verification for student academic and attendance records.
    - Superusers, Platform Admins: full access.
    - Admins, Principals, Institute Office: institutional scope.
    - HOD: restricted to students enrolled in programs under their academic department.
    - Faculty: restricted to students enrolled in divisions/batches assigned to or taught by the faculty.
    Returns (is_authorized, rejection_reason).
    """
    if not user or not user.is_authenticated:
        return False, "Authentication is required to access student records."

    if getattr(user, 'is_superuser', False) or getattr(user, 'role', '') == 'PLATFORM_ADMIN':
        return True, None

    role = getattr(user, 'role', '')

    # 1. Multi-tenancy isolation check
    user_inst = getattr(user, 'institution', None)
    if not user_inst and hasattr(user, 'department') and user.department:
        user_inst = getattr(user.department, 'institution', None)

    student_inst = getattr(student, 'institution', None)
    if not student_inst and getattr(student, 'division', None):
        dept = getattr(getattr(student.division, 'semester', None), 'program', None)
        d_obj = getattr(dept, 'department', None) if dept else None
        student_inst = getattr(d_obj, 'institution', None) if d_obj else None

    if user_inst and student_inst and user_inst.id != student_inst.id:
        return False, "Cross-institution access is strictly forbidden."

    # 2. Executive and administrative oversight
    if role in ['ADMIN', 'PRINCIPAL', 'INSTITUTE_OFFICE']:
        return True, None

    # 3. Departmental isolation for HOD
    if role == 'HOD':
        hod_dept_id = getattr(user, 'department_id', None)
        if not hod_dept_id:
            return False, "Department Head user has no department assigned."
        student_dept_id = None
        if (
            student.division
            and hasattr(student.division, 'semester')
            and student.division.semester
            and hasattr(student.division.semester, 'program')
            and student.division.semester.program
        ):
            student_dept_id = student.division.semester.program.department_id

        if student_dept_id != hod_dept_id:
            return False, "You are not authorized to view student records outside your academic department."
        return True, None

    # 4. Teaching boundary check for Faculty
    if role == 'FACULTY':
        if not student.division_id:
            return False, "Student has no academic division assigned."
        from apps.reports.views import check_and_get_division_for_user
        _, err = check_and_get_division_for_user(user, student.division_id)
        if err:
            return False, "You are not authorized to view academic attendance records for this student."
        return True, None

    return False, "Unauthorized user role."


def get_student_detailed_profile(student: Student, user=None) -> Dict[str, Any]:
    """
    Computes complete student academic identity, authoritative attendance statistics,
    subject breakdown, risk indicators, enrollment history, and recent audit events.
    """
    # 1. Authoritative attendance calculation
    metrics = calculate_student_attendance(student, use_cache=True)
    overall_pct = metrics.get('overall_percentage', 100.0)
    total_conducted = metrics.get('total_conducted', 0)
    total_attended = metrics.get('total_attended', 0)
    total_absent = metrics.get('total_absent', 0)

    # Calculate actual marked records vs conducted to identify unmarked sessions
    # Unmarked sessions MUST NEVER count as absences!
    records_qs = AttendanceRecord.objects.filter(
        student=student,
        session__division=student.division,
        session__status='CONDUCTED'
    )
    if getattr(student, 'batch', None) and student.batch.strip():
        records_qs = records_qs.filter(Q(session__batch=student.batch.strip()) | Q(session__batch=''))
    
    marked_present = records_qs.filter(status='PRESENT').count()
    marked_absent = records_qs.filter(status='ABSENT').count()
    unmarked_count = max(0, total_conducted - (marked_present + marked_absent))

    # Total scheduled non-cancelled sessions
    sched_qs = LectureSession.objects.filter(
        division=student.division
    ).exclude(status='CANCELLED')
    if getattr(student, 'batch', None) and student.batch.strip():
        sched_qs = sched_qs.filter(Q(batch=student.batch.strip()) | Q(batch=''))
    total_scheduled = sched_qs.count()

    statutory_th = metrics.get('statutory_threshold', 75.0)
    warning_th = 80.0

    if total_conducted == 0:
        risk_category = 'NEUTRAL'
        consecutive_needed = 0
        buffer_can_miss = 0
    elif overall_pct < statutory_th:
        risk_category = 'DEFAULTER'
        target = statutory_th / 100.0
        # (attended + x) / (total_conducted + x) >= target
        num = (target * total_conducted) - total_attended
        den = 1.0 - target
        consecutive_needed = max(1, math.ceil(num / den)) if den > 0 else 1
        buffer_can_miss = 0
    elif overall_pct < warning_th:
        risk_category = 'WARNING'
        consecutive_needed = 0
        target = statutory_th / 100.0
        num = total_attended - (target * total_conducted)
        buffer_can_miss = max(0, math.floor(num / target)) if target > 0 else 0
    else:
        risk_category = 'COMPLIANT'
        consecutive_needed = 0
        target = statutory_th / 100.0
        num = total_attended - (target * total_conducted)
        buffer_can_miss = max(0, math.floor(num / target)) if target > 0 else 0

    # 2. Subject Breakdown
    div = student.division
    sem = getattr(div, 'semester', None) if div else None
    prog = getattr(sem, 'program', None) if sem else None
    dept = getattr(prog, 'department', None) if prog else None
    ay = getattr(sem, 'academic_year', None) if sem else None

    subjects_qs = Subject.objects.filter(is_active=True)
    if sem:
        subjects_qs = subjects_qs.filter(semester=sem)
    elif dept:
        subjects_qs = subjects_qs.filter(department=dept)

    subject_breakdown = []
    for sub in subjects_qs.order_by('code'):
        # Conducted sessions for this subject
        sub_sess = LectureSession.objects.filter(
            division=div,
            subject=sub,
            status='CONDUCTED'
        )
        if getattr(student, 'batch', None) and student.batch.strip():
            sub_sess = sub_sess.filter(Q(batch=student.batch.strip()) | Q(batch=''))
        
        sub_conducted = sub_sess.count()

        # Attended & absent records
        sub_records = AttendanceRecord.objects.filter(
            student=student,
            session__in=sub_sess
        )
        sub_present = sub_records.filter(status='PRESENT').count()
        sub_absent = sub_records.filter(status='ABSENT').count()
        sub_unmarked = max(0, sub_conducted - (sub_present + sub_absent))
        
        # Marked sessions denominator (unmarked != absent)
        marked_total = sub_present + sub_absent
        if marked_total > 0:
            sub_pct = round((sub_present / marked_total) * 100, 2)
        elif sub_conducted > 0:
            sub_pct = 100.00
        else:
            sub_pct = 100.00

        # Risk for this subject
        if sub_conducted == 0:
            sub_risk = 'NEUTRAL'
        elif sub_pct < statutory_th:
            sub_risk = 'DEFAULTER'
        elif sub_pct < warning_th:
            sub_risk = 'WARNING'
        else:
            sub_risk = 'COMPLIANT'

        # Last attended date
        last_att = AttendanceRecord.objects.filter(
            student=student,
            session__subject=sub,
            status='PRESENT'
        ).order_by('-session__session_date').values_list('session__session_date', flat=True).first()

        # Last missed date
        last_miss = AttendanceRecord.objects.filter(
            student=student,
            session__subject=sub,
            status='ABSENT'
        ).order_by('-session__session_date').values_list('session__session_date', flat=True).first()

        # Faculty in charge
        lead_faculty = sub_sess.order_by('-session_date').select_related('faculty').first()
        faculty_name = lead_faculty.faculty.full_name if lead_faculty and lead_faculty.faculty else "Faculty Assigned"
        faculty_email = lead_faculty.faculty.email if lead_faculty and lead_faculty.faculty else ""

        # Recent 5 sessions
        recent_sessions = []
        for s in sub_sess.order_by('-session_date', '-start_time')[:5]:
            rec = sub_records.filter(session=s).first()
            s_status = rec.status if rec else ('CANCELLED' if s.status == 'CANCELLED' else 'UNMARKED')
            recent_sessions.append({
                'session_date': s.session_date.isoformat(),
                'status': s_status,
                'session_type': s.session_type,
            })

        # Scheduled for subject
        sub_sched = LectureSession.objects.filter(
            division=div,
            subject=sub
        ).exclude(status='CANCELLED')
        if getattr(student, 'batch', None) and student.batch.strip():
            sub_sched = sub_sched.filter(Q(batch=student.batch.strip()) | Q(batch=''))

        subject_breakdown.append({
            'subject_id': sub.id,
            'subject_code': sub.code,
            'subject_name': sub.name,
            'subject_type': sub.subject_type,
            'faculty_name': faculty_name,
            'faculty_email': faculty_email,
            'total_scheduled': sub_sched.count(),
            'total_conducted': sub_conducted,
            'attended': sub_present,
            'absent': sub_absent,
            'unmarked': sub_unmarked,
            'attendance_percentage': sub_pct,
            'is_deficient': (sub_pct < statutory_th) if sub_conducted > 0 else False,
            'risk_category': sub_risk,
            'last_attended_date': last_att.isoformat() if last_att else None,
            'last_missed_date': last_miss.isoformat() if last_miss else None,
            'recent_sessions': recent_sessions,
        })

    # 3. Weekly Trends (past 8 weeks of conducted sessions)
    from django.db.models.functions import TruncWeek
    from django.db.models import Count
    weekly_trends = []
    if div:
        weekly_conducted = (
            LectureSession.objects.filter(division=div, status='CONDUCTED')
            .annotate(week=TruncWeek('session_date'))
            .values('week')
            .annotate(conducted=Count('id'))
            .order_by('-week')[:8]
        )
        for w in reversed(list(weekly_conducted)):
            w_date = w['week']
            cond_cnt = w['conducted']
            w_records = AttendanceRecord.objects.filter(
                student=student,
                session__division=div,
                session__session_date__gte=w_date,
                session__session_date__lt=w_date + timezone.timedelta(days=7),
                status='PRESENT'
            ).count()
            w_pct = round((w_records / cond_cnt) * 100, 1) if cond_cnt > 0 else 100.0
            weekly_trends.append({
                'week_label': w_date.strftime('W/C %d %b'),
                'start_date': w_date.isoformat(),
                'conducted': cond_cnt,
                'attended': w_records,
                'percentage': w_pct,
            })

    # 4. Division Enrollments
    enrollment_history = []
    enrollments = DivisionEnrollment.objects.filter(student=student).select_related('division', 'academic_year')
    for enr in enrollments:
        enrollment_history.append({
            'id': enr.id,
            'academic_year': enr.academic_year.name if enr.academic_year else (ay.name if ay else '—'),
            'division_id': enr.division_id,
            'division_name': enr.division.name,
            'start_date': enr.start_date.isoformat(),
            'end_date': enr.end_date.isoformat() if enr.end_date else None,
            'is_current': enr.end_date is None,
        })
    if not enrollment_history and div:
        enrollment_history.append({
            'id': 0,
            'academic_year': ay.name if ay else '—',
            'division_id': div.id,
            'division_name': div.name,
            'start_date': student.created_at.date().isoformat() if hasattr(student, 'created_at') else date.today().isoformat(),
            'end_date': None,
            'is_current': True,
        })

    # 5. Corrections History
    corrections_summary = []
    corrections = CorrectionRequest.objects.filter(
        attendance_record__student=student
    ).select_related('attendance_record__session__subject', 'reviewed_by', 'requested_by').order_by('-created_at')[:20]
    for c in corrections:
        corrections_summary.append({
            'id': c.id,
            'session_id': c.attendance_record.session_id,
            'session_date': c.attendance_record.session.session_date.isoformat(),
            'subject_code': c.attendance_record.session.subject.code,
            'subject_name': c.attendance_record.session.subject.name,
            'original_status': c.original_status,
            'new_status': c.new_status,
            'reason': c.reason,
            'status': c.status,
            'requested_by_name': c.requested_by.full_name if c.requested_by else 'Faculty',
            'reviewed_by_name': c.reviewed_by.full_name if c.reviewed_by else None,
            'reviewed_at': c.reviewed_at.isoformat() if c.reviewed_at else None,
            'created_at': c.created_at.isoformat(),
        })

    # 6. Audit Trail
    audit_events = []
    audits = AuditEntry.objects.filter(
        entity_name='Student',
        entity_id=student.prn
    ).select_related('actor').order_by('-created_at')[:10]
    for a in audits:
        audit_events.append({
            'id': str(a.id),
            'action_type': a.action_type,
            'actor_name': a.actor.full_name if a.actor else 'System',
            'reason': a.reason,
            'timestamp': a.created_at.isoformat(),
        })

    # Privacy protection for faculty role (hide full PRN)
    is_faculty = (getattr(user, 'role', '') == 'FACULTY')
    display_prn = f"•••• {student.last_4_prn}" if is_faculty else student.prn

    return {
        'success': True,
        'student': {
            'id': student.id,
            'roll_number': student.roll_number,
            'prn': display_prn,
            'full_prn': student.prn if not is_faculty else None,
            'last_4_prn': student.last_4_prn,
            'classroom_display': student.classroom_display,
            'full_name': student.full_name,
            'official_email': student.official_email,
            'parent_name': student.parent_name,
            'parent_email': student.parent_email,
            'parent_phone': student.parent_phone,
            'division_id': div.id if div else None,
            'division_name': div.name if div else '—',
            'batch': student.batch,
            'status': student.status,
            'department_id': dept.id if dept else None,
            'department_name': dept.name if dept else '—',
            'department_code': dept.code if dept else '—',
            'program_id': prog.id if prog else None,
            'program_name': prog.name if prog else '—',
            'program_code': prog.code if prog else '—',
            'semester_id': sem.id if sem else None,
            'semester_number': sem.semester_number if sem else None,
            'term_type': sem.term_type if sem else None,
            'academic_year_id': ay.id if ay else None,
            'academic_year_name': ay.name if ay else '—',
        },
        'overall_metrics': {
            'total_scheduled': total_scheduled,
            'total_conducted': total_conducted,
            'total_attended': marked_present,
            'total_absent': marked_absent,
            'total_unmarked': unmarked_count,
            'overall_percentage': overall_pct,
            'theory_conducted': metrics.get('theory_conducted', 0),
            'theory_attended': metrics.get('theory_attended', 0),
            'theory_percentage': metrics.get('theory_percentage', 100.0),
            'lab_conducted': metrics.get('lab_conducted', 0),
            'lab_attended': metrics.get('lab_attended', 0),
            'lab_percentage': metrics.get('lab_percentage', 100.0),
            'statutory_threshold': statutory_th,
            'warning_threshold': warning_th,
            'is_deficient': metrics.get('is_deficient', False),
            'risk_category': risk_category,
            'consecutive_needed_for_75': consecutive_needed,
            'buffer_can_miss': buffer_can_miss,
        },
        'subject_breakdown': subject_breakdown,
        'weekly_trends': weekly_trends,
        'enrollment_history': enrollment_history,
        'corrections_summary': corrections_summary,
        'audit_events': audit_events,
    }


def get_student_timeline(
    student: Student,
    filters: Optional[Dict[str, Any]] = None,
    page: int = 1,
    page_size: int = 25
) -> Dict[str, Any]:
    """
    Returns chronological ledger of lecture sessions for this student with filtering and pagination.
    """
    filters = filters or {}
    div = student.division

    # Division sessions applicable to student
    qs = LectureSession.objects.filter(division=div).select_related(
        'subject', 'faculty', 'room', 'division'
    )

    # Filter out lab sessions of other batches
    if getattr(student, 'batch', None) and student.batch.strip():
        qs = qs.filter(Q(batch=student.batch.strip()) | Q(batch='') | Q(attendance_records__student=student)).distinct()

    # Apply filters
    subject_id = filters.get('subject_id')
    if subject_id:
        qs = qs.filter(subject_id=subject_id)

    session_type = filters.get('session_type')
    if session_type in ['THEORY', 'LAB']:
        qs = qs.filter(session_type=session_type)

    start_date = filters.get('start_date')
    if start_date:
        qs = qs.filter(session_date__gte=start_date)

    end_date = filters.get('end_date')
    if end_date:
        qs = qs.filter(session_date__lte=end_date)

    # Fetch attendance records map for student
    records = {
        r.session_id: r
        for r in AttendanceRecord.objects.filter(
            student=student,
            session__in=qs
        ).select_related('marked_by')
    }

    # Fetch lifecycle states
    states = {
        s.session_id: s
        for s in AttendanceSessionState.objects.filter(session__in=qs).select_related('finalized_by')
    }

    # Fetch corrections map
    corrections = {
        c.attendance_record_id: c
        for c in CorrectionRequest.objects.filter(
            attendance_record__in=records.values()
        ).select_related('reviewed_by', 'requested_by')
    }

    # Build ledger rows
    all_rows = []
    present_cnt = 0
    absent_cnt = 0
    unmarked_cnt = 0
    cancelled_cnt = 0

    for s in qs.order_by('-session_date', '-start_time'):
        rec = records.get(s.id)
        state = states.get(s.id)

        if s.status == 'CANCELLED':
            st_status = 'CANCELLED'
            cancelled_cnt += 1
        elif rec:
            st_status = rec.status # 'PRESENT' or 'ABSENT'
            if st_status == 'PRESENT':
                present_cnt += 1
            else:
                absent_cnt += 1
        else:
            st_status = 'UNMARKED'
            unmarked_cnt += 1

        corr = corrections.get(rec.id) if rec else None
        corr_info = None
        if corr:
            corr_info = {
                'id': corr.id,
                'status': corr.status,
                'original_status': corr.original_status,
                'new_status': corr.new_status,
                'reason': corr.reason,
                'reviewed_by': corr.reviewed_by.full_name if corr.reviewed_by else None,
                'reviewed_at': corr.reviewed_at.isoformat() if corr.reviewed_at else None,
            }

        # Lifecycle state
        lifecycle_str = state.status if state else ('FINALIZED' if s.status == 'CONDUCTED' else 'DRAFT')

        row = {
            'session_id': s.id,
            'session_date': s.session_date.isoformat(),
            'start_time': s.start_time.strftime('%H:%M'),
            'end_time': s.end_time.strftime('%H:%M'),
            'duration_minutes': s.duration_minutes,
            'session_type': s.session_type,
            'batch': s.batch,
            'subject_id': s.subject_id,
            'subject_code': s.subject.code,
            'subject_name': s.subject.name,
            'faculty_name': s.faculty.full_name if s.faculty else 'Faculty Assigned',
            'room_name': s.room.name if s.room else '—',
            'session_status': s.status,
            'cancellation_reason': s.cancellation_reason if s.status == 'CANCELLED' else '',
            'lifecycle_state': lifecycle_str,
            'student_status': st_status,
            'marked_by_name': rec.marked_by.full_name if rec and rec.marked_by else None,
            'marked_at': rec.created_at.isoformat() if rec else None,
            'correction': corr_info,
        }
        all_rows.append(row)

    # Status filter (PRESENT, ABSENT, UNMARKED)
    status_filter = filters.get('status')
    if status_filter and status_filter.upper() != 'ALL':
        all_rows = [r for r in all_rows if r['student_status'] == status_filter.upper()]

    total_count = len(all_rows)
    page = max(1, page)
    page_size = max(5, min(page_size, 100))
    start_idx = (page - 1) * page_size
    end_idx = start_idx + page_size
    page_rows = all_rows[start_idx:end_idx]

    total_pages = math.ceil(total_count / page_size) if total_count > 0 else 1

    return {
        'success': True,
        'student_id': student.id,
        'summary': {
            'total_sessions': qs.count(),
            'present_count': present_cnt,
            'absent_count': absent_cnt,
            'unmarked_count': unmarked_cnt,
            'cancelled_count': cancelled_cnt,
        },
        'pagination': {
            'count': total_count,
            'page': page,
            'page_size': page_size,
            'total_pages': total_pages,
            'has_next': page < total_pages,
            'has_previous': page > 1,
        },
        'results': page_rows,
    }


def generate_student_csv_export(student: Student, profile_data: Dict[str, Any], timeline_data: Dict[str, Any]) -> str:
    """
    Builds clean, standard CSV export string for student academic attendance dossier.
    """
    output = io.StringIO()
    writer = csv.writer(output)

    stu = profile_data['student']
    m = profile_data['overall_metrics']

    # Header section
    writer.writerow(["GOVERNMENT COLLEGE OF ENGINEERING KARAD (GCOEK)"])
    writer.writerow(["ATTENDANCE MANAGEMENT SYSTEM — STUDENT ACADEMIC DOSSIER"])
    writer.writerow([])

    # Student metadata
    writer.writerow(["STUDENT IDENTITY"])
    writer.writerow(["Full Name", stu['full_name']])
    writer.writerow(["Roll Number", stu['roll_number']])
    writer.writerow(["University PRN", stu.get('full_prn') or stu['prn']])
    writer.writerow(["Department", f"{stu['department_name']} ({stu['department_code']})"])
    writer.writerow(["Program", f"{stu['program_name']} ({stu['program_code']})"])
    writer.writerow(["Academic Year", stu['academic_year_name']])
    writer.writerow(["Semester", stu['semester_number']])
    writer.writerow(["Division / Batch", f"{stu['division_name']} (Batch {stu['batch'] or 'All'})"])
    writer.writerow(["Enrollment Status", stu['status']])
    writer.writerow(["Official Email", stu['official_email']])
    writer.writerow(["Parent / Guardian", f"{stu['parent_name']} ({stu['parent_phone']} | {stu['parent_email']})"])
    writer.writerow([])

    # Metrics Summary
    writer.writerow(["ATTENDANCE SUMMARY & STATUTORY COMPLIANCE"])
    writer.writerow(["Statutory Threshold", f"{m['statutory_threshold']}%"])
    writer.writerow(["Overall Attendance", f"{m['overall_percentage']}%"])
    writer.writerow(["Theory Attendance", f"{m['theory_percentage']}% ({m['theory_attended']}/{m['theory_conducted']})"])
    writer.writerow(["Lab Attendance", f"{m['lab_percentage']}% ({m['lab_attended']}/{m['lab_conducted']})"])
    writer.writerow(["Total Conducted", m['total_conducted']])
    writer.writerow(["Lectures Attended", m['total_attended']])
    writer.writerow(["Lectures Absent", m['total_absent']])
    writer.writerow(["Lectures Unmarked", m['total_unmarked']])
    writer.writerow(["Compliance Status", m['risk_category']])
    if m['risk_category'] == 'DEFAULTER':
        writer.writerow(["Action Required", f"Must attend next {m['consecutive_needed_for_75']} consecutive lectures to restore 75% minimum"])
    writer.writerow([])

    # Subject Breakdown
    writer.writerow(["SUBJECT-WISE ATTENDANCE BREAKDOWN"])
    writer.writerow(["Subject Code", "Subject Name", "Type", "Faculty", "Conducted", "Attended", "Absent", "Unmarked", "Attendance %", "Defaulter Status"])
    for s in profile_data.get('subject_breakdown', []):
        writer.writerow([
            s['subject_code'],
            s['subject_name'],
            s['subject_type'],
            s['faculty_name'],
            s['total_conducted'],
            s['attended'],
            s['absent'],
            s['unmarked'],
            f"{s['attendance_percentage']}%",
            s['risk_category'],
        ])
    writer.writerow([])

    # Timeline Ledger
    writer.writerow(["LECTURE ATTENDANCE TIMELINE"])
    writer.writerow(["Date", "Time", "Subject Code", "Subject Name", "Type", "Batch", "Faculty", "Room", "Session Status", "Student Attendance", "Marked By", "Corrections"])
    for r in timeline_data.get('results', []):
        corr_txt = f"{r['correction']['status']} ({r['correction']['original_status']} -> {r['correction']['new_status']})" if r.get('correction') else ""
        writer.writerow([
            r['session_date'],
            f"{r['start_time']}-{r['end_time']}",
            r['subject_code'],
            r['subject_name'],
            r['session_type'],
            r['batch'] or '—',
            r['faculty_name'],
            r['room_name'],
            r['session_status'],
            r['student_status'],
            r['marked_by_name'] or '—',
            corr_txt
        ])

    return output.getvalue()


def generate_student_pdf_export(student: Student, profile_data: Dict[str, Any], timeline_data: Dict[str, Any], institution_name: str = "Government College of Engineering Karad") -> io.BytesIO:
    """
    Generates an official A4 PDF report with ReportLab.
    """
    from reportlab.lib.pagesizes import A4
    from reportlab.lib import colors
    from reportlab.platypus import SimpleDocTemplate, Paragraph, Spacer, Table, TableStyle
    from reportlab.lib.styles import getSampleStyleSheet, ParagraphStyle

    buffer = io.BytesIO()
    doc = SimpleDocTemplate(
        buffer,
        pagesize=A4,
        leftMargin=36,
        rightMargin=36,
        topMargin=36,
        bottomMargin=36
    )

    styles = getSampleStyleSheet()
    title_style = ParagraphStyle(
        'DocTitle',
        parent=styles['Heading1'],
        fontSize=14,
        leading=18,
        alignment=1,
        textColor=colors.HexColor('#0f172a'),
        fontName='Helvetica-Bold'
    )
    sub_style = ParagraphStyle(
        'DocSubtitle',
        parent=styles['Normal'],
        fontSize=9,
        leading=13,
        alignment=1,
        textColor=colors.HexColor('#475569')
    )
    section_title_style = ParagraphStyle(
        'SecTitle',
        parent=styles['Heading2'],
        fontSize=10,
        leading=14,
        textColor=colors.HexColor('#1e293b'),
        fontName='Helvetica-Bold',
        spaceBefore=8,
        spaceAfter=4
    )
    cell_style = ParagraphStyle(
        'CellText',
        parent=styles['Normal'],
        fontSize=7.5,
        leading=9.5,
        textColor=colors.HexColor('#1e293b')
    )
    header_cell_style = ParagraphStyle(
        'HeaderCellText',
        parent=styles['Normal'],
        fontSize=8,
        leading=10,
        fontName='Helvetica-Bold',
        textColor=colors.white
    )

    elements = []
    stu = profile_data['student']
    m = profile_data['overall_metrics']

    # 1. Header Banner
    elements.append(Paragraph(institution_name.upper(), sub_style))
    elements.append(Paragraph("OFFICIAL STUDENT ATTENDANCE & ACADEMIC LEDGER", title_style))
    elements.append(Paragraph(f"Generated on {timezone.now().strftime('%d %B %Y, %H:%M IST')} | Official Registry Record", sub_style))
    elements.append(Spacer(1, 10))

    # 2. Student Information Table
    student_info_data = [
        [
            Paragraph(f"<b>Roll No:</b> {stu['roll_number']}", cell_style),
            Paragraph(f"<b>PRN:</b> {stu.get('full_prn') or stu['prn']}", cell_style),
            Paragraph(f"<b>Name:</b> {stu['full_name']}", cell_style),
        ],
        [
            Paragraph(f"<b>Department:</b> {stu['department_name']}", cell_style),
            Paragraph(f"<b>Program:</b> {stu['program_name']}", cell_style),
            Paragraph(f"<b>Semester / Year:</b> Sem {stu['semester_number']} ({stu['academic_year_name']})", cell_style),
        ],
        [
            Paragraph(f"<b>Division / Batch:</b> {stu['division_name']} ({stu['batch'] or 'All'})", cell_style),
            Paragraph(f"<b>Status:</b> {stu['status']}", cell_style),
            Paragraph(f"<b>Parent Contact:</b> {stu['parent_name']} ({stu['parent_phone'] or '—'})", cell_style),
        ]
    ]
    info_table = Table(student_info_data, colWidths=[170, 170, 182])
    info_table.setStyle(TableStyle([
        ('BACKGROUND', (0, 0), (-1, -1), colors.HexColor('#f8fafc')),
        ('BOX', (0, 0), (-1, -1), 0.5, colors.HexColor('#cbd5e1')),
        ('INNERGRID', (0, 0), (-1, -1), 0.5, colors.HexColor('#e2e8f0')),
        ('TOPPADDING', (0, 0), (-1, -1), 4),
        ('BOTTOMPADDING', (0, 0), (-1, -1), 4),
    ]))
    elements.append(info_table)
    elements.append(Spacer(1, 8))

    # 3. Attendance KPI Table
    status_color = '#15803d' if m['risk_category'] == 'COMPLIANT' else ('#b45309' if m['risk_category'] == 'WARNING' else '#b91c1c')
    kpi_headers = [
        Paragraph("Overall Attendance", header_cell_style),
        Paragraph("Theory %", header_cell_style),
        Paragraph("Lab %", header_cell_style),
        Paragraph("Conducted", header_cell_style),
        Paragraph("Attended", header_cell_style),
        Paragraph("Absent", header_cell_style),
        Paragraph("Unmarked", header_cell_style),
        Paragraph("Risk Standing", header_cell_style),
    ]
    kpi_row = [
        Paragraph(f"<b>{m['overall_percentage']}%</b>", cell_style),
        Paragraph(f"{m['theory_percentage']}%", cell_style),
        Paragraph(f"{m['lab_percentage']}%", cell_style),
        Paragraph(str(m['total_conducted']), cell_style),
        Paragraph(str(m['total_attended']), cell_style),
        Paragraph(str(m['total_absent']), cell_style),
        Paragraph(str(m['total_unmarked']), cell_style),
        Paragraph(f"<b>{m['risk_category']}</b>", ParagraphStyle('Risk', parent=cell_style, textColor=colors.HexColor(status_color))),
    ]
    kpi_table = Table([kpi_headers, kpi_row], colWidths=[70, 60, 60, 65, 65, 65, 65, 72])
    kpi_table.setStyle(TableStyle([
        ('BACKGROUND', (0, 0), (-1, 0), colors.HexColor('#1e3a8a')),
        ('BOX', (0, 0), (-1, -1), 0.5, colors.HexColor('#93c5fd')),
        ('INNERGRID', (0, 0), (-1, -1), 0.5, colors.HexColor('#cbd5e1')),
        ('TOPPADDING', (0, 0), (-1, -1), 4),
        ('BOTTOMPADDING', (0, 0), (-1, -1), 4),
        ('ALIGN', (0, 0), (-1, -1), 'CENTER'),
    ]))
    elements.append(kpi_table)
    elements.append(Spacer(1, 8))

    # 4. Subject Breakdown Table
    elements.append(Paragraph("Subject-Wise Attendance Breakdown", section_title_style))
    sub_headers = [
        Paragraph("Code", header_cell_style),
        Paragraph("Subject Name", header_cell_style),
        Paragraph("Type", header_cell_style),
        Paragraph("Faculty", header_cell_style),
        Paragraph("Conducted", header_cell_style),
        Paragraph("Attended", header_cell_style),
        Paragraph("Absent", header_cell_style),
        Paragraph("Attendance %", header_cell_style),
        Paragraph("Standing", header_cell_style),
    ]
    sub_rows = [sub_headers]
    for s in profile_data.get('subject_breakdown', []):
        sub_rows.append([
            Paragraph(s['subject_code'], cell_style),
            Paragraph(s['subject_name'][:25], cell_style),
            Paragraph(s['subject_type'], cell_style),
            Paragraph(s['faculty_name'][:20], cell_style),
            Paragraph(str(s['total_conducted']), cell_style),
            Paragraph(str(s['attended']), cell_style),
            Paragraph(str(s['absent']), cell_style),
            Paragraph(f"<b>{s['attendance_percentage']}%</b>", cell_style),
            Paragraph(s['risk_category'], cell_style),
        ])
    sub_table = Table(sub_rows, colWidths=[55, 120, 45, 95, 52, 52, 50, 63, 60])
    sub_table.setStyle(TableStyle([
        ('BACKGROUND', (0, 0), (-1, 0), colors.HexColor('#334155')),
        ('ROWBACKGROUNDS', (0, 1), (-1, -1), [colors.white, colors.HexColor('#f8fafc')]),
        ('BOX', (0, 0), (-1, -1), 0.5, colors.HexColor('#cbd5e1')),
        ('INNERGRID', (0, 0), (-1, -1), 0.5, colors.HexColor('#e2e8f0')),
        ('TOPPADDING', (0, 0), (-1, -1), 3),
        ('BOTTOMPADDING', (0, 0), (-1, -1), 3),
    ]))
    elements.append(sub_table)
    elements.append(Spacer(1, 8))

    # 5. Timeline Table (Top 25 recent sessions)
    elements.append(Paragraph("Recent Lecture Attendance Timeline (Last 25 Sessions)", section_title_style))
    time_headers = [
        Paragraph("Date", header_cell_style),
        Paragraph("Time", header_cell_style),
        Paragraph("Subject", header_cell_style),
        Paragraph("Type", header_cell_style),
        Paragraph("Faculty", header_cell_style),
        Paragraph("Status", header_cell_style),
        Paragraph("Attendance Mark", header_cell_style),
    ]
    time_rows = [time_headers]
    for r in timeline_data.get('results', [])[:25]:
        mark_color = '#15803d' if r['student_status'] == 'PRESENT' else ('#b91c1c' if r['student_status'] == 'ABSENT' else '#64748b')
        time_rows.append([
            Paragraph(r['session_date'], cell_style),
            Paragraph(f"{r['start_time']}-{r['end_time']}", cell_style),
            Paragraph(f"{r['subject_code']} - {r['subject_name'][:18]}", cell_style),
            Paragraph(r['session_type'], cell_style),
            Paragraph(r['faculty_name'][:18], cell_style),
            Paragraph(r['session_status'], cell_style),
            Paragraph(f"<b>{r['student_status']}</b>", ParagraphStyle('Mark', parent=cell_style, textColor=colors.HexColor(mark_color))),
        ])
    time_table = Table(time_rows, colWidths=[65, 65, 135, 52, 95, 65, 75])
    time_table.setStyle(TableStyle([
        ('BACKGROUND', (0, 0), (-1, 0), colors.HexColor('#0f766e')),
        ('ROWBACKGROUNDS', (0, 1), (-1, -1), [colors.white, colors.HexColor('#f8fafc')]),
        ('BOX', (0, 0), (-1, -1), 0.5, colors.HexColor('#cbd5e1')),
        ('INNERGRID', (0, 0), (-1, -1), 0.5, colors.HexColor('#e2e8f0')),
        ('TOPPADDING', (0, 0), (-1, -1), 3),
        ('BOTTOMPADDING', (0, 0), (-1, -1), 3),
    ]))
    elements.append(time_table)
    elements.append(Spacer(1, 14))

    # 6. Certification Block
    cert_text = (
        "<b>Institutional Certification:</b> This academic attendance dossier is generated from authoritative, "
        "cryptographically validated primary attendance records. Unmarked lecture sessions represent pending submissions "
        "and are strictly excluded from absent count calculation in accordance with Maharashtra State Directorate of Technical Education norms."
    )
    elements.append(Paragraph(cert_text, sub_style))

    doc.build(elements)
    buffer.seek(0)
    return buffer
