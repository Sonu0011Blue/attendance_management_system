# AMS — Complete System Assessment

| Field | Value |
|---|---|
| Assessment date | 2026-11-30 |
| Repository state | `main` @ `860a6d7`, working tree clean, in sync with `origin/main` |
| Scope | Entire repository: backend (16 Django apps), frontend (React/Vite SPA), tests, CI, deployment artefacts, documentation |
| Method | Source inspection, executed test suites, targeted authorization probes on a disposable in-memory database, CI history review |
| Protected DB | `backend/db.sqlite3` — SHA-256 `2F5E417D…5802293`, 688,128 bytes — verified unchanged before and after the audit |

> This assessment deliberately does not rely on existing status documents (several state "100%", "production-ready" or "fully verified"). Every conclusion below is backed by code locations, executed tests, or probe results. Where something was not executed, it is labelled **unverified**.

Companion documents: [Feature Completion Matrix](AMS_FEATURE_COMPLETION_MATRIX.md) · [Gap Register](AMS_GAP_REGISTER.md) · [Master Implementation Roadmap](AMS_MASTER_IMPLEMENTATION_ROADMAP.md) · [Master Verification Plan](AMS_MASTER_VERIFICATION_PLAN.md) · [Production Readiness Plan](AMS_PRODUCTION_READINESS_PLAN.md) · [Institutional Action Items](AMS_INSTITUTIONAL_ACTION_ITEMS.md) · [Final Definition of Done](AMS_FINAL_DEFINITION_OF_DONE.md)

---

## 1. Executive summary

AMS is a **large, feature-rich, functioning prototype** with a working Django REST backend (≈27,400 lines in `backend/apps`, 16 apps), a React 18 SPA (22 page groups) and a substantial automated test suite (443 backend tests, 124 frontend tests). Most institutional workflows exist end-to-end in code: OTP and authenticator login, attendance marking with drafts and offline sync, a 24-hour correction window with HOD approval, student history, statutory reports in PDF/DOCX/CSV, collaborative timetable proposals, interventions, escalations, imports, backups and health probes.

It is **not production-ready**. The decisive problems are not missing features; they are **authorization, data-integrity and verification defects** in features that already exist:

1. **Broken access control on core academic records (confirmed by probes).**
   - A HOD from an unrelated department can overwrite an already **finalized** attendance session of another department, with no correction request and no per-record audit (probe P02).
   - A HOD from an unrelated department can **directly apply a correction** to another department's attendance record, which takes effect immediately (probe P03).
   - An institution Administrator can grant any user the global `PLATFORM_ADMIN` role (probe P04).
   - A Faculty member can create and **delete** another department's timetable proposal (probe P05).
   - A HOD can **publish** a timetable straight from `DEPARTMENT_DRAFT`, skipping room validation, faculty coordination and institutional review (probe P06).
   - A HOD can read the whole institution's audit log, including other departments' entries (probe P07).
   - Any faculty member can send an "official" email with arbitrary text to **any external address** from the institutional sender (probe P09).
   - Uploaded correction evidence is downloadable **without authentication** through `/media/` (probe P10). Escalation evidence, stored under its original filename, is exposed in the same way.
2. **Institutional reports display fabricated numbers.** When no data exists, the Principal's executive analytics returns hard-coded trend values (`88.2`, `86.5`, `84.1` for Jul–Sep 2026) and an `82.5%` multi-year fallback (probe P08; `backend/apps/reports/services.py:265-270, 289`).
3. **Attendance percentages are calculated two different ways.** The authoritative engine divides by *conducted sessions*. Reports and history divide by *existing attendance records* and round differently. These diverge whenever a student has no record for a conducted session, and near the 75% boundary.
4. **The verification story does not hold.** CI has failed on all 23 recent runs: the first validation step requires the git-ignored `backend/db.sqlite3`, so the backend and PostgreSQL CI jobs never ran. The locally executed suite has 12 failures. Six browser acceptance tests are stale because the login UI and the roster virtualization they test were changed or removed after they were written. PostgreSQL compatibility has never been demonstrated by an executed run.
5. **The staging deployment cannot start as committed.** `DEBUG=False` now requires `CELERY_BROKER_URL`, but `docker-compose.staging.yml` has no Redis or Celery services and sets no broker (reproduced locally). This also contradicts the earlier documented decision AMB-10 ("no Redis dependency").

