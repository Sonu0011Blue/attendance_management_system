# AMS — Master Implementation Roadmap

Assessment date: 2026-11-30 · Baseline `main` @ `860a6d7`
Inputs: [Assessment](AMS_COMPLETE_SYSTEM_ASSESSMENT.md) · [Gap Register](AMS_GAP_REGISTER.md) · [Verification Plan](AMS_MASTER_VERIFICATION_PLAN.md)

## 0. How to use this roadmap

- Phases are ordered by **dependency**, not by the suggested order in the original brief. Notable changes from that order:
  - **Test/CI baseline first (R0).** Nothing else can be verified while CI is red and the suite mutates the repository.
  - **Authorization before features (R1–R3).** Most defects found are access-control defects in features that already exist.
  - **PostgreSQL validation early (R5), not late.** The concurrency fixes in R2/R8 are only meaningful on PostgreSQL.
  - **Calculation unification (R4) before reports and UI work.** Reports, dashboards and notifications all consume it.
- Each phase is split into **implementation units** (`Rn.m`). Each unit is independently mergeable, has its own tests, and must leave CI green.
- **Effort** is in developer-days (d) for one full-stack developer familiar with the codebase. Add 20–30% for review and rework if the team is new to it.
- **Inst.** = institutional involvement required (see [Institutional Action Items](AMS_INSTITUTIONAL_ACTION_ITEMS.md)).
- Every unit's change protocol follows `AGENTS.md` (impact analysis, targeted tests, protected-DB check). Never run migrations, seeds or tests against `backend/db.sqlite3`.

### Dependency graph (phases)

```
R0 Baseline ──► R1 AuthZ & scope ──► R2 Attendance/correction integrity ──► R4 Calculation & reports ──► R10 Frontend
   │               │                     ▲                                       │
   │               ├──► R3 Files/config/session hardening                        ├──► R8 Notifications ──► R9 Escalations
   │               │                                                             │
   └──► R5 PostgreSQL env ───────────────┘ (R2, R7, R8 concurrency tests run here)
                   R6 Master data & student lifecycle ──► R7 Timetable workflow
R11 Ops (backup/monitoring) ◄── R5          R12 E2E acceptance ◄── R1…R11
R13 Security & privacy review ◄── R1…R12    R14 Infra provisioning (institution, parallel from week 1)
R15 Staging ◄── R12, R13, R14 ──► R16 UAT ──► R17 Launch ──► R18 Hypercare & maintenance
```

### Timeline overview (one developer; parallelism noted)

| Weeks | Developer work | Institutional work in parallel |
|---|---|---|
| 1 | R0 | Decisions INST-01…INST-06 requested |
| 2–4 | R1, R5 (R5 can run alongside) | Hosting evaluation, data owners named |
| 5–6 | R2, R3 | Correction/status policy decided (INST-05, INST-10) |
| 7–8 | R4 | Report layout samples provided (INST-18) |
| 9–10 | R6 | Official datasets prepared (INST-03) |
| 11–13 | R7 | Timetable rules and room inventory (INST-08, INST-19) |
| 14–15 | R8, R9 | SMTP provisioned, guardian contact verification process (INST-12, INST-13) |
| 16–17 | R10 | — |
| 18 | R11 | Backup ownership (INST-14) |
| 19–20 | R12, R13 | Legal/privacy review (INST-17) |
| 21 | R15 staging | Server, DNS, TLS ready (R14) |
| 22–25 | R16 UAT (dev on fixes) | Department pilots, sign-offs |
| 26 | R17 launch | Go-live approval |
| 27–30 | R18 hypercare | Operations handover |

**Total developer effort: ≈ 140–170 developer-days through launch (R0–R17, about 28–34 weeks for one developer), plus about 10 days of hypercare (R18).** The phase estimates below sum to 137–170 d. Calendar: about 7–8 months for one developer, or 4.5–5.5 months for two, mostly bounded by institutional decisions and UAT. The week-by-week table above assumes two developers or some overlap of phases; for one developer, stretch it accordingly.

---

