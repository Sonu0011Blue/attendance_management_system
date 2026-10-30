# Changelog

All notable changes to the College Attendance Management System are documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.0.0/), and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

---

## [2.3.0] - 2026-10-30
### Added
- **Collaborative Institutional Timetable Planning & Room Coordination**:
  - Departmental timetable proposal and coordination workflows for HODs.
  - Institute Office shared room inventory, availability tracking, and allocation engine.
  - Real-time multi-department collision detection across faculty, divisions, laboratory batches, and physical rooms.
  - Faculty scheduling preference submission, slot acceptance, and structured rejection with reasons.
  - Reversible temporary schedule changes vs. authoritative permanent schedule allocations.
  - Conflict escalation protocol and final schedule publication workflows.
- **Asynchronous Transactional Outbox (Celery + Redis)**:
  - Distributed asynchronous notification dispatch using transactional `on_commit` hooks.
  - Configurable exponential retry backoff (`[30s, 120s, 480s, 1920s, 7680s]`).
  - Periodic Celery Beat recovery sweeps for missed and abandoned processing leases.
  - Role-gated notification queue health monitoring endpoint at `GET /api/v1/notifications/health/`.
  - Pinned `celery==5.4.0` and `redis==5.2.1` in `requirements.txt` and `requirements.lock`.
- **Production Deployment Readiness Documentation Suite**:
  - `docs/deployment/PRODUCTION_READINESS_AUDIT.md`: Complete framework, database sequence, and invariant audit.
  - `docs/deployment/INFRASTRUCTURE_REQUIREMENTS.md`: Sizing matrix, network topology, and College IT questionnaire.
  - `docs/deployment/PRODUCTION_DEPLOYMENT_GUIDE.md`: Comprehensive step-by-step Linux VPS and on-premise server deployment runbook.
  - `docs/deployment/ENVIRONMENT_VARIABLES_REFERENCE.md`: Complete Twelve-Factor configuration specifications.
  - `docs/deployment/PRODUCTION_GO_LIVE_CHECKLIST.md`: Pre-flight, execution, and post-deployment acceptance checklist.
- **Repository Organization & Cleanup**:
  - Consolidated loose historical audit reports from repository root to `docs/10-audits/`.
  - Relocated contextual verification script to `scripts/maintenance/`.
  - Updated root `.env.example` with comprehensive Celery, Redis, MFA, and backup templates.
  - Synchronized `requirements.lock` with production dependencies.

### Changed
- Expanded automated backend test suite to **274 passed tests** (including 22 notification reliability tests, 18 collaborative timetable tests, and 12 change request tests).
- Expanded automated frontend test suite to **124 passed tests** across 22 test files.

---

## [2.2.0] - 2026-10-23
### Added
- **Comprehensive E2E Playwright Browser Verification Suite**:
  - Full end-to-end browser tests across Desktop (1920×1080), Tablet (1024×768), and Mobile (375×812) viewports.
  - Multi-role verification covering Admin, HOD, and Faculty workflows across 14 interactive application routes.
  - 42 high-resolution visual evidence audit screenshots capturing full UI interactions.
- **Industry-Standard Documentation Suite**:
  - IEEE 830-compliant Software Requirements Specification (`docs/requirements/SRS.md`) with stable requirement IDs (`FR-AUTH-001`, `FR-ATT-001`, etc.).
  - 12 comprehensive Mermaid diagrams (`docs/diagrams/README.md`) covering System Context, Use Cases, Class Model, ERD, Component Architecture, Auth Sequence, Marking Sequence, 24h Hybrid Correction Sequence, Activity Diagram, State Machine, Deployment Topology, and DFD with Trust Boundaries.
  - Complete REST API Reference (`docs/api/API_REFERENCE.md`) with RFC 7807 Error Catalog.
  - Enterprise Data Dictionary (`docs/data/DATA_DICTIONARY.md`) and Database Integrity safeguards.
  - Role-specific User Guides (`docs/user-guides/`) for Faculty, HOD, and Administrator personas.
  - Fast 3–5 minute Quick Demo Walkthrough Script (`docs/user-guides/QUICK_DEMO_GUIDE.md`).
  - Operational Runbooks, Disaster Recovery, Backup & Restore procedures (`docs/operations/`).

