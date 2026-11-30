# Testing, Verification & Deployment Gaps Report

> [!IMPORTANT]
> **Superseded:** For the authoritative system assessment, gap register, and completion roadmap, see [docs/roadmap/README.md](../roadmap/README.md) and [AMS_FINAL_DEFINITION_OF_DONE.md](../roadmap/AMS_FINAL_DEFINITION_OF_DONE.md).

**Document ID:** AUD-TEST-001  
**Date:** October 21, 2026  
**Auditor:** Antigravity Senior QA Lead & DevOps Engineer  
**Repository:** `C:\Users\DELL\Downloads\Attendance\attendance_management_system`  
**Git Baseline Commit:** `985626e7eb80dde0d99fd42f69c7718331389559` (`origin/main`)  

---

## 1. What Existing Tests Prove vs What They Do NOT Prove

The automated test suite contains **54 passing tests** across 13 test modules:

```mermaid
graph TD
    subgraph Proven["What Existing Tests Actually Prove"]
        A1["Django ORM Models & Constraints (50 tests)"]
        A2["Business Logic: 75% boundary, 24h corrections"]
        A3["Playwright DOM: Roster UI, Form Entry, Tab Reload (4 tests)"]
        A4["Native IndexedDB: Writes, Reads, Reload Survival"]
        A5["SHA-256 Idempotency Hashing & Replay Rejection"]
    end

    subgraph Unproven["What Existing Tests Do NOT Prove"]
        B1["Live Browser-to-Django HTTP Socket Communication"]
        B2["Real PostgreSQL Multi-Connection Concurrency"]
        B3["Live Production Data Hydration (All screens blank without demo seed)"]
        B4["Laboratory Practical Batch Finalization"]
        B5["SMTP Delivery Under Network Latency / Timeouts"]
        B6["Query Performance (N+1 query storms unasserted)"]
    end
```

### Detailed Breakdown

| Test Area | What Is Proven | What Is NOT Proven / Remaining Gap |
| :--- | :--- | :--- |
| **Browser Acceptance (`test_browser_acceptance.py`)** | • Headless Chromium DOM renders production Vite bundle.<br>• Native IndexedDB (`AMS_OFFLINE_DB`) durably persists attendance and survives full in-tab page reloads (`page.reload()`).<br>• Client route guards redirect unauthorized roles. | • **Network requests are mocked via `page.route()`.** The browser tests do **NOT** communicate with a live running Django backend.<br>• They do not test live authentication cookie exchange or live DRF error serialization. |
| **Offline Sync Concurrency (`test_offline_sync.py`)** | • Service catches `IntegrityError` on duplicate key and returns committed cached response.<br>• Cross-user key replaying is rejected with `PermissionError`. | • Multi-threaded execution is simulated by monkeypatching `create` to raise `IntegrityError`.<br>• **Does not test genuine concurrent database writers** because SQLite locks the entire database table (`OperationalError: database table is locked`). |
| **Database Engine** | • All models, ForeignKeys, and unique constraints function correctly under SQLite. | • **Zero tests run against PostgreSQL.** PostgreSQL MVCC isolation, row-level locking, connection pooling, and transaction rollbacks are completely unexercised. |
| **Email & Notifications (`test_notifications.py`, `test_auth.py`)** | • Outbox queue creation and 7-day cooldown calculations function properly.<br>• OTP hashing, salting, and attempt counts decrement properly. | • **SMTP network transport is never tested.** Tests rely on mock email backends. SMTP timeouts, TLS handshakes, socket drops, and provider rate limits are unexercised. |
| **Performance & Load** | • Endpoints return HTTP 200 on small fixture datasets (1 division, 3 students). | • **Zero query count assertions (`django_assert_num_queries`).** The 480-query N+1 storm on report generation is completely invisible to the test suite. |

---

## 2. Missing Test Scenarios Register

The following test suites must be implemented before moving to a real college pilot or production deployment:

### 1. Live Browser-to-Backend Integration Suite (E2E)
- **Gap:** Current browser tests mock network calls via `page.route()`. A defect in Django URL routing, CORS configuration, or JSON serializer shape will not be detected by `test_browser_acceptance.py`.
- **Required Test:** Spin up a live `StaticLiveServerTestCase` or Daphne ASGI server in pytest, compile the Vite frontend with `VITE_API_URL=http://localhost:<live-port>/api/v1`, and run Playwright tests against genuine HTTP sockets with zero network mocking.

### 2. Genuine PostgreSQL Concurrency & Deadlock Suite
- **Gap:** Under SQLite, concurrent write requests fail with file locks. Under PostgreSQL, concurrent writes race on row-level locks.
- **Required Test:** Multi-threaded test using `ThreadPoolExecutor(max_workers=5)` executing simultaneous `/api/v1/sync/attendance/` calls against a running PostgreSQL container, asserting that 0 deadlocks or 500 errors occur and exactly one log is committed.

### 3. Query Efficiency & N+1 Regression Suite
- **Gap:** Views currently execute unmetered database queries.
- **Required Test:** Add `django_assert_num_queries` assertions to:
  1. `MonthlyAttendanceReportPDFView`: Assert $\le 3$ SQL queries for an 80-student division.
  2. `SubmitAttendanceView`: Assert $\le 5$ SQL queries during attendance finalization.
  3. `SessionRosterView`: Assert $\le 2$ SQL queries with `select_related` / `prefetch_related`.

