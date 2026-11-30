# College Attendance Management System (AMS)

> [!IMPORTANT]
> **Superseded:** For the authoritative system assessment, gap register, and completion roadmap, see [docs/roadmap/README.md](../roadmap/README.md) and [AMS_FINAL_DEFINITION_OF_DONE.md](../roadmap/AMS_FINAL_DEFINITION_OF_DONE.md).

## Controlled Staging Deployment Runbook & Operational Plan

**Target Host:** Linux VPS (Ubuntu 22.04 LTS recommended)  
**Host Specifications:** 2 vCPU, 4GB RAM, 40GB SSD  
**Architecture Topology:** Nginx Reverse Proxy (HTTPS/SSL) -> Gunicorn WSGI (Python 3.11) -> PostgreSQL 15 Database Container  
**Staging Hostname:** `staging.college-ams.edu`  

---

### 1. Architectural Topology Overview

```mermaid
flowchart TD
    Client["Client Browser / Mobile PWA"] -->|HTTPS / Port 443| Nginx["Nginx Reverse Proxy\n(staging.college-ams.edu)"]
    Nginx -->|Static Assets /dist/| FrontendStatic["Compiled React Vite SPA\n(/usr/share/nginx/html)"]
    Nginx -->|/api/* & /admin/*| Gunicorn["Gunicorn WSGI Application\n(Port 8000, 3 Workers)"]
    Nginx -->|/static/*| DjangoStatic["Django Collected Staticfiles"]
    Gunicorn -->|Database Queries| Postgres["PostgreSQL 15 Container\n(ams_staging @ Port 5432)"]
    Gunicorn -->|SMTP Outbox| MailServer["Institutional SMTP Relay\n(smtp.college-ams.edu)"]
```

---

### 2. Pre-Requisites & Environment Preparation

#### 2.1 Firewall Configuration (UFW)
```bash
sudo ufw default deny incoming
sudo ufw default allow outgoing
sudo ufw allow 22/tcp comment 'SSH Management'
sudo ufw allow 80/tcp comment 'HTTP / ACME Challenge'
sudo ufw allow 443/tcp comment 'HTTPS Production'
sudo ufw enable
```

#### 2.2 Docker & Compose Installation
```bash
sudo apt-get update
sudo apt-get install -y ca-certificates curl gnupg lsb-release
sudo mkdir -p /etc/apt/keyrings
curl -fsSL https://download.docker.com/linux/ubuntu/gpg | sudo gpg --dearmor -o /etc/apt/keyrings/docker.gpg
echo \
  "deb [arch=$(dpkg --print-architecture) signed-by=/etc/apt/keyrings/docker.gpg] https://download.docker.com/linux/ubuntu \
  $(lsb_release -cs) stable" | sudo tee /etc/apt/sources.list.d/docker.list > /dev/null
sudo apt-get update
sudo apt-get install -y docker-ce docker-ce-cli containerd.io docker-compose-plugin
```

---

### 3. Step-by-Step Staging Provisioning Sequence

#### Step 1: Clone Repository & Select Milestone
```bash
git clone https://github.com/organization/attendance_management_system.git /opt/ams-staging
cd /opt/ams-staging
git checkout main
```

#### Step 2: Configure Staging Environment Secrets
Create `/opt/ams-staging/.env`:
```ini
DEBUG=False
SECRET_KEY=generate-a-strong-random-64-char-string-for-staging-only
ALLOWED_HOSTS=staging.college-ams.edu,backend,localhost,127.0.0.1
CORS_ALLOWED_ORIGINS=https://staging.college-ams.edu

# PostgreSQL Configuration
POSTGRES_DB=ams_staging
POSTGRES_USER=ams_user
POSTGRES_PASSWORD=use-a-strong-generated-database-password-here
DATABASE_URL=postgres://ams_user:use-a-strong-generated-database-password-here@db:5432/ams_staging

# Institutional Email Configuration
EMAIL_BACKEND=django.core.mail.backends.smtp.EmailBackend
EMAIL_HOST=smtp.college-ams.edu
EMAIL_PORT=587
EMAIL_USE_TLS=True
EMAIL_HOST_USER=notifications@college-ams.edu
EMAIL_HOST_PASSWORD=smtp-app-password
```

#### Step 3: Compile Frontend Static Build
```bash
cd /opt/ams-staging/frontend
npm ci
npm run build
cd /opt/ams-staging
```

#### Step 4: Issue SSL Certificate via Certbot
```bash
sudo apt-get install -y certbot
sudo certbot certonly --standalone -d staging.college-ams.edu --non-interactive --agree-tos -m admin@college-ams.edu
```

#### Step 5: Launch Containers via Docker Compose
```bash
docker compose -f docker-compose.staging.yml up -d --build
```

#### Step 6: Execute PostgreSQL Migrations & Collect Static Files
```bash
docker compose -f docker-compose.staging.yml exec backend python manage.py migrate
docker compose -f docker-compose.staging.yml exec backend python manage.py collectstatic --noinput
```

#### Step 7: Seed Initial Staging Administrative Data
```bash
docker compose -f docker-compose.staging.yml exec backend python manage.py seed_development_data
```

---

### 4. Smoke Test & Validation Checklist

Execute following deployment to verify staging environment health:

1. **System Health Probe:**
   ```bash
   curl -i https://staging.college-ams.edu/api/v1/health/
   # Expected: HTTP 200 OK {"status": "healthy", "database": "connected", "version": "1.0.0"}
   ```
2. **OpenAPI Schema Check:**
   ```bash
   curl -i https://staging.college-ams.edu/api/v1/schema/
   # Expected: HTTP 200 OK with valid YAML/JSON OpenAPI definition.
   ```
3. **Frontend SPA Loading:**
   Visit `https://staging.college-ams.edu/` in a clean browser session. Verify login screen loads without CSP or CORS violations in the developer console.
4. **Faculty Attendance Flow:**
   - Log in as test faculty user.
   - Verify assigned timetable sessions appear on dashboard.
   - Submit attendance for a conducted session.
   - Verify record appears in attendance audit log.
5. **Report Generation:**
   - Log in as HOD/Admin.
   - Generate division attendance report.
   - Verify calculation displays correctly and CSV download completes.
6. **Backup Creation:**
   ```bash
   docker compose -f docker-compose.staging.yml exec backend python manage.py backup_database
   # Verify backup dump and .sha256 file are generated under /app/backups/
   ```

---

### 5. Rollback Procedure

If any critical failure occurs during staging deployment:

1. **Stop Application Containers:**
   ```bash
   docker compose -f docker-compose.staging.yml stop backend nginx
   ```
2. **Restore Database from Snapshot (if schema corrupted):**
   ```bash
   docker compose -f docker-compose.staging.yml exec backend python manage.py restore_database --input-file /app/backups/ams_pg_ams_staging_PRE_DEPLOY.dump --allow-overwrite
   ```
3. **Revert Git Working Tree to Prior Known Good Commit:**
   ```bash
   git checkout <PRIOR_COMMIT_HASH>
   docker compose -f docker-compose.staging.yml up -d --build
   ```
4. **Verify Restored Health:**
   ```bash
   curl -i https://staging.college-ams.edu/api/v1/health/
   ```
