# AMS — Final Definition of Done

Assessment date: 2026-11-30

AMS may be declared **complete and ready for institutional production use** only when **every** condition below is satisfied and evidenced. Each condition is measurable. "Evidence" means a CI artefact, a signed document or a recorded drill — not a statement in a status report.

Status at assessment: **0 of 10 sections satisfied.**

---

## 1. Security and access control

| # | Condition | Evidence |
|---|---|---|
| 1.1 | All P0 security gaps (GAP-SEC-01…10) closed | Gap register updated with closing commits; regression tests named per gap |
| 1.2 | Probes P02–P10 from the 2026-11-30 audit exist as permanent negative tests and pass | CI test report |
| 1.3 | Authorization matrix signed by the institution; the generated matrix test covers 100% of URL patterns × 6 roles × {own, other department, other institution, unassigned/null} and passes on PostgreSQL | Signed matrix; CI report |
| 1.4 | No evidence or attachment file is reachable without authorisation (anonymous scan of staging and production) | Scan report |
| 1.5 | Tokens stored hashed; session idle/absolute timeouts per INST-06; MFA enforced for the roles defined in INST-06 | Tests + configuration review |
| 1.6 | Dependency and container scans show no unresolved high/critical vulnerabilities | CI scan artefacts |
| 1.7 | Security review (ASVS-oriented self-review + targeted pentest) completed with no open high findings | Review report |

## 2. Data integrity and calculation correctness

| # | Condition | Evidence |
|---|---|---|
| 2.1 | Attendance calculation specification signed (INST-05) | Signed spec |
| 2.2 | One calculation implementation used by every surface; the golden dataset test proves equality across dashboard, profile, statutory/monthly/executive reports, CSV/PDF/DOCX exports and threshold notifications | CI report (V-CALC-05) |
| 2.3 | No fabricated, placeholder or literal statistics in any API response or export | CI grep + empty-dataset test (V-RPT-03) |
| 2.4 | Finalized attendance changes only via the correction workflow; every change produces a per-record audit diff | V-ATT-05, V-AUD-01 |
| 2.5 | Audit trail is immutable at the database level on PostgreSQL | V-AUD-03 |
| 2.6 | Concurrency scenarios CON-01…CON-06 pass 20 consecutive runs on PostgreSQL | CI report |
| 2.7 | Imports cannot silently change student status, division or department; the official dataset imports idempotently | V-IMP-03 + dry-run report on real data |
| 2.8 | Academic-year rollover rehearsed on a production-like dataset; all historical attendance remains viewable and unchanged | Rollover rehearsal report (row counts and checksums) |

## 3. Functional completeness (institutional workflows)

| # | Condition | Evidence |
|---|---|---|
| 3.1 | End-to-end scenarios E2E-01…E2E-20 pass in a browser on the production-topology stack (PostgreSQL, Nginx, worker) | Playwright report with traces |
| 3.2 | The timetable workflow follows the signed transition table (INST-08); publication is effective-dated; historical sessions and attendance are unaffected by republication | V-TT-01…09 |
| 3.3 | Faculty Adviser assignments exist and drive permissions, escalations and communications | V-RBAC-06, V-ESC-01 |
| 3.4 | Communications go only to server-resolved, verified recipients through the outbox; delivery states are truthful | V-NOT-01…07 |
| 3.5 | Official report layouts signed by the academic cell (INST-18) | Signed samples |
| 3.6 | The frontend uses no static institutional data (periods, rooms, subjects, people, threshold) in production | V-FE-02 build grep |
| 3.7 | Every open institutional decision INST-01…INST-25 is either decided or explicitly deferred with an approver | Decision tracker |

## 4. Quality gates and CI

| # | Condition | Evidence |
|---|---|---|
| 4.1 | CI green for the release commit, including the full backend suite on SQLite **and** PostgreSQL, the frontend suite, the build and the E2E job | CI run links |
| 4.2 | No quarantined (`xfail`) tests remain for P0/P1 functionality | Test report |
| 4.3 | The suite is deterministic (10 consecutive reruns with no flaky failures) and leaves the repository unchanged | CI rerun report; `git status` check |
| 4.4 | Backend coverage ≥ 80% lines on `backend/apps` (excluding migrations) | Coverage report |
| 4.5 | Load test: 150 concurrent faculty submissions with p95 < 1.5 s and no errors; reports for 3,000 students < 2 s p95 | Load test report |

