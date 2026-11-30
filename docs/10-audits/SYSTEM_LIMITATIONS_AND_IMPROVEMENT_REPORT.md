# Comprehensive System Limitations & Technical Audit Report

> [!IMPORTANT]
> **Superseded:** For the authoritative system assessment, gap register, and completion roadmap, see [docs/roadmap/README.md](../roadmap/README.md) and [AMS_FINAL_DEFINITION_OF_DONE.md](../roadmap/AMS_FINAL_DEFINITION_OF_DONE.md).

**Document ID:** AUD-SYS-001  
**Date:** October 21, 2026  
**Auditor:** Antigravity Senior Software Architect, Security Engineer & QA Lead  
**Repository:** `C:\Users\DELL\Downloads\Attendance\attendance_management_system`  
**Git Baseline Commit:** `985626e7eb80dde0d99fd42f69c7718331389559` (`origin/main`)  
**Scope:** In-depth, evidence-based technical inspection across backend, frontend, security, data integrity, operations, and requirements baseline.

---

## 1. Executive Summary & Readiness Verdicts

The College Attendance Management System (AMS) has achieved a coherent structural integration: 54 automated tests pass, the Vite React production bundle builds cleanly (1,594 modules), Django system checks report 0 issues, and 14 collaborator design mockups are cataloged.

However, a rigorous static code audit reveals **critical architectural limitations, contract mismatches between frontend and backend, missing live hydration loops, and operational gaps** that would cause serious failures in real college use:

```mermaid
graph TD
    A["Frontend React Store (AppStore.tsx)"] -->|"Hardcodes student_id = Number(prn.slice(-4))"| B["Backend DRF API (/api/v1/sync/)"]
    B -->|"Looks up Student.objects.get(id=...) [Auto-increment PK]"| C["Wrong Student Marked or 400 Bad Request"]
    A -->|"In Production: ALLOW_DEMO_SEED=false"| D["Empty State: No live API fetch on mount"]
    D -->|"Screens render blank"| E["System unusable without mock data"]
```

### Readiness Verdicts

| Deployment Stage | Verdict | Key Conditions & Blockers |
| :--- | :---: | :--- |
| **1. Local Development** | **Conditionally Ready** | Usable for feature development when `ALLOW_DEMO_SEED=true` (dev fixtures enabled). Blocked from full integration by student ID mapping and live API fetch absence. |
| **2. Staff Demonstration** | **Conditionally Ready** | Suitable for UI/UX walkthroughs using mock fixtures (`ALLOW_DEMO_SEED=true`). Must **NOT** be demonstrated with production flags disabled (`ALLOW_DEMO_SEED=false`), as all rosters will appear empty. |
| **3. College Pilot (Real Data)** | **NOT READY** | **Blocked by 4 Critical Defects:** Student ID calculation bug (data corruption risk), lack of lab batch support (inability to finalize practical sessions), silent division fallback in CSV ingestion, and missing live API hydration. |
| **4. Production Deployment** | **NOT READY** | **Blocked by Pilot Blockers PLUS:** `localStorage` token storage, synchronous SMTP blocking on OTP requests, N+1 query storms on report generation (480 queries per division), lack of off-server backups, and broken outbox maintenance script. |

---

## 2. Evidence-Based Limitations Register

### Category A: Frontend-to-Backend Integration & Data Contracts

#### Finding A.1 — Student ID Primary Key Calculation Mismatch (Critical Data Corruption Hazard)
- **Category:** Confirmed Defect
- **Severity:** Critical | **Confidence:** Confirmed
- **Evidence:**
  - `frontend/src/store/AppStore.tsx:175`:
    ```typescript
    records: Object.entries(marks)
      .map(([prn, m]) => ({
        student_id: Number(prn.slice(-4)) || 1,
        status: (m === 'present' ? 'PRESENT' : 'ABSENT'),
      }))
    ```
  - `frontend/src/store/AppStore.tsx:295`:
    ```typescript
    student_id: Number(st.prn.slice(-4)),
    ```
  - `backend/apps/students/models.py:4-26`: `Student` model has auto-increment integer `id` (`BigAutoField`) as primary key, while `prn` is a string field (`CharField(max_length=64, unique=True)`).
  - `backend/apps/attendance/services.py:45-52`: `AttendanceRecord.objects.update_or_create(session=session, student_id=s_id, ...)`.
