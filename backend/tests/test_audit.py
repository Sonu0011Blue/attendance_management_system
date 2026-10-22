import pytest
from django.core.exceptions import PermissionDenied
from apps.audit.models import AuditEntry
from apps.audit.services import log_audit_entry

@pytest.mark.django_db
def test_audit_entry_logging_and_immutability(admin_user):
    # 1. Log an entry
    entry = log_audit_entry(
        actor=admin_user,
        action_type='CREATE',
        entity_name='Subject',
        entity_id='101',
        new_values={'name': 'Advanced Algorithms'},
        reason='New curriculum addition'
    )
    assert entry.id is not None
    assert entry.actor == admin_user

    # 2. Immutability: Update must raise PermissionDenied
    with pytest.raises(PermissionDenied):
        entry.reason = "Modified reason"
        entry.save()

    # 3. Immutability: Delete must raise PermissionDenied
    with pytest.raises(PermissionDenied):
        entry.delete()

@pytest.mark.django_db
def test_primary_attendance_marking_emits_immutable_audit_entry(academic_setup, faculty_user):
    """
    NEW-03: Verify primary attendance submission and finalization records
    an immutable AuditEntry with actor, session ID, and status metadata.
    """
    from datetime import date, time
    from apps.timetable.models import LectureSession
    from apps.attendance.services import record_roster_attendance

    session = LectureSession.objects.create(
        division=academic_setup['division'],
        subject=academic_setup['subject_theory'],
        faculty=faculty_user,
        room=academic_setup['room_class'],
        session_date=date(2026, 11, 15),
        start_time=time(14, 0),
        end_time=time(15, 0),
        status='SCHEDULED'
    )

    records_data = [
        {'student_id': s.id, 'status': 'PRESENT'} for s in academic_setup['students']
    ]

    # 1. Finalize attendance
    res = record_roster_attendance(
        session=session,
        records_data=records_data,
        user=faculty_user,
        mode='MODE_2_ABSENTEE_ONLY',
        finalize=True,
        client_ip='192.168.1.50'
    )
    assert res['success'] is True
    assert res['state'] == 'FINALIZED'

    # 2. Check AuditEntry was generated
    audit = AuditEntry.objects.filter(entity_name='AttendanceSessionState', entity_id=str(session.id)).latest('created_at')
    assert audit.action_type == 'SESSION_FINALIZATION'
    assert audit.actor == faculty_user
    assert audit.client_ip == '192.168.1.50'
    assert audit.new_values['total_marked'] == 4
    assert audit.new_values['status'] == 'FINALIZED'
