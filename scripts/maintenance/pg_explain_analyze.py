"""
Runs EXPLAIN (ANALYZE, BUFFERS) on the top 10 critical AMS queries against PostgreSQL (R5 / Phase 7).
"""

import os
import sys
from pathlib import Path

BASE_DIR = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(BASE_DIR / "backend"))

os.environ.setdefault("DJANGO_SETTINGS_MODULE", "config.settings")

import django
django.setup()

from django.db import connection


QUERIES = [
    ("1_active_students_by_division", "SELECT id, prn, roll_number, full_name FROM students_student WHERE division_id = 1 AND status = 'ACTIVE' ORDER BY roll_number"),
    ("2_attendance_records_for_session", "SELECT id, student_id, status FROM attendance_attendancerecord WHERE session_id = 1"),
    ("3_attendance_records_by_student_status", "SELECT session_id, status FROM attendance_attendancerecord WHERE student_id = 1"),
    ("4_conducted_sessions_by_division", "SELECT id, subject_id, session_date FROM timetable_lecturesession WHERE division_id = 1 AND status = 'CONDUCTED'"),
    ("5_pending_outbox_claim", "SELECT id, recipient_email FROM notifications_notificationoutbox WHERE status = 'PENDING' ORDER BY created_at LIMIT 50"),
    ("6_pending_corrections_by_dept", "SELECT id, status, created_at FROM corrections_correctionrequest WHERE status = 'PENDING' ORDER BY created_at DESC LIMIT 50"),
    ("7_open_escalations_by_owner", "SELECT id, reference_number, severity, deadline FROM escalations_escalationcase WHERE current_owner_id = 1 AND status NOT IN ('RESOLVED', 'ARCHIVED')"),
    ("8_audit_entries_recent", "SELECT id, action_type, created_at FROM audit_auditentry ORDER BY created_at DESC LIMIT 100"),
    ("9_verified_guardian_contacts", "SELECT id, email, relationship FROM students_guardiancontact WHERE student_id = 1 AND is_verified = TRUE AND consent_given = TRUE"),
    ("10_token_lookup_by_hash", "SELECT key, user_id, expires_at FROM accounts_usertoken WHERE key_hash = '0000000000000000000000000000000000000000000000000000000000000000'"),
]


def main():
    assert connection.vendor == "postgresql", f"Expected postgresql, got {connection.vendor}"
    with connection.cursor() as cur:
        for name, sql in QUERIES:
            cur.execute(f"EXPLAIN (ANALYZE, BUFFERS) {sql}")
            plan = "\n".join(row[0] for row in cur.fetchall())
            exec_line = [l for l in plan.splitlines() if "Execution Time:" in l]
            print(f"=== {name} === {exec_line[0].strip() if exec_line else ''}")
            print(plan)
            print()


if __name__ == "__main__":
    main()