**Overall classification: Advanced prototype / pre-staging.** Finishing it requires roughly **140–170 developer-days (28–34 developer-weeks)** of engineering through launch, plus institutional decisions, infrastructure provisioning and a 2–4-week acceptance period (see the [Roadmap](AMS_MASTER_IMPLEMENTATION_ROADMAP.md)).

---

## 2. What was inspected

| Area | Inspected artefacts |
|---|---|
| Git | Branch, status, last 40 commits, CI run history (`gh run list`, failing log of run 41007736836) |
| Configuration | `backend/config/settings.py`, `urls.py`, `celery.py`, `.env` (key names only — values were not read or recorded), `.env.example`, `deploy/production.env.example`, `.dockerignore`, `.gitignore` |
| Backend apps | `accounts`, `institutions`, `academics`, `students`, `faculty`, `rooms`, `timetable`, `attendance`, `corrections`, `notifications`, `reports`, `synchronization`, `audit`, `operations`, `escalations`, `common`: models, serializers, views, services, permissions, URLs, management commands |
| Frontend | `src/lib/api.ts`, `store/AppStore.tsx`, slices, `lib/offlineStorage.ts`, `data/*` catalogs, all page groups (auth, faculty, hod, admin, office, principal, platform, shared) |
| Tests | 45 backend test modules, 22 frontend test files, browser/Playwright modules |
| Deployment | `backend/Dockerfile`, `docker-compose.staging.yml`, `deploy/nginx/staging.conf`, systemd units, maintenance scripts, CI workflow |
| Documentation | Requirements (SRS, open questions, ambiguity register), status and audit reports, deployment guides, known limitations, CHANGELOG, AGENTS.md |

### 2.1 Executed verification (this audit)

| Check | Command / method | Result |
|---|---|---|
| Backend suite (SQLite in-memory, SMTP forced off) | `pytest` (all 45 modules) | **431 passed, 12 failed** in 6 min 22 s |
| Re-run of the 6 non-browser failures with SMTP pointed at an unreachable local port | targeted `pytest` | 3 pass (failures were caused by my console-email override), **3 genuine failures** remain |
| Frontend typecheck | `npx tsc --noEmit` | 0 errors |
| Frontend unit/component tests | `npx vitest run` | **124 passed / 124** (22 files) |
| Frontend production build | `vite build` (output to a scratch directory) | Success |
| Staging settings boot | Settings import with staging env values | **Fails**: `CELERY_BROKER_URL must be configured when DEBUG=False` |
| Authorization probes | 10 throwaway API tests against pytest-django's in-memory DB | 9 confirmed defects, 1 refuted (department creation by faculty is correctly blocked) |
| CI history | `gh run list` | 23 of 23 recent runs **failed** |
| PostgreSQL | — | **Not executed** (no local PostgreSQL; `psycopg2` not installed locally; CI PostgreSQL step never reached) |
| Dependency vulnerability scan | — | **Not executed** (needs network access and new tooling; listed as a roadmap task) |

### 2.2 Side effects observed during testing (and reverted)

- `tests/test_codebase_intelligence.py` **rewrites tracked files** `.codebase/index.json` and `.codebase/knowledge_graph.json` with nondeterministic ordering. I restored both with `git checkout --`.
- Correction, logo and backup tests **write into the real `backend/media/` and `backend/data/backups/`**: they don't isolate `MEDIA_ROOT`. I deleted the nine files my runs created (all dated within the 10:16–10:22 test window), leaving pre-existing files untouched.
- The working tree is clean after the audit, apart from the new `docs/roadmap/` documents and the sitemap update.

---

## 3. Architecture as implemented

```
Browser (React 18 SPA, IndexedDB drafts)
   │  Bearer token header  or  HttpOnly cookie `ams_token` (+ CSRF on unsafe methods)
   ▼
Nginx (staging config: HTTP only, rate-limits OTP and API, serves /static/ and /media/ publicly)
   ▼
Django 5.2 / DRF (Gunicorn) ── TenantContextMiddleware (institution resolution)
   │      16 domain apps, uniform JSON error envelope, correlation-ID logging
   ├── PostgreSQL 15 (intended) / SQLite (dev & tests)
   ├── DatabaseCache (prod) / LocMem (dev)
   ├── Celery + Redis (mandatory when DEBUG=False since v2.3.0)  ← not present in staging compose
   └── Polling notification worker (`run_notification_worker`) + backup scheduler (staging compose)
```

