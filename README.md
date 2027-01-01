# College Attendance Management System (AMS)

An institutional-grade, server-authoritative attendance tracking and statutory compliance platform engineered for **Government College of Engineering (GCOE), Kolhapur**.

[![Backend Pytest Suite](https://img.shields.io/badge/Backend%20Pytest-428%20Passed-success?style=for-the-badge&logo=pytest)](backend/tests/)
[![Frontend Vitest Suite](https://img.shields.io/badge/Frontend%20Vitest-124%20Passed-success?style=for-the-badge&logo=vitest)](frontend/)
[![Playwright E2E Suite](https://img.shields.io/badge/Playwright%20E2E-15%20Verified%20(42%20Screenshots)-success?style=for-the-badge&logo=playwright)](docs/testing/E2E_TEST_COVERAGE.md)
[![Django Framework](https://img.shields.io/badge/Django-5.2%20REST-092E20?style=for-the-badge&logo=django)](https://www.djangoproject.com/)
[![React 18 + TypeScript](https://img.shields.io/badge/React%2018-TypeScript%20SPA-61DAFB?style=for-the-badge&logo=react)](frontend/)
[![License](https://img.shields.io/badge/License-MIT%20(Pending%20Institutional%20Sign--Off)-blue?style=for-the-badge)](LICENSE)

---

## 1. Executive Overview

The **College Attendance Management System (AMS)** replaces manual paper attendance registers and uncoordinated spreadsheets with an auditable, high-security, and disconnection-tolerant web platform tailored to the statutory requirements of Indian state engineering colleges:

- **Statutory 75% Attendance Compliance (RULE-ATT-001)**: Server-authoritative computation automatically flags students falling below mandatory university attendance limits without rounding leniency.
- **Privacy-by-Design Roster Entry**: Classroom rosters mask Permanent Registration Numbers (PRNs), displaying only the **Student Name and the last 4 digits** (e.g., `Amit Patil ···4012`) to prevent unauthorized identification during mobile classroom marking.
- **Passwordless Institutional Email OTP**: Eliminates compromised passwords through time-limited 6-digit numeric OTPs delivered to institutional `@gcoek.ac.in` email addresses with brute-force rate-limiting.
- **Disconnection-Tolerant Offline Sync**: Classroom attendance can be marked offline by faculty via IndexedDB client-side drafts; synchronization uses UUID idempotency keys to ensure at-most-once commits upon network reconnection.
- **24-Hour Hybrid Correction Workflow**: Faculty can directly self-correct attendance records within a 24-hour window; adjustments beyond 24 hours require formal Head of Department (HOD) review and append-only audit logging.
- **Collaborative Timetable Planning**: HODs propose departmental schedules, Institute Office allocates shared rooms/labs, and the engine detects faculty, division, and room collisions across departments.
- **Asynchronous Transactional Outbox (Celery + Redis)**: Notifications are committed with the academic transaction, then dispatched asynchronously via on_commit hooks with Celery Beat recovery sweeps.
- **Multi-Format Statutory Reporting**: Generates pixel-perfect A4 printable PDFs (`ReportLab`), formatted Word reports (`.docx`), and administrative CSV exports with official department signatures.

---

## Table of Contents

- [1. Executive Overview](#1-executive-overview)
- [2. System Architecture](#2-system-architecture)
- [3. Technology Stack](#3-technology-stack)
- [4. Protected Database Invariant](#4-protected-database-invariant)
- [5. Prerequisites & Local Environment Setup](#5-prerequisites--local-environment-setup)
- [6. Development Demo Accounts & Multi-Role Evaluation](#6-development-demo-accounts--multi-role-evaluation)
- [7. Fast 3–5 Minute Evaluator Demo Script](#7-fast-35-minute-evaluator-demo-script)
- [8. Automated Testing & Verification](#8-automated-testing--verification)
- [9. Master Documentation Sitemap](#9-master-documentation-sitemap)
- [10. Staging Readiness & External Dependency Notice](#10-staging-readiness--external-dependency-notice)
- [11. Contributing & Governance](#11-contributing--governance)
- [12. Institutional License](#12-institutional-license)

---

## 2. System Architecture

```mermaid
flowchart TB
    subgraph Client ["Client Presentation Tier (frontend/)"]
        SPA["Vite + React 18 + TypeScript SPA"]
        IDB[("IndexedDB Local Draft Store")]
        SPA <--> IDB
    end

    subgraph Edge ["Network Ingress & Reverse Proxy"]
        Nginx["Nginx Reverse Proxy / Static Bundle Cache"]
    end

    subgraph Backend ["Server-Authoritative Application Core (backend/)"]
        WSGI["Gunicorn / Django 5.2 Core"]
        AuthSvc["Passwordless Email OTP & RBAC Engine"]
        CalcEngine["Statutory 75% Calculation Service"]
        SyncEngine["Idempotent Offline Batch Processor"]
        AuditEngine["Append-Only Security Audit Logger"]
        ReportEngine["ReportLab PDF & docx Exporter"]
    end

    subgraph Database ["Persistence Layer"]
        DevDB[("SQLite 3 Protected Baseline")]
        ProdDB[("PostgreSQL 15+ ACID Relational Store")]
    end

    SPA -->|HTTPS /api/v1/ REST| Nginx
    Nginx -->|Proxy Pass| WSGI
    WSGI --> AuthSvc
    WSGI --> CalcEngine
    WSGI --> SyncEngine
    WSGI --> AuditEngine
    WSGI --> ReportEngine
    WSGI -.->|Local Dev| DevDB
    WSGI -.->|Staging / Prod| ProdDB
```

---

## 3. Technology Stack

| Layer | Component | Version | Purpose |
|---|---|---|---|
| **Backend Core** | Django & Django REST Framework | 5.2+ / 3.18+ | Modular monolith, declarative serializers, object-level RBAC |
| **Frontend Core** | React & TypeScript | 18.3+ / 5.5+ | Single-page application, strict type safety, responsive design |
| **Frontend Tooling** | Vite & TailwindCSS | 5.4+ / 3.4+ | Instant HMR compilation, utility-first institutional styling |
| **Local Draft Storage** | Browser IndexedDB | Standard | Disconnection-tolerant offline draft queue |
| **Relational Database** | PostgreSQL & SQLite | 15.0+ / 3.40+ | PostgreSQL (Staging/Production); SQLite (Development baseline) |
| **Document Generation** | ReportLab & python-docx | 4.0+ / 1.1+ | Pixel-perfect A4 PDFs, editable institutional `.docx` tables |
| **Task Queue & Broker** | Celery & Redis | 5.4+ / 5.2+ | Distributed asynchronous outbox dispatch, idempotency, retry backoff |
| **Test Automation** | Pytest, Vitest, Playwright | Modern | 274+ Backend pytest, 124 Frontend vitest, 5 Playwright E2E suites |
| **Deployment Ingress** | Nginx & Gunicorn | Alpine 1.25+ | TLS termination, rate-limiting, static asset compression |

---

## 4. Protected Database Invariant

> [!CAUTION]
> **PROTECTED DATABASE BASELINE**: `backend/db.sqlite3`
> - **Expected SHA-256**: `2F5E417DB92A408412F1B08652501DDA2FE19D191A7B694B67228D5065802293`
> - **Expected File Size**: `688,128 bytes`
>
> **RULE**: Never execute automated tests, migrations, seeding, or ad-hoc queries against this file. All automated test suites execute strictly against an isolated in-memory SQLite database.

---

## 5. Prerequisites & Local Environment Setup

### Prerequisites
- **Python**: 3.11 or higher
- **Node.js**: 18.0 or higher (LTS recommended)
- **Git**: 2.30 or higher

### 5.1 Configure the Isolated Disposable Database

> [!CAUTION]
> **PROTECTED BASELINE DATABASE**: `backend/db.sqlite3` is a cryptographic baseline invariant (`SHA-256: 2F5E417DB92A408412F1B08652501DDA2FE19D191A7B694B67228D5065802293`).
> Never run migrations, reset, or seed this file directly. All local evaluation, seeding, and ad-hoc testing must execute strictly against an isolated disposable database (e.g. `backend/dev.sqlite3`).

Configure your local environment to target the disposable database:

- **Windows PowerShell**:
  ```powershell
  cd attendance_management_system/backend
  cp .env.example .env    # if .env does not already exist
  $env:SQLITE_DB_NAME = "dev.sqlite3"
  ```

- **Linux / macOS Bash**:
  ```bash
  cd attendance_management_system/backend
  cp .env.example .env    # if .env does not already exist
  export SQLITE_DB_NAME="dev.sqlite3"
  ```

### 5.2 Initialize Migrations & Seed Demo Records

The project provides an automated, guarded initializer that validates that the active database target is **not** the protected baseline before applying migrations and populating synthetic records:

```powershell
cd attendance_management_system/backend
python manage.py setup_disposable_db --seed
```

Alternatively, you can run migrations and execute the dedicated demo seeder directly:
```powershell
cd attendance_management_system/backend
python manage.py migrate
python manage.py seed_demo_data --confirm-disposable-db
```

This single workflow:
1. Verifies that the target database resolves away from `backend/db.sqlite3` and does not match the baseline SHA-256 fingerprint (`2F5E417DB92A408412F1B08652501DDA2FE19D191A7B694B67228D5065802293`).
2. Applies all Django migrations cleanly across all subsystem apps.
3. Seeds realistic demo data across departments (CSE, MECH, CIVIL, ENTC), 100 students, subjects, rooms, 100 lecture sessions, and 2,100+ attendance marks across all operational states (`FINALIZED`, `REVIEWED`, `INCOMPLETE_RECORDS`, `DRAFT`, `CANCELLED`).
4. Generates rich history data for both email OTP faculty (`demo.nomfa@example.test`) and authenticator faculty (`demo.faculty@example.test`) so the dynamic Attendance History page (`/#/faculty/history`) displays live gross turnout metrics, compliance rates, badges, and filters.
5. Outputs the development-only credentials and Base32 TOTP secret keys directly to the terminal stdout.

### 5.3 Launch the Application Services

#### Terminal 1: Backend API Service (Port 8000)
```powershell
cd attendance_management_system/backend
python -m venv venv
.\venv\Scripts\Activate.ps1   # On Linux/macOS: source venv/bin/activate
pip install -r requirements.txt
python manage.py check          # Verify 0 configuration errors
python manage.py runserver 127.0.0.1:8000
```

#### Terminal 2: Frontend Client Service (Port 5173)
```powershell
cd attendance_management_system/frontend
npm install
npm run dev
```

Open your browser and navigate to **`http://localhost:5173`**.

---

## 6. Development Demo Accounts & Multi-Role Evaluation

The GCOEK Attendance Management System features two completely separate, independent authentication journeys across five institutional roles:
1. **Sign in with Email OTP** (Default passwordless flow for institutional staff without MFA)
2. **Sign in with Authenticator** (Password + Time-Based One-Time Password / TOTP under RFC 6238)

### 6.1 Demo Accounts Directory

The following synthetic accounts are provisioned in the disposable development database. All synthetic demo accounts use the non-routable `.test` top-level domain (RFC 2606) to guarantee absolute isolation from real institutional email addresses:

| Role | Demo Email | Authentication Method | Purpose |
|---|---|---|---|
| **Faculty (MFA Enrolled)** | `demo.faculty@example.test` | Sign in with Authenticator (Password + TOTP) | Attendance and lecture management |
| **Faculty (Email OTP)** | `demo.nomfa@example.test` | Sign in with Email OTP | Attendance and lecture management (Zero MFA) |
| **Head of Dept (HOD)** | `demo.hod@example.test` | Sign in with Authenticator (Password + TOTP) | Department oversight and approvals |
| **Administrator (Admin)** | `demo.admin@example.test` | Sign in with Authenticator (Password + TOTP) | Authorized system administration |
| **Principal** | `demo.principal@example.test` | Sign in with Authenticator (Password + TOTP) | Institution-wide oversight and reporting |
| **Institute Office** | `demo.office@example.test` | Sign in with Authenticator (Password + TOTP) | Student records, attendance registers, and reporting |

### 6.2 Role Profiles & Institutional Separation of Duties

#### 1. Faculty
- **Accounts**: `demo.faculty@example.test` (Authenticator path) and `demo.nomfa@example.test` (Email OTP path).
- **Primary Landing Route**: `/#/faculty`
- **Responsibilities & Scope**: View assigned timetable slots; mark classroom attendance with privacy-masked PRNs (e.g. `···4012`); store offline drafts locally via browser IndexedDB during connectivity losses; finalize attendance records; request duty leave corrections within a 24-hour window. Strictly isolated from other faculty sessions and administrative functions.

#### 2. Head of Department (HOD)
- **Account**: `demo.hod@example.test`
- **Primary Landing Route**: `/#/hod`
- **Responsibilities & Scope**: Department-wide academic oversight for Computer Science and Engineering (CSE); review and approve or reject attendance correction requests submitted after the 24-hour faculty window; track department compliance percentages ($\ge 75\%$ compliant vs. $< 75\%$ defaulters); export official CSV/PDF statutory registers for university submission.

#### 3. Administrator (Admin)
- **Account**: `demo.admin@example.test`
- **Primary Landing Route**: `/#/admin`
- **Responsibilities & Scope**: System administration and governance; manage departments, academic years, semesters, divisions, and subjects; allocate physical classrooms and laboratory spaces; configure faculty assignments and weekly timetable schedules; inspect immutable security audit logs; handle emergency user account management.

#### 4. Principal
- **Account**: `demo.principal@example.test`
- **Primary Landing Route**: `/#/principal`
- **Responsibilities & Scope**: Executive institution-wide oversight across all four engineering departments (CSE, MECH, CIVIL, ENTC); access cross-disciplinary attendance benchmarks and comparative analytics; monitor campus-wide defaulter rosters; review institutional governance feeds and audit activities. Strict read-only boundaries: cannot alter attendance marks or modify timetable allocations.

#### 5. Institute Office
- **Account**: `demo.office@example.test`
- **Primary Landing Route**: `/#/office`
- **Responsibilities & Scope**: Centralized academic operations and student affairs; search and verify students in the central registry with full unmasked PRNs (`PRN2023001001`); inspect campus space allocations and classroom occupancy; monitor overdue incomplete attendance submissions across all departments; dispatch one-click official compliance reminders to faculty; generate institutional attendance registers.

### 6.3 Obtaining Development Credentials Safely

> [!SECURITY]
> **Zero Credential Hardcoding in Public Repositories**: To protect against credential leakage and maintain institutional security hygiene, static passwords, active TOTP secrets, and private tokens are **not committed to this public documentation**.

Developers and evaluators obtain credentials locally through three verified mechanisms:

1. **Terminal Standard Output from Database Seeding**:
   When you run `python manage.py setup_disposable_db --seed` (or `python manage.py seed_demo_data --confirm-disposable-db`), the seeder command prints the active development password, Base32 TOTP secret key, and single-use recovery code directly to your terminal standard output.
2. **Interactive Development Helper Badges in Browser UI**:
   When running the frontend in local development mode (`DEV_MFA_TESTING=true`), the login card at `http://localhost:5173/#/login` displays quick-fill role badges. Clicking an account badge auto-populates the email and password fields. Additionally, the **"Dev Code Helper"** badge computes and displays the real-time 6-digit TOTP code with a 1-click copy action.
3. **Local Developer Reference Guides**:
   Full technical step-by-step instructions, cryptographic algorithms, and troubleshooting procedures are documented locally in [`docs/user-guides/DEMO_ENVIRONMENT_GUIDE.md`](docs/user-guides/DEMO_ENVIRONMENT_GUIDE.md) and [`docs/user-guides/QUICK_DEMO_GUIDE.md`](docs/user-guides/QUICK_DEMO_GUIDE.md).

### 6.4 Authentication Flow Verification Mechanics

#### Journey A: Sign in with Authenticator (Password + TOTP)
1. On the login screen, select **"Sign in with Authenticator"**.
2. Enter the demo email (e.g. `demo.faculty@example.test`, `demo.hod@example.test`, `demo.admin@example.test`, `demo.principal@example.test`, or `demo.office@example.test`).
3. Enter the development password output during database seeding.
4. Click **"Continue to Authenticator"**. Notice: **Zero email OTPs are dispatched**.
5. Enter the active 6-digit TOTP code (generated in Google Authenticator / Microsoft Authenticator via the Base32 secret from the seed output, or copied from the Dev Code Helper badge), OR enter a single-use recovery code (e.g. `DEMO-RECV-0001` from the seeder output).
6. Click **"Verify & Sign In"**. You are authenticated and routed directly to your role-specific dashboard.

#### Journey B: Sign in with Email OTP
1. On the login screen, select **"Sign in with Email OTP"**.
2. Enter `demo.nomfa@example.test` (or any valid staff email address).
3. Click **"Send code"**.
4. In local development (`DEBUG=True` with Django console email backend), the 6-digit OTP prints to the backend terminal server output. When test OTP fallback is enabled (`DEV_STATIC_OTP` or `ALLOW_TEST_OTP=true`), enter `123456`.
5. Click **"Verify and sign in"**. Because this account has no Authenticator MFA enrolled, access is granted immediately without TOTP prompts.

#### Authenticator Enrollment for Unenrolled Accounts
If an unenrolled user attempts the Authenticator path, the interface displays actionable guidance:
> *"Authenticator MFA is not enabled for this account. Sign in using the Email OTP path first, then set up an Authenticator in profile settings."*

To enroll an account locally:
1. Sign in using the Email OTP path.
2. Open your Profile or the Security / MFA settings modal.
3. Click **"Set up Authenticator"**.
4. Scan the rendered QR code with any standard TOTP app (Google Authenticator, Microsoft Authenticator, 1Password) or manually enter the Base32 secret key.
5. Enter the 6-digit code to complete enrollment and safely store the generated single-use backup recovery codes.

### 6.5 Security Boundaries & Development Guardrails

> [!WARNING]
> **Mandatory Development Safeguards**:
> - **Non-Routable RFC 2606 Domain**: Synthetic demo accounts are strictly restricted to the `.test` top-level domain (`@example.test`). They cannot receive external mail or leak outside the local environment.
> - **Local Development Gating**: Demo seeding commands, static OTP fallbacks (`123456`), and the Dev Code Helper gateway exist strictly when `DEBUG=True`.
> - **Production Hard-Blocking**: The `seed_demo_data` command unconditionally raises a `CommandError` when executed under `DEBUG=False`.
> - **Zero Staff Contamination**: Synthetic demo credentials must never be assigned or transferred to real institutional faculty or administrative accounts (`@gcoek.ac.in`).
> - **Protected Baseline Database Invariant**: `backend/db.sqlite3` is permanently protected (`SHA-256: 2F5E417DB92A408412F1B08652501DDA2FE19D191A7B694B67228D5065802293`). Any attempt to migrate or seed against this baseline is hard-rejected at runtime.

---

## 7. Fast 3–5 Minute Evaluator Demo Script

Follow this step-by-step walkthrough to experience the entire institutional workflow across all roles:

```
[1. Dual-Path Login] -> [2. Faculty Cockpit & Drafts] -> [3. HOD Approvals & Reports] -> [4. Principal Analytics] -> [5. Office Operations]
```

### Minute 1: Dual-Path Login & Role Cockpit
1. Navigate to `http://localhost:5173/#/login`.
2. Notice the two distinct login options separated by **OR**: **"Sign in with Email OTP"** and **"Sign in with Authenticator"**.
3. Sign in as Faculty (`demo.faculty@example.test`) via the Authenticator path.
4. Land on `/faculty`. Point out today's scheduled lecture card: **Data Structures & Algorithms (Div A)**.
5. Click **"Mark Attendance"** to enter the classroom cockpit.

### Minute 2: Privacy-Masked Attendance Marking & Offline Drafts
1. Observe the privacy-preserving roster: PRNs are masked to 4 digits (e.g., `Amit Patil ···4012`).
2. Toggle between **Mode 1** (mark all present) and **Mode 2** (mark all absent). Tap an individual student to toggle absent/present.
3. In the topic box, type `Introduction to Graph Algorithms`.
4. Disconnect network or toggle browser DevTools Offline mode.
5. Click **"Save Draft"**. Notice the green **Draft Saved to IndexedDB** indicator.
6. Reconnect network and click **"Submit Attendance"**. Attendance is finalized with an immutable audit entry.
7. Navigate to `/#/faculty/history` (Lectures Archive / Attendance History). Observe dynamic server-calculated statistics (Gross Turnout with exact denominator, Submission Compliance rate, Concluded Slots), status filter tabs with live server counts (`All Sessions`, `Incomplete`, `Draft`, `Reviewed`, `Finalized`), debounced search, syllabus topic badges, and session multi-mark progress bars.

### Minute 3: HOD Approvals & Statutory Reports
1. Switch account to HOD (`demo.hod@example.test`).
2. Navigate to `/#/hod`. Observe department KPI cards: Total Students, Compliant Count ($\ge 75\%$), and Defaulter Count ($< 75\%$).
3. Navigate to `/#/hod/approvals`. Inspect pending attendance correction requests submitted after the 24-hour self-correction window.
4. Click **"Approve"**. The correction is committed with an immutable security audit trail.
5. Navigate to `/#/hod/reports`. Select **Semester V** and click **"Excel / CSV"** to download the official statutory attendance register.

### Minute 4: Principal Executive Oversight & Inter-Department Comparison
1. Sign in as Principal (`demo.principal@example.test`).
2. Navigate to `/#/principal`. Inspect the executive dashboard:
   - Institution-wide metrics: 100 students across 4 departments, institutional attendance average (77.8%), 15 defaulters.
   - Department Comparative Matrix: Compare CSE, MECH, CIVIL, and ENTC compliance rates side-by-side.
   - Executive Defaulters Watchlist and Recent Governance Audit Feed.
3. Navigate to `/#/principal/analytics` and `/#/principal/defaulters` to drill into multi-department risk analytics.
4. Notice that Principal cannot edit marks or timetable slots (strict read-only executive oversight).

### Minute 5: Institute Office Operations & Incomplete Session Follow-Up
1. Sign in as Institute Office (`demo.office@example.test`).
2. Navigate to `/#/office`. Inspect operational widgets: Total Registered Students, Active Classrooms/Labs, and Overdue Attendance Submissions.
3. Navigate to `/#/office/incomplete` (Incomplete Attendance Follow-Up):
   - Notice overdue unfinalized sessions flagged with red tags (e.g. 2 days overdue in MECH, 1 day overdue in CSE).
   - Click **"Send Reminder"** on an overdue session.
   - Observe instant confirmation: *"Official compliance reminder sent to faculty. Audit event logged."*
4. Navigate to `/#/office/students` (Central Student Directory):
   - Search by roll number, name, or full official PRN (e.g. `PRN2023001001`).
5. Navigate to `/#/office/space` (Campus Space Allocation):
   - Inspect classroom and laboratory room occupancy by day of week.
6. Navigate to `/#/office/register` to generate official university attendance registers.

*For full evaluation details, see the [Comprehensive Quick Demo Guide](docs/user-guides/QUICK_DEMO_GUIDE.md) and [Demo Environment Guide](docs/user-guides/DEMO_ENVIRONMENT_GUIDE.md).*

---

## 8. Automated Testing & Verification

The repository maintains an automated test pyramid with verified passing status across all tiers:

```powershell
# 1. Run Backend Automated Pytest Suite (428 Unit, Integration & RBAC Tests)
cd backend
python -m pytest tests/ -k "not test_browser_acceptance and not test_playwright_e2e" -v

# 2. Run Timetable Concurrency & SQLite Lock Tests
python -m pytest tests/test_timetable_concurrency.py -v

# 3. Run Frontend Vitest Component Suite (124 Tests across 22 suites)
cd ../frontend
npm test -- --run

# 4. Run End-to-End Playwright Browser Verification
npx playwright test
```

### Verification Evidence & Test Summary

| Test Category | Framework | Count | Status | Notes |
|---|---|---|---|---|
| **Backend Unit & Logic** | `pytest` + `pytest-django` | 428 | **PASS** | Tests 75% rule, transfer mark preservation, RBAC, Celery outbox, APIs |
| **Frontend Unit & State** | `Vitest` + `Testing Library` | 124 | **PASS** | Tests IndexedDB draft persistence, modal safety, MFA, navigation guards |
| **End-to-End Browser** | `Playwright` Headless | 15 Tests | **VERIFIED** | Full UI routes exercised across Desktop/Tablet/Mobile viewports |
| **Screenshot Audit** | PNG Evidence on Disk | 42 | **VERIFIED** | Full visual trace saved in `docs/ui-ux-audit/screenshots/` |
| **System Health Check** | Django System Check | Pass | **PASS** | 0 errors, 0 warnings (0 silenced) |

---

## 9. Master Documentation Sitemap

The documentation package is organized into canonical industry-standard engineering suites:

```
docs/
├── README.md                              # Master Documentation Sitemap & Navigation
├── PROJECT_CHARTER.md                     # Institutional mission, scope, stakeholders, and risks
├── PROJECT_STRUCTURE.md                   # Complete repository directory layout & rules
├── RELEASE_NOTES.md                       # Release notes for current version 2.2.0
├── PROJECT_HANDOVER.md                    # Formal campus IT handover and pending actions
├── KNOWN_LIMITATIONS.md                   # Architectural limitations and future v3.0 roadmap
│
├── requirements/                          # IEEE 830-Compliant Requirements Suite
│   ├── SRS.md                             # Software Requirements Specification (Stable IDs)
│   ├── FUNCTIONAL_SPECIFICATION.md        # Core flows, hybrid corrections, offline sync
│   ├── NON_FUNCTIONAL_REQUIREMENTS.md     # Performance, security, uptime, concurrency
│   ├── USER_STORIES_AND_ACCEPTANCE_CRITERIA.md # Detailed stories for Admin, HOD, and Faculty
│   └── REQUIREMENT_TRACEABILITY_MATRIX.md # Matrix mapping requirements to code and tests
│
├── architecture/                          # Architecture Foundations & Decisions
│   ├── SYSTEM_OVERVIEW.md                 # Server-authoritative modular monolith architecture
│   ├── ARCHITECTURE_DECISION_RECORDS.md   # ADR-001 through ADR-005
│   ├── SECURITY_ARCHITECTURE.md           # Passwordless OTP, PRN masking, RBAC matrix
│   └── ERROR_HANDLING_AND_AUDIT.md        # RFC 7807 problem details and immutable audit logging
│
├── diagrams/                              # Visual Architecture & Workflows
│   └── README.md                          # 12 Complete Mermaid Diagrams (Context, Class, ERD, Sequences)
│
├── api/                                   # REST API Interface Specifications
│   ├── API_REFERENCE.md                   # Complete REST endpoints with curl examples
│   ├── API_AUTHENTICATION.md              # OTP generation, verification, and rate limits
│   ├── API_ERROR_CATALOG.md               # RFC 7807 standardized error codes and payload schemas
│   └── ENDPOINT_COVERAGE.md               # Audit matrix of 108 backend API routes
│
├── data/                                  # Data Engineering & Schema
│   ├── DATA_MODEL.md                      # High-level domain entities and relationships
│   ├── DATA_DICTIONARY.md                 # Exhaustive table fields, types, and constraints
│   └── DATABASE_INTEGRITY.md              # Baseline protection rules and referential integrity
│
├── security/                              # Security Architecture & Risk Analysis
│   ├── SECURITY_AND_PRIVACY.md            # Security policy, session handling, PRN privacy
│   └── THREAT_MODEL.md                    # STRIDE threat model and mitigation matrix
│
├── testing/                               # Quality Assurance & Verification
│   ├── TEST_STRATEGY.md                   # Testing pyramid, pytest, vitest, and playwright
│   ├── TEST_CASES.md                      # Key test suites (236 backend, 34 frontend)
│   ├── E2E_TEST_COVERAGE.md               # Playwright browser coverage (14 routes, 42 screenshots)
│   └── QUALITY_GATES.md                   # 5 automated pre-release validation gates
│
├── deployment/                            # Deployment Runbooks & Infrastructure
│   ├── LOCAL_SETUP.md                     # Quickstart local dev environment instructions
│   ├── CONFIGURATION_REFERENCE.md         # Comprehensive environment variable reference
│   ├── STAGING_DEPLOYMENT.md              # Docker compose staging topology (Blocked status noted)
│   ├── PRODUCTION_DEPLOYMENT.md           # Production Nginx, Gunicorn, and PostgreSQL guide
│   └── RELEASE_CHECKLIST.md               # Pre-flight release verification checklist
│
├── operations/                            # Operational Runbooks & Maintenance
│   ├── RUNBOOK.md                         # Daily administration and service management
│   ├── BACKUP_AND_RESTORE.md              # AES-256 encrypted automated backup procedures
│   ├── TROUBLESHOOTING.md                 # Port clashes, SQLite timeout, CORS resolution
│   └── INCIDENT_RESPONSE.md               # Severity classification and incident procedures
│
├── user-guides/                           # Role-Specific End-User Manuals
│   ├── ADMIN_GUIDE.md                     # Administrative manual (students, faculty, timetable)
│   ├── HOD_GUIDE.md                       # Department head manual (approvals, statutory reports)
│   ├── FACULTY_GUIDE.md                   # Faculty manual (marking cockpit, offline drafts)
│   └── QUICK_DEMO_GUIDE.md                # 3–5 minute comprehensive evaluation script
│
└── developer-guide/                       # Engineering Contributor Guidelines
    ├── CODEBASE_GUIDE.md                  # Subsystem map, directory layout, Shotgun CLI
    ├── CODING_CONVENTIONS.md              # Python PEP 8, Django standards, TypeScript strictness
    ├── ADDING_A_FEATURE.md                # 5-step Shotgun feature implementation protocol
    └── TESTING_GUIDE.md                   # Writing and running pytest, vitest, and playwright
```

---

## 10. Staging & Production Readiness Notice

The application code, Celery asynchronous workers, PostgreSQL schema migrations, and React single-page application are verified and ready for production.

### Production Deployment Documentation Suite
Complete institutional deployment guides are available in [docs/deployment/](docs/deployment/):
- **[Production Readiness Audit](docs/deployment/PRODUCTION_READINESS_AUDIT.md)**: Architectural verification, security invariants, and database sequence audits.
- **[Infrastructure Requirements](docs/deployment/INFRASTRUCTURE_REQUIREMENTS.md)**: Server hardware sizing (4 vCPU, 8 GB RAM, 80 GB SSD), network firewall rules, and College IT questionnaire.
- **[Going Live](docs/deployment/GO_LIVE.md)**: start here. Docker over HTTPS, secrets, first administrator, data import, backups and restore.
- **[Production Deployment Guide](docs/deployment/PRODUCTION_DEPLOYMENT_GUIDE.md)**: Linux VPS and campus server setup, PostgreSQL, Redis, systemd units, Nginx SSL/TLS, and automated GPG-encrypted backups.
- **[Environment Variables Reference](docs/deployment/ENVIRONMENT_VARIABLES_REFERENCE.md)**: Twelve-Factor configuration specifications with safe placeholder templates.
- **[Production Go-Live Checklist](docs/deployment/PRODUCTION_GO_LIVE_CHECKLIST.md)**: Pre-deployment gates, deployment execution steps, and live functional acceptance verification.

> [!IMPORTANT]
> **Production Hosting Status**: AWAITING COLLEGE IT ALLOCATION
> Software implementation is 100% complete and verified. Final go-live requires the College IT Department to allocate server hosting (Linux VPS or on-premises server), an official subdomain (ttendance.gcoek.ac.in), and an institutional SMTP relay account (ms-alerts@gcoek.ac.in).

## 11. Contributing & Governance

Contributions to the Attendance Management System are strictly governed by the 5-step Shotgun Impact Protocol and Conventional Commits. Review [CONTRIBUTING.md](CONTRIBUTING.md) and the [Developer Guide](docs/developer-guide/CODEBASE_GUIDE.md) prior to submitting pull requests.

For security disclosures, please consult [SECURITY.md](SECURITY.md).

---

## 12. Institutional Licensing & Ownership

The repository includes a standard [MIT License template](LICENSE) drafted for **Government College of Engineering (GCOE), Kolhapur**. 

> [!NOTE]
> **Institutional Governance Notice**: Formal software licensing, intellectual property ownership, and release permissions are subject to official administrative review and ratification by the Principal and College Governing Body of GCOE Kolhapur prior to public deployment or open-source distribution.
