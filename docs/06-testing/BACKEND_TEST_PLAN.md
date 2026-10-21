# Backend Test Plan & Test Case Register

**Document ID:** DOC-TST-PLN-001<br/>
**Project:** College Attendance Management System<br/>
**Test Runner:** `pytest` + `pytest-django`<br/>
**Execution Command:** `pytest` (from repository root)<br/>
**Total Automated Tests:** 49 (100% passing)<br/>
**Date:** October 2026

---

## 1. Automated Test Suites & Coverage Scope

The test suite is structured under [`backend/tests/`](../../backend/tests/) and executed against an isolated in-memory SQLite test database and real headless Chromium browser engine.

| Test Module | Coverage Scope | Implemented Tests | Status |
| :--- | :--- | :---: | :---: |
| [`tests/test_auth.py`](../../backend/tests/test_auth.py) | Email OTP lifecycle: request, verification, single-use invalidation, brute-force lockout (3 attempts), expiry (10 min), rate limiting (3/15m), bearer token revocation, current user `/me/` auth, format validation, and anti-enumeration. | 10 | **PASSING** |
| [`tests/test_rbac.py`](../../backend/tests/test_rbac.py) | Server-authoritative role boundaries: unauthenticated rejection, user management permissions, administrative department creation barriers. | 3 | **PASSING** |
| [`tests/test_students.py`](../../backend/tests/test_students.py) | Student PRN classroom privacy masking (last-4 digits exposed), CSV student roster ingestion, multipart import API permissions, and error tracking. | 3 | **PASSING** |
| [`tests/test_timetable.py`](../../backend/tests/test_timetable.py) | Timetable conflict engine (simultaneous faculty, division, room clashes), non-destructive session cancellation, rescheduling lineage tracking, and faculty session isolation API queries. | 4 | **PASSING** |
| [`tests/test_attendance.py`](../../backend/tests/test_attendance.py) | Manual attendance roster retrieval, Mode 1 / Mode 2 capture, conservative auto-finalization (never guessing unrecorded students), live submit API verification, unauthorized access rejection, and duplicate submit idempotency. | 8 | **PASSING** |
| [`tests/test_calculation.py`](../../backend/tests/test_calculation.py) | Statutory 75% calculation engine: exact 75.00% compliance, strictly below 75% deficiency (e.g. 74.99%), and exclusion of cancelled sessions from denominator. | 3 | **PASSING** |
| [`tests/test_corrections.py`](../../backend/tests/test_corrections.py) | Hybrid correction workflow: faculty self-correction $\le 24\text{h}$ auto-applied; corrections $> 24\text{h}$ create formal HOD review requests, plus REST API submission and HOD approval permissions. | 4 | **PASSING** |
| [`tests/test_offline_sync.py`](../../backend/tests/test_offline_sync.py) | Offline synchronization: UUID idempotency keys preventing duplicates, SHA-256 payload tampering detector raising HTTP 409 Conflict on payload mismatch, conflict handling on locked/cancelled sessions, and `/api/v1/sync/attendance/` API validation. | 4 | **PASSING** |
| [`tests/test_notifications.py`](../../backend/tests/test_notifications.py) | 75% threshold crossing notification trigger, recovery state reset ($\ge 75\%$), and cooldown interval enforcement. | 1 | **PASSING** |
| [`tests/test_reports.py`](../../backend/tests/test_reports.py) | Official document generation: pixel-perfect A4 PDF rendering (`ReportLab`), formatted Word `.docx` table builder (`python-docx`), and tabular CSV export. | 3 | **PASSING** |
| [`tests/test_audit.py`](../../backend/tests/test_audit.py) | Institutional audit trail: append-only logging of user actions, JSON diff tracking, and audit immutability. | 1 | **PASSING** |
| [`tests/test_e2e_api_workflow.py`](../../backend/tests/test_e2e_api_workflow.py) | End-to-end API lifecycle: disposable database test fixture executing complete OTP auth -> session query -> attendance submission -> 24h+ correction request -> HOD approval -> offline batch sync. | 1 | **PASSING** |
| [`tests/test_browser_acceptance.py`](../../backend/tests/test_browser_acceptance.py) | Real browser acceptance tests via Playwright Chromium against production Vite bundle: OTP login DOM flow, offline attendance recording, IndexedDB reload survival, HTTP 409 conflict handling without data loss, and RBAC boundary denial. | 4 | **PASSING** |

---

## 2. Test Execution Details

### Running the Full Test Suite
```bash
# Run all 49 tests with verbose output
pytest

# Run only real-browser acceptance tests
pytest backend/tests/test_browser_acceptance.py -v

# Run with coverage report
pytest --cov=backend/apps
```

### Shared Fixture Infrastructure (`conftest.py`)
- Provides isolated model factories for:
  - Users with specific roles (`admin_user`, `hod_user`, `faculty_user`).
  - Academic hierarchy (`department`, `program`, `academic_year`, `semester`, `division`, `subject`).
  - Workload and timetable entities (`room`, `timetable_slot`, `lecture_session`).
  - Enrolled student master records.
  - In-memory mock notification outbox handler.

---

## 3. Related Quality Documents

- [Test Strategy](TEST_STRATEGY.md)
- [System Architecture](../02-architecture/SYSTEM_ARCHITECTURE.md)
- [Offline Sync Architecture](../02-architecture/OFFLINE_SYNC_ARCHITECTURE.md)
- [Requirements Traceability](../01-requirements/REQUIREMENTS_TRACEABILITY.md)