- **Impact:** The client extracts the last 4 numeric digits of the PRN (e.g. `2024BCS0416` -> `416`) and transmits it as `student_id: 416`. In the database, the student's actual primary key is `1, 2, 3...`. The backend will either fail to find the student (ignoring the attendance mark) or, worse, mark attendance against an entirely different student who happens to have database ID `416`.
- **Recommendation:** Update `frontend/src/types.ts` and `Student` data model to store the authoritative backend integer `id`. The frontend roster must map `student.id` directly rather than slicing PRN strings.
- **Dependencies:** Live roster fetching from backend (Finding A.2).

---

#### Finding A.2 — Missing Live API Data Hydration in Production Mode
- **Category:** Missing Capability
- **Severity:** Critical | **Confidence:** Confirmed
- **Evidence:**
  - `frontend/src/store/AppStore.tsx:31-36`: `ALLOW_DEMO_SEED = Boolean(import.meta.env.VITE_ENABLE_DEMO_FIXTURES === 'true' || ... || IS_DEV);`
  - `frontend/src/store/AppStore.tsx:97-103`:
    ```typescript
    const [students, setStudents] = useState<Student[]>(ALLOW_DEMO_SEED ? SEED_STUDENTS : []);
    const [slots, setSlots] = useState<Slot[]>(ALLOW_DEMO_SEED ? SEED_SLOTS : []);
    const [sessions, setSessions] = useState<LectureSession[]>(() =>
      ALLOW_DEMO_SEED ? seedSessions(SEED_STUDENTS) : []
    );
    ```
  - `frontend/src/pages/faculty/Today.tsx:18`, `MarkAttendance.tsx:16-21`: Pages read `sessions` and `students` directly from `useApp()`. There is **no `useEffect` call** to `timetableApi.listSessions()`, `rosterApi.getRoster()`, or `studentApi.listStudents()`.
- **Impact:** In production mode (`npm run build`, `VITE_ENABLE_DEMO_FIXTURES=false`), `students`, `slots`, and `sessions` initialize to empty arrays `[]`. Because no API fetch hooks exist on mount, faculty and HOD dashboards render completely empty.
- **Recommendation:** Implement async API loading in `AppStore` or page containers: on mount, authenticated users fetch dated sessions from `/api/v1/timetable/sessions/` and rosters from `/api/v1/attendance/sessions/{id}/roster/`.
- **Dependencies:** Finding A.1.

---

#### Finding A.3 — Correction Request Endpoint Parameter Inversion
- **Category:** Confirmed Defect
- **Severity:** High | **Confidence:** Confirmed
- **Evidence:**
  - `frontend/src/store/AppStore.tsx:398-404`:
    ```typescript
    if (/^\d+$/.test(sessionId)) {
      correctionsApi.requestCorrection({
        attendance_record_id: Number(sessionId),
        new_status: to === 'present' ? 'PRESENT' : 'ABSENT',
        reason,
      }).catch(() => {});
    }
    ```
  - `backend/apps/corrections/serializers.py`: `SubmitCorrectionRequestSerializer` expects `attendance_record_id` (the ID of `AttendanceRecord`).
- **Impact:** The frontend passes the `sessionId` (`LectureSession.id`) as `attendance_record_id`. If session ID is 12, it requests a correction on attendance record ID 12, which belongs to an unrelated student and session.
- **Recommendation:** In `AppStore.tsx`, look up the specific `AttendanceRecord.id` for the student/session tuple and pass it to `requestCorrection`.

---

#### Finding A.4 — In-Memory Sync Lock Does Not Protect Multi-Tab Concurrency
- **Category:** Architectural Limitation
- **Severity:** Medium | **Confidence:** Confirmed
- **Evidence:**
  - `frontend/src/lib/offlineStorage.ts:189-198`:
    ```typescript
    let _syncLock = false;
    export function acquireSyncLock(): boolean {
      if (_syncLock) return false;
      _syncLock = true;
      return true;
    }
    ```
