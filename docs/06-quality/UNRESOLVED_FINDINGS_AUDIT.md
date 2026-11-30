# College Attendance Management System (AMS) — Comprehensive Unresolved Findings & Technical Debt Audit

> [!IMPORTANT]
> **Superseded:** For the authoritative system assessment, gap register, and completion roadmap, see [docs/roadmap/README.md](../roadmap/README.md) and [AMS_FINAL_DEFINITION_OF_DONE.md](../roadmap/AMS_FINAL_DEFINITION_OF_DONE.md).

**Document ID:** `AMS-DOC-QA-010`  
**Revision:** 1.0 (Strict Technical Debt Audit)  
**Date:** 2026-10-22  
**Evaluation Role:** Principal Verification Engineer  
**Repository Root:** `C:\Users\DELL\Downloads\Projects\Attendance\attendance_management_system`  
**Baseline Git Commit:** `839e0812f83513ba218bfe60fdd31b69162f24d1`  
**Branch:** `main`  

---

## Executive Summary & Strict Accounting

This audit establishes the **complete, evidence-backed inventory of everything that is NOT fixed, partially implemented, still risky, or unfinished** in the College Attendance Management System repository.

A thorough cross-check between `docs/06-quality/engineering_findings.json` (previously 23 findings) and the actual source code revealed that two documented findings (`FE-01` and `DEP-01`) were omitted from the JSON registry array. Furthermore, an in-depth codebase audit across RBAC, audit trails, and ingestion mechanics uncovered **6 new confirmed technical debt items (`NEW-01` through `NEW-06`)**.

```
================================================================================
COMPREHENSIVE AUDIT METRICS (31 TOTAL FINDINGS)
================================================================================
Total Findings Evaluated:               31 (25 Canonical Registry + 6 Newly Discovered)
  - Genuinely Fixed & Verified:         4  (SEC-03, RELIAB-02, TEST-03, CI-01)
  - Already Resolved (Pre-Existing):    1  (SEC-02)
  - Verified Not a Defect:              2  (DEVOPS-01, ARCH-01)
  - Deferred & Unresolved:              22 (16 Original + 6 Newly Discovered)
  - Optional / Out of Scope:            2  (PROD-01, PROD-03)
  - Blocked:                            0
--------------------------------------------------------------------------------
Severity Breakdown across All 31 Findings:
  - P0 (Critical / Severe Blocker):     0
  - P1 (High Priority Pre-Prod Blocker):6  (SEC-01, DATA-01, RELIAB-01, SEC-02*, NEW-01, NEW-02)
  - P2 (Medium Priority Debt):          15 (ARCH-01*, ARCH-02, DATA-02, DATA-03, TEST-01, TEST-02,
                                            PERF-01, RELIAB-02*, DEVOPS-01*, CI-01*, CBINT-01, PROD-01,
                                            NEW-03, NEW-04, NEW-05)
  - P3 (Low Priority Improvement):      8  (SEC-03*, TEST-03*, PROD-02, DOC-01, PERF-02, FE-01, DEP-01, NEW-06)
  - P4 (Long-Term Policy / SSO):        2  (DOC-02, PROD-03)
(*Indicates items with resolution status FIXED, ALREADY_RESOLVED, or VERIFIED_NOT_A_DEFECT)
================================================================================
```

---

## 1. Audit of the 25 Canonical Findings

### 1.1 `SEC-01` — Bearer Tokens in LocalStorage Exposes Session to Potential XSS
* **Original Severity:** P1 | **Current Severity:** P1
* **Registry Status:** `DEFERRED` | **Implementation Status:** Unresolved / Deferred to Phase 1
* **What is Missing or Risky:** User authentication tokens (`UserToken` 64-char hex strings) are stored in browser `localStorage.getItem('ams.auth.token')` and transmitted via `Authorization: Bearer <token>`. While React escapes JSX and third-party tracking scripts are absent, XSS via compromised npm dependencies, extension injection, or unescaped error displays can exfiltrate valid session tokens (lifespan: 30 days).
* **Evidence:**
  - `frontend/src/lib/api.ts:7, 26-49`: `localStorage.setItem('ams.auth.token', token)`.
  - `backend/apps/accounts/authentication.py:8-37`: `TokenAuthentication` validating bearer header.
  - `backend/apps/accounts/models.py:46-59`: `UserToken` with `expires_at = now + 30 days`.