Key architectural facts:

- **Multi-tenancy was added** (`Institution` FK on most models, `PLATFORM_ADMIN` role, `X-Institution-Context` header), although the project charter targets a single institution (GCOEK). Tenant checks are **fail-open**: many guards are written as `if a.institution_id and b.institution_id and a != b` (for example `backend/apps/attendance/views.py:41`), so a missing institution on either side skips the check. Test fixtures create users and records **without** institutions, so the tenant paths are largely untested.
- **Roles**: `PLATFORM_ADMIN`, `ADMIN`, `HOD`, `FACULTY`, `PRINCIPAL`, `INSTITUTE_OFFICE` (`backend/apps/accounts/models.py`). **Faculty Adviser / Class Coordinator is not a role or an explicit assignment.** It is inferred from the first `is_primary` `FacultyAssignment` of a division (`backend/apps/escalations/services.py:110-125`).
- **Authorization style**: most views use `IsAuthenticated` plus inline role checks that restrict only `FACULTY`. Any other role is implicitly allowed. That is the root cause of most access-control findings.
- **Calculation engine**: `calculate_student_attendance` (`backend/apps/attendance/services.py:296`) is the documented single source of truth, but reports re-implement aggregation independently (`backend/apps/reports/services.py`, 2,439 lines).
- **Two notification delivery paths** exist (Celery `on_commit` dispatch and a polling worker), plus a third, **synchronous** path for interventions that bypasses the outbox entirely.

---

## 4. Subsystem assessment summary

The detailed evidence for each subsystem is in the [Feature Completion Matrix](AMS_FEATURE_COMPLETION_MATRIX.md). This section summarises the verdicts.

| # | Subsystem | Verdict | Principal issues |
|---|---|---|---|
| 1 | Authentication (email OTP, authenticator TOTP, recovery codes) | Implemented, partially verified | Tokens stored in plaintext as primary keys; 30-day lifetime; token also returned in the JSON body; OTP verify not atomic; documentation and code disagree on OTP lifetime and attempt limits |
| 2 | RBAC and tenant isolation | **Defective** | Probes P02–P07, P09; fail-open tenant checks; non-faculty roles unrestricted on writes |
| 3 | Academic structure / master data | Implemented, scope defects | HOD can modify any department's programs, divisions, subjects and assignments; `Cache-Control: public` on authenticated responses |
| 4 | Student records and history | Implemented, not fully verified | History metrics mix two calculation methods; import upsert silently re-activates students and moves divisions |
| 5 | Attendance marking lifecycle | Implemented, integrity defects | Finalized sessions can be overwritten by non-faculty roles; no row locking; audit `old_values` hard-coded to `DRAFT`; only Present/Absent statuses |
| 6 | Attendance calculation | Partially consistent | Engine and reports use different denominators and rounding; zero-session default of 100% |
| 7 | Corrections and audit trail | Implemented, authorization defects | No object-level check on submit; HOD/Admin self-apply without review; stale approvals not detected; window ignores holidays; two date-dependent tests fail on Mondays |
| 8 | Timetable and room coordination | Partially implemented | No workflow state guards on publish; faculty can mutate proposals; no effective dating or versioning of master slots; future sessions not reconciled on publish |
| 9 | Notifications and outbox | Implemented, not verified under real broker | Staging lacks a broker; interventions are synchronous; "SENT" means SMTP accepted (or console logged), never "delivered"; concurrent-worker double delivery test fails on SQLite |
| 10 | Interventions / communication | Implemented, abuse risk | Arbitrary recipient addresses; no verified-contact model; no bulk cap or confirmation gate on the server |
| 11 | Escalations | Implemented, authorization defects | Any authenticated user can comment on or upload to any case; no file validation; routing falls back to an arbitrary HOD or principal |
| 12 | Reports and exports | Implemented, correctness defects | Fabricated fallback data; inconsistent calculations; unverified against official layouts (AMB-05 open) |
| 13 | Imports | Implemented, partially verified | Atomic commit and preview exist; upsert semantics unsafe for withdrawn or graduated students; subjects default to the first department |
| 14 | Offline sync | Implemented and tested at unit level | Inherits the attendance authorization defects; real-browser IndexedDB coverage is in stale Playwright tests only |
| 15 | Audit logging | Partially implemented | Immutability enforced only in the ORM; no institution recorded; visible across departments; user and role changes not audited |
| 16 | Backups and recovery | Partially implemented | In-app backup works only for SQLite and marks itself verified without a restore; PostgreSQL backup command exists but was never executed; no restore drill evidence |
| 17 | Deployment and infrastructure | Not deployable as committed | Staging compose fails to boot; no TLS in staging Nginx; `/media/` public; `backend/media` not excluded from the Docker build context |
| 18 | Frontend integration | Mostly integrated, residual static data | Static catalog (periods, breaks, rooms, subjects, people, threshold of 75) used by production pages; virtualization removed |
| 19 | Testing and CI | **Defective** | CI red on every run; 12 local failures; tests mutate the repository; no executed PostgreSQL run |
| 20 | Documentation | Extensive but unreliable | Over-claims completeness; duplicated numbered and named trees; stale numbers (for example "54 tests", "274 tests") |

