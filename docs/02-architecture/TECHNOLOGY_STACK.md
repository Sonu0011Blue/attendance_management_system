# Technology Stack Specification & Architecture Evaluation

**Document ID:** ARCH-STK-001<br/>
**Project:** College Attendance Management System<br/>
**Status:** Authoritative Technology Baseline<br/>
**Date:** October 2026<br/>
**Formal Decision Record:** [ADR-0002: Selection of Technology Stack](decisions/ADR-0002-technology-stack.md)

---

## 1. Selected Technology Baseline

| Layer | Technology | Version | Purpose & Architectural Justification |
| :--- | :--- | :---: | :--- |
| **Language** | **Python** | 3.11+ / 3.12+ | Rich ecosystem for document generation (`python-docx`, `ReportLab`), robust cryptography, and institutional maintainability. |
| **Backend Framework** | **Django** | 5.2+ | Batteries-included institutional framework: robust ORM migrations, secure authentication base, CSRF/SQLi defense, and admin governance. |
| **API Framework** | **Django REST Framework** | 3.18+ | Declarative serializers, object-level RBAC permissions, standardized response formats, and pagination. |
| **API Specification** | **drf-spectacular** | OpenAPI 3.0 | Automated, schema-compliant OpenAPI generation at `/api/v1/schema/` with interactive Swagger UI at `/api/v1/docs/`. |
| **Primary Database** | **PostgreSQL** | 15+ | Relational integrity, ACID transactions, composite uniqueness constraints, JSONB for immutable audit diffs. |
| **Dev / Test Database**| **SQLite** | In-Memory / Local | Rapid, zero-dependency automated testing execution via `pytest-django`. |
| **Test Runner** | **pytest + pytest-django** | pytest 9.1+, pytest-django 4.14+ | High-speed parameterized testing, fixture factories, and full suite validation (29 automated tests). |
| **Frontend Framework** | **React** | 18+ | Declarative component hierarchy, optimistic offline state handling, mobile-responsive classroom interface. |
| **Frontend Language** | **TypeScript** | 5.0+ | End-to-end type safety matching backend DRF serializers and API contracts. |
| **Build Tool & Bundler**| **Vite** | 5.0+ | Instant HMR development server and optimized static asset compilation to `dist/`. |
| **CSS Styling** | **Tailwind CSS** | 3.4+ | Utility-first responsive design supporting phone-first faculty rosters and desktop-first HOD analytics. |
| **Document Generation** | **python-docx** | 1.1+ | Programmatic creation of official Microsoft Word `.docx` documents with merged timetable cells and signature blocks. |
| **PDF Generation** | **ReportLab** | 4.0+ | Direct rendering of pixel-perfect A4 printable institutional attendance sheets with exact 15mm margins and headers. |
| **Data Ingestion** | **openpyxl** | 3.1+ | Ingesting and validating college-provided Excel (`.xlsx`) student roster master spreadsheets. |
| **Web Server Gateway** | **Gunicorn** | 22+ | Industry-standard WSGI HTTP server for production Python deployments on Linux. |
| **Reverse Proxy** | **Nginx** | Mainline / Stable | SSL/TLS termination, static asset offloading, request rate limiting, and reverse proxying to Gunicorn socket. |
| **Operating System** | **Linux (Ubuntu LTS)** | 22.04 / 24.04 | Standard Linux hosting environment (Hostinger KVM VPS or college server). |

---

## 2. Architectural Principles & Rationale

### 2.1 Server-Authoritative Modular Monolith
The system is architected as an **API-first modular monolith**. All business rules, role authorizations, 75% attendance calculations, timetable clash validations, and audit trails are enforced strictly on the server:
- The client application never calculates official institutional percentages.
- All mutating actions pass through backend domain service layers.
- Modules are partitioned by institutional boundary (`accounts`, `academics`, `students`, `faculty`, `rooms`, `timetable`, `attendance`, `corrections`, `synchronization`, `notifications`, `reports`, `audit`).

### 2.2 First-Class Document Generation
A primary institutional requirement is the automated generation of official college attendance records:
- **Microsoft Word (`.docx`):** Must include official college headers, timetable grids, and signature blocks for faculty, HOD, and Principal. Python's `python-docx` is the premier library for programmatic document manipulation; JavaScript equivalents (`docx` npm package) lack stability for complex table merges and header rules.
- **A4 Printable PDFs:** Built directly via `ReportLab` with fixed margins, ensuring print conformity across all desktop and mobile environments.

