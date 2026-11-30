# College Attendance Management System (AMS) — Architecture & Capability Inventory

> [!IMPORTANT]
> **Superseded:** For the authoritative system assessment, gap register, and completion roadmap, see [docs/roadmap/README.md](../roadmap/README.md) and [AMS_FINAL_DEFINITION_OF_DONE.md](../roadmap/AMS_FINAL_DEFINITION_OF_DONE.md).

**Document ID:** `AMS-DOC-QA-004`  
**Revision:** 1.0  
**Status:** Canonical System Architecture & Capability Audit  

---

## 1. System Architecture Overview

The College Attendance Management System (AMS) is architected as an institutional-grade, decoupled client-server web application designed for high-integrity attendance tracking, timetable scheduling, statutory threshold reporting, and offline-resilient classroom operations.

```mermaid
flowchart TD
    subgraph Client["Frontend Client (Browser / Mobile Tablet)"]
        UI["React 18 SPA (TypeScript + Tailwind CSS)"]
        Store["AppStore Context & State Slices"]
        IDB[("IndexedDB Local Offline Cache")]
        Worker["Background Sync Manager"]
        UI --> Store
        Store <--> IDB
        Store --> Worker
    end

    subgraph Gateway["Reverse Proxy & Edge Ingress"]
        Nginx["Nginx 1.25 Reverse Proxy (Port 80/443)"]
        StaticAssets["Static / Media Volumes"]
        Nginx --> StaticAssets
    end

    subgraph AppServer["Application Backend (Docker Container)"]
        Gunicorn["Gunicorn WSGI Daemon (3 Workers)"]
        Django["Django 5.2 Core API Engine"]
        DRF["Django REST Framework 3.15"]
        Services["Domain Service Layer (Statutory Calculation, Timetable, Auth)"]
        Gunicorn --> Django
        Django --> DRF
        DRF --> Services
    end

    subgraph DataLayer["Persistence & Infrastructure"]
        Postgres[("PostgreSQL 15 Staging/Prod Database")]
        SQLite[("SQLite Dev/Testing Database")]
        AuditLog[("Immutable AuditEntry Journal")]
        Outbox[("Notification Outbox")]
        SMTP["Resend / College Institutional SMTP"]
    end

    Client -->|HTTPS REST API / Offline Sync| Nginx
    Nginx -->|Reverse Proxy /api/ & /admin/| Gunicorn
    Services -->|ORM SQL Transactions| Postgres
    Services -.->|Development / Testing| SQLite
    Services -->|State Changes| AuditLog
    Services -->|Threshold Alerts| Outbox
    Outbox -->|Background Dispatch| SMTP
```

---

## 2. Capability Matrix

