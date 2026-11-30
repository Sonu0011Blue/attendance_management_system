# College Attendance Management System (AMS) — Engineering Findings Register

> [!IMPORTANT]
> **Superseded:** For the authoritative system assessment, gap register, and completion roadmap, see [docs/roadmap/README.md](../roadmap/README.md) and [AMS_FINAL_DEFINITION_OF_DONE.md](../roadmap/AMS_FINAL_DEFINITION_OF_DONE.md).

**Document ID:** `AMS-DOC-QA-002`  
**Revision:** 1.0 (Post-Baseline Milestone Audit)  
**Status:** Approved Audit Report  
**Target Architecture:** Django 5.2 / React 18 / PostgreSQL 15 / Docker Staging  

---

## Table of Contents

1. [Functional Correctness & Business Logic](#1-functional-correctness--business-logic)
2. [Architecture & Software Design](#2-architecture--software-design)
3. [Security & Application Privacy](#3-security--application-privacy)
4. [Database Design & Referential Integrity](#4-database-design--referential-integrity)
5. [Testing Quality & Test Coverage](#5-testing-quality--test-coverage)
6. [Frontend Quality & User Experience](#6-frontend-quality--user-experience)
7. [Performance & Scalability](#7-performance--scalability)
8. [Reliability & Failure Recovery](#8-reliability--failure-recovery)
9. [Deployment, DevOps & CI/CD](#9-deployment-devops--cicd)
10. [Dependencies & Technical Debt](#10-dependencies--technical-debt)
11. [Documentation & Developer Workflow](#11-documentation--developer-workflow)
12. [Codebase Intelligence System](#12-codebase-intelligence-system)
13. [Product Capabilities & Strategic Roadmap](#13-product-capabilities--strategic-roadmap)

---

## Severity & Confidence Definitions

* **P0 — Critical:** Immediate risk of data loss, complete service outage, severe security breach, or corruption of legal/statutory records.
* **P1 — High:** Significant vulnerability, data inconsistency under concurrent operations, or production deployment blocker.
* **P2 — Medium:** Non-critical quality defect, architectural coupling, lack of test automation, or UX inconsistency.
* **P3 — Low:** Minor code cleanliness issue, non-blocking cosmetic defect, or documentation gap.
* **P4 — Optional / Future:** Long-term enhancement, non-urgent refactoring, or institutional policy nice-to-have.

---

## 1. Functional Correctness & Business Logic

### `DATA-01` — Lack of Explicit DivisionEnrollmentHistory Table for Academic Division Transfers
* **Category:** Database Design / Functional Correctness
* **Severity:** **P1**
* **Confidence:** `CONFIRMED`
* **Affected Components:**
  * `backend/apps/students/models.py:Student` (line 15-45)
  * `backend/apps/attendance/services.py:calculate_student_attendance` (line 62-115)
* **Evidence:**
  When a student transfers between divisions (e.g. Division A $\rightarrow$ Division B), the current model directly overwrites `student.division`. To prevent discarding prior attendance, `calculate_student_attendance` runs a union query:
  ```python
  recorded_historical = LectureSession.objects.filter(
      attendance_records__student=student,
      status='CONDUCTED'
  ).exclude(division=student.division)
  ```
  While this retains all sessions where the student was explicitly marked, it cannot account for historical conducted sessions during the student's prior enrollment period where attendance was not taken or where the student had an unrecorded absence before transfer.
* **Impact:** Potential marginal variance in the statutory attendance percentage denominator for students transferring late in the term.
* **Remediation:** Introduce a formal `DivisionEnrollment(student, division, academic_year, enrolled_at, departed_at)` model to provide exact calendar-bounded denominator calculation.
* **Regression Test:** Add multi-semester transfer tests in `tests/test_calculation.py`.
* **Effort:** M | **Dependencies:** Requires database migration and recalculation service update.

---

### `PROD-02` — Attendance Correction Window Does Not Exclude Institutional Holidays or Weekends
* **Category:** Business Logic / Faculty Workflow
* **Severity:** **P3**
* **Confidence:** `STRONGLY INDICATED`
* **Affected Components:**
  * `backend/apps/corrections/services.py:submit_correction_request` (line 35-50)
  * `backend/config/settings.py:170` (`FACULTY_CORRECTION_WINDOW_HOURS = 24`)
* **Evidence:**
  The 24-hour auto-approval window uses wall-clock time (`now - session.session_date <= timedelta(hours=24)`). For a Friday afternoon lecture, the window lapses on Saturday afternoon, requiring faculty to obtain formal HOD sign-off on Monday morning.
* **Impact:** Administrative friction for faculty requesting routine corrections following weekend sessions or public holidays.
* **Remediation:** Calculate the 24-hour window using institutional working hours or exclude configured timetable blackout dates.
* **Effort:** S | **Dependencies:** Timetable blackout calendar integration.

---

## 2. Architecture & Software Design

### `ARCH-01` — Directory Junction Symlink Resolution in Vite Build Process
* **Category:** Architecture & Build Tooling
* **Severity:** **P2**
* **Confidence:** `CONFIRMED`
* **Affected Components:**
  * `frontend/vite.config.ts`
  * Frontend directory junction mapping
* **Evidence:**
  When executing `npm run build` from inside a Windows directory junction (`C:\Users\DELL\Downloads\Projects\Attendance\attendance_management_system\frontend`), Vite resolves to the real canonical path (`C:\Users\DELL\Downloads\Projects\Attendance\...`), causing Rollup chunk emission path calculation errors unless executed from the real path.
* **Impact:** Local developer build failure when invoking npm scripts from the junction path.
* **Remediation:** Configure `resolve.preserveSymlinks: true` in `vite.config.ts`.
* **Effort:** XS | **Dependencies:** None.

---

### `ARCH-02` — Monolithic Context Provider State Management in `AppStore.tsx`
* **Category:** Frontend Architecture
* **Severity:** **P2**
* **Confidence:** `STRONGLY INDICATED`
* **Affected Components:**
  * `frontend/src/store/AppStore.tsx` (520 lines)
* **Evidence:**
  `AppStore.tsx` combines authentication tokens, role permissions, offline sync queue monitoring, IndexedDB reads/writes, timetable session lookups, and roster state in one monolithic React context provider.
* **Impact:** Coarse-grained re-renders across unaffected child components; elevated testing complexity for isolated UI workflows.
* **Remediation:** Split `AppStore` into three focused slices: `AuthContext`, `AttendanceContext`, and `SyncQueueContext` (or adopt Zustand).
* **Effort:** M | **Dependencies:** Regression testing of all frontend pages.

---

## 3. Security & Application Privacy

### `SEC-01` — LocalStorage Bearer Token Storage Exposes Session to Potential XSS Exfiltration
* **Category:** Security & Session Management
* **Severity:** **P1**
* **Confidence:** `CONFIRMED`
* **Affected Components:**
  * `frontend/src/lib/api.ts` (lines 14-28)
  * `frontend/src/store/AppStore.tsx`
  * `backend/apps/accounts/views.py:OTPVerifyView`
* **Evidence:**
  API tokens are stored in `window.localStorage.getItem('ams_token')` and transmitted via `Authorization: Bearer <token>` headers. Although Django enforces `X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff`, and React escapes interpolated strings, any compromised npm dependency or third-party script injection could access the token.
* **Impact:** Potential token exfiltration under an XSS compromise.
* **Remediation:** Migrate session authentication to `HttpOnly`, `SameSite=Strict` secure cookies with Django CSRF protection.
* **Regression Test:** Automated API test checking `Set-Cookie` flags and rejection of cross-site POSTs without CSRF header.
* **Effort:** M | **Dependencies:** CORS and fetch credential mode updates.

---

### `SEC-02` — Production Secret Key Environment Variable Requirement
* **Category:** Operational Security
* **Severity:** **P1**
* **Confidence:** `CONFIRMED`
* **Affected Components:**
  * `backend/config/settings.py` (lines 12-18)
  * `docker-compose.staging.yml` (line 33)
* **Evidence:**
  Django settings enforce that if `DEBUG=False` and `SECRET_KEY` starts with `django-insecure-`, startup raises `ValueError`. This is an effective fail-safe, but requires that deployment operators provide a random 50+ character key in staging/production `.env`.
* **Impact:** Startup failure if omitted; token forgery vulnerability if bypassed.
* **Remediation:** Document and automate secure key generation during server deployment setup scripts.
* **Effort:** XS | **Dependencies:** Staging deployment checklist.

---

### `SEC-03` — Spectacular OpenAPI Choice Set Collision Warnings
* **Category:** API Security / Documentation
* **Severity:** **P3**
* **Confidence:** `CONFIRMED`
* **Affected Components:**
  * `backend/config/settings.py:152-158` (`SPECTACULAR_SETTINGS`)
* **Evidence:**
  `python manage.py check --deploy` issues warnings `drf_spectacular.W001` regarding multiple models utilizing a `status` choice field, auto-resolving collisions with names like `StatusCecEnum`.
* **Impact:** Cosmetic schema naming warning; no runtime impact.
* **Remediation:** Map all domain choices in `SPECTACULAR_SETTINGS['ENUM_NAME_OVERRIDES']`.
* **Effort:** XS | **Dependencies:** None.

---

## 4. Database Design & Referential Integrity

### `DATA-02` — Student CSV Import Lacks Batch Chunking for High-Volume Ingestion
* **Category:** Database Performance / Ingestion
* **Severity:** **P2**
* **Confidence:** `CONFIRMED`
* **Affected Components:**
  * `backend/apps/students/services.py:import_students_from_csv`
* **Evidence:**
  `import_students_from_csv` processes student records sequentially inside `transaction.atomic()`. For rosters exceeding 5,000 students, row-by-row ORM queries hold SQLite/Postgres locks and extend HTTP connection duration.
* **Impact:** Request timeouts or lock contention during college-wide annual enrollment imports.
* **Remediation:** Batch imports using `bulk_create` / `bulk_update` with `update_conflicts=True` in chunks of 500 records.
* **Effort:** S | **Dependencies:** None.

---

### `DATA-03` — Database-Level Exclusion Constraints Absent for Timetable Double-Booking
* **Category:** Database Constraints & Concurrency
* **Severity:** **P2**
* **Confidence:** `CONFIRMED`
* **Affected Components:**
  * `backend/apps/timetable/models.py:TimetableSlot`
  * `backend/apps/timetable/services.py:validate_slot_conflicts`
* **Evidence:**
  Timetable collision prevention (faculty overlap, room clash) is validated in application code before save. If two administrative users schedule conflicting sessions simultaneously, an application race condition could theoretically allow both.
* **Impact:** Potential timetable slot collisions under concurrent administrative edits.
* **Remediation:** For PostgreSQL production, introduce `ExclusionConstraint` using `btree_gist` across `(room, day_of_week, time_range)` and `(faculty, day_of_week, time_range)`.
* **Effort:** M | **Dependencies:** PostgreSQL `btree_gist` extension.

---

## 5. Testing Quality & Test Coverage

### `TEST-01` — Absence of Isolated Frontend Component and Unit Tests
* **Category:** Testing Quality
* **Severity:** **P2**
* **Confidence:** `CONFIRMED`
* **Affected Components:**
  * `frontend/package.json`
  * `frontend/src/components/`
* **Evidence:**
  Frontend test coverage relies exclusively on TypeScript typechecking (`tsc --noEmit`) and backend Playwright browser tests. There is no Vitest, Jest, or React Testing Library infrastructure for isolated component testing.
* **Impact:** UI regression risk during frontend refactoring or UI component modifications.
* **Remediation:** Install Vitest and React Testing Library; add component unit tests for critical UI widgets (`AttendanceGrid`, `OfflineSyncQueue`).
* **Effort:** M | **Dependencies:** Frontend devDependencies.

---

### `TEST-02` — Playwright Browser Acceptance Tests Excluded from GitHub Actions CI
* **Category:** CI/CD & Testing
* **Severity:** **P2**
* **Confidence:** `CONFIRMED`
* **Affected Components:**
  * `.github/workflows/ci.yml:47`
* **Evidence:**
  The CI workflow executes pytest with `--ignore=tests/test_browser_acceptance.py --ignore=tests/test_live_browser_integration.py` to minimize container provisioning time.
* **Impact:** Pull requests on GitHub do not automatically verify real browser offline IndexedDB caching, 409 conflict handling, or role navigation.
* **Remediation:** Add a dedicated matrix job in CI installing Chromium to execute Playwright browser tests on release branches.
* **Effort:** S | **Dependencies:** GitHub Actions runner quota.

---

### `TEST-03` — Absence of Python Code Coverage Measurement Tooling in Local Runtime
* **Category:** Developer Tooling
* **Severity:** **P3**
* **Confidence:** `CONFIRMED`
* **Affected Components:**
  * `requirements.txt`
  * `backend/pytest.ini`
* **Evidence:**
  `coverage.py` / `pytest-cov` is not pre-installed in the local Python 3.11 environment, preventing automated branch coverage verification.
* **Impact:** Inability to generate automated line/branch coverage HTML reports locally.
* **Remediation:** Add `pytest-cov>=4.1.0` to requirements and configure coverage thresholds in `pytest.ini`.
* **Effort:** XS | **Dependencies:** None.

---

## 6. Frontend Quality & User Experience

### `FE-01` — Large Student Rosters Rendered Without Virtualized Scrolling
* **Category:** Frontend Performance / UX
* **Severity:** **P3**
* **Confidence:** `STRONGLY INDICATED`
* **Affected Components:**
  * `frontend/src/pages/AttendanceMarking.tsx`
  * `frontend/src/components/attendance/StudentRosterTable.tsx`
* **Evidence:**
  Rosters with 80+ students render full DOM elements for each row. On low-powered mobile devices or older faculty tablets, DOM manipulation during bulk marking can cause minor scroll latency.
* **Impact:** Sub-optimal touch response on low-end mobile devices during rapid attendance marking.
* **Remediation:** Integrate a lightweight virtualization library (`@tanstack/react-virtual`) for rosters exceeding 60 rows.
* **Effort:** S | **Dependencies:** None.

---

## 7. Performance & Scalability

### `PERF-01` — Dynamic Statutory Attendance Aggregation Across Entire Lecture History
* **Category:** Backend Performance
* **Severity:** **P2**
* **Confidence:** `CONFIRMED`
* **Affected Components:**
  * `backend/apps/attendance/services.py:calculate_student_attendance`
* **Evidence:**
  `calculate_student_attendance` aggregates raw `AttendanceRecord` and `LectureSession` rows across the entire semester on demand. For college-wide dashboards (e.g. 3,000 students across 60 divisions), concurrent requests will place significant load on the database.
* **Impact:** Elevated database CPU and query response times during end-of-semester attendance auditing.
* **Remediation:** Introduce a daily materialized attendance summary table (`DailyAttendanceRollup`) with event-driven recalculation when sessions are finalized or corrections approved.
* **Effort:** M | **Dependencies:** Background tasks or signal handlers.

---

### `PERF-02` — Absence of HTTP Cache Headers for Static Master Data
* **Category:** Network & Cache Efficiency
* **Severity:** **P3**
* **Confidence:** `STRONGLY INDICATED`
* **Affected Components:**
  * `backend/apps/academics/views.py`
  * `backend/apps/rooms/views.py`
* **Evidence:**
  Endpoints for departments, rooms, and academic years return default `Cache-Control: max-age=0` headers, prompting the frontend to re-fetch static metadata on every page navigation.
* **Impact:** Unnecessary repeated API roundtrips for immutable academic master data.
* **Remediation:** Implement ETag or conditional `Cache-Control: public, max-age=3600` on read-only academic endpoints.
* **Effort:** XS | **Dependencies:** None.

---

## 8. Reliability & Failure Recovery

### `RELIAB-01` — Offline Attendance Sync Defaulting to First-Write-Wins on Concurrent Submissions
* **Category:** Distributed State / Reliability
* **Severity:** **P1**
* **Confidence:** `CONFIRMED`
* **Affected Components:**
  * `backend/apps/synchronization/services.py:process_offline_sync`
  * `frontend/src/store/AppStore.tsx:syncSingleOperation`
* **Evidence:**
  When two faculty members submit attendance for the same lecture session offline, the first to synchronize successfully marks and finalizes the session. The second receives HTTP 409 Conflict. The second submission is preserved in the local client queue, but resolving the conflict requires formal HOD correction.
* **Impact:** Requires manual administrative correction if co-instructors disagree on offline attendance marks.
* **Remediation:** Add a three-way visual conflict resolution modal in the frontend allowing faculty to compare differing marks and submit an amended sync request.
* **Effort:** M | **Dependencies:** Frontend UI development.

---

### `RELIAB-02` — Notification Outbox Requires External Scheduler for Automatic Background Processing
* **Category:** Operational Reliability
* **Severity:** **P2**
* **Confidence:** `CONFIRMED`
* **Affected Components:**
  * `backend/apps/notifications/management/commands/process_notification_outbox.py`
* **Evidence:**
  Attendance deficiency notifications are queued into the `NotificationOutbox` table. Automated delivery requires triggering `process_notification_outbox` periodically via an external cron or worker container.
* **Impact:** Notifications remain queued if the server administrator fails to configure an OS cron job.
* **Remediation:** Include an Ofelia or cron container in `docker-compose.staging.yml` executing the command hourly.
* **Effort:** S | **Dependencies:** Docker compose update.

---

## 9. Deployment, DevOps & CI/CD

### `DEVOPS-01` — Hostinger Shared Hosting Incompatibility with AMS Architecture
* **Category:** Deployment Infrastructure
* **Severity:** **P2**
* **Confidence:** `CONFIRMED`
* **Affected Components:**
  * `backend/Dockerfile`
  * `deploy/nginx/staging.conf`
  * `docker-compose.staging.yml`
* **Evidence:**
  The AMS backend requires a persistent Python WSGI daemon (Gunicorn), Docker container isolation, PostgreSQL 15, and background workers. Hostinger standard shared hosting only supports Apache/PHP scripts without persistent container runtimes.
* **Impact:** Severe deployment failure if attempted on shared hosting.
* **Remediation:** Mandate an unmanaged or managed Cloud VPS running Ubuntu 22.04/24.04 LTS.
* **Effort:** S | **Dependencies:** Institutional hosting selection.

---

### `CI-01` — GitHub Actions CI Omits Frontend Typechecking and Production Compilation
* **Category:** CI/CD Automation
* **Severity:** **P2**
* **Confidence:** `CONFIRMED`
* **Affected Components:**
  * `.github/workflows/ci.yml`
* **Evidence:**
  The CI workflow tests backend Django and Codebase Intelligence, but does not run `npm run typecheck` or `npm run build` in the pull request pipeline.
* **Impact:** Frontend TypeScript errors or broken build assets could be committed to main undetected.
* **Remediation:** Add a `frontend-build` job to `.github/workflows/ci.yml`.
* **Effort:** XS | **Dependencies:** None.

---

## 10. Dependencies & Technical Debt

### `DEP-01` — Python Dependency Constraints & Version Pinning
* **Category:** Supply Chain & Maintenance
* **Severity:** **P3**
* **Confidence:** `CONFIRMED`
* **Affected Components:**
  * `requirements.txt`
* **Evidence:**
  Dependencies utilize open upper bounds (`Django>=5.0,<5.3`, `djangorestframework>=3.15.0`). While modern and stable, production deployments require lockfile verification (`pip-tools` or `poetry.lock`) to guarantee 100% reproducible container builds across environments.
* **Impact:** Potential minor upstream patch regression during automated container rebuilds.
* **Remediation:** Generate `requirements.lock` with pinned SHA-256 hashes for production container builds.
* **Effort:** XS | **Dependencies:** None.

---

## 11. Documentation & Developer Workflow

### `DOC-01` — Documentation Mentions Outdated Test Counts from Earlier Milestones
* **Category:** Documentation Integrity
* **Severity:** **P3**
* **Confidence:** `CONFIRMED`
* **Affected Components:**
  * `docs/01-requirements/`
  * `docs/05-development/`
* **Evidence:**
  Earlier milestone summaries in legacy folders cite 110 or 116 tests, which predates the 131-test comprehensive test suite.
* **Impact:** Ambiguity for developers reviewing legacy development logs.
* **Remediation:** Designate `docs/06-quality/` as the single authoritative source of truth for test and audit counts.
* **Effort:** XS | **Dependencies:** None.

---

### `DOC-02` — PostgreSQL Backup and Disaster Recovery Runbook
* **Category:** Operational Documentation
* **Severity:** **P4**
* **Confidence:** `CONFIRMED`
* **Affected Components:**
  * `docs/04-deployment/`
* **Evidence:**
  Backup scripts exist (`scripts/backup_ams.py`), but a concise disaster recovery runbook detailing step-by-step restore validation on a bare Linux server is not yet published in `docs/04-deployment/`.
* **Impact:** Increased recovery time in the event of hardware failure.
* **Remediation:** Create `docs/04-deployment/DISASTER_RECOVERY_RUNBOOK.md`.
* **Effort:** S | **Dependencies:** None.

---

## 12. Codebase Intelligence System

### `CBINT-01` — Static AST Shotgun Analysis Classifies Dynamic Queryset Filters as Heuristic
* **Category:** Developer Tooling / Codebase Intelligence
* **Severity:** **P2**
* **Confidence:** `CONFIRMED`
* **Affected Components:**
  * `scripts/codebase/shotgun.py`
  * `scripts/codebase/indexer.py`
* **Evidence:**
  DRF ViewSets dynamically build querysets inside `get_queryset()` methods using request headers and parameters. The AST analyzer detects model calls accurately but classifies indirect dynamic filter paths as `HEURISTIC` rather than deterministic.
* **Impact:** Safe over-inclusion in change impact reports, but slightly lower confidence scores for dynamic endpoints.
* **Remediation:** Add specialized DRF ViewSet AST visitor inspecting `queryset = ...` class attributes and serializer model linkages.
* **Effort:** S | **Dependencies:** Internal tooling update.

---

## 13. Product Capabilities & Strategic Roadmap

### `PROD-01` — Absence of Student Attendance Grievance and Leave Portal
* **Category:** Product Capability
* **Severity:** **P2**
* **Confidence:** `CONFIRMED`
* **Affected Components:**
  * `backend/apps/attendance/views.py`
  * `frontend/src/pages/StudentDashboard.tsx`
* **Evidence:**
  Students can inspect their attendance metrics but cannot submit institutional on-duty (OD), medical, or bereavement leave requests within the application.
* **Impact:** College attendance cell must process student leave requests manually through paper or email.
* **Remediation:** Implement a `StudentLeaveRequest` model with document attachment and faculty/HOD approval workflow.
* **Effort:** L | **Dependencies:** College academic policy guidelines.

---

### `PROD-03` — Single Sign-On (SSO / OAuth2) Integration Absence
* **Category:** Product Capability
* **Severity:** **P4**
* **Confidence:** `STRONGLY INDICATED`
* **Affected Components:**
  * `backend/apps/accounts/`
* **Evidence:**
  Currently, users log in via passwordless email OTP. Colleges using Google Workspace or Microsoft 365 cannot log in via corporate SSO.
* **Impact:** Non-blocking; users authenticate via OTP sent to their institutional inbox.
* **Remediation:** Add Google Workspace OAuth2 integration as a secondary authentication provider.
* **Effort:** M | **Dependencies:** Institutional Google Cloud / Azure AD credentials.