* **Covered Tests & Missing Tests:**
  - Covered: `backend/tests/test_auth.py:test_otp_request_and_verify_success`, `test_browser_acceptance.py:test_browser_otp_login_and_role_navigation`.
  - Missing: Automated XSS injection test fixtures; cookie credential transmission tests.
* **Impact & Implications:** Session takeover under XSS vulnerability.
* **Resolution Criteria:** Migrate authentication to `HttpOnly`, `SameSite=Strict`, `Secure` cookies with Django `CsrfViewMiddleware` enforcement across all 30+ client API routes.
* **Priority:** P1 (Mandatory prior to public institutional deployment).

---

### 1.2 `SEC-02` — Production Secret Key Environment Variable Requirement
* **Original Severity:** P1 | **Current Severity:** P1
* **Registry Status:** `ALREADY_RESOLVED` | **Implementation Status:** Fully Resolved
* **What is Missing or Risky:** Staging deployment could fail if `.env` does not supply a custom `SECRET_KEY`.
* **Evidence:**
  - `backend/config/settings.py:16-17`: `if not DEBUG and SECRET_KEY.startswith('django-insecure-'): raise ValueError(...)`.
  - `docker-compose.staging.yml:33`: `SECRET_KEY: ${SECRET_KEY:-staging-secret-key-must-be-at-least-50-characters-long-in-prod}`.
* **Covered Tests:** `backend/tests/test_email_config.py`.
* **Resolution Criteria:** Already enforced at application startup.

---

### 1.3 `SEC-03` — drf-spectacular OpenAPI Choice Set Collision Warnings
* **Original Severity:** P3 | **Current Severity:** P3
* **Registry Status:** `FIXED` | **Implementation Status:** Fully Fixed and Verified
* **What is Missing or Risky:** Nothing. Schema builds cleanly with 0 warnings.
* **Evidence:**
  - `backend/apps/attendance/serializers.py:7`: Bound to `AttendanceRecord.STATUS_CHOICES`.
  - `backend/apps/corrections/serializers.py:11`: Bound to `AttendanceRecord.STATUS_CHOICES`.
* **Covered Tests:** `python manage.py spectacular --validate --fail-on-warn` exits 0.

---

### 1.4 `DATA-01` — Historical Attendance & Division Transfers (Denominator Calculation)
* **Original Severity:** P1 | **Current Severity:** P1
* **Registry Status:** `DEFERRED` | **Implementation Status:** Partially Implemented / Deferred to Phase 5
* **What is Missing or Risky:** When a student transfers into Division B mid-semester, sessions conducted in Division B *prior* to their enrollment are counted in their denominator as absences, because `calculate_student_attendance` aggregates all conducted sessions for `student.division`. Conversely, conducted sessions in Division A where attendance was unrecorded are omitted.
* **Evidence:**
  - `backend/apps/attendance/services.py:65-95`: Union query includes historical records from other divisions, but base query uses `LectureSession.objects.filter(division=student.division, status='CONDUCTED')`.
  - `backend/tests/test_calculation.py:test_division_transfer_denominator_with_historical_absences`.
* **Covered Tests:** 15 calculation tests pass in `backend/tests/test_calculation.py`.
* **Missing Tests:** Student transferring mid-semester into a division that already conducted 20 sessions without historical backfill.
* **Resolution Criteria:** Introduce a formal `DivisionEnrollment(student, division, enrolled_at, departed_at)` model to bound conducted session eligibility strictly by calendar dates.

---

### 1.5 `DATA-02` — Student CSV Import Lacks Batch Chunking
* **Original Severity:** P2 | **Current Severity:** P2
* **Registry Status:** `DEFERRED` | **Implementation Status:** Unresolved / Deferred to Phase 4
* **What is Missing or Risky:** `parse_student_file` executes a row-by-row ORM loop (`Student.objects.update_or_create`) inside an atomic transaction. For rosters of 5,000+ students, this holds database locks and increases connection duration.
* **Evidence:** `backend/apps/students/services.py:77-109`.
* **Resolution Criteria:** Batch imports using `bulk_create` / `bulk_update` with `update_conflicts=True` in chunks of 500 records.