| Capability | Intended Behavior | Implementation Evidence | Test Evidence | Actual Status | Limitations |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **Passwordless Email OTP Auth** | 6-digit OTP delivery, 5-minute validity, single-use, 3-attempt brute-force lockout | `apps/accounts/services.py:generate_email_otp`, `verify_email_otp` | `tests/test_auth.py:test_otp_request_and_verify_success` | **VERIFIED IMPLEMENTED** | Relies on SMTP delivery; email delay impacts login speed. |
| **Token Session Management** | Invalidation on logout, token expiration cleaning command | `apps/accounts/models.py:UserToken`, `apps/accounts/management/commands/clean_expired_tokens.py` | `tests/test_auth.py:test_logout_revokes_token` | **VERIFIED IMPLEMENTED** | Bearer tokens stored in frontend `localStorage` (`SEC-01`). |
| **Role-Based Access Control** | Explicit separation: Admin, HOD, Faculty, Student across all endpoints | `apps/accounts/permissions.py`, custom queryset filtering in ViewSets | `tests/test_rbac.py:test_faculty_forbidden_from_hod_admin_endpoints` | **VERIFIED IMPLEMENTED** | Custom filters rely on DRF querysets; tested comprehensively. |
| **Timetable Scheduling & Clash Detection** | Prevention of room and faculty double-booking across academic slots | `apps/timetable/services.py:validate_slot_conflicts` | `tests/test_timetable.py:test_timetable_conflict_detection` | **VERIFIED IMPLEMENTED** | Conflict check is application-level; no DB exclusion constraint (`DATA-03`). |
| **Holiday & Blackout Date Exclusion** | Exclude institutional holidays from bulk semester session generation | `apps/timetable/management/commands/generate_semester_sessions.py` | `tests/test_timetable.py:test_generate_sessions_exclusion_file_with_comments_and_blank_lines` | **VERIFIED IMPLEMENTED** | Excluded dates must be provided via CSV or CLI arguments. |
| **Conservative Attendance Finalization** | Refusal to guess unmarked students; requires explicit mark for every enrolled student | `apps/attendance/services.py:finalize_roster_attendance` | `tests/test_attendance.py:test_conservative_finalization_refuses_to_guess_unrecorded` | **VERIFIED IMPLEMENTED** | Partial rosters must be saved as draft until all students marked. |
| **Statutory 75% Calculation** | Authoritative percentage calculation with division transfer historical retention | `apps/attendance/services.py:calculate_student_attendance` | `tests/test_calculation.py:test_calculation_exact_75_percent_threshold` | **VERIFIED IMPLEMENTED** | Division transfer relies on union of existing attendance records (`DATA-01`). |
| **Lab Batch Isolation** | Lab sessions scoped strictly to enrolled lab batches (B1, B2) without cross-contamination | `apps/attendance/services.py:calculate_student_attendance` | `tests/test_calculation.py:test_calculation_lab_batch_eligibility_isolation` | **VERIFIED IMPLEMENTED** | None. Fully verified. |
| **24-Hour Faculty Correction** | Auto-approval of corrections within 24 hours; mandatory HOD review beyond 24h | `apps/corrections/services.py:submit_correction_request`, `review_correction_request` | `tests/test_corrections.py:test_faculty_correction_within_24h_is_auto_applied` | **VERIFIED IMPLEMENTED** | Wall-clock 24 hours does not pause on weekends (`PROD-02`). |
| **Offline Attendance Marking** | Full offline marking with IndexedDB caching and automated replay on reconnect | `frontend/src/store/AppStore.tsx`, `apps/synchronization/services.py` | `tests/test_browser_acceptance.py:test_browser_indexeddb_offline_attendance_and_reload_survival` | **VERIFIED IMPLEMENTED** | Concurrent conflict returns 409 and requires manual review (`RELIAB-01`). |
| **Deficiency Notifications** | 7-day cooldown prevents notification spam; outbox pattern ensures reliability | `apps/notifications/services.py:evaluate_threshold_for_division` | `tests/test_notifications.py:test_notification_threshold_crossing_and_recovery` | **VERIFIED IMPLEMENTED** | Outbox requires external cron runner (`RELIAB-02`). |
| **Report Generation (PDF/DOCX/CSV)** | Monthly reports and deficiency CSV exports with formula injection sanitization | `apps/reports/services.py`, `apps/reports/views.py` | `tests/test_reports.py:test_pdf_report_generation`, `test_csv_formula_injection_sanitization` | **VERIFIED IMPLEMENTED** | Large college-wide PDF generation scales $O(1)$ query count via prefetching. |
| **Student CSV Bulk Upsert** | PRN-based upsert, validation of division and batch, error logging | `apps/students/services.py:import_students_from_csv` | `tests/test_students.py:test_student_csv_import_prn_duplicate_upsert` | **VERIFIED IMPLEMENTED** | Ingestion is synchronous inside transaction; lacks chunking (`DATA-02`). |
| **Academic Year Rollover** | Promotion of students to next semester, archiving of graduating batch | `apps/students/services.py:rollover_academic_year` | `tests/test_academics_rollover.py:test_rollover_success_and_graduate_archival` | **VERIFIED IMPLEMENTED** | Idempotent; dry-run mode fully tested. |
| **Disaster Recovery Backup** | CLI tool for SQLite / PostgreSQL backup creation with SHA-256 validation | `scripts/backup_ams.py` | `tests/test_backup_restore_command.py:test_backup_and_restore_sqlite_lifecycle` | **VERIFIED IMPLEMENTED** | Dedicated Linux runbook needed for operations staff (`DOC-02`). |
| **Codebase Intelligence & Shotgun** | AST indexer, Knowledge Graph, deterministic and heuristic change impact engine | `scripts/codebase/indexer.py`, `knowledge_graph.py`, `shotgun.py` | `tests/test_codebase_intelligence.py:test_shotgun_impact_statutory_calculation` | **VERIFIED IMPLEMENTED** | Heuristic labeling on dynamic ViewSets (`CBINT-01`). |
| **Student Self-Service Portal** | Read-only attendance metrics and deficiency alerts for students | `apps/accounts/views.py:CurrentUserView`, `apps/attendance/views.py:StudentAttendanceMetricView` | `tests/test_rbac.py:test_unauthenticated_access_denied` | **VERIFIED IMPLEMENTED** | Grievance / leave submission not implemented (`PROD-01`). |
| **Single Sign-On (Google/SAML)** | Institutional Google / Microsoft single-click login | Not implemented | None | **MISSING** | Passwordless email OTP serves as primary auth mechanism (`PROD-03`). |

---

## 3. Database Architecture & Key Invariants

The database schema encompasses 20 domain models across 10 specialized applications:

1. **`apps.accounts`:** `User`, `EmailOTP`, `UserToken`, `OTPRateLimit`
2. **`apps.academics`:** `Department`, `Program`, `AcademicYear`, `Semester`, `Division`, `Subject`
3. **`apps.students`:** `Student`, `StudentImportLog`
4. **`apps.faculty`:** `FacultyAssignment`
5. **`apps.rooms`:** `Room`
6. **`apps.timetable`:** `TimetableSlot`, `LectureSession`, `LectureTopic`
7. **`apps.attendance`:** `AttendanceSessionState`, `AttendanceRecord`
8. **`apps.corrections`:** `CorrectionRequest`
9. **`apps.notifications`:** `NotificationState`, `NotificationOutbox`
10. **`apps.synchronization`:** `SyncIdempotencyLog`
11. **`apps.audit`:** `AuditEntry`

### Key Architectural Invariants
* **`on_delete=PROTECT`** is strictly enforced on all academic structural models (`Division`, `Subject`, `Room`, `Student`, `LectureSession`, `AttendanceRecord`) to prevent cascading deletion of legal attendance records.
* **Unique Constraints:** Composite unique constraints protect against duplicate records:
  * `(session, student)` in `AttendanceRecord`
  * `(division, roll_number)` in `Student`
  * `(faculty, subject, division, academic_year)` in `FacultyAssignment`
  * `(program, academic_year, semester_number)` in `Semester`
  * `(semester, code)` in `Subject`
* **Audit Trail Immutability:** `AuditEntry` records all critical administrative events (attendance modifications, correction reviews, student rollovers) with actor ID, timestamp, client IP, old values, and new values.