- **Impact:** `_syncLock` is a JavaScript module variable scoped to a single tab. If a user opens AMS in two tabs or windows, both tabs can trigger `syncPending()` simultaneously. While the backend handles deduplication via `SyncIdempotencyLog`, duplicate requests create redundant network traffic and race on IndexedDB `deleteOperation()`.
- **Recommendation:** Replace module variable with the Web Locks API: `navigator.locks.request('ams_sync_lock', async () => { ... })`.

---

### Category B: Security & Authentication Architecture

#### Finding B.1 — Development Role-Switcher and Offline Auth Bypass in Production Code
- **Category:** Confirmed Defect
- **Severity:** High | **Confidence:** Confirmed
- **Evidence:**
  - `frontend/src/pages/auth/Login.tsx:59-68, 103-112`:
    ```typescript
    } else if (res.error?.code === 'NETWORK_ERROR') {
      // Backend unreachable: gracefully allow prototype mock mode
      setBackendMode('mock');
      ...
    }
    ...
    if (code === '000000') { ... }
    setStep('done'); // Any code other than 000000 succeeds
    ```
  - `frontend/src/pages/auth/Login.tsx:227-236`:
    ```tsx
    {step === 'done' && (
      <div>
        <p>Choose a role to preview.</p>
        <Button onClick={() => go('faculty')}>As Faculty</Button>
        <Button onClick={() => go('hod')}>As HOD</Button>
        <Button onClick={() => go('admin')}>As Admin</Button>
      </div>
    )}
    ```
- **Impact:** If the backend is temporarily unreachable, any visitor can enter any email, enter 6 digits, click "As Admin", and access the administrative client routes. While DRF API calls will fail with 403/401, administrative UI views and local student caches are disclosed.
- **Recommendation:** Completely remove the mock fallback and role preview buttons from production builds; gate strictly behind `import.meta.env.DEV`.

---

#### Finding B.2 — Incomplete Sign-Out Leaves Tokens and Offline Records on Shared Hardware
- **Category:** Confirmed Defect
- **Severity:** High | **Confidence:** Confirmed
- **Evidence:**
  - `frontend/src/store/AppStore.tsx:120-123`:
    ```typescript
    const signOut = useCallback(() => {
      setRole(null);
      try { localStorage.removeItem(ROLE_KEY); } catch { /* storage unavailable */ }
    }, []);
    ```
  - `frontend/src/lib/api.ts:42-49`: `clearAuth()` removes `TOKEN_KEY` and `USER_KEY`, but is **never invoked** by `AppStore.signOut()`.
  - `backend/apps/accounts/views.py:84-105`: `LogoutView` exists to delete the server-side `UserToken`, but is **never invoked** by the client on logout.
- **Impact:** On shared faculty room PCs, clicking "Sign out" merely deletes `ams.role`. The Bearer token remains in `localStorage.getItem('ams.auth.token')`, the session remains valid on the Django server, and `AMS_OFFLINE_DB` remains populated in IndexedDB.
- **Recommendation:** In `AppStore.signOut()`, invoke `authApi.logout()`, `clearAuth()`, clear IndexedDB queue or tag records by user ID, and redirect to `/login`.

---

#### Finding B.3 — Client IP Spoofing on Rate-Limited OTP Endpoints
- **Category:** Confirmed Defect
- **Severity:** Medium | **Confidence:** Confirmed
- **Evidence:**
  - `backend/apps/accounts/views.py:11-15`:
    ```python
    def get_client_ip(request):
        x_forwarded_for = request.META.get('HTTP_X_FORWARDED_FOR')
        if x_forwarded_for:
            return x_forwarded_for.split(',')[0].strip()
        return request.META.get('REMOTE_ADDR')
    ```
- **Impact:** `get_client_ip` trusts the incoming `X-Forwarded-For` header without validating that `REMOTE_ADDR` belongs to a trusted reverse proxy (e.g. Nginx). An attacker can supply arbitrary `X-Forwarded-For: <random-ip>` headers to completely bypass the 10-requests-per-15-minutes IP rate limiter.
- **Recommendation:** Configure Django `django-ratelimit` or configure Nginx with `proxy_set_header X-Forwarded-For $remote_addr;` and use `request.META['REMOTE_ADDR']` exclusively.

---

