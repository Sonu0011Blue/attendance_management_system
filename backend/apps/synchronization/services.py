from typing import Dict, Any, List, Optional
import hashlib
import json
import uuid
from django.db import transaction, IntegrityError
from django.utils import timezone
from apps.timetable.models import LectureSession, LectureTopic
from apps.attendance.models import AttendanceSessionState
from apps.attendance.services import record_roster_attendance, SessionFinalizedError
from apps.audit.services import log_audit_entry
from apps.common.policy import can
from .models import SyncIdempotencyLog

class SyncConflictError(Exception):
    def __init__(self, message, details=None):
        super().__init__(message)
        self.details = details or {}

def _calculate_payload_hash(session_id: int, records: List[Dict[str, Any]], mode: str, finalize: bool, structured_topic: str, free_text_notes: str) -> str:
    canonical_records = []
    for r in records:
        sid = r.get('student_id')
        try:
            sid = int(sid)
        except (ValueError, TypeError):
            pass
        status_val = str(r.get('status', '')).upper()
        canonical_records.append({'student_id': sid, 'status': status_val})

    canonical_records.sort(key=lambda x: str(x.get('student_id')))

    canonical = {
        'session_id': int(session_id),
        'mode': str(mode),
        'finalize': bool(finalize),
        'structured_topic': str(structured_topic).strip(),
        'free_text_notes': str(free_text_notes).strip(),
        'records': canonical_records
    }
    encoded = json.dumps(canonical, sort_keys=True).encode('utf-8')
    return hashlib.sha256(encoded).hexdigest()

def process_offline_sync(
    idempotency_key: uuid.UUID,
    session_id: int,
    records: List[Dict[str, Any]],
    user,
    structured_topic: str = "",
    free_text_notes: str = "",
    mode: str = "MODE_1_ALL_PRESENT",
    finalize: bool = True
) -> Dict[str, Any]:
    """
    Server-Authoritative Offline Attendance Synchronization:
    1. Contract & Authorization Checks:
       - Validate target session exists.
       - Enforce user authorization before returning or inspecting any operation state.
    2. Idempotency Check:
       - If idempotency_key was already processed by this user with identical payload -> return cached response.
       - If idempotency_key was used with a different payload -> reject with SyncConflictError (HTTP 409).
    3. Conflict Detection: checks if session was locked/finalized or cancelled.
    4. Ingestion & conservative finalization evaluation within atomic transaction.
    5. Concurrency Guard: handles simultaneous race collisions via primary key integrity fallback.
    """
    if isinstance(idempotency_key, str):
        try:
            idempotency_key = uuid.UUID(idempotency_key)
        except ValueError:
            raise ValueError("Invalid idempotency_key: must be a valid RFC4122 UUID.")

    # 1. Session Validation & Authorization Check (before idempotency evaluation)
    try:
        session = LectureSession.objects.select_related('division', 'faculty', 'subject').get(id=session_id)
    except LectureSession.DoesNotExist:
        raise ValueError("Target lecture session does not exist.")

    if not can(user, 'write_attendance_draft', session):
        raise PermissionError("You are not authorized to sync attendance for this session.")

    payload_hash = _calculate_payload_hash(session_id, records, mode, finalize, structured_topic, free_text_notes)

    # 2. Idempotency Check
    existing_log = SyncIdempotencyLog.objects.filter(idempotency_key=idempotency_key).first()
    if existing_log:
        if existing_log.user != user and user.role != 'ADMIN':
            raise PermissionError("You are not authorized to access this idempotency operation.")
        stored_hash = existing_log.response_payload.get('_request_hash')
        if stored_hash and stored_hash != payload_hash:
            raise SyncConflictError(
                "Idempotency Conflict: An operation with this idempotency key already exists with a different payload.",
                details={'idempotency_key': str(idempotency_key), 'code': 'IDEMPOTENCY_PAYLOAD_MISMATCH'}
            )
        cached_response = dict(existing_log.response_payload)
        cached_response.pop('_request_hash', None)
        return cached_response

    # 3. Conflict Detection
    if session.is_cancelled:
        raise SyncConflictError(
            "Conflict: This lecture session has been cancelled and cannot accept attendance.",
            details={
                'session_id': session.id,
                'status': 'CANCELLED',
                'conflict_type': 'SESSION_CANCELLED',
                'cancellation_reason': session.cancellation_reason,
                'resolution_path': 'DISCARD_DRAFT'
            }
        )

    state, _ = AttendanceSessionState.objects.get_or_create(session=session)
    if state.status == 'FINALIZED' and user.role == 'FACULTY':
        finalized_by_name = state.finalized_by.full_name if state.finalized_by else 'Another faculty or administrator'
        raise SyncConflictError(
            "Conflict: This session has already been finalized and locked on the server.",
            details={
                'session_id': session.id,
                'status': 'FINALIZED',
                'conflict_type': 'ALREADY_FINALIZED',
                'finalized_at': str(state.finalized_at),
                'finalized_by': finalized_by_name,
                'resolution_path': 'FORMAL_CORRECTION'
            }
        )

    try:
        with transaction.atomic():
            # Update topic log if provided
            if structured_topic.strip() or free_text_notes.strip():
                LectureTopic.objects.update_or_create(
                    session=session,
                    defaults={
                        'structured_topic': structured_topic.strip(),
                        'free_text_notes': free_text_notes.strip()
                    }
                )

            # Ingest marks
            try:
                res = record_roster_attendance(
                    session=session,
                    records_data=records,
                    user=user,
                    mode=mode,
                    finalize=finalize
                )
            except SessionFinalizedError as sfe:
                raise SyncConflictError(str(sfe), details={'code': 'USE_CORRECTION_WORKFLOW'})

            response_data = {
                'success': res.get('success', False),
                'idempotency_key': str(idempotency_key),
                'session_id': session.id,
                'state': res.get('state'),
                'total_marked': res.get('total_marked', 0),
                'unmarked_count': res.get('unmarked_count', 0),
                'message': res.get('message', 'Attendance successfully synchronized.')
            }

            # Log audit entry
            log_audit_entry(
                actor=user,
                action_type='SYNC_ATTENDANCE',
                entity_name='LectureSession',
                entity_id=session.id,
                new_values={'idempotency_key': str(idempotency_key), 'records_count': len(records), 'finalize': finalize},
                reason="Offline synchronization ingestion"
            )

            # Cache outcome for idempotency with hash
            cached_payload = dict(response_data)
            cached_payload['_request_hash'] = payload_hash
            SyncIdempotencyLog.objects.create(
                idempotency_key=idempotency_key,
                user=user,
                session=session,
                status='SUCCESS' if response_data['success'] else 'CONFLICT',
                response_payload=cached_payload
            )

            return response_data
    except IntegrityError:
        # Concurrent race: another worker processed this same idempotency_key simultaneously
        existing_log = SyncIdempotencyLog.objects.filter(idempotency_key=idempotency_key).first()
        if existing_log:
            stored_hash = existing_log.response_payload.get('_request_hash')
            if stored_hash and stored_hash != payload_hash:
                raise SyncConflictError(
                    "Idempotency Conflict: An operation with this idempotency key already exists with a different payload.",
                    details={'idempotency_key': str(idempotency_key), 'code': 'IDEMPOTENCY_PAYLOAD_MISMATCH'}
                )
            cached_response = dict(existing_log.response_payload)
            cached_response.pop('_request_hash', None)
            return cached_response
        raise
