# AMS — Complete Production Deployment Guide

**Target System:** College Attendance Management System (AMS)  
**Operating System:** Ubuntu 22.04 / 24.04 LTS or Debian 12  
**Target Server:** College-Managed Server or Linux Cloud VPS  
**Security Level:** Production Tier (Institutional)

---

## Architecture Overview

In production, AMS runs as an orchestrated set of standard Linux system services behind an Nginx reverse proxy terminating TLS:

```
[ Nginx (Port 80/443) ]
  ├── Static Files & React SPA  ──► /var/www/ams/frontend/dist/ & /var/www/ams/static/
  └── /api/ & /admin/           ──► Gunicorn Unix Socket / 127.0.0.1:8000
                                       │
            ┌──────────────────────────┼──────────────────────────┐
            ▼                          ▼                          ▼
     [ PostgreSQL 15 ]          [ Redis Server ]          [ Celery Beat ]
     127.0.0.1:5432             127.0.0.1:6379            Scheduled sweeps
                                       ▲
                                       │ Task Queue
                                [ Celery Worker ]
                                Async SMTP Outbox
```

---

## Step 1: Base Operating System Preparation

Log in to the server via SSH as `root` or a `sudo` user:

```bash
# 1. Update OS packages
sudo apt update && sudo apt upgrade -y

# 2. Install essential system dependencies
sudo apt install -y python3.11 python3.11-venv python3.11-dev python3-pip \
                    postgresql postgresql-contrib redis-server nginx \
                    git curl ufw certbot python3-certbot-nginx gnupg

# 3. Install Node.js 20 LTS (required only for building the React frontend bundle)
curl -fsSL https://deb.nodesource.com/setup_20.x | sudo -E bash -
sudo apt install -y nodejs

# 4. Create dedicated service user and directory structure
sudo useradd -m -s /bin/bash ams
sudo mkdir -p /var/www/ams /var/log/ams /var/backups/ams
sudo chown -R ams:ams /var/www/ams /var/log/ams /var/backups/ams
```

---

## Step 2: PostgreSQL Database Provisioning

Configure PostgreSQL with a dedicated database and least-privilege service user:

```bash
# 1. Switch to postgres administrative account
sudo -u postgres psql

-- Inside PostgreSQL CLI:
CREATE DATABASE ams_production WITH ENCODING 'UTF8';
CREATE USER ams_prod_user WITH ENCRYPTED PASSWORD 'REPLACE_WITH_CRYPTOGRAPHICALLY_SECURE_PASSWORD';
GRANT ALL PRIVILEGES ON DATABASE ams_production TO ams_prod_user;

-- Grant schema privileges for PostgreSQL 15+
\c ams_production
GRANT ALL ON SCHEMA public TO ams_prod_user;
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT ALL ON TABLES TO ams_prod_user;
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT ALL ON SEQUENCES TO ams_prod_user;
\q
```

Verify connection:
```bash
psql -h 127.0.0.1 -U ams_prod_user -d ams_production -W
# Enter password, then type \q to exit
```

---

## Step 3: Redis Broker Configuration

Ensure Redis is active, listening on localhost, and configured with sensible persistence:

```bash
# 1. Check Redis service status
sudo systemctl enable redis-server
sudo systemctl start redis-server

# 2. Verify Redis responsiveness
redis-cli ping
# Expected response: PONG
```

---

## Step 4: Clone Codebase & Install Application

Switch to the `ams` service user:

```bash
sudo su - ams

# 1. Clone the repository into /var/www/ams/app
git clone https://github.com/Sonu0011Blue/attendance_management_system.git /var/www/ams/app
cd /var/www/ams/app

# 2. Set up Python virtual environment
python3.11 -m venv /var/www/ams/venv
source /var/www/ams/venv/bin/activate

# 3. Upgrade pip and install production backend dependencies
pip install --upgrade pip setuptools wheel
pip install -r requirements.txt
```

---

## Step 5: Build React Frontend

Still logged in as `ams`:

```bash
cd /var/www/ams/app/frontend

# 1. Install frontend packages
npm ci

# 2. Build production distribution bundle
npm run build

# 3. Create destination directory and publish build assets
mkdir -p /var/www/ams/frontend/dist
cp -r dist/* /var/www/ams/frontend/dist/
```

---

## Step 6: Environment Variables & Database Migration

Create the production `.env` file in `/var/www/ams/app/backend/.env`:

```bash
cd /var/www/ams/app/backend

# Generate a strong 50+ character SECRET_KEY
python -c "import secrets; print(secrets.token_urlsafe(50))"

# Create .env using the production template
cp /var/www/ams/app/deploy/production.env.example .env
chmod 600 .env
nano .env
```