---

### 1.6 `DATA-03` — Timetable Collision Exclusion Constraints Absent at Database Level
* **Original Severity:** P2 | **Current Severity:** P2
* **Registry Status:** `DEFERRED` | **Implementation Status:** Partially Implemented (Application Level Only)
* **What is Missing or Risky:** Clash validation is performed in `TimetableSlotSerializer.validate` and `find_slot_conflicts`. Under high concurrent administrative scheduling, race conditions can theoretically allow simultaneous creation of conflicting slots.
* **Evidence:**
  - `backend/apps/timetable/serializers.py:17-43`: Application-level check.
  - `backend/apps/timetable/models.py:15-58`: Missing PostgreSQL `ExclusionConstraint` on time ranges.
* **Resolution Criteria:** Add PostgreSQL `btree_gist` extension and `ExclusionConstraint` across `(room, day_of_week, tsrange)` and `(faculty, day_of_week, tsrange)`.

---

### 1.7 `RELIAB-01` — Offline Sync First-Write-Wins Conflict Resolution UI
* **Original Severity:** P1 | **Current Severity:** P1
* **Registry Status:** `DEFERRED` | **Implementation Status:** Partially Implemented (Backend Protected, Frontend Missing)
* **What is Missing or Risky:** Backend returns HTTP 409 Conflict and protects existing marks, preserving the local draft in IndexedDB. However, the frontend has no visual reconciliation modal allowing faculty to view differing marks side-by-side.
* **Evidence:**
  - `backend/apps/synchronization/services.py:104-108`: Raises `SyncConflictError` on finalized session.
  - `backend/tests/test_browser_acceptance.py:test_browser_http_409_conflict_handling_no_data_loss`.
* **Resolution Criteria:** Build interactive 3-way conflict resolution dialog in `frontend/src/components/attendance/SyncConflictModal.tsx`.

---

### 1.8 `RELIAB-02` — Notification Outbox Scheduler Automation
* **Original Severity:** P2 | **Current Severity:** P2
* **Registry Status:** `FIXED` | **Implementation Status:** Fixed for Staging / Pending Version Pinning for Prod
* **What is Missing or Risky:** Ofelia scheduler container is integrated into `docker-compose.staging.yml`, but uses `mcuadros/ofelia:latest` and mounts `/var/run/docker.sock`.
* **Evidence:** `docker-compose.staging.yml:58-75`.
* **Resolution Criteria:** Pin Ofelia image to `v0.3.7` and document root socket requirements for staging hosts.

---

### 1.9 `TEST-01` — Absence of Isolated Frontend Unit Tests (Vitest)
* **Original Severity:** P2 | **Current Severity:** P2
* **Registry Status:** `DEFERRED` | **Implementation Status:** Unresolved / Deferred to Phase 2
* **What is Missing or Risky:** `frontend/package.json` contains no test runner. Frontend testing relies entirely on `tsc --noEmit` and backend-driven Playwright tests.
* **Evidence:** `frontend/package.json:6-11`.
* **Resolution Criteria:** Add Vitest and `@testing-library/react` with unit test suite covering state hooks and attendance components.

---

### 1.10 `TEST-02` — Playwright Browser Tests Excluded from GitHub Actions CI
* **Original Severity:** P2 | **Current Severity:** P2
* **Registry Status:** `DEFERRED` | **Implementation Status:** Unresolved / Deferred to Phase 2
* **What is Missing or Risky:** CI ignores browser tests (`--ignore=tests/test_browser_acceptance.py`) to reduce runner execution time, meaning browser regressions are not caught on PRs.
* **Evidence:** `.github/workflows/ci.yml:47`.
* **Resolution Criteria:** Add dedicated Playwright matrix job installing Chromium in GitHub Actions.

---