### 4. Lab Practical Batch Roster & Finalization Suite
- **Gap:** No tests exist verifying that a session scheduled for Batch B1 (20 students) can be finalized when only 20 students are marked.
- **Required Test:** Unit test creating Division A with Batches B1, B2, B3, scheduling a Lab session for B1, marking 20 students, and verifying `state.status == 'FINALIZED'`.

### 5. Multi-Tab Client Storage Synchronization Suite
- **Gap:** Multi-tab IndexedDB queue drainage has never been tested.
- **Required Test:** Playwright test opening two browser contexts/tabs simultaneously with 3 pending operations in IndexedDB, triggering sync in both tabs, and verifying that zero operations are duplicated or dropped.

---

## 3. Deployment, Infrastructure & DevOps Gaps

### 1. Absence of Background Job Worker & Scheduler
- **Current State:** Notification outbox processing (`process_outbox_queue`) and semester timetable generation are implemented as manual scripts or management commands.
- **Operational Gap:** There is no running background worker or cron scheduler. If an administrator does not manually run `scripts/maintenance/process_outbox.py`, statutory attendance warning emails are **never dispatched to students**.
- **Requirement for Pilot:** Add a systemd service (`ams-outbox.service`) and systemd timer (`ams-outbox.timer`) running every 5 minutes on the VPS.
- **Requirement for Production:** Deploy Redis + Celery worker and Celery Beat scheduler for background tasks, email dispatch, and async report generation.

---

### 2. Local-Only Database Backups (Single Point of Failure)
- **Current State:** `scripts/maintenance/backup_database.sh` dumps PostgreSQL to `/var/backups/ams` on the local VPS disk and prunes files older than 30 days.
- **Operational Gap:** If the VPS disk becomes corrupt, the hypervisor crashes, or the server is compromised, **all database backups are lost simultaneously with the primary database**.
- **Requirement:** Integrate automated, encrypted off-server backups:
  ```bash
  # Example off-server replication
  rclone copy /var/backups/ams/ remote-s3:ams-college-backups/ --fast-list
  ```
- Configure daily off-site backup rotation with a 90-day retention policy and quarterly test restoration drills.

---

### 3. Web Server & Reverse Proxy Hardening Gaps
- **Current State:** `scripts/deployment/setup_systemd.sh` creates a basic Gunicorn service with 3 workers bound to `/run/ams.sock`.
- **Operational Gaps in Hostinger VPS Setup:**
  1. **Nginx Reverse Proxy Config Missing:** No Nginx configuration file is provided in the repository to map `/api/` to Gunicorn and serve the frontend static files.
  2. **Client IP Header Forwarding:** Nginx must be configured to pass real client IP headers:
     ```nginx
     proxy_set_header X-Real-IP $remote_addr;
     proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
     proxy_set_header X-Forwarded-Proto $scheme;
     ```
  3. **Static & Media Asset Handling:** Gunicorn should never serve static assets in production; Nginx must serve `/static/` and `/media/` directly with caching headers.
  4. **SPA URL Rewriting:** Because React uses client-side routing, Nginx requires:
     ```nginx
     location / {
         root /opt/ams/attendance_management_system/frontend/dist;
         try_files $uri $uri/ /index.html;
     }
     ```

---

### 4. Observability, Logging & Alerting Gaps
- **Current State:** Django logs to stdout; Gunicorn logs to `/var/log/ams/gunicorn_error.log`.
- **Operational Gaps:**
  - **No Centralized Error Reporting:** If an unhandled exception or database error occurs, administrators have no notification unless they SSH into the VPS and inspect log files manually.
  - **No Health Check Endpoint:** There is no `/healthz` or `/api/v1/health/` endpoint verifying database connectivity, disk space, and worker status for automated uptime monitoring (e.g. UptimeKuma or Pingdom).
  - **No Log Rotation:** Without `logrotate` configuration, `/var/log/ams/gunicorn_access.log` will steadily consume disk space on the Hostinger VPS.

---

### 5. Disaster Recovery & Rollback Plan Gaps
- **Current State:** No automated database rollback or zero-downtime deployment script exists.
- **Operational Gaps:**
  - If a Django database migration fails during deployment, the service remains down.
  - No documented Runbook exists for:
    1. Restoring a PostgreSQL backup from scratch onto a clean VPS.
    2. Revoking compromised secret keys or database credentials.
    3. Recovering from an SMTP provider outage during examination attendance lockouts.

---

## 4. Prioritized Action Matrix for DevOps & QA

| Area | Immediate Requirement (Pre-Pilot) | Production Requirement (Pre-Launch) |
| :--- | :--- | :--- |
| **Testing** | • Add live browser-to-backend Playwright test.<br>• Add query count assertions (`django_assert_num_queries`). | • Configure GitHub Actions CI matrix with PostgreSQL 16 container.<br>• Implement multi-tab Web Locks test. |
| **Worker Automation** | • Deploy systemd timer for outbox processing (`ams-outbox.timer`). | • Deploy Celery + Redis for async email and report processing. |
| **Backups** | • Add secondary local backup directory on separate partition. | • Implement automated encrypted rclone to S3-compatible cloud storage. |
| **Monitoring** | • Add `/api/v1/health/` health-check endpoint for database ping. | • Configure logrotate for Gunicorn logs.<br>• Integrate Sentry or structured error alerts. |
| **Web Server** | • Provide production Nginx reverse proxy template in `scripts/deployment/`. | • Configure SSL via Let's Encrypt with auto-renewal cron.<br>• Set up rate-limiting zones in Nginx. |