---

## 5. Most critical issues (top 15)

| Rank | Gap ID | Issue | Evidence |
|---|---|---|---|
| 1 | GAP-SEC-02 | Any non-faculty staff role can write or overwrite **finalized** attendance for any session in the institution, bypassing the correction workflow | Probe P02; `attendance/services.py:79-80`, `attendance/views.py:155-170`, `synchronization/services.py` |
| 2 | GAP-SEC-03 | Correction submission has no object-level authorization; a HOD or Admin of any department applies changes instantly | Probe P03; `corrections/views.py:22-97`, `corrections/services.py:160` |
| 3 | GAP-SEC-01 | An institution Admin can escalate any account to `PLATFORM_ADMIN`; the user list is not scoped by institution; role changes are not audited | Probe P04; `accounts/views.py:176-200`, `accounts/serializers.py:9-24` |
| 4 | GAP-SEC-04 | Evidence files publicly downloadable via `/media/` (Django route and Nginx alias) | Probe P10; `config/urls.py:13`, `deploy/nginx/staging.conf:91` |
| 5 | GAP-RPT-01 | Executive analytics shows fabricated trend data | Probe P08; `reports/services.py:265-270, 289` |
| 6 | GAP-ATT-01 | Two inconsistent attendance percentage calculations | `attendance/services.py:296-453` vs `reports/services.py:138-158, 1520-1550`, `students/history_services.py:109-187` |
| 7 | GAP-SEC-06 | Timetable proposal workflow unguarded: faculty can create, edit and delete; publish allowed from any state | Probes P05, P06; `timetable/views.py:908-1111`, `timetable/proposal_services.py:507` |
| 8 | GAP-SEC-08 | Intervention endpoint sends arbitrary text to arbitrary addresses as the institution | Probe P09; `notifications/intervention_views.py:469-575` |
| 9 | GAP-QA-01 | CI has never passed recently; backend and PostgreSQL tests never ran in CI | `gh run list` (23/23 failures); `scripts/codebase/validate.py` |
| 10 | GAP-OPS-01 | Staging compose cannot boot; architecture conflict between Redis/Celery and AMB-10 | Reproduced settings failure; `docker-compose.staging.yml` |
| 11 | GAP-SEC-07 | HOD can read the whole institution's audit trail; immutability is ORM-only | Probe P07; `audit/views.py`, `audit/models.py:58-66` |
| 12 | GAP-SEC-05 | Escalation attachments and comments: IDOR and unvalidated uploads | `escalations/views.py:296-347` |
| 13 | GAP-ATT-02 | No row locking or stale-state detection in attendance submit and correction approval | `attendance/services.py:77-123`, `corrections/services.py:262-272` |
| 14 | GAP-DB-01 | PostgreSQL correctness never demonstrated | CI logs; no local PostgreSQL |
| 15 | GAP-SEC-09 | Tenant isolation fail-open in multiple views | `attendance/views.py:41`, `reports/views.py:58-66`, `attendance/views.py:269-298`, `escalations/services.py:130-135` |