## R0 — Project baseline and audit closure

| Field | Detail |
|---|---|
| Objective | A deterministic, isolated test suite and a green CI that actually runs the tests |
| Current status | CI red on 23/23 runs; 12 local failures; tests mutate tracked files and real media |
| Gaps closed | GAP-QA-01, GAP-QA-02, GAP-QA-03, GAP-DOC-01 (partial), GAP-OPS-01 (unblock only) |
| Prerequisites | None |
| Estimated effort | 5–6 d |
| Inst. | No |

**Units**

| Unit | Task | Files likely to change | Done when |
|---|---|---|---|
| R0.1 | Make `scripts/codebase/validate.py` treat the protected-DB check as **local-only** (skip with a notice when the file is absent and `CI=true`) | `scripts/codebase/validate.py`, `.github/workflows/ci.yml` | CI passes step 1 |
| R0.2 | Isolate test side effects: autouse fixture setting `MEDIA_ROOT` and backup dirs to `tmp_path`; `test_codebase_intelligence` writes to a temp dir; sort keys in index output | `backend/tests/conftest.py`, `scripts/codebase/indexer.py`, `knowledge_graph.py`, tests | Full run leaves `git status` clean and creates no files under `backend/media` or `backend/data` |
| R0.3 | Fix date-dependent correction tests (freeze time to a known Wednesday, or compute expected values via the service) | `backend/tests/test_corrections.py` | Tests pass on every weekday (parameterised over 7 dates) |
| R0.4 | Make notification tests set `EMAIL_PROVIDER`/`EMAIL_HOST*` explicitly via `settings` fixture | `backend/tests/test_notifications.py` | Pass regardless of the developer's `.env` |
| R0.5 | Quarantine (mark `xfail(strict=True)` with a gap reference) the stale browser tests and the SQLite double-delivery test until R10/R8 rewrites them; never silently skip | browser test modules, `test_notification_reliability.py` | Suite green; quarantine list documented in `docs/testing/` |
| R0.6 | Unblock staging boot: introduce `NOTIFICATION_DISPATCH_MODE` (`celery`/`polling`); require a broker only in `celery` mode; staging compose sets `polling` | `config/settings.py`, `docker-compose.staging.yml`, `.env.example` | Settings import succeeds with staging values; compose services healthy |
| R0.7 | Mark superseded status documents with a banner pointing to `docs/roadmap/`; fix wrong path in `KNOWN_LIMITATIONS.md` | `docs/10-audits/*`, `docs/06-quality/*`, `docs/KNOWN_LIMITATIONS.md` | No document claims "production-ready" without linking to the Definition of Done |
| R0.8 | Add branch protection recommendation and a required-checks list to `CONTRIBUTING.md` | `CONTRIBUTING.md` | — |

**Tests required:** full backend suite, frontend suite; a meta-test asserting `git status --porcelain` is empty after the suite (CI step).
**Manual verification:** run the suite twice on a clean clone; confirm the protected DB hash before and after.
**Acceptance criteria:** three consecutive green CI runs; zero repository mutations; the quarantine list contains only items mapped to R8/R10.
**Definition of done:** R0.1–R0.8 merged; CI badge green; quarantine documented.

---

## R1 — Authorization, scope and tenant model

| Field | Detail |
|---|---|
| Objective | One central, fail-closed, object-level authorization policy enforced on every endpoint |
| Current status | Role-only permission classes; inline FACULTY-only checks; fail-open tenant checks (probes P02–P07) |
| Gaps closed | GAP-SEC-01, 02 (authorization part), 06 (permissions part), 07, 09, 10, 12 |
| Prerequisites | R0; decision INST-02 (single vs multi-tenant) — default assumption: **single institution, fail-closed** |
| Estimated effort | 14–18 d |
| Inst. | Yes (INST-02, INST-09, INST-10, INST-11 — role matrix sign-off) |

**Units**

