# AMS — Independent Verification Report (commit `df81e3c`)

| Field | Value |
|---|---|
| Date | 2026-11-30 |
| Scope | Claimed completion of roadmap R0–R13 (and the status of R14–R18) |
| Baseline | `main` @ `df81e3c` = `origin/main`; working tree clean; 7 roadmap commits since `860a6d7`, authored 11:05–11:57 IST the same day |
| Method | Diff review (`860a6d7..df81e3c`, 119 non-generated files, +4,956/−391), full local test execution, 15 independent API probes, CI log inspection, `npm audit` |
| Changes made | None to application code, migrations, dependencies or Git history. Only these verification documents and an appended section in the execution tracker |
| Protected DB | `backend/db.sqlite3` SHA-256 `2F5E417D…5802293`, 688,128 bytes — verified before and after |

Detail documents: [Security Regression Verification](AMS_SECURITY_REGRESSION_VERIFICATION.md) · [Test & CI Verification](AMS_TEST_AND_CI_VERIFICATION.md) · [PostgreSQL Verification](AMS_POSTGRESQL_VERIFICATION.md) · [Phase Acceptance Matrix](AMS_ROADMAP_PHASE_ACCEPTANCE_MATRIX.md)

---

## 1. Bottom line

- **Commit `df81e3c` is verified to exist and to pass CI** (one green run, all three jobs).
- **R0–R13 are not complete.** By task, across the 101 R0–R13 tasks in the [Phase Acceptance Matrix](AMS_ROADMAP_PHASE_ACCEPTANCE_MATRIX.md): 15 are verified complete, 15 implemented but insufficiently verified, 15 partially complete, 6 failed, 45 not implemented, and 5 blocked by institutional sign-off. The execution tracker overstates completion: R1–R5, R9 and R12 are marked DONE, but none meets its acceptance criteria in full.
- **The most important security fixes are real and proven**:
  - finalized-attendance overwrite
  - cross-department corrections
  - `PLATFORM_ADMIN` escalation
  - public evidence files
  - audit log scope
  - faculty proposal create/delete
  - cross-institution reads
- **Two P0 findings remain open in a new form**:
  - timetable publication can still bypass the workflow;
  - interventions still reach unverified guardian addresses.
- **The P0 calculation inconsistency also remains open** (GAP-ATT-01).

## 2. Baseline and history

| Check | Result |
|---|---|
| Branch | `main`, up to date with `origin/main` |
| `df81e3c` local and remote | Present locally; `origin/main` contains it |
| Commits since baseline | `46291d3` (R0/R1), `7df87ec` (R2), `acd62b6` (R3), `71db3eb` (R4/R5), `8d6a468` (R5/R7/R8/R10), `035c67f` (R6), `df81e3c` (R7/R8/R12/CI) |
| CI history | The first six roadmap commits **failed** CI; only `df81e3c` is green |
| Uncommitted / untracked | None (before verification) |
| Secrets in Git | `.env`, `email.txt` still git-ignored; no new secrets observed in the diff |

## 3. Security fixes

| Finding | Status |
|---|---|
| Unrelated HOD overwrites finalized attendance | **Proven fixed** (V02, V03) |
| Unrelated HOD applies/approves a correction | **Proven fixed** (V04, V05). Same-department HOD direct correction remains enabled (policy decision INST-10 pending) |
| Admin grants `PLATFORM_ADMIN` | **Proven fixed** (V06), with audit of role changes |
| Correction evidence public | **Proven fixed** (V11) |
| Escalation attachments public | **Access fixed**, but new defects: corrupted `mime_type` and no download endpoint (SEC-V-03, SEC-V-06) |
| HOD audit visibility | **Proven fixed** (V07). Original probe P07 is corrected as invalid evidence; the code finding stood |
| Faculty create/delete other department's proposal | **Proven fixed** (V08) |
| Publication bypasses workflow | **Not fixed** — DRAFT → `finalize_department` → `publish` succeeds; faculty can finalize (SEC-V-01) |
| Arbitrary official emails | **Partially fixed** — external addresses blocked; unverified guardians and arbitrary staff still allowed; bulk falls back to unverified guardians (SEC-V-02) |

