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

    # Blackout date exclusion: exclude second Monday (2026-11-09 as college holiday)
    LectureSession.objects.filter(slot=slot).delete()
    out2 = StringIO()
    call_command(
        'generate_semester_sessions',
        start_date='2026-11-02',
        end_date='2026-11-15',
        academic_year_id=ay.id,
        exclude_dates='2026-11-09',
        stdout=out2
    )
    output2 = out2.getvalue()
    assert "1 session(s) instantiated" in output2
    assert "1 blackout date(s) excluded" in output2
    assert LectureSession.objects.filter(slot=slot).count() == 1
    assert not LectureSession.objects.filter(slot=slot, session_date='2026-11-09').exists()


@pytest.mark.django_db
def test_generate_sessions_multiple_comma_separated_dates(academic_setup, faculty_user):
    from django.core.management import call_command
    from io import StringIO
    from apps.timetable.models import TimetableSlot

    ay = academic_setup['academic_year']
    slot = TimetableSlot.objects.create(
        academic_year=ay, division=academic_setup['division'], subject=academic_setup['subject_theory'],
        faculty=faculty_user, room=academic_setup['room_class'], day_of_week=0, # Monday
        start_time=time(9, 0), end_time=time(10, 0), session_type='THEORY', is_active=True
    )
    out = StringIO()
    call_command(
        'generate_semester_sessions',
        start_date='2026-11-02', end_date='2026-11-15',
        academic_year_id=ay.id,
        exclude_dates='2026-11-02, 2026-11-09',
        stdout=out
    )
    assert LectureSession.objects.filter(slot=slot).count() == 0
    assert "0 session(s) instantiated" in out.getvalue()
    assert "2 blackout date(s) excluded" in out.getvalue()


@pytest.mark.django_db
def test_generate_sessions_exclusion_file_with_comments_and_blank_lines(academic_setup, faculty_user, tmp_path):
    from django.core.management import call_command
    from io import StringIO
    from apps.timetable.models import TimetableSlot

    ay = academic_setup['academic_year']
    slot = TimetableSlot.objects.create(
        academic_year=ay, division=academic_setup['division'], subject=academic_setup['subject_theory'],
        faculty=faculty_user, room=academic_setup['room_class'], day_of_week=0,
        start_time=time(9, 0), end_time=time(10, 0), session_type='THEORY', is_active=True
    )

    holidays_file = tmp_path / "holidays.txt"
    holidays_file.write_text(
        "# Official College Holiday Schedule\n\n"
        "2026-11-02\n"
        "# Mid-term examination preparation\n"
        "   \n"
        "2026-11-09\n"
        "# End of list\n",
        encoding="utf-8"
    )

    out = StringIO()
    call_command(
        'generate_semester_sessions',
        start_date='2026-11-02', end_date='2026-11-15',
        academic_year_id=ay.id,
        exclude_file=str(holidays_file),
        stdout=out
    )
    assert LectureSession.objects.filter(slot=slot).count() == 0
    assert "2 blackout date(s) excluded" in out.getvalue()


@pytest.mark.django_db
def test_generate_sessions_invalid_date_format_in_exclude_dates(academic_setup):
    from django.core.management import call_command, CommandError
    ay = academic_setup['academic_year']

    with pytest.raises(CommandError) as exc_info:
        call_command(
            'generate_semester_sessions',
            start_date='2026-11-02', end_date='2026-11-15',
            academic_year_id=ay.id,
            exclude_dates='not-a-date'
        )
    assert "Invalid date in --exclude-dates" in str(exc_info.value)


@pytest.mark.django_db
def test_generate_sessions_impossible_date_in_exclude_dates(academic_setup):
    from django.core.management import call_command, CommandError
    ay = academic_setup['academic_year']

    with pytest.raises(CommandError) as exc_info:
        call_command(
            'generate_semester_sessions',
            start_date='2026-11-02', end_date='2026-11-15',
            academic_year_id=ay.id,
            exclude_dates='2026-13-01'
        )
    assert "Invalid date in --exclude-dates" in str(exc_info.value)