| Unit | Task | Files | Done when |
|---|---|---|---|
| R1.1 | Write the **authoritative role–permission matrix** (resource × action × role × scope) as `docs/requirements/AUTHORIZATION_MATRIX.md`; obtain institutional sign-off | docs | Signed matrix exists |
| R1.2 | Implement `apps/common/policy.py`: `user_scope(user)` (institution, department ids, division ids taught, advised divisions) and `can(user, action, obj)` per object type (Session, AttendanceRecord, Correction, Student, Division, Proposal, EscalationCase, AuditEntry, User). Fail-closed when any scope attribute is missing | `apps/common/policy.py`, `apps/common/permissions.py` | Unit tests for each matrix row |
| R1.3 | Data integrity migration: backfill `institution` on users, students, sessions, slots and departments to the GCOEK institution; enforce NOT NULL where the matrix requires it | migrations in `accounts`, `students`, `timetable`, `academics` | Migration tested on a PostgreSQL copy of demo data |
| R1.4 | Apply the policy to attendance views (roster, initialize, submit, reconcile, metrics, division summary, history) and to sync | `attendance/views.py`, `synchronization/services.py`, `reports/views.py:check_and_get_division_for_user` | Probe P02 is a passing negative regression test |
| R1.5 | User management: scope the queryset; role-grant rules; set the institution on create; audit role changes; protect the last active admin | `accounts/views.py`, `accounts/serializers.py` | Probe P04 negative test passes |
| R1.6 | Academic master data and faculty assignments: department-scoped writes per matrix; `Cache-Control: private` | `academics/views.py`, `faculty/views.py` | Cross-department writes → 403 |
| R1.7 | Audit log scoping; record `institution` (and department where derivable) in `log_audit_entry` | `audit/views.py`, `audit/services.py`, migration | Probe P07 negative test passes |
| R1.8 | Proposal viewset permissions (creation/update/delete by the owning HOD only; faculty read limited to proposals containing their slots) — the state machine itself is in R7 | `timetable/views.py` | Probe P05 negative test passes |
| R1.9 | Corrections list and escalation list/detail scoping via policy | `corrections/views.py`, `escalations/views.py` | — |
| R1.10 | **Authorization contract test suite**: parameterised over every mutating and every object-read endpoint × 6 roles × {own, other department, other institution, unassigned}; generated from the URL conf so new endpoints fail if not registered in the matrix | `backend/tests/test_authorization_matrix.py` | Matrix fully green on SQLite and PostgreSQL |

**Risks:** regressions in UI flows that relied on over-broad access (mitigate: run the frontend suite and the E2E smoke after each unit); scope definition for Faculty Adviser depends on R6.2 (temporarily treat it as "primary assignment" behind the policy).
**Manual verification:** log in as each demo role on a disposable DB and walk the main screens.
**Acceptance criteria:** all probes P02–P07 are negative regression tests that pass; the matrix test covers 100% of URL patterns; no inline `role == 'FACULTY'` checks remain outside `policy.py` (lint grep in CI).
**Definition of done:** R1.1–R1.10 merged, matrix signed by the institution.

---

## R2 — Attendance lifecycle and correction integrity

| Field | Detail |
|---|---|
| Objective | Attendance marks change only through legitimate, locked, fully audited operations |
| Gaps closed | GAP-SEC-02 (lifecycle part), GAP-SEC-03, GAP-ATT-02, GAP-ATT-03, GAP-ATT-05, GAP-AUD-01, GAP-AUD-02, GAP-ATT-04 (after decision) |
| Prerequisites | R1; R5 environment for concurrency tests; decisions INST-05, INST-07, INST-10 |
| Estimated effort | 10–12 d |
| Inst. | Yes (correction authority, holiday calendar, statuses) |

**Units**

