import uuid
import pytest
from datetime import date, time
from apps.timetable.models import LectureSession
from apps.attendance.models import AttendanceSessionState
from apps.synchronization.services import process_offline_sync, SyncConflictError
from apps.synchronization.models import SyncIdempotencyLog

@pytest.fixture
def scheduled_session(db, academic_setup, faculty_user):
    return LectureSession.objects.create(
        division=academic_setup['division'],
        subject=academic_setup['subject_theory'],
        faculty=faculty_user,
        room=academic_setup['room_class'],
        session_date=date(2026, 10, 20),
        start_time=time(10, 0),
        end_time=time(11, 0),
        status='SCHEDULED'
    )

@pytest.mark.django_db
def test_offline_sync_idempotency(scheduled_session, academic_setup, faculty_user):
    students = academic_setup['students']
    records = [{'student_id': s.id, 'status': 'PRESENT'} for s in students]
    idempotency_key = uuid.uuid4()

    # First Sync
    res1 = process_offline_sync(
        idempotency_key=idempotency_key,
        session_id=scheduled_session.id,
        records=records,
        user=faculty_user,
        structured_topic="Database Indexing Concepts",
        finalize=True
    )
    assert res1['success'] is True
    assert res1['state'] == 'FINALIZED'
    assert SyncIdempotencyLog.objects.filter(idempotency_key=idempotency_key).exists()

    # Second Sync with identical key & identical payload (simulating network retry)
    res2 = process_offline_sync(
        idempotency_key=idempotency_key,
        session_id=scheduled_session.id,
        records=records,
        user=faculty_user,
        structured_topic="Database Indexing Concepts",
        finalize=True
    )
    assert res2 == res1 # Returns cached response identical to first run!

    # Third Sync with identical key but DIFFERENT topic -> must raise SyncConflictError
    with pytest.raises(SyncConflictError) as exc_info:
        process_offline_sync(
            idempotency_key=idempotency_key,
            session_id=scheduled_session.id,
            records=records,
            user=faculty_user,
            structured_topic="Altered Topic Payload",
            finalize=True
        )
    assert "different payload" in str(exc_info.value)

@pytest.mark.django_db
def test_offline_sync_conflict_on_cancelled_session(scheduled_session, academic_setup, faculty_user):
    scheduled_session.status = 'CANCELLED'
    scheduled_session.cancellation_reason = "Holiday"
    scheduled_session.save()

    students = academic_setup['students']
    records = [{'student_id': s.id, 'status': 'PRESENT'} for s in students]

    with pytest.raises(SyncConflictError) as exc_info:
        process_offline_sync(
            idempotency_key=uuid.uuid4(),
            session_id=scheduled_session.id,
            records=records,
            user=faculty_user
        )
    assert "cancelled" in str(exc_info.value)

@pytest.mark.django_db
def test_offline_sync_api_success_and_idempotency(auth_client_faculty, scheduled_session, academic_setup):
    students = academic_setup['students']
    records = [{'student_id': s.id, 'status': 'PRESENT'} for s in students]
    idempotency_key = str(uuid.uuid4())

    payload = {
        'idempotency_key': idempotency_key,
        'session_id': scheduled_session.id,
        'records': records,
        'structured_topic': 'Offline Captured Topic',
        'finalize': True
    }

    # First sync call
    resp1 = auth_client_faculty.post('/api/v1/sync/attendance/', payload, format='json')
    assert resp1.status_code == 200
    assert resp1.data['success'] is True
    assert resp1.data['state'] == 'FINALIZED'

    # Retry with identical idempotency key returns HTTP 200 idempotently
    resp2 = auth_client_faculty.post('/api/v1/sync/attendance/', payload, format='json')
    assert resp2.status_code == 200
    assert resp2.data['state'] == 'FINALIZED'

    # Same key with DIFFERENT payload must be rejected as HTTP 409 conflict
    tampered_payload = dict(payload)
    tampered_payload['structured_topic'] = 'Completely Different Topic Payload'
    resp_tampered = auth_client_faculty.post('/api/v1/sync/attendance/', tampered_payload, format='json')
    assert resp_tampered.status_code == 409
    assert resp_tampered.data['error']['code'] == 'SYNC_CONFLICT'
    assert 'different payload' in resp_tampered.data['error']['message']