@pytest.mark.django_db
def test_generate_sessions_duplicate_exclusion_dates(academic_setup, faculty_user):
    from django.core.management import call_command
    from io import StringIO
    from apps.timetable.models import TimetableSlot

    ay = academic_setup['academic_year']
    slot = TimetableSlot.objects.create(
        academic_year=ay, division=academic_setup['division'], subject=academic_setup['subject_theory'],
        faculty=faculty_user, room=academic_setup['room_class'], day_of_week=0,
        start_time=time(9, 0), end_time=time(10, 0), session_type='THEORY', is_active=True
    )
    out = StringIO()
    call_command(
        'generate_semester_sessions',
        start_date='2026-11-02', end_date='2026-11-15',
        academic_year_id=ay.id,
        exclude_dates='2026-11-09, 2026-11-09, 2026-11-09',
        stdout=out
    )
    # 2026-11-02 is generated; 2026-11-09 is excluded once without error
    assert LectureSession.objects.filter(slot=slot).count() == 1
    assert "1 session(s) instantiated" in out.getvalue()
    assert "1 blackout date(s) excluded" in out.getvalue()


@pytest.mark.django_db
def test_generate_sessions_empty_exclusion_file(academic_setup, faculty_user, tmp_path):
    from django.core.management import call_command
    from io import StringIO
    from apps.timetable.models import TimetableSlot

    ay = academic_setup['academic_year']
    slot = TimetableSlot.objects.create(
        academic_year=ay, division=academic_setup['division'], subject=academic_setup['subject_theory'],
        faculty=faculty_user, room=academic_setup['room_class'], day_of_week=0,
        start_time=time(9, 0), end_time=time(10, 0), session_type='THEORY', is_active=True
    )

    empty_file = tmp_path / "empty_blackout.txt"
    empty_file.write_text("", encoding="utf-8")

    out = StringIO()
    call_command(
        'generate_semester_sessions',
        start_date='2026-11-02', end_date='2026-11-15',
        academic_year_id=ay.id,
        exclude_file=str(empty_file),
        stdout=out
    )
    assert LectureSession.objects.filter(slot=slot).count() == 2
    assert "2 session(s) instantiated" in out.getvalue()


@pytest.mark.django_db
def test_generate_sessions_missing_exclusion_file(academic_setup):
    from django.core.management import call_command, CommandError
    ay = academic_setup['academic_year']

    with pytest.raises(CommandError) as exc_info:
        call_command(
            'generate_semester_sessions',
            start_date='2026-11-02', end_date='2026-11-15',
            academic_year_id=ay.id,
            exclude_file='non_existent_file_path_123.txt'
        )
    assert "Blackout dates file not found" in str(exc_info.value)


@pytest.mark.django_db
def test_generate_sessions_start_and_end_date_exclusion(academic_setup, faculty_user):
    from django.core.management import call_command
    from apps.timetable.models import TimetableSlot

    ay = academic_setup['academic_year']
    slot = TimetableSlot.objects.create(
        academic_year=ay, division=academic_setup['division'], subject=academic_setup['subject_theory'],
        faculty=faculty_user, room=academic_setup['room_class'], day_of_week=0,
        start_time=time(9, 0), end_time=time(10, 0), session_type='THEORY', is_active=True
    )

    # 1. Start-date exclusion (2026-11-02 excluded)
    call_command(
        'generate_semester_sessions',
        start_date='2026-11-02', end_date='2026-11-15',
        academic_year_id=ay.id,
        exclude_dates='2026-11-02'
    )
    assert LectureSession.objects.filter(slot=slot).count() == 1
    assert LectureSession.objects.filter(slot=slot).first().session_date == date(2026, 11, 9)

    # Clean up
    LectureSession.objects.filter(slot=slot).delete()

    # 2. End-date exclusion (2026-11-09 excluded)
    call_command(
        'generate_semester_sessions',
        start_date='2026-11-02', end_date='2026-11-09',
        academic_year_id=ay.id,
        exclude_dates='2026-11-09'
    )
    assert LectureSession.objects.filter(slot=slot).count() == 1
    assert LectureSession.objects.filter(slot=slot).first().session_date == date(2026, 11, 2)