#### Finding B.4 — Synchronous SMTP Call Blocks Worker on OTP Request
- **Category:** Operational Risk
- **Severity:** High | **Confidence:** Confirmed
- **Evidence:**
  - `backend/apps/accounts/services.py:45-56`:
    ```python
    email_service = get_email_service()
    ...
    email_service.send_email(to_email=user.email, subject=subject, body=body)
    ```
  - `backend/apps/notifications/services.py:27-39`: `send_mail` is executed synchronously using standard `smtplib`.
- **Impact:** If the college SMTP server is slow (e.g. 5-15s handshake), Gunicorn worker threads block synchronously. A flurry of 10-20 faculty logging in at 09:00 AM can exhaust all Gunicorn workers (`--workers 3`), causing HTTP 504 Gateway Timeouts across the entire college.
- **Recommendation:** Queue OTP delivery via a lightweight background worker or Celery/Redis queue, or set a strict 3-second socket timeout with immediate error handling.

---

#### Finding B.5 — Missing Authorization Boundary on Institutional Reports
- **Category:** Security / Missing Capability
- **Severity:** Medium | **Confidence:** Confirmed
- **Evidence:**
  - `backend/apps/reports/views.py:44, 69, 93`:
    ```python
    class MonthlyAttendanceReportPDFView(APIView):
        permission_classes = [permissions.IsAuthenticated]
    ```
- **Impact:** Any authenticated user with a valid token (including a First-Year Faculty member) can pass arbitrary `division_id` query parameters and download official monthly attendance PDF, Word, and CSV statements for any department or division in the college.
- **Recommendation:** Implement object-level permission check: Faculty can only export divisions they teach; HODs can only export divisions within their department; Admins can export all.

---

#### Finding B.6 — CSV Formula Injection in Spreadsheet Exports (CWE-1236)
- **Category:** Security Vulnerability
- **Severity:** Medium | **Confidence:** Confirmed
- **Evidence:**
  - `backend/apps/reports/builders/csv_builder.py:8-13`:
    ```python
    writer = csv.writer(output)
    writer.writerow(headers)
    for r in rows:
        writer.writerow(r)
    ```
- **Impact:** If a student's full name, roll number, or PRN begins with `=`, `+`, `-`, or `@`, the cell is written unescaped into CSV. When an administrator opens the deficiency CSV in Microsoft Excel, the formula executes on the administrator's workstation.
- **Recommendation:** Sanitize cells by prepending a tab or single quote `'` if the string starts with `=`, `+`, `-`, `@`, `\t`, or `\r`.

---

### Category C: Academic & Timetable Business Logic

#### Finding C.1 — Absence of Lab Batch Support in Academic Data Model
- **Category:** Architectural Limitation
- **Severity:** Critical | **Confidence:** Confirmed
- **Evidence:**
  - `backend/apps/timetable/models.py:37-88`: `LectureSession` has `division`, `subject`, `faculty`, `room`, `session_type`, but **NO `batch` field**.
  - `backend/apps/students/models.py:4-26`: `Student` model has **NO `batch` field**.
  - `frontend/src/data/students.ts:16`: Frontend mock data defines `batch: 'B1'`, `batch: 'B2'`.
  - `backend/apps/attendance/services.py:30, 57-70`:
    ```python
    active_students = list(Student.objects.filter(division=session.division, status='ACTIVE'))
    ...
    total_recorded = AttendanceRecord.objects.filter(session=session).count()
    unmarked_count = len(active_student_ids) - total_recorded
    if finalize and unmarked_count > 0:
        state.status = 'INCOMPLETE_RECORDS'
        return {'success': False, 'message': 'Cannot finalize session...'}
    ```
- **Impact:** In an engineering college, laboratory sessions are conducted by batch (e.g. Batch B1 with 20 students, Batch B2 with 20 students). Because the backend enforces conservative auto-finalization across the entire division (60 students):
  1. A faculty member conducting Lab Batch B1 can never finalize the session because 40 students remain unmarked.
  2. If the faculty marks the other 40 absent, those students are falsely penalized in their statutory 75% calculation for a lab session they were not scheduled to attend.
- **Recommendation:** Add `batch` field (`Batch` model or `CharField(max_length=20, blank=True)`) to both `Student` and `LectureSession`. Filter roster and auto-finalization denominator by `session.batch` when present.

---

