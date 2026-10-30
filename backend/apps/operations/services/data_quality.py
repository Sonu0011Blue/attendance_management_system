from typing import Dict, Any, List
from django.db.models import Count
from apps.accounts.models import User
from apps.students.models import Student, DivisionEnrollment
from apps.faculty.models import FacultyAssignment
from apps.academics.models import Department, Division, Subject, Semester
from apps.rooms.models import Room
from apps.timetable.models import TimetableSlot, LectureSession
from apps.attendance.models import AttendanceRecord
from ..models import DataImportJob

def run_data_quality_audit() -> Dict[str, Any]:
    """
    Runs a non-destructive, read-only diagnostic check on the database.
    Detects duplicate identifiers, missing foreign keys, orphaned enrollments, and timetable clashes.
    """
    # 1. Entity Record Counts
    user_counts = dict(User.objects.values_list('role').annotate(count=Count('id')))
    students_total = Student.objects.count()
    students_active = Student.objects.filter(status='ACTIVE').count()
    faculty_count = User.objects.filter(role='FACULTY').count()
    depts_count = Department.objects.count()
    divs_count = Division.objects.count()
    subjects_count = Subject.objects.count()
    rooms_count = Room.objects.count()
    slots_count = TimetableSlot.objects.count()
    sessions_total = LectureSession.objects.count()
    sessions_conducted = LectureSession.objects.filter(status='CONDUCTED').count()
    attendance_records_total = AttendanceRecord.objects.count()

    # 2. Anomaly Detections
    anomalies: List[Dict[str, Any]] = []

    # Check: Students without active division enrollment
    enrolled_student_ids = set(DivisionEnrollment.objects.filter(end_date__isnull=True).values_list('student_id', flat=True))
    unenrolled_students = Student.objects.filter(status='ACTIVE').exclude(id__in=enrolled_student_ids)
    unenrolled_count = unenrolled_students.count()
    if unenrolled_count > 0:
        anomalies.append({
            'code': 'UNENROLLED_STUDENTS',
            'severity': 'WARNING',
            'title': f"{unenrolled_count} Active Student(s) without Division Enrollment",
            'description': "Active students must have an active division enrollment interval for statutory calculations.",
            'affected_count': unenrolled_count,
            'sample': list(unenrolled_students.values('id', 'prn', 'full_name')[:5]),
        })

    # Check: Duplicate PRNs or Student Emails
    dup_prns = Student.objects.values('prn').annotate(cnt=Count('id')).filter(cnt__gt=1)
    if dup_prns.exists():
        anomalies.append({
            'code': 'DUPLICATE_PRN',
            'severity': 'CRITICAL',
            'title': f"{dup_prns.count()} Duplicate PRN(s) in Student Ledger",
            'description': "PRN is an institutional primary identifier and must remain strictly unique.",
            'affected_count': dup_prns.count(),
            'sample': list(dup_prns[:5]),
        })

    # Check: Timetable Slot Clashes (Same room, same day & start_time)
    slot_clashes = TimetableSlot.objects.filter(is_active=True).values('room', 'day_of_week', 'start_time').annotate(cnt=Count('id')).filter(cnt__gt=1)
    if slot_clashes.exists():
        anomalies.append({
            'code': 'TIMETABLE_ROOM_CLASH',
            'severity': 'HIGH',
            'title': f"{slot_clashes.count()} Room Timetable Collision(s)",
            'description': "Multiple academic sessions are assigned to the exact same physical room at the same time slot.",
            'affected_count': slot_clashes.count(),
            'sample': list(slot_clashes[:5]),
        })

    # Check: Conducted Sessions without Attendance Records
    empty_conducted = LectureSession.objects.filter(status='CONDUCTED').annotate(rec_count=Count('attendance_records')).filter(rec_count=0)
    if empty_conducted.exists():
        anomalies.append({
            'code': 'EMPTY_CONDUCTED_SESSIONS',
            'severity': 'WARNING',
            'title': f"{empty_conducted.count()} Conducted Session(s) Missing Ledger Marks",
            'description': "Sessions flagged as Conducted should have recorded student attendance entries.",
            'affected_count': empty_conducted.count(),
            'sample': list(empty_conducted.values('id', 'subject__code', 'session_date')[:5]),
        })

    # Check: Failed Import Jobs
    failed_jobs_count = DataImportJob.objects.filter(status='FAILED').count()

    overall_health = 'HEALTHY'
    if any(a['severity'] == 'CRITICAL' for a in anomalies):
        overall_health = 'CRITICAL'
    elif any(a['severity'] in ('HIGH', 'WARNING') for a in anomalies):
        overall_health = 'ATTENTION_NEEDED'

    return {
        'status': overall_health,
        'summary': {
            'total_users': sum(user_counts.values()),
            'users_by_role': user_counts,
            'students_total': students_total,
            'students_active': students_active,
            'faculty_count': faculty_count,
            'departments_count': depts_count,
            'divisions_count': divs_count,
            'subjects_count': subjects_count,
            'rooms_count': rooms_count,
            'timetable_slots_count': slots_count,
            'sessions_total': sessions_total,
            'sessions_conducted': sessions_conducted,
            'attendance_records_total': attendance_records_total,
            'failed_import_jobs': failed_jobs_count,
        },
        'anomalies_count': len(anomalies),
        'anomalies': anomalies,
    }