@pytest.mark.django_db
def test_generate_sessions_repeated_execution_idempotency(academic_setup, faculty_user):
    from django.core.management import call_command
    from io import StringIO
    from apps.timetable.models import TimetableSlot

    ay = academic_setup['academic_year']
    slot = TimetableSlot.objects.create(
        academic_year=ay, division=academic_setup['division'], subject=academic_setup['subject_theory'],
        faculty=faculty_user, room=academic_setup['room_class'], day_of_week=0,
        start_time=time(9, 0), end_time=time(10, 0), session_type='THEORY', is_active=True
    )

    # Run 1
    out1 = StringIO()
    call_command(
        'generate_semester_sessions',
        start_date='2026-11-02', end_date='2026-11-15',
        academic_year_id=ay.id,
        stdout=out1
    )
    assert "2 session(s) instantiated" in out1.getvalue()
    assert LectureSession.objects.filter(slot=slot).count() == 2

    # Run 2 (repeated)
    out2 = StringIO()
    call_command(
        'generate_semester_sessions',
        start_date='2026-11-02', end_date='2026-11-15',
        academic_year_id=ay.id,
        stdout=out2
    )
    assert "0 session(s) instantiated" in out2.getvalue()
    assert "2 existing session(s) skipped" in out2.getvalue()
    assert LectureSession.objects.filter(slot=slot).count() == 2


@pytest.mark.django_db
def test_generate_sessions_preserves_existing_sessions_on_excluded_dates(academic_setup, faculty_user):
    from django.core.management import call_command
    from apps.timetable.models import TimetableSlot

    ay = academic_setup['academic_year']
    slot = TimetableSlot.objects.create(
        academic_year=ay, division=academic_setup['division'], subject=academic_setup['subject_theory'],
        faculty=faculty_user, room=academic_setup['room_class'], day_of_week=0,
        start_time=time(9, 0), end_time=time(10, 0), session_type='THEORY', is_active=True
    )

    # Manually existing session on 2026-11-02
    existing_sess = LectureSession.objects.create(
        slot=slot, division=academic_setup['division'], subject=academic_setup['subject_theory'],
        faculty=faculty_user, room=academic_setup['room_class'],
        session_date=date(2026, 11, 2), start_time=time(9, 0), end_time=time(10, 0),
        duration_minutes=60, session_type='THEORY', status='SCHEDULED'
    )

    # Run generation with 2026-11-02 in exclude-dates
    call_command(
        'generate_semester_sessions',
        start_date='2026-11-02', end_date='2026-11-15',
        academic_year_id=ay.id,
        exclude_dates='2026-11-02'
    )

    # Pre-existing session on 2026-11-02 must be preserved untouched!
    assert LectureSession.objects.filter(id=existing_sess.id).exists()
    # And 2026-11-09 is created
    assert LectureSession.objects.filter(slot=slot, session_date=date(2026, 11, 9)).exists()
    assert LectureSession.objects.filter(slot=slot).count() == 2


@pytest.mark.django_db
def test_timetable_database_unique_constraints_prevent_double_booking(academic_setup, faculty_user, other_faculty_user):
    """
    DATA-03: Verify database-level UniqueConstraints physically reject race-condition
    insertions of colliding sessions and timetable slots for faculty and rooms.
    """
    from django.db import transaction
    from django.db.utils import IntegrityError
    from apps.timetable.models import TimetableSlot
    div = academic_setup['division']
    sub = academic_setup['subject_theory']
    room = academic_setup['room_class']
    other_room = academic_setup['room_lab']
    sess_date = date(2026, 12, 1)

    # 1. Create first valid session
    LectureSession.objects.create(
        division=div, subject=sub, faculty=faculty_user, room=room,
        session_date=sess_date, start_time=time(10, 0), end_time=time(11, 0),
        status='SCHEDULED'
    )

    # 2. Race condition: Attempt to insert second session for same faculty at same date & start_time
    with transaction.atomic():
        with pytest.raises(IntegrityError):
            LectureSession.objects.create(
                division=div, subject=sub, faculty=faculty_user, room=other_room,
                session_date=sess_date, start_time=time(10, 0), end_time=time(11, 0),
                status='SCHEDULED'
            )

    # 3. Race condition: Attempt to insert second session for same room at same date & start_time
    with transaction.atomic():
        with pytest.raises(IntegrityError):
            LectureSession.objects.create(
                division=div, subject=sub, faculty=other_faculty_user, room=room,
                session_date=sess_date, start_time=time(10, 0), end_time=time(11, 0),
                status='SCHEDULED'
            )

    # 4. Cancelled session does NOT violate constraint
    cancelled_sess = LectureSession.objects.create(
        division=div, subject=sub, faculty=faculty_user, room=room,
        session_date=sess_date, start_time=time(14, 0), end_time=time(15, 0),
        status='CANCELLED'
    )
    assert cancelled_sess.id is not None



