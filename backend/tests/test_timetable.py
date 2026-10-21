import pytest
from datetime import date, time
from apps.timetable.models import LectureSession
from apps.timetable.services import (
    find_timetable_conflicts, cancel_lecture_session, reschedule_lecture_session
)

@pytest.mark.django_db
def test_timetable_conflict_detection(academic_setup, faculty_user, other_faculty_user):
    div = academic_setup['division']
    sub = academic_setup['subject_theory']
    room = academic_setup['room_class']
    sess_date = date(2026, 10, 12)

    # 1. Existing Session (10:00 - 11:00)
    sess1 = LectureSession.objects.create(
        division=div,
        subject=sub,
        faculty=faculty_user,
        room=room,
        session_date=sess_date,
        start_time=time(10, 0),
        end_time=time(11, 0),
        status='SCHEDULED'
    )

    # 2. Check collision: Same faculty overlapping (10:30 - 11:30)
    conflicts_faculty = find_timetable_conflicts(
        session_date=sess_date,
        start_time=time(10, 30),
        end_time=time(11, 30),
        faculty_id=faculty_user.id,
        division_id=div.id + 999, # different division
        room_id=room.id + 999     # different room
    )
    assert len(conflicts_faculty) == 1
    assert conflicts_faculty[0]['type'] == 'FACULTY_CONFLICT'

    # 3. Check collision: Same room overlapping (09:30 - 10:30)
    conflicts_room = find_timetable_conflicts(
        session_date=sess_date,
        start_time=time(9, 30),
        end_time=time(10, 30),
        faculty_id=other_faculty_user.id,
        division_id=div.id + 999,
        room_id=room.id
    )
    assert len(conflicts_room) == 1
    assert conflicts_room[0]['type'] == 'ROOM_CONFLICT'

    # 4. Check collision: Same division overlapping (10:00 - 11:00)
    conflicts_div = find_timetable_conflicts(
        session_date=sess_date,
        start_time=time(10, 0),
        end_time=time(11, 0),
        faculty_id=other_faculty_user.id,
        division_id=div.id,
        room_id=room.id + 999
    )
    assert len(conflicts_div) == 1
    assert conflicts_div[0]['type'] == 'DIVISION_CONFLICT'

    # 5. Non-overlapping time slot (11:00 - 12:00) -> zero conflicts
    no_conflicts = find_timetable_conflicts(
        session_date=sess_date,
        start_time=time(11, 0),
        end_time=time(12, 0),
        faculty_id=faculty_user.id,
        division_id=div.id,
        room_id=room.id
    )
    assert len(no_conflicts) == 0

@pytest.mark.django_db
def test_lecture_cancellation_preserves_history(academic_setup, faculty_user):
    div = academic_setup['division']
    sub = academic_setup['subject_theory']
    room = academic_setup['room_class']

    sess = LectureSession.objects.create(
        division=div,
        subject=sub,
        faculty=faculty_user,
        room=room,
        session_date=date(2026, 10, 15),
        start_time=time(10, 0),
        end_time=time(11, 0),
        status='SCHEDULED'
    )

    # Empty reason must raise error
    with pytest.raises(ValueError):
        cancel_lecture_session(sess, faculty_user, "")

    # Cancel with reason
    reason = "Faculty attending mandatory university departmental meeting."
    cancelled = cancel_lecture_session(sess, faculty_user, reason)
    assert cancelled.status == 'CANCELLED'
    assert cancelled.cancellation_reason == reason
    assert cancelled.cancelled_by == faculty_user
    assert cancelled.cancelled_at is not None

    # Verify session remains in DB (never deleted)
    assert LectureSession.objects.filter(id=sess.id).exists()

@pytest.mark.django_db
def test_lecture_rescheduling_lineage(academic_setup, faculty_user):
    div = academic_setup['division']
    sub = academic_setup['subject_theory']
    room = academic_setup['room_class']

    orig_sess = LectureSession.objects.create(
        division=div,
        subject=sub,
        faculty=faculty_user,
        room=room,
        session_date=date(2026, 10, 16),
        start_time=time(10, 0),
        end_time=time(11, 0),
        status='SCHEDULED'
    )

    new_date = date(2026, 10, 17)
    new_sess = reschedule_lecture_session(
        original_session=orig_sess,
        new_date=new_date,
        new_start_time=time(14, 0),
        new_end_time=time(15, 0),
        user=faculty_user,
        reason="Rain holiday adjustment"
    )

    # Original session must be marked CANCELLED with reschedule reason
    orig_sess.refresh_from_db()
    assert orig_sess.status == 'CANCELLED'
    assert "Rescheduled to" in orig_sess.cancellation_reason

    # New session must point to original session
    assert new_sess.status == 'SCHEDULED'
    assert new_sess.session_date == new_date
    assert new_sess.rescheduled_from == orig_sess

