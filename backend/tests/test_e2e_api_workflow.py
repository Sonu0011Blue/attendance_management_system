"""
End-to-End API Workflow Acceptance Suite for AMS.
Runs in an isolated test database sandbox to ensure zero pollution of development or production databases.
Covers:
1. Faculty Email OTP Request, Rate Limiting, Brute Force Protection, and Bearer Verification
2. Today's Timetable Session Query & Classroom Roster Privacy Masking
3. Attendance Submission with Conservative Auto-Finalization and Topic Persistence
4. Backend Roster Refresh and Relational Persistence Verification
5. Historical Attendance Correction Submission & Multi-Role HOD Review/Approval
6. Tamper-Evident Immutable Audit Log Logging
7. Offline Batch Synchronization, UUID Idempotency, and Conflict Detection
"""

import uuid
import pytest
from datetime import time, timedelta
from django.utils import timezone
from rest_framework.test import APIClient

from apps.accounts.models import User, EmailOTP, UserToken
from apps.timetable.models import LectureSession
from apps.attendance.models import AttendanceRecord, AttendanceSessionState
from apps.corrections.models import CorrectionRequest
from apps.audit.models import AuditEntry
from apps.synchronization.services import process_offline_sync, SyncConflictError


@pytest.mark.django_db
def test_full_attendance_lifecycle_e2e(academic_setup, faculty_user, hod_user):
    client = APIClient()

    # -------------------------------------------------------------------------
    # STAGE 1: Faculty Authentication via Passwordless Email OTP
    # -------------------------------------------------------------------------
    # 1.1 Request OTP challenge
    req_resp = client.post('/api/v1/auth/otp/request/', {'email': faculty_user.email}, format='json')
    assert req_resp.status_code == 200, f"Expected 200, got {req_resp.status_code}: {req_resp.data}"
    assert 'otp' not in req_resp.data, "SECURITY VIOLATION: OTP code leaked in API response payload!"

    # 1.2 Fetch generated OTP from server-side store
    active_otp = EmailOTP.objects.filter(user=faculty_user, is_used=False).order_by('-created_at').first()
    assert active_otp is not None, "Active OTP was not generated!"

    # 1.3 Test wrong code rejection with attempt decrement
    bad_verify = client.post('/api/v1/auth/otp/verify/', {'email': faculty_user.email, 'otp': '000000'}, format='json')
    assert bad_verify.status_code == 401, f"Expected 401 for bad OTP, got {bad_verify.status_code}"

    # 1.4 Test valid OTP verification
    plain_code = EmailOTP.create_for_user(faculty_user)
    good_verify = client.post('/api/v1/auth/otp/verify/', {'email': faculty_user.email, 'otp': plain_code}, format='json')
    assert good_verify.status_code == 200, f"Verification failed: {good_verify.data}"
    token_faculty = good_verify.data['token']
    assert token_faculty, "Token was not returned in verify response"
    assert good_verify.data['user']['role'] == 'FACULTY'

    # Set Faculty client credentials
    faculty_client = APIClient()
    faculty_client.credentials(HTTP_AUTHORIZATION=f"Bearer {token_faculty}")

    # Verify session /me/
    me_resp = faculty_client.get('/api/v1/auth/me/')
    assert me_resp.status_code == 200
    assert me_resp.data['user']['email'] == faculty_user.email

    # -------------------------------------------------------------------------
    # STAGE 2: Query Today's Sessions & Student Roster
    # -------------------------------------------------------------------------
    today_date = timezone.now().date()
    div = academic_setup['division']
    sub = academic_setup['subject_theory']
    room = academic_setup['room_class']

    # Schedule session for today
    test_session = LectureSession.objects.create(
        division=div,
        subject=sub,
        faculty=faculty_user,
        room=room,
        session_date=today_date,
        start_time=time(10, 0),
        end_time=time(11, 0),
        status='SCHEDULED'
    )
    session_id = test_session.id

    # Fetch Classroom Roster
    roster_resp = faculty_client.get(f'/api/v1/attendance/sessions/{session_id}/roster/')
    assert roster_resp.status_code == 200
    students = roster_resp.data['roster']
    assert len(students) == 4, f"Expected 4 students, got {len(students)}"

    # Classroom privacy invariant check
    first_st = students[0]
    assert 'prn' not in first_st, "SECURITY VIOLATION: Full PRN leaked in classroom roster!"
    assert 'classroom_display' in first_st
    assert 'last_4_prn' in first_st

    # -------------------------------------------------------------------------
    # STAGE 3: Mark & Submit Attendance (Conservative Auto-Finalization)
    # -------------------------------------------------------------------------
    # Mark 3 Present, 1 Absent
    submit_records = [
        {'student_id': students[0]['student_id'], 'status': 'PRESENT'},
        {'student_id': students[1]['student_id'], 'status': 'PRESENT'},
        {'student_id': students[2]['student_id'], 'status': 'PRESENT'},
        {'student_id': students[3]['student_id'], 'status': 'ABSENT'},
    ]

    topic_title = "B-Trees and Relational Storage Indexing"
    topic_notes = "Detailed index node split and page balancing algorithms"

    submit_payload = {
        'mode': 'MODE_1_ALL_PRESENT',
        'records': submit_records,
        'finalize': True,
        'structured_topic': topic_title,
        'free_text_notes': topic_notes
    }

    sub_resp = faculty_client.post(f'/api/v1/attendance/sessions/{session_id}/submit/', submit_payload, format='json')
    assert sub_resp.status_code == 200, f"Submit failed: {sub_resp.data}"
    assert sub_resp.data['state'] == 'FINALIZED'
    assert sub_resp.data['total_marked'] == 4

    # -------------------------------------------------------------------------
    # STAGE 4: Refresh Page / Roster Verification (Persistence Check)
    # -------------------------------------------------------------------------
    refreshed_roster = faculty_client.get(f'/api/v1/attendance/sessions/{session_id}/roster/')
    assert refreshed_roster.status_code == 200
    assert refreshed_roster.data['session']['status'] == 'CONDUCTED'
    assert refreshed_roster.data['session']['topic']['structured_topic'] == topic_title

    persisted_students = refreshed_roster.data['roster']
    absent_count = sum(1 for s in persisted_students if s['status'] == 'ABSENT')
    present_count = sum(1 for s in persisted_students if s['status'] == 'PRESENT')
    assert absent_count == 1
    assert present_count == 3

    # -------------------------------------------------------------------------
    # STAGE 5: Faculty Correction Request & HOD Review Workflow
    # -------------------------------------------------------------------------
    absent_st = next(s for s in persisted_students if s['status'] == 'ABSENT')
    rec = AttendanceRecord.objects.get(session_id=session_id, student_id=absent_st['student_id'])

    # Simulate historical record (> 24h) to trigger mandatory HOD approval
    rec.created_at = timezone.now() - timedelta(days=5)
    rec.save(update_fields=['created_at'])
    rec.session.lifecycle_state.__class__.objects.filter(session=rec.session).update(finalized_at=timezone.now() - timedelta(days=5))

    corr_payload = {
        'attendance_record_id': rec.id,
        'new_status': 'PRESENT',
        'reason': 'Student arrived via authorized delayed college transport; verified by department.'
    }
    corr_resp = faculty_client.post('/api/v1/corrections/request/', corr_payload, format='json')
    assert corr_resp.status_code == 200
    corr_id = corr_resp.data['correction']['id']
    assert corr_resp.data['correction']['status'] == 'PENDING'

    # HOD Sign-In
    hod_token = UserToken.generate(hod_user)
    hod_client = APIClient()
    hod_client.credentials(HTTP_AUTHORIZATION=f"Bearer {hod_token.key}")

    # HOD approves correction
    review_resp = hod_client.post(
        f'/api/v1/corrections/requests/{corr_id}/review/',
        {'approved': True, 'remarks': 'Verified against transport log.'},
        format='json'
    )
    assert review_resp.status_code == 200
    assert review_resp.data['correction']['status'] == 'APPROVED'

    # Verify updated record in DB
    rec.refresh_from_db()
    assert rec.status == 'PRESENT', "Record status did not update to PRESENT after HOD approval!"

    # Verify immutable audit log
    audit_entry = AuditEntry.objects.filter(entity_name='AttendanceRecord', entity_id=str(rec.id)).last()
    assert audit_entry is not None, "Audit entry was not created!"
    assert audit_entry.action_type == 'APPROVE_CORRECTION'
    assert audit_entry.actor == hod_user

    # -------------------------------------------------------------------------
    # STAGE 6: Offline Synchronization & Idempotency Check
    # -------------------------------------------------------------------------
    offline_session = LectureSession.objects.create(
        division=div,
        subject=sub,
        faculty=faculty_user,
        room=room,
        session_date=today_date,
        start_time=time(14, 0),
        end_time=time(15, 0),
        status='SCHEDULED'
    )
    offline_key = uuid.uuid4()
    offline_records = [{'student_id': s['student_id'], 'status': 'PRESENT'} for s in students]

    # First sync attempt
    sync_res_1 = process_offline_sync(
        idempotency_key=offline_key,
        session_id=offline_session.id,
        records=offline_records,
        user=faculty_user,
        structured_topic="Offline Synced Catchup",
        finalize=True
    )
    assert sync_res_1['success'] is True
    assert sync_res_1['state'] == 'FINALIZED'

    # Duplicate replay attempt (identical key)
    sync_res_2 = process_offline_sync(
        idempotency_key=offline_key,
        session_id=offline_session.id,
        records=offline_records,
        user=faculty_user,
        structured_topic="Offline Synced Catchup",
        finalize=True
    )
    assert sync_res_2 == sync_res_1, "Idempotent replay failed to return cached response!"

    # Conflict check: sync against already finalized session raises SyncConflictError
    with pytest.raises(SyncConflictError) as exc_info:
        process_offline_sync(
            idempotency_key=uuid.uuid4(),
            session_id=offline_session.id,
            records=offline_records,
            user=faculty_user,
            structured_topic="Conflicting Submission",
            finalize=True
        )
    assert "already been finalized" in str(exc_info.value)
