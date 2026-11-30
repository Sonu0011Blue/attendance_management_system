# College Attendance Management System (AMS)

> [!IMPORTANT]
> **Superseded:** For the authoritative system assessment, gap register, and completion roadmap, see [docs/roadmap/README.md](../roadmap/README.md) and [AMS_FINAL_DEFINITION_OF_DONE.md](../roadmap/AMS_FINAL_DEFINITION_OF_DONE.md).

## Master Remediation & Deployment Hardening Changelog

**Repository:** `attendance_management_system`  
**Starting Baseline Commit:** `3ae8c88eecedd290cac22c88e4749d96da78bbf0`  
**Milestone Commit:** `533e761001a1c43657378fc7dbfc81bbfe66fc88`  
**Audit & Staging Hardening:** In Working Tree  

---

### [v1.0.0-staging] — October 22, 2026

#### Added
- **Health Check Probe:**
  - Added `apps.common.views.HealthCheckView` exposing `GET /api/v1/health/` returning HTTP 200 `{"status": "healthy", "database": "connected"}` or HTTP 503 when the database is unreachable.
  - Added OpenAPI documentation annotations for `/api/v1/health/`.
  - Added regression test `tests/test_health.py` validating 200 OK and 503 Service Unavailable behavior.
- **Cross-Platform Database Backup & Restore Management Commands:**
  - Added `apps/common/management/commands/backup_database.py` supporting SQLite native online backup API and PostgreSQL `pg_dump -Fc` with automatic `.sha256` checksum generation and integrity verification.
  - Added `apps/common/management/commands/restore_database.py` supporting SHA-256 validation, accidental overwrite protection (`--allow-overwrite`), and SQLite/PostgreSQL restore.
  - Added automated test suite `tests/test_backup_restore_command.py` verifying full backup, checksum verification, tamper rejection, and overwrite safety.
- **Staging Container Infrastructure:**
  - Added `backend/Dockerfile` using Python 3.11-slim, Gunicorn 22.0.0, non-root user isolation (`amsuser`), and internal healthcheck probe.
  - Added `docker-compose.staging.yml` orchestrating PostgreSQL 15, Django backend, and Nginx reverse proxy.
  - Added `deploy/nginx/staging.conf` with TLS termination, security headers (`X-Frame-Options`, `HSTS`, `CSP`), API proxying, and Vite SPA routing.
- **Comprehensive Operational Documentation:**
  - Added `DEPLOYMENT_READINESS_AUDIT.md` answering the 4 core reviewer questions and evaluating Gates A–G.
  - Added `STAGING_DEPLOYMENT_PLAN.md` with complete step-by-step VPS provisioning, secrets configuration, and rollback procedures.
  - Added `POSTGRESQL_COMPATIBILITY_REPORT.md` providing static dialect and ORM analysis.
  - Added `BACKUP_RESTORE_VERIFICATION.md` detailing empirical disaster recovery test results.
  - Added `PRODUCTION_READINESS_CHECKLIST.md` classifying all items by readiness stage.

---

### [v0.9.5-milestone] — Commit `533e761` (October 21, 2026)

#### Fixed & Hardened
- **Data Scoping & RBAC Hardening:**
  - Enforced strict authorization in `LectureSessionViewSet`: non-assigned faculty receive HTTP 403 Forbidden rather than leaking session metadata or returning generic 404s.
  - Restricted faculty queries on `ReportViewSet` and `StudentViewSet` to prevent cross-division information disclosure.
- **Attendance Calculation Rigor:**
  - Refactored `calculate_student_attendance` in `apps.attendance.services` to use union queries across division transfers, preserving historical conducted sessions while excluding unrelated post-transfer sessions.
  - Added explicit handling for lab batch eligibility and zero-conducted session edge cases (returning 100.0% default without firing false deficiency alerts).
- **Offline Synchronization Edge Cases:**
  - Added conflict handling (HTTP 409) and draft preservation when syncing against modified sessions.
  - Enforced idempotency key scoping per faculty user to prevent cross-faculty sync replay.
- **Timetable Generation Robustness:**
  - Added comprehensive blackout date parsing in `generate_semester_sessions`, handling comma-separated lists, exclusion files with comments, duplicate dates, and format validation.
- **Token Maintenance:**
  - Implemented `clean_expired_tokens` management command with `--dry-run` and active token preservation.
