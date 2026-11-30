# AMS — Master Verification Plan

Assessment date: 2026-11-30 · Applies from roadmap phase R0 onward

The goal is **evidence that AMS works**, not just that it compiles. A requirement counts as verified only when its automated checks pass in CI on **PostgreSQL**, its manual checks are recorded, and its audit expectations are confirmed.

Related: [Gap Register](AMS_GAP_REGISTER.md) · [Roadmap](AMS_MASTER_IMPLEMENTATION_ROADMAP.md) · [Definition of Done](AMS_FINAL_DEFINITION_OF_DONE.md)

---

## 1. Verification principles

1. **Never against `backend/db.sqlite3`.** Use pytest-django test databases (SQLite in-memory for fast runs, disposable PostgreSQL for authoritative runs), `setup_disposable_db`, or the staging stack. Check the protected hash before and after every verification session.
2. **No real email.** Tests use the locmem backend. Staging must have `STAGING_EMAIL_OVERRIDE` set to a mailbox the team controls. Production-like runs with real recipients happen only after go-live approval.
3. **PostgreSQL is authoritative.** SQLite results are a fast pre-check only. Anything involving locking, `skip_locked`, advisory locks, JSON queries, constraints or timezone arithmetic must pass on PostgreSQL.
4. **Negative tests are mandatory.** Every permission has at least one "must be denied" test for each role that should not have it.
5. **Tests are isolated.** No test writes to tracked files, `backend/media`, `backend/data`, or the network. A CI step asserts `git status --porcelain` is empty after the suite.
6. **Deterministic time.** Tests touching windows, calendars or "today" freeze time.
7. **Evidence is stored.** CI artefacts (JUnit XML, coverage, Playwright traces and screenshots) are retained for each release candidate.

## 2. Test environments

| Env | Purpose | Database | Broker | Email | How |
|---|---|---|---|---|---|
| E1 Unit (fast) | Developer loop | SQLite in-memory | eager | locmem | `pytest` |
| E2 PostgreSQL suite | Authoritative backend | PostgreSQL 15 disposable (tmpfs) | eager + a real Redis for worker tests | locmem | `docker-compose.test-pg.yml` (R5.1) |
| E3 Compose stack | E2E/browser/load | PostgreSQL 15 | per `NOTIFICATION_DISPATCH_MODE` | MailHog/Mailpit-style local SMTP sink | `docker-compose.staging.yml` locally |
| E4 Staging | Pre-production | Staging PostgreSQL | as production | real SMTP **with** recipient override | institution server (R15) |
| E5 UAT | Institutional acceptance | Staging (anonymised or approved dataset) | as production | override to the UAT mailbox | R16 |

## 3. Testing pyramid targets

| Layer | Target | Current (this audit) |
|---|---|---|
| Backend unit/service | ≥ 80% line coverage of `backend/apps` (excluding migrations) | Not measured in this audit (`pytest-cov` configured, `fail_under=70`) |
| API/permission contract | 100% of URL patterns × 6 roles × 4 scopes in the matrix test | Not present |
| Calculation golden tests | Every rule in the calculation spec | Partial (`test_calculation.py`) |
| PostgreSQL concurrency | 6 scenarios × 20 runs | None executed |
| Frontend unit/component | All pages render each state (loading/empty/error/data/forbidden) | 124 tests passing |
| Browser E2E | 20 scenarios (section 4) + negatives | 6 tests, all stale |
| Load | 150 concurrent faculty submissions, p95 < 1.5 s | None |
| Restore drill | Weekly automated, plus before go-live | None |

---

## 4. End-to-end scenarios

Run in E3 for every release candidate and in E4 before UAT. Each scenario lists **API/DB/audit checks** beyond the UI steps.