#### Finding C.2 — Missing Automated Timetable Session Instantiation Engine
- **Category:** Missing Capability
- **Severity:** High | **Confidence:** Confirmed
- **Evidence:**
  - `backend/apps/timetable/models.py:5-36`: `TimetableSlot` represents weekly recurring schedule slots (`day_of_week`, `start_time`, `end_time`, `subject`, `faculty`, `room`).
  - Search across backend codebase: Zero management commands, Celery tasks, or services exist to generate dated `LectureSession` records from active `TimetableSlot` records.
- **Impact:** Currently, dated sessions only exist if seeded via `seed_development_data.py` or manually created one-by-one via admin/API. In real college operations, staff cannot manually type 50-100 lecture sessions every week.
- **Recommendation:** Implement a service and management command `python manage.py generate_semester_sessions --start-date YYYY-MM-DD --end-date YYYY-MM-DD` that instantiates `LectureSession` records while skipping declared college holidays.

---

#### Finding C.3 — Timetable Clash Detection Bypassed on Direct Session & Slot Creation
- **Category:** Confirmed Defect
- **Severity:** Medium | **Confidence:** Confirmed
- **Evidence:**
  - `backend/apps/timetable/views.py:13-24`: `TimetableSlotViewSet` uses default `ModelViewSet` without overriding `create()` or `perform_create()`.
  - `backend/apps/timetable/views.py:25-40`: `LectureSessionViewSet` does not check `find_timetable_conflicts()` in `create()` or `perform_create()`.
  - `find_timetable_conflicts()` is **only called** in `LectureSessionViewSet.reschedule()` (line 83).
- **Impact:** Administrators or HODs creating timetable slots or scheduled sessions via standard REST API can double-book a faculty member, room, or division without receiving a conflict warning.
- **Recommendation:** Hook `find_timetable_conflicts()` into serializer validation (`validate()`) for both `TimetableSlot` and `LectureSession`.

---

#### Finding C.4 — Dangerous Fallback to First Division in Student Ingestion
- **Category:** Confirmed Defect
- **Severity:** High | **Confidence:** Confirmed
- **Evidence:**
  - `backend/apps/students/services.py:95-101`:
    ```python
    if not target_division:
        # Fallback: grab any existing division or report error
        target_division = Division.objects.first()
    ```
- **Impact:** If a CSV contains an invalid, misspelled, or missing division name (e.g. "Mech-A" instead of "Division A"), the importer **silently enrolls the student into whichever division happens to be first in the database table** (`Division.objects.first()`).
- **Recommendation:** Remove the fallback. If `target_division` is not matched, record an error row in `error_details` and skip the row.

---

### Category D: Performance & Scalability

#### Finding D.1 — N+1 Query Storm on Report Generation
- **Category:** Scalability Bottleneck
- **Severity:** High | **Confidence:** Confirmed
- **Evidence:**
  - `backend/apps/reports/views.py:25-40`:
    ```python
    students = Student.objects.filter(division=division, status='ACTIVE').order_by('roll_number')
    for s in students:
        m = calculate_student_attendance(s, subject_id=subject.id if subject else None)
    ```
  - `backend/apps/attendance/services.py:95-135`: Each call to `calculate_student_attendance` executes 6 independent ORM count queries (`base_sessions.count()`, `records_qs.count()`, `theory_sessions.count()`, `theory_attended.count()`, etc.).
- **Impact:** For a standard division of 80 students, generating a single PDF report executes **480 individual SQL queries synchronously**. In a college with 20 divisions generating month-end reports, the database will suffer extreme query lock contention and Gunicorn worker exhaustion.
- **Recommendation:** Rewrite `build_report_data` to use a single aggregation query using Django's `annotate(total=Count('attendance_records', filter=Q(...)))`.

---

#### Finding D.2 — Synchronous 75% Threshold Evaluation on Attendance Submission
- **Category:** Performance Bottleneck
- **Severity:** Medium | **Confidence:** Confirmed
- **Evidence:**
  - `backend/apps/attendance/services.py:82-83`:
    ```python
    # Inside with transaction.atomic():
    from apps.notifications.services import evaluate_threshold_for_division
    evaluate_threshold_for_division(session.division, session.subject)
    ```
  - `backend/apps/notifications/services.py:68-80`: Loops over all active students in the division, calling `calculate_student_attendance` (6 queries each).
