# AI Agent Operating Guidelines & Autonomous Maintenance Handbook
## College Attendance Management System (AMS)

This document establishes the mandatory operating standards, verification procedures, and workflow discipline for all AI coding assistants (including Antigravity, Claude, and human engineers) interacting with the College Attendance Management System repository.

---

## 1. Project Purpose & High-Level Architecture

The College Attendance Management System (AMS) is an institutional, production-grade attendance tracking and statutory reporting platform engineered for **Government College of Engineering (GCOE) Kolhapur**.

- **Frontend**: Vite + React 18 + TypeScript + TailwindCSS Single Page Application (`frontend/`). Uses IndexedDB for durable offline draft persistence.
- **Backend**: Django 5.2 + Django REST Framework on Python 3.11 (`backend/apps/`).
- **Database**:
  - Development / Testing: Isolated SQLite (`backend/db.sqlite3` is a protected baseline).
  - Staging / Production: PostgreSQL 15 (`docker-compose.staging.yml`).
- **Reverse Proxy**: Nginx 1.25 Alpine reverse proxy terminating requests, caching Vite bundles, and routing `/api/v1/` to Gunicorn (`deploy/nginx/staging.conf`).
- **Core Security Model**: Passwordless email OTP delivery (Resend SMTP), DRF Token Authentication, strict Role-Based Access Control (`Faculty`, `HOD`, `Admin`).

---

## 2. Protected Invariants (DO NOT VIOLATE)

### 2.1 Protected SQLite Database
- **Path**: `backend/db.sqlite3`
- **Expected SHA-256**: `2F5E417DB92A408412F1B08652501DDA2FE19D191A7B694B67228D5065802293`
- **Expected Size**: `688,128 bytes`
- **Rule**: NEVER overwrite, modify, run migrations against, or delete this file. All testing must use in-memory SQLite or isolated staging PostgreSQL containers.

### 2.2 Credentials & Secret Protection
- **Rule**: NEVER commit API keys (e.g., `re_...`), database passwords, or private institutional tokens.
- Excluded files: `.env`, `.env.*` (except `.env.example`), `email.txt`, `backend/db.sqlite3`.
- Before staging any Git commit, verify that no secret files or keys are tracked.

---

## 3. Mandatory Workflow for Changes (Shotgun Impact Protocol)

Before implementing any non-trivial change (modifying a function, API, model, or business rule), agents MUST execute the following 5-step protocol:

```
[1. Target Discovery] -> [2. Shotgun Impact Analysis] -> [3. Controlled Edit] -> [4. Targeted Tests] -> [5. Validation]
```

### Step 1: Discover Target & Context via Codebase Index
Search for relevant symbols, endpoints, and file responsibilities without manual guessing:
```bash
# Search for symbol definitions
python scripts/codebase/cli.py index search --symbol calculate_student_attendance

# Search by feature or keyword
python scripts/codebase/cli.py index search --feature "offline sync"

# Search by API endpoint
python scripts/codebase/cli.py index search --endpoint /api/v1/attendance/sessions/
```

### Step 2: Run Shotgun Graph Impact Analysis
Analyze the blast radius, dependent components, relevant tests, and risk classification:
```bash
# Analyze impact of modifying a symbol
python scripts/codebase/cli.py impact --symbol calculate_student_attendance

# Analyze impact of modifying a file
python scripts/codebase/cli.py impact --file backend/apps/attendance/views.py

# Analyze impact of modifying a database model
python scripts/codebase/cli.py impact --model LectureSession

# Analyze impact of changing a statutory business rule
python scripts/codebase/cli.py impact --rule RULE-ATT-001
```

The tool will print:
- Risk Level: `LOW`, `MEDIUM`, `HIGH`, or `CRITICAL` with explicit justification.
- Direct & Indirect Dependents across backend and frontend.
- Statutory Business Rules enforced by this component.
- Exact prioritized pytest test commands to run.

### Step 3: Inspect Relevant Business Rules & Architecture
Consult the Knowledge Graph for architectural domain context or end-to-end execution flows:
```bash
# Explore an architectural domain
python scripts/codebase/cli.py graph domain attendance

# Trace an end-to-end execution flow
python scripts/codebase/cli.py graph flow attendance_submission
python scripts/codebase/cli.py graph flow otp_login
python scripts/codebase/cli.py graph flow offline_sync
```

### Step 4: Implement Change & Run Recommended Tests
Execute the exact validation commands emitted by the Shotgun impact report:
```bash
cd backend
python -m pytest tests/test_attendance.py tests/test_calculation.py -v
python manage.py check
```

### Step 5: Regenerate & Validate Codebase Intelligence
Update the index and knowledge graph, ensuring no drift or secret leakage:
```bash
python scripts/codebase/cli.py index rebuild
python scripts/codebase/cli.py graph rebuild
python scripts/codebase/cli.py validate
```

---

## 4. Repository Structure & Boundaries

