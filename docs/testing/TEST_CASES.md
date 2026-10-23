# Test Cases Specification

**System:** College Attendance Management System (AMS)
**Status:** `Verified`

---

## 1. Key Automated Test Suites

| Suite ID | File Location | Test Focus | Key Test Cases | Pass Count |
|---|---|---|---|---|
| `TC-AUTH` | `backend/tests/test_auth.py` | OTP lifecycle, expiry, lockout, rate-limiting | `test_otp_request_and_verify`, `test_expired_otp_fails`, `test_max_failed_attempts_lockout` | 15 / 15 |
| `TC-CALC` | `backend/tests/test_calculation.py` | 75% threshold, union queries across divisions | `test_student_attendance_percentage_compliant`, `test_student_below_75_is_defaulter` | 16 / 16 |
| `TC-TIME` | `backend/tests/test_timetable.py` | 3-way clash engine, advisory lock stress test | `test_create_session_clash`, `test_concurrent_cross_connection_advisory_locks_stress_test`, `test_lecture_session_serializer_lifecycle_state_resolution` | 26 / 26 |
| `TC-CORR` | `backend/tests/test_corrections.py` | 24h hybrid auto-approval & HOD review | `test_auto_approve_within_24_hours`, `test_hod_approval_workflow`, `test_correction_request_serializer_includes_session_and_student_prn` | 8 / 8 |
| `TC-SYNC` | `backend/tests/test_offline_sync.py` | Idempotent UUID batches, HTTP 409 conflict | `test_idempotent_offline_sync`, `test_conflict_handling_returns_409` | 11 / 11 |
| `TC-REP` | `backend/tests/test_reports.py` | PDF, DOCX, CSV streaming, formula sanitization | `test_pdf_report_generation`, `test_docx_report_generation`, `test_csv_formula_injection_sanitization` | 7 / 7 |
| `TC-E2E` | `backend/tests/test_playwright_e2e_verification.py`| Real browser workflows across all 14 routes | `test_e2e_authentication_flow_and_viewports`, `test_e2e_faculty_workflows_and_modals`, `test_e2e_hod_workflows_and_modals`, `test_e2e_admin_workflows_and_modals`, `test_e2e_rbac_negative_and_recovery_screens` | 5 / 5 |
| `TC-GUARD`| `frontend/src/test/attendance_draft_and_guards.test.tsx`| Unsaved navigation guard modal, IndexedDB await | `1 & 2: saveDraft awaits persistence`, `9: Stay & Keep Marking vs Discard & Leave`, `10 & 11: popstate event listener` | 6 / 6 |
