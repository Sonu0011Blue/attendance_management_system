# AMS — Test and CI Verification (commit `df81e3c`)

Verification date: 2026-11-30

## 1. Environment

| Item | Value |
|---|---|
| OS | Windows 11 (local); `ubuntu-latest` (CI) |
| Python | 3.11.9 local; 3.11.18 CI |
| Django | 5.2.17 |
| Node | local Node (npm 10 toolchain); Node 20 CI |
| Backend DB (local) | pytest-django in-memory SQLite; `SQLITE_DB_NAME` pointed at a scratch path as a safety net |
| Email (local) | `EMAIL_PROVIDER=console`, `EMAIL_BACKEND=locmem`, `EMAIL_HOST=127.0.0.1`, `EMAIL_PORT=1`, password empty (no real SMTP possible) |
| Protected DB | `backend/db.sqlite3` SHA-256 `2F5E417D…5802293`, 688,128 bytes — unchanged before and after |

## 2. Local results (independently executed)

| Area | Command | Collected | Passed | Failed | Skipped | Xfailed | Xpassed | Duration |
|---|---|---|---|---|---|---|---|---|
| Backend, full (including browser modules) with coverage | `python -m pytest -p no:cacheprovider -o addopts="" -q -rfEsxX --cov=backend/apps` (repo root) | 464 | **458** | **1** | 0 | 4 | 1 | 383 s |
| Backend coverage | same run | 14,220 statements, 2,570 missed | **82%** | | | | | |
| Frontend typecheck | `npx tsc --noEmit` | — | pass | 0 | | | | — |
| Frontend unit | `npx vitest run` | 124 (22 files) | **124** | 0 | | | | 23.8 s |
| Frontend build | `npx vite build --outDir <scratch>` | — | pass | | | | | 11.1 s |
| Playwright virtualization (200 and 500 students) | part of the full run above (`test_browser_acceptance.py`) | 2 | 2 | 0 | | | | — |
| Other Playwright tests in `test_browser_acceptance.py` (IndexedDB reload survival, 409 conflict, RBAC routes, P0 ID mapping, secure logout, cross-user queue isolation, responsive) | part of the full run | 7 | 7 | 0 | | | | — |
| Codebase validation | `python scripts/codebase/validate.py` | — | pass | | | | | — |
| Independent security probes | `verify_probes_test.py` (scratch) | 15 | 15 (observational) | | | | | 8.5 s |

**The single local failure:** `test_live_browser_integration.py::test_real_browser_to_django_live_workflow`. Step 6 re-submits to a session the test itself has just finalized and expects 400/404/422; it gets **409**. This is a **stale test**: R2 correctly changed finalized-session writes to 409 `USE_CORRECTION_WORKFLOW`. The module is excluded from CI (`--ignore`), so the drift went undetected. Its "no partial persistence on an invalid student ID" assertion is now effectively untested in this scenario.

**Reported vs observed**

| Claim (execution tracker / report) | Observed |
|---|---|
| Backend 447 passed, 1 xpassed | CI SQLite: **446 passed, 1 skipped, 1 xfailed**; CI PostgreSQL: **446 passed, 1 skipped, 1 xpassed**; local full: **458 passed, 1 failed, 4 xfailed, 1 xpassed** (local includes browser modules excluded from CI). No run produced "447 passed, 1 xpassed" |
| Coverage 82% | **Confirmed** (82%) |
| Vitest 124 passed | **Confirmed** |
| TypeScript / build pass | **Confirmed** |
| R6 + timetable tests 28 passed | Included in the full run (all pass). `test_r6_master_data.py` contains only **2** tests |
| R7/R8 probes 4 passed | Confirmed (`test_r7_r8_probes.py`, 4 tests). Those probes did **not** catch the finalize-bypass or unverified-guardian defects found here |
| Playwright virtualization 2 passed | **Confirmed** locally and in CI |
| Codebase validation passed | **Confirmed** |
| PostgreSQL CI passed | **Confirmed for one run** (see section 3) |

## 3. CI verification (GitHub Actions)

Run **46366513088** for `df81e3c` — `completed / success`. Per-job and per-step results (from `gh run view --json jobs`) and the full log (16,264 lines) were inspected.

| Job | Result | Test output in log |
|---|---|---|
| validate-and-test → Verify Codebase Intelligence | success | protected-DB check skipped in CI (`CI=true`) |
| validate-and-test → Django checks / makemigrations --check / spectacular | success | — |
| validate-and-test → Backend suite (SQLite) | success | `446 passed, 1 skipped, 1 xfailed in 48.17s` |
| validate-and-test → Repository-clean check | success | `git status --porcelain` empty |
| validate-and-test → **Full backend suite on PostgreSQL 15** | success | `migrate --noinput` applied every migration from zero against the `postgres:15-alpine` service; `446 passed, 1 skipped, 1 xpassed in 69.78s` |
| Frontend typecheck / unit / build | success | `22 files, 124 passed` |
| Playwright Browser Acceptance | success | `2 passed, 8 deselected in 5.60s` |

