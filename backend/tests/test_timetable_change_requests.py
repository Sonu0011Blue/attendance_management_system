import pytest
from datetime import date, time, timedelta
from rest_framework.test import APIClient
from apps.accounts.models import User, UserToken
from apps.institutions.models import Institution
from apps.academics.models import Department, Program, AcademicYear, Semester, Division, Subject
from apps.rooms.models import Room
from apps.timetable.models import TimetableSlot, LectureSession, TimetableChangeRequest
from apps.audit.models import AuditEntry
from apps.notifications.models import AppNotification
from apps.timetable.services import suggest_alternative_slots

@pytest.fixture
def setup_data(db):
    inst, _ = Institution.objects.get_or_create(
        code="GCOEK",
        defaults={
            'name': "Government College of Engineering",
            'slug': "gcoek",
            'status': "ACTIVE"
        }
    )
    dept, _ = Department.objects.get_or_create(
        code="CSE",
        defaults={'name': "Computer Science & Engineering"}
    )
    ay, _ = AcademicYear.objects.get_or_create(
        name="2026-2027",
        institution=inst,
        defaults={'start_date': date(2026, 7, 1), 'end_date': date(2027, 5, 31), 'is_current': True}
    )
    prog, _ = Program.objects.get_or_create(
        code="BTECH_CSE",
        defaults={'name': "B.Tech Computer Science & Engineering", 'department': dept}
    )
    sem, _ = Semester.objects.get_or_create(
        program=prog,
        academic_year=ay,
        semester_number=5,
        defaults={'term_type': 'ODD', 'is_current': True}
    )
    div, _ = Division.objects.get_or_create(
        semester=sem,
        name="TY CSE - Div A",
        defaults={'code': 'A'}
    )
    sub, _ = Subject.objects.get_or_create(
        code="CS603",
        semester=sem,
        defaults={'name': "Computer Networks", 'department': dept}
    )
    
    room204, _ = Room.objects.get_or_create(
        name="Room 204",
        defaults={'capacity': 70, 'institution': inst}
    )
    room206, _ = Room.objects.get_or_create(
        name="Room 206",
        defaults={'capacity': 70, 'institution': inst}
    )
    lab301, _ = Room.objects.get_or_create(
        name="Network Lab 301",
        defaults={'room_type': "LAB", 'capacity': 40, 'institution': inst}
    )

    faculty_user = User.objects.create(
        email="faculty.test@gcoek.ac.in",
        full_name="Prof. Test Faculty",
        role="FACULTY",
        institution=inst,
        department=dept
    )
    faculty_token = UserToken.generate(faculty_user).key

    substitute_user = User.objects.create(
        email="substitute.test@gcoek.ac.in",
        full_name="Prof. Substitute",
        role="FACULTY",
        institution=inst,
        department=dept
    )

    hod_user = User.objects.create(
        email="hod.cse@gcoek.ac.in",
        full_name="Dr. HOD CSE",
        role="HOD",
        institution=inst,
        department=dept
    )
    hod_token = UserToken.generate(hod_user).key

    admin_user = User.objects.create(
        email="admin.test@gcoek.ac.in",
        full_name="Admin Timetable",
        role="ADMIN",
        institution=inst
    )
    admin_token = UserToken.generate(admin_user).key

    # Session on next Monday
    session_date = date(2026, 11, 2)
    session = LectureSession.objects.create(
        institution=inst,
        division=div,
        subject=sub,
        faculty=faculty_user,
        room=room204,
        session_date=session_date,
        start_time=time(9, 15),
        end_time=time(10, 15),
        duration_minutes=60,
        session_type="THEORY",
        status="SCHEDULED"
    )

    return {
        'inst': inst,
        'dept': dept,
        'ay': ay,
        'div': div,
        'sub': sub,
        'room204': room204,
        'room206': room206,
        'lab301': lab301,
        'faculty': faculty_user,
        'faculty_token': faculty_token,
        'substitute': substitute_user,
        'hod': hod_user,
        'hod_token': hod_token,
        'admin': admin_user,
        'admin_token': admin_token,
        'session': session
    }