| # | Scenario | Role(s) | Key steps | Expected result | DB / audit verification | Negative / edge |
|---|---|---|---|---|---|---|
| E2E-01 | Configure institution | Admin | Set name, branding, threshold, default attendance policy, period grid, calendar | Settings persist; the frontend reflects the threshold and periods | `Institution` row updated; `AuditEntry UPDATE` | Non-admin → 403 |
| E2E-02 | Create academic structure | Admin (HOD per matrix) | Department → Program → AY → Semester → Division → Subjects | Hierarchy visible in filters | FK integrity; audit entries | HOD of another department cannot edit (403) |
| E2E-03 | Register faculty and students | Admin | Create faculty users; import the student CSV/XLSX (preview → commit) | Counts match the file; errors reported per row | `ImportJob` stats; `DivisionEnrollment` rows; audit | Duplicate PRN, unknown division, missing department → row errors, no partial commit |
| E2E-04 | Faculty assignments | Admin/HOD | Assign subjects/divisions/batches, incl. multi-department faculty | Faculty "Today" shows assigned sessions only | `FacultyAssignment` rows | Faculty sees nothing outside their assignments |
| E2E-05 | HOD prepares a timetable proposal | HOD | Draft with theory + lab batches | Draft saved; conflicts listed | Proposal `version` increments; history entry | Faculty cannot edit (403); a stale `version` → 409 |
| E2E-06 | Faculty responds | Faculty | Accept a slot; propose an alternative for another | Responses visible to the HOD | `faculty_responses` JSON; comment rows | Faculty cannot respond for others |
| E2E-07 | Institute Office validates rooms | Office | Validate capacity/type/facilities; mark a room closure | Infeasible slot flagged with a reason | `room_validation_results` | Office cannot edit slots |
| E2E-08 | Finalize and publish | HOD → reviewer (per INST-08) | Finalize; institutional review; publish with effective date | Master timetable shows the new version from the effective date; earlier sessions unchanged | New `TimetableVersion`; previous closed; future sessions regenerated; report of affected sessions | Publish from DRAFT → 409; conducted sessions untouched |
| E2E-09 | Conduct lecture and record attendance | Faculty | Open the session, mark absentees, save draft, reload, finalize | Draft survives reload/offline; finalized state locked | 1 record per active student; state FINALIZED; per-record audit diffs | Unmarked students → finalize blocked; re-submit after finalize → 409 for all roles |
| E2E-10 | Percentages update | Faculty/HOD/Principal | View the student profile, division summary, reports | Identical percentages on every surface | Calculator output equals report rows | Student at 74.96% flagged deficient everywhere |
| E2E-11 | Defaulter identification | HOD/Principal | Defaulter list by department/division | List equals the calculator's deficient set | — | Threshold change applied consistently |
| E2E-12 | Authorized notification | Faculty/Adviser/HOD | Send a templated notice to a verified guardian | Queued → accepted (sink receives it) | Outbox row lifecycle; intervention record | Free-text address rejected; unverified guardian not offered; bulk without confirmation token → 400 |
| E2E-13 | Faculty correction (inside the window) | Faculty | Correct one mark within the window | Applied; history visible | `CorrectionRequest AUTO_APPLIED`; audit diff | Other faculty → 403 |
| E2E-14 | HOD approves / rejects a correction (outside the window) | Faculty → HOD | Request with evidence; HOD requests info; faculty responds; HOD approves (case A) or rejects (case B) | Record changes only on approval | Audit entries for each step; evidence only via the authorised view | HOD of another department → 403; stale approval (record changed meanwhile) → 409 |
| E2E-15 | Audit history preserved | Admin/HOD | Inspect the record's audit timeline | Complete chain from first mark to final value | UPDATE/DELETE on the audit table rejected by the DB | HOD sees only their department |
| E2E-16 | Principal institutional reports | Principal | Executive analytics, export PDF/DOCX/CSV | Numbers equal the calculator; empty periods shown as "No data" | — | No literal/fabricated values with an empty dataset |
| E2E-17 | Historical data across rollover | Admin | Run the academic-year rollover; view last year's history | Previous semester attendance unchanged and viewable | Row counts before = after for historical tables | Promoted/detained/graduated students all retain history |
| E2E-18 | Notification failure recovery | System | SMTP sink down → messages retry → sink up → delivered; kill the worker mid-batch | No loss, no duplicates; dead-letter after max retries | Outbox states; attempt counts | Concurrent workers deliver each message once |
| E2E-19 | Unauthorized access rejected | All | Direct API calls with each role to every forbidden resource | 403/404 consistently | No state change | Cookie-auth POST without CSRF → 403 |
| E2E-20 | Backup and restore | Ops | Encrypted backup → restore into a scratch DB → compare | Row counts and checksums match; app boots on the restored DB | Backup record marked verified only after the restore | Tampered backup → restore refuses |