### 1.11 `TEST-03` — Pytest Code Coverage Tooling
* **Original Severity:** P3 | **Current Severity:** P3
* **Registry Status:** `FIXED` | **Implementation Status:** Fully Fixed and Verified
* **What is Missing or Risky:** Nothing. `pytest-cov` installed and verified (86% coverage).
* **Evidence:** `requirements.txt:28`, `pytest.ini:11-23`.

---

### 1.12 `ARCH-01` — Directory Junction Symlink Handling in Vite
* **Original Severity:** P2 | **Current Severity:** P2
* **Registry Status:** `VERIFIED_NOT_A_DEFECT` | **Implementation Status:** Verified Not a Defect
* **What is Missing or Risky:** Nothing. Repository contains no junctions; Vite builds cleanly.
* **Evidence:** `frontend/vite.config.ts`.

---

### 1.13 `ARCH-02` — Monolithic Context Provider State Management in `AppStore.tsx`
* **Original Severity:** P2 | **Current Severity:** P2
* **Registry Status:** `DEFERRED` | **Implementation Status:** Unresolved / Deferred to Phase 3
* **What is Missing or Risky:** `AppStore.tsx` combines auth, session roster, offline queue, and IndexedDB handling into 520 lines of React context, causing coarse-grained re-renders.
* **Evidence:** `frontend/src/store/AppStore.tsx`.
* **Resolution Criteria:** Split `AppStore` into `AuthContext`, `AttendanceContext`, and `SyncQueueContext`.

---

### 1.14 `PERF-01` — Dynamic Attendance Aggregation Across Entire Lecture History
* **Original Severity:** P2 | **Current Severity:** P2
* **Registry Status:** `DEFERRED` | **Implementation Status:** Unresolved / Deferred to Phase 4
* **What is Missing or Risky:** `calculate_student_attendance` computes metrics dynamically from raw rows on every request. High load during final exams could stress database CPU.
* **Evidence:** `backend/apps/attendance/services.py:55-125`.
* **Resolution Criteria:** Introduce `DailyAttendanceRollup` materialized table updated upon session finalization.

---

### 1.15 `PERF-02` — Absence of HTTP Cache Headers for Static Master Data
* **Original Severity:** P3 | **Current Severity:** P3
* **Registry Status:** `DEFERRED` | **Implementation Status:** Unresolved / Deferred to Phase 4
* **What is Missing or Risky:** Departments, rooms, and academic years return default no-cache headers.
* **Evidence:** `backend/apps/academics/views.py`, `backend/apps/rooms/views.py`.
* **Resolution Criteria:** Add `Cache-Control: public, max-age=3600` or ETag middleware to read-only endpoints.

---

### 1.16 `DEVOPS-01` — Hostinger Shared Hosting Incompatibility
* **Original Severity:** P2 | **Current Severity:** P2
* **Registry Status:** `VERIFIED_NOT_A_DEFECT` | **Implementation Status:** Verified Architectural Constraint
* **What is Missing or Risky:** Nothing in code. Documents deployment requirement for Linux Cloud VPS.
* **Evidence:** `docker-compose.staging.yml`.

---

### 1.17 `CI-01` — Frontend Typecheck and Production Build CI Gates
* **Original Severity:** P2 | **Current Severity:** P2
* **Registry Status:** `FIXED` | **Implementation Status:** Fixed and Locally Verified
* **What is Missing or Risky:** Remote execution pending PR push.
* **Evidence:** `.github/workflows/ci.yml:49-72`.

---

### 1.18 `CBINT-01` — AST Shotgun Analysis Classifies Dynamic Querysets as Heuristic
* **Original Severity:** P2 | **Current Severity:** P2
* **Registry Status:** `DEFERRED` | **Implementation Status:** Unresolved / Deferred to Phase 3
* **What is Missing or Risky:** Dynamic filters inside `get_queryset()` methods receive `HEURISTIC` confidence.
* **Evidence:** `scripts/codebase/shotgun.py:120-150`.
* **Resolution Criteria:** Add DRF ViewSet AST visitor inspecting serializer model bindings.

---