@pytest.mark.django_db
def test_suggest_alternative_slots_algorithm(setup_data):
    d = setup_data
    # Run suggestion for the same week as session (2026-11-02 is Monday)
    result = suggest_alternative_slots(
        division_id=d['div'].id,
        faculty_id=d['faculty'].id,
        session=d['session'],
        session_type='THEORY',
        duration_minutes=60,
        target_week_start=date(2026, 11, 2),
        institution_id=d['inst'].id
    )

    assert result['success'] is True
    assert result['feasible_count'] > 0
    assert len(result['recommendations']) > 0

    top_slot = result['recommendations'][0]
    assert 'date' in top_slot
    assert 'period_label' in top_slot
    assert 'room' in top_slot
    assert 'score' in top_slot
    assert 'rationale' in top_slot
    # Scores must be ordered descending
    scores = [s['score'] for s in result['recommendations']]
    assert scores == sorted(scores, reverse=True)

@pytest.mark.django_db
def test_faculty_create_change_request_api(setup_data):
    d = setup_data
    client = APIClient()
    client.credentials(HTTP_AUTHORIZATION=f"Token {d['faculty_token']}")

    payload = {
        'session': d['session'].id,
        'division': d['div'].id,
        'subject': d['sub'].id,
        'current_start_time': '09:15:00',
        'current_end_time': '10:15:00',
        'current_room': d['room204'].id,
        'current_faculty': d['faculty'].id,
        'request_type': 'CHANGE_SLOT',
        'change_target': 'TIME',
        'urgency': 'URGENT',
        'proposed_date': '2026-11-02',
        'proposed_start_time': '11:30:00',
        'proposed_end_time': '12:30:00',
        'proposed_room': d['room206'].id,
        'reason': 'Guest lecture speaker arrives at 11:30 AM.'
    }

    res = client.post('/api/v1/timetable/change-requests/', payload, format='json')
    assert res.status_code == 201
    data = res.json()
    assert data['status'] == 'SUBMITTED'
    assert data['requester_name'] == d['faculty'].full_name
    assert data['subject_code'] == 'CS603'

    req_id = data['id']
    # Check that AuditEntry was logged
    audit = AuditEntry.objects.filter(entity_name='TimetableChangeRequest', entity_id=str(req_id)).first()
    assert audit is not None
    assert audit.action_type == 'REQUEST_TIMETABLE_CHANGE'

    # Check that HOD received AppNotification
    notif = AppNotification.objects.filter(recipient=d['hod'], resource_id=str(req_id)).first()
    assert notif is not None
    assert 'Timetable Change Request' in notif.title

@pytest.mark.django_db
def test_hod_review_and_clarification_cycle(setup_data):
    d = setup_data
    fac_client = APIClient()
    fac_client.credentials(HTTP_AUTHORIZATION=f"Token {d['faculty_token']}")

    # 1. Faculty creates request
    payload = {
        'session': d['session'].id,
        'division': d['div'].id,
        'subject': d['sub'].id,
        'current_start_time': '09:15:00',
        'current_end_time': '10:15:00',
        'current_room': d['room204'].id,
        'current_faculty': d['faculty'].id,
        'request_type': 'SUGGEST_ALTERNATIVE',
        'change_target': 'DAY',
        'reason': 'Faculty participating in Board of Studies meeting.'
    }
    r = fac_client.post('/api/v1/timetable/change-requests/', payload, format='json')
    assert r.status_code == 201
    req_id = r.json()['id']

    # 2. HOD requests more info
    hod_client = APIClient()
    hod_client.credentials(HTTP_AUTHORIZATION=f"Token {d['hod_token']}")

    rev_res = hod_client.post(f"/api/v1/timetable/change-requests/{req_id}/review/", {
        'decision': 'MORE_INFO_REQUIRED',
        'comments': 'Please specify the exact proposed replacement slot and date.'
    }, format='json')
    assert rev_res.status_code == 200
    assert rev_res.json()['data']['status'] == 'MORE_INFO_REQUIRED'

    # Check faculty notification
    fac_notif = AppNotification.objects.filter(recipient=d['faculty'], resource_id=str(req_id)).first()
    assert fac_notif is not None
    assert 'MORE_INFO_REQUIRED' in fac_notif.dedup_key or 'More Information' in fac_notif.title

    # 3. Faculty clarifies
    clar_res = fac_client.post(f"/api/v1/timetable/change-requests/{req_id}/clarify/", {
        'response': 'Proposing Wednesday Nov 4 at 11:30 AM in Room 204.'
    }, format='json')
    assert clar_res.status_code == 200
    assert clar_res.json()['data']['status'] == 'UNDER_REVIEW'
    assert clar_res.json()['data']['clarification_response'] == 'Proposing Wednesday Nov 4 at 11:30 AM in Room 204.'

    # 4. HOD Approves
    appr_res = hod_client.post(f"/api/v1/timetable/change-requests/{req_id}/review/", {
        'decision': 'APPROVED',
        'comments': 'Approved. Proceed to implementation.'
    }, format='json')
    assert appr_res.status_code == 200
    assert appr_res.json()['data']['status'] == 'APPROVED'

