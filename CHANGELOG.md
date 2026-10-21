# Changelog

All notable changes to the College Attendance Management System are documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.0.0/), and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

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