Additional edge and concurrency scenarios (E2 on PostgreSQL):

| # | Scenario | Expected |
|---|---|---|
| CON-01 | Two faculty devices finalize the same session simultaneously | Exactly one FINALIZED transition; the other gets 409 or an idempotent success; consistent counts |
| CON-02 | HOD approves two corrections for the same record in parallel | One applied; the other 409 (stale) |
| CON-03 | Two workers claim the same outbox batch | Each message delivered once |
| CON-04 | Two HODs publish conflicting slots for a shared faculty member simultaneously | One succeeds; the other gets a conflict report |
| CON-05 | Offline sync replay with the same key, different payload | 409 `IDEMPOTENCY_PAYLOAD_MISMATCH` |
| CON-06 | Import job re-run while another import is in progress | Second blocked or serialised |

---

## 5. Requirement verification matrix

Columns: **Req / Role / Preconditions / Test data / Steps / Expected / Negative / API / UI / DB / Audit / Automation status / Acceptance**. Automation status: **A** = automated & passing today, **P** = partially automated, **N** = not automated, **S** = automated but stale or failing.

### 5.1 Authentication

| ID | Requirement | Role | Steps (summary) | Expected | Negative | API / UI / DB / Audit checks | Auto | Acceptance |
|---|---|---|---|---|---|---|---|---|
| V-AUTH-01 | Email OTP login | Any staff | Request OTP → verify | Session established (HttpOnly cookie) | Wrong OTP 3× → OTP invalidated; expired OTP rejected | `/auth/otp/*`; Login page; `EmailOTP.is_used`; login audit | P | Passes on PG; OTP never logged in production mode |
| V-AUTH-02 | OTP brute-force & atomicity | — | Parallel correct + wrong submissions | ≤ 1 success; attempts decrement atomically | > policy requests per window → 429 | `OTPRateLimit`; Nginx 429 | N | PG concurrency test green |
| V-AUTH-03 | Authenticator path | Enrolled user | Password → TOTP | Signed in | Wrong TOTP 5× → lockout 15 min; replayed code rejected | `/auth/authenticator/*`, `/auth/mfa/verify/` | A | — |
| V-AUTH-04 | MFA enrollment | Staff | Start → scan QR → confirm | MFA enabled; recovery codes shown once | Expired pending secret rejected | `UserMFA.encrypted_secret` not plaintext | A | — |
| V-AUTH-05 | Recovery code single use | Enrolled | Use a code twice | 2nd use rejected | Parallel use → one success | `MFARecoveryCode.is_used` | P | PG parallel test |
| V-AUTH-06 | Token storage & lifetime | Any | Log in; dump the DB | No raw token in the DB; idle/absolute expiry enforced | Old token after logout → 401 | `UserToken` hashed | N | R3.4 merged |
| V-AUTH-07 | Deactivation | Admin | Deactivate a user | Next request 401 | — | Audit `DEACTIVATE` | P | — |
| V-AUTH-08 | MFA key rotation | Ops | Rotate the key | All TOTP still verify | Wrong key at startup → fail fast | Command output | N | R3.8 |

### 5.2 RBAC and scope

