# Non-Functional Requirements (NFR) Specification

**System:** College Attendance Management System (AMS)
**Institution:** Government College of Engineering, Kolhapur
**Version:** 1.0.0
**Status:** `Verified`
**Date:** October 2026

---

## 1. Security & Privacy Non-Functional Requirements

### NFR-SEC-01: Zero Credential Storage in Local Storage
- **Statement**: Primary authentication tokens must not be persisted in plain unencrypted `localStorage` where XSS attacks could exfiltrate credentials.
- **Verification**: Verified via `OTPVerifyView` which sets `HttpOnly`, `SameSite=Lax`, and `Secure` cookies.

### NFR-SEC-02: Permanent Student Registration Number (PRN) Masking
- **Statement**: Routine classroom interfaces must not display full 14-digit student PRNs to protect student privacy during projection or peer viewing.
- **Verification**: Verified in `Student.classroom_display` property and `StudentSerializer` masking PRN to last 4 digits.

### NFR-SEC-03: Protection Against CSV Formula Injection
- **Statement**: Tabular CSV exports containing user-supplied strings (such as student names, roll numbers, or notes) must be sanitized against formula execution in spreadsheet software (Excel, LibreOffice).
- **Verification**: Verified via `generate_attendance_csv()` sanitizing leading `=`, `+`, `-`, `@` characters with a leading single quote (`'`). Tested in `test_reports.py::test_csv_formula_injection_sanitization`.

---

## 2. Performance & Scalability Requirements

### NFR-PERF-01: Query Scaling for Statutory Attendance Aggregations
- **Statement**: Calculating aggregate attendance for an entire division or department must execute within $O(1)$ database query count, avoiding $N+1$ query loops across individual students.
- **Verification**: Verified via `django_assert_num_queries` in `test_reports.py::test_report_generation_query_count_scales_o1` (executing within 8 queries for a full roster).

### NFR-PERF-02: SQLite Concurrency Busy Timeout
- **Statement**: Under multi-threaded concurrent requests in development and testing environments, SQLite connections must tolerate write locks without crashing.
- **Verification**: Verified via `DATABASES['default']['OPTIONS']['timeout'] = 30` in `settings.py` and passing 5-worker concurrency stress test in `test_timetable.py`.

---

## 3. Reliability & Data Integrity Requirements

### NFR-REL-01: Offline Synchronization Idempotency
- **Statement**: Replaying offline attendance sync batches due to intermittent connectivity must never duplicate attendance records or double-count marks.
- **Verification**: Enforced by UUID `idempotency_key` unique constraints on offline sync batches in `apps.synchronization.models.SyncBatch`.

### NFR-REL-02: Immutable Audit Ledger Integrity
- **Statement**: Compliance audit logs recorded in `audit_auditentry` must be write-once, append-only records with no update or delete API endpoints exposed.
- **Verification**: Enforced via `AuditEntryViewSet` providing strictly `ReadOnlyModelViewSet` operations.