- **Impact:** When a faculty member clicks "Submit attendance" on their mobile device, the HTTP request must wait for 400+ SQL queries to complete before returning HTTP 200. On a mobile connection, this causes 4-8 second latency and potential timeouts.
- **Recommendation:** Move `evaluate_threshold_for_division` out of the critical submission path into a background task or post-transaction signal.

---

### Category E: Deployment, Operations & Maintenance

#### Finding E.1 — Broken Outbox Maintenance Script
- **Category:** Confirmed Defect
- **Severity:** High | **Confidence:** Confirmed
- **Evidence:**
  - `scripts/maintenance/process_outbox.py:21-23`:
    ```python
    from apps.notifications.services import NotificationDispatcher
    result = NotificationDispatcher.process_outbox()
    ```
  - `backend/apps/notifications/services.py:1-167`: No class or attribute named `NotificationDispatcher` exists. The actual function is `process_outbox_queue()`.
- **Impact:** Running `python scripts/maintenance/process_outbox.py` immediately crashes with `ImportError: cannot import name 'NotificationDispatcher' from 'apps.notifications.services'`.
- **Recommendation:** Update `scripts/maintenance/process_outbox.py` to import and call `process_outbox_queue()`.

---

#### Finding E.2 — Local-Only Database Backup Without Off-Server Replication
- **Category:** Operational Risk
- **Severity:** High | **Confidence:** Confirmed
- **Evidence:**
  - `scripts/maintenance/backup_database.sh:9, 17, 24`: Dumps backups strictly to local directory `/var/backups/ams` and prunes older than 30 days.
- **Impact:** In the event of VPS disk corruption, Hostinger hypervisor failure, or malicious server compromise, all database backups stored on the same disk are permanently destroyed.
- **Recommendation:** Integrate an off-server replication step (e.g. encrypted rclone to AWS S3, Cloudflare R2, or remote rsync).

---

#### Finding E.3 — PostgreSQL vs SQLite Test Engine Discrepancy
- **Category:** Testing Limitation
- **Severity:** Medium | **Confidence:** Confirmed
- **Evidence:**
  - `pytest.ini:2`: `DJANGO_SETTINGS_MODULE = config.settings`.
  - In `settings.py`, `DATABASE_URL` defaults to local SQLite. All 54 automated pytest tests run against SQLite.
  - Concurrency test `backend/tests/test_offline_sync.py:198-246` mocks `SyncIdempotencyLog.objects.create` to raise `IntegrityError` because SQLite cannot execute multi-threaded write transactions without database locking errors.
- **Impact:** Production PostgreSQL behavior (MVCC, row locking, `SELECT FOR UPDATE`, connection pool limits) is never exercised by the automated test suite.
- **Recommendation:** Configure a GitHub Actions CI matrix job running against real PostgreSQL 16.

---

## 3. Requirements Traceability Matrix

