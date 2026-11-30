# Prioritized Engineering Improvement Roadmap

> [!IMPORTANT]
> **Superseded:** For the authoritative system assessment, gap register, and completion roadmap, see [docs/roadmap/README.md](../roadmap/README.md) and [AMS_FINAL_DEFINITION_OF_DONE.md](../roadmap/AMS_FINAL_DEFINITION_OF_DONE.md).

**Document ID:** AUD-ROADMAP-001  
**Date:** October 21, 2026  
**Auditor:** Antigravity Senior Software Architect & Engineering Reviewer  
**Repository:** `C:\Users\DELL\Downloads\Attendance\attendance_management_system`  
**Git Baseline Commit:** `985626e7eb80dde0d99fd42f69c7718331389559` (`origin/main`)  

---

## 1. Top Five High-Impact Improvements

The following five improvements resolve the most dangerous operational and security hazards in the system:

1. **[TASK-P0-01] Authoritative Student ID Mapping:** Replace `student_id: Number(prn.slice(-4))` with real database IDs to prevent marking attendance against the wrong students.
2. **[TASK-P0-02] Live API Client Hydration:** Implement async initial data fetching so production builds (`ALLOW_DEMO_SEED=false`) load live sessions and rosters instead of rendering blank screens.
3. **[TASK-P1-01] Lab Batch Support:** Add `batch` field to `Student` and `LectureSession` models so practical sessions can be finalized without failing the conservative auto-finalizer.
4. **[TASK-P1-02] Fix Outbox Maintenance & Fix Sign-Out Token Revocation:** Correct `process_outbox.py` import and ensure client sign-out revokes server tokens and clears client storage.
5. **[TASK-P2-01] Eliminate N+1 Report Generation Query Storm:** Refactor report calculation to use Django ORM aggregation queries (`annotate()`), reducing query volume from 480+ queries to 2 queries per report.

---

## 2. Comprehensive Work Breakdown: Stages P0 through P3

```mermaid
flowchart TD
    subgraph P0["P0 — Critical Blockers (Immediate Fixes)"]
        P0_1["TASK-P0-01: Fix Student ID Mapping"]
        P0_2["TASK-P0-02: Live API Client Hydration"]
        P0_3["TASK-P0-03: Remove Prototype Auth Bypass"]
        P0_4["TASK-P0-04: Fix Sign-Out & Storage Cleanup"]
    end

    subgraph P1["P1 — Required Before College Pilot"]
        P1_1["TASK-P1-01: Lab Batch Data Model & Finalizer"]
        P1_2["TASK-P1-02: Fix Outbox Maintenance Runner"]
        P1_3["TASK-P1-03: Timetable Clash Validation on Create"]
        P1_4["TASK-P1-04: Semester Session Instantiation Engine"]
        P1_5["TASK-P1-05: Remove Division CSV Fallback"]
        P1_6["TASK-P1-06: Fix Correction Record ID Contract"]
    end

    subgraph P2["P2 — Required Before Production"]
        P2_1["TASK-P2-01: Optimize Report N+1 Query Storm"]
        P2_2["TASK-P2-02: Async Notification Evaluation"]
        P2_3["TASK-P2-03: Migrate Auth to HttpOnly Cookies"]
        P2_4["TASK-P2-04: Off-Server Encrypted Backups"]
        P2_5["TASK-P2-05: Enforce Trusted IP Headers"]
        P2_6["TASK-P2-06: CSV Formula Injection Sanitization"]
        P2_7["TASK-P2-07: Cross-Tab Web Locks API"]
    end

    subgraph P3["P3 — Longer-Term Enhancements"]
        P3_1["TASK-P3-01: Academic Year Rollover Engine"]
        P3_2["TASK-P3-02: Migrate HashRouter to BrowserRouter"]
        P3_3["TASK-P3-03: PostgreSQL Multi-Tenant CI Matrix"]
    end

    P0_1 --> P1_1
    P0_2 --> P1_4
    P1_1 --> P2_1
    P1_2 --> P2_2
```

---

## 3. P0 — Critical Blockers (Fix Immediately)

