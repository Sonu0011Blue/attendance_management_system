# College Attendance Management System (AMS) — Remediation Roadmap

> [!IMPORTANT]
> **Superseded:** For the authoritative system assessment, gap register, and completion roadmap, see [docs/roadmap/README.md](../roadmap/README.md) and [AMS_FINAL_DEFINITION_OF_DONE.md](../roadmap/AMS_FINAL_DEFINITION_OF_DONE.md).

**Document ID:** `AMS-DOC-QA-011`  
**Revision:** 2.0 (Authoritative Phased Remediation Plan)  
**Date:** 2026-10-22  
**Target Architecture:** Django 5.2 / React 18 / PostgreSQL 15 / Docker Staging  

---

## 1. Roadmap Strategy & Execution Philosophy

This roadmap translates all **24 outstanding unresolved findings** (16 deferred canonical + 2 out of scope + 6 newly discovered technical debt items) into an ordered, five-phase remediation plan.

```mermaid
flowchart TD
    P1["Phase 1: Pre-Production Security & RBAC Isolation (Blocker)"] --> P2["Phase 2: CI Matrix, Playwright & Dead-Letter Alerting"]
    P2 --> P3["Phase 3: Architecture Decoupling & Tooling Refinements"]
    P3 --> P4["Phase 4: Scalability, Bulk Chunking & Conflict UI"]
    P4 --> P5["Phase 5: Institutional Capabilities & SSO"]
```

---

## 2. Phase-by-Phase Remediation Breakdown

### Phase 1 — Security Hardening & Authorization Boundaries (Pre-Production Blocker)
*Goal: Enforce strict multi-tenant departmental boundaries and eliminate token exfiltration vectors before public Internet deployment.*

| Priority | ID | Task Description | Affected Files | Effort | Dependencies | Acceptance Criteria |
| :---: | :--- | :--- | :--- | :---: | :--- | :--- |
| **P1** | **`NEW-01`** | **Enforce Faculty Division Boundary on Summary & Metrics** | `backend/apps/attendance/views.py` | **S** | None | `DivisionAttendanceSummaryView` and `StudentAttendanceMetricView` return HTTP 403 Forbidden when requested by a faculty member not assigned to that division. Verified in `test_rbac.py`. |
| **P1** | **`NEW-02`** | **Enforce Department Isolation on HOD Correction Review** | `backend/apps/corrections/views.py` | **XS** | None | `ReviewCorrectionView` rejects correction review requests with HTTP 403 if the session's division department does not match the reviewing HOD's department. |
| **P1** | **`SEC-01`** | **HttpOnly Cookie Authentication Migration** | `backend/apps/accounts/`, `frontend/src/lib/api.ts`, `frontend/src/store/AppStore.tsx` | **M** | CORS | Tokens stored in `HttpOnly`, `SameSite=Strict`, `Secure` cookies. `credentials: 'include'` on all client requests. CSRF token validation active on all mutating endpoints. Existing 131 tests pass. |
| **P2** | **`NEW-03`** | **Emit AuditEntry on Roster Finalization** | `backend/apps/attendance/services.py` | **XS** | None | `record_roster_attendance` logs an immutable `AuditEntry` when `finalize=True`, capturing actor, session ID, client IP, and marked student count. |
| **P3** | **`NEW-06`** | **Configure DRF View-Level Throttling** | `backend/config/settings.py` | **XS** | None | `UserRateThrottle` (120/min) and `AnonRateThrottle` (30/min) active in `REST_FRAMEWORK` settings. Exceeding limits returns HTTP 429. |
| **P3** | **`PROD-02`** | **Holiday-Aware Correction Window** | `backend/apps/corrections/services.py` | **S** | Timetable | 24-hour auto-approval window excludes timetable blackout dates and institutional weekends. |

---

### Phase 2 — Testing Automation & CI Parity
*Goal: Guarantee complete browser acceptance and dead-letter queue verification on every pull request.*

| Priority | ID | Task Description | Affected Files | Effort | Dependencies | Acceptance Criteria |
| :---: | :--- | :--- | :--- | :---: | :--- | :--- |
| **P2** | **`TEST-01`** | **Frontend Component Unit Tests (Vitest)** | `frontend/package.json`, `frontend/src/components/**/*.test.tsx` | **M** | npm deps | Vitest and React Testing Library configured in `frontend/`. 20+ isolated component tests verifying form validation, roster state, and offline status indicators. |
| **P2** | **`TEST-02`** | **Playwright Browser Matrix Job in CI** | `.github/workflows/ci.yml` | **S** | Runner quota | GitHub Actions runs headless Chromium Playwright tests (`test_browser_acceptance.py` and `test_live_browser_integration.py`) on PRs to `main`. |
| **P2** | **`NEW-04`** | **Outbox Dead-Letter Alerting & Admin Summary** | `backend/apps/notifications/services.py` | **S** | None | When outbox items reach `max_retries=3`, a `logger.critical` alert is logged and an admin summary outbox item is queued. |

