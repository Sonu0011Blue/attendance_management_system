# AMS — Live Execution Tracker (R0–R18)

Started: 2026-11-30 · Updated: 2026-12-01
Baseline commit: `860a6d7` · Independent Audit Baseline: `df81e3c`
Protected DB: `backend/db.sqlite3` (`2F5E417DB92A408412F1B08652501DDA2FE19D191A7B694B67228D5065802293`, `688128` bytes)

## Phase Summary

| Phase | Name | Status | Notes |
|---|---|---|---|
| R0 | Project baseline & audit closure | PARTIAL (quarantine strictness fixed) | CI db check skip, isolated `MEDIA_ROOT`/`BACKUP_ROOT`/`.codebase/`, stale `test_live_browser_integration.py` fixed (`409`), `test_concurrent_workers_do_not_double_deliver` switched to `skipif(connection.vendor != 'postgresql')` (strict on PG); 4 stale login/modal browser tests remain in `docs/testing/QUARANTINE.md` |
| R1 | Authorization, scope & tenant model | PARTIAL (pending R1.3 backfill & INST sign-off) | Fixed `common/policy.py`, added URL-resolver matrix test `test_r1_10_generated_url_matrix_blocks_anonymous_access` (`>=50` routes) + `SEC-V-08` soft-deactivation. Pending: R1.3 `institution` non-null backfill (B4) |
| R2 | Attendance lifecycle & correction integrity | DONE (pending INST-05/10) | R2.1–R2.8 implemented; R2.7 correction window measured from `finalized_at` with `institution_id` calendar scoping; PG `audit_entry_immutable` trigger test added |
| R3 | File security, config & session hardening | PARTIAL (B1/P0s closed; CSP/B5/B6 pending) | Fixed `SEC-V-03`, `SEC-V-06`, `SEC-V-05`, `SEC-V-09`, `requirements.lock`, and **B1** (`UserToken.key_hash` SHA-256 + `0007_hash_existing_user_tokens` + idle/absolute expiry + `/api/v1/auth/logout-all/`). Pending: R3.2 legacy evidence migration, R3.6 CSP & required compose vars (B5), R3.8 MFA key rotation (B6) |
| R4 | Attendance calculation unification & truthfulness | DONE (pending INST-05) | **B3** closed: 2-decimal rounding across `reports/services.py` & `reports/views.py`, `None`/`"No sessions held"` when 0 conducted sessions, and golden-dataset cross-surface parity test `test_b2_b3_golden_dataset_parity_and_verified_guardian_in_defaulter_report` passes |
| R5 | PostgreSQL production validation environment | PARTIAL (CI + trigger + concurrency) | Full suite + `0007_reset_institution_sequence` passing on PG 15 CI; fixed `test_concurrent_cross_connection_advisory_locks_stress_test` pairwise-overlapping intervals; added PG audit trigger test. Pending: 3 consecutive green CI runs, `EXPLAIN ANALYZE` 3k dataset, PG backup/restore drill |
| R6 | Academic master data, student lifecycle & Faculty Adviser | PARTIAL (backend done; frontend/import pending) | `FacultyAdviserAssignment`, `TimeSlotDefinition`, `AcademicCalendarEvent`, `GuardianContact` models/APIs/migrations verified (`test_r6_master_data.py` 2/2). Pending: frontend CRUD screens, R6.5 import diff/rollback |
| R7 | Collaborative timetable & room coordination | PARTIAL (workflow + versioning done) | `SEC-V-01` closed (`ALLOWED_PROPOSAL_TRANSITIONS` + `_assert_proposal_transition` on all 6 actions; faculty finalize blocked `403`, draft finalize blocked `409`); `SEC-V-04` mandatory `If-Match`/`version` (`428` if missing, atomic `UPDATE ... WHERE version=...`, frontend `api.ts` + `DepartmentTimetablePlanner.tsx` wired); R7.5/R7.6 `TimetableVersion` (`0009_timetableversion`) + future un-conducted session reconciliation |
| R8 | Notifications & communication | PARTIAL (B2 + recipient security done) | `SEC-V-02` & **B2** closed: removed all `student.parent_email` fallbacks in interventions AND `InstitutionSummaryView` (`/api/v1/reports/institution-summary/`); enforced verified+consented `GuardianContact` and assigned-staff-only allowlist; `MAX_BULK_INTERVENTION_RECIPIENTS = 100`. Pending: async outbox for interventions & webhook delivery states (B9) |
| R9 | Academic escalation workflows | DONE (software, pending INST-20) | Case-level `_assert_case_access`, `SEC-V-03` MIME fix, `SEC-V-06` authorized download endpoint (`test_r3_security.py` + `test_academic_escalations.py` pass) |
| R10 | Frontend integration & UX | PARTIAL | `R10.2` roster virtualization verified (`200` & `500` students); `If-Match` integrated; `react-router-dom@6.30.6` upgraded. Pending: replacing `data/catalog.ts` static imports, R6 entity UIs, axe-core audit |
| R11 | Reliability, monitoring, backup & recovery | PARTIAL (local tests pass; PG drill pending) | `test_backup_restore_command.py`, `test_health.py`, `test_logging.py` pass. Pending: scheduled encrypted PG backup + weekly restore drill & runbooks |
| R12 | Automated testing & E2E acceptance | PARTIAL | Backend `453+` tests (`82%` coverage), Frontend `124/124`, `test_browser_acceptance.py` + `test_live_browser_integration.py` in CI. Pending: 4 quarantined login/modal browser tests, 20 E2E scenarios, load test |
| R13 | Security, dependency & privacy review | PARTIAL (technical audit done; legal review institutional) | `react-router-dom` upgraded to `6.30.6` (0 runtime production-bundle high/critical advisories remaining; 8 dev/build-tool advisories in `vite`/`esbuild`/`postcss`/`vitest` require major/breaking bumps). DPDP legal review requires institutional counsel |
| R14 | Infrastructure provisioning | BLOCKED (institutional) | External hosting/DNS/TLS/SMTP; developer must not provision paid infra |
| R15 | Staging deployment | BLOCKED (institutional) | External staging host blocked on R14 |
| R16 | Institutional acceptance testing (UAT) | BLOCKED (institutional) | Requires college UAT leads & department pilot |
| R17 | Production launch | BLOCKED (institutional) | Requires R16 sign-off & go-live approval |
| R18 | Post-launch monitoring & maintenance | BLOCKED (institutional) | Post-launch |