| Unit | Task | Done when |
|---|---|---|
| R2.1 | Finalization lock for all roles: any write to a FINALIZED session → 409 `USE_CORRECTION_WORKFLOW` (submit, initialize, sync) | Tests for all 6 roles |
| R2.2 | `select_for_update` on `AttendanceSessionState` in submit/finalize/initialize; move the state read inside the transaction | PostgreSQL parallel-finalize test passes |
| R2.3 | Per-record audit diffs (changed students only, before/after, actor, IP); accurate `old_values` | V-AUD-01 passes |
| R2.4 | Reject unknown/missing statuses in the service (no coercion) | V-ATT-03 |
| R2.5 | Correction authorization via policy; one open correction per record (partial unique index on PostgreSQL); HOD direct-correction behaviour per INST-10 recorded as a distinct type | Probe P03 negative test passes |
| R2.6 | Review locking + stale check (`record.status == original_status` else 409); idempotent double-submit of a review | V-COR-06 |
| R2.7 | Correction window measured from finalization, using the academic calendar (holiday table, R6.4) and configurable hours | Parameterised date tests |
| R2.8 | Database-level audit immutability (PostgreSQL trigger rejecting UPDATE/DELETE on `audit_auditentry`; migration no-op on SQLite) | V-AUD-03 |
| R2.9 | (After INST-05) extended statuses (e.g. OD, ML) with an explicit counting rule in the calculation spec; otherwise record the decision "binary" and close | Decision recorded |

**Acceptance criteria:** no path changes a FINALIZED mark except an approved/authorised correction; every change has an audit diff; the concurrency tests pass 20 consecutive runs on PostgreSQL.

---

## R3 — File security, configuration hardening and session security

| Field | Detail |
|---|---|
| Objective | No sensitive file or token can be obtained without authorisation; secure-by-default configuration |
| Gaps closed | GAP-SEC-04, GAP-SEC-05 (uploads), GAP-SEC-11, GAP-AUTH-01, GAP-AUTH-02, GAP-AUTH-03, GAP-OPS-03 |
| Prerequisites | R1 |
| Estimated effort | 8–10 d |
| Inst. | Partly (session lifetime INST-06; key custody INST-15) |

| Unit | Task | Done when |
|---|---|---|
| R3.1 | Remove `re_path('^media/…', serve)` outside `DEBUG`; split storage into `public/` (logos) and `private/` (evidence); private files served only via authorised views with `X-Accel-Redirect` to an Nginx `internal` location | Probe P10 negative test; Nginx config test |
| R3.2 | Migrate existing evidence files to random names in private storage (management command, dry-run, checksum verified) | Command tested on a copy |
| R3.3 | Escalation and timetable document uploads use `validate_uploaded_evidence`; random names; size limits consistent with Nginx `client_max_body_size` | V-ESC-03 |
| R3.4 | Token hashing at rest (store SHA-256; migration invalidates existing tokens → forced re-login, communicated); do not return the token in the JSON body for cookie (browser) logins; idle + absolute timeout per INST-06; "sign out all sessions" | V-AUTH-06 |
| R3.5 | OTP verify atomic (conditional UPDATE decrementing attempts; single success); settings-driven OTP policy; docs aligned | V-AUTH-02 |
| R3.6 | `DEBUG` defaults to `False`; compose files require secrets (no defaults); CSP, Permissions-Policy, `Referrer-Policy`; HSTS only behind TLS | V-SEC-08 |
| R3.7 | `.dockerignore` excludes `backend/media`, `backend/data`, `*.sqlite3*`; CI step lists image contents and fails on data files | V-OPS-02 |
| R3.8 | MFA key rotation command (re-encrypt secrets), documented custody and loss procedure | V-AUTH-08 |

**Acceptance criteria:** an external scan of the staging host finds no publicly reachable evidence files; tokens are not recoverable from a DB dump; secure headers are present.

---

## R4 — Attendance calculation unification and report truthfulness

| Field | Detail |
|---|---|
| Objective | One calculation, identical results everywhere, no fabricated data |
| Gaps closed | GAP-ATT-01, GAP-RPT-01, GAP-PERF-01 (calculation part) |
| Prerequisites | R2 (statuses frozen); decision INST-05 (threshold comparison & rounding) |
| Estimated effort | 10–12 d |
| Inst. | Yes (sign-off on the calculation specification) |

