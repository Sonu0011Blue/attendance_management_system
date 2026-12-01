# AMS — PostgreSQL Verification (commit `df81e3c`)

Verification date: 2026-11-30

## 1. Verdict

**PostgreSQL compatibility is partially established.** There is real evidence that migrations apply from zero and that the functional suite passes on PostgreSQL 15, but only from **one** CI run. The database behaviours that matter most in production — row locking under concurrency, `SKIP LOCKED` claiming, advisory locks, the audit trigger, partial unique indexes under contention, backup/restore — are **not demonstrated**.

## 2. What was verified

| Item | Evidence | Result |
|---|---|---|
| The CI job really uses PostgreSQL | Run 46366513088 log: `postgres:15-alpine` service; `DATABASE_URL` set to `postgres://…@localhost:5432/ams_ci_test`; `settings.py` selects `django.db.backends.postgresql` for that scheme | Verified |
| Migrations apply from zero | Same log: `migrate --noinput` applied all apps (`academics`, `accounts`, …, `escalations`) with `OK` | Verified (once) |
| Full functional suite | `446 passed, 1 skipped, 1 xpassed in 69.78s` (browser modules excluded) | Verified (once) |
| Sequence reset migration `institutions/0007_reset_institution_sequence.py` | Code: on PostgreSQL only, `setval(pg_get_serial_sequence(...), COALESCE(MAX(id),1), true)`. Needed because `0002_seed_gcoek` inserts an explicit id | Correct; with an empty table, the next id is 2 (cosmetic) |
| Audit immutability trigger `audit/0005_postgres_immutability_trigger.py` | Code: `BEFORE UPDATE OR DELETE … FOR EACH ROW` raises; created in CI migrate | Created; **no test asserts that UPDATE/DELETE actually fails** |
| Partial unique index `unique_open_correction_per_record` | Migration `corrections/0003`; condition `status IN ('PENDING','INFO_REQUESTED')` | Created; concurrent duplicate submission is not tested |

## 3. What remains unverified

| Behaviour | Status | Why it matters |
|---|---|---|
| Concurrent finalization (`select_for_update` on `AttendanceSessionState`) | No multi-connection test | Lost updates / double finalization |
| Concurrent correction approval (row locks + stale check) | Logic verified on SQLite (V05); no PostgreSQL contention test | Double application |
| Notification outbox claiming (`select_for_update(skip_locked=True)`) | One non-strict xfail test xpassed once on PostgreSQL; nondeterministic elsewhere | Duplicate delivery; can't claim exactly-once |
| Timetable advisory locks (`timetable/concurrency.py`) | `test_timetable.py` passed within the full PostgreSQL run; no repeated or stress execution | Double-booked slots |
| Audit trigger interaction with `ON DELETE SET NULL` (actor, institution) | Not executed; by reasoning, user/institution deletion will raise | 500s on admin delete (SEC-V-08) |
| Migration reversibility | Not tested | Rollback safety |
| Timezone/date boundaries (IST vs UTC) | Not tested | Session dates around midnight |
| Query performance (`EXPLAIN ANALYZE`, 3,000-student dataset) | Not done | Report latency |
| Backup (`pg_dump -Fc`, encryption) and restore drill | Not executed anywhere | Recovery |
| DatabaseCache (`createcachetable`) in production mode | CI uses `CACHE_BACKEND=locmem` on PostgreSQL | Production cache path untested |

## 4. Local reproduction

I didn't reproduce the PostgreSQL suite locally, and the reason is specific:

- `postgres:15-alpine` (and an older `attendance_management_system-backend:latest` image from 2026-10-22) exist locally, and Docker 29.6.1 is available.
- The host Python has no PostgreSQL driver (`psycopg2` and `psycopg` missing in Python 3.11 and 3.14).
- The old backend image predates current dependencies: `pyotp`, `cryptography` and `celery` are missing in it, so it can't import the current code.
- Every path forward needs a package download (`psycopg2-binary` from PyPI, or a new base image). Downloads need explicit approval under the audit rules, so none was made.

To reproduce once a download is approved: `scripts/test/run_pg_suite.sh` / `.ps1` with `docker-compose.test-pg.yml` (disposable tmpfs PostgreSQL), after `pip install psycopg2-binary` into a virtual environment. Never point it at `backend/db.sqlite3`.

## 5. Acceptance needed for R5 completion

1. Three consecutive green PostgreSQL CI runs.
2. A PostgreSQL-only concurrency suite (finalize, approve, outbox claim, slot creation) using separate connections, passing 20 consecutive runs.
3. A test asserting the audit trigger rejects UPDATE/DELETE, with user deletion handled without a 500.
4. Migration reversibility for recent migrations.
5. A backup → restore drill on PostgreSQL with row-count and checksum comparison.