### Changed
- Expanded automated backend test suite from 29 to **236 pytest test cases**, achieving 100% pass rate.
- Expanded frontend automated test suite to **34 unit and component test cases**.
- Updated root `README.md` with complete architecture overview, copyable setup commands, and role demo guides.

### Fixed
- **SQLite Concurrency & Timeout**: Configured database connection timeout and serialized write transactions to prevent `database is locked` errors during concurrent timetable and attendance submissions.
- **Attendance Draft Protection**: Ensured durable offline draft persistence in IndexedDB with multi-choice navigation modals (Keep, Discard, Save).
- **Serializer Robustness**: Handled missing or non-persisted session lifecycle state cleanly with explicit fallback defaults while preserving genuine database error bubbling.
- **Strict Division Transfer Mark Preservation**: Ensured union queries retain historical marks across division promotions.

---

## [2.1.0] - 2026-10-20
### Added
- Integrated React 18 + TypeScript + Vite + Tailwind CSS clickable frontend prototype into `frontend/`.
- Added 14 high-fidelity design mockups into `docs/09-frontend/designs/`.
- Added operational scripts under `scripts/development/`, `scripts/maintenance/`, and `scripts/deployment/`.
- Added `CONTRIBUTING.md`, `PROJECT_STATUS.md`, `docs/05-development/DEVELOPMENT_SETUP.md`, `CODING_STANDARDS.md`, `docs/08-operations/TROUBLESHOOTING.md`, and `MAINTENANCE.md`.

### Changed
- Reorganized entire documentation repository into a numbered, chronological structure (`docs/01-requirements/` through `docs/09-frontend/`).
- Consolidated overlapping technology evaluation documentation into [Technology Stack](docs/02-architecture/TECHNOLOGY_STACK.md).
- Updated test plan documentation to accurately reflect all 29 automated tests across 11 test modules.
- Retired legacy root `docs/archive/previous-version/` to `docs/docs/archive/previous-version/`.

### Fixed
- Fixed documentation contradiction in frontend documentation regarding the student portal: confirmed students have no accounts and receive automated emails only.
- Fixed configuration duplication between root and backend folders.

---

## [2.0.0] - 2026-10-04
### Added
- Complete production-ready Django 5.2 / DRF backend across 13 domain apps.
- Passwordless Email OTP authentication with rate limiting and brute force protection.
- Timetable conflict detection engine across faculty, division, and rooms.
- Server-authoritative 75% calculation engine and conservative attendance lifecycle.
- Hybrid attendance corrections (faculty self-service $\le 24\text{h}$, HOD approval $> 24\text{h}$).
- Multi-format institutional reporting: pixel-perfect A4 PDF (`ReportLab`), formatted Word `.docx` (`python-docx`), and CSV export.
- Offline synchronization endpoint with UUID idempotency keys.
- Comprehensive automated test suite (29 tests passing with 100% success rate).
- OpenAPI 3.0 specification auto-generated via `drf-spectacular` (`schema.yml`).

---

## [1.0.0] - 2026-09-27
### Changed
- Complete repository cleanup and baseline restart from clean engineering foundation (ADR-0001).
- Archived exploratory v0.1 drafts, preliminary document generators, and unverified assumptions to `docs/archive/previous-version/`.
- Established frozen Requirements Baseline (v2.0) and modular documentation structure.

---

## [0.1.0] - 2026-09-06
### Added
- Initial project conception, preliminary Software Requirements Specification (SRS) review draft, and exploratory document generation scripts.
