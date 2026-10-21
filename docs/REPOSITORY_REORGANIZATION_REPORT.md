# Repository Reorganization, Deduplication & Consolidation Report

**Document ID:** REP-REORG-001
**Project:** College Attendance Management System (AMS)
**Date:** October 20, 2026
**Auditor & Maintainer:** Antigravity Senior Software Architect & Codebase Auditor
**Status:** Complete — Ready for Review

---

## 1. Original Repository Structure Summary

Prior to reorganization, the project workspace (`C:\Users\DELL\Downloads\Attendance`) was fragmented into:
1. **`attendance_management_system/`**: The primary Git repository (tracking `git@github-personal:Sonu0011Blue/attendance_management_system.git`, 4 commits: `cec438b` through `9a9c34d`). It contained the Django 5.2/DRF backend, root configuration files, and documentation in unstructured subdirectories (`docs/requirements/`, `docs/architecture/`, etc.), with historical preliminary files in a root-level `archive/` folder. It lacked the recently developed frontend.
2. **`Attendance management/myapp/`**: An extracted secondary working tree (from `Attendance management.zip`) with a single commit on `Parth18Shirke/gcoe-kolhapur-attendance-management.git`. It contained identical backend code plus the **React 18 + TypeScript + Vite + Tailwind CSS** frontend prototype.
3. **`Attendance management/Claude design/`**: 14 high-fidelity PNG mockups exported from the frontend design system.

---

## 2. Final Repository Structure

The entire project has been consolidated into a single, cohesive, natural working order inside `attendance_management_system/`:

```text
attendance_management_system/
│
├── README.md                          # Primary developer entry point
├── CONTRIBUTING.md                    # Contributor workflow and PR guidelines
├── CHANGELOG.md                       # Project version history and milestones
├── PROJECT_STATUS.md                  # Comprehensive subsystem audit matrix
├── .gitignore                         # Repository git ignore rules
├── .env.example                       # Environment configuration template
├── requirements.txt                   # Authoritative production backend dependencies
├── pytest.ini                         # Authoritative root test configuration
├── schema.yml                         # OpenAPI 3.0 API specification
│
├── docs/                              # Natural working order documentation
│   ├── README.md                      # Documentation hub index
│   ├── REPOSITORY_REORGANIZATION_REPORT.md # This comprehensive report
│   │
│   ├── 01-requirements/               # Requirements Baseline & Scope
│   │   ├── README.md
│   │   ├── REQUIREMENTS_BASELINE.md   # Authoritative frozen requirements (v2.0)
│   │   ├── AMBIGUITY_REGISTER.md      # P0–P3 open items and assumptions register
│   │   └── REQUIREMENTS_TRACEABILITY.md # Matrix linking requirements to code and tests
│   │
│   ├── 02-architecture/               # System Topology & Decisions
│   │   ├── README.md
│   │   ├── SYSTEM_ARCHITECTURE.md     # Server-authoritative modular monolith topology
│   │   ├── TECHNOLOGY_STACK.md        # Consolidated tech stack evaluation and rationale
│   │   ├── AUTHENTICATION_ARCHITECTURE.md # Passwordless Email OTP & rate-limiting specs
│   │   ├── OFFLINE_SYNC_ARCHITECTURE.md # Offline roster caching & idempotent synchronization
│   │   └── decisions/                 # Architecture Decision Records (ADRs)
│   │       ├── README.md
│   │       ├── ADR-0001-project-restart-and-clean-baseline.md
│   │       └── ADR-0002-technology-stack.md
│   │
│   ├── 03-database/                   # Data Models & Schemas
│   │   ├── README.md
│   │   ├── DATABASE_DESIGN.md         # Entity specifications, fields, and constraints
│   │   ├── ERD.md                     # Mermaid Entity-Relationship Diagram
│   │   └── DATA_OWNERSHIP.md          # Institutional ERP boundary vs AMS domain
│   │
│   ├── 04-api/                        # Interface Specifications
│   │   ├── README.md
│   │   ├── API_OVERVIEW.md            # REST principles, headers, pagination, auth
│   │   ├── API_CONTRACTS.md           # Canonical endpoint definitions and JSON payloads
│   │   └── ERROR_MODEL.md             # Standardized HTTP error formats
│   │
│   ├── 05-development/                # Developer Onboarding
│   │   ├── DEVELOPMENT_SETUP.md       # Step-by-step local setup for Python/Django and React/Vite
│   │   ├── CODING_STANDARDS.md        # Python/Django and React/TS conventions
│   │   └── CONTRIBUTING.md            # Contributor workflow and guidelines
│   │
│   ├── 06-testing/                    # Quality Assurance
│   │   ├── TEST_STRATEGY.md           # Testing methodology and boundary conditions
│   │   └── BACKEND_TEST_PLAN.md       # Automated pytest suite register (29 tests)
│   │
│   ├── 07-deployment/                 # Production Infrastructure
│   │   ├── DEPLOYMENT.md              # Hostinger Linux VPS, Nginx, Gunicorn, systemd
│   │   ├── HOSTINGER_REQUIREMENTS.md  # Hostinger tier assessment and IT checklist
│   │   └── BACKUP_RECOVERY.md         # Daily automated pg_dump and disaster recovery
│   │
│   ├── 08-operations/                 # Runbooks & Support
│   │   ├── TROUBLESHOOTING.md         # Diagnostic matrix for common errors
│   │   └── MAINTENANCE.md             # Routine maintenance, outbox cron, semester rollover
│   │
│   ├── 09-frontend/                   # Client Application & UI Designs
│   │   ├── README.md                  # React 18 prototype architecture and screen inventory
│   │   └── designs/                   # 14 high-fidelity PNG mockups (Claude design export)
│   │
│   └── archive/                       # Historical Materials & Preserved Lineage
│       ├── README.md                  # Historical archive context guide
│       ├── PROJECT_RESTART.md         # Record of September 27, 2026 clean restart
│       ├── TECHNOLOGY_ARCHITECTURE_DECISION.md # Detailed 17-factor architecture evaluation matrix
│       └── previous-version/          # Preliminary v0.1 SRS, generators, and stitch prototypes
│
├── backend/                           # Django 5.2 / DRF application source
│   ├── manage.py                      # Django management script
│   ├── config/                        # Settings, routing, WSGI/ASGI gateways
│   ├── apps/                          # 13 partitioned domain applications
│   └── tests/                         # Full automated test suite (29 tests)
│
├── frontend/                          # React 18 + TS + Vite + Tailwind client
│   ├── src/                           # Pages, components, store, mock data
│   ├── package.json                   # Client dependencies and build scripts
│   └── vite.config.ts                 # Vite bundler configuration
│
└── scripts/                           # Automation and maintenance utilities
    ├── development/                   # Dev seed scripts
    ├── maintenance/                   # DB backup and outbox processor runners
    └── deployment/                    # Hostinger/Ubuntu systemd setup scripts
```

