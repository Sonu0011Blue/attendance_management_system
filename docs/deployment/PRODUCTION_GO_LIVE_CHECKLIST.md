# AMS — Production Go-Live & Verification Checklist

**Target System:** College Attendance Management System (AMS)  
**Target Institution:** Government College of Engineering (GCOE) Kolhapur  
**Purpose:** Pre-Flight Verification, Execution Gates, and Post-Deployment Acceptance Protocol

---

## Phase 1: Pre-Deployment Readiness Gates (Before Starting Services)

Do NOT proceed with live production deployment until every item in this phase is verified:

### 1.1 Infrastructure & OS
- [ ] Server provisioned (Ubuntu 22.04 LTS / Debian 12, min 4 vCPU, 8 GB RAM, 80 GB NVMe).
- [ ] Dedicated, non-root system service user (`ams`) created with home directory `/var/www/ams`.
- [ ] System packages installed: `python3.11`, `postgresql-15`, `redis-server`, `nginx`, `git`, `certbot`.
- [ ] System timezone set to Indian Standard Time: `timedatectl set-timezone Asia/Kolkata`.
- [ ] Host firewall configured: Ports 80 and 443 open; port 22 restricted to admin IPs; all database and cache ports closed to external traffic.

### 1.2 Domain, DNS & TLS/HTTPS
- [ ] Official institutional subdomain created in college DNS (e.g., `attendance.gcoek.ac.in`).
- [ ] DNS `A` record verified to resolve to the server's public IPv4 address (`dig +short attendance.gcoek.ac.in`).
- [ ] TLS certificate acquired (Let's Encrypt via Certbot or college institutional wildcard `.crt`/`.key`).
- [ ] HTTPS redirect verified (HTTP automatically 301-redirects to HTTPS).

### 1.3 Database & Message Broker
- [ ] PostgreSQL 15 running and enabled at boot (`systemctl is-active postgresql`).
- [ ] Production database (`ams_production`) created with `UTF8` encoding.
- [ ] Dedicated PostgreSQL user (`ams_prod_user`) created with strong password and granted privileges.
- [ ] Redis server running and enabled at boot (`systemctl is-active redis-server`).
- [ ] Redis responds to `redis-cli ping` with `PONG`.

### 1.4 Institutional Email & Secrets
- [ ] Institutional SMTP service account provisioned (`ams-alerts@gcoek.ac.in`) with credentials.
- [ ] Port 587/STARTTLS network route to SMTP server verified via `telnet` or `nc`.
- [ ] High-entropy `SECRET_KEY` generated (minimum 50 characters, cryptographically random).
- [ ] Fernet `MFA_ENCRYPTION_KEY` generated for encrypting TOTP secrets at rest.
- [ ] Production `.env` file created in `/var/www/ams/app/backend/.env` with `chmod 600`.
- [ ] `DEBUG=False` strictly configured in `.env`.
- [ ] Development backdoors (`DEV_STATIC_OTP`, `DEV_MFA_TESTING`) confirmed absent or unset.

---

## Phase 2: Deployment Execution Sequence

Execute the deployment in this strict order:

### 2.1 Code & Virtual Environment
- [ ] Codebase cloned from `main` branch into `/var/www/ams/app`.
- [ ] Virtual environment created in `/var/www/ams/venv`.
- [ ] Dependencies installed: `pip install -r requirements.txt`.
- [ ] Requirements audit: verify `gunicorn`, `psycopg2-binary`, `celery`, `redis` installed cleanly.

### 2.2 Database Initialization
- [ ] Run initial migrations: `python manage.py migrate`.
- [ ] Execute sequence reset for seeded institution:
  ```sql
  SELECT setval(pg_get_serial_sequence('institutions_institution', 'id'), coalesce(max(id), 1)) FROM institutions_institution;
  ```
- [ ] Create initial institutional administrator: `python manage.py createsuperuser`.

### 2.3 Frontend & Static Asset Build
- [ ] Frontend dependencies installed: `cd frontend && npm ci`.
- [ ] Production bundle built: `npm run build`.
- [ ] Bundle deployed to `/var/www/ams/frontend/dist/`.
- [ ] Django static files collected: `cd backend && python manage.py collectstatic --noinput`.

### 2.4 Service Management & Start
- [ ] Systemd units installed in `/etc/systemd/system/`:
  - `ams-gunicorn.service`
  - `ams-celery-worker.service`
  - `ams-celery-beat.service`
- [ ] Daemon configuration reloaded: `sudo systemctl daemon-reload`.
- [ ] Services enabled: `sudo systemctl enable ams-gunicorn ams-celery-worker ams-celery-beat`.
- [ ] Services started: `sudo systemctl start ams-gunicorn ams-celery-worker ams-celery-beat`.
- [ ] Nginx configuration installed and tested: `sudo nginx -t && sudo systemctl reload nginx`.

---

## Phase 3: Post-Deployment Smoke & Acceptance Verification

Perform these live functional checks immediately after starting services:

### 3.1 Health & Diagnostics Probes
- [ ] **System Health Check**:
  ```bash
  curl -i https://attendance.gcoek.ac.in/api/v1/health/
  ```
  Expected: HTTP 200 OK with `status: "healthy"`, database connected, migrations current.
- [ ] **Notification Queue Health**:
  ```bash
  curl -i -H "Authorization: Token <ADMIN_TOKEN>" https://attendance.gcoek.ac.in/api/v1/notifications/health/
  ```
  Expected: HTTP 200 OK with `status: "healthy"`, `celery_task_always_eager: false`, broker configured.
- [ ] **Security Headers Check**:
  ```bash
  curl -I https://attendance.gcoek.ac.in/
  ```
  Expected: `X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff`, `Strict-Transport-Security` present.

### 3.2 End-to-End User Journeys
- [ ] **Web SPA Landing**: Load `https://attendance.gcoek.ac.in` in browser; verify clean login form renders without console errors.
- [ ] **Passwordless OTP Login**: Enter valid registered faculty email; confirm 6-digit numeric OTP is received via institutional email within 30 seconds.
- [ ] **OTP Authentication**: Enter OTP; confirm redirect to Faculty Dashboard with authenticated role and department.
- [ ] **Timetable Roster View**: Verify today's scheduled lectures and practical laboratory batches load dynamically from database.
- [ ] **Take Attendance**: Mark Present/Absent across student roster and submit; confirm attendance is saved and visible in history.
- [ ] **Offline Draft Persistence**: Disconnect browser network in DevTools; record attendance draft; confirm draft persists in IndexedDB and syncs upon reconnection.
- [ ] **HOD Dashboard & Approvals**: Log in as HOD; verify departmental faculty submission rates, correction requests, and approval workflow.
- [ ] **Principal / Admin Analytics**: Verify institutional aggregate statistics and statutory 75% threshold reports load without errors.
- [ ] **Export Verification**: Generate student roster export and statutory CSV/PDF report; confirm file downloads cleanly.

### 3.3 Background Services & Log Monitoring
- [ ] Gunicorn logs: Check `/var/log/ams/gunicorn_error.log` (must be free of traceback errors).
- [ ] Celery worker logs: Check `/var/log/ams/celery_worker.log` (must show task claims and completions).
- [ ] Celery beat logs: Check `/var/log/ams/celery_beat.log` (must show scheduled sweeps firing every 120s and 300s).
- [ ] Outbox status: Verify database table `notifications_notificationoutbox` shows sent alerts transitioning to `SENT` with `sent_at` timestamp.

---

## Phase 4: Rollback & Emergency Plan

In the event of an unexpected critical blocker during deployment:

1. **Immediate Traffic Maintenance**:
   Switch Nginx to maintenance mode:
   ```bash
   # In /etc/nginx/sites-available/ams.conf, uncomment maintenance page or:
   sudo systemctl stop ams-gunicorn
   ```
2. **Service State Inspection**:
   ```bash
   sudo journalctl -u ams-gunicorn -n 100 --no-pager
   sudo journalctl -u ams-celery-worker -n 100 --no-pager
   ```
3. **Database Restore** (if schema migration failed):
   ```bash
   dropdb -h 127.0.0.1 -U ams_prod_user ams_production
   createdb -h 127.0.0.1 -U ams_prod_user ams_production
   gunzip -c /var/backups/ams/ams_backup_PRE_DEPLOY.sql.gz | psql -h 127.0.0.1 -U ams_prod_user ams_production
   ```
4. **Git Version Rollback**:
   ```bash
   cd /var/www/ams/app
   git checkout <PREVIOUS_STABLE_COMMIT_HASH>
   sudo systemctl restart ams-gunicorn ams-celery-worker ams-celery-beat
   ```
