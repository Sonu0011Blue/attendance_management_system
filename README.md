# College Attendance Management System (AMS)

An institutional-grade, server-authoritative web platform engineered for real college operations — automating student attendance recording, curricular tracking, statutory 75% threshold compliance, and official academic document generation.

[![Backend Tests](https://img.shields.io/badge/tests-29%20passed-success)](backend/tests/)
[![Django](https://img.shields.io/badge/Django-5.2+-green.svg)](https://www.djangoproject.com/)
[![React](https://img.shields.io/badge/React-18+-blue.svg)](https://react.dev/)
[![OpenAPI](https://img.shields.io/badge/OpenAPI-3.0-brightgreen.svg)](schema.yml)

---

## 1. What the System Does

The **College Attendance Management System (AMS)** replaces manual paper attendance registers and disjointed spreadsheets with a secure, auditable, and regulatory-compliant digital platform:

- **Server-Authoritative Calculations:** Official attendance percentages, timetable rules, statutory 75% thresholds, permissions, and audit logs are computed strictly on the backend.
- **Offline-First Synchronization:** Classroom attendance can be marked offline by faculty on smartphones/tablets and synchronized via idempotent, conflict-detecting APIs upon reconnection.
- **Privacy-by-Design:** Classroom attendance rosters display only the **Student Name + last 4 digits of PRN** (e.g. `1234 — Rahul Sharma`), shielding full PRNs from routine classroom view.
- **Passwordless Institutional Auth:** Secure Email OTP (6-digit, 10-minute expiry, rate-limited, brute-force protected) with an extensible provider abstraction ready for institutional SSO.
- **Multi-Format Academic Reporting:** Generates pixel-perfect **A4 printable PDFs**, editable **Microsoft Word (`.docx`)** documents with official institutional headers and signatures, and **CSV** data exports.

---

## 2. Current Implementation Status

See the comprehensive [Project Status Matrix](PROJECT_STATUS.md) for full audit details.

- **Backend:** **Production-Ready & Feature Complete** across all 13 domain apps with 29 automated tests (100% pass rate).
- **Frontend:** **Clickable Interactive Prototype** built with React 18 + TypeScript + Vite + Tailwind CSS (`frontend/`) implementing every Faculty, HOD, and Admin screen with annotated DRF endpoint hooks.
- **Design Mockups:** High-fidelity screen designs preserved in [`docs/09-frontend/designs/`](docs/09-frontend/designs/).
- **API Contracts:** Fully specified and validated OpenAPI 3.0 schema ([`schema.yml`](schema.yml)).

---

## 3. Technology Stack

| Layer | Technology | Specification / Purpose |
| :--- | :--- | :--- |
| **Backend Framework** | **Django 5.2+ / DRF 3.18+** | Modular monolith with declarative serializers and object-level permissions. |
| **Frontend Framework** | **React 18+ / TypeScript** | Mobile-responsive touch client with optimistic local updates. |
| **Build & Styling** | **Vite / Tailwind CSS** | Instant local HMR and static production compilation (`dist/`). |
| **Database** | **PostgreSQL 15+ / SQLite** | Relational integrity with ACID constraints (SQLite for local dev & testing). |
| **Document Engines** | **python-docx & ReportLab** | Native Microsoft Word (`.docx`) and pixel-perfect A4 printable PDFs. |
| **Data Ingestion** | **openpyxl** | Ingesting and validating college Excel (`.xlsx`) master student rosters. |
| **Test Runner** | **pytest 9.1+ & pytest-django**| 29 automated tests verifying calculation, auth, sync, and security. |
| **Deployment Target** | **Linux VPS (Hostinger)** | Nginx reverse proxy, Gunicorn WSGI workers, systemd supervision. |

*Full evaluation and architecture trade-offs:* [Technology Stack Specification](docs/02-architecture/TECHNOLOGY_STACK.md) and [ADR-0002](docs/02-architecture/decisions/ADR-0002-technology-stack.md).

---

## 4. System Architecture

```mermaid
flowchart TB
    subgraph Clients ["Client Layer"]
        WebPWA["React 18 / TypeScript Web Client"]
        MobileApp["Future Mobile Client (React Native / Expo)"]
    end

    subgraph Edge ["Ingress & Reverse Proxy"]
        Nginx["Nginx (SSL Termination, Rate Limiting, Static Assets)"]
    end

    subgraph Backend ["Server-Authoritative Core (Django 5.x / DRF)"]
        WSGI["Gunicorn WSGI Workers"]
        AuthSvc["Passwordless Email OTP & RBAC"]

        subgraph DomainModules ["Domain Subsystems"]
            Academics["Academics (Departments, Semesters, Subjects)"]
            Students["Students (Master & PRN Privacy Masking)"]
            Timetable["Timetable (Slots, Sessions & 3-Way Clash Engine)"]
            Attendance["Attendance (Rosters, Lifecycle & 75% Calculator)"]
            Corrections["Corrections (Hybrid 24h & HOD Approval Flow)"]
            Sync["Synchronization (Offline Idempotency & Conflict Handler)"]
            Reports["Reports (A4 PDF, Word .docx & CSV Export)"]
            Notifications["Notifications (Outbox Queue & Email Abstraction)"]
            Audit["Audit (Append-Only Institutional Log)"]
        end
    end

    subgraph Persistence ["Persistence Layer"]
        PGDB[("PostgreSQL 15+ Relational DB")]
    end

    Clients --> Nginx --> WSGI --> AuthSvc --> DomainModules <--> PGDB
```

---

## 5. Main Repository Structure

```text
attendance-management-system/
├── README.md                          # Primary developer entry point
├── CONTRIBUTING.md                    # Contributor workflow and PR guidelines
├── CHANGELOG.md                       # Project version history and milestones
├── PROJECT_STATUS.md                  # Comprehensive subsystem audit matrix
├── .gitignore                         # Repository git ignore rules
├── .env.example                       # Environment configuration template
├── requirements.txt                   # Production backend dependencies
├── pytest.ini                         # Test runner configuration
├── schema.yml                         # OpenAPI 3.0 API specification
│
├── docs/                              # Natural working order documentation
│   ├── README.md                      # Documentation index map
│   ├── 01-requirements/               # Requirements baseline, ambiguity register
│   ├── 02-architecture/               # System topology, tech stack, ADRs
│   ├── 03-database/                   # Database design, ERD, data ownership
│   ├── 04-api/                        # REST contracts, error model
│   ├── 05-development/                # Local setup, coding standards
│   ├── 06-testing/                    # Test strategy, backend test plan
│   ├── 07-deployment/                 # Hostinger guide, backup/recovery
│   ├── 08-operations/                 # Troubleshooting, routine maintenance
│   ├── 09-frontend/                   # React prototype architecture & design mockups
│   └── archive/                       # Historical v0.1 drafts, restart record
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

## 6. Prerequisites

- **Python 3.11+** or **3.12+**
- **Node.js 18+** or **20+** and **npm 9+**
- **Git**
- *(Optional for dev, required for prod)* **PostgreSQL 15+** (SQLite runs out of the box for dev/testing)

---

## 7. Local Development Setup

### 7.1 Backend Setup
```bash
# 1. Create and activate virtual environment
python -m venv venv
source venv/bin/activate       # On Linux / macOS
.\venv\Scripts\Activate.ps1   # On Windows (PowerShell)

# 2. Install dependencies
pip install -r requirements.txt

# 3. Configure environment
cp .env.example .env

# 4. Run migrations and seed sample fixtures
python manage.py migrate
python manage.py seed_development_data

# 5. Start development server
python manage.py runserver
```
The backend API is now running at `http://localhost:8000/api/v1/`.

### 7.2 Frontend Setup
```bash
cd frontend
npm install
npm run dev
```
The frontend prototype will open at `http://localhost:5173/`. Use the persistent preview bar at the top to toggle between Faculty, HOD, and Admin roles.

*Detailed guide:* [Local Development Setup Guide](docs/05-development/DEVELOPMENT_SETUP.md).

---

## 8. Environment Configuration

Key settings in [`.env.example`](.env.example):
- `DEBUG=True` (set `False` in production)
- `SECRET_KEY`: Cryptographic signing secret
- `DATABASE_URL`: Leave empty for SQLite, or configure `postgres://user:pass@host:5432/ams_db`
- `EMAIL_BACKEND`: `apps.notifications.services.email.ConsoleEmailProvider` (dev) or SMTP (prod)

---

## 9. Running Tests

```bash
# Run the complete test suite (from repo root)
pytest

# Run tests with short traceback
pytest --tb=short

# Run Django system checks
python manage.py check
```

---

## 10. Accessing API Documentation

With the backend running:
- **Interactive Swagger UI:** `http://localhost:8000/api/v1/docs/`
- **Raw OpenAPI 3.0 Schema:** `http://localhost:8000/api/v1/schema/` or view [`schema.yml`](schema.yml) directly in the repo.
- **API Overview & Contracts:** [docs/04-api/API_CONTRACTS.md](docs/04-api/API_CONTRACTS.md)

---

## 11. Core Specifications & Links

- **Requirements Baseline (v2.0):** [docs/01-requirements/REQUIREMENTS_BASELINE.md](docs/01-requirements/REQUIREMENTS_BASELINE.md)
- **Ambiguity & Assumptions Register:** [docs/01-requirements/AMBIGUITY_REGISTER.md](docs/01-requirements/AMBIGUITY_REGISTER.md)
- **System Architecture:** [docs/02-architecture/SYSTEM_ARCHITECTURE.md](docs/02-architecture/SYSTEM_ARCHITECTURE.md)
- **Database Design & ERD:** [docs/03-database/DATABASE_DESIGN.md](docs/03-database/DATABASE_DESIGN.md) & [docs/03-database/ERD.md](docs/03-database/ERD.md)
- **Frontend Specs & Designs:** [docs/09-frontend/README.md](docs/09-frontend/README.md)
- **Production Deployment Guide:** [docs/07-deployment/DEPLOYMENT.md](docs/07-deployment/DEPLOYMENT.md)

---

## 12. Deployment Status & Hostinger Prerequisites

Deployment is targeted for a **Hostinger Linux KVM VPS** using Nginx, Gunicorn, and PostgreSQL 15+.<br/>
Before production launch, college IT must verify the subscription tier and configure domain DNS and outbound SMTP.<br/>
*Refer to:* [Hostinger Verification Checklist](docs/07-deployment/HOSTINGER_REQUIREMENTS.md) and [Backup & Disaster Recovery](docs/07-deployment/BACKUP_RECOVERY.md).

---

## 13. Known Limitations & Unresolved Decisions

Active open items are tracked in the [Ambiguity Register](docs/01-requirements/AMBIGUITY_REGISTER.md):
- **Hostinger Tier (AMB-01):** Pending college confirmation whether plan is KVM VPS (optimal) or Shared/Cloud (requires WSGI adaptation).
- **Client Integration:** The React frontend runs on mock data; next milestone is wiring `frontend/src/store/AppStore.tsx` to live DRF endpoints.
- **Student Accounts:** Intentionally excluded in this phase per institutional requirements; students receive passive automated emails only.

---

## 14. Contributing

Please read [CONTRIBUTING.md](CONTRIBUTING.md) and [Coding Standards](docs/05-development/CODING_STANDARDS.md) before submitting pull requests. All contributions must maintain 100% test pass rates and adhere to server-authoritative integrity.