@pytest.mark.django_db
def test_implementation_updates_timetable_and_reschedules_session(setup_data):
    d = setup_data
    fac_client = APIClient()
    fac_client.credentials(HTTP_AUTHORIZATION=f"Token {d['faculty_token']}")

    # Create change request with explicit proposed slot
    payload = {
        'session': d['session'].id,
        'division': d['div'].id,
        'subject': d['sub'].id,
        'current_start_time': '09:15:00',
        'current_end_time': '10:15:00',
        'current_room': d['room204'].id,
        'current_faculty': d['faculty'].id,
        'request_type': 'CHANGE_SLOT',
        'change_target': 'TIME',
        'proposed_date': '2026-11-02',
        'proposed_start_time': '14:15:00',
        'proposed_end_time': '15:15:00',
        'proposed_room': d['room206'].id,
        'reason': 'Laboratory electrical maintenance during morning hours.'
    }
    r = fac_client.post('/api/v1/timetable/change-requests/', payload, format='json')
    req_id = r.json()['id']

    hod_client = APIClient()
    hod_client.credentials(HTTP_AUTHORIZATION=f"Token {d['hod_token']}")

    # Review and approve
    hod_client.post(f"/api/v1/timetable/change-requests/{req_id}/review/", {
        'decision': 'APPROVED',
        'comments': 'Approved for afternoon slot.'
    }, format='json')

    # Implement change
    impl_res = hod_client.post(f"/api/v1/timetable/change-requests/{req_id}/implement/", {}, format='json')
    assert impl_res.status_code == 200
    data = impl_res.json()['data']
    assert data['status'] == 'IMPLEMENTED'
    assert data['implemented_session'] is not None

    # Verify original session was cancelled with trace
    d['session'].refresh_from_db()
    assert d['session'].status == 'CANCELLED'
    assert 'Rescheduled to' in d['session'].cancellation_reason

    # Verify new session is scheduled
    new_sess = LectureSession.objects.get(id=data['implemented_session'])
    assert new_sess.status == 'SCHEDULED'
    assert str(new_sess.start_time) == '14:15:00'
    assert new_sess.room == d['room206']
    assert new_sess.rescheduled_from == d['session']

