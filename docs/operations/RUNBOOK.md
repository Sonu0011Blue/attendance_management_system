# Operations Runbook

**System:** College Attendance Management System (AMS)
**Status:** `Verified`

---

## 1. Routine Service Management

### 1.1 Local Development Services
- **Start Backend**: `python manage.py runserver 127.0.0.1:8000`
- **Start Frontend**: `npm run dev --prefix frontend`
- **Verify Health**: `GET http://127.0.0.1:8000/api/v1/health/`

### 1.2 Staging / Production Supervisor (Linux VPS)
```bash
# Check Gunicorn backend status
sudo systemctl status ams-backend

# Restart Gunicorn workers
sudo systemctl restart ams-backend

# Check Nginx status
sudo systemctl status nginx
sudo nginx -t && sudo systemctl reload nginx
```

---

## 2. Health Monitoring & Logs
- **Application Logs**: Stored under `/var/log/ams/` or terminal stdout.
- **Nginx Error Logs**: `/var/log/nginx/error.log`
- **Audit Ledger Inspection**: Administrator inspects live records on `/#/admin/audit`.

## 3. Celery Worker, Health Endpoints & Automated PG Restore Drill (Phase 7)
- **Staging Worker & Beat**: `docker-compose.staging.yml` runs `redis` (`redis:7-alpine`), `notification-worker` (`celery -A config worker -l info`), and `celery-beat` (`celery -A config beat -l info`) aligned with `NOTIFICATION_DISPATCH_MODE=celery`.
- **Health Checks**:
  - Core API + DB + Cache: `GET /api/v1/health/`
  - Notification Outbox & Dead-Letter Queue: `GET /api/v1/notifications/health/` (returns `200` when healthy/degraded, `503` when dead-letter items exist).
- **Encrypted PostgreSQL Backup & Restore Parity Drill**:
  ```bash
  python scripts/maintenance/pg_backup_restore_drill.py --host 127.0.0.1 --port 5439 --user ams_test --password ams_test_pw --db ams_test_db --container ams-test-pg-scratch
  ```
  Verifies `pg_dump -Fc` -> AES-256 (Fernet) encryption -> SHA-256 verification -> `pg_restore` into scratch DB -> 100% row-count parity.