| Unit | Task | Done when |
|---|---|---|
| R4.1 | Write `docs/requirements/ATTENDANCE_CALCULATION_SPEC.md`: eligible sessions (status CONDUCTED, division/batch/enrollment intervals, electives), numerator, unmarked handling, cancelled/rescheduled, zero-session display ("N/A", not 100%, decided by INST-05), threshold comparison on unrounded values, display rounding | Signed spec |
| R4.2 | Implement a set-based `AttendanceCalculator` (single SQL aggregation per scope: student, division, subject, department, institution) returning unrounded ratios | Unit tests from spec examples |
| R4.3 | Golden dataset fixture (≈200 students, batches, a transfer mid-term, a late joiner, cancelled sessions, a 74.96% student, a zero-session subject) with hand-computed expected results | Fixture + expected JSON |
| R4.4 | Replace calculations in `reports/services.py`, `students/history_services.py`, `notifications/services.py`, `escalations/views.py`, dashboards | Every module uses the calculator |
| R4.5 | Remove fabricated fallbacks (`88.2`, `86.5`, `84.1`, `82.5`, `conducted_count or 68`); explicit empty states; CI grep forbidding numeric literals in analytics outputs | Probe P08 negative test |
| R4.6 | Cross-surface consistency test: API dashboard, profile, statutory report JSON, CSV, PDF text, DOCX text, notification threshold evaluation — all equal for the golden dataset | V-CALC-05 |
| R4.7 | Performance: division summary and defaulter report for 3,000 students < 2 s on PostgreSQL | V-PERF-01 |

---

## R5 — PostgreSQL production validation environment

| Field | Detail |
|---|---|
| Objective | Prove the application on the production database engine |
| Gaps closed | GAP-DB-01; enables verification of GAP-ATT-02, GAP-NOT-03, timetable advisory locks |
| Prerequisites | R0 (can run in parallel with R1) |
| Estimated effort | 5–6 d |
| Inst. | No |

| Unit | Task | Done when |
|---|---|---|
| R5.1 | `docker-compose.test-pg.yml` (PostgreSQL 15, tmpfs volume, random password from env) + `scripts/test/run_pg_suite.sh/.ps1`; install `psycopg2-binary` in dev requirements | One command runs the suite on a disposable PostgreSQL |
| R5.2 | CI: run the **full** backend suite on PostgreSQL (not only timetable) | CI green |
| R5.3 | Migrations from zero on PostgreSQL; `makemigrations --check`; migration reversibility check for the last 10 migrations | — |
| R5.4 | Concurrency test harness using `TransactionTestCase` + threads/processes (parallel finalize, parallel approve, parallel worker claim, parallel slot creation) | Tests pass 20 consecutive runs |
| R5.5 | Query review: `EXPLAIN ANALYZE` for the 10 heaviest endpoints on a 3,000-student/1-semester synthetic dataset; add indexes where needed | Report in `docs/10-audits/` |
| R5.6 | Date/time behaviour: `TIME_ZONE=Asia/Kolkata`, `USE_TZ` — tests around midnight IST and month boundaries | — |

---

## R6 — Academic master data, student lifecycle and Faculty Adviser

| Field | Detail |
|---|---|
| Objective | Reliable master data and student history across semesters and years |
| Gaps closed | GAP-ACA-02, GAP-STU-01, GAP-NOT-02 (data model), supports GAP-FE-02, GAP-ATT-05 |
| Prerequisites | R1; datasets (INST-03), adviser policy (INST-04), calendar (INST-07) |
| Estimated effort | 9–11 d |
| Inst. | Yes |

| Unit | Task |
|---|---|
| R6.1 | Explicit Faculty Adviser assignment per division (with effective dates, history), admin UI and policy integration |
| R6.2 | Period/break master data (`TimeSlotDefinition`) per institution/semester; API for the frontend |
| R6.3 | Guardian contact model (relationship, email, phone, source, `verified_at`, `verified_by`, consent flag) + migration from `parent_email` (unverified by default) |
| R6.4 | Academic calendar (terms, holidays, exam periods) used by the correction window and session generation |
| R6.5 | Import safety: field-level change preview; no status/division changes without an explicit per-row action; required department for subjects; import audit diff; rollback-by-job command |
| R6.6 | Rollover rehearsal on a realistic dataset (PostgreSQL): verify history visibility for promoted, detained and graduated students |