@pytest.mark.django_db
def test_interval_overlap_detected_via_application_layer(
    auth_client_hod, faculty_user, other_faculty_user, academic_setup
):
    """
    DATA-03: Verify that overlapping intervals with DIFFERENT start_times are caught
    by the application-layer serializer validation (find_timetable_conflicts).

    The DB UniqueConstraint only prevents identical (date, faculty, start_time) pairs.
    This test confirms the serializer catches the harder case: e.g., 10:00-12:00 vs 11:00-12:00.
    """
    div = academic_setup['division']
    sub = academic_setup['subject_theory']
    room = academic_setup['room_class']
    other_room = academic_setup['room_lab']
    sess_date = "2026-12-10"

    # Create first session: 10:00 - 12:00
    payload1 = {
        'division': div.id,
        'subject': sub.id,
        'faculty': faculty_user.id,
        'room': room.id,
        'session_date': sess_date,
        'start_time': '10:00:00',
        'end_time': '12:00:00',
        'session_type': 'THEORY',
        'status': 'SCHEDULED',
    }
    resp1 = auth_client_hod.post('/api/v1/timetable/sessions/', payload1, format='json')
    assert resp1.status_code == 201, f"First session creation failed: {resp1.data}"

    # Attempt to create overlapping session for SAME FACULTY: 11:00 - 13:00 (different start_time)
    payload2 = {
        'division': div.id,
        'subject': sub.id,
        'faculty': faculty_user.id,      # same faculty
        'room': other_room.id,            # different room (so room constraint doesn't trigger first)
        'session_date': sess_date,
        'start_time': '11:00:00',         # different start_time — bypasses DB UniqueConstraint
        'end_time': '13:00:00',
        'session_type': 'THEORY',
        'status': 'SCHEDULED',
    }
    resp2 = auth_client_hod.post('/api/v1/timetable/sessions/', payload2, format='json')
    assert resp2.status_code == 400, (
        f"Expected 400 for overlapping interval (different start_time). Got {resp2.status_code}: {resp2.data}"
    )

    # Non-overlapping session for same faculty: 12:00 - 13:00 (starts exactly at end of first session)
    payload3 = {
        'division': div.id,
        'subject': sub.id,
        'faculty': faculty_user.id,
        'room': other_room.id,
        'session_date': sess_date,
        'start_time': '12:00:00',  # starts exactly at end of first session — NOT overlapping
        'end_time': '13:00:00',
        'session_type': 'THEORY',
        'status': 'SCHEDULED',
    }
    resp3 = auth_client_hod.post('/api/v1/timetable/sessions/', payload3, format='json')
    assert resp3.status_code == 201, (
        f"Adjacent non-overlapping session must be accepted. Got {resp3.status_code}: {resp3.data}"
    )


@pytest.mark.django_db
def test_lecture_session_has_clean_method(academic_setup, faculty_user):
    """
    DATA-03: LectureSession.clean() must exist and raise ValidationError on interval overlap
    at the ORM model level even if start_time differs.
    """
    from django.core.exceptions import ValidationError
    from apps.timetable.models import LectureSession, TimetableSlot

    assert hasattr(LectureSession, 'clean'), (
        "LectureSession must have a clean() method for ORM-level overlap enforcement (DATA-03)"
    )
    assert hasattr(TimetableSlot, 'clean'), (
        "TimetableSlot must have a clean() method for ORM-level overlap enforcement (DATA-03)"
    )

    div = academic_setup['division']
    sub = academic_setup['subject_theory']
    room = academic_setup['room_class']
    other_room = academic_setup['room_lab']
    sess_date = date(2026, 12, 11)

    # Base session: 10:00 - 12:00
    LectureSession.objects.create(
        division=div, subject=sub, faculty=faculty_user, room=room,
        session_date=sess_date, start_time=time(10, 0), end_time=time(12, 0),
        status='SCHEDULED'
    )

    # Overlapping session instance: 11:00 - 13:00 for same faculty
    overlapping_sess = LectureSession(
        division=div, subject=sub, faculty=faculty_user, room=other_room,
        session_date=sess_date, start_time=time(11, 0), end_time=time(13, 0),
        status='SCHEDULED'
    )
    with pytest.raises(ValidationError):
        overlapping_sess.clean()


