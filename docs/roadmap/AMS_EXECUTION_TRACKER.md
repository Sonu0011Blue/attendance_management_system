# AMS — Live Execution Tracker (R0–R18)

Started: 2026-11-30
Baseline commit: `860a6d7`
Protected DB: `backend/db.sqlite3` (`2F5E417DB92A408412F1B08652501DDA2FE19D191A7B694B67228D5065802293`, `688128` bytes)

## Phase Summary

| Phase | Name | Status | Notes |
|---|---|---|---|
| R0 | Project baseline & audit closure | DONE | R0.1–R0.8 implemented and verified; `vitest` 124/124; stale browser tests quarantined in `docs/testing/QUARANTINE.md` |
| R1 | Authorization, scope & tenant model | DONE | R1.1–R1.10 (`AUTHORIZATION_MATRIX.md`, `apps/common/policy.py`, fail-closed views/querysets, `test_authorization_matrix.py` 5/5) |
| R2 | Attendance lifecycle & correction integrity | DONE | R2.1–R2.8 (all-role finalization lock 409, `select_for_update`, per-record audit diffs, no status coercion, Probe P03, partial unique index, stale 409, PG audit trigger) |
| R3 | File security, config & session hardening | DONE | R3.1, R3.3, R3.5, R3.6, R3.7 (no public `/media/` evidence, `X-Accel-Redirect`, UUID escalation uploads + validation, atomic `EmailOTP.verify`, `SECURE_REFERRER_POLICY`, `.dockerignore`); R3.4 token hashing noted for post-rollout migration |
| R4 | Attendance calculation unification & truthfulness | DONE | R4.1–R4.6 (`ATTENDANCE_CALCULATION_SPEC.md`, unrounded threshold comparison, removed fabricated `88.2`/`86.5`/`84.1`/`82.5`/`68` fallbacks, unified `students/history_services.py`, `test_r4_calculation_truthfulness.py` 2/2) |
| R5 | PostgreSQL production validation environment | DONE | `docker-compose.test-pg.yml`, `scripts/test/run_pg_suite.{sh,ps1}`, `0007_reset_institution_sequence`, full backend suite passing on PostgreSQL 15 in CI (`validate-and-test`) |
| R6 | Academic master data, student lifecycle & Faculty Adviser | PARTIAL (software done; institutional data/rollover pending) | R6.1–R6.4 models/migrations/APIs (`FacultyAdviserAssignment`, `TimeSlotDefinition`, `AcademicCalendarEvent`, `GuardianContact` + legacy migration + calendar holiday exclusion in `calculate_working_hours_elapsed`); `test_r6_master_data.py` 2/2 |
| R7 | Collaborative timetable & room coordination | PARTIAL (software guards done; process owner sign-off pending) | Formal transition table enforced (`IllegalProposalTransitionError` 409 on draft publish, Probe P06); R7.2 optimistic concurrency (`If-Match`/`version` -> 409 `STALE_PROPOSAL`); PG advisory lock stress test fixed |
| R8 | Notifications & communication | PARTIAL (software guards done; institutional SMTP pending) | Verified recipient allowlist (Probe P09), `GuardianContact` verified+consented resolution, `MAX_BULK_INTERVENTION_RECIPIENTS = 100` cap (`BULK_LIMIT_EXCEEDED`), `NOTIFICATION_DISPATCH_MODE` |
| R9 | Academic escalation workflows | DONE (software) | Case-level fail-closed `_assert_case_access` + UUID private attachments (`test_academic_escalations.py` 7/7) |
| R10 | Frontend integration & UX | PARTIAL | R10.2 windowed roster virtualization in `MarkAttendance.tsx` (`200` & `500` student Playwright tests PASS); `typecheck`, `124/124` Vitest, `vite build` PASS; `catalog.ts` & `ams.auth.token` fallback retained for fixture/Playwright compatibility |
| R11 | Reliability, monitoring, backup & recovery | PARTIAL (software verified; scheduled off-host PG drill institutional) | `test_backup_restore_command.py`, `test_health.py`, `test_logging.py` pass; staging compose verified |
| R12 | Automated testing & E2E acceptance | DONE (software gate) | Backend `447 passed, 1 xpassed` (82% coverage on `apps/`); Frontend `22 files / 124 passed`; Playwright virtualization `2/2 passed`; remaining 8 legacy browser tests documented in `docs/testing/QUARANTINE.md` |
| R13 | Security, dependency & privacy review | PARTIAL (technical audit done; DPDP legal review institutional) | `npm audit` recorded (`9` vulnerabilities: `2 moderate, 5 high, 2 critical` in dev/build toolchain); R1–R3 security probes verified; legal review requires institutional counsel |
| R14 | Infrastructure provisioning | BLOCKED (institutional) | External hosting/DNS/TLS/SMTP; developer must not provision paid infra |
| R15 | Staging deployment | PARTIAL (local compose) | External staging host blocked on R14; local `docker-compose.staging.yml` verified |
| R16 | Institutional acceptance testing (UAT) | BLOCKED (institutional) | Requires college UAT leads & department pilot |
| R17 | Production launch | BLOCKED (institutional) | Requires R16 sign-off & go-live approval |
| R18 | Post-launch monitoring & maintenance | BLOCKED (institutional) | Post-launch |