Ensure the following variables are strictly populated:
```ini
DEBUG=False
SECRET_KEY=YOUR_GENERATED_50_CHAR_SECRET_KEY
ALLOWED_HOSTS=attendance.gcoek.ac.in,127.0.0.1
DATABASE_URL=postgres://ams_prod_user:YOUR_SECURE_PASSWORD@127.0.0.1:5432/ams_production
CELERY_BROKER_URL=redis://127.0.0.1:6379/0
CELERY_RESULT_BACKEND=redis://127.0.0.1:6379/0
CELERY_TASK_ALWAYS_EAGER=False
EMAIL_PROVIDER=smtp
EMAIL_HOST=smtp.gcoek.ac.in
EMAIL_PORT=587
EMAIL_USE_TLS=True
EMAIL_HOST_USER=ams-alerts@gcoek.ac.in
EMAIL_HOST_PASSWORD=YOUR_SMTP_PASSWORD
DEFAULT_FROM_EMAIL=College Attendance Cell <ams-alerts@gcoek.ac.in>
CORS_ALLOWED_ORIGINS=https://attendance.gcoek.ac.in
CSRF_TRUSTED_ORIGINS=https://attendance.gcoek.ac.in
```

### Run Migrations & Collect Static Files
```bash
# 1. Apply all database migrations to PostgreSQL
python manage.py migrate

# 2. Synchronize sequence for seeded institution
python manage.py dbshell
# Inside PostgreSQL:
SELECT setval(pg_get_serial_sequence('institutions_institution', 'id'), coalesce(max(id), 1)) FROM institutions_institution;
\q

# 3. Create initial institutional superuser
python manage.py createsuperuser

# 4. Collect Django static files for Nginx delivery
python manage.py collectstatic --noinput

exit  # Return to sudo user
```

---

## Step 7: Configure Systemd Services

Create three managed systemd services: Gunicorn WSGI, Celery Worker, and Celery Beat.

### 1. Gunicorn Web Server (`/etc/systemd/system/ams-gunicorn.service`)
```ini
[Unit]
Description=AMS Gunicorn Web Server
After=network.target postgresql.service
Wants=postgresql.service

[Service]
Type=notify
User=ams
Group=ams
WorkingDirectory=/var/www/ams/app/backend
Environment="PATH=/var/www/ams/venv/bin"
EnvironmentFile=/var/www/ams/app/backend/.env
ExecStart=/var/www/ams/venv/bin/gunicorn \
    --workers 4 \
    --threads 2 \
    --bind 127.0.0.1:8000 \
    --access-logfile /var/log/ams/gunicorn_access.log \
    --error-logfile /var/log/ams/gunicorn_error.log \
    --capture-output \
    config.wsgi:application
ExecReload=/bin/kill -s HUP $MAINPID
Restart=always
RestartSec=5
StandardOutput=journal
StandardError=journal

[Install]
WantedBy=multi-user.target
```

### 2. Celery Notification Worker (`/etc/systemd/system/ams-celery-worker.service`)
```ini
[Unit]
Description=AMS Celery Notification Worker
After=network.target redis-server.service postgresql.service
Wants=redis-server.service postgresql.service

[Service]
Type=simple
User=ams
Group=ams
WorkingDirectory=/var/www/ams/app/backend
Environment="PATH=/var/www/ams/venv/bin"
EnvironmentFile=/var/www/ams/app/backend/.env
ExecStart=/var/www/ams/venv/bin/celery -A config worker \
    --loglevel=INFO \
    --concurrency=4 \
    -Q celery \
    --logfile=/var/log/ams/celery_worker.log
Restart=always
RestartSec=10
KillSignal=SIGTERM
TimeoutStopSec=30

[Install]
WantedBy=multi-user.target
```

### 3. Celery Beat Periodic Scheduler (`/etc/systemd/system/ams-celery-beat.service`)
```ini
[Unit]
Description=AMS Celery Beat Scheduler (Recovery Sweeps)
After=network.target redis-server.service ams-celery-worker.service
Wants=redis-server.service

[Service]
Type=simple
User=ams
Group=ams
WorkingDirectory=/var/www/ams/app/backend
Environment="PATH=/var/www/ams/venv/bin"
EnvironmentFile=/var/www/ams/app/backend/.env
ExecStart=/var/www/ams/venv/bin/celery -A config beat \
    --loglevel=INFO \
    --schedule=/var/www/ams/celerybeat-schedule \
    --logfile=/var/log/ams/celery_beat.log
Restart=always
RestartSec=15

[Install]
WantedBy=multi-user.target
```

Enable and start all services:
```bash
sudo systemctl daemon-reload
sudo systemctl enable --now ams-gunicorn ams-celery-worker ams-celery-beat

# Verify running state
sudo systemctl status ams-gunicorn
sudo systemctl status ams-celery-worker
sudo systemctl status ams-celery-beat
```