@pytest.mark.django_db
def test_faculty_withdrawal(setup_data):
    d = setup_data
    fac_client = APIClient()
    fac_client.credentials(HTTP_AUTHORIZATION=f"Token {d['faculty_token']}")

    payload = {
        'session': d['session'].id,
        'division': d['div'].id,
        'subject': d['sub'].id,
        'current_start_time': '09:15:00',
        'current_end_time': '10:15:00',
        'current_room': d['room204'].id,
        'current_faculty': d['faculty'].id,
        'reason': 'Exam schedule conflict.'
    }
    r = fac_client.post('/api/v1/timetable/change-requests/', payload, format='json')
    req_id = r.json()['id']

    w_res = fac_client.post(f"/api/v1/timetable/change-requests/{req_id}/withdraw/", {
        'reason': 'Conflict was resolved internally.'
    }, format='json')
    assert w_res.status_code == 200
    assert w_res.json()['data']['status'] == 'WITHDRAWN'

    # Cannot withdraw twice or after finalization
    w_res2 = fac_client.post(f"/api/v1/timetable/change-requests/{req_id}/withdraw/", {}, format='json')
    assert w_res2.status_code == 400


@pytest.mark.django_db
def test_unauthorized_user_cannot_review_requests(setup_data):
    d = setup_data
    fac_client = APIClient()
    fac_client.credentials(HTTP_AUTHORIZATION=f"Token {d['faculty_token']}")

    payload = {
        'session': d['session'].id,
        'division': d['div'].id,
        'subject': d['sub'].id,
        'current_start_time': '09:15:00',
        'current_end_time': '10:15:00',
        'current_room': d['room204'].id,
        'current_faculty': d['faculty'].id,
        'reason': 'Adjust lecture time.'
    }
    r = fac_client.post('/api/v1/timetable/change-requests/', payload, format='json')
    req_id = r.json()['id']

    # Faculty trying to review their own request
    rev_res = fac_client.post(f"/api/v1/timetable/change-requests/{req_id}/review/", {
        'decision': 'APPROVED',
        'comments': 'Self approval should fail.'
    }, format='json')
    assert rev_res.status_code == 403


@pytest.mark.django_db
def test_conflict_revalidation_at_implementation_time(setup_data):
    d = setup_data
    fac_client = APIClient()
    fac_client.credentials(HTTP_AUTHORIZATION=f"Token {d['faculty_token']}")

    payload = {
        'session': d['session'].id,
        'division': d['div'].id,
        'subject': d['sub'].id,
        'current_start_time': '09:15:00',
        'current_end_time': '10:15:00',
        'current_room': d['room204'].id,
        'current_faculty': d['faculty'].id,
        'proposed_date': '2026-11-02',
        'proposed_start_time': '14:15:00',
        'proposed_end_time': '15:15:00',
        'proposed_room': d['room206'].id,
        'reason': 'Reschedule to afternoon.'
    }
    r = fac_client.post('/api/v1/timetable/change-requests/', payload, format='json')
    req_id = r.json()['id']

    hod_client = APIClient()
    hod_client.credentials(HTTP_AUTHORIZATION=f"Token {d['hod_token']}")
    hod_client.post(f"/api/v1/timetable/change-requests/{req_id}/review/", {'decision': 'APPROVED'}, format='json')

    # Meanwhile, another session was booked in room206 at the exact same afternoon time!
    LectureSession.objects.create(
        institution=d['inst'],
        division=d['div'],
        subject=d['sub'],
        faculty=d['substitute'],
        room=d['room206'],
        session_date=date(2026, 11, 2),
        start_time=time(14, 15),
        end_time=time(15, 15),
        status='SCHEDULED'
    )

    # Now attempt implementation: must fail with conflict warning and protect schedule
    impl_res = hod_client.post(f"/api/v1/timetable/change-requests/{req_id}/implement/", {}, format='json')
    assert impl_res.status_code == 400
    assert 'conflict' in impl_res.json()['message'].lower()