Further defects: optional optimistic concurrency (SEC-V-04), broken institution logos (SEC-V-05, regression), legacy evidence not migrated (SEC-V-07), user deletion vs the PostgreSQL audit trigger (SEC-V-08), insecure defaults and missing token hashing (SEC-V-09).

## 4. Attendance correctness

| Requirement | Verdict | Evidence |
|---|---|---|
| One authoritative calculation used consistently | **No** | `reports/services.py` keeps record-based denominators (lines 144–221, 1533, 1658, 1750), 1-decimal rounding and 100% defaults. V13: a student with records for 1 of 2 conducted sessions is **50%, deficient** in the engine, division summary and profile, while executive analytics reports **0 defaulters** |
| Threshold boundary on unrounded values | Engine: **yes** (`unrounded_overall`); reports: compare their own unrounded ratio on a different denominator |
| Rounding consistent | **No** (2 decimals in engine/history/trends vs 1 decimal in several report sections) |
| Missing/unmarked records | Engine counts unmarked conducted sessions as non-attended (per spec); reports ignore them |
| Fabricated analytics removed | **Yes** (V14; literals deleted) |
| Finalized attendance cannot be silently modified | **Yes** (V02, V03; per-record diffs in audit) |

## 5. Timetable workflow

| Requirement | Verdict |
|---|---|
| Draft can't be published prematurely | **Single call: yes. Two calls: no** (SEC-V-01) |
| Room validation / review can't be bypassed | **No** |
| Optimistic concurrency works | Partially — stale `If-Match` → 409; absent precondition accepted; frontend doesn't send it |
| Cross-department conflicts | Existing detection unchanged; tests pass |
| Temporary changes preserve the master timetable | Existing tests pass (unchanged code) |
| Permanent changes preserve history / no retroactive effect | **Not implemented** (no versioning; publish deactivates slots immediately; no session reconciliation) |

## 6. Notifications

| Requirement | Verdict |
|---|---|
| Transactional outbox and `on_commit` dispatch | Present (pre-existing); tests pass |
| Celery/Redis integration | Code present; never run against a real broker in CI or here; no Redis in compose |
| Worker crash recovery, retry/backoff, dead-letter | Pre-existing tests pass |
| Atomic claiming / duplicate mitigation | `select_for_update(skip_locked)`; the only concurrency test is non-strict and nondeterministic. **Exactly-once is not established** |
| Verified recipient allowlist; guardian consent | **Defective** (SEC-V-02) |
| Bulk limits | Cap of 100 per request; no confirmation token or dry run |
| Truthful delivery states | **Not implemented.** States remain `PENDING/PROCESSING/SENT/FAILED/FAILED_PERMANENT`; `SENT` means "SMTP accepted" or "console logged". There is no "delivered" or "unknown outcome" state; interventions are recorded `SENT` synchronously |

## 7. Frontend integration

- Verified: typecheck, 124 unit tests, production build, 200/500-row virtualization (selection survives scroll into the submitted payload).
- **Not complete:**
  - Only `MarkAttendance.tsx` changed in the frontend.
  - `data/catalog.ts` (static periods, breaks, rooms, subjects, people, threshold 75) is still imported by 19 files.
  - There is no UI for advisers, calendar events, time slots or guardian contacts.
  - The new 409 states (finalized, stale proposal, illegal transition) have no dedicated UX.
  - Proposal edits don't send `If-Match`.
  - Logos are broken by the media change.
  - No accessibility audit was run.

## 8. Dependencies

The 9 npm vulnerabilities remain (2 moderate, 5 high, 2 critical). Contrary to the tracker, **3 high entries affect the production bundle**: `react-router-dom` → `react-router` / `@remix-run/router` (open redirect). A non-major fix exists (6.30.6). The rest are dev/build/test tooling (`vite`, `esbuild`, `postcss`, `vitest`, `@vitest/mocker`, `tinypool`). Python dependencies were not audited.

**Packaging defect:** `requirements.lock` omits `pyotp` and `cryptography`, both imported at module level. The Dockerfile installs from the lock, so staging/production images would fail to start. CI misses this because it installs `requirements.txt`.

## 9. R14–R18 institutional blockers

