# AMS Project Directory Structure & Organization Handbook

**Institution:** Government College of Engineering, Kolhapur (GCOE Kolhapur)
**System:** Attendance Management System (AMS)
**Last Updated:** October 2026
**Status:** `Verified`

---

## 1. High-Level Repository Architecture

The repository is structured into clear, decoupled domains separating server-authoritative business logic, interactive client-side interfaces, deployment orchestration, and institutional documentation:

```
attendance_management_system/
├── README.md                      # Primary project overview, quickstart & demo guide
├── LICENSE                        # Official MIT institutional license
├── CONTRIBUTING.md                 # Contributor onboarding & PR guidelines
├── CHANGELOG.md                    # SemVer release history & remediations
├── SECURITY.md                     # Vulnerability disclosure & security invariants
├── AGENTS.md                       # AI agent operating guidelines & protected rules
├── .gitignore                      # Git exclusion rules (credentials, scratch, binaries)
├── .env.example                    # Environment variable template with sanitized defaults
│
├── backend/                        # Django 5.2+ REST Framework Server-Authoritative Core
│   ├── config/                     # Settings, WSGI, ASGI, and root URL routing
│   ├── apps/                       # 10 decoupled institutional domain apps
│   │   ├── academics/              # Departments, programs, semesters, divisions, batches
│   │   ├── accounts/               # Custom user model, passwordless OTP, tokens, RBAC
│   │   ├── attendance/             # Roster entry, daily marks, statutory 75% calculation
│   │   ├── audit/                  # Immutable audit trail & compliance logging
│   │   ├── corrections/            # 24h faculty self-correction & HOD approval workflow
│   │   ├── notifications/          # Outbox email queue & Resend SMTP adapter
│   │   ├── reports/                # A4 PDF, Word DOCX, and streaming CSV generators
│   │   ├── rooms/                  # Physical classrooms and laboratories
│   │   ├── students/               # Student master registry & bulk CSV/XLSX import
│   │   ├── synchronization/        # Offline batch sync & conflict resolution engine
│   │   └── timetable/              # Slot allocations, 3-way clash engine, sessions
│   ├── tests/                      # Pytest suite (unit, integration, RBAC, Playwright E2E)
│   ├── manage.py                   # Django management executable
│   └── requirements.txt            # Backend Python dependencies
│
├── frontend/                       # Vite + React 18 + TypeScript SPA Client
│   ├── src/
│   │   ├── components/             # Reusable UI primitives, Shell, ErrorBoundary
│   │   ├── data/                   # Initial catalog & seed structures
│   │   ├── lib/                    # API client, date formatters, IndexedDB storage
│   │   ├── pages/                  # Role-isolated route views (auth, faculty, hod, admin, shared)
│   │   ├── store/                  # AppStore React context & live sync locks
│   │   └── test/                   # Vitest unit, contract, and navigation guard tests
│   ├── public/                     # Static assets, institutional crest, manifest
│   ├── package.json                # Frontend NPM dependencies & scripts
│   ├── tsconfig.json               # TypeScript compiler configuration
│   └── vite.config.ts              # Vite bundling & development server configuration
│
├── docs/                           # Comprehensive Institutional Documentation Package
│   ├── README.md                   # Complete documentation sitemap & navigation index
│   ├── PROJECT_STRUCTURE.md        # Directory responsibilities & file placement rules (this file)
│   ├── PROJECT_CHARTER.md          # Project purpose, objectives, stakeholders & scope
│   ├── requirements/               # Formal IEEE 830 SRS, functional specs, user stories, RTM
│   ├── architecture/               # System overview, security architecture, ADRs, errors
│   ├── diagrams/                   # 12 maintainable Mermaid visual architecture & UML diagrams
│   ├── api/                        # API reference, authentication, error catalog, endpoint matrix
│   ├── data/                       # Data models, data dictionary, protected DB invariant
│   ├── security/                   # Threat model, privacy masking, RBAC controls
│   ├── testing/                    # Test strategy, test cases, Playwright E2E coverage, quality gates
│   ├── deployment/                 # Local setup, staging deployment, production guides, checklists
│   ├── operations/                 # Runbook, backup/restore, troubleshooting, incident response
│   ├── user-guides/                # Step-by-step guides for Admin, HOD, Faculty & Quick Demo
│   ├── developer-guide/            # Codebase guide, conventions, feature addition, testing guide
│   └── 09-frontend/                # Historical E2E defect register & authoritative audit reports
│
├── deploy/                         # Nginx reverse proxy configuration & staging scripts
│   ├── nginx/                      # Staging & production Nginx virtual host configs
│   └── staging-up.sh               # Docker Compose staging startup script
│
├── scripts/                        # Automated maintenance & codebase intelligence CLI
│   ├── codebase/                   # Indexer, Knowledge Graph, and Shotgun Impact Engine
│   └── windows/                    # Docker readiness checks for Windows development
│
├── .codebase/                      # Machine-readable AST index and relationship graph
└── test-results/                   # Ephemeral Playwright screenshots (excluded from Git)
```

---

## 2. Rules for Where New Files Belong

To maintain repository cleanliness and preserve automated test discovery, contributors and AI agents must follow these placement rules:

1. **Backend Code**:
   - New database models must reside in the appropriate domain app under `backend/apps/<domain>/models.py`.
   - Serializers belong in `backend/apps/<domain>/serializers.py`.
   - API endpoints belong in `backend/apps/<domain>/views.py`.
   - Business services and calculations belong in `backend/apps/<domain>/services.py`.
   - Never place business logic directly in root `manage.py` or `config/`.
2. **Backend Tests**:
   - Every new feature or bugfix requires an automated test in `backend/tests/test_<domain>.py`.
   - Tests must run against isolated in-memory databases (`:memory:`). Never run tests against `backend/db.sqlite3`.
3. **Frontend Code**:
   - Page views scoped to a single role belong in `frontend/src/pages/<role>/` (`auth`, `faculty`, `hod`, `admin`).
   - Shared screens (404, 403, Reports) belong in `frontend/src/pages/shared/`.
   - Shared reusable UI widgets (buttons, badges, modals, drawers) belong in `frontend/src/components/ui.tsx`.
   - API client calls must be added as typed methods in `frontend/src/lib/api.ts`.
4. **Documentation**:
   - Formal technical specifications belong in the corresponding topic directory under `docs/` (`requirements/`, `architecture/`, `api/`, `data/`, `deployment/`, etc.).
   - Architecture Decision Records must be added to `docs/architecture/` with a sequential ADR ID.
   - User walkthroughs belong in `docs/user-guides/`.
5. **Scratch & Temporary Files**:
   - Ad-hoc debugging scripts must be placed in `scratch/` (which is ignored by Git).
   - Test screenshots and videos must be written to `test-results/` (which is ignored by Git).
   - Never commit `.sqlite3` databases, `.env` files, or local IDE metadata.