@pytest.mark.django_db
def test_adjacent_intervals_half_open_semantics(auth_client_hod, faculty_user, academic_setup):
    """
    DATA-03: Half-open interval semantics [start_time, end_time).
    Adjacent sessions where end_time == next.start_time must be strictly valid.
    """
    div = academic_setup['division']
    sub = academic_setup['subject_theory']
    room = academic_setup['room_class']
    sess_date = "2026-12-15"

    # Session 1: 09:00 - 10:00
    res1 = auth_client_hod.post('/api/v1/timetable/sessions/', {
        'division': div.id, 'subject': sub.id, 'faculty': faculty_user.id, 'room': room.id,
        'session_date': sess_date, 'start_time': '09:00:00', 'end_time': '10:00:00',
        'session_type': 'THEORY', 'status': 'SCHEDULED'
    }, format='json')
    assert res1.status_code == 201

    # Session 2: 10:00 - 11:00 (Starts exactly when Session 1 ends -> strictly adjacent, not overlapping)
    res2 = auth_client_hod.post('/api/v1/timetable/sessions/', {
        'division': div.id, 'subject': sub.id, 'faculty': faculty_user.id, 'room': room.id,
        'session_date': sess_date, 'start_time': '10:00:00', 'end_time': '11:00:00',
        'session_type': 'THEORY', 'status': 'SCHEDULED'
    }, format='json')
    assert res2.status_code == 201


@pytest.mark.django_db
def test_room_conflict_across_different_faculty_members(
    auth_client_hod, faculty_user, other_faculty_user, academic_setup
):
    """
    DATA-03: Room collision between two different faculty members must be rejected.
    """
    div = academic_setup['division']
    sub = academic_setup['subject_theory']
    room = academic_setup['room_class']
    sess_date = "2026-12-16"

    # Faculty 1 books room: 14:00 - 16:00
    res1 = auth_client_hod.post('/api/v1/timetable/sessions/', {
        'division': div.id, 'subject': sub.id, 'faculty': faculty_user.id, 'room': room.id,
        'session_date': sess_date, 'start_time': '14:00:00', 'end_time': '16:00:00',
        'session_type': 'THEORY', 'status': 'SCHEDULED'
    }, format='json')
    assert res1.status_code == 201

    # Faculty 2 attempts overlapping booking in same room: 15:00 - 17:00
    res2 = auth_client_hod.post('/api/v1/timetable/sessions/', {
        'division': div.id, 'subject': sub.id, 'faculty': other_faculty_user.id, 'room': room.id,
        'session_date': sess_date, 'start_time': '15:00:00', 'end_time': '17:00:00',
        'session_type': 'THEORY', 'status': 'SCHEDULED'
    }, format='json')
    assert res2.status_code == 400
    conflicts = res2.data.get('error', {}).get('details', {}).get('conflicts', [])
    assert any(c['type'] == 'ROOM_CONFLICT' for c in conflicts)


@pytest.mark.django_db
def test_inactive_timetable_slots_do_not_block_active_slots(academic_setup, faculty_user):
    """
    DATA-03: An inactive slot (is_active=False) does not conflict with a newly created active slot.
    """
    from apps.timetable.models import TimetableSlot
    from apps.timetable.services import find_slot_conflicts

    ay = academic_setup['academic_year']
    div = academic_setup['division']
    sub = academic_setup['subject_theory']
    room = academic_setup['room_class']

    # Inactive slot
    TimetableSlot.objects.create(
        academic_year=ay, division=div, subject=sub, faculty=faculty_user, room=room,
        day_of_week=2, start_time=time(10, 0), end_time=time(11, 0),
        session_type='THEORY', is_active=False
    )

    # Active slot query on same day and time
    conflicts = find_slot_conflicts(
        academic_year_id=ay.id, day_of_week=2,
        start_time=time(10, 0), end_time=time(11, 0),
        faculty_id=faculty_user.id, division_id=div.id, room_id=room.id
    )
    assert len(conflicts) == 0


