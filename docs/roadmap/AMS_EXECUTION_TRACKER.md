# AMS — Live Execution Tracker (R0–R18)

Started: 2026-11-30 · Updated: 2026-12-01
Baseline commit: `860a6d7` · Independent Audit Baseline: `df81e3c`
Protected DB: `backend/db.sqlite3` (`2F5E417DB92A408412F1B08652501DDA2FE19D191A7B694B67228D5065802293`, `688128` bytes)

## Phase Summary

| Phase | Name | Status | Notes |
|---|---|---|---|
| R0 | Project baseline & audit closure | PARTIAL (quarantine strictness fixed) | CI db check skip, isolated `MEDIA_ROOT`/`BACKUP_ROOT`/`.codebase/`, stale `test_live_browser_integration.py` fixed (`409`), `test_concurrent_workers_do_not_double_deliver` switched to `skipif(connection.vendor != 'postgresql')` (strict on PG); 4 stale login/modal browser tests remain in `docs/testing/QUARANTINE.md` |
| R1 | Authorization, scope & tenant model | DONE (pending INST sign-off) | **Phase 1 + B4** closed: `0008_backfill_tenant_institutions` backfills all tenant rows and `institution` FKs are `NOT NULL` (serializers/CSV import updated); `resolve_academic_hierarchy` fails explicitly (`HierarchyResolutionError`) with no cross-dept/inst fallback; permanent `test_security_probes_v01_v15.py` passes |
| R2 | Attendance lifecycle & correction integrity | DONE (pending INST-05/10) | R2.1–R2.8 implemented; **Phase 1 INST-10**: HOD direct correction bypass disabled (`PENDING` workflow enforced); PG `audit_entry_immutable` trigger test added |
| R3 | File security, config & session hardening | DONE (pending INST-22 TLS cert) | Closed `SEC-V-03`/`05`/`06`/`09`, `requirements.lock`, **B1** (SHA-256 `UserToken.key_hash` + idle/absolute expiry + `/api/v1/auth/logout-all/`), **B5** (`ContentSecurityPolicyMiddleware` + Nginx CSP + `${SECRET_KEY:?}` / `${POSTGRES_PASSWORD:?}` in `docker-compose.staging.yml`), and **B6** (`migrate_legacy_evidence` + `rotate_mfa_key` with `MFA_ENCRYPTION_KEY_PREVIOUS` fallback) |
| R4 | Attendance calculation unification & truthfulness | DONE (pending INST-05) | **Phase 2 (`GAP-ATT-01` + `INST-05`)**: single authoritative set-based `calculate_bulk_student_attendance` used across all reports/exports/views; zero-session denominators return `None`/`"No sessions held"` (never `100.0%`); `test_phase2_golden_dataset_full_surface_parity` passes |
| R5 | PostgreSQL production validation environment | PARTIAL (CI + trigger + concurrency) | Full suite + `0007_reset_institution_sequence` passing on PG 15 CI; fixed `test_concurrent_cross_connection_advisory_locks_stress_test` pairwise-overlapping intervals; added PG audit trigger test. Pending: 3 consecutive green CI runs, `EXPLAIN ANALYZE` 3k dataset, PG backup/restore drill |
| R6 | Academic master data, student lifecycle & Faculty Adviser | PARTIAL (backend done; frontend/import pending) | `FacultyAdviserAssignment`, `TimeSlotDefinition`, `AcademicCalendarEvent`, `GuardianContact` models/APIs/migrations verified (`test_r6_master_data.py` 2/2). Pending: frontend CRUD screens, R6.5 import diff/rollback |
| R7 | Collaborative timetable & room coordination | PARTIAL (workflow + versioning done) | **Phase 1 INST-08**: `submit_institutional_review` transition added (`DEPARTMENT_FINALIZATION` -> `INSTITUTIONAL_REVIEW`), `publish` restricted to `INSTITUTIONAL_REVIEW` for Office/Principal/Admin (HOD removed); `SEC-V-01` & `SEC-V-04` (`If-Match` `428`/`409`) closed; R7.5/R7.6 `TimetableVersion` (`0009_timetableversion`) + future un-conducted session reconciliation |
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
