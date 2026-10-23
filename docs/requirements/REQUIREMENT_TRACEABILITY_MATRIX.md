# Requirement Traceability Matrix (RTM)

**System:** College Attendance Management System (AMS)
**Institution:** Government College of Engineering, Kolhapur
**Version:** 1.0.0
**Status:** `Verified`
**Date:** October 2026

---

## 1. Traceability Mapping Table

| Requirement ID | Requirement Summary | Architectural Module | Frontend Route / Component | Primary DRF Endpoint | Test Verification ID |
|---|---|---|---|---|---|
| `FR-AUTH-001` | Passwordless Email OTP | `apps.accounts` | `/#/login` (`Login.tsx`) | `POST /api/v1/auth/otp/request/` | `test_auth.py::test_otp_request_and_verify` |
| `FR-AUTH-002` | 5-Minute OTP Expiry | `apps.accounts` | `/#/login` (`Login.tsx`) | `POST /api/v1/auth/otp/verify/` | `test_auth.py::test_expired_otp_fails` |
| `FR-AUTH-005` | RBAC Isolation | `apps.accounts` | `/#/access-denied` (`AccessDenied.tsx`) | Enforced on all `/api/v1/*` | `test_rbac.py` + Playwright 403 test |
| `FR-TIME-001` | 3-Way Clash Prevention | `apps.timetable` | `/#/admin/timetable` (`TimetableSetup.tsx`)| `POST /api/v1/timetable/slots/` | `test_timetable.py::test_create_session_clash` |
| `FR-TIME-002` | Concurrency Advisory Lock | `apps.timetable` | Background Serialization | `lock_session_schedule()` | `test_timetable.py::test_concurrent_cross_connection_advisory_locks_stress_test` |
| `FR-ATT-001` | Rapid Cockpit Modes | `apps.attendance` | `/#/faculty/session/:id` (`MarkAttendance.tsx`)| `POST /api/v1/attendance/sessions/{id}/submit/` | `test_playwright_e2e_verification.py` (Test 2) |
| `FR-ATT-002` | Unsaved Navigation Guard | `apps.attendance` | `/#/faculty/session/:id` (`MarkAttendance.tsx`)| Client-side IndexedDB | `attendance_draft_and_guards.test.tsx` (6/6 pass) |
| `FR-ATT-005` | PRN Privacy Masking | `apps.students` | `MarkAttendance.tsx` | `GET /api/v1/attendance/sessions/{id}/roster/` | Component test & Playwright screenshot |
| `FR-CORR-001` | 24h Hybrid Self-Correction| `apps.corrections`| `/#/faculty/corrections` (`Corrections.tsx`)| `POST /api/v1/corrections/request/` | `test_corrections.py::test_auto_approve_within_24_hours` |
| `FR-CORR-002` | HOD Statutory Review | `apps.corrections`| `/#/hod/approvals` (`Approvals.tsx`)| `POST /api/v1/corrections/requests/{id}/review/` | `test_corrections.py::test_hod_approval_workflow` |
| `FR-REP-001` | Statutory 75% Threshold | `apps.attendance` | `/#/hod` (`Dashboard.tsx`)| `GET /api/v1/attendance/divisions/{id}/summary/` | `test_calculation.py` (16 tests) |
| `FR-REP-003` | Streaming CSV Sanitized | `apps.reports` | `/#/hod/reports` (`Reports.tsx`)| `GET /api/v1/reports/monthly/csv/` | `test_reports.py::test_csv_formula_injection_sanitization` |
| `FR-REP-004` | Pixel-Perfect A4 PDF | `apps.reports` | `/#/hod/reports` (`Reports.tsx`)| `GET /api/v1/reports/monthly/pdf/` | `test_reports.py::test_pdf_report_generation` |
| `FR-REP-005` | Formal Word DOCX Export | `apps.reports` | `/#/hod/reports` (`Reports.tsx`)| `GET /api/v1/reports/monthly/docx/` | `test_reports.py::test_docx_report_generation` |
| `FR-STUD-001` | Bulk Excel/CSV Import | `apps.students` | `/#/admin/students` (`Students.tsx`)| `POST /api/v1/students/import/` | `test_students.py::test_bulk_import_csv` |