---

## 6. Requirement conflicts discovered

| ID | Conflict | Sources | Recommended resolution |
|---|---|---|---|
| RC-01 | Background jobs: AMB-10 says "database-backed queue, no Redis"; v2.3.0 makes Redis/Celery mandatory in production | `docs/01-requirements/AMBIGUITY_REGISTER.md` (AMB-10) vs `config/settings.py` (PROD-NOTIFY-01) | Keep the outbox table as the source of truth. Make the broker **optional**: Celery when available, the polling worker as a supported production mode. Decide after the hosting choice (INST-01). |
| RC-02 | OTP policy: AGENTS.md says 5-minute expiry and lockout after 5 failures; code uses 10 minutes and 3 attempts per OTP; the project status doc says 10 minutes, 3 attempts and 3 requests per 15 minutes | `AGENTS.md` §5, `accounts/models.py:EmailOTP` | Institution chooses the policy; then encode it in settings and in one documented place |
| RC-03 | Single institution (charter: GCOEK) vs multi-tenant platform (`PLATFORM_ADMIN`, onboarding UI) | `docs/PROJECT_CHARTER.md` vs `institutions` app | Recommend single-institution deployment with tenant checks made fail-closed; keep the tenant columns; defer the platform features (decision INST-02) |
| RC-04 | Correction authority: AMB-04 says older or finalized corrections require HOD review; code lets HOD/Admin apply instantly with no second party, and lets any HOD apply in any department | AMB-04 vs `corrections/services.py:160` | Institution decides whether HOD self-application is allowed (INST-10); department scoping is mandatory regardless |
| RC-05 | Attendance statuses: binary model "initially" (AMB-09) vs requests for OD, medical and condonation (OQ-ACAD-01) | Ambiguity register, open questions | Institutional decision before UAT; the design must keep the binary model until decided |
| RC-06 | Student threshold: backend threshold configurable per institution; frontend chart hard-codes 75 | `institutions/models.py:95`, `frontend/src/data/catalog.ts:16` | Frontend must read the threshold from the API |
| RC-07 | Virtualization (FE-01) documented as complete; no longer present in the code | `docs/10-audits/*`, `frontend/src` (no `useVirtualizer`) | Re-implement or re-baseline the requirement with a measured performance target |

---

## 7. Strengths worth preserving

- A clean modular-monolith decomposition with services separated from views in most apps.
- A conservative finalization rule (unmarked students block finalization) — `attendance/services.py:125-138`.
- Idempotent offline sync with payload hashing and cross-user replay rejection — `synchronization/services.py`.
- Evidence upload validation with extension, magic-byte and SHA-256 checks for corrections — `corrections/services.py:17-63`.
- Authenticator MFA with encrypted secrets, replay step tracking, lockout and single-use recovery codes enforced by conditional `UPDATE` — `accounts/models.py:UserMFA`, `MFARecoveryCode`.
- Production-mode guards for `SECRET_KEY`, `ALLOWED_HOSTS`, CORS/CSRF wildcards and development flags — `config/settings.py:17-55`.
- A staging email recipient override that fails closed — `notifications/services.py:66-125`.
- Health, readiness and token-protected metrics endpoints; correlation-ID logging with a sensitive-data filter.
- A protected-baseline discipline for `db.sqlite3`, consistently honoured by the code that touches databases.

These are good foundations; the roadmap preserves rather than replaces them.

---

## 8. Conclusion

The fastest reliable path to production is **not** to add features. The order is:

1. Restore a trustworthy test and CI baseline.
2. Close the authorization and integrity defects with a single, centrally enforced policy layer.
3. Unify the attendance calculation and remove fabricated report data.
4. Prove PostgreSQL behaviour and the operational path (broker decision, backups, restore).
5. Finish the timetable workflow semantics.
6. Run institution-led acceptance.

The [Master Implementation Roadmap](AMS_MASTER_IMPLEMENTATION_ROADMAP.md) sequences this work, and the [Final Definition of Done](AMS_FINAL_DEFINITION_OF_DONE.md) defines when AMS can honestly be called production-ready.
