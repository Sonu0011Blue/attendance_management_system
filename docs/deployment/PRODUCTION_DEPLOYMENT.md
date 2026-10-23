# Production Deployment Architecture

**System:** College Attendance Management System (AMS)
**Target Environment:** Linux VPS (Hostinger / Institutional Cloud)
**Status:** `Proposed Architecture (Pending Staging Validation)`

---

## 1. Production Architecture Specifications

- **Operating System**: Ubuntu 22.04 LTS / Debian 12 Bookworm.
- **Web Server & Reverse Proxy**: Nginx 1.25+ with TLS 1.3, HTTP/2, Let's Encrypt automated certificate renewals via Certbot.
- **WSGI Application Server**: Gunicorn 22.0+ managed via `systemd` supervisor with 4 worker processes (`workers = 2 * CPU + 1`).
- **Database**: Dedicated PostgreSQL 15+ cluster with automated daily encrypted backups.
- **Cache Layer**: Shared database cache (`django.core.cache.backends.db.DatabaseCache`) across Gunicorn worker processes.

---

## 2. Hardening Invariants
1. `DEBUG = False` strictly enforced.
2. `SECRET_KEY` loaded from protected environment file with 0600 file permissions.
3. Database credentials isolated from source control.
4. Static assets collected and served directly via Nginx (`collectstatic`).
