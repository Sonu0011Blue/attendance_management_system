# College Attendance Management System (AMS) — Production Readiness Assessment

> [!IMPORTANT]
> **Superseded:** For the authoritative system assessment, gap register, and completion roadmap, see [docs/roadmap/README.md](../roadmap/README.md) and [AMS_FINAL_DEFINITION_OF_DONE.md](../roadmap/AMS_FINAL_DEFINITION_OF_DONE.md).

**Document ID:** `AMS-DOC-QA-012`  
**Revision:** 1.0 (Environment-by-Environment Readiness Assessment)  
**Date:** 2026-10-22  
**Target Architecture:** Django 5.2 / React 18 / PostgreSQL 15 / Docker Staging  

---

## Executive Summary & Readiness Matrix

```
================================================================================
INSTITUTIONAL PRODUCTION VERDICT: NOT READY FOR LIVE STUDENT RECORDS
================================================================================
Environment Tier            Readiness Status        Key Blockers / Outstanding Tasks
--------------------------------------------------------------------------------
1. Local Development        READY                   None (131 tests pass, SQLite baseline intact)
2. Automated Testing        READY                   None (86% line coverage, 0 Django issues)
3. Controlled Staging       CONDITIONALLY READY     Requires secret injection & Ofelia tag pinning
4. Institutional Production NOT READY               Blocked by SEC-01, NEW-01, NEW-02, and VPS Ops
================================================================================
```

---

## 1. Environment-by-Environment Assessment

### Tier 1: Local Development — `READY`
* **What is Ready:**
  - Complete backend Django environment running on Python 3.11 with SQLite.
  - All 131 test items (123 unit/API + 8 Playwright acceptance) execute and pass in 19.47s.
  - Vite frontend development server runs cleanly with HMR.
  - Protected database `backend/db.sqlite3` verified 100% untouched.
* **What is Not Ready:** None for local development purposes.
* **Evidence:** Clean system checks (`python manage.py check` $\rightarrow$ 0 issues), zero migration drift (`makemigrations --check --dry-run` $\rightarrow$ clean).

---

### Tier 2: Automated Testing — `READY`
* **What is Ready:**
  - Automated Pytest test suite with `pytest-django` and `pytest-cov`.
  - Reconciled line coverage of 86% across 2,780 statements.
  - OpenAPI 3.0 schema generation validates with 0 warnings and 0 errors under `--fail-on-warn`.
  - Codebase Intelligence static validator passes 4/4 checks.
  - Frontend typecheck (`tsc --noEmit`) and production bundle compilation (`vite build`) execute with 0 errors.
* **What is Not Ready:**
  - Browser tests (`test_browser_acceptance.py`) are currently ignored in GitHub Actions CI to conserve container runner quotas (`TEST-02`).
* **Prerequisites for Advancement:** Add headless Chromium Playwright matrix job in `.github/workflows/ci.yml`.

---

### Tier 3: Controlled Staging Deployment — `CONDITIONALLY READY`
* **What is Ready:**
  - Multi-container Docker Compose staging architecture (`docker-compose.staging.yml`) defining:
    - `ams-staging-db`: PostgreSQL 15-Alpine with health check probes.
    - `ams-staging-backend`: Gunicorn WSGI container with PostgreSQL drivers.
    - `ams-notification-scheduler`: Ofelia cron container executing outbox processing hourly with `no-overlap` locks.
    - `ams-staging-nginx`: Reverse proxy serving static bundles and forwarding API requests.
  - Security headers active: `X-Frame-Options: DENY`, `SECURE_CONTENT_TYPE_NOSNIFF = True`, and SSL redirect exemptions for `/api/v1/health/`.
  - Application fails fast at startup if `DEBUG=False` and default `SECRET_KEY` is detected.
* **What is Not Ready:**
  1. *Secret Configuration:* Environment variables `SECRET_KEY`, `POSTGRES_PASSWORD`, and `EMAIL_HOST_PASSWORD` must be supplied via staging `.env`.
  2. *Ofelia Version Pinning:* `docker-compose.staging.yml` references `mcuadros/ofelia:latest`. It must be pinned to `v0.3.7`.
  3. *Static Asset Compilation:* `npm run build` must be executed to populate `frontend/dist/` before starting Nginx.
* **Prerequisites for Advancement:** Execute staging deployment runbook on target Linux staging host; verify live outbox dispatch with mock SMTP.

---

### Tier 4: Institutional Production — `NOT READY`
* **Explicit Production Blockers (Must Resolve Before Real Student Data):**
  1. **`SEC-01` (Session Token Storage):** API bearer tokens stored in browser `localStorage` must be migrated to `HttpOnly`, `SameSite=Strict`, `Secure` cookies with Django CSRF token validation.
  2. **`NEW-01` (Faculty Division Boundary):** `DivisionAttendanceSummaryView` and `StudentAttendanceMetricView` must enforce division assignment verification to prevent faculty from inspecting student rosters and deficiency statistics of unassigned divisions.
  3. **`NEW-02` (HOD Multi-Tenancy Boundary):** `ReviewCorrectionView` must verify that the target division belongs to the reviewing HOD's academic department before allowing correction approval.
  4. **Infrastructure & Hosting (`DEVOPS-01`):** Production requires provisioning an Ubuntu 22.04/24.04 Cloud VPS (standard shared hosting like Hostinger is incompatible).
  5. **TLS & Domain Verification:** Public DNS records for college domain and Let's Encrypt TLS certificates must be bound.
  6. **Disaster Recovery (`DOC-02`):** Step-by-step restoration verification runbook must be published and tested against a real PostgreSQL dump.

---

## 2. Risk Matrix for Production Deployment

| Risk Dimension | Risk Level | Evidence & Consequences | Required Action |
| :--- | :---: | :--- | :--- |
| **Authentication & Tokens** | **HIGH** | Bearer tokens in `localStorage` can be read under XSS; 30-day token lifetime. | Migrate to HttpOnly cookies with CSRF validation (`SEC-01`). |
| **Academic Multi-Tenancy** | **HIGH** | Faculty can view summaries for unassigned divisions; HOD can approve foreign department corrections. | Enforce division check on summary views (`NEW-01`) and department check on correction review (`NEW-02`). |
| **Data Integrity (Transfers)**| **MEDIUM** | Mid-semester division transfers count prior sessions in denominator unless backfilled. | Acceptable for staging with manual review; implement `DivisionEnrollment` in Phase 5 (`DATA-01`). |
| **Offline Synchronization** | **MEDIUM** | Finalized session offline sync returns HTTP 409 without visual 3-way merge UI. | Local draft is safe in IndexedDB; build visual conflict modal in Phase 4 (`RELIAB-01`). |
| **Notification Reliability** | **LOW** | 3-retry failure drops outbox item without dead-letter alerting. | Add critical logger alert for exhausted retries in Phase 2 (`NEW-04`). |
| **Operational Scalability** | **LOW** | Ingestion of 5,000+ students runs in row-by-row transaction loop. | Add chunked bulk ingestion in Phase 4 (`DATA-02`, `NEW-05`). |

---

## 3. Summary Assessment

The codebase demonstrates exceptional architectural discipline, comprehensive automated test coverage, and robust business logic protections around legal attendance finalization. However, **it must not be deployed to institutional production with real student records until Phase 1 security and multi-tenancy blockers (`SEC-01`, `NEW-01`, `NEW-02`) are remediated and verified.**