### TASK-P0-01: Correct Frontend Student ID Mapping to Authoritative Backend Primary Keys
- **Priority:** P0 (Critical)
- **Problem & Evidence:** `frontend/src/store/AppStore.tsx:175, 295` computes `student_id: Number(prn.slice(-4))`, erroneously assuming the last 4 characters of PRN match the database auto-increment integer `Student.id`.
- **Proposed Solution:** Update `Student` interface in `frontend/src/types.ts` to include `id: number`. Populate `id` from the backend roster (`rosterApi.getRoster()`). Map `student_id: st.id` in `saveDraft()` and `submitSession()`.
- **Affected Files:** `frontend/src/types.ts`, `frontend/src/store/AppStore.tsx`, `frontend/src/data/students.ts`.
- **Dependencies:** None.
- **Risk if Unresolved:** Submitting attendance offline or online marks the wrong students or fails with HTTP 400.
- **Effort Estimate:** 3–4 person-hours.
- **Acceptance Criteria:** `records` payload submitted to `/api/v1/sync/attendance/` contains actual `Student.id` primary keys matching the session's enrolled division.
- **Validation Tests:** Regression test submitting attendance for students whose PRN does not end in their database primary key.

---

### TASK-P0-02: Implement Live API Hydration in Frontend Application
- **Priority:** P0 (Critical)
- **Problem & Evidence:** `frontend/src/store/AppStore.tsx:97-103` initializes `students` and `sessions` from static mock fixtures only. When `ALLOW_DEMO_SEED = false` (production builds), the UI does not fetch data on mount, leaving all screens blank.
- **Proposed Solution:**
  1. Add a data-fetching lifecycle hook (`useEffect`) in `AppStore` or page views that calls `timetableApi.listSessions()` and `rosterApi.getRoster()` upon authentication.
  2. Implement visual skeleton loading states and error recovery banners.
- **Affected Files:** `frontend/src/store/AppStore.tsx`, `frontend/src/pages/faculty/Today.tsx`, `frontend/src/pages/faculty/MarkAttendance.tsx`.
- **Dependencies:** TASK-P0-01.
- **Risk if Unresolved:** Production deployment is completely unusable; faculty cannot see any scheduled lectures.
- **Effort Estimate:** 6–8 person-hours.
- **Acceptance Criteria:** Loading the app with `VITE_ENABLE_DEMO_FIXTURES=false` populates today's sessions and rosters from the running Django API.
- **Validation Tests:** Browser test verifying DOM elements populate with real API response data when demo fixtures are disabled.

---

### TASK-P0-03: Remove Development Role Switcher and Auth Bypass Fallbacks
- **Priority:** P0 (Critical)
- **Problem & Evidence:** `frontend/src/pages/auth/Login.tsx:59-68, 103-112, 227-236` allows any 6-digit code to log in when the network drops, and renders "Choose a role to preview" buttons (Faculty, HOD, Admin).
- **Proposed Solution:** Strip the mock fallback from production builds. If `authApi.requestOtp()` fails due to network error, display a clear "Network unreachable" error message instead of falling back to mock mode. Remove role switcher buttons from production DOM.
- **Affected Files:** `frontend/src/pages/auth/Login.tsx`.
- **Dependencies:** None.
- **Risk if Unresolved:** Unauthorized users on the local network can bypass login UI and inspect administrative components during connectivity blips.
- **Effort Estimate:** 2–3 person-hours.
- **Acceptance Criteria:** Failed network calls display an error banner; non-development builds never render role switcher buttons.
- **Validation Tests:** Unit test in Vitest confirming mock fallback is inactive when `import.meta.env.PROD === true`.

---

### TASK-P0-04: Implement Complete Sign-Out and Storage Revocation
- **Priority:** P0 (Critical)
- **Problem & Evidence:** `frontend/src/store/AppStore.tsx:120-123` only removes `ams.role` from `localStorage`. It leaves `ams.auth.token`, `ams.auth.user`, and IndexedDB `AMS_OFFLINE_DB` intact on the client device.
- **Proposed Solution:**
  1. In `signOut()`, call `authApi.logout()` to delete `UserToken` on the server.
  2. Call `clearAuth()` to remove token and user info from `localStorage`.
  3. Clear or user-tag pending operations in IndexedDB to prevent cross-user leakage on shared terminals.
