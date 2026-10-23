# College Attendance Management System (AMS)

An institutional-grade, server-authoritative attendance tracking and statutory compliance platform engineered for **Government College of Engineering (GCOE), Kolhapur**.

[![Backend Pytest Suite](https://img.shields.io/badge/Backend%20Pytest-236%20Passed-success?style=for-the-badge&logo=pytest)](backend/tests/)
[![Frontend Vitest Suite](https://img.shields.io/badge/Frontend%20Vitest-34%20Passed-success?style=for-the-badge&logo=vitest)](frontend/)
[![Playwright E2E Suite](https://img.shields.io/badge/Playwright%20E2E-5%20Passed%20(42%20Screenshots)-success?style=for-the-badge&logo=playwright)](docs/testing/E2E_TEST_COVERAGE.md)
[![Django Framework](https://img.shields.io/badge/Django-5.2%20REST-092E20?style=for-the-badge&logo=django)](https://www.djangoproject.com/)
[![React 18 + TypeScript](https://img.shields.io/badge/React%2018-TypeScript%20SPA-61DAFB?style=for-the-badge&logo=react)](frontend/)
[![License](https://img.shields.io/badge/License-MIT%20Institutional-blue?style=for-the-badge)](LICENSE)

---

## 1. Executive Overview

The **College Attendance Management System (AMS)** replaces manual paper attendance registers and uncoordinated spreadsheets with an auditable, high-security, and disconnection-tolerant web platform tailored to the statutory requirements of Indian state engineering colleges:

- **Statutory 75% Attendance Compliance (RULE-ATT-001)**: Server-authoritative computation automatically flags students falling below mandatory university attendance limits without rounding leniency.
- **Privacy-by-Design Roster Entry**: Classroom rosters mask Permanent Registration Numbers (PRNs), displaying only the **Student Name and the last 4 digits** (e.g., `Amit Patil ···4012`) to prevent unauthorized identification during mobile classroom marking.
- **Passwordless Institutional Email OTP**: Eliminates compromised passwords through time-limited 6-digit numeric OTPs delivered to institutional `@gcoek.ac.in` email addresses with brute-force rate-limiting.
- **Disconnection-Tolerant Offline Sync**: Classroom attendance can be marked offline by faculty via IndexedDB client-side drafts; synchronization uses UUID idempotency keys to ensure at-most-once commits upon network reconnection.
- **24-Hour Hybrid Correction Workflow**: Faculty can directly self-correct attendance records within a 24-hour window; adjustments beyond 24 hours require formal Head of Department (HOD) review and append-only audit logging.
- **Multi-Format Statutory Reporting**: Generates pixel-perfect A4 printable PDFs (`ReportLab`), formatted Word reports (`.docx`), and administrative CSV exports with official department signatures.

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
| **Test Automation** | Pytest, Vitest, Playwright | Modern | 236 Backend pytest, 34 Frontend vitest, 5 Playwright E2E suites |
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

## 5. Prerequisites & Quickstart Setup

### Prerequisites
- **Python**: 3.11 or higher
- **Node.js**: 18.0 or higher (LTS recommended)
- **Git**: 2.30 or higher

### Local Development Setup (Windows PowerShell / Linux / macOS)

#### Terminal 1: Backend Service
```powershell
# 1. Clone repository & enter project directory
git clone https://github.com/Sonu0011Blue/attendance_management_system.git
cd attendance_management_system/backend

# 2. Create and activate virtual environment
python -m venv venv
.\venv\Scripts\Activate.ps1   # On Linux/macOS: source venv/bin/activate

# 3. Install Python dependencies
pip install -r requirements.txt

# 4. Verify system configuration
python manage.py check

# 5. Launch Django development server (Port 8000)
python manage.py runserver 127.0.0.1:8000
```

#### Terminal 2: Frontend Service
```powershell
# 1. Navigate to frontend directory
cd attendance_management_system/frontend

# 2. Install NPM dependencies
npm install

# 3. Launch Vite development server (Port 5173)
npm run dev
```

Open your browser and navigate to **`http://localhost:5173`**.

---

## 6. Fast 3–5 Minute Evaluator Demo Script

Follow this step-by-step walkthrough to experience the entire system workflow:

```
[1. Quick Login] -> [2. Faculty Cockpit] -> [3. Offline Draft] -> [4. HOD Approval] -> [5. Statutory Report]
```

1. **Quick Role Login**:
   - Access `http://localhost:5173/login`.
   - Click **Demo Faculty Login** (auto-fills faculty credentials and bypasses live email delivery).
2. **Faculty Classroom Marking Cockpit**:
   - On the Faculty Dashboard, select the today's scheduled lecture: **Data Structures & Algorithms (Div A)**.
   - Observe the privacy-preserving roster: PRNs are masked to 4 digits (e.g., `···4012`).
   - Click **Mark All Present**, then click a single student to toggle them to **Absent**.
3. **Disconnection Resilience & Draft Persistence**:
   - Disconnect your internet connection or toggle browser DevTools Offline mode.
   - Continue toggling student attendance. Notice the instant **Unsaved Draft Saved to IndexedDB** indicator.
   - Re-enable the network and click **Finalize Attendance**. The batch submits idempotently.
4. **HOD Review & Correction Approval**:
   - Click your profile icon and switch to **Demo HOD Role**.
   - Navigate to `/hod/approvals`. View pending correction requests submitted older than 24 hours.
   - Click **Approve**. The record updates and an immutable security audit event is logged.
5. **Statutory 75% Deficiency Export**:
   - Navigate to `/hod/reports` and select **Third Year (TE) - Semester V**.
   - Click **Generate Statutory Report**. Inspect the table highlighting students strictly below 75.0%.
   - Click **Export PDF** to view the pixel-perfect A4 printable institutional report.

*For full evaluation details, see the [Comprehensive Quick Demo Guide](docs/user-guides/QUICK_DEMO_GUIDE.md).*

---

## 7. Automated Testing & Verification

The repository maintains an automated test pyramid with 100% passing status across all tiers:

```powershell
# 1. Run Backend Automated Pytest Suite (236 Tests)
cd backend
python -m pytest tests/ -v

# 2. Run Timetable Concurrency & SQLite Lock Tests
python -m pytest tests/test_timetable_concurrency.py -v

# 3. Run Frontend Vitest Component Suite (34 Tests)
cd ../frontend
npm test

# 4. Run End-to-End Playwright Browser Verification
npx playwright test
```

### Verification Evidence & Test Summary

| Test Category | Framework | Count | Status | Notes |
|---|---|---|---|---|
| **Backend Unit & Logic** | `pytest` + `pytest-django` | 236 | **PASS** | Tests 75% rule, transfer mark preservation, RBAC |
| **Frontend Unit & State** | `Vitest` + `Testing Library` | 34 | **PASS** | Tests IndexedDB draft persistence, modal safety |
| **End-to-End Browser** | `Playwright` Headless | 5 Suites | **PASS** | 14 routes exercised across Desktop/Tablet/Mobile |
| **Screenshot Audit** | PNG Evidence on Disk | 42 | **VERIFIED** | Full visual trace saved in `frontend/test-results/` |
| **System Health Check** | Django System Check | Pass | **PASS** | 0 errors, 0 warnings |

---

## 8. Master Documentation Sitemap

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

## 9. Staging Readiness & External Dependency Notice

> [!IMPORTANT]
> **Staging Deployment Status**: `BLOCKED — EXTERNAL DEPENDENCY`
> Staging container configurations and local verification (`deploy/docker-compose.staging.yml`) pass all automated health checks. However, public DNS reachability for `ams-staging.gcoek.ac.in` is currently blocked awaiting campus IT network allocation and firewall whitelist approval from Government College of Engineering, Kolhapur.

---

## 10. Contributing & Governance

Contributions to the Attendance Management System are strictly governed by the 5-step Shotgun Impact Protocol and Conventional Commits. Review [CONTRIBUTING.md](CONTRIBUTING.md) and the [Developer Guide](docs/developer-guide/CODEBASE_GUIDE.md) prior to submitting pull requests.

For security disclosures, please consult [SECURITY.md](SECURITY.md).

---

## 11. Institutional License

The College Attendance Management System is licensed under the [MIT Institutional License](LICENSE) for Government College of Engineering (GCOE), Kolhapur.