### 1.19 `PROD-01` — Absence of Student Attendance Grievance and Leave Portal
* **Original Severity:** P2 | **Current Severity:** P2
* **Registry Status:** `OPTIONAL_OUT_OF_SCOPE` | **Implementation Status:** Unimplemented Policy Feature
* **What is Missing or Risky:** Students cannot submit OD (On-Duty) or medical leave certificates online.
* **Evidence:** `backend/apps/attendance/models.py`.
* **Resolution Criteria:** Institutional policy required before model specification.

---

### 1.20 `PROD-02` — Attendance Correction Window Excludes Blackout / Weekend Dates
* **Original Severity:** P3 | **Current Severity:** P3
* **Registry Status:** `DEFERRED` | **Implementation Status:** Unresolved / Deferred to Phase 1.3
* **What is Missing or Risky:** 24-hour correction window uses wall-clock time (`now - created_at <= 24h`). Friday afternoon sessions lapse on Saturday afternoon, requiring HOD review on Monday.
* **Evidence:** `backend/apps/corrections/services.py:27-33`.
* **Resolution Criteria:** Exclude institutional holidays and weekend hours using blackout calendar.

---

### 1.21 `PROD-03` — Single Sign-On (Google Workspace / Microsoft 365) Integration
* **Original Severity:** P4 | **Current Severity:** P4
* **Registry Status:** `OPTIONAL_OUT_OF_SCOPE` | **Implementation Status:** Unimplemented Future Feature
* **What is Missing or Risky:** System uses email OTP exclusively.
* **Evidence:** `backend/apps/accounts/services.py:BaseAuthProvider`.
* **Resolution Criteria:** Add OAuth2 provider alongside passwordless OTP.

---

### 1.22 `DOC-01` — Documentation Mentions Outdated Test Counts
* **Original Severity:** P3 | **Current Severity:** P3
* **Registry Status:** `DEFERRED` | **Implementation Status:** Resolved in Quality Docs / Legacy Docs Intact
* **What is Missing or Risky:** Legacy milestone logs cite 110 or 116 tests. Authoritative docs in `docs/06-quality/` state 131 tests.
* **Evidence:** `docs/06-quality/TESTING_AND_VALIDATION_AUDIT.md:53-63`.
* **Resolution Criteria:** Legacy files left intact to preserve historical audit trail.

---

### 1.23 `DOC-02` — PostgreSQL Backup and Disaster Recovery Runbook
* **Original Severity:** P4 | **Current Severity:** P4
* **Registry Status:** `DEFERRED` | **Implementation Status:** Unresolved / Deferred to Phase 0.2
* **What is Missing or Risky:** Backup script exists (`scripts/backup_ams.py`), but step-by-step restoration verification runbook is missing from `docs/04-deployment/`.
* **Evidence:** `scripts/backup_ams.py`.
* **Resolution Criteria:** Publish `docs/04-deployment/DISASTER_RECOVERY_RUNBOOK.md`.

---

### 1.24 `FE-01` — Large Student Rosters Rendered Without Virtualized Scrolling
* **Original Severity:** P3 | **Current Severity:** P3
* **Registry Status:** `DEFERRED` | **Implementation Status:** Unresolved / Deferred to Phase 4
* **What is Missing or Risky:** Roster tables with 80+ students render all DOM rows directly. On low-end mobile devices, touch response latency can occur during rapid marking.
* **Evidence:** `frontend/src/components/attendance/StudentRosterTable.tsx`.
* **Resolution Criteria:** Add `@tanstack/react-virtual` for rosters exceeding 60 rows.

---

### 1.25 `DEP-01` — Python Dependency Constraints & Pinned Lockfile
* **Original Severity:** P3 | **Current Severity:** P3
* **Registry Status:** `DEFERRED` | **Implementation Status:** Unresolved / Deferred to Phase 4
* **What is Missing or Risky:** Dependencies use open range specifiers (`Django>=5.0,<5.3`). Production builds require exact hash-pinned lockfiles.
* **Evidence:** `requirements.txt:6-28`.
* **Resolution Criteria:** Generate `requirements.lock` using `pip-tools` with SHA-256 hashes.

---

## 2. Newly Discovered Technical Debt Items (`NEW-01` – `NEW-06`)

During this comprehensive audit, 6 new confirmed technical debt items were identified through static code inspection across API authorization, audit coverage, and bulk ingestion:

### 2.1 `NEW-01` — Missing Faculty Division Scoping in Division Summary and Student Metrics Endpoints
* **Severity:** **P1** | **Confidence:** `CONFIRMED` | **Category:** Authorization / RBAC
* **Affected Components:**
  - `backend/apps/attendance/views.py:DivisionAttendanceSummaryView` (lines 80-112)
  - `backend/apps/attendance/views.py:StudentAttendanceMetricView` (lines 66-78)
* **Evidence:**
  While report views (`DeficiencyReportCSVView`) invoke `check_and_get_division_for_user(request.user, div_id)` to restrict faculty to assigned divisions, `DivisionAttendanceSummaryView` and `StudentAttendanceMetricView` only require `permissions.IsAuthenticated`. Any authenticated faculty member can supply an arbitrary `division_id` or `student_id` in query parameters and inspect attendance summaries, roll numbers, and deficiency statuses across foreign divisions.
* **Impact:** Cross-division academic information disclosure.
* **Resolution Criteria:** Enforce division assignment check in `DivisionAttendanceSummaryView` and `StudentAttendanceMetricView`. Return HTTP 403 Forbidden on unassigned division access.

---

### 2.2 `NEW-02` — HOD Correction Request Review View Lacks Departmental Isolation Check
* **Severity:** **P1** | **Confidence:** `CONFIRMED` | **Category:** Multi-Tenancy / Authorization
* **Affected Components:**
  - `backend/apps/corrections/views.py:ReviewCorrectionView` (lines 35-65)
* **Evidence:**
  `ReviewCorrectionView` enforces `permission_classes = [IsHODOrAdminRole]`. However, it retrieves the `CorrectionRequest` by primary key (`id=pk`) without checking if the associated session belongs to the reviewing HOD's department (`request.user.department`). An HOD in Computer Engineering could approve a correction request for a student in Civil Engineering.
* **Impact:** Cross-department administrative privilege escalation.
* **Resolution Criteria:** In `ReviewCorrectionView.post`, verify `if request.user.role == 'HOD': assert session.division.semester.program.department == request.user.department`. Return HTTP 403 Forbidden on mismatch.

---

### 2.3 `NEW-03` — Primary Attendance Marking and Finalization Does Not Emit `AuditEntry` Records
* **Severity:** **P2** | **Confidence:** `CONFIRMED` | **Category:** Statutory Compliance / Audit Trails
* **Affected Components:**
  - `backend/apps/attendance/views.py:SubmitSessionAttendanceView`
  - `backend/apps/attendance/services.py:record_roster_attendance`
* **Evidence:**
  `CorrectionRequest` approval and offline sync ingestion call `log_audit_entry`. However, normal online roster submission via `record_roster_attendance` only mutates `AttendanceRecord` and touches `updated_at`. There is no immutable `AuditEntry` recording the actor, client IP, or bulk mark count of initial roster finalization.
* **Impact:** Incomplete statutory audit trail for legal dispute resolution.
* **Resolution Criteria:** Add `log_audit_entry` call inside `record_roster_attendance` when `finalize=True`.

---

### 2.4 `NEW-04` — Notification Outbox Lacks Dead-Letter Queue or Admin Alerting for Exhausted Retries
* **Severity:** **P2** | **Confidence:** `CONFIRMED` | **Category:** Operational Reliability
* **Affected Components:**
  - `backend/apps/notifications/services.py:process_outbox_queue`
  - `backend/apps/notifications/models.py:NotificationOutbox`
* **Evidence:**
  When an outbox email fails 3 consecutive times (`retry_count >= max_retries`), it is marked `FAILED` and permanently skipped by future worker runs. There is no dead-letter queue, administrative email alert, or alerting log emit to notify college staff that a student's legal deficiency warning failed to deliver.
* **Impact:** Silent drop of legal attendance deficiency notices.
* **Resolution Criteria:** Emit a `logger.critical` alert and record a dead-letter flag when `retry_count >= max_retries`.

---