@pytest.mark.django_db
def test_cross_institution_isolation(setup_data):
    d = setup_data
    # Second institution
    inst2 = Institution.objects.create(name="Other College of Engineering", code="OCOE", slug="ocoe")
    other_user = User.objects.create(
        email="other.hod@ocoe.ac.in",
        full_name="Other HOD",
        role="HOD",
        institution=inst2
    )
    other_token = UserToken.generate(other_user).key

    # Faculty creates request in GCOEK
    fac_client = APIClient()
    fac_client.credentials(HTTP_AUTHORIZATION=f"Token {d['faculty_token']}")
    payload = {
        'session': d['session'].id,
        'division': d['div'].id,
        'subject': d['sub'].id,
        'current_start_time': '09:15:00',
        'current_end_time': '10:15:00',
        'current_room': d['room204'].id,
        'current_faculty': d['faculty'].id,
        'reason': 'GCOEK change.'
    }
    r = fac_client.post('/api/v1/timetable/change-requests/', payload, format='json')
    req_id = r.json()['id']

    # Other HOD attempts to view or review
    other_client = APIClient()
    other_client.credentials(HTTP_AUTHORIZATION=f"Token {other_token}")
    list_res = other_client.get('/api/v1/timetable/change-requests/')
    assert list_res.status_code == 200
    # Must NOT see requests from GCOEK
    ids = [item['id'] for item in list_res.json().get('results', list_res.json())]
    assert req_id not in ids

    # Direct access attempt
    detail_res = other_client.get(f"/api/v1/timetable/change-requests/{req_id}/")
    assert detail_res.status_code == 404

@pytest.mark.django_db
def test_temporary_change_affects_only_approved_date_and_preserves_recurring_slot(setup_data):
    """
    Scenario 1 & 2: A temporary change affects ONLY its approved date.
    The recurring TimetableSlot remains completely unchanged.
    """
    d = setup_data
    slot = TimetableSlot.objects.create(
        institution=d['inst'],
        academic_year=d['ay'],
        division=d['div'],
        subject=d['sub'],
        faculty=d['faculty'],
        room=d['room204'],
        day_of_week=0, # Monday
        start_time=time(9, 15),
        end_time=time(10, 15),
        session_type='THEORY',
        is_active=True
    )
    orig_day = slot.day_of_week
    orig_start = slot.start_time
    orig_end = slot.end_time
    orig_room = slot.room_id

    fac_client = APIClient()
    fac_client.credentials(HTTP_AUTHORIZATION=f"Token {d['faculty_token']}")

    temp_date = date(2026, 11, 2)
    payload = {
        'change_type': 'TEMPORARY',
        'session': d['session'].id,
        'slot': slot.id,
        'division': d['div'].id,
        'subject': d['sub'].id,
        'current_start_time': str(orig_start),
        'current_end_time': str(orig_end),
        'current_room': orig_room,
        'current_faculty': d['faculty'].id,
        'proposed_date': str(temp_date),
        'proposed_start_time': '11:15:00',
        'proposed_end_time': '12:15:00',
        'proposed_room': d['room206'].id,
        'reason': 'One-day temporary room swap due to department workshop.'
    }
    resp = fac_client.post('/api/v1/timetable/change-requests/', payload, format='json')
    assert resp.status_code == 201
    req_id = resp.json()['id']
    assert resp.json()['change_type'] == 'TEMPORARY'

    # HOD reviews and approves without immediate implementation
    hod_client = APIClient()
    hod_client.credentials(HTTP_AUTHORIZATION=f"Token {d['hod_token']}")
    rev_resp = hod_client.post(
        f"/api/v1/timetable/change-requests/{req_id}/review/",
        {'decision': 'APPROVED', 'implement_now': False, 'comments': 'Approved temporary adjustment.'},
        format='json'
    )
    assert rev_resp.status_code == 200
    assert rev_resp.json()['data']['status'] == 'APPROVED'

    # Slot remains unchanged while awaiting implementation
    slot.refresh_from_db()
    assert slot.day_of_week == orig_day
    assert slot.start_time == orig_start

    # Now implement
    impl_resp = hod_client.post(f"/api/v1/timetable/change-requests/{req_id}/implement/", {}, format='json')
    assert impl_resp.status_code == 200
    assert impl_resp.json()['data']['status'] == 'IMPLEMENTED'

    # The session was rescheduled to the temporary slot
    d['session'].refresh_from_db()
    assert d['session'].status == 'CANCELLED'
    req_obj = TimetableChangeRequest.objects.get(id=req_id)
    assert req_obj.implemented_session is not None
    assert req_obj.implemented_session.status == 'SCHEDULED'

    # CRITICAL: Recurring TimetableSlot remains strictly unchanged!
    slot.refresh_from_db()
    assert slot.day_of_week == orig_day
    assert slot.start_time == orig_start
    assert slot.end_time == orig_end
    assert slot.room_id == orig_room