**Acceptance criteria:** importing the official dataset twice is a no-op; a mis-mapped division produces a row error, never a silent move; student history survives rollover (V-STU-04).

---

## R7 — Collaborative timetable and room coordination (workflow semantics)

| Field | Detail |
|---|---|
| Objective | The collaborative workflow behaves exactly as the institutional process, with effective-dated, versioned publication |
| Gaps closed | GAP-SEC-06 (state machine), GAP-TT-01, GAP-TT-02, GAP-TT-03 |
| Prerequisites | R1, R5, R6.2, R6.4; decisions INST-08, INST-19 |
| Estimated effort | 14–16 d |
| Inst. | Yes (process owner sign-off) |

| Unit | Task |
|---|---|
| R7.1 | Formal state machine (`DEPARTMENT_DRAFT → ROOM_VALIDATION → FACULTY_COORDINATION → DEPARTMENT_FINALIZATION → INSTITUTIONAL_REVIEW → PUBLISHED`, plus `NEEDS_REVISION`, `CONFLICT_DETECTED`, `WITHDRAWN`, `REJECTED`, `ESCALATED_TO_PRINCIPAL`) with an allowed transition × role table enforced in one service; every transition audited |
| R7.2 | Optimistic concurrency on proposal edits (`If-Match`/`version` precondition → 409) |
| R7.3 | Intra-proposal conflict detection (slot vs slot in the same proposal) and lab batch overlap tests |
| R7.4 | Server-side constraints: period grid, breaks, session durations, faculty max hours/day, unavailable slots as hard constraints; preferences as soft constraints with explanations |
| R7.5 | Timetable versioning: `TimetableVersion` (division, AY, effective_from, effective_to, source proposal); slots belong to a version; publishing closes the previous version at `effective_from − 1 day` |
| R7.6 | Session reconciliation on publish: future SCHEDULED sessions **without attendance** after `effective_from` are cancelled-by-republish and regenerated; sessions with any attendance or CONDUCTED status are never touched; a report lists every affected session |
| R7.7 | Temporary changes verified not to alter master slots (existing change-request tests extended) |
| R7.8 | Cross-department privacy: conflict reports to a HOD show only "occupied by another department / room unavailable", never another department's subject/faculty detail (unless the policy allows) |
| R7.9 | Principal dispute escalation path for cross-department conflicts |

**Acceptance criteria:** V-TT-01…V-TT-09 pass; a published change effective next Monday leaves this week's sessions and all historical attendance intact.

---

## R8 — Notifications and communication

| Field | Detail |
|---|---|
| Objective | Truthful, authorised, recoverable communications through one delivery path |
| Gaps closed | GAP-SEC-08, GAP-NOT-01, GAP-NOT-03, GAP-OPS-01 (final) |
| Prerequisites | R1, R5, R6.3; decisions INST-01 (broker availability), INST-12, INST-13 |
| Estimated effort | 8–10 d |
| Inst. | Yes |

| Unit | Task |
|---|---|
| R8.1 | Single delivery path: interventions, reminders, OTP (decide: OTP may stay synchronous for latency, but recorded), and threshold alerts all enqueue to the outbox |
| R8.2 | Server-resolved recipients by type; verified guardian contacts only; staff recipients by assignment; reject free addresses |
| R8.3 | Institution-managed templates with preview; limited free text; per-user/per-student rate limits |
| R8.4 | Bulk send: dry-run preview → confirmation token (expires, bound to the selection hash) → enqueue; hard cap per request (INST-13) |
| R8.5 | Delivery states: `QUEUED`, `PROCESSING`, `ACCEPTED_BY_PROVIDER`, `SIMULATED` (console/staging), `FAILED_RETRYING`, `FAILED_PERMANENT`; optional provider webhook for `DELIVERED`/`BOUNCED` |
| R8.6 | Worker claim correctness on PostgreSQL (`UPDATE … RETURNING` / `skip_locked`); idempotency key per message for providers that support it |
| R8.7 | Both dispatch modes (celery/polling) covered by compose, health checks and E2E tests |
| R8.8 | Communication history on the student profile reflects true states |