def test_advisory_lock_id_deterministic_and_within_pg_bigint_range():
    """
    DATA-03: compute_advisory_lock_id must deterministically produce 64-bit signed integers
    within PostgreSQL's bigint range (-2^63 to 2^63 - 1).
    """
    from apps.timetable.concurrency import compute_advisory_lock_id

    min_bigint = -9223372036854775808
    max_bigint = 9223372036854775807

    lock1 = compute_advisory_lock_id("FACULTY", 42, "2026-10-22")
    lock2 = compute_advisory_lock_id("FACULTY", 42, "2026-10-22")
    lock3 = compute_advisory_lock_id("ROOM", 42, "2026-10-22")
    lock4 = compute_advisory_lock_id("FACULTY", 43, "2026-10-22")

    # Deterministic
    assert lock1 == lock2
    # Distinct across resource types and IDs
    assert lock1 != lock3
    assert lock1 != lock4
    # Within valid PostgreSQL bigint bounds
    for lk in [lock1, lock2, lock3, lock4]:
        assert min_bigint <= lk <= max_bigint


@pytest.mark.django_db(transaction=True)
def test_concurrent_overlapping_inserts_initially_empty_schedule(
    academic_setup, faculty_user, other_faculty_user
):
    """
    DATA-03: Concurrency test simulating simultaneous requests to insert overlapping sessions
    for the same faculty on an initially completely empty date.
    Under lock_session_schedule, the two operations are serialized:
    The first creates the session, while the second detects the conflict and raises ValidationError.
    """
    import threading
    from apps.timetable.concurrency import lock_session_schedule
    from apps.timetable.services import find_timetable_conflicts
    from django.core.exceptions import ValidationError

    div = academic_setup['division']
    sub = academic_setup['subject_theory']
    room = academic_setup['room_class']
    other_room = academic_setup['room_lab']
    sess_date = date(2026, 12, 20)

    # Confirm initially empty schedule
    assert not LectureSession.objects.filter(session_date=sess_date).exists()

    results = []
    errors = []

    def insert_worker(start_t, end_t, target_room):
        try:
            with lock_session_schedule(sess_date, faculty_id=faculty_user.id, room_id=target_room.id):
                # Under the acquired lock, conflict check is evaluated
                conflicts = find_timetable_conflicts(
                    session_date=sess_date,
                    start_time=start_t,
                    end_time=end_t,
                    faculty_id=faculty_user.id,
                    division_id=div.id,
                    room_id=target_room.id,
                )
                if conflicts:
                    raise ValidationError("Schedule conflict detected")

                sess = LectureSession.objects.create(
                    division=div, subject=sub, faculty=faculty_user, room=target_room,
                    session_date=sess_date, start_time=start_t, end_time=end_t,
                    session_type='THEORY', status='SCHEDULED'
                )
                results.append(sess.id)
        except Exception as e:
            errors.append(e)

    # Launch two concurrent threads with overlapping times: 10:00-12:00 vs 11:00-13:00
    t1 = threading.Thread(target=insert_worker, args=(time(10, 0), time(12, 0), room))
    t2 = threading.Thread(target=insert_worker, args=(time(11, 0), time(13, 0), other_room))

    t1.start()
    t2.start()
    t1.join()
    t2.join()

    # Exactly ONE session must have succeeded, and the other must have failed with ValidationError
    assert len(results) == 1, f"Expected exactly 1 successful insert, got {len(results)}"
    assert len(errors) == 1, f"Expected exactly 1 rejected insert, got {len(errors)}"
    assert isinstance(errors[0], ValidationError)