---

## 3. Duplicate Files Identified & Handled

| Duplicate File | Secondary Location | Disposition & Rationale |
| :--- | :--- | :--- |
| `pytest.ini` | `backend/pytest.ini` | **Removed `backend/pytest.ini`**. Root `pytest.ini` is the single authoritative configuration used by `pytest`. |
| `requirements.txt` | `backend/requirements.txt` | **Consolidated**. Root `requirements.txt` contains the authoritative dependency list; `backend/requirements.txt` references root via `-r ../requirements.txt`. |
| `backend/db.sqlite3` | Untracked root database | **Removed ephemeral file**. Clean migrations and development seed commands recreate test databases on demand. Excluded by `.gitignore`. |
| `docs/frontend/README.md` | `myapp/docs/frontend/README.md` | **Merged**. The `myapp` version contained accurate React 18 prototype specs and resolved a contradiction regarding student login. |
| `archive/previous-version/*` | Root-level folder | **Relocated** to `docs/archive/previous-version/` to keep the repository root clean. |

---

## 4. Files Merged and Consolidated

1. **Technology Decisions:**
   - Source files: `docs/architecture/TECHNOLOGY_STACK.md`, `docs/architecture/TECHNOLOGY_ARCHITECTURE_DECISION.md`, and `docs/decisions/ADR-0002-technology-stack.md`.
   - Action: `docs/02-architecture/TECHNOLOGY_STACK.md` is now the single authoritative document containing the stack table, architectural rationale, evaluation matrix, and links to `ADR-0002`. The historical verbose evaluation text was archived under `docs/archive/TECHNOLOGY_ARCHITECTURE_DECISION.md`.
2. **Frontend Architecture & Mockups:**
   - Source files: `docs/frontend/README.md` (ams), `docs/frontend/README.md` (myapp), and `Claude design/*.png`.
   - Action: Established `docs/09-frontend/README.md` as the authoritative frontend document, housing the 14 UI mockups under `docs/09-frontend/designs/`.
3. **Backend Test Plan:**
   - Source file: `docs/testing/BACKEND_TEST_PLAN.md`.
   - Action: Consolidated test case mapping to reflect the actual 11 test modules and 29 passing automated tests.

