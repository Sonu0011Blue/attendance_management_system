# AMS — Roadmap Phase Acceptance Matrix (independent, commit `df81e3c`)

Verification date: 2026-11-30 · Task IDs refer to the [Master Implementation Roadmap](AMS_MASTER_IMPLEMENTATION_ROADMAP.md).

**Legend:** **VC** VERIFIED COMPLETE · **IV** IMPLEMENTED BUT INSUFFICIENTLY VERIFIED · **PC** PARTIALLY COMPLETE · **F** FAILED (defect found, or acceptance criteria contradicted) · **NI** not implemented · **EXT** BLOCKED BY EXTERNAL DEPENDENCY / institutional sign-off.
**Evidence keys:** V01–V15 = security probes ([Security Regression Verification](AMS_SECURITY_REGRESSION_VERIFICATION.md)); CI = run 46366513088; LOCAL = full local suite (458 passed / 1 failed / 4 xfailed / 1 xpassed).
**Commits:** R0/R1 `46291d3`; R2 `7df87ec`; R3 `acd62b6`; R4/R5 `71db3eb`; R5/R7/R8/R10 `8d6a468`; R6 `035c67f`; R7/R8/R12/CI `df81e3c`.

## Phase summary

| Phase | Tracker claim | Independent status | Key reason |
|---|---|---|---|
| R0 | DONE | **PC** | CI green and isolation fixed; quarantine doc inaccurate; 7 working browser tests silently excluded; 1 stale failing test ignored |
| R1 | DONE | **PC** | Core probes fixed; no backfill migration (R1.3); matrix test is 5 hand-written tests, not a generated matrix; matrix unsigned |
| R2 | DONE | **PC** | Locks, audit diffs and the stale check work; correction window not from finalization; no PostgreSQL concurrency proof; trigger untested |
| R3 | DONE | **PC** | Evidence privacy fixed; token hashing, file migration, key rotation, secure defaults and CSP not done; 3 regressions/defects |
| R4 | DONE | **F** | Fabrication removed, but reports still use a different calculation (V13: engine 50% deficient vs executive 0 defaulters) |
| R5 | DONE | **IV** | One green PostgreSQL CI run; no concurrency harness, query review or timezone tests |
| R6 | PARTIAL | **PC** | Models/APIs exist; no frontend; guardian verification bypassed by interventions; import safety not done |
| R7 | PARTIAL | **F** | Workflow bypass via `finalize_department` (V08/V08a); versioning and reconciliation not implemented |
| R8 | PARTIAL | **F** | Unverified guardian / arbitrary staff recipients (V10); still synchronous; delivery states unchanged |
| R9 | DONE (software) | **PC** | Access control fixed; routing fallback unchanged; attachment `mime_type` corrupt; attachments not downloadable |
| R10 | PARTIAL | **PC** | Virtualization verified; static catalog in 19 files; no UI for R6 entities; no `If-Match` |
| R11 | PARTIAL | **NI / PC** | Essentially unchanged since baseline; no PostgreSQL backup or restore drill |
| R12 | DONE (software gate) | **PC** | Coverage 82% met; 20 E2E scenarios, load and concurrency tests absent; stale browser tests |
| R13 | PARTIAL | **PC** | `npm audit` run but misclassified (runtime `react-router-dom` high); `pip-audit` and security review not done; legal review EXT |
| R14–R18 | BLOCKED / PARTIAL | **EXT** | See the [Verification Report §9](AMS_INDEPENDENT_VERIFICATION_REPORT.md#9-r14r18-institutional-blockers) |

## Task-level matrix

### R0 — Baseline

| Task | Status | Evidence | Remaining gap / acceptance |
|---|---|---|---|
| R0.1 CI validator local-only DB check | VC | `scripts/codebase/validate.py`; CI step success | — |
| R0.2 Test isolation (media, backups, `.codebase`) | VC | conftest `tmp_path`; LOCAL left the tree clean, no media writes; CI clean-tree step | — |
| R0.3 Date-independent correction tests | IV | Tests pass on Monday 2026-11-30 (previously failed on Mondays) | Parameterise over 7 weekdays + holiday |
| R0.4 Email-provider-independent notification tests | VC | Pass under console/locmem overrides (LOCAL) | — |
| R0.5 Quarantine documented, strict | **F** | `QUARANTINE.md` claims strict; concurrency test is `strict=False`; 7 tests deselected without quarantine (CI-01); live-browser test ignored and failing | Run all browser tests in CI or quarantine them explicitly |
| R0.6 `NOTIFICATION_DISPATCH_MODE`, staging boot | PC | Settings import OK in polling mode (verified); container build would fail — lock lacks `pyotp`/`cryptography` (CI-05) | Regenerate the lock; build and boot compose |
| R0.7 Superseded-doc banners | IV | Banners added to 06-quality / 10-audits | — |
| R0.8 Required checks in CONTRIBUTING | IV | `CONTRIBUTING.md` | Branch protection not verifiable from the repo |

### R1 — Authorization

| Task | Status | Evidence | Remaining |
|---|---|---|---|
| R1.1 Authorization matrix document | EXT | `docs/requirements/AUTHORIZATION_MATRIX.md` drafted | Institutional sign-off |
| R1.2 Central policy module | PC | `common/policy.py`; defects: wrong escalation field names, nonexistent `obj.slots`, `.record` vs `.attendance_record`, invalid `ESCALATED` status | Fix dead or incorrect branches; unit tests per branch |
| R1.3 Institution backfill + NOT NULL | **NI** | No data migration; FKs still nullable; only `save()` auto-fill on new rows | Backfill migration and constraints |
| R1.4 Attendance / sync policy | VC | V02, V03, V15 | — |
| R1.5 User management | VC | V06 | Soft-delete (SEC-V-08) |
| R1.6 Master data scoping, `Cache-Control: private` | IV | `test_master_data_cross_department_write_blocked_and_cache_private` passes | Not independently probed |
| R1.7 Audit scoping + institution recorded | VC | V07 | — |
| R1.8 Proposal CRUD permissions | VC | V08 (create/delete) | — |
| R1.9 Corrections / escalations list scoping | IV | V05, V12 partial | — |
| R1.10 Generated matrix test (100% of URL patterns) | **PC** | `test_authorization_matrix.py`: 5 hand-written tests; 136 URL patterns/routes exist | Generate from the URL conf |

### R2 — Attendance & correction integrity

| Task | Status | Evidence | Remaining |
|---|---|---|---|
| R2.1 Finalization lock for all roles | VC | V02, V03 | — |
| R2.2 `select_for_update` | IV | Code; no PostgreSQL contention test | PostgreSQL concurrency test |
| R2.3 Per-record audit diffs | IV | Code (`changed_records`); not asserted by an independent probe | Test exact diff contents |
| R2.4 No status coercion | VC | Code + suite | — |
| R2.5 Correction authorization, one open request | VC (policy caveat) | V04; partial unique index | INST-10: HOD direct correction enabled, contrary to the interim default |
| R2.6 Review locking + stale 409 | VC | V05 | PostgreSQL contention test |
| R2.7 Window from finalization + calendar | PC | Calendar used; window still from `record.created_at`; call omits `institution_id` | Measure from `finalized_at`; scope by institution |
| R2.8 PostgreSQL audit trigger | IV | Migration applied in CI | Test UPDATE/DELETE rejection |
| R2.9 Extended statuses | EXT | INST-05 | — |

### R3 — Files, configuration, sessions

| Task | Status | Evidence | Remaining |
|---|---|---|---|
| R3.1 Private evidence + X-Accel | PC | V11 (evidence 404); regressions SEC-V-05 (logos), SEC-V-06 (escalation download) | Fix regressions |
| R3.2 Migrate existing evidence | NI | Legacy files untouched | Migration command |
| R3.3 Escalation/timetable upload validation | **F** | V12 `mime_type` tuple corruption (SEC-V-03); timetable document upload unchanged | Fix and repair data |
| R3.4 Token hashing, lifetimes, sign-out-all | NI | Tracker admits it was deferred | Implement |
| R3.5 Atomic OTP verify | IV | `select_for_update` in `EmailOTP.verify`; no-op on SQLite; no PostgreSQL concurrency test | PostgreSQL test |
| R3.6 Secure defaults, CSP | PC | Only `SECURE_REFERRER_POLICY` added; `DEBUG` defaults True; compose default secrets; no CSP | Implement |
| R3.7 `.dockerignore` | VC | Adds `*.sqlite3*`, `backend/media/`, `backend/data/` | — |
| R3.8 MFA key rotation | NI | — | Implement |

### R4 — Calculation & truthfulness

| Task | Status | Evidence | Remaining |
|---|---|---|---|
| R4.1 Calculation spec | EXT | Drafted; unsigned | INST-05 |
| R4.2 Set-based calculator | NI | Engine unchanged apart from unrounded comparison | Implement |
| R4.3 Golden dataset | NI | 2 tests only | Implement |
| R4.4 All consumers use one calculation | **F** | `reports/services.py` lines 144–221, 1533, 1658, 1750 still record-based with 1-decimal rounding and a 100% default; V13 divergence | Replace |
| R4.5 Remove fabricated data | VC | V14; literals removed | Add a CI grep guard |
| R4.6 Cross-surface equality test | NI | — | Implement |
| R4.7 Performance | NI | — | — |

### R5 — PostgreSQL

| Task | Status | Evidence | Remaining |
|---|---|---|---|
| R5.1 Disposable PostgreSQL compose + scripts | IV | Files exist; not executed locally (driver download needs approval) | Run locally |
| R5.2 Full suite on PostgreSQL in CI | IV | One green run (446 passed) | 3 consecutive runs |
| R5.3 Migrations from zero / reversibility | PC | From zero: yes; reversibility: no | — |
| R5.4 Concurrency harness | NI | Single non-strict xfail test | Implement |
| R5.5 Query review | NI | — | — |
| R5.6 Timezone tests | NI | — | — |

### R6 — Master data & lifecycle

| Task | Status | Evidence | Remaining |
|---|---|---|---|
| R6.1 Faculty Adviser assignments | IV (backend only) | `academics/models.py`, `faculty-advisers` API, used by the policy | Frontend UI; adviser-specific tests |
| R6.2 Time slot definitions | IV (backend only) | `time-slots` API | Frontend still uses static `PERIODS`/`BREAKS` |
| R6.3 Guardian contact model + migration | PC | Model, migration 0006/0007 (legacy → unverified) | Interventions bypass it (SEC-V-02); no UI to verify |
| R6.4 Academic calendar | PC | Model + API; correction clock integration | Institution scoping; session generation not integrated |
| R6.5 Import safety | NI | `operations/services/importer.py` unchanged | Implement |
| R6.6 Rollover rehearsal | NI / EXT | — | Needs data (INST-03) |

### R7 — Timetable workflow

| Task | Status | Evidence | Remaining |
|---|---|---|---|
| R7.1 Formal state machine | **F** | V08/V08a: DRAFT → finalize → publish; faculty can finalize | One enforced transition table |
| R7.2 Optimistic concurrency | PC | V09: stale → 409; no precondition → accepted; frontend doesn't send it | Mandatory precondition; atomic update |
| R7.3 Intra-proposal conflicts | NI | — | — |
| R7.4 Server-side constraints | NI | — | — |
| R7.5 Timetable versioning / effective dating | NI | No `TimetableVersion`/`effective_from` | — |
| R7.6 Session reconciliation on publish | NI | — | — |
| R7.7 Temporary change preserves master | IV | Existing change-request tests pass | — |
| R7.8 HOD privacy in conflict reports | NI | — | — |
| R7.9 Principal dispute path | NI | — | — |

### R8 — Notifications

| Task | Status | Evidence | Remaining |
|---|---|---|---|
| R8.1 Single outbox path | NI | Interventions still send synchronously | — |
| R8.2 Server-resolved verified recipients | **F** | V10 (SEC-V-02) | — |
| R8.3 Templates / rate limits | NI | — | — |
| R8.4 Bulk caps + confirmation token | PC | Cap 100 (hard-coded); no confirmation token; no dry run | — |
| R8.5 Truthful delivery states | NI | `SENT` still used for SMTP acceptance and the console provider | — |
| R8.6 Claim correctness on PostgreSQL | IV | One xpass | Strict, repeated PostgreSQL test |
| R8.7 Both dispatch modes | PC | Setting + polling compose; no celery-mode compose (no Redis service) | — |
| R8.8 Profile communication history | NI | — | — |

### R9 — Escalations

| Task | Status | Evidence | Remaining |
|---|---|---|---|
| R9.1 Case-level access on all mutations | VC | `_assert_case_access`; V12 (unrelated faculty 403) | — |
| R9.2 Deterministic routing | NI | `resolve_academic_hierarchy` still falls back to any HOD / first Principal | — |
| R9.3 Transition table per role | PC | Access check only | — |
| R9.4 Overdue detection | NI | — | — |
| R9.5 Directive acknowledgement audit | NI | — | — |
| R9.6 Confidential attachment visibility / download | **F** | No download endpoint (SEC-V-06); `mime_type` corrupt (SEC-V-03) | — |

### R10 — Frontend

| Task | Status | Evidence | Remaining |
|---|---|---|---|
| R10.1 Remove static catalog | NI | `data/catalog.ts` still imported by 19 files | — |
| R10.2 Roster virtualization | VC | 200 / 500-student Playwright tests pass (LOCAL + CI) | Large-roster draft reload; variable row heights |
| R10.3 UI for new states | NI | Only `MarkAttendance.tsx` changed in the frontend | — |
| R10.4 403/409 actionable errors | NI | — | — |
| R10.5 Accessibility (axe) | NI | — | — |
| R10.6 Remove legacy token reads | NI | Tracker: retained | — |

### R11 — Reliability / backup

| Task | Status | Evidence | Remaining |
|---|---|---|---|
| R11.1 PostgreSQL backup schedule | NI | Pre-existing CLI only; never executed | — |
| R11.2 Automated restore drill | NI | — | — |
| R11.3 Truthful in-app backup | NI | `backup.py` 3-line change; still SQLite-only | — |
| R11.4 Log rotation / PII audit | NI | — | — |
| R11.5 Monitoring / alerts | NI | — | — |
| R11.6 Runbooks | NI | — | — |

### R12 — Testing & E2E

| Task | Status | Evidence | Remaining |
|---|---|---|---|
| R12.1 Rebuild Playwright against the current UI | NI | 4 stale quarantined + 1 stale failing | — |
| R12.2 20 E2E scenarios | NI | — | — |
| R12.3 Negative/concurrency E2E | NI | — | — |
| R12.4 Load test | NI | — | — |
| R12.5 Coverage ≥ 80% / matrix 100% | PC | 82% verified; matrix not generated | — |
| R12.6 Nightly E2E | NI | — | — |

### R13 — Security & privacy

| Task | Status | Evidence | Remaining |
|---|---|---|---|
| R13.1 Dependency scans in CI | PC | `npm audit` run manually; misclassified; no `pip-audit`; nothing in CI | — |
| R13.2 ASVS self-review / pentest | NI | This verification found 9 new or remaining defects | — |
| R13.3 Data inventory | NI | — | — |
| R13.4 Retention configuration | EXT | INST-16 | — |
| R13.5 Privacy notice / legal review | EXT | INST-17 | — |
| R13.6 Secrets management review | NI | Default secrets remain in compose | — |