@pytest.mark.django_db
def test_offline_sync_api_unauthorized_and_conflicts(api_client, auth_client_faculty, scheduled_session, academic_setup):
    # Unauthenticated request -> 401
    resp_unauth = api_client.post('/api/v1/sync/attendance/', {}, format='json')
    assert resp_unauth.status_code == 401

    # Conflict on cancelled session -> 409 Conflict
    scheduled_session.status = 'CANCELLED'
    scheduled_session.cancellation_reason = 'College holiday'
    scheduled_session.save()

    students = academic_setup['students']
    payload = {
        'idempotency_key': str(uuid.uuid4()),
        'session_id': scheduled_session.id,
        'records': [{'student_id': students[0].id, 'status': 'PRESENT'}],
        'finalize': True
    }
    resp_conflict = auth_client_faculty.post('/api/v1/sync/attendance/', payload, format='json')
    assert resp_conflict.status_code == 409
    assert resp_conflict.data['error']['code'] == 'SYNC_CONFLICT'

@pytest.mark.django_db
def test_offline_sync_unauthorized_faculty_rejected(scheduled_session, academic_setup, hod_user):
    """Verify that a faculty member not assigned to this session is forbidden from syncing."""
    students = academic_setup['students']
    records = [{'student_id': s.id, 'status': 'PRESENT'} for s in students]

    # Another faculty user
    from apps.accounts.models import User
    other_faculty = User.objects.create_user(
        email="other.faculty@gcoek.ac.in",
        full_name="Prof. Other Faculty",
        role="FACULTY"
    )

    with pytest.raises(PermissionError) as exc_info:
        process_offline_sync(
            idempotency_key=uuid.uuid4(),
            session_id=scheduled_session.id,
            records=records,
            user=other_faculty,
            finalize=True
        )
    assert "not authorized" in str(exc_info.value)

@pytest.mark.django_db
def test_offline_sync_replaying_other_users_key_rejected(scheduled_session, academic_setup, faculty_user):
    """Verify that User B cannot replay or query User A's idempotency key."""
    from apps.accounts.models import User
    user_b = User.objects.create_user(
        email="user.b@gcoek.ac.in",
        full_name="Prof. User B",
        role="FACULTY",
        institution=faculty_user.institution,
    )
    # Assign session to user_b so session check passes, but key belongs to faculty_user
    scheduled_session.faculty = user_b
    scheduled_session.save()

    students = academic_setup['students']
    records = [{'student_id': s.id, 'status': 'PRESENT'} for s in students]
    key = uuid.uuid4()

    # Pre-create log owned by faculty_user
    SyncIdempotencyLog.objects.create(
        idempotency_key=key,
        user=faculty_user,
        session=scheduled_session,
        status='SUCCESS',
        response_payload={'success': True, '_request_hash': 'test-hash'}
    )

    # user_b attempts to use faculty_user's key
    with pytest.raises(PermissionError) as exc_info:
        process_offline_sync(
            idempotency_key=key,
            session_id=scheduled_session.id,
            records=records,
            user=user_b,
            finalize=True
        )
    assert "not authorized to access this idempotency operation" in str(exc_info.value)