---

## R9 — Academic escalation workflows

| Field | Detail |
|---|---|
| Objective | Correctly routed, access-controlled escalations with deadlines |
| Gaps closed | GAP-SEC-05 (authorization), GAP-ESC-01 |
| Prerequisites | R1, R3.3, R6.1 |
| Estimated effort | 5–6 d |
| Inst. | Yes (routing policy INST-20) |

Units: R9.1 case-level policy for comment/upload/transition/directive; R9.2 deterministic routing (adviser → HOD of the department → Principal of the institution; explicit error when a role is vacant); R9.3 transition table per role; R9.4 overdue detection task + notifications; R9.5 downward directive acknowledgement and completion audit; R9.6 confidential attachment visibility rules.

---

## R10 — Frontend integration and UX

| Field | Detail |
|---|---|
| Objective | The SPA shows only server data, scales to large rosters and reflects the new authorization and state models |
| Gaps closed | GAP-FE-01, GAP-FE-02, GAP-A11Y-01 |
| Prerequisites | R4, R6.2, R7, R8 APIs |
| Estimated effort | 9–11 d |
| Inst. | No (UAT later) |

Units: R10.1 replace `data/catalog.ts` constants with API data (periods, breaks, rooms, subjects, people, threshold, college branding); keep only pure helpers; R10.2 re-introduce roster virtualization or meet a measured budget (interaction < 100 ms at 500 rows); R10.3 UI for new states (FINALIZED lock message, correction-only path, timetable state machine, delivery states, explicit empty states); R10.4 error handling for 403/409 with actionable messages; R10.5 axe-core checks and keyboard-only marking path; R10.6 remove legacy `ams.auth.token` localStorage reads; stop persisting the user profile beyond what is needed.

---

## R11 — Reliability, monitoring, backup and recovery

| Field | Detail |
|---|---|
| Objective | Proven backups, restores and observability on the production stack |
| Gaps closed | GAP-OPS-02, GAP-OPS-04, GAP-RPT-02 (layout alignment, with the institution) |
| Prerequisites | R5; decision INST-14 |
| Estimated effort | 7–8 d |
| Inst. | Yes |

Units: R11.1 PostgreSQL backup (`pg_dump -Fc`, AES-256-GCM, SHA-256, off-host copy) scheduled, with retention per INST-16; R11.2 automated restore drill into a scratch database with row-count and checksum comparison, weekly; R11.3 in-app backup page reflects real PostgreSQL backups, "verified" only after a restore; R11.4 log rotation, structured JSON logs, PII audit of log statements; R11.5 uptime/health monitoring, error alerting, queue-depth and backup-age alarms; R11.6 runbooks updated (incident, restore, key loss, worker down).

---

## R12 — Automated testing and end-to-end acceptance

| Field | Detail |
|---|---|
| Objective | Evidence that institutional workflows work end-to-end in a browser on the production stack |
| Prerequisites | R1–R11 |
| Estimated effort | 9–11 d |
| Inst. | No |