- **Affected Files:** `frontend/src/store/AppStore.tsx`, `frontend/src/lib/api.ts`.
- **Dependencies:** None.
- **Risk if Unresolved:** Next user on a shared staff room PC can access the previous faculty member's active Bearer token and offline draft marks.
- **Effort Estimate:** 2–3 person-hours.
- **Acceptance Criteria:** Clicking "Sign out" removes all tokens from `localStorage`, sends revocation request to backend, and clears in-memory state.
- **Validation Tests:** Playwright browser test verifying `localStorage.getItem('ams.auth.token')` is `null` after sign-out.

---

## 4. P1 — Required Before College Pilot (Real Attendance Data)

### TASK-P1-01: Support Laboratory Practical Batches in Backend & Finalizer
- **Priority:** P1 (High)
- **Problem & Evidence:** `backend/apps/timetable/models.py` and `apps/students/models.py` lack a `batch` attribute. In lab sessions, `record_roster_attendance()` expects the full division (60 students) to be marked, permanently blocking lab sessions from being finalized (`INCOMPLETE_RECORDS`).
- **Proposed Solution:**
  1. Add `batch = models.CharField(max_length=20, blank=True, db_index=True)` to `Student` and `LectureSession`.
  2. In `record_roster_attendance()`, if `session.batch` is specified, filter `active_students` by `division=session.division, batch=session.batch`.
  3. Adapt statutory 75% calculation denominator to count only lab sessions matching the student's assigned batch.
- **Affected Files:** `backend/apps/timetable/models.py`, `backend/apps/students/models.py`, `backend/apps/attendance/services.py`.
- **Dependencies:** None.
- **Risk if Unresolved:** Faculty cannot finalize laboratory sessions; student attendance percentages will be falsely calculated.
- **Effort Estimate:** 1–1.5 person-days.
- **Acceptance Criteria:** A lab session with `batch="B1"` (20 students) successfully finalizes with `status='FINALIZED'` when 20 students are marked, without requiring marks for Batches B2 or B3.
- **Validation Tests:** Pytest test case `test_lab_batch_finalization_with_partial_division()`.

---

### TASK-P1-02: Fix Outbox Maintenance Runner and Add Automation
- **Priority:** P1 (High)
- **Problem & Evidence:** `scripts/maintenance/process_outbox.py:21-23` attempts to import non-existent `NotificationDispatcher`, crashing with `ImportError`.
- **Proposed Solution:**
  1. Update `scripts/maintenance/process_outbox.py` to import `process_outbox_queue` from `apps.notifications.services`.
  2. Provide a systemd timer unit (`ams-outbox.timer` running every 5 minutes) in `scripts/deployment/`.
- **Affected Files:** `scripts/maintenance/process_outbox.py`, `scripts/deployment/ams-outbox.service`, `scripts/deployment/ams-outbox.timer`.
- **Dependencies:** None.
- **Risk if Unresolved:** Notification emails for 75% warnings remain permanently stuck in `PENDING` status.
- **Effort Estimate:** 2–3 person-hours.
- **Acceptance Criteria:** `python scripts/maintenance/process_outbox.py` executes cleanly and returns dispatched count.
- **Validation Tests:** Automated test verifying `process_outbox.py` runs with exit code 0.

---

### TASK-P1-03: Enforce Timetable Clash Detection on Direct Creation
- **Priority:** P1 (High)
- **Problem & Evidence:** `TimetableSlotViewSet` and `LectureSessionViewSet` in `backend/apps/timetable/views.py` only validate conflicts on `reschedule()`, leaving direct POST/PUT endpoints unvalidated.
- **Proposed Solution:** Implement conflict validation in `TimetableSlotSerializer.validate()` and `LectureSessionSerializer.validate()`, invoking `find_timetable_conflicts()` and returning HTTP 409 Conflict if overlap exists.
- **Affected Files:** `backend/apps/timetable/serializers.py`, `backend/apps/timetable/views.py`.
- **Dependencies:** None.
- **Risk if Unresolved:** Double-booking of classrooms or faculty during administrative timetable setup.
- **Effort Estimate:** 4–5 person-hours.
- **Acceptance Criteria:** POST to `/api/v1/timetable/sessions/` returns HTTP 409 when creating a session that overlaps with an existing session for the same faculty or room.
- **Validation Tests:** Pytest test case `test_create_session_clash_returns_409()`.