@pytest.mark.django_db(transaction=True)
def test_concurrent_cross_connection_advisory_locks_stress_test(
    academic_setup, faculty_user
):
    """
    DATA-03: Multi-Connection Concurrency Stress Test.
    Simulates 5 distinct database clients simultaneously requesting overlapping sessions
    for the same faculty on an initially empty schedule.
    Verifies that advisory locks serialize the requests across distinct database connections:
    Exactly 1 succeeds, 4 detect the conflict and cleanly raise ValidationError. Zero deadlocks.
    """
    import threading
    from django.db import connection, connections
    from apps.timetable.concurrency import lock_session_schedule
    from apps.timetable.services import find_timetable_conflicts
    from django.core.exceptions import ValidationError

    div = academic_setup['division']
    sub = academic_setup['subject_theory']
    room = academic_setup['room_class']
    sess_date = date(2026, 12, 28)

    assert not LectureSession.objects.filter(session_date=sess_date).exists()

    successful_inserts = []
    conflict_errors = []

    # 5 pairwise-overlapping time intervals (all share [10:15, 10:45])
    test_intervals = [
        (time(9, 0), time(11, 0)),
        (time(9, 30), time(10, 45)),
        (time(10, 0), time(12, 0)),
        (time(10, 15), time(11, 30)),
        (time(9, 15), time(10, 45)),
    ]

    def concurrent_worker(start_t, end_t, worker_idx):
        try:
            with lock_session_schedule(sess_date, faculty_id=faculty_user.id, room_id=room.id):
                conflicts = find_timetable_conflicts(
                    session_date=sess_date,
                    start_time=start_t,
                    end_time=end_t,
                    faculty_id=faculty_user.id,
                    division_id=div.id,
                    room_id=room.id,
                )
                if conflicts:
                    raise ValidationError(f"Worker {worker_idx}: Schedule collision detected")

                sess = LectureSession.objects.create(
                    division=div, subject=sub, faculty=faculty_user, room=room,
                    session_date=sess_date, start_time=start_t, end_time=end_t,
                    session_type='THEORY', status='SCHEDULED'
                )
                successful_inserts.append(sess.id)
        except ValidationError as ve:
            conflict_errors.append(ve)
        except Exception as ex:
            conflict_errors.append(ex)
        finally:
            connection.close()

    threads = [
        threading.Thread(target=concurrent_worker, args=(st, et, i))
        for i, (st, et) in enumerate(test_intervals)
    ]

    for t in threads:
        t.start()
    for t in threads:
        t.join()

    # Invariant: Under advisory serialization, exactly 1 succeeds, 4 are rejected
    assert len(successful_inserts) == 1, f"Expected 1 insert, got {len(successful_inserts)}"
    assert len(conflict_errors) == 4, f"Expected 4 conflict rejections, got {len(conflict_errors)}"
    assert all(isinstance(err, ValidationError) for err in conflict_errors)
    assert LectureSession.objects.filter(session_date=sess_date).count() == 1


@pytest.mark.django_db
def test_lecture_session_serializer_lifecycle_state_resolution(academic_setup, faculty_user):
    """
    DATA-04 / GAP-SERIALIZER: Validates that get_session_state:
    1. Returns 'DRAFT' when AttendanceSessionState is absent via ObjectDoesNotExist.
    2. Returns authoritative status ('FINALIZED', 'CONDUCTED') when state exists.
    3. Does NOT catch real DatabaseError or OperationalError (preventing silent corruption).
    """
    from apps.timetable.serializers import LectureSessionSerializer
    from apps.attendance.models import AttendanceSessionState
    from django.db import DatabaseError
    from unittest.mock import PropertyMock, patch

    div = academic_setup['division']
    sub = academic_setup['subject_theory']
    room = academic_setup['room_class']

    sess = LectureSession.objects.create(
        division=div, subject=sub, faculty=faculty_user, room=room,
        session_date=date(2026, 11, 10), start_time=time(10, 0), end_time=time(11, 0),
        status='SCHEDULED'
    )

    # 1. Without lifecycle_state -> DRAFT
    ser = LectureSessionSerializer(sess)
    assert ser.data['session_state'] == 'DRAFT'

    # 2. With lifecycle_state -> authoritative state
    AttendanceSessionState.objects.create(session=sess, status='FINALIZED', finalized_by=faculty_user)
    # Refresh to pick up relation
    sess.refresh_from_db()
    ser2 = LectureSessionSerializer(sess)
    assert ser2.data['session_state'] == 'FINALIZED'

    # 3. If a real database error occurs, it must NOT be masked as DRAFT
    with patch.object(LectureSession, 'lifecycle_state', new_callable=PropertyMock) as mock_state:
        mock_state.side_effect = DatabaseError("Connection terminated")
        ser3 = LectureSessionSerializer(sess)
        with pytest.raises(DatabaseError):
            _ = ser3.data['session_state']