@pytest.mark.django_db
def test_permanent_change_updates_recurring_slot_and_shifts_future_sessions(setup_data):
    """
    Scenario 3: Permanent change updates recurring slot on approved effective date,
    and shifts future unconducted scheduled sessions without duplicating.
    """
    d = setup_data
    slot = TimetableSlot.objects.create(
        institution=d['inst'],
        academic_year=d['ay'],
        division=d['div'],
        subject=d['sub'],
        faculty=d['faculty'],
        room=d['room204'],
        day_of_week=0, # Monday
        start_time=time(9, 15),
        end_time=time(10, 15),
        session_type='THEORY',
        is_active=True
    )
    effective_d = date(2026, 11, 9)

    # Create a future scheduled session on the old day
    future_sess = LectureSession.objects.create(
        institution=d['inst'],
        division=d['div'],
        subject=d['sub'],
        faculty=d['faculty'],
        room=d['room204'],
        slot=slot,
        session_date=effective_d,
        start_time=time(9, 15),
        end_time=time(10, 15),
        status='SCHEDULED'
    )

    fac_client = APIClient()
    fac_client.credentials(HTTP_AUTHORIZATION=f"Token {d['faculty_token']}")

    payload = {
        'change_type': 'PERMANENT',
        'slot': slot.id,
        'division': d['div'].id,
        'subject': d['sub'].id,
        'current_start_time': '09:15:00',
        'current_end_time': '10:15:00',
        'current_room': d['room204'].id,
        'current_faculty': d['faculty'].id,
        'effective_date': str(effective_d),
        'proposed_day_of_week': 2, # Wednesday (2) instead of Monday (0)
        'proposed_start_time': '14:15:00',
        'proposed_end_time': '15:15:00',
        'proposed_room': d['room206'].id,
        'recurrence_pattern': 'WEEKLY',
        'reason': 'Permanent semester restructuring approved by Academic Council.'
    }
    r = fac_client.post('/api/v1/timetable/change-requests/', payload, format='json')
    assert r.status_code == 201
    req_id = r.json()['id']
    assert r.json()['change_type'] == 'PERMANENT'

    # HOD reviews and implements
    hod_client = APIClient()
    hod_client.credentials(HTTP_AUTHORIZATION=f"Token {d['hod_token']}")
    impl_resp = hod_client.post(
        f"/api/v1/timetable/change-requests/{req_id}/review/",
        {'decision': 'APPROVED', 'implement_now': True, 'comments': 'Approved permanent restructuring.'},
        format='json'
    )
    assert impl_resp.status_code == 200
    assert impl_resp.json()['data']['status'] == 'IMPLEMENTED'

    # Verify recurring slot is permanently updated
    slot.refresh_from_db()
    assert slot.day_of_week == 2
    assert slot.start_time == time(14, 15)
    assert slot.end_time == time(15, 15)
    assert slot.room_id == d['room206'].id

    # Verify future session was shifted to new slot timing
    future_sess.refresh_from_db()
    assert future_sess.start_time == time(14, 15)
    assert future_sess.end_time == time(15, 15)
    assert future_sess.room_id == d['room206'].id


