"""
Curated Business Rules and Statutory Invariants Catalog for College AMS.

Maps high-level statutory and institutional requirements directly to their implementing
classes, functions, database models, and verifying test suites.
"""

import sys
from pathlib import Path
from typing import Any, Dict, List

REPO_ROOT = Path(__file__).resolve().parent.parent.parent
if str(REPO_ROOT) not in sys.path:
    sys.path.insert(0, str(REPO_ROOT))

from scripts.codebase.model import Entity, EntityType, RelationType, Relationship, Confidence, RiskLevel


BUSINESS_RULES: List[Dict[str, Any]] = [
    {
        "id": "RULE-ATT-001",
        "title": "Statutory 75% Attendance Compliance Threshold",
        "description": "Calculates overall, theory, and lab attendance percentages. Flags students falling strictly below 75.0% as deficient. Zero conducted sessions defaults to compliant.",
        "domain": "attendance",
        "risk_level": RiskLevel.HIGH,
        "enforced_by": [
            "function:calculate_student_attendance",
            "function:evaluate_threshold_for_division",
        ],
        "models": ["AttendanceRecord", "LectureSession", "Student"],
        "tests": [
            "test_calculation.py::test_calculation_exact_75_percent_threshold",
            "test_calculation.py::test_calculation_strictly_below_75_percent",
            "test_calculation.py::test_zero_eligible_sessions_does_not_flag_deficiency",
        ],
        "docs": "docs/01-requirements/REQUIREMENTS_BASELINE.md",
    },
    {
        "id": "RULE-ATT-002",
        "title": "Division Transfer Historical Attendance Continuity",
        "description": "Preserves attendance records from prior divisions via union query. Denominator includes current division sessions plus historical sessions where the student has an actual attendance mark.",
        "domain": "attendance",
        "risk_level": RiskLevel.HIGH,
        "enforced_by": [
            "function:calculate_student_attendance",
        ],
        "models": ["AttendanceRecord", "LectureSession", "Student", "Division"],
        "tests": [
            "test_calculation.py::test_calculation_preserves_historical_division_transfer_records",
            "test_calculation.py::test_calculation_multiple_division_transfers",
            "test_calculation.py::test_division_transfer_denominator_with_historical_absences",
        ],
        "docs": "docs/01-requirements/REQUIREMENTS_BASELINE.md",
    },
    {
        "id": "RULE-ATT-003",
        "title": "Laboratory Batch Eligibility Isolation",
        "description": "Lab attendance sessions are strictly scoped to the student's assigned laboratory batch (B1, B2, etc.). Sessions for other batches are excluded from both numerator and denominator.",
        "domain": "attendance",
        "risk_level": RiskLevel.HIGH,
        "enforced_by": [
            "function:calculate_student_attendance",
            "function:record_roster_attendance",
        ],
        "models": ["Batch", "LectureSession", "AttendanceRecord"],
        "tests": [
            "test_calculation.py::test_calculation_lab_batch_eligibility_isolation",
            "test_calculation.py::test_lab_batch_transfer_within_same_division",
            "test_attendance.py::test_statutory_calculation_scopes_lab_sessions_to_batch",
        ],
        "docs": "docs/01-requirements/REQUIREMENTS_BASELINE.md",
    },
    {
        "id": "RULE-ATT-004",
        "title": "Conservative Attendance Finalization",
        "description": "Lecture sessions cannot be marked CONDUCTED while unrecorded students remain on the active roster. Prevents silent default assumptions of presence or absence.",
        "domain": "attendance",
        "risk_level": RiskLevel.HIGH,
        "enforced_by": [
            "function:record_roster_attendance",
            "class:LectureSessionViewSet",
        ],
        "models": ["LectureSession", "AttendanceRecord"],
        "tests": [
            "test_attendance.py::test_conservative_finalization_refuses_to_guess_unrecorded",
            "test_attendance.py::test_full_finalization_marks_conducted",
            "test_attendance.py::test_lab_batch_finalization_with_partial_division",
        ],
        "docs": "docs/01-requirements/REQUIREMENTS_BASELINE.md",
    },
    {
        "id": "RULE-CORR-001",
        "title": "24-Hour Faculty Attendance Self-Correction Window",
        "description": "Faculty may directly submit corrections within 24 hours of session conclusion. Any correction older than 24 hours requires explicit HOD review and approval.",
        "domain": "corrections",
        "risk_level": RiskLevel.HIGH,
        "enforced_by": [
            "function:submit_correction_request",
            "function:review_correction_request",
        ],
        "models": ["CorrectionRequest", "LectureSession", "AttendanceRecord"],
        "tests": [
            "test_corrections.py::test_faculty_correction_within_24h_is_auto_applied",
            "test_corrections.py::test_faculty_correction_older_than_24h_requires_hod_approval",
        ],
        "docs": "docs/01-requirements/REQUIREMENTS_BASELINE.md",
    },
    {
        "id": "RULE-CORR-002",
        "title": "Correction Audit Immutability and Session Lineage",
        "description": "Approved attendance corrections create an immutable audit log entry and update the lecture session updated_at timestamp to ensure cache invalidation.",
        "domain": "corrections",
        "risk_level": RiskLevel.HIGH,
        "enforced_by": [
            "function:review_correction_request",
            "function:log_audit_event",
        ],
        "models": ["AuditLog", "CorrectionRequest", "LectureSession"],
        "tests": [
            "test_corrections.py::test_correction_approval_touches_lecture_session_updated_at",
            "test_audit.py::test_audit_entry_logging_and_immutability",
        ],
        "docs": "docs/02-architecture/SYSTEM_ARCHITECTURE.md",
    },
    {
        "id": "RULE-SYNC-001",
        "title": "Offline Attendance Sync Idempotency & User Isolation",
        "description": "Offline sync submissions use client-generated UUID idempotency keys to guarantee at-most-once processing. Cross-user replay of idempotency keys is rejected.",
        "domain": "synchronization",
        "risk_level": RiskLevel.CRITICAL,
        "enforced_by": [
            "function:process_offline_sync_operation",
            "class:OfflineSyncView",
        ],
        "models": ["OfflineSyncRecord", "AttendanceRecord"],
        "tests": [
            "test_offline_sync.py::test_offline_sync_idempotency",
            "test_offline_sync.py::test_offline_sync_replaying_other_users_key_rejected",
            "test_offline_sync.py::test_offline_sync_concurrency_race_returns_idempotent_result",
        ],
        "docs": "docs/02-architecture/OFFLINE_SYNC_ARCHITECTURE.md",
    },
    {
        "id": "RULE-SYNC-002",
        "title": "Offline Sync Conflict Integrity",
        "description": "Offline sync against cancelled or locked sessions returns HTTP 409 Conflict without server error (500), preserving the teacher's local IndexedDB draft without silent data loss.",
        "domain": "synchronization",
        "risk_level": RiskLevel.HIGH,
        "enforced_by": [
            "function:process_offline_sync_operation",
        ],
        "models": ["OfflineSyncRecord", "LectureSession"],
        "tests": [
            "test_offline_sync.py::test_offline_sync_conflict_on_cancelled_session",
            "test_offline_sync.py::test_offline_sync_http_409_conflict_on_finalized_session",
            "test_offline_sync.py::test_offline_sync_cancelled_while_offline_returns_409_not_500",
        ],
        "docs": "docs/02-architecture/OFFLINE_SYNC_ARCHITECTURE.md",
    },
    {
        "id": "RULE-AUTH-001",
        "title": "Passwordless Email OTP Authentication & Rate Limiting",
        "description": "Authenticates via 6-digit numeric OTP delivered by email. OTP expires in 5 minutes, is single-use, locks out after 5 consecutive failed attempts, and enforces rate limits.",
        "domain": "accounts",
        "risk_level": RiskLevel.CRITICAL,
        "enforced_by": [
            "class:RequestOTPView",
            "class:VerifyOTPView",
            "class:EmailOTP",
        ],
        "models": ["User", "EmailOTP"],
        "tests": [
            "test_auth.py::test_otp_request_and_verify_success",
            "test_auth.py::test_otp_single_use",
            "test_auth.py::test_otp_brute_force_lockout",
            "test_auth.py::test_otp_expired_fails",
            "test_auth.py::test_otp_rate_limiting",
        ],
        "docs": "docs/02-architecture/AUTHENTICATION_ARCHITECTURE.md",
    },
    {
        "id": "RULE-AUTH-002",
        "title": "Role-Based Access Control and Scoped Querysets",
        "description": "Faculty are restricted to their assigned lecture sessions and cannot view or modify other faculty's sessions or division reports. HOD/Admin have escalated scope.",
        "domain": "accounts",
        "risk_level": RiskLevel.CRITICAL,
        "enforced_by": [
            "class:IsFaculty",
            "class:IsHOD",
            "class:IsAdmin",
            "class:LectureSessionViewSet",
            "class:StudentViewSet",
        ],
        "models": ["User", "LectureSession", "Student"],
        "tests": [
            "test_rbac.py::test_faculty_forbidden_from_hod_admin_endpoints",
            "test_rbac.py::test_faculty_cannot_submit_or_view_unassigned_session",
            "test_rbac.py::test_faculty_cannot_access_other_division_students_via_filter",
            "test_rbac.py::test_faculty_cannot_pull_other_division_reports",
            "test_rbac.py::test_faculty_retrieve_other_faculty_session_returns_403",
        ],
        "docs": "docs/02-architecture/SYSTEM_ARCHITECTURE.md",
    },
    {
        "id": "RULE-STUD-001",
        "title": "Student Import Validation and PRN Duplicate Upsert",
        "description": "CSV student imports reject invalid or nonexistent division codes without fallback. Duplicate PRN values update the existing record without creating phantom duplicates.",
        "domain": "students",
        "risk_level": RiskLevel.HIGH,
        "enforced_by": [
            "class:StudentImportService",
            "class:StudentImportView",
        ],
        "models": ["Student", "Division"],
        "tests": [
            "test_students.py::test_student_csv_import_service",
            "test_students.py::test_import_student_invalid_division_rejected_without_fallback",
            "test_students.py::test_student_csv_import_prn_duplicate_upsert",
        ],
        "docs": "docs/01-requirements/REQUIREMENTS_BASELINE.md",
    },
    {
        "id": "RULE-TIME-001",
        "title": "Timetable Resource Collision Prevention",
        "description": "Validates timetable slots against collisions across faculty, room, and student division for any given day, time, and semester.",
        "domain": "timetable",
        "risk_level": RiskLevel.HIGH,
        "enforced_by": [
            "class:TimetableService",
            "class:LectureSessionViewSet",
        ],
        "models": ["TimetableEntry", "LectureSession", "Room"],
        "tests": [
            "test_timetable.py::test_timetable_conflict_detection",
            "test_timetable.py::test_create_session_clash_returns_validation_error",
        ],
        "docs": "docs/01-requirements/REQUIREMENTS_BASELINE.md",
    },
    {
        "id": "RULE-TIME-002",
        "title": "Semester Session Generation & Blackout Holiday Exclusions",
        "description": "Generates semester lecture sessions while skipping excluded holiday dates provided via CLI argument or file. Existing sessions on blackout dates remain intact.",
        "domain": "timetable",
        "risk_level": RiskLevel.MEDIUM,
        "enforced_by": [
            "class:Command",
        ],
        "models": ["LectureSession"],
        "tests": [
            "test_timetable.py::test_generate_semester_sessions_command",
            "test_timetable.py::test_generate_sessions_multiple_comma_separated_dates",
            "test_timetable.py::test_generate_sessions_exclusion_file_with_comments_and_blank_lines",
            "test_timetable.py::test_generate_sessions_preserves_existing_sessions_on_excluded_dates",
        ],
        "docs": "docs/01-requirements/REQUIREMENTS_BASELINE.md",
    },
    {
        "id": "RULE-NOTIF-001",
        "title": "Asynchronous Outbox Notification Processing",
        "description": "Attendance deficiency alerts and correction notifications are written to the database outbox table and dispatched asynchronously via Resend SMTP.",
        "domain": "notifications",
        "risk_level": RiskLevel.MEDIUM,
        "enforced_by": [
            "function:queue_notification",
            "class:Command",
        ],
        "models": ["NotificationOutbox", "NotificationLog"],
        "tests": [
            "test_notifications.py::test_notification_threshold_crossing_and_recovery",
            "test_notifications.py::test_process_notification_outbox_command",
            "test_email_config.py::test_smtp_send_email_calls_django_send_mail",
        ],
        "docs": "docs/02-architecture/SYSTEM_ARCHITECTURE.md",
    },
    {
        "id": "RULE-ROLL-001",
        "title": "Academic Year Rollover & Graduate Archival",
        "description": "Advances student academic years, promotes divisions, and archives graduating final-year students while preserving full historical attendance logs.",
        "domain": "academics",
        "risk_level": RiskLevel.CRITICAL,
        "enforced_by": [
            "class:Command",
        ],
        "models": ["Student", "AcademicYear", "Division"],
        "tests": [
            "test_academics_rollover.py::test_rollover_success_and_graduate_archival",
            "test_academics_rollover.py::test_rollover_preserves_historical_attendance_records",
            "test_academics_rollover.py::test_rollover_dry_run_preserves_everything",
        ],
        "docs": "docs/01-requirements/REQUIREMENTS_BASELINE.md",
    },
]
