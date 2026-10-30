# AMS — Environment Variables & Configuration Reference

**Document Version:** 1.0.0  
**Target System:** College Attendance Management System (AMS)  
**Security Classification:** Configuration Specification (Zero-Secret Reference)

---

## 1. Overview & Security Rules

All configuration parameters in AMS are externalized via environment variables according to the Twelve-Factor App methodology. Variables are loaded from `/backend/.env` or the operating system environment.

### Strict Production Constraints
1. **Never commit `.env` to Git**: Ensure `.env` is listed in `.gitignore`.
2. **No Insecure Defaults in Production**: When `DEBUG=False`, the application strictly validates that keys, hosts, and URLs meet cryptographic and institutional security standards.
3. **Restrict File Permissions**: The live production `.env` must be owned by the service user with `chmod 600 .env` permissions.

---

## 2. Exhaustive Environment Variables Directory

### 2.1 Core Django Runtime & Security

| Variable Name | Type | Default (Dev) | Production Required? | Description & Security Policy | Example Value |
|---|---|---|---|---|---|
| `DEBUG` | Boolean | `True` | **YES** | Set strictly to `False` in production. Enabling in production exposes debug traces and disables security gates. | `False` |
| `SECRET_KEY` | String | *dev fallback key* | **YES** | Cryptographic key for session signing and cryptographic hashes. Must be >= 50 characters and unique. | `r3K8_m9P2qXv...` (min 50 chars) |
| `ALLOWED_HOSTS` | Comma-separated | `127.0.0.1, localhost` | **YES** | Valid host/domain names that this Django site can serve. Wildcard `*` is strictly rejected in production. | `attendance.gcoek.ac.in,127.0.0.1` |
| `DJANGO_SETTINGS_MODULE` | String | `config.settings` | Optional | Python import path for settings module. | `config.settings` |
| `DJANGO_LOG_LEVEL` | String | `INFO` | Optional | Minimum logging severity: `DEBUG`, `INFO`, `WARNING`, `ERROR`, `CRITICAL`. | `INFO` |

### 2.2 Database Configuration

| Variable Name | Type | Default (Dev) | Production Required? | Description & Security Policy | Example Value |
|---|---|---|---|---|---|
| `DATABASE_URL` | URI String | `sqlite:///db.sqlite3` | **YES** | Full connection string for the database engine. In production, must be PostgreSQL. | `postgres://ams_user:password@127.0.0.1:5432/ams_production` |
| `DB_CONN_MAX_AGE` | Integer | `60` | Optional | Lifetime of persistent database connections in seconds (reduces connection overhead). | `60` |
| `CACHE_BACKEND` | String | `locmem` | Optional | Shared cache backend: `db` (DatabaseCache) or `locmem`. In multi-worker Gunicorn setups, defaults to `db` when PostgreSQL is active. | `db` |

### 2.3 Network, CORS & Reverse Proxy Security

| Variable Name | Type | Default (Dev) | Production Required? | Description & Security Policy | Example Value |
|---|---|---|---|---|---|
| `CORS_ALLOWED_ORIGINS` | Comma-separated | `http://localhost:5173` | **YES** | Allowed origins for cross-origin AJAX requests. Must use `https://`. Wildcard forbidden in prod. | `https://attendance.gcoek.ac.in` |
| `CSRF_TRUSTED_ORIGINS` | Comma-separated | `http://localhost:5173` | **YES** | Trusted origins for unsafe HTTP requests (POST, PUT, DELETE). Must specify exact HTTPS scheme. | `https://attendance.gcoek.ac.in` |
| `SECURE_SSL_REDIRECT` | Boolean | `False` | Optional | Redirects all incoming non-HTTPS requests to HTTPS. Automatically enabled when `DEBUG=False`. | `True` |
| `SECURE_HSTS_SECONDS` | Integer | `31536000` | Optional | HTTP Strict Transport Security header lifetime in seconds (1 year default). | `31536000` |
| `TRUSTED_PROXIES` | Comma-separated | `127.0.0.1, ::1` | Optional | IP addresses of reverse proxies whose `X-Forwarded-For` headers are trusted. | `127.0.0.1,10.0.0.1` |

### 2.4 Celery & Redis Task Broker