---

### TASK-P1-04: Implement Automated Semester Session Instantiation Engine
- **Priority:** P1 (High)
- **Problem & Evidence:** No mechanism exists to expand weekly `TimetableSlot` configurations into dated `LectureSession` records across semester calendar dates.
- **Proposed Solution:** Create Django management command `generate_semester_sessions` that iterates across academic working days between `--start-date` and `--end-date`, instantiating `LectureSession` records for active slots while skipping gazetted holidays.
- **Affected Files:** `backend/apps/timetable/services.py`, `backend/apps/timetable/management/commands/generate_semester_sessions.py`.
- **Dependencies:** TASK-P1-01.
- **Risk if Unresolved:** Manual creation of hundreds of lecture sessions is impractical for college staff.
- **Effort Estimate:** 1–1.5 person-days.
- **Acceptance Criteria:** Management command generates correct dated sessions for an entire semester matching weekly timetable slots.
- **Validation Tests:** Pytest test case verifying session dates match day-of-week slots across a 4-week window.

---

### TASK-P1-05: Remove Silent Division Fallback in Student Ingestion
- **Priority:** P1 (Medium)
- **Problem & Evidence:** `backend/apps/students/services.py:95-101` falls back to `Division.objects.first()` when CSV division name is not matched.
- **Proposed Solution:** Remove fallback. If `division_name` is invalid or missing, increment `error_count`, log an explicit message in `error_details`, and skip the row.
- **Affected Files:** `backend/apps/students/services.py`.
- **Dependencies:** None.
- **Risk if Unresolved:** Students silently enrolled in wrong academic branches.
- **Effort Estimate:** 1–2 person-hours.
- **Acceptance Criteria:** Uploading CSV with invalid division name returns `errors: 1` and skips row without creating student.
- **Validation Tests:** Pytest test `test_import_student_invalid_division_rejected()`.

---

### TASK-P1-06: Correct Attendance Record ID in Correction API Flow
- **Priority:** P1 (Medium)
- **Problem & Evidence:** `frontend/src/store/AppStore.tsx:398-404` passes `sessionId` instead of `attendance_record_id` to `/api/v1/corrections/request/`.
- **Proposed Solution:** Look up the student's `AttendanceRecord.id` from the loaded session roster and submit the valid record ID.
- **Affected Files:** `frontend/src/store/AppStore.tsx`.
- **Dependencies:** TASK-P0-01, TASK-P0-02.
- **Risk if Unresolved:** Correction requests fail on the backend or attempt to modify unrelated records.
- **Effort Estimate:** 2–3 person-hours.
- **Acceptance Criteria:** POST to `/api/v1/corrections/request/` contains valid `attendance_record_id` corresponding to the student and session.
- **Validation Tests:** End-to-end API test verifying correction request targets the intended student record.

---

## 5. P2 — Required Before Production (Hardening & Scale)

### TASK-P2-01: Eliminate N+1 Query Storm in Report Generation
- **Priority:** P2 (High)
- **Problem & Evidence:** `backend/apps/reports/views.py:25-40` executes 6 SQL queries per student in a loop (480 queries for an 80-student division) inside synchronous HTTP requests.
- **Proposed Solution:** Rewrite `build_report_data` to execute a single aggregated query using Django's `Count('attendance_records', filter=Q(...))` grouped by student.
- **Affected Files:** `backend/apps/reports/views.py`, `backend/apps/attendance/services.py`.
- **Dependencies:** None.
- **Risk if Unresolved:** Report generation causes Gunicorn worker timeouts and database connection exhaustion under load.
- **Effort Estimate:** 6–8 person-hours.
- **Acceptance Criteria:** Generating an 80-student monthly report executes $\le 3$ SQL queries regardless of student count.
- **Validation Tests:** Pytest query count assertion test (`django_assert_num_queries`).