**History:** the six preceding roadmap commits (`46291d3` … `035c67f`) all have **failed** CI runs. Only the last commit is green, so there is **one** green run, not the three consecutive runs required by the Definition of Done §4.1.

### CI findings

| ID | Finding | Severity |
|---|---|---|
| CI-01 | The browser job runs only `-k virtualization`. The other 8 tests of `test_browser_acceptance.py` are **deselected**: 7 passing, non-quarantined tests (offline IndexedDB, 409 conflict, RBAC, logout, cross-user isolation, responsive, ID mapping) are silently not run in CI, plus 1 quarantined test | High |
| CI-02 | `test_playwright_e2e_verification.py` (3 quarantined) and `test_live_browser_integration.py` (1 stale, failing) are `--ignore`d in every CI job | Medium |
| CI-03 | `docs/testing/QUARANTINE.md` says quarantined tests are `xfail(strict=True)`, but `test_concurrent_workers_do_not_double_deliver` is `strict=False`. It xfailed on CI SQLite, xpassed on CI PostgreSQL, xpassed locally today, and **failed** locally in the original audit run. It is nondeterministic, and a single PostgreSQL xpass is not proof of exactly-once claiming | Medium |
| CI-04 | `test_safe_backup_creation_and_baseline_protection` is `skipif(CI)`, so the in-app backup service is never exercised in CI | Low |
| CI-05 | CI installs `requirements.txt`, while the Dockerfile installs `requirements.lock`. The lock lacks `pyotp` and `cryptography`, which are imported at module level (`accounts/views.py:2`, `accounts/crypto.py:7`). CI therefore can't detect that container images built from the lock will fail to import the app | **High (deployment blocker)** |
| CI-06 | `DATABASE_URL: "sqlite:///:memory:"` in the checks step is not a recognised scheme in `settings.py` (falls back to the file SQLite) — harmless but misleading | Low |

## 4. Quarantined and excluded browser tests — investigation

| Test | Location | Marker | CI | Local result | Classification |
|---|---|---|---|---|---|
| `test_browser_otp_login_and_role_navigation` | `test_browser_acceptance.py` | xfail strict | deselected | xfailed | **Stale selector** (`Send code`); the OTP login flow it covers has **no current browser coverage** — missing coverage |
| `test_e2e_authentication_flow_and_viewports` | `test_playwright_e2e_verification.py` | xfail strict | ignored | xfailed | Stale; missing coverage (login across viewports) |
| `test_e2e_faculty_workflows_and_modals` | same | xfail strict | ignored | xfailed | Stale; missing coverage (faculty modals) |
| `test_e2e_admin_workflows_and_modals` | same | xfail strict | ignored | xfailed | Stale; missing coverage (admin flows) |
| `test_real_browser_to_django_live_workflow` | `test_live_browser_integration.py` | none | ignored | **failed** | Stale assertion after R2 (expects 400, gets correct 409) |
| 7 other tests in `test_browser_acceptance.py` | — | none | deselected | **passed** | Working tests silently excluded from CI (CI-01) |
| `test_concurrent_workers_do_not_double_deliver` | `test_notification_reliability.py` | xfail non-strict | run | xpassed | Flaky / nondeterministic (CI-03) |

**Conclusion:** the "eight quarantined legacy browser tests" are really 4 stale quarantined tests, 1 stale non-quarantined failing test, and 7 working tests excluded by the `-k` filter. All 4 stale tests represent **missing coverage of real flows** (login and role navigation), not obsolete features.

## 5. Virtualization (R10.2)

- Implementation: a hand-written windowing in `frontend/src/pages/faculty/MarkAttendance.tsx` (`ROW_HEIGHT = 56`, overscan 3, spacer divs). `@tanstack/react-virtual` remains unused.
- Tests: 200 students and 500 students both **pass** locally and in CI. Each asserts 5–25 mounted rows initially and after scrolling, and that marks set on the first and last student survive into the submitted payload.
- Not covered by these tests: draft persistence across reload with a large roster (covered only by the small-roster IndexedDB test); variable row heights (rows use `minHeight`, so taller rows would desynchronise offsets); keyboard navigation in the windowed list.

## 6. R0 claims checked

| Claim | Verdict |
|---|---|
| CI no longer requires `backend/db.sqlite3` | **Verified** (`validate.py` skips when `CI=true`; CI green from a clean checkout) |
| SQLite tests use disposable databases | **Verified** (pytest-django in-memory) |
| PostgreSQL 15 tests actually execute | **Verified for one run** (migrations applied from zero; 446 tests passed) |
| Test media/backup directories isolated | **Verified** (autouse `MEDIA_ROOT`/`BACKUP_ROOT` → `tmp_path`; no files written to `backend/media` by the suite; CI clean-tree step passes) |
| `.codebase` artefacts not nondeterministically rewritten | **Verified** (tracked tree clean after a full local run) |
| Browser tests properly configured | **Not verified** (CI-01, CI-02) |
| No silent skips or unjustified quarantine | **Not verified** (CI-01, CI-03, CI-04) |