| Variable Name | Type | Default (Dev) | Production Required? | Description & Security Policy | Example Value |
|---|---|---|---|---|---|
| `CELERY_BROKER_URL` | URI String | `memory://` (dev fallback)| **YES** | URL for the Celery message broker. Mandatory in production; startup raises error if missing. | `redis://127.0.0.1:6379/0` |
| `CELERY_RESULT_BACKEND` | URI String | `cache+memory://` | Optional | Celery task result backend. | `redis://127.0.0.1:6379/0` |
| `CELERY_TASK_ALWAYS_EAGER` | Boolean | `DEBUG` value | Optional | When `True`, tasks execute synchronously in-process. Set strictly to `False` in production. | `False` |
| `CELERY_NOTIFICATION_MAX_RETRIES` | Integer | `3` | Optional | Maximum retry count for failed outbox delivery before marking as `FAILED_PERMANENT`. | `3` |
| `CELERY_NOTIFICATION_BATCH_SIZE` | Integer | `10` | Optional | Maximum number of notifications claimed in a single sweep batch. | `20` |
| `CELERY_NOTIFICATION_RECOVERY_INTERVAL_SECONDS` | Integer | `120` | Optional | Frequency of the periodic sweep task recovering un-dispatched PENDING notifications. | `120` |
| `CELERY_ABANDONED_RECOVERY_INTERVAL_SECONDS` | Integer | `300` | Optional | Frequency of the periodic task resetting stale PROCESSING leases from crashed workers. | `300` |

### 2.5 Institutional Email & Notifications

| Variable Name | Type | Default (Dev) | Production Required? | Description & Security Policy | Example Value |
|---|---|---|---|---|---|
| `EMAIL_PROVIDER` | String | `console` | **YES** | Email provider engine: `console` (prints to stdout in dev) or `smtp` (real institutional delivery). | `smtp` |
| `EMAIL_BACKEND` | Python Path | `console.EmailBackend` | Optional | Django email backend class. Automatically selects SMTP when `EMAIL_PROVIDER=smtp`. | `django.core.mail.backends.smtp.EmailBackend` |
| `EMAIL_HOST` | Hostname | `smtp.college.edu` | **YES** (if smtp) | Institutional SMTP server hostname or cloud relay address. | `smtp.gcoek.ac.in` |
| `EMAIL_PORT` | Integer | `587` | **YES** (if smtp) | SMTP port (`587` for STARTTLS, `465` for SSL). | `587` |
| `EMAIL_USE_TLS` | Boolean | `True` | Optional | Whether to initiate TLS (STARTTLS). | `True` |
| `EMAIL_USE_SSL` | Boolean | `False` | Optional | Whether to connect using implicit SSL (Port 465). | `False` |
| `EMAIL_HOST_USER` | String | `ams-alerts@college.edu` | **YES** (if smtp) | Username / service account email for authenticating against the SMTP server. | `ams-alerts@gcoek.ac.in` |
| `EMAIL_HOST_PASSWORD` | String | *empty* | **YES** (if smtp) | Password or API token for SMTP authentication. Startup validates this is non-empty. | `institutional-smtp-secret` |
| `DEFAULT_FROM_EMAIL` | String | `College Attendance Cell <...>`| **YES** | Formal display name and sender address on all statutory notices and OTP emails. | `College Attendance Cell <ams-alerts@gcoek.ac.in>` |
| `STAGING_EMAIL_OVERRIDE` | Email String | `None` | Optional | If set, ALL outgoing emails are forcibly diverted to this single testing address. | *leave unset in prod* |

### 2.6 Multi-Factor Authentication & Cryptography

| Variable Name | Type | Default (Dev) | Production Required? | Description & Security Policy | Example Value |
|---|---|---|---|---|---|
| `MFA_ENCRYPTION_KEY` | Base64 String | *empty* | Optional | 32-byte Fernet key used to encrypt TOTP authenticator secrets at rest in the database. | `32-byte-base64-key` |
| `DEV_MFA_TESTING` | Boolean | `False` | **FORBIDDEN** | Bypasses TOTP validation for automated testing. Startup raises `ValueError` if set in prod. | *leave unset* |
| `DEV_STATIC_OTP` | String | `None` | **FORBIDDEN** | Hardcodes static OTP value for local test suites. Startup raises `ValueError` if set in prod. | *leave unset* |

### 2.7 Institutional Statutory Policies

| Variable Name | Type | Default | Description | Example Value |
|---|---|---|---|---|
| `STATUTORY_ATTENDANCE_THRESHOLD` | Float | `75.00` | Minimum statutory percentage below which students are flagged as deficient. | `75.00` |
| `NOTIFICATION_COOLDOWN_DAYS` | Integer | `7` | Minimum days before a repeated deficiency warning can be sent to the same student. | `7` |
| `FACULTY_CORRECTION_WINDOW_HOURS` | Integer | `24` | Self-correction window during which faculty can edit submitted attendance without HOD approval. | `24` |
| `TIMETABLE_GRACE_PERIOD_MINUTES` | Integer | `120` | Grace window in minutes around a scheduled timetable slot for attendance entry. | `120` |

### 2.8 Off-Site Backups

| Variable Name | Type | Default | Description | Example Value |
|---|---|---|---|---|
| `BACKUP_GPG_PASSPHRASE` | String | *empty* | Passphrase used to symmetrically encrypt nightly database archives with GPG. | `secure-passphrase` |
| `BACKUP_RETENTION_DAYS` | Integer | `30` | Number of days to retain encrypted backup archives before automatic deletion. | `30` |
