# College Attendance Management System (AMS) — Engineering Improvement Roadmap

> [!IMPORTANT]
> **Superseded:** For the authoritative system assessment, gap register, and completion roadmap, see [docs/roadmap/README.md](../roadmap/README.md) and [AMS_FINAL_DEFINITION_OF_DONE.md](../roadmap/AMS_FINAL_DEFINITION_OF_DONE.md).

**Document ID:** `AMS-DOC-QA-005`  
**Revision:** 1.0  
**Status:** Approved Implementation Backlog  

---

## 1. Roadmap Architecture & Execution Philosophy

This roadmap translates the 23 findings from the Engineering Findings Register into an ordered, phased implementation plan.

```mermaid
flowchart LR
    P0["Phase 0: Critical Baseline Safety & Secrets"] --> P1["Phase 1: Security Hardening & Correctness"]
    P1 --> P2["Phase 2: CI & Testing Automation"]
    P2 --> P3["Phase 3: Architecture & Build Stabilization"]
    P3 --> P4["Phase 4: Scalability & Reliability"]
    P4 --> P5["Phase 5: Product Capabilities & SSO"]
```

---

## 2. Phased Implementation Breakdown

### Phase 0 — Critical Baseline Safety & Secret Management
*Goal: Ensure staging and production deployments are fully isolated, secure, and fail-safe before live rollout.*

| ID | Item | Expected Benefit | Effort | Dependencies | Acceptance Criteria |
| :--- | :--- | :--- | :---: | :--- | :--- |
| **0.1** | **Mandate Staging `SECRET_KEY` & `.env` Validation** (`SEC-02`) | Eliminates any chance of launching staging/production with default keys. | **XS** | None | Container startup crashes immediately with clear error if `SECRET_KEY` is default or shorter than 50 chars when `DEBUG=False`. |
| **0.2** | **Disaster Recovery Runbook** (`DOC-02`) | Step-by-step restoration verification for operations team. | **S** | None | Published runbook tested against PostgreSQL staging dump. |

---

### Phase 1 — Security Hardening & Core Correctness
*Goal: Eliminate browser token exfiltration vectors and resolve OpenAPI warnings.*

| ID | Item | Expected Benefit | Effort | Dependencies | Acceptance Criteria |
| :--- | :--- | :--- | :---: | :--- | :--- |
| **1.1** | **HttpOnly Cookie Authentication Migration** (`SEC-01`) | Protects session tokens from XSS exfiltration by third-party scripts. | **M** | None | Tokens stored in `HttpOnly`, `SameSite=Strict` cookies; CSRF tokens passed on mutating requests; existing Playwright login tests pass. |
| **1.2** | **OpenAPI Spectacular Enum Overrides** (`SEC-03`) | Clean deployment checks with zero drf-spectacular collision warnings. | **XS** | None | `python manage.py check --deploy` reports 0 `drf_spectacular.W001` warnings. |
| **1.3** | **Holiday-Aware Correction Window** (`PROD-02`) | Prevents weekend expiration of faculty 24-hour correction window. | **S** | Timetable | Auto-approval window calculates 24 hours excluding configured holiday/weekend dates. |

---

### Phase 2 — Test Automation & CI Parity
*Goal: Prevent regressions by running the complete verification suite on every GitHub commit.*

| ID | Item | Expected Benefit | Effort | Dependencies | Acceptance Criteria |
| :--- | :--- | :--- | :---: | :--- | :--- |
| **2.1** | **Frontend Typecheck & Build CI Gate** (`CI-01`) | Prevents committing broken TypeScript or failing Vite builds. | **XS** | None | GitHub Actions executes `npm run typecheck` and `npm run build` on PRs to `main`. |
| **2.2** | **Playwright Browser Matrix Job in CI** (`TEST-02`) | Automated verification of real browser offline caching in CI. | **S** | GitHub runner | CI job runs `test_browser_acceptance.py` with headless Chromium. |
| **2.3** | **Local Pytest Coverage Tooling** (`TEST-03`) | Quantified branch coverage visibility for developers. | **XS** | None | `pytest --cov=apps` runs locally and produces terminal coverage table. |
| **2.4** | **Frontend Component Unit Tests (Vitest)** (`TEST-01`) | Fast, isolated testing of React UI forms and store hooks. | **M** | npm deps | 20+ unit tests running via `npm test` verifying form validation and state logic. |

