# Staging Deployment Guide

**System:** College Attendance Management System (AMS)
**Target Hostname:** `ams-staging.gcoek.ac.in`
**Deployment Tool:** Docker Compose (`docker-compose.staging.yml`) + Nginx Reverse Proxy (`deploy/nginx/staging.conf`)
**Readiness Status:** `READY FOR STAGING SMOKE TEST`
**Physical Infrastructure Status:** `BLOCKED — EXTERNAL DEPENDENCY` (Campus IT DNS/host unprovisioned)

---

## 1. Staging Topology

```mermaid
flowchart TD
    Client["Client Browser / Mobile"] -->|HTTPS 443| Nginx["Nginx Reverse Proxy Container<br/>(deploy/nginx/staging.conf)"]
    Nginx -->|Static Vite Bundle Cache| StaticStore["Static Dist (/usr/share/nginx/html)"]
    Nginx -->|Proxy Pass /api/v1/| Gunicorn["Django Gunicorn Container (Port 8000)<br/>4 WSGI Workers"]
    Gunicorn --> Postgres[("PostgreSQL 15 Container<br/>(Persistent Volume ams_staging_pgdata)")]
```

---

## 2. Execution Runbook (When Campus DNS Resolves)

Once college IT assigns the DNS A-record pointing `ams-staging.gcoek.ac.in` to the designated server:

1. **Clone repository on staging VPS**:
   ```bash
   git clone git@github-personal:Sonu0011Blue/attendance_management_system.git /opt/ams
   cd /opt/ams
   ```
2. **Configure Staging Environment**:
   ```bash
   cp .env.example .env.staging
   # Set DJANGO_SECRET_KEY, POSTGRES_PASSWORD, and ALLOWED_HOSTS=ams-staging.gcoek.ac.in
   ```
3. **Execute Staging Deployment Script**:
   ```bash
   bash deploy/staging-up.sh
   ```
4. **Execute Post-Deployment Smoke Test**:
   ```bash
   python -m pytest backend/tests/test_playwright_e2e_verification.py -v
   ```