@pytest.mark.django_db
def test_offline_sync_concurrency_race_returns_idempotent_result(scheduled_session, academic_setup, faculty_user, monkeypatch):
    """
    Verifies concurrency race safety and IntegrityError recovery:
    1. In production (PostgreSQL), concurrent requests for the same idempotency key
       race to commit SyncIdempotencyLog. One wins and the other triggers an
       IntegrityError on the primary key constraint.
    2. Under SQLite (single-writer locking), multi-threaded write access triggers
       `OperationalError: database table is locked`. Therefore, this test directly
       exercises the IntegrityError recovery handler by simulating a concurrent key
       collision during create(), ensuring:
       - Zero unhandled 500 exceptions or transaction crashes.
       - The duplicate request returns the identical cached response.
       - Exactly ONE SyncIdempotencyLog record exists.
       - Exactly len(students) AttendanceRecord rows exist (zero duplicate rows).
       - Exactly ONE LectureTopic record exists.
    """
    from apps.attendance.models import AttendanceRecord
    from apps.timetable.models import LectureTopic
    from django.db import IntegrityError

    students = academic_setup['students']
    records = [{'student_id': s.id, 'status': 'PRESENT'} for s in students]
    key = uuid.uuid4()

    # Request 1: Processes normally and creates log
    res1 = process_offline_sync(
        idempotency_key=key,
        session_id=scheduled_session.id,
        records=records,
        user=faculty_user,
        structured_topic="Concurrent Race Verification Topic",
        finalize=True
    )
    assert res1['success'] is True
    assert res1['idempotency_key'] == str(key)
    assert res1['total_marked'] == len(students)

    # Request 2: Simulate race condition where initial filter passed but create() hits IntegrityError
    original_create = SyncIdempotencyLog.objects.create
    def mock_create(*args, **kwargs):
        raise IntegrityError("UNIQUE constraint failed: synchronization_syncidempotencylog.idempotency_key")

    monkeypatch.setattr(SyncIdempotencyLog.objects, 'create', mock_create)

    # When IntegrityError occurs on create, process_offline_sync catches it, loads the committed log, and returns it
    res2 = process_offline_sync(
        idempotency_key=key,
        session_id=scheduled_session.id,
        records=records,
        user=faculty_user,
        structured_topic="Concurrent Race Verification Topic",
        finalize=True
    )
    assert res2['success'] is True
    assert res2['idempotency_key'] == str(key)
    assert res2['total_marked'] == len(students)
    assert res1 == res2

    # Verify database state has zero duplicated rows
    assert AttendanceRecord.objects.filter(session=scheduled_session).count() == len(students)
    assert SyncIdempotencyLog.objects.filter(idempotency_key=key).count() == 1
    assert LectureTopic.objects.filter(session=scheduled_session).count() == 1


@pytest.mark.django_db
def test_offline_sync_http_401_anonymous_rejected_no_db_modification(api_client, scheduled_session, academic_setup):
    """
    1. HTTP 401 during sync: Anonymous request is rejected; no records or logs are created in DB.
    """
    from apps.attendance.models import AttendanceRecord
    students = academic_setup['students']
    records = [{'student_id': s.id, 'status': 'PRESENT'} for s in students]
    key = str(uuid.uuid4())

    resp = api_client.post('/api/v1/sync/attendance/', {
        'idempotency_key': key,
        'session_id': scheduled_session.id,
        'records': records,
        'finalize': True
    }, format='json')

    assert resp.status_code == 401
    assert not SyncIdempotencyLog.objects.filter(idempotency_key=key).exists()
    assert AttendanceRecord.objects.filter(session=scheduled_session).count() == 0


@pytest.mark.django_db
def test_offline_sync_http_409_conflict_on_finalized_session(auth_client_faculty, scheduled_session, academic_setup, faculty_user):
    """
    2. HTTP 409 conflict: Syncing to an already finalized session returns HTTP 409 with details.
    """
    from apps.attendance.models import AttendanceSessionState
    state, _ = AttendanceSessionState.objects.get_or_create(session=scheduled_session)
    state.status = 'FINALIZED'
    state.save()

    students = academic_setup['students']
    records = [{'student_id': s.id, 'status': 'PRESENT'} for s in students]
    key = str(uuid.uuid4())

    resp = auth_client_faculty.post('/api/v1/sync/attendance/', {
        'idempotency_key': key,
        'session_id': scheduled_session.id,
        'records': records,
        'finalize': True
    }, format='json')

    assert resp.status_code == 409
    assert resp.data['error']['code'] == 'SYNC_CONFLICT'
    assert 'already been finalized' in resp.data['error']['message']
    assert resp.data['error']['details']['conflict_type'] == 'ALREADY_FINALIZED'
    assert resp.data['error']['details']['resolution_path'] == 'FORMAL_CORRECTION'