### 2.3 Zero Premature Infrastructure Bloat
To ensure smooth deployment on the college's Hostinger environment:
- **No Redis / Celery Dependency:** Background tasks (such as 75% warning emails and batch document builds) operate via a persistent database-backed queue table (`NotificationOutbox`).
- Processing is triggered via standard Linux cron jobs running Django management commands (`python manage.py process_notification_outbox`).
- Eliminates memory brokers, simplifies server monitoring, and prevents server crashes on constrained memory plans.

### 2.4 Offline-First Synchronization Pathway
Faculty take attendance in classroom environments where Wi-Fi or cellular connectivity may be intermittent. Decoupling the frontend into a React/TypeScript client allows:
- Local caching of daily student rosters.
- Touch-optimized roster toggling with zero network latency.
- Submission batches tagged with client-side UUID idempotency keys, replayed to `/api/v1/sync/attendance/` upon reconnection.

---

## 3. Candidate Architectures Evaluated

Four architectures were systematically evaluated against institutional constraints prior to selection:

```mermaid
flowchart TD
    subgraph OptionA ["Option A: Django + DRF + React/TS (Selected)"]
        A_Backend["Python / Django 5.x + DRF"]
        A_Frontend["React 18 / TypeScript SPA"]
        A_Doc["python-docx + ReportLab"]
        A_Deploy["Hostinger VPS (Nginx + Gunicorn)"]
    end

    subgraph OptionB ["Option B: Django Monolith + HTMX (Evaluated)"]
        B_Backend["Django Monolith + Templates"]
        B_Frontend["HTMX / Alpine.js"]
        B_Doc["python-docx + ReportLab"]
    end

    subgraph OptionC ["Option C: NestJS + React/TS (Evaluated)"]
        C_Backend["Node.js / NestJS + TypeORM"]
        C_Frontend["React / TypeScript"]
        C_Doc["docx (npm) - Brittle for complex tables"]
    end

    subgraph OptionD ["Option D: FastAPI + React/TS (Evaluated)"]
        D_Backend["FastAPI + SQLAlchemy"]
        D_Frontend["React / TypeScript"]
        D_Doc["python-docx + ReportLab"]
    end
```

### Comparative Evaluation Summary

| Criterion | Option A (Selected) | Option B (HTMX) | Option C (NestJS) | Option D (FastAPI) |
| :--- | :---: | :---: | :---: | :---: |
| **Institutional Document Generation** | **Superior** (`python-docx`, `ReportLab`) | **Superior** (`python-docx`, `ReportLab`) | **Poor** (Brittle npm docx) | **Superior** (`python-docx`, `ReportLab`) |
| **Classroom Mobile/Touch UX** | **Superior** (Instant touch feedback) | **Medium** (Network roundtrips) | **Superior** (Instant touch feedback) | **Superior** (Instant touch feedback) |
| **Offline-First Sync Capability** | **High** (Local storage & idempotency) | **Low** (Tied to server DOM) | **High** (Local storage & idempotency) | **High** (Local storage & idempotency) |
| **Hostinger Deployability** | **High** (Standard Linux WSGI) | **Highest** (Single service) | **Medium** (Node runtime variations) | **Medium-High** (Uvicorn ASGI) |
| **Out-of-the-Box Security & Admin** | **Highest** (Django ORM, Admin, CSRF) | **Highest** (Django ORM, Admin) | **Medium** (Custom scaffolding) | **Low** (Manual auth/admin boilerplate) |

---

## 4. Trade-offs & Mitigations

1. **Dual Toolchain Overhead (Python & Node):**
   - *Trade-off:* Developing with Django backend and React frontend requires managing two runtime environments during development.
   - *Mitigation:* The frontend compiles to static assets (`dist/`), requiring **zero Node.js runtime in production**. It is served as plain static files by Nginx.
2. **Explicit API Serialization:**
   - *Trade-off:* Data contracts must be maintained in DRF serializers and TypeScript types.
   - *Mitigation:* End-to-end type safety, auto-generated OpenAPI 3.0 schemas via `drf-spectacular`, and clear separation of concerns.

---

## 5. Related Architecture Documents

- [System Architecture](SYSTEM_ARCHITECTURE.md)
- [Authentication Architecture](AUTHENTICATION_ARCHITECTURE.md)
- [Offline Synchronization Architecture](OFFLINE_SYNC_ARCHITECTURE.md)
- [Database Design](../03-database/DATABASE_DESIGN.md)
- [API Contracts](../04-api/API_CONTRACTS.md)
- [ADR-0002: Selection of Technology Stack](decisions/ADR-0002-technology-stack.md)