| Requirement ID | Specification Requirement | Implementation Status | Audit Verification |
| :--- | :--- | :---: | :--- |
| **REQ-AUTH-01** | Passwordless institutional email OTP | **Implemented** | Verified in `test_auth.py` (10 tests). Live API mapped in `Login.tsx`. |
| **REQ-AUTH-02** | 10-minute expiry & 3-attempt lockout | **Implemented** | Verified in `models.py` & `test_auth.py`. |
| **REQ-AUTH-03** | Rate limiting (3 per 15 min per email) | **Implemented** | Verified in `test_auth.py`. IP spoofing vulnerability identified (Finding B.3). |
| **REQ-ATT-01** | Mode 1 (all present) & Mode 2 (all absent) | **Implemented** | Verified in `MarkAttendance.tsx` and `test_attendance.py`. |
| **REQ-ATT-02** | Conservative auto-finalization (no guessing) | **Implemented** | Verified in `services.py` & `test_attendance.py`. Blocks lab finalization (Finding C.1). |
| **REQ-ATT-03** | Offline roll-call capture & durable storage | **Implemented** | Verified via native IndexedDB `AMS_OFFLINE_DB` & `test_browser_acceptance.py`. |
| **REQ-ATT-04** | Tab reload & browser restart survival | **Implemented** | Verified in `test_browser_acceptance.py` (`page.reload()`). |
| **REQ-ATT-05** | UUID idempotency & payload conflict detection | **Implemented** | Verified in `services.py` (SHA-256 canonical hashing & HTTP 409). |
| **REQ-CORR-01** | Hybrid 24h self-correction window | **Implemented** | Verified in `test_corrections.py`. Frontend param mismatch found (Finding A.3). |
| **REQ-CORR-02** | >24h HOD review and approval workflow | **Implemented** | Verified in `test_corrections.py` & `Approvals.tsx`. |
| **REQ-STAT-01** | Server-authoritative 75.00% calculation | **Implemented** | Verified in `test_calculation.py`. N+1 query storm identified (Finding D.1). |
| **REQ-STAT-02** | Cancelled sessions excluded from denominator | **Implemented** | Verified in `test_calculation.py`. |
| **REQ-NOTIF-01**| Below-75% statutory warning alerts | **Implemented** | Verified in `test_notifications.py`. Synchronous submission blocking found (Finding D.2). |
| **REQ-NOTIF-02**| 7-day reminder cooldown & recovery reset | **Implemented** | Verified in `test_notifications.py`. |
| **REQ-REP-01** | Pixel-perfect A4 PDF monthly statement | **Implemented** | Verified in `test_reports.py`. Authorization gap identified (Finding B.5). |
| **REQ-REP-02** | Formatted Word `.docx` official report | **Implemented** | Verified in `test_reports.py`. |
| **REQ-REP-03** | Deficient student CSV export | **Implemented** | Verified in `test_reports.py`. CSV formula injection found (Finding B.6). |
| **REQ-AUD-01** | Immutable append-only audit log | **Implemented** | Verified in `test_audit.py`. |
| **REQ-TIME-01** | 3-way clash detection (Faculty/Room/Division)| **Partially Implemented** | Only active on `reschedule()`; bypassed on slot/session creation (Finding C.3). |
| **REQ-TIME-02** | Automated recurring session generation | **Missing** | No generator exists to instantiate `LectureSession` from `TimetableSlot` (Finding C.2). |
| **REQ-ACAD-01** | Lab practical batch support (B1, B2, B3) | **Missing** | Missing in backend schema; blocks practical attendance finalization (Finding C.1). |
| **REQ-INTG-01** | Live API hydration on client boot | **Missing** | Client relies on mock fixtures; renders blank in production (Finding A.2). |

---

## 4. Architectural Decisions: Retain, Revise, or Reconsider

### 1. Decisions to RETAIN
- **Conservative Auto-Finalization Rule:** Refusing to guess unrecorded marks preserves institutional truth. Must be retained, but adapted to respect lab batches.
- **Durable Client IndexedDB Queue (`AMS_OFFLINE_DB`):** Proven resilient across tab reloads and browser crashes; far superior to transient React memory.
- **Append-Only Audit Logging with JSON Old/New Diffs:** Essential for statutory compliance, RTIs, and university inquiries.
- **Decoupled Outbox Queue for Notifications:** Eliminates hard dependencies on external email providers during student assessment.

### 2. Decisions to REVISE
- **Client Student ID Mapping:** Replace PRN slice logic with authoritative backend `student.id`.
- **Report Generation ORM Queries:** Refactor from per-student loop to a single SQL aggregation query with `annotate()`.
- **Client Sync Locking:** Upgrade from in-memory module variable to `navigator.locks` to prevent multi-tab sync races.
- **Outbox Processing Trigger:** Decouple from manual script execution; introduce a reliable systemd timer or Celery worker.

### 3. Decisions to RECONSIDER
- **Bearer Token in `localStorage`:** JavaScript-accessible token presents an XSS attack surface. Migrate to `HttpOnly`, `SameSite=Lax`, `Secure` cookies served behind Nginx reverse proxy.
- **Synchronous SMTP Calls on OTP Generation:** Move to an async message queue or strict 3-second timeout to protect web workers.
- **HashRouter in Frontend:** `HashRouter` was selected for zero-configuration static hosts, but produces clumsy `#` URLs. Once Nginx is configured on VPS with `try_files $uri /index.html`, migrate to standard HTML5 `BrowserRouter`.