---

### TASK-P2-02: Asynchronous 75% Threshold Evaluation
- **Priority:** P2 (Medium)
- **Problem & Evidence:** `backend/apps/attendance/services.py:82-83` executes `evaluate_threshold_for_division` synchronously during attendance finalization, adding 2–5 seconds to mobile submit requests.
- **Proposed Solution:** Trigger threshold evaluation via Django `transaction.on_commit()` or push a job to a background worker queue so attendance finalization returns immediately.
- **Affected Files:** `backend/apps/attendance/services.py`, `backend/apps/notifications/services.py`.
- **Dependencies:** None.
- **Risk if Unresolved:** High latency on mobile attendance submission; potential worker timeouts.
- **Effort Estimate:** 3–4 person-hours.
- **Acceptance Criteria:** `record_roster_attendance()` returns in $< 300\text{ms}$ on an 80-student division.
- **Validation Tests:** Benchmark test verifying response time and asynchronous notification creation.

---

### TASK-P2-03: Migrate Authentication Tokens to HttpOnly Cookies
- **Priority:** P2 (High)
- **Problem & Evidence:** Bearer token stored in `localStorage` is vulnerable to exfiltration if an XSS vulnerability exists on the origin.
- **Proposed Solution:**
  1. Configure Django to set `HttpOnly`, `SameSite=Lax`, `Secure` session cookies upon OTP verification.
  2. Configure Nginx reverse proxy to pass cookies transparently.
  3. Remove `localStorage.getItem('ams.auth.token')` from client API requests.
- **Affected Files:** `backend/apps/accounts/views.py`, `backend/config/settings.py`, `frontend/src/lib/api.ts`.
- **Dependencies:** None.
- **Risk if Unresolved:** Token theft via XSS vulnerabilities.
- **Effort Estimate:** 1–1.5 person-days.
- **Acceptance Criteria:** Token is transmitted solely via `Cookie: sessionid=...` header; zero auth tokens accessible via `localStorage` or `document.cookie`.
- **Validation Tests:** Security test verifying token cookie flags (`HttpOnly`, `Secure`, `SameSite=Lax`).

---

### TASK-P2-04: Implement Off-Server Encrypted Database Backups
- **Priority:** P2 (High)
- **Problem & Evidence:** `scripts/maintenance/backup_database.sh` stores backups strictly on the local VPS disk (`/var/backups/ams`).
- **Proposed Solution:** Add automated encrypted sync (e.g. `rclone` or AWS CLI) pushing dump files to S3-compatible cloud storage (Cloudflare R2 or AWS S3) immediately after dump generation.
- **Affected Files:** `scripts/maintenance/backup_database.sh`, `docs/07-deployment/BACKUP_RECOVERY.md`.
- **Dependencies:** None.
- **Risk if Unresolved:** Total data loss in the event of VPS disk corruption or host failure.
- **Effort Estimate:** 4–5 person-hours.
- **Acceptance Criteria:** Backup script uploads encrypted `.dump` file to off-server storage and logs verification hash.
- **Validation Tests:** Disaster recovery test restoring database from off-server archive.

---

### TASK-P2-05: Enforce Trusted Reverse Proxy IP Validation
- **Priority:** P2 (Medium)
- **Problem & Evidence:** `backend/apps/accounts/views.py:11-15` trusts unvalidated `HTTP_X_FORWARDED_FOR` headers, allowing rate-limiting bypass.
- **Proposed Solution:** Configure Nginx with `proxy_set_header X-Forwarded-For $remote_addr;` and configure Django `SECURE_PROXY_SSL_HEADER` and trusted reverse proxy IP lists.
- **Affected Files:** `backend/apps/accounts/views.py`, `backend/config/settings.py`.
- **Dependencies:** None.
- **Risk if Unresolved:** Brute-force OTP requests via spoofed headers.
- **Effort Estimate:** 2–3 person-hours.
- **Acceptance Criteria:** Spoofed `X-Forwarded-For` headers are ignored; rate limiting triggers based on genuine client IP.
- **Validation Tests:** Pytest test simulating spoofed `HTTP_X_FORWARDED_FOR` headers.