@pytest.mark.django_db
def test_permanent_change_strictly_preserves_historical_attendance_records(setup_data):
    """
    Scenario 4: Past sessions and historical attendance records remain untouched
    when a permanent timetable change is applied.
    """
    from apps.students.models import Student
    from apps.attendance.models import AttendanceRecord

    d = setup_data
    slot = TimetableSlot.objects.create(
        institution=d['inst'],
        academic_year=d['ay'],
        division=d['div'],
        subject=d['sub'],
        faculty=d['faculty'],
        room=d['room204'],
        day_of_week=0,
        start_time=time(9, 15),
        end_time=time(10, 15),
        session_type='THEORY',
        is_active=True
    )

    student = Student.objects.create(
        institution=d['inst'],
        prn="2026BTECS001",
        full_name="Akash Patil",
        division=d['div']
    )

    # Past conducted session with finalized attendance
    past_sess = LectureSession.objects.create(
        institution=d['inst'],
        division=d['div'],
        subject=d['sub'],
        faculty=d['faculty'],
        room=d['room204'],
        slot=slot,
        session_date=date(2026, 10, 19),
        start_time=time(9, 15),
        end_time=time(10, 15),
        status='CONDUCTED'
    )
    att_record = AttendanceRecord.objects.create(
        session=past_sess,
        student=student,
        status='PRESENT',
        marked_by=d['faculty']
    )

    # Apply permanent change starting next month
    from apps.timetable.services import implement_timetable_change_request
    change_req = TimetableChangeRequest.objects.create(
        institution=d['inst'],
        department=d['div'].semester.program.department,
        division=d['div'],
        subject=d['sub'],
        requester=d['faculty'],
        slot=slot,
        change_type='PERMANENT',
        current_start_time=time(9, 15),
        current_end_time=time(10, 15),
        current_room=d['room204'],
        current_faculty=d['faculty'],
        effective_date=date(2026, 11, 1),
        proposed_day_of_week=3,
        proposed_start_time=time(11, 15),
        proposed_end_time=time(12, 15),
        proposed_room=d['room206'],
        status='APPROVED',
        reason='Permanent shift.'
    )

    implement_timetable_change_request(change_req, d['hod'])

    # Past session must be completely unchanged
    past_sess.refresh_from_db()
    assert past_sess.session_date == date(2026, 10, 19)
    assert past_sess.start_time == time(9, 15)
    assert past_sess.room_id == d['room204'].id
    assert past_sess.status == 'CONDUCTED'

    # Attendance mark is preserved
    att_record.refresh_from_db()
    assert att_record.status == 'PRESENT'


@pytest.mark.django_db
def test_conflicts_detection_endpoint_returns_realtime_collisions(setup_data):
    """
    Scenario 5: Conflict detection endpoint returns structured collision details.
    """
    d = setup_data
    target_date = date(2026, 11, 2)

    # Book room206 on 2026-11-02 10:00 - 11:00
    LectureSession.objects.create(
        institution=d['inst'],
        division=d['div'],
        subject=d['sub'],
        faculty=d['substitute'],
        room=d['room206'],
        session_date=target_date,
        start_time=time(10, 0),
        end_time=time(11, 0),
        status='scheduled'
    )

    # Create change request targeting the same room at the same time
    change_req = TimetableChangeRequest.objects.create(
        institution=d['inst'],
        department=d['div'].semester.program.department,
        division=d['div'],
        subject=d['sub'],
        requester=d['faculty'],
        change_type='TEMPORARY',
        current_start_time=time(9, 15),
        current_end_time=time(10, 15),
        current_room=d['room204'],
        current_faculty=d['faculty'],
        proposed_date=target_date,
        proposed_start_time=time(10, 15), # Overlaps with 10:00 - 11:00
        proposed_end_time=time(11, 15),
        proposed_room=d['room206'],
        status='SUBMITTED',
        reason='Room clash test.'
    )

    hod_client = APIClient()
    hod_client.credentials(HTTP_AUTHORIZATION=f"Token {d['hod_token']}")
    resp = hod_client.get(f"/api/v1/timetable/change-requests/{change_req.id}/conflicts/")
    assert resp.status_code == 200
    assert resp.json()['has_conflicts'] is True
    assert len(resp.json()['conflicts']) > 0
    assert any(
        'room' in c['message'].lower() or 'division' in c['message'].lower() or 'faculty' in c['message'].lower()
        for c in resp.json()['conflicts']
    )