```
attendance_management_system/
├── backend/                  # Django 5.2 REST Framework backend
│   ├── apps/
│   │   ├── academics/        # Departments, semesters, divisions, batches, rollover
│   │   ├── accounts/         # User models, passwordless OTP, tokens, RBAC permissions
│   │   ├── attendance/       # Daily roster entry, status recording, 75% calculation
│   │   ├── audit/            # Immutable security and compliance audit logging
│   │   ├── corrections/      # 24h faculty self-correction & HOD approval workflow
│   │   ├── notifications/    # Outbox table and Resend SMTP email alerts
│   │   ├── reports/          # Statutory CSV, PDF, and deficiency exports
│   │   ├── rooms/            # Classroom and laboratory physical spaces
│   │   ├── students/         # Student roster and bulk CSV import
│   │   ├── synchronization/  # Disconnection-tolerant offline batch sync engine
│   │   └── timetable/        # Slot allocations, collision detection, session generator
│   ├── config/               # Django settings (WSGI, ASGI, settings.py)
│   └── tests/                # Comprehensive pytest suite (unit, integration, RBAC)
├── frontend/                 # Vite + React 18 + TypeScript SPA
│   └── src/
│       ├── lib/api.ts        # Typed client calling /api/v1/ REST endpoints
│       ├── lib/offlineStorage.ts # IndexedDB offline queue storage
│       ├── store/AppStore.tsx# Central React context store with live sync locks
│       └── pages/            # Role-isolated views (auth, faculty, hod, admin)
├── scripts/
│   ├── codebase/             # Intelligent Codebase CLI, Indexer, Knowledge Graph, Shotgun Engine
│   └── windows/              # Docker Desktop readiness and staging startup scripts
├── deploy/                   # Nginx reverse proxy configuration & staging scripts
├── docs/                     # Architecture, database ERD, API specs, and ADRs
└── .codebase/                # Cached machine-readable index.json & knowledge_graph.json
```

---

## 5. Statutory Invariants & Business Rules Reference

| Rule ID | Name | Domain | Risk | Description |
|---|---|---|---|---|
| `RULE-ATT-001` | Statutory 75% Threshold | Attendance | HIGH | Flags students strictly below 75.0% as deficient; zero sessions defaults compliant. |
| `RULE-ATT-002` | Division Transfer Continuity | Attendance | HIGH | Preserves historical marks from prior divisions via union query. |
| `RULE-ATT-003` | Lab Batch Isolation | Attendance | HIGH | Scopes laboratory sessions strictly to student's assigned laboratory batch. |
| `RULE-ATT-004` | Conservative Finalization | Attendance | HIGH | Unrecorded students cannot be finalized without explicit marks; prevents guessing. |
| `RULE-CORR-001` | 24h Correction Window | Corrections | HIGH | Faculty can self-correct within 24h; older sessions require explicit HOD review. |
| `RULE-CORR-002` | Correction Audit Immutability| Corrections | HIGH | Approved corrections log immutable audit event and touch `updated_at`. |
| `RULE-SYNC-001` | Offline Sync Idempotency | Sync | CRITICAL | UUID idempotency key prevents double writes; cross-user replays rejected. |
| `RULE-SYNC-002` | Offline Conflict Handling | Sync | HIGH | Locked/cancelled sessions return HTTP 409 conflict, preserving offline draft. |
| `RULE-AUTH-001` | Passwordless Email OTP | Accounts | CRITICAL | 6-digit numeric OTP, 5-minute expiry, lockout after 5 consecutive failures. |
| `RULE-AUTH-002` | RBAC Isolation | Accounts | CRITICAL | Faculty restricted to assigned sessions and division reports; HOD/Admin scope. |
| `RULE-STUD-001` | CSV Import Validation | Students | HIGH | Invalid divisions rejected without fallback; duplicate PRNs upserted. |
| `RULE-TIME-001` | Timetable Collision Prevention| Timetable| HIGH | Validates against faculty, room, and division timeslot collisions. |
| `RULE-ROLL-001` | Academic Year Rollover | Academics | CRITICAL | Advances semesters, promotes divisions, and archives graduating batches. |

---

## 6. Git & GitHub Governance Protocol

- **Remote**: `git@github-personal:Sonu0011Blue/attendance_management_system.git`
- **Primary Branch**: `main`
- **Rules**:
  1. NEVER force push (`git push -f`).
  2. NEVER amend commits that have already been pushed to `origin/main`.
  3. Run `python scripts/codebase/validate.py` before committing.
  4. Run `git status` and verify that `backend/db.sqlite3` and `.env` are NOT staged.
  5. Commit with concise, conventional commit prefixes (`feat:`, `fix:`, `docs:`, `test:`, `refactor:`).
  6. Push ONLY when explicitly approved by the user.

---

## 7. Required Reporting Format

When presenting changes or task completion to the user, always provide:
1. **Target Component & Classification**: e.g., `calculate_student_attendance` (`[HIGH RISK]`).
2. **Shotgun Impact Analysis Summary**: Direct dependents, affected endpoints, affected rules.
3. **Tests Executed & Outcomes**: Exact pass/fail count (e.g., `125 passed in 24.90s`).
4. **Database Invariant Check**: Status of `backend/db.sqlite3` SHA-256 and byte length.
5. **Git Working Tree State**: Exact modified, untracked, or staged files.