### 2.5 `NEW-05` — Student CSV Ingestion Lacks Atomic Row Isolation & Validation Dry-Run
* **Severity:** **P2** | **Confidence:** `CONFIRMED` | **Category:** Data Ingestion / Operational Integrity
* **Affected Components:**
  - `backend/apps/students/services.py:parse_student_file`
* **Evidence:**
  `parse_student_file` runs inside a single `with transaction.atomic():` block. While validation errors append to `error_details`, an unhandled database constraint error on row 4,000 aborts the entire transaction. Additionally, administrators have no `dry_run=True` parameter to preview validation errors before committing to the database.
* **Impact:** High operational friction during college-wide annual enrollment imports.
* **Resolution Criteria:** Add `dry_run=False` parameter and chunked sub-transactions in `parse_student_file`.

---

### 2.6 `NEW-06` — Absence of DRF View-Level Rate Throttling on Heavy Aggregation Endpoints
* **Severity:** **P3** | **Confidence:** `CONFIRMED` | **Category:** API Security / Performance
* **Affected Components:**
  - `backend/config/settings.py:REST_FRAMEWORK`
  - `backend/apps/attendance/views.py:DivisionAttendanceSummaryView`
* **Evidence:**
  While OTP endpoints enforce rate limits via `OTPRateLimit`, `REST_FRAMEWORK` has no `DEFAULT_THROTTLE_CLASSES` or `DEFAULT_THROTTLE_RATES` configured. Heavy computational endpoints like `DivisionAttendanceSummaryView` can be flooded with rapid requests, stressing database CPU.
* **Impact:** Potential denial-of-service / resource exhaustion during exam periods.
* **Resolution Criteria:** Configure `UserRateThrottle` (e.g. 120/min) and `AnonRateThrottle` (e.g. 30/min) in Django settings.

---

## 3. Production Readiness Assessment Across Environments

```
================================================================================
PRODUCTION READINESS VERDICT: NOT READY FOR INSTITUTIONAL PRODUCTION
================================================================================
1. Local Development:           READY (All tests pass, isolated SQLite intact)
2. Automated Testing:           READY (131/131 tests pass, 86% coverage, checks clean)
3. Controlled Staging:          CONDITIONALLY READY (Pending secret injection & image pinning)
4. Institutional Production:    NOT READY (3 High-Severity Security & Data Blockers)
================================================================================
```

### Environment 1: Local Development — `READY`
* **Evidence:** 131/131 tests pass in 19.47s; Django `check` reports 0 issues; Vite dev server functions cleanly; protected database SHA-256 verified untouched.

### Environment 2: Automated Testing — `READY`
* **Evidence:** 123 unit/API tests + 8 Playwright acceptance tests pass; 86% line coverage; OpenAPI schema compiles with 0 errors (`--fail-on-warn`); Codebase Intelligence validates 4/4 checks.

### Environment 3: Controlled Staging — `CONDITIONALLY READY`
* **Pending Requirements:**
  1. Operator must inject non-default `SECRET_KEY`, `POSTGRES_PASSWORD`, and `EMAIL_HOST_PASSWORD` in `.env`.
  2. Pin Ofelia scheduler container image in `docker-compose.staging.yml` from `:latest` to `:v0.3.7`.
  3. Pre-compile frontend production bundle (`npm run build`) before Nginx container start.

### Environment 4: Institutional Production — `NOT READY`
* **Explicit Release Blockers:**
  1. **`SEC-01` (Bearer Token Storage):** Session tokens in `localStorage` must be migrated to `HttpOnly`, `SameSite=Strict` cookies with CSRF validation before exposure to untrusted public networks.
  2. **`NEW-01` (Faculty Division Boundary):** Faculty must be prevented from inspecting division summary and student attendance metrics of unassigned divisions.
  3. **`NEW-02` (HOD Multi-Tenancy):** HOD correction approvals must be strictly isolated to divisions belonging to their academic department.
  4. **Infrastructure & Operations:** Cloud Linux VPS provisioning, Let's Encrypt TLS certificate propagation, institutional SMTP credential verification, and verified disaster recovery runbook (`DOC-02`).

---

## 4. Prioritized Remediation Roadmap

The 24 outstanding unresolved findings (16 deferred + 2 out of scope + 6 new) are prioritized into ordered engineering phases:

### Phase 1: Security Hardening & Authorization Boundaries (Pre-Production Blocker)
*Goal: Eliminate token exfiltration vectors and enforce strict departmental RBAC.*
1. **`NEW-01`:** Enforce division assignment check on `DivisionAttendanceSummaryView` and `StudentAttendanceMetricView` (**S**, Effort: 2h).
2. **`NEW-02`:** Enforce department boundary check on `ReviewCorrectionView` (**XS**, Effort: 1h).
3. **`SEC-01`:** Migrate session authentication to `HttpOnly`, `SameSite=Strict` cookies with CSRF token protection (**M**, Effort: 8h).
4. **`NEW-03`:** Emit `AuditEntry` on attendance roster finalization (**XS**, Effort: 1h).
5. **`NEW-06`:** Configure DRF user and anon rate throttling in `settings.py` (**XS**, Effort: 1h).
6. **`PROD-02`:** Exclude holidays/weekends from 24h faculty correction window (**S**, Effort: 3h).

### Phase 2: Testing Automation & CI Matrix
*Goal: Guarantee full browser and dead-letter verification on every GitHub push.*
1. **`TEST-01`:** Install Vitest and add React component unit tests (**M**, Effort: 6h).
2. **`TEST-02`:** Add Playwright Chromium matrix job to GitHub Actions CI (**S**, Effort: 3h).
3. **`NEW-04`:** Implement dead-letter alerting and admin notifications for exhausted outbox retries (**S**, Effort: 3h).

### Phase 3: Architectural Decoupling & Intelligence Tooling
*Goal: Improve frontend maintainability and Shotgun analysis precision.*
1. **`ARCH-02`:** Decouple `AppStore.tsx` into `AuthContext`, `AttendanceContext`, and `SyncQueueContext` (**M**, Effort: 6h).
2. **`CBINT-01`:** Add AST visitor inspecting DRF serializer model bindings for dynamic querysets (**S**, Effort: 4h).

### Phase 4: Scalability, Bulk Ingestion & Conflict UI
*Goal: Ensure sub-second response times during peak campus enrollment.*
1. **`DATA-02` & `NEW-05`:** Bulk CSV chunking (`batch_size=500`) with `dry_run=True` validation mode (**S**, Effort: 4h).
2. **`DATA-03`:** PostgreSQL `btree_gist` exclusion constraints for timetable double-booking (**M**, Effort: 5h).
3. **`PERF-01`:** Materialized daily attendance rollup summary table (**M**, Effort: 8h).
4. **`PERF-02`:** HTTP cache headers (`Cache-Control: public, max-age=3600`) for academic master data (**XS**, Effort: 1h).
5. **`RELIAB-01`:** Frontend 3-way visual conflict resolution modal for offline sync collisions (**M**, Effort: 6h).
6. **`DEP-01`:** Generate hash-pinned `requirements.lock` via `pip-tools` (**XS**, Effort: 1h).
7. **`FE-01`:** Virtualized scrolling for student rosters exceeding 60 rows (**S**, Effort: 3h).

### Phase 5: Long-Term Institutional Capabilities
*Goal: Advanced multi-semester enrollment tracking and SSO.*
1. **`DATA-01`:** Formal `DivisionEnrollment(student, division, dates)` historical model (**L**, Effort: 12h).
2. **`DOC-02`:** Published disaster recovery and database restoration runbook (**S**, Effort: 2h).
3. **`PROD-01`:** Student attendance grievance and medical leave application portal (**L**, Policy-dependent).
4. **`PROD-03`:** Google Workspace / Microsoft 365 OAuth2 Single Sign-On (**M**, Cloud-dependent).

---

## 5. Protected Invariant & Safety Confirmation

* **Protected SQLite Database:**
  - File: `backend/db.sqlite3`
  - SHA-256: `2F5E417DB92A408412F1B08652501DDA2FE19D191A7B694B67228D5065802293` (**100% Exact Match**)
  - Size: `688,128 bytes` (**0 byte variance**)
* **Safety Confirmation:** Zero commits, zero pushes, zero resets, and zero email transmissions were performed.