| Item | Genuinely blocked? | Can be prepared locally now |
|---|---|---|
| Hosting (INST-01) | Yes | Sizing, provisioning scripts, systemd units |
| Domain / DNS (INST-21) | Yes | Record list |
| HTTPS (INST-22) | Yes | TLS Nginx config with placeholders (none exists yet) |
| Institutional SMTP (INST-13) | Yes | Local SMTP sink in compose for E2E (not present) |
| Off-host backup storage (INST-14) | Yes | `pg_dump` + encryption + restore drill against a local container (not done) |
| External staging | Yes (needs hosting) | **Local compose staging is not verified:** container build would fail on the lock gap; no celery-mode compose |
| UAT (INST-25) | Yes | UAT scripts (in the Verification Plan) |
| Department pilot reconciliation | Yes | Reconciliation report template |
| Privacy / legal review (INST-17) | Yes | Data inventory, retention configuration options |
| Go-live authorisation | Yes | Go-live checklist |
| Post-launch support | Yes (after launch) | Runbooks (largely not updated) |

The tracker's "R15 PARTIAL (local compose verified)" is **not supported**: the settings now import in polling mode, but the image build path (lock file) is broken and the compose stack was not booted.

## 10. Final answers

1. **Is `df81e3c` verified?** It exists on `main` and `origin/main`, and its CI run 46366513088 passed all jobs. Its contents only partially implement what the tracker claims.
2. **Are R0–R13 complete?** No. R0, R1, R2, R3, R6, R9, R10, R12 and R13 are partially complete; R5 is implemented but insufficiently verified; R4, R7 and R8 failed acceptance; R11 is essentially not implemented.
3. **Which security fixes are proven?** Finalized-attendance overwrite, cross-department/institution corrections, `PLATFORM_ADMIN` escalation, public correction evidence, audit scoping, faculty proposal create/delete, cross-institution reads, escalation comment/upload IDOR. Not proven: timetable workflow integrity, guardian verification in interventions.
4. **Which tests independently passed?**
   - Backend: 458 passed, 1 failed (stale), 4 xfailed, 1 xpassed, 82% coverage.
   - Vitest: 124/124; typecheck and build pass.
   - Playwright: 9/9 non-quarantined tests in `test_browser_acceptance.py`, including both virtualization tests.
   - Codebase validation: passes.
5. **Which CI jobs actually passed?** In run 46366513088:
   - SQLite suite: 446 passed, 1 skipped, 1 xfailed.
   - PostgreSQL 15 suite: 446 passed, 1 skipped, 1 xpassed.
   - Frontend job: passed.
   - Playwright: 2 passed, 8 deselected.
   - One green run only.
6. **Is PostgreSQL compatibility established?** Functional compatibility: partially (one green run, migrations from zero). Concurrency, trigger, backup/restore and performance behaviour: not established.
7. **Is frontend integration complete?** No.
8. **Do the nine dependency vulnerabilities remain?** Yes, all nine. Three of them affect the production bundle (`react-router`), with a safe non-major upgrade available.
9. **What still needs implementation?** In priority order:
   - SEC-V-01 (state machine) and SEC-V-02 (recipient resolution).
   - GAP-ATT-01 (report calculation unification).
   - Lock-file fix (`pyotp`, `cryptography`).
   - SEC-V-03/05/06 regressions.
   - R1.3 backfill.
   - R1.10 generated matrix.
   - R3.4 token hashing, R3.6 secure defaults.
   - R5.4 PostgreSQL concurrency suite.
   - R7.5–R7.6 versioning.
   - R8.1/R8.5 outbox and states.
   - R10.1 static catalog.
   - R11 backup/restore.
   - R12 E2E suite.
   - `react-router-dom` upgrade.
   - CI running all browser tests.
10. **What remains blocked by the institution?** INST-01, 03, 05, 08, 10, 12–17, 21–25 (hosting, DNS, TLS, SMTP, datasets, policies, legal review, UAT, go-live).
11. **Is the system software-complete?** **No.** Several P0 acceptance criteria are unmet, and roughly 40 roadmap tasks are not implemented.
12. **Is it ready for institutional staging or production?** **Neither.** Production: no. Institutional staging with real data: no — the open P0 issues (workflow bypass, unverified guardian messaging, inconsistent defaulter reports) and the broken container build must be fixed first. A **local, synthetic-data** staging rehearsal is a reasonable next step once the lock file is corrected.
