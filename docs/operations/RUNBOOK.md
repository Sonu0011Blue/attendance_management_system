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
