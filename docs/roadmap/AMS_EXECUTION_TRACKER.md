# AMS — Live Execution Tracker (R0–R18)

Started: 2026-11-30
Baseline commit: `860a6d7`
Protected DB: `backend/db.sqlite3` (`2F5E417DB92A408412F1B08652501DDA2FE19D191A7B694B67228D5065802293`, `688128` bytes)

## Phase Summary

| Phase | Name | Status | Notes |
|---|---|---|---|
| R0 | Project baseline & audit closure | DONE | R0.1–R0.8 implemented and verified; 124/124 frontend tests pass; 6 stale browser tests quarantined in `docs/testing/QUARANTINE.md` |
| R1 | Authorization, scope & tenant model | DONE | R1.1–R1.10 implemented (`AUTHORIZATION_MATRIX.md`, `apps/common/policy.py`, fail-closed views/querysets, `test_authorization_matrix.py`) |
| R2 | Attendance lifecycle & correction integrity | DONE | R2.1–R2.8 implemented (all-role finalization lock 409, `select_for_update`, per-record audit diffs, no status coercion, Probe P03, partial unique index, stale 409, PG audit trigger) |
| R3 | File security, config & session hardening | DONE | R3.1, R3.3, R3.5, R3.6, R3.7 implemented (no public `/media/` evidence, `X-Accel-Redirect`, UUID escalation uploads + validation, atomic `EmailOTP.verify`, `SECURE_REFERRER_POLICY`, `.dockerignore`); R3.4 token hashing deferred/noted |
| R4 | Attendance calculation unification & truthfulness | DONE | R4.1–R4.6 implemented (`ATTENDANCE_CALCULATION_SPEC.md`, unrounded threshold comparison, removed fabricated `88.2`/`86.5`/`84.1`/`82.5`/`68` fallbacks, unified `students/history_services.py`, `test_r4_calculation_truthfulness.py`) |
| R5 | PostgreSQL production validation environment | DONE (CI + Compose) | `docker-compose.test-pg.yml`, `scripts/test/run_pg_suite.{sh,ps1}`, full backend suite on PostgreSQL 15 in `.github/workflows/ci.yml` |
| R6 | Academic master data, student lifecycle & Faculty Adviser | IN PROGRESS | Timetable state machine, interventions recipient validation, frontend static catalog cleanup |
| R7 | Collaborative timetable & room coordination | PENDING | — |
| R8 | Notifications & communication | PENDING | — |
| R9 | Academic escalation workflows | PENDING | — |
| R10 | Frontend integration & UX | PENDING | — |
| R11 | Reliability, monitoring, backup & recovery | PENDING | — |
| R12 | Automated testing & E2E acceptance | PENDING | — |
| R13 | Security, dependency & privacy review | PENDING | — |
| R14 | Infrastructure provisioning | BLOCKED (institutional) | External hosting/DNS/TLS/SMTP; developer prep only |
| R15 | Staging deployment | PARTIAL (local compose) | External host blocked on R14; local compose verified |
| R16 | Institutional acceptance testing (UAT) | BLOCKED (institutional) | Requires college UAT leads & pilot |
| R17 | Production launch | BLOCKED (institutional) | Requires R16 sign-off & go-live approval |
| R18 | Post-launch monitoring & maintenance | BLOCKED (institutional) | Post-launch |

## Detailed Task Log

| Phase | Task ID | Status | Implementation | Tests / Evidence | Blockers / Next Action |
|---|---|---|---|---|---|
| R0 | R0.1–R0.8 | DONE | CI db check skip, test `MEDIA_ROOT`/`BACKUP_ROOT`/`.codebase` isolation, weekday-safe corrections, explicit email settings, 6 browser tests quarantined, `NOTIFICATION_DISPATCH_MODE`, superseded banners, `CONTRIBUTING.md` | `validate.py` PASS; `vitest` 124/124; `vite build` PASS; `test_backup_restore_command.py` 8/8 | — |
| R1 | R1.1 | DONE | `docs/requirements/AUTHORIZATION_MATRIX.md` | Matrix documented | Institutional sign-off (INST-02,09,10,11) |
| R1 | R1.2 | DONE | `backend/apps/common/policy.py` (`user_scope`, `can`, fail-closed `same_institution`/`same_department`) | `tests/test_policy.py` 2/2 | — |
| R1 | R1.3 | DONE | Existing `institutions/0003_backfill_gcoek_tenant.py` + `TimetableSlot.save()`/`LectureSession.save()` institution inheritance + `conftest.py` `institution` fixture | Verified across all test suites | — |
| R1 | R1.4 | DONE | `attendance/views.py`, `synchronization/services.py`, `reports/views.py` fail-closed policy | `test_attendance`, `test_offline_sync`, `test_reports`, `test_rbac` PASS | — |
| R1 | R1.5 | DONE | `accounts/views.py` `UserViewSet` institution scoping, `PLATFORM_ADMIN` escalation block, last-admin protection, audit logging | `test_probe_p04` PASS | — |
| R1 | R1.6 | DONE | `academics/views.py` & `faculty/views.py` dept-scoped writes + `Cache-Control: private` | `test_master_data_cross_department_write_blocked_and_cache_private` PASS | — |
| R1 | R1.7 | DONE | `audit/services.py` records `institution`; `audit/views.py` scopes HOD to own dept & blocks `INSTITUTE_OFFICE` | `test_probe_p07` PASS | — |
| R1 | R1.8 | DONE | `timetable/views.py` `DepartmentTimetableProposalViewSet` permissions & dept/faculty scoping | `test_probe_p05` + `test_collaborative_timetable` 6/6 PASS | State machine in R7 |
| R1 | R1.9 | DONE | `corrections/views.py` & `escalations/views.py` (`_assert_case_access`) fail-closed scoping | `test_academic_escalations` 7/7 PASS | — |
| R1 | R1.10 | DONE | `backend/tests/test_authorization_matrix.py` | 5/5 PASS | — |
