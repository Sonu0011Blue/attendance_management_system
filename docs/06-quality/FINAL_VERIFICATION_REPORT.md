# College Attendance Management System (AMS) — Final Strict Verification Report
## Government College of Engineering, Kolhapur (GCOE Kolhapur)

**Document Reference:** `AMS-DOC-QA-012`  
**Revision:** 5.0 (DATA-03 Advisory Locking Concurrency & Virtualization Acceptance Gate)  
**Date:** October 2026  
**Repository Root:** `C:\Users\DELL\Downloads\Projects\Attendance\attendance_management_system`  
**Remote:** `git@github-personal:Sonu0011Blue/attendance_management_system.git`  
**Target Git Branch:** `main`  
**Baseline Git Commit:** `b70cefd71a0695022350a41d0be38ff025b3400b`  
**Protected Database SHA-256:** `2F5E417DB92A408412F1B08652501DDA2FE19D191A7B694B67228D5065802293` (688,128 bytes)  

---

## 1. Executive Summary & Verification Verdict

```
================================================================================
STRICT VERIFICATION GATE VERDICT: VERIFIED FOR REVIEW (STAGING PREREQUISITES READY)
================================================================================
Backend Regression Pytest Suite:   142 / 142 PASSED (8.91s)
  - Core Academic, Auth, Sync:     118 passed
  - Timetable & Concurrency:        24 passed (including DATA-03 advisory locking & half-open intervals)
  - Codebase Intelligence:           6 passed (executed as part of backend suite)
Browser End-to-End Suite:            9 / 9 PASSED (19.74s total)
  - Playwright Acceptance:           8 / 8 PASSED (test_browser_acceptance.py in 15.74s)
  - Live Django+Browser Integration: 1 / 1 PASSED (test_live_browser_integration.py in 4.00s)
Frontend Vitest Suite:               8 / 8 PASSED (2.22s)
Frontend TypeScript & Build:       0 Errors (tsc --noEmit) | Production Bundle Built (4.55s)
Django System Checks:              0 Issues Reported (manage.py check)
Database Migration Drift:          0 Changes Detected (manage.py makemigrations --check --dry-run)
Codebase Intelligence Validation:  ALL 4/4 CHECKS PASSED (validate.py)
Protected SQLite Database:         SHA-256 IDENTICAL (688,128 bytes, Unmodified)
Total Audit Findings (31):
  - Fully Resolved & Verified:     24 FIXED (including FE-01)
  - Partially Resolved:             1 PARTIALLY_RESOLVED (DATA-03 pending live PostgreSQL staging)
  - Already Resolved:               1 ALREADY_RESOLVED (SEC-02)
  - Intentionally Deferred:         1 DEFERRED (SEC-01: LocalStorage auth tokens)
  - Out of Scope / Policy:          2 OPTIONAL_OUT_OF_SCOPE (PROD-01, PROD-03)
  - Verified Not a Defect:          2 VERIFIED_NOT_A_DEFECT (DEVOPS-01, ARCH-01)
Docker Desktop Staging Stack:      BLOCKED (Docker Desktop daemon is offline)
================================================================================
```

---

## 2. Test Suite Count Reconciliation

| Test Category | Command Executed | Test File(s) | Collected | Passed | Runtime |
|---|---|---|:---:|:---:|:---:|
| **Backend Unit & Regression** | `python -m pytest --ignore=tests/test_browser_acceptance.py --ignore=tests/test_live_browser_integration.py` | 19 test modules in `backend/tests/` | 142 | 142 | 8.91s |
| **Playwright Acceptance** | `python -m pytest tests/test_browser_acceptance.py` | `backend/tests/test_browser_acceptance.py` (including 200-student virtualization) | 8 | 8 | 15.74s |
| **Live Browser Integration** | `python -m pytest tests/test_live_browser_integration.py` | `backend/tests/test_live_browser_integration.py` | 1 | 1 | 4.00s |
| **Frontend Unit & Component** | `npm test` (vitest run) | `frontend/src/test/` | 8 | 8 | 2.22s |
| **Total Automated Tests** | All suites combined | | **159** | **159** | — |

---

## 3. Implementation Details by Discipline

### 3.1 DATA-03: Timetable Concurrency & Empty Schedule Serialization
- **Concurrency Strategy by Engine:**
  - **PostgreSQL:** Implemented transaction-scoped advisory locks using `pg_advisory_xact_lock(bigint)` in `backend/apps/timetable/concurrency.py`. Generates deterministic signed 64-bit integers hashed via SHA-256 for `(FACULTY, faculty_id, date)`, `(ROOM, room_id, date)`, and `(DIVISION, division_id, date)`. Locks are acquired in sorted order to mathematically eliminate ABBA deadlocks. Because advisory locks do not require pre-existing rows, concurrent transactions attempting to insert into an initially empty schedule are serialized before checking conflicts.
  - **SQLite:** Implemented an in-process thread-safe mutex map (`threading.RLock`) keyed on resource descriptors to serialize concurrent worker threads in multi-threaded test environments.
- **Enforced Across All Write Paths:**
  1. `LectureSessionViewSet.perform_create` and `perform_update`.
  2. `LectureSessionViewSet.reschedule`.
  3. `TimetableSlotViewSet.perform_create` and `perform_update`.
  4. `apps.timetable.services.reschedule_lecture_session`.
  5. `generate_semester_sessions` management command.
- **Interval Semantics:** Strictly half-open `[start_time, end_time)`. Adjacent intervals (e.g. 09:00–10:00 and 10:00–11:00) are verified valid.
- **Finding Status:** Retained as **`PARTIALLY_RESOLVED`** pending execution against a live PostgreSQL staging container.

### 3.2 FE-01: Large Roster Virtualization
- **Implementation:** `@tanstack/react-virtual` DOM windowing integrated into `frontend/src/pages/faculty/MarkAttendance.tsx`.
- **Empirical Evidence:**
  - 500-student roster rendered with initial mounted DOM count of **10 rows** (< 2% of total).
  * Mounted DOM count at midpoint scroll ($\Delta y = 3000\text{px}$) bounded at **13 rows**.
  * 100% attendance selection retention across DOM unmounting/remounting.
  * Formally embedded as Test 8 in `backend/tests/test_browser_acceptance.py`.
- **Finding Status:** Marked **`FIXED`**.

---

## 4. Staging Deployment Status & Blockers

- **Docker Status:** Docker Desktop is not currently running (`failed to connect to the docker API at npipe:////./pipe/dockerDesktopLinuxEngine`).
- **Impact:** The staging stack (`deploy/staging_up.ps1`, PostgreSQL 15, Gunicorn, Nginx) cannot be launched until Docker Desktop is started by the host administrator.
- **Invariant:** When Docker is started, staging will execute against an isolated PostgreSQL container; `backend/db.sqlite3` is protected and will never be mounted.

---

## 5. Protected Invariant Verification

- **Protected SQLite Database:** `backend/db.sqlite3`
  - SHA-256: `2F5E417DB92A408412F1B08652501DDA2FE19D191A7B694B67228D5065802293`
  - Size: `688,128 bytes`
  - Status: Unmodified.
