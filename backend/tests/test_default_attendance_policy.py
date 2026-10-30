import pytest
from datetime import date, time
from rest_framework import status
from apps.institutions.models import Institution
from apps.timetable.models import LectureSession
from apps.attendance.models import AttendanceRecord, AttendanceSessionState
from apps.attendance.services import initialize_session_attendance, record_roster_attendance
from apps.audit.models import AuditEntry

pytestmark = pytest.mark.django_db

@pytest.fixture
def test_session(db, academic_setup, faculty_user):
    inst = Institution.objects.first()
    return LectureSession.objects.create(
        institution=inst,
        division=academic_setup['division'],
        subject=academic_setup['subject_theory'],
        faculty=faculty_user,
        room=academic_setup['room_class'],
        session_date=date(2026, 10, 18),
        start_time=time(10, 0),
        end_time=time(11, 0),
        status='SCHEDULED'
    )


def test_institution_default_attendance_status_default_value(academic_setup):
    """
    Default Attendance Policy Invariant:
    A newly created or existing institution defaults to 'PRESENT'.
    """
    inst = Institution.objects.first()
    assert inst is not None
    assert inst.default_attendance_status == 'PRESENT'


def test_initialize_session_attendance_under_present_policy(test_session, academic_setup, faculty_user):
    """
    Present by Default Policy:
    When institution policy is 'PRESENT', session initialization creates PRESENT records for all enrolled students.
    """
    inst = Institution.objects.first()
    inst.default_attendance_status = 'PRESENT'
    inst.save(update_fields=['default_attendance_status'])

    students = academic_setup['students']
    res = initialize_session_attendance(test_session, faculty_user)

    assert res['success'] is True
    assert res['total_enrolled'] == len(students)
    assert res['initialized_count'] == len(students)
    assert res['policy'] == 'PRESENT'
    assert res['initial_status'] == 'PRESENT'

    records = AttendanceRecord.objects.filter(session=test_session)
    assert records.count() == len(students)
    assert all(r.status == 'PRESENT' for r in records)


def test_initialize_session_attendance_under_absent_policy(test_session, academic_setup, faculty_user):
    """
    Absent by Default Policy:
    When institution policy is 'ABSENT', session initialization creates ABSENT records for all enrolled students.
    """
    inst = Institution.objects.first()
    inst.default_attendance_status = 'ABSENT'
    inst.save(update_fields=['default_attendance_status'])

    students = academic_setup['students']
    res = initialize_session_attendance(test_session, faculty_user)

    assert res['success'] is True
    assert res['total_enrolled'] == len(students)
    assert res['initialized_count'] == len(students)
    assert res['policy'] == 'ABSENT'
    assert res['initial_status'] == 'ABSENT'

    records = AttendanceRecord.objects.filter(session=test_session)
    assert records.count() == len(students)
    assert all(r.status == 'ABSENT' for r in records)


def test_initialize_session_attendance_under_unmarked_policy(test_session, academic_setup, faculty_user):
    """
    Unmarked by Default Policy:
    When institution policy is 'UNMARKED', session initialization does NOT create records.
    Roster remains unmarked so faculty must explicitly mark every student.
    """
    inst = Institution.objects.first()
    inst.default_attendance_status = 'UNMARKED'
    inst.save(update_fields=['default_attendance_status'])

    students = academic_setup['students']
    res = initialize_session_attendance(test_session, faculty_user, mode='UNMARKED')

    assert res['success'] is True
    assert res['total_enrolled'] == len(students)
    assert res['initialized_count'] == 0
    assert res['policy'] == 'UNMARKED'
    assert res['initial_status'] is None

    # No records created yet
    records = AttendanceRecord.objects.filter(session=test_session)
    assert records.count() == 0


def test_policy_change_does_not_mutate_existing_saved_session(test_session, academic_setup, faculty_user):
    """
    Historical Invariant Protection:
    Changing the institution policy strictly affects FUTURE sessions and never mutates existing saved drafts or records.
    """
    inst = Institution.objects.first()
    inst.default_attendance_status = 'PRESENT'
    inst.save(update_fields=['default_attendance_status'])

    students = academic_setup['students']
    # Mark student 0 as ABSENT and student 1 as PRESENT
    record_roster_attendance(
        session=test_session,
        records_data=[
            {'student_id': students[0].id, 'status': 'ABSENT'},
            {'student_id': students[1].id, 'status': 'PRESENT'},
        ],
        user=faculty_user,
        finalize=False
    )

    # Now change institution policy to ABSENT
    inst.default_attendance_status = 'ABSENT'
    inst.save(update_fields=['default_attendance_status'])

    # Calling initialize on existing session must preserve existing student 0 (ABSENT) and student 1 (PRESENT)
    res = initialize_session_attendance(test_session, faculty_user)
    assert res['existing_count'] == 2

    rec0 = AttendanceRecord.objects.get(session=test_session, student=students[0])
    rec1 = AttendanceRecord.objects.get(session=test_session, student=students[1])
    assert rec0.status == 'ABSENT'
    assert rec1.status == 'PRESENT'


def test_admin_can_update_default_attendance_policy(auth_client_admin, academic_setup):
    """
    Admin Authority:
    Institutional Administrator can successfully configure default_attendance_status via API.
    """
    inst = Institution.objects.first()
    resp = auth_client_admin.patch('/api/v1/institutions/settings/', {
        'default_attendance_status': 'UNMARKED'
    }, format='json')

    assert resp.status_code == status.HTTP_200_OK
    assert resp.data['success'] is True
    assert resp.data['settings']['default_attendance_status'] == 'UNMARKED'

    inst.refresh_from_db()
    assert inst.default_attendance_status == 'UNMARKED'

    # Audit log entry exists
    audit = AuditEntry.objects.filter(
        institution=inst,
        entity_name='InstitutionSettings',
        action_type='UPDATE'
    ).order_by('-created_at').first()
    assert audit is not None
    assert 'UNMARKED' in audit.new_values.get('default_attendance_status', '')


def test_invalid_policy_value_rejected(auth_client_admin, academic_setup):
    """
    Input Validation:
    Invalid policy values are rejected with HTTP 400 Bad Request.
    """
    resp = auth_client_admin.patch('/api/v1/institutions/settings/', {
        'default_attendance_status': 'INVALID_STATUS'
    }, format='json')

    assert resp.status_code == status.HTTP_400_BAD_REQUEST
    assert 'default_attendance_status' in str(resp.data)


def test_faculty_forbidden_from_updating_policy(auth_client_faculty, academic_setup):
    """
    RBAC Boundary Protection:
    Faculty members are forbidden from modifying institutional settings.
    """
    resp = auth_client_faculty.patch('/api/v1/institutions/settings/', {
        'default_attendance_status': 'ABSENT'
    }, format='json')

    assert resp.status_code == status.HTTP_403_FORBIDDEN