@pytest.mark.django_db
def test_offline_sync_cancelled_while_offline_returns_409_not_500(auth_client_faculty, scheduled_session, academic_setup, hod_user):
    """
    4. Session cancelled while offline returns 409 conflict, not 500 server error.
    """
    from apps.timetable.services import cancel_lecture_session
    # HOD cancels session while faculty was offline marking attendance
    cancel_lecture_session(scheduled_session, hod_user, reason="Emergency college closure")
    scheduled_session.refresh_from_db()
    assert scheduled_session.is_cancelled is True

    students = academic_setup['students']
    records = [{'student_id': s.id, 'status': 'PRESENT'} for s in students]
    key = str(uuid.uuid4())

    resp = auth_client_faculty.post('/api/v1/sync/attendance/', {
        'idempotency_key': key,
        'session_id': scheduled_session.id,
        'records': records,
        'finalize': True
    }, format='json')

    assert resp.status_code == 409
    assert resp.data['error']['code'] == 'SYNC_CONFLICT'
    assert 'cancelled' in resp.data['error']['message'].lower()
    assert resp.data['error']['details']['conflict_type'] == 'SESSION_CANCELLED'
    assert resp.data['error']['details']['resolution_path'] == 'DISCARD_DRAFT'


@pytest.mark.django_db
def test_offline_sync_partial_sync_batch_independence(auth_client_faculty, scheduled_session, academic_setup, faculty_user, hod_user):
    """
    6. Partial sync: If item 1 succeeds and item 2 fails (e.g. cancelled),
    item 1 remains committed and is not rolled back.
    """
    from apps.attendance.models import AttendanceRecord, AttendanceSessionState
    from apps.timetable.models import LectureSession
    from apps.timetable.services import cancel_lecture_session

    # Create session 2 for the same faculty
    session_2 = LectureSession.objects.create(
        division=academic_setup['division'],
        subject=academic_setup['subject_theory'],
        faculty=faculty_user,
        room=academic_setup['room_class'],
        session_date=date(2026, 10, 21),
        start_time=time(11, 0),
        end_time=time(12, 0),
        status='SCHEDULED'
    )
    # Session 2 is cancelled by HOD
    cancel_lecture_session(session_2, hod_user, reason="Guest lecture")

    students = academic_setup['students']
    records = [{'student_id': s.id, 'status': 'PRESENT'} for s in students]

    # Item 1 syncs successfully
    key1 = str(uuid.uuid4())
    resp1 = auth_client_faculty.post('/api/v1/sync/attendance/', {
        'idempotency_key': key1,
        'session_id': scheduled_session.id,
        'records': records,
        'finalize': True
    }, format='json')
    assert resp1.status_code == 200
    assert resp1.data['success'] is True

    # Item 2 fails due to cancellation (409)
    key2 = str(uuid.uuid4())
    resp2 = auth_client_faculty.post('/api/v1/sync/attendance/', {
        'idempotency_key': key2,
        'session_id': session_2.id,
        'records': records,
        'finalize': True
    }, format='json')
    assert resp2.status_code == 409

    # Verify Item 1 remains intact in database
    scheduled_session.refresh_from_db()
    assert scheduled_session.status == 'CONDUCTED'
    assert AttendanceSessionState.objects.get(session=scheduled_session).status == 'FINALIZED'
    assert AttendanceRecord.objects.filter(session=scheduled_session).count() == len(students)