## 5. Production infrastructure

| # | Condition | Evidence |
|---|---|---|
| 5.1 | Hosting provisioned per INST-01; sizing confirmed by the load test | Provisioning record |
| 5.2 | HTTPS with a valid certificate, HSTS, and security headers (CSP, X-Content-Type-Options, frame protections, Referrer-Policy) | Header scan |
| 5.3 | All processes supervised (app, worker, scheduler/Beat, backups) with automatic restart; health endpoints monitored with alerting | Monitoring screenshots + alert test |
| 5.4 | Secrets generated on the server, never committed; custody documented (INST-15) | Checklist signed by IT |
| 5.5 | Email: SPF/DKIM/DMARC configured; OTP delivery tested end-to-end to institutional mailboxes | Test log |

## 6. Backup and recovery

| # | Condition | Evidence |
|---|---|---|
| 6.1 | Daily encrypted PostgreSQL backups with an off-host copy and retention per INST-16 | Backup logs (≥ 7 consecutive days on staging) |
| 6.2 | Automated weekly restore drill into a scratch database with row-count and checksum verification | Drill reports |
| 6.3 | A full manual restore of production (DB + private evidence files) rehearsed on staging, with measured RTO/RPO within the INST-14 targets | Drill report signed by the backup owner |
| 6.4 | Backup-age and backup-failure alerts tested | Alert test |

## 7. Privacy and legal

| # | Condition | Evidence |
|---|---|---|
| 7.1 | Legal/privacy review memo received (INST-17); required changes implemented | Memo + closing commits |
| 7.2 | Privacy notice available to staff; guardian communication basis confirmed (INST-12) | Published notice |
| 7.3 | Retention policy (INST-16) configured; no deletion feature active without an approved policy | Configuration review |
| 7.4 | Production logs contain no OTPs, tokens, message bodies or unnecessary personal data | Log scan (V-PRIV-01) |
| 7.5 | Data-principal request (export/correction) procedure documented and tested | V-PRIV-02 |

## 8. Operations and handover

| # | Condition | Evidence |
|---|---|---|
| 8.1 | Named owners for server, database, backups, email, AMS administration and security updates (INST-14, INST-23, INST-24) | Ownership register |
| 8.2 | Runbooks current: deployment, rollback, restore, key loss, worker down, semester rollover, incident response | Reviewed runbooks |
| 8.3 | Rollback rehearsed (previous release + DB restore point) | Drill record |
| 8.4 | Training delivered for each role; user guides updated to the final UI | Attendance list + guides |
| 8.5 | Quarterly access review and monthly patching schedule agreed | Schedule |

## 9. Institutional acceptance

| # | Condition | Evidence |
|---|---|---|
| 9.1 | UAT scripts for Faculty, Faculty Adviser, HOD, Principal, Institute Office and Administrator signed by the named representatives (INST-25) | Signed scripts |
| 9.2 | Pilot (≥ 1 department, ≥ 2 weeks): AMS attendance reconciled with the existing register, with zero unexplained differences | Reconciliation report |
| 9.3 | No open P0/P1 defects; P2 defects triaged with owner and date | Defect register |
| 9.4 | Written go-live approval from the designated authority | Approval document |

## 10. Documentation

| # | Condition | Evidence |
|---|---|---|
| 10.1 | Superseded status reports carry a banner; no document claims readiness without referencing this Definition of Done | Docs review |
| 10.2 | Gap register shows every gap closed or formally deferred (P2/P3 only) with an approver | Updated register |
| 10.3 | Environment variable reference, deployment guide and operations runbooks match the deployed configuration | Review during staging |

---

### Declaration

AMS is production-ready when sections 1–10 are all satisfied. The project lead and the institutional approver sign below, recording the release commit and date.

| Role | Name | Release commit | Date | Signature |
|---|---|---|---|---|
| Project lead (developer) | | | | |
| Institutional approver | | | | |