Units: R12.1 rebuild the Playwright suite against the current UI (stable `data-testid` selectors); R12.2 implement the 20 end-to-end scenarios of the [Verification Plan](AMS_MASTER_VERIFICATION_PLAN.md#4-end-to-end-scenarios) against the compose stack (PostgreSQL, Nginx, worker); R12.3 negative and concurrency scenarios; R12.4 load test (k6 or Locust): 150 concurrent faculty submitting at period change; R12.5 coverage gate (backend ≥ 80% lines on `apps/`, 100% of matrix rows); R12.6 CI nightly job for E2E and load.

---

## R13 — Security, dependency and privacy review

| Field | Detail |
|---|---|
| Objective | Independent confirmation that P0/P1 security gaps are closed; privacy obligations addressed |
| Gaps closed | GAP-PRIV-01, GAP-DEP-01 |
| Prerequisites | R1–R12 |
| Estimated effort | 5–6 d developer + external legal review |
| Inst. | Yes (legal, data owner) |

Units: R13.1 `pip-audit`, `npm audit`, container image scan in CI; R13.2 OWASP ASVS L2-oriented self-review + targeted pentest of auth, IDOR, upload and CSRF; R13.3 data inventory and flow map; R13.4 retention schedule implemented as configuration (no deletion without an approved policy); R13.5 privacy notice text, guardian-communication consent basis, data-principal request handling procedure, breach notification runbook — **reviewed by the institution's legal adviser for the Digital Personal Data Protection Act, 2023 and applicable rules**; R13.6 secrets management review.

---

## R14 — Infrastructure provisioning (institution-led, starts week 1)

Objective: hosting, DNS, TLS, SMTP, backup storage and access are available for staging and production. Tasks and owners are listed in the [Production Readiness Plan](AMS_PRODUCTION_READINESS_PLAN.md) and the [Institutional Action Items](AMS_INSTITUTIONAL_ACTION_ITEMS.md). **The developer must not purchase or provision anything.** Developer effort: 2–3 d (sizing support, provisioning scripts, documentation).

## R15 — Staging deployment

Prerequisites: R12, R13, R14 · Effort: 4–5 d · Inst.: yes (IT access)
Tasks: deploy the compose stack (or systemd) on the staging host; TLS; staging email override active; load the anonymised or official dataset (per INST-03/INST-17); run the full E2E suite against staging; backup + restore drill on staging; security header and public-file scan.
Acceptance: E2E green on staging; restore drill passes; no public evidence files; monitoring alerts tested.

## R16 — Institutional acceptance testing (UAT)

Prerequisites: R15 · Effort: 10–15 d developer support across 2–4 weeks · Inst.: **yes, led by the institution**
Tasks: role-based UAT scripts (from the Verification Plan), one-department pilot for one or two weeks of real timetable and attendance (parallel to the existing process), defect triage (P0/P1 fixed before sign-off), report layout sign-off, training sessions.
Acceptance: signed UAT for each role; pilot attendance reconciled with the paper/legacy register with zero unexplained differences.

## R17 — Production launch

Prerequisites: R16 sign-off; go-live checklist · Effort: 3–4 d · Inst.: yes
Tasks: production deployment; secrets rotation; final data import; smoke test; backup verified within 24 h; communication to staff; rollback plan rehearsed.

## R18 — Post-launch monitoring and maintenance

Effort: 2 weeks of hypercare, then ongoing (≈ 2–4 d/month)
Tasks: daily health review for 2 weeks; weekly restore drills; monthly dependency updates; semester rollover runbook; quarterly access review (user/role audit).

---

## Tasks that can start immediately (no institutional input needed)

R0 (all units), R5 (all units), R1.2–R1.10 assuming single-institution fail-closed (R1.1 sign-off can run in parallel), R3.1–R3.3, R3.6, R3.7, R4.2–R4.5 (spec draft R4.1 prepared by the developer for sign-off), R2.1–R2.4, R2.6, R2.8, R7.1–R7.3 (draft transition table for sign-off).

## Tasks blocked by institutional decisions

| Task | Blocked by |
|---|---|
| R1.1 matrix sign-off; R2.5 HOD direct correction | INST-10, INST-11 |
| R2.7 correction window; R6.4 calendar | INST-07 |
| R2.9 statuses; R4.1 calculation sign-off | INST-05 |
| R3.4 session lifetimes | INST-06 |
| R6.1 Faculty Adviser | INST-04 |
| R6.5 import, R15 data load | INST-03 |
| R7 publication authority | INST-08, INST-19 |
| R8 recipients, bulk caps, provider | INST-12, INST-13, INST-01 |
| R11 backup ownership/retention | INST-14, INST-16 |
| R13 legal review | INST-17 |
| R14–R17 | INST-01, INST-21…INST-25 |