| ID | Requirement | Steps | Expected | Negative | Auto | Acceptance |
|---|---|---|---|---|---|---|
| V-RBAC-01 | Admin cannot grant `PLATFORM_ADMIN` | PATCH role | 403 | — | N (probe P04 shows defect) | Regression test green |
| V-RBAC-02 | User management scoped to the institution | List users | Only own institution | Other institution's user → 404 | N | — |
| V-RBAC-03 | Faculty limited to assigned sessions/divisions | Access another faculty's session | 403 | — | A | — |
| V-RBAC-04 | Non-faculty cannot write attendance outside policy | HOD/Office/Principal/Admin submit | 403 (or per signed matrix) | FINALIZED → 409 for all | N (P02 defect) | Regression green |
| V-RBAC-05 | Full matrix | Generated tests over URL conf | Matches the signed matrix | Null-institution users denied | N | 100% rows |
| V-RBAC-06 | Faculty Adviser scope | Adviser views advised students | Allowed | Non-advised → 403 | N | R6.1 |
| V-AUD-02 | Audit log scoping | HOD lists audit | Own department only | Other department → 0 rows | N (P07 defect) | — |
| V-ACA-02 | Master data writes scoped | HOD edits another department's division | 403 | — | N | — |

### 5.3 Attendance and calculation

| ID | Requirement | Test data | Expected | Negative | Auto | Acceptance |
|---|---|---|---|---|---|---|
| V-ATT-01 | Roster = active students of the division (batch for labs) | Division with 2 batches, 1 inactive student | Correct roster | Inactive excluded | A | — |
| V-ATT-02 | Default policy (present/absent/unmarked) | 3 institutions/policies | Initial marks per policy | Re-initialize never overwrites | A | — |
| V-ATT-03 | Invalid status rejected | `status: "LATE"` | 400 | Missing status → 400 (not 500) | P | — |
| V-ATT-04 | Finalize blocked with unmarked students | 1 unmarked | `INCOMPLETE_RECORDS` | — | A | — |
| V-ATT-05 | Finalized immutable except via correction | Finalized session | All roles → 409 | — | N | — |
| V-ATT-06 | Sync obeys the same rules | Offline payload | Same results as online | Cancelled → 409 | P | — |
| V-ATT-07 | Draft survives reload/offline | Browser | Draft restored | Conflict → draft preserved | S | R12 |
| V-ATT-08 | Concurrency (CON-01) | PG | One finalize | — | N | 20/20 runs |
| V-CALC-01 | Spec examples | Spec table | Exact values | — | P | — |
| V-CALC-02 | Transfer mid-term | Golden dataset | History counted per spec | — | P | — |
| V-CALC-03 | Late joiner | Golden | Sessions before joining excluded | — | N | — |
| V-CALC-04 | Boundary 74.96% / 75.00% | Golden | Deficient / compliant per INST-05 | — | P | — |
| V-CALC-05 | Cross-surface equality | Golden | Dashboard = profile = reports = exports = notifications | — | N | — |
| V-CALC-06 | Zero sessions | Golden | Displayed per spec ("N/A") | Not flagged | P | — |
| V-PERF-01 | Report performance | 3,000 students | < 2 s p95 on PG | — | N | — |

### 5.4 Corrections and audit

| ID | Requirement | Expected | Negative | Auto |
|---|---|---|---|---|
| V-COR-01 | Window per policy & calendar (frozen time, 7 weekdays + holiday) | Auto-apply inside, pending outside | — | S (date-dependent failures) |
| V-COR-02 | Reason mandatory; evidence validated (magic bytes) | 400 on missing reason / fake PDF | `.exe` renamed `.pdf` rejected | A |
| V-COR-03 | Object-level authorization | Unrelated faculty/HOD → 403 | — | N (P03 defect) |
| V-COR-04 | HOD direct correction per INST-10 | Behaviour matches policy, typed and audited | — | N |
| V-COR-05 | Info-request loop | States PENDING → INFO_REQUESTED → PENDING → APPROVED | Respond by a non-requester → 403 | S |
| V-COR-06 | Stale/parallel approvals (CON-02) | One applied | — | N |
| V-AUD-01 | Per-record diffs | Exactly the changed marks recorded | — | N |
| V-AUD-03 | DB-level immutability | `UPDATE audit_auditentry` fails on PG | — | N |

### 5.5 Students, imports and history

