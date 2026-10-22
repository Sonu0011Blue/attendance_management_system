# Institutional Disaster Recovery & Database Restoration Runbook
## Government College of Engineering, Kolhapur — Attendance Management System (AMS)

**Document Reference:** `DOC-02 / RUNBOOK-DR-001`  
**Target Audience:** College IT Administrators, Systems Engineers, DevOps On-Call  
**Applicability:** Production & Staging PostgreSQL 15, Development SQLite

---

## 1. Quick Emergency Reference (TL;DR)

If the server or database has crashed, execute the following verified recovery commands on the target host:

```bash
# 1. Enter repository root on the server
cd /opt/attendance_management_system

# 2. Check available backup dumps and SHA-256 checksums
ls -lh /app/backups/
cat /app/backups/latest.dump.sha256

# 3. Restore PostgreSQL database using Django management command with checksum verification
docker compose -f docker-compose.staging.yml exec backend \
  python manage.py restore_database \
    --input-file /app/backups/ams_pg_ams_db_20261022_120000.dump \
    --target-db ams_db

# 4. Verify database connectivity and schema migrations
docker compose -f docker-compose.staging.yml exec backend python manage.py migrate --check
docker compose -f docker-compose.staging.yml exec backend python manage.py check --deploy
```

---

## 2. Backup Mechanisms & Storage Architecture

The College AMS utilizes dual backup strategies depending on the deployment tier:

### 2.1 Production / Staging (PostgreSQL 15 Container)
- **Engine:** PostgreSQL custom binary format (`pg_dump -Fc`) executed atomically.
- **Location:** Mounted Docker volume `/app/backups/` mapped to `/var/backups/ams/` on the Linux host.
- **Integrity Guarantee:** Every backup generates a twin `.sha256` checksum file immediately upon creation.

### 2.2 Local / Standalone Development (SQLite)
- **Engine:** SQLite Online Backup API (`sqlite3.backup()` in Python) ensuring zero-downtime consistency even during concurrent read/write queries.
- **Location:** `backend/backups/`

---

## 3. Creating an On-Demand Verified Backup

Before performing system upgrades, OS patches, or semester rollover, always take an on-demand verified backup:

### In Docker Staging / Production:
```bash
docker compose -f docker-compose.staging.yml exec backend \
  python manage.py backup_database --output-dir /app/backups/
```

### In Local Python Environment:
```bash
cd backend
python manage.py backup_database
```

**Expected Command Output:**
```
Backing up PostgreSQL database ams_db to /app/backups/ams_pg_ams_db_20261022_160000.dump...
Backup created: /app/backups/ams_pg_ams_db_20261022_160000.dump (2458920 bytes)
SHA-256 Checksum: 8a7f1...e9b2
Checksum file written: /app/backups/ams_pg_ams_db_20261022_160000.dump.sha256
```

---

## 4. Complete Step-by-Step Restoration Protocol

### Scenario A: Accidental Data Corruption or Administrative Mistake
1. **Put System in Maintenance Mode (Reverse Proxy):**
   ```bash
   # Temporarily route incoming web traffic to maintenance page
   docker compose -f docker-compose.staging.yml exec reverse-proxy \
     cp /etc/nginx/maintenance.html /usr/share/nginx/html/index.html
   ```

2. **Terminate Active Database Connections:**
   ```bash
   docker compose -f docker-compose.staging.yml exec db psql -U ams_user -d postgres -c \
     "SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname = 'ams_db' AND pid <> pg_backend_pid();"
   ```

3. **Execute Restore Command:**
   ```bash
   docker compose -f docker-compose.staging.yml exec backend \
     python manage.py restore_database \
       --input-file /app/backups/ams_pg_ams_db_20261022_120000.dump \
       --target-db ams_db
   ```

4. **Verify Application Readiness & System Health:**
   ```bash
   # Test API health probe
   curl -f http://127.0.0.1/api/v1/health/
   ```

5. **Disable Maintenance Mode:**
   ```bash
   # Restore normal Vite application bundle
   docker compose -f docker-compose.staging.yml exec reverse-proxy nginx -s reload
   ```

---

### Scenario B: Catastrophic Hardware Failure (New Server Provisioning)

1. **Deploy New Ubuntu 22.04/24.04 LTS Server:**
   ```bash
   sudo apt update && sudo apt install -y docker.io docker-compose-v2 git curl
   ```

2. **Clone Authorized Repository & Configure Environment:**
   ```bash
   git clone git@github-personal:Sonu0011Blue/attendance_management_system.git /opt/attendance_management_system
   cd /opt/attendance_management_system
   cp .env.staging.example .env.staging
   # Securely populate institutional secrets into .env.staging
   ```

3. **Copy Secure Backup Dump & Checksum:**
   ```bash
   # Securely transfer latest verified backup from off-site storage
   scp backup_user@offsite-storage:/backups/ams_pg_latest.dump ./backups/
   scp backup_user@offsite-storage:/backups/ams_pg_latest.dump.sha256 ./backups/
   ```

4. **Verify Backup Checksum Before Restoration:**
   ```bash
   sha256sum -c ./backups/ams_pg_latest.dump.sha256
   # Must output: ./backups/ams_pg_latest.dump: OK
   ```

5. **Start Infrastructure Services:**
   ```bash
   docker compose -f docker-compose.staging.yml up -d db
   # Wait 10 seconds for PostgreSQL initialization
   sleep 10
   ```

6. **Restore Database:**
   ```bash
   docker compose -f docker-compose.staging.yml run --rm backend \
     python manage.py restore_database \
       --input-file /app/backups/ams_pg_latest.dump \
       --target-db ams_db
   ```

7. **Launch Complete Service Stack:**
   ```bash
   docker compose -f docker-compose.staging.yml up -d
   ```

8. **Validate Endpoints:**
   ```bash
   curl -I http://127.0.0.1/api/v1/health/
   ```

---

## 5. Verification Checklist After Restoration

| Step | Check Item | Expected Result | Verified By |
|---|---|---|---|
| 1 | Docker Containers Status | All 4 services (`backend`, `db`, `reverse-proxy`, `notification-scheduler`) `Up` | `docker compose ps` |
| 2 | API Health Probe | HTTP 200 `{"status": "healthy", "database": "connected"}` | `curl /api/v1/health/` |
| 3 | Static Master Data | Departments, programs, classrooms loaded | Web Browser / Faculty Dashboard |
| 4 | Offline Sync Drain | Queue drains without 500 error | Browser Console IndexedDB check |
| 5 | Statutory Invariant Check | `calculate_student_attendance` returns accurate 75% thresholds | Automated test or HOD view |

---

## 6. Disaster Recovery Contacts & Escalation Matrix

- **Primary System Administrator:** IT Department, GCOE Kolhapur (`admin@gcoek.ac.in`)
- **Head of Department (CSE):** Computer Science & Engineering Department
- **Escalation SLA:** Severe outage recovery target (RTO) ≤ 60 minutes; Maximum allowable data loss (RPO) ≤ 24 hours.