---

### TASK-P2-06: Sanitize CSV Formula Injection (CWE-1236)
- **Priority:** P2 (Medium)
- **Problem & Evidence:** `backend/apps/reports/builders/csv_builder.py` writes student names and roll numbers directly into CSV without formula sanitization.
- **Proposed Solution:** Prefix cells starting with `=`, `+`, `-`, `@`, `\t`, or `\r` with a single quote `'` or tab.
- **Affected Files:** `backend/apps/reports/builders/csv_builder.py`.
- **Dependencies:** None.
- **Risk if Unresolved:** Malicious formulas execute when college administrators open deficiency exports in Excel.
- **Effort Estimate:** 1–2 person-hours.
- **Acceptance Criteria:** CSV export escapes `=CMD()` or `+SUM()` prefixes safely.
- **Validation Tests:** Unit test verifying formula injection characters are escaped in CSV output.

---

### TASK-P2-07: Implement Cross-Tab Web Locks API for Offline Synchronization
- **Priority:** P2 (Low)
- **Problem & Evidence:** In-memory `_syncLock` in `offlineStorage.ts` does not prevent concurrent background sync loops across multiple browser tabs.
- **Proposed Solution:** Wrap `syncPending()` in `navigator.locks.request('ams_offline_sync', ...)` with graceful fallback for older browsers.
- **Affected Files:** `frontend/src/lib/offlineStorage.ts`.
- **Dependencies:** None.
- **Risk if Unresolved:** Duplicate sync requests and race conditions on IndexedDB deletion across tabs.
- **Effort Estimate:** 2–3 person-hours.
- **Acceptance Criteria:** Opening two tabs simultaneously allows only one tab to execute the queue sync loop at any time.
- **Validation Tests:** Browser acceptance test simulating multi-tab concurrent synchronization.

---

## 6. P3 — Longer-Term Enhancements

### TASK-P3-01: Academic Year Rollover and Student Promotion Engine
- **Priority:** P3 (Medium)
- **Problem:** When an academic year ends, students must be promoted (e.g. Sem 3 -> Sem 4, or SY -> TY) and graduating students archived. Currently, this requires manual database updates.
- **Proposed Solution:** Build an administrative promotion wizard in DRF and React allowing bulk promotion of students with error logs.
- **Effort Estimate:** 2–3 person-days.

### TASK-P3-02: Migrate Frontend HashRouter to HTML5 BrowserRouter
- **Priority:** P3 (Low)
- **Problem:** `HashRouter` creates clumsy `#` URLs (`/#/faculty/timetable`).
- **Proposed Solution:** Once Nginx `try_files $uri /index.html;` rewrite rules are configured on the VPS, migrate `frontend/src/App.tsx` to `BrowserRouter`.
- **Effort Estimate:** 2–3 person-hours.

### TASK-P3-03: Real PostgreSQL CI Testing Matrix
- **Priority:** P3 (Medium)
- **Problem:** Automated tests run exclusively against SQLite, hiding PostgreSQL-specific locking and connection pool edge cases.
- **Proposed Solution:** Configure GitHub Actions workflow running tests against a real PostgreSQL 16 service container.
- **Effort Estimate:** 3–4 person-hours.

---

## 7. Summary Implementation Schedule

| Stage | Focus Area | Estimated Total Effort | Primary Milestone Goal |
| :--- | :--- | :---: | :--- |
| **Phase 1: P0 Fixes** | Data Contracts, Live Hydration, Auth Cleanup | **13–18 person-hours** | Working live client-server communication with zero data corruption risks. |
| **Phase 2: P1 Fixes** | Lab Batches, Timetable Engine, Outbox Automation | **3–4 person-days** | Full academic cycle support ready for a controlled college pilot. |
| **Phase 3: P2 Fixes** | Query Optimization, Cookie Auth, Cloud Backups | **3–4 person-days** | Hardened, secure, and scalable production deployment on Hostinger VPS. |
| **Phase 4: P3 Enhancements** | Rollover Engine, BrowserRouter, PostgreSQL CI | **3–4 person-days** | Operational maturity and long-term maintainability. |