---

### Phase 3 — Architecture & Build Stabilization
*Goal: Simplify frontend build workflows and decouple store state.*

| ID | Item | Expected Benefit | Effort | Dependencies | Acceptance Criteria |
| :--- | :--- | :--- | :---: | :--- | :--- |
| **3.1** | **Vite Symlink / Directory Junction Fix** (`ARCH-01`) | Seamless building across Windows junctions and symlinks. | **XS** | None | `preserveSymlinks: true` added to `vite.config.ts`; `npm run build` succeeds from both junction and canonical paths. |
| **3.2** | **Modularize `AppStore.tsx` Context** (`ARCH-02`) | Improves frontend render performance and maintainability. | **M** | Frontend | Context divided into `AuthContext`, `AttendanceContext`, and `SyncContext` with zero regression in user flows. |
| **3.3** | **AST Dynamic ViewSet Queryset Analysis** (`CBINT-01`) | Increases confidence score of dynamic DRF endpoints in Shotgun graph. | **S** | None | ViewSet `get_queryset()` inspected by AST visitor; confidence scores updated. |

---

### Phase 4 — Scalability & Operational Reliability
*Goal: Ensure sub-second response times during college-wide peak load.*

| ID | Item | Expected Benefit | Effort | Dependencies | Acceptance Criteria |
| :--- | :--- | :--- | :---: | :--- | :--- |
| **4.1** | **Student CSV Ingestion Chunking** (`DATA-02`) | Fast, non-blocking ingestion of 5,000+ student rosters. | **S** | None | Bulk import uses `bulk_create(batch_size=500)` with `update_conflicts=True`. |
| **4.2** | **Background Notification Scheduler Container** (`RELIAB-02`) | Automatic hourly dispatch of queued attendance alerts. | **S** | Docker Compose | Scheduler container added to staging compose running `process_notification_outbox`. |
| **4.3** | **Materialized Daily Attendance Rollup** (`PERF-01`) | Sub-second dashboard loading across 3,000+ students. | **M** | Attendance | Summary table updated incrementally when sessions are finalized. |
| **4.4** | **HTTP Caching for Master Data** (`PERF-02`) | Eliminates redundant requests for rooms, departments, semesters. | **XS** | None | Master endpoints return `Cache-Control: public, max-age=3600`. |
| **4.5** | **Offline Sync Visual Conflict Resolution UI** (`RELIAB-01`) | Faculty can easily inspect and resolve 409 conflict rosters. | **M** | Frontend | Interactive modal displaying side-by-side roster marks on 409 conflict. |

---

### Phase 5 — Advanced Features & Institutional Capabilities
*Goal: Strategic enhancements for college-wide adoption.*

| ID | Item | Expected Benefit | Effort | Dependencies | Acceptance Criteria |
| :--- | :--- | :--- | :---: | :--- | :--- |
| **5.1** | **Explicit Division Enrollment History Model** (`DATA-01`) | Exact calendar-bounded denominator for mid-semester transfers. | **L** | Migration | `DivisionEnrollment` model deployed with automatic record tracking on division change. |
| **5.2** | **Student Grievance & Leave Application Portal** (`PROD-01`) | Digital paperless submission of medical/OD certificates. | **L** | Policy | Students submit leave requests; faculty/HOD approve; attendance recalculated. |
| **5.3** | **Institutional Single Sign-On (Google Workspace / Microsoft 365)** (`PROD-03`) | One-click login for faculty and students. | **M** | Cloud OAuth | OAuth2 login integrated alongside passwordless email OTP. |

---

## 3. High-Value / Low-Effort Quick Wins

For the immediate next implementation cycle, the following small, high-impact tasks are recommended:
1. **`ARCH-01` (Vite preserveSymlinks):** 1-line configuration in `vite.config.ts` eliminating junction build errors (**XS**).
2. **`CI-01` (Frontend CI check):** Add `npm run typecheck` and `npm run build` to GitHub Actions (**XS**).
3. **`SEC-03` (Spectacular Enum Overrides):** Clean up the 2 OpenAPI deployment check warnings (**XS**).
4. **`TEST-03` (Local Pytest Coverage):** Add `pytest-cov` to local requirements and pytest.ini (**XS**).
5. **`RELIAB-02` (Notification Scheduler):** Add lightweight Ofelia scheduler in docker-compose.staging.yml (**S**).