| ID | Requirement | Expected | Negative | Auto |
|---|---|---|---|---|
| V-STU-01 | Directory scoped per role | Correct rows | Other department hidden | A |
| V-STU-02 | Profile/timeline complete | All sessions with status, corrections, communications | Forbidden student → 403 | A |
| V-STU-03 | Export | File contents equal the API | — | P |
| V-STU-04 | History survives rollover | Counts unchanged | — | P |
| V-IMP-01 | Preview/dry-run makes no writes | 0 rows changed | — | A |
| V-IMP-02 | Invalid rows reported; no partial commit on error | Atomic | — | A |
| V-IMP-03 | Status/division changes require explicit action | Silent changes impossible | Withdrawn student not re-activated | N |

### 5.6 Timetable

| ID | Requirement | Expected | Negative | Auto |
|---|---|---|---|---|
| V-TT-01 | State machine enforced | Only allowed transitions | Illegal → 409 | N (P06 defect) |
| V-TT-02 | Role permissions per transition | — | Faculty edit/delete → 403 | N (P05 defect) |
| V-TT-03 | Cross-department faculty conflicts | Detected | — | A |
| V-TT-04 | Room conflicts, capacity, closures | Detected with reasons | — | A |
| V-TT-05 | Lab batch conflicts; intra-proposal conflicts | Detected | — | P |
| V-TT-06 | Permanent change effective-dated | Earlier sessions unchanged | — | N |
| V-TT-07 | Temporary change doesn't modify master slots | Master unchanged | — | A |
| V-TT-08 | Concurrent edits | Stale version → 409 | — | N |
| V-TT-09 | HOD privacy in conflict reports | No foreign department details | — | N |

### 5.7 Notifications, escalations, reports

| ID | Requirement | Expected | Negative | Auto |
|---|---|---|---|---|
| V-NOT-01 | Outbox on commit | Row created only if the transaction commits | Rollback → no row | A |
| V-NOT-02 | Retry/backoff/dead-letter | States and timings per settings | — | A |
| V-NOT-03 | Honest states | Console → SIMULATED; SMTP accept → ACCEPTED | — | N |
| V-NOT-04 | Exactly-once with concurrent workers (PG) | Each message once | — | S (fails on SQLite) |
| V-NOT-05 | Health endpoint and heartbeat | Degraded when the worker stops | — | A |
| V-NOT-06 | Recipient resolution server-side | Free address rejected | — | N (P09 defect) |
| V-NOT-07 | Verified guardian only; bulk confirmation token; caps | Enforced | — | N |
| V-ESC-01 | Routing adviser → HOD → Principal within the institution | Correct owners | Vacant role → explicit error | P |
| V-ESC-02 | Case access control on all mutations | Non-participant → 403 | — | N |
| V-ESC-03 | Upload validation | Disallowed type rejected | — | N |
| V-RPT-01 | Monthly/statutory exports match the calculator | Equal | — | P |
| V-RPT-02 | CSV injection safe | Formula cells escaped | — | A |
| V-RPT-03 | No fabricated data | Empty dataset → empty series | — | N (P08 defect) |
| V-RPT-04 | Official layouts | Signed off by the institution | — | N |

### 5.8 Security, privacy, operations