---

## Step 8: Configure Nginx & TLS/SSL

Create Nginx site configuration in `/etc/nginx/sites-available/ams.conf`:

```nginx
# Rate limiting zones (PERF-CACHE-01)
limit_req_zone $binary_remote_addr zone=ams_otp_limit:10m rate=5r/m;
limit_req_zone $binary_remote_addr zone=ams_api_limit:10m rate=120r/m;
limit_req_status 429;

upstream ams_backend {
    server 127.0.0.1:8000;
    keepalive 32;
}

server {
    listen 80;
    listen [::]:80;
    server_name attendance.gcoek.ac.in;

    # Redirect all HTTP requests to HTTPS
    location / {
        return 301 https://$host$request_uri;
    }
}

server {
    listen 443 ssl http2;
    listen [::]:443 ssl http2;
    server_name attendance.gcoek.ac.in;

    # SSL Certificate Paths (Certbot will manage these)
    # ssl_certificate /etc/letsencrypt/live/attendance.gcoek.ac.in/fullchain.pem;
    # ssl_certificate_key /etc/letsencrypt/live/attendance.gcoek.ac.in/privkey.pem;

    # Security Headers
    add_header X-Frame-Options "DENY" always;
    add_header X-Content-Type-Options "nosniff" always;
    add_header Referrer-Policy "strict-origin-when-cross-origin" always;
    add_header Permissions-Policy "camera=(), microphone=(), geolocation=()" always;

    # Upload size limit for CSV student rosters
    client_max_body_size 25M;

    # Compression
    gzip on;
    gzip_vary on;
    gzip_proxied any;
    gzip_comp_level 6;
    gzip_types text/plain text/css text/xml application/json application/javascript application/xml+rss image/svg+xml;

    # React Frontend Single Page Application
    location / {
        root /var/www/ams/frontend/dist;
        index index.html;
        try_files $uri $uri/ /index.html;

        # Cache control for immutable Vite chunks
        location ~* \.(js|css|png|jpg|jpeg|gif|ico|svg|woff|woff2|ttf|eot)$ {
            expires 1y;
            add_header Cache-Control "public, immutable";
        }
    }

    # Django Collected Static Files
    location /static/ {
        alias /var/www/ams/app/backend/staticfiles/;
        expires 30d;
        add_header Cache-Control "public, max-age=2592000";
    }

    # Media Uploads
    location /media/ {
        alias /var/www/ams/app/backend/media/;
        expires 7d;
        add_header Cache-Control "private, no-transform";
    }

    # Passwordless OTP Endpoint (Rate Limited)
    location /api/v1/auth/otp/ {
        limit_req zone=ams_otp_limit burst=3 nodelay;
        proxy_pass http://ams_backend;
        proxy_http_version 1.1;
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
    }

    # API Endpoints
    location /api/ {
        limit_req zone=ams_api_limit burst=30 nodelay;
        proxy_pass http://ams_backend;
        proxy_http_version 1.1;
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
        proxy_read_timeout 90;
    }

    # Django Administration
    location /admin/ {
        proxy_pass http://ams_backend;
        proxy_http_version 1.1;
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
    }
}
```

Enable site and acquire SSL certificate:
```bash
sudo ln -s /etc/nginx/sites-available/ams.conf /etc/nginx/sites-enabled/
sudo rm -f /etc/nginx/sites-enabled/default
sudo nginx -t
sudo systemctl reload nginx

# Obtain free Let's Encrypt certificate
sudo certbot --nginx -d attendance.gcoek.ac.in
```

---

## Step 9: Automated Database Backup & Rotation

Create backup script `/var/backups/ams/backup_db.sh`:

```bash
#!/bin/bash
set -e

BACKUP_DIR="/var/backups/ams"
TIMESTAMP=$(date +"%Y%m%d_%H%M%S")
BACKUP_FILE="${BACKUP_DIR}/ams_backup_${TIMESTAMP}.sql.gz"
RETENTION_DAYS=30

# Export PostgreSQL database
pg_dump -h 127.0.0.1 -U ams_prod_user -d ams_production | gzip > "${BACKUP_FILE}"
chmod 600 "${BACKUP_FILE}"

# Rotate backups older than 30 days
find "${BACKUP_DIR}" -name "ams_backup_*.sql.gz" -type f -mtime +${RETENTION_DAYS} -delete

echo "[$(date)] Backup completed successfully: ${BACKUP_FILE}"
```

Make executable and register with crontab:
```bash
chmod +x /var/backups/ams/backup_db.sh
# Run nightly at 02:00 AM IST
(crontab -l 2>/dev/null; echo "0 2 * * * /var/backups/ams/backup_db.sh >> /var/log/ams/backup.log 2>&1") | crontab -
```