---

## 5. Files Removed & Reason for Removal

| Removed File | Reason for Removal |
| :--- | :--- |
| `backend/pytest.ini` | Redundant configuration file that duplicated and conflicted with root `pytest.ini`. |
| `backend/db.sqlite3` | Ephemeral untracked test database artifact. |

*No business logic, migrations, models, or historical records were deleted.*

---

## 6. Files Moved or Renamed (Git-Tracked)

All moves were performed using `git mv` to maintain unbroken commit history:
- `docs/requirements/*` $\rightarrow$ `docs/01-requirements/*`
- `docs/architecture/*` $\rightarrow$ `docs/02-architecture/*`
- `docs/decisions/*` $\rightarrow$ `docs/02-architecture/decisions/*`
- `docs/database/*` $\rightarrow$ `docs/03-database/*`
- `docs/api/*` $\rightarrow$ `docs/04-api/*`
- `docs/testing/*` $\rightarrow$ `docs/06-testing/*`
- `docs/deployment/*` $\rightarrow$ `docs/07-deployment/*`
- `docs/frontend/*` $\rightarrow$ `docs/09-frontend/*`
- `docs/PROJECT_RESTART.md` $\rightarrow$ `docs/archive/PROJECT_RESTART.md`
- `archive/previous-version/*` $\rightarrow$ `docs/archive/previous-version/*`

---

## 7. Broken Links Discovered & Fixed

A programmatic link validation sweep across all Markdown files identified and fixed 4 broken relative links:
1. `docs/07-deployment/DEPLOYMENT.md`: Stale link to `.env.example` fixed to point to `../../.env.example`.
2. `docs/09-frontend/README.md`: Link to client code fixed to point to `../../frontend/`.
3. `docs/09-frontend/README.md`: Link to stitch zip fixed to point to `../archive/previous-version/stitch_college_attendance_management_system.zip`.
4. `docs/09-frontend/README.md`: Link to AppStore fixed to point to `../../frontend/src/store/AppStore.tsx`.

Subsequent verification confirmed **0 broken markdown links** across the entire repository.

---

## 8. Implementation vs. Documentation Discrepancies Discovered

| Topic | Discrepancy Found | Resolution |
| :--- | :--- | :--- |
| **Student Portal** | Early frontend documentation listed a "Student Portal" as Key Front #2. Conflicted with [Requirements Baseline (v2.0)](01-requirements/REQUIREMENTS_BASELINE.md), which specifies that students have no login accounts. | Corrected `docs/09-frontend/README.md` to confirm students have no accounts and receive passive automated email alerts only. |
| **Test Module Structure** | Early test plan listed 12 hypothetical test files. Real test suite consolidated these into 11 high-cohesion files. | Updated `docs/06-testing/BACKEND_TEST_PLAN.md` to accurately catalog all 29 tests across the 11 implemented test files. |
| **Client Status** | Root documentation described client as "Clean baseline, no frontend code". | Integrated the React 18 prototype (`frontend/`) and updated root documentation. |

---

## 9. Tests and Validation Commands Run

The following validation commands were executed from the repository root:

1. **Automated Test Suite:**
   ```bash
   pytest
   ```
   *Result:* **29 passed in 2.60s** (100% pass rate).
2. **Django System Sanity Checks:**
   ```bash
   python manage.py check
   ```
   *Result:* **System check identified no issues (0 silenced)**.
3. **Database Migration Consistency:**
   ```bash
   python manage.py makemigrations --check --dry-run
   ```
   *Result:* **No changes detected** (all models and migrations are 100% consistent).
4. **OpenAPI Schema Validation:**
   ```bash
   python manage.py spectacular --validate
   ```
   *Result:* **OpenAPI 3.0.3 schema successfully validated**.
5. **Internal Documentation Link Check:**
   *Result:* **0 broken links**.

---

## 10. Remaining Issues & Risks

1. **Hostinger Plan Confirmation (AMB-01):** College IT must confirm whether the subscription is KVM VPS (optimal) or Cloud/Shared hosting.
2. **Frontend-to-Backend Wiring:** The React prototype currently uses mock data in `frontend/src/data/`; next step is replacing mock data with API calls to `/api/v1/` in `AppStore.tsx`.

---

## 11. Changes Requiring Human Review Before Git Push

1. **Review Final Git Status:** Staged moves, new documentation files, and integrated `frontend/` directory.
2. **Verification of Remote:** Confirm `origin` (`git@github-personal:Sonu0011Blue/attendance_management_system.git`) is the intended destination before pushing.