| ID | Requirement | Expected | Auto |
|---|---|---|---|
| V-SEC-01 | CSRF on cookie-authenticated unsafe methods | 403 without a token | A |
| V-SEC-02 | CORS: only configured origins in production | Preflight from another origin refused | P |
| V-SEC-03 | XSS: user-provided text rendered escaped; CSP present | No script execution | N |
| V-SEC-04 | Evidence files not public | Anonymous → 404/403 | N (P10 defect) |
| V-SEC-05 | SQL injection: ORM only; raw SQL reviewed | No raw string interpolation | P |
| V-SEC-06 | Rate limits (DRF + Nginx) | 429 at thresholds | P |
| V-SEC-07 | Dependency scan clean (no high/critical) | `pip-audit`, `npm audit` | N |
| V-SEC-08 | Secure configuration defaults and headers | Settings check + header scan | P |
| V-PRIV-01 | Logs contain no OTPs, tokens, email bodies or PRNs in production mode | Log scan | N |
| V-PRIV-02 | Data-principal request procedure executable (export a student's data) | Export works; procedure documented | N |
| V-PRIV-03 | Retention configuration applied; no deletion without policy | Verified | N |
| V-OPS-01 | Compose stack boots in both dispatch modes | All healthy | N (currently fails) |
| V-OPS-02 | Image contains no data/secrets | CI image listing clean | N |
| V-OPS-03 | Health/readiness reflect DB and worker | Degraded states detected | A |
| V-OPS-04 | Encrypted PG backup + restore drill | Checksums and row counts equal | N |
| V-OPS-05 | Backup age alarm | Alert when > 26 h | N |
| V-PG-01…06 | PG suite: migrations from zero, full suite, concurrency, timezone, constraints, query plans | All green | N |
| V-CI-01 | CI green incl. PG and E2E | 3 consecutive green runs | N (23 red) |
| V-CI-02 | Suite deterministic | 0 flaky in 10 reruns | N |
| V-CI-03 | Suite leaves the repository unchanged | `git status` clean | N |
| V-FE-01 | Each page handles loading/empty/error/forbidden | Component tests | P |
| V-FE-02 | No static institutional data in production bundles | Grep of the build for `PEOPLE` names, static rooms | N |
| V-FE-03 | Responsive (375/768/1280) and keyboard accessible | Playwright + axe | S |
| V-FE-04 | 500-row roster performant | Interaction < 100 ms | S |

---

## 6. Role-by-role acceptance scripts (UAT)

Each script is executed by an institutional representative in E5, with the developer observing. A script passes when every step matches the expected result and is signed.

| Role | Script covers |
|---|---|
| Faculty | Today view; mark attendance (present-by-default, invert, mark absentees); offline draft; finalize; correction within the window; correction request with evidence; respond to an info request; timetable view; preference submission; slot response; communication to an assigned student's verified contact |
| Faculty Adviser | Advised division overview; defaulter follow-up; escalation to HOD |
| HOD | Department dashboard; approvals; timetable proposal lifecycle; department reports; escalation handling; cannot see other departments (spot checks) |
| Principal | Executive analytics; defaulter monitoring; escalations; cross-department dispute resolution; exports |
| Institute Office | Room inventory and closures; room validation; attendance register; incomplete-session follow-up |
| Administrator | Institution settings; users and roles; imports; academic structure; rollover rehearsal; backup status; audit log |

## 7. Phase exit verification

| Phase | Exit evidence required |
|---|---|
| R0 | 3 green CI runs; `git status` clean after the suite; quarantine list documented |
| R1 | Authorization matrix test 100% green on SQLite and PG; probes P02–P07 as passing negative tests; signed matrix |
| R2 | V-ATT-03/05/06/08, V-COR-01/03/04/06, V-AUD-01/03 green on PG |
| R3 | V-SEC-04, V-SEC-08, V-AUTH-02/06/08, V-OPS-02 green; Nginx private-file test |
| R4 | V-CALC-01…06, V-RPT-01/03, V-PERF-01 green; signed calculation spec |
| R5 | V-PG-01…06 green in CI |
| R6 | V-IMP-03, V-STU-04, V-RBAC-06 green; official dataset dry-run report |
| R7 | V-TT-01…09 green; process owner sign-off |
| R8 | V-NOT-01…07, V-OPS-01 green in both dispatch modes |
| R9 | V-ESC-01…03 green |
| R10 | V-FE-01…04 green; no static catalog data in the build |
| R11 | V-OPS-03…05 green; restore drill report |
| R12 | E2E-01…20 and CON-01…06 green on E3 |
| R13 | V-SEC-01…07, V-PRIV-01…03 green; legal review memo received |
| R15 | E2E green on staging; restore drill on staging; external scan clean |
| R16 | Signed UAT scripts for all roles; pilot reconciliation report |