@pytest.mark.django_db
def test_lecture_sessions_api_query_and_faculty_isolation(
    auth_client_faculty, auth_client_hod, faculty_user, other_faculty_user, academic_setup
):
    div = academic_setup['division']
    sub = academic_setup['subject_theory']
    room = academic_setup['room_class']
    sess_date = date(2026, 10, 20)

    # Faculty 1 session
    s1 = LectureSession.objects.create(
        division=div, subject=sub, faculty=faculty_user, room=room,
        session_date=sess_date, start_time=time(9, 0), end_time=time(10, 0),
        status='SCHEDULED'
    )
    # Faculty 2 session
    s2 = LectureSession.objects.create(
        division=div, subject=sub, faculty=other_faculty_user, room=room,
        session_date=sess_date, start_time=time(10, 0), end_time=time(11, 0),
        status='SCHEDULED'
    )

    # 1. Faculty client query: only receives own sessions
    resp_faculty = auth_client_faculty.get(f'/api/v1/timetable/sessions/?session_date={sess_date}')
    assert resp_faculty.status_code == 200
    faculty_session_ids = [s['id'] for s in resp_faculty.data['results']]
    assert s1.id in faculty_session_ids
    assert s2.id not in faculty_session_ids

    # 2. HOD client query: receives all sessions
    resp_hod = auth_client_hod.get(f'/api/v1/timetable/sessions/?session_date={sess_date}')
    assert resp_hod.status_code == 200
    hod_session_ids = [s['id'] for s in resp_hod.data['results']]
    assert s1.id in hod_session_ids
    assert s2.id in hod_session_ids

@pytest.mark.django_db
def test_create_session_clash_returns_validation_error(
    auth_client_hod, faculty_user, academic_setup
):
    """
    TASK-P1-03: Direct creation of a session that clashes with an existing session
    for the same faculty, division, or room must be rejected with validation errors.
    """
    div = academic_setup['division']
    sub = academic_setup['subject_theory']
    room = academic_setup['room_class']
    sess_date = "2026-10-25"

    # Create first session
    payload1 = {
        'division': div.id,
        'subject': sub.id,
        'faculty': faculty_user.id,
        'room': room.id,
        'session_date': sess_date,
        'start_time': '10:00:00',
        'end_time': '11:00:00',
        'session_type': 'THEORY',
        'status': 'SCHEDULED'
    }
    resp1 = auth_client_hod.post('/api/v1/timetable/sessions/', payload1, format='json')
    assert resp1.status_code == 201

    # Attempt to create conflicting session for same faculty
    payload_conflict = {
        'division': div.id,
        'subject': sub.id,
        'faculty': faculty_user.id,
        'room': room.id,
        'session_date': sess_date,
        'start_time': '10:30:00',
        'end_time': '11:30:00',
        'session_type': 'THEORY',
        'status': 'SCHEDULED'
    }
    resp2 = auth_client_hod.post('/api/v1/timetable/sessions/', payload_conflict, format='json')
    assert resp2.status_code == 400
    details = resp2.data['error']['details']
    assert 'conflicts' in details
    assert len(details['conflicts']) > 0
    assert any(c['type'] == 'FACULTY_CONFLICT' for c in details['conflicts'])

@pytest.mark.django_db
def test_generate_semester_sessions_command(academic_setup, faculty_user):
    from django.core.management import call_command
    from io import StringIO
    from apps.timetable.models import TimetableSlot

    div = academic_setup['division']
    sub = academic_setup['subject_theory']
    room = academic_setup['room_class']
    ay = academic_setup['academic_year']

    # Create a Monday slot (day_of_week=0)
    slot = TimetableSlot.objects.create(
        academic_year=ay,
        division=div,
        subject=sub,
        faculty=faculty_user,
        room=room,
        day_of_week=0, # Monday
        start_time=time(9, 0),
        end_time=time(10, 0),
        session_type='THEORY',
        is_active=True
    )

    out = StringIO()
    # 2026-11-02 is Monday, 2026-11-09 is Monday -> Exactly 2 Mondays
    call_command(
        'generate_semester_sessions',
        start_date='2026-11-02',
        end_date='2026-11-15',
        academic_year_id=ay.id,
        stdout=out
    )
    output = out.getvalue()
    assert "2 session(s) instantiated" in output
    assert LectureSession.objects.filter(slot=slot).count() == 2