---

### Phase 3 — Architecture Decoupling & Tooling Refinements
*Goal: Simplify frontend state management and increase Codebase Intelligence precision.*

| Priority | ID | Task Description | Affected Files | Effort | Dependencies | Acceptance Criteria |
| :---: | :--- | :--- | :--- | :---: | :--- | :--- |
| **P2** | **`ARCH-02`** | **Decouple AppStore React Context** | `frontend/src/store/` | **M** | Frontend | `AppStore.tsx` split into `AuthContext`, `AttendanceContext`, and `SyncQueueContext`. Coarse re-renders eliminated. All user flows pass browser testing. |
| **P2** | **`CBINT-01`** | **DRF Serializer AST Visitor for Shotgun** | `scripts/codebase/shotgun.py` | **S** | None | AST visitor inspects serializer model bindings for dynamic querysets, raising dynamic endpoint impact confidence scores. |

---

### Phase 4 — Scalability, Bulk Ingestion & Conflict UI
*Goal: Ensure high throughput during campus-wide enrollment and provide visual conflict reconciliation.*

| Priority | ID | Task Description | Affected Files | Effort | Dependencies | Acceptance Criteria |
| :---: | :--- | :--- | :--- | :---: | :--- | :--- |
| **P2** | **`DATA-02` & `NEW-05`** | **Chunked Student Import with Dry-Run Mode** | `backend/apps/students/services.py` | **S** | None | `parse_student_file` supports `dry_run=True` pre-validation and uses `bulk_create` in batches of 500 records. |
| **P2** | **`DATA-03`** | **PostgreSQL Timetable Exclusion Constraints** | `backend/apps/timetable/models.py` | **M** | PostgreSQL | `ExclusionConstraint` using `btree_gist` across `(room, day_of_week, tsrange)` and `(faculty, day_of_week, tsrange)` deployed for PostgreSQL staging. |
| **P2** | **`PERF-01`** | **Materialized Daily Attendance Rollup** | `backend/apps/attendance/models.py`, `services.py` | **M** | None | `DailyAttendanceRollup` summary table incrementally updated upon session finalization. Dashboard queries execute in sub-100ms. |
| **P3** | **`PERF-02`** | **HTTP Cache Headers for Master Data** | `backend/apps/academics/views.py`, `rooms/views.py` | **XS** | None | Master endpoints return `Cache-Control: public, max-age=3600` with ETag validation. |
| **P1** | **`RELIAB-01`** | **Offline Sync Visual Conflict Resolution UI** | `frontend/src/components/attendance/` | **M** | Frontend | Interactive modal displaying side-by-side roster marks when a sync receives HTTP 409 Conflict. |
| **P3** | **`DEP-01`** | **Hash-Pinned Dependency Lockfile** | `requirements.lock` | **XS** | pip-tools | Production builds verify exact SHA-256 dependency hashes. |
| **P3** | **`FE-01`** | **Virtualized Scrolling for Large Rosters** | `frontend/src/components/attendance/StudentRosterTable.tsx` | **S** | npm deps | Virtualized rendering active for rosters exceeding 60 rows. |

---

### Phase 5 — Institutional Capabilities & Long-Term Policy
*Goal: Multi-semester historical tracking and campus-wide SSO.*

| Priority | ID | Task Description | Affected Files | Effort | Dependencies | Acceptance Criteria |
| :---: | :--- | :--- | :--- | :---: | :--- | :--- |
| **P1** | **`DATA-01`** | **Formal DivisionEnrollment Model** | `backend/apps/students/models.py`, `attendance/services.py` | **L** | Migration | `DivisionEnrollment(student, division, enrolled_at, departed_at)` model deployed. Attendance calculations bounded by exact calendar dates. |
| **P4** | **`DOC-02`** | **Disaster Recovery Runbook** | `docs/04-deployment/DISASTER_RECOVERY_RUNBOOK.md` | **S** | None | Step-by-step restoration verification runbook published and tested against PostgreSQL staging dump. |
| **P2** | **`PROD-01`** | **Student Leave Application Portal** | `backend/apps/attendance/`, `frontend/` | **L** | College Policy | Students submit medical/OD certificates; faculty and HOD approve; attendance recalculated. |
| **P4** | **`PROD-03`** | **Institutional Single Sign-On (OAuth2)** | `backend/apps/accounts/` | **M** | Cloud OAuth | Google Workspace / Microsoft 365 login integrated alongside email OTP. |
