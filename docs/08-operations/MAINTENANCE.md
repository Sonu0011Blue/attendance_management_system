# System Maintenance & Operational Runbook

**Document ID:** OPS-MNT-001
**Project:** College Attendance Management System
**Date:** October 2026

---

## 1. Routine Operational Tasks

### 1.1 Database Maintenance (Weekly / Monthly)
For PostgreSQL production environments:
```bash
# Run database vacuum and analyze to update statistics and reclaim dead tuples
sudo -u postgres psql -d ams_db -c "VACUUM ANALYZE;"

# Check database disk usage
sudo -u postgres psql -d ams_db -c "SELECT pg_size_pretty(pg_database_size('ams_db'));"
```

### 1.2 Automated Backup Verification
Nightly backups are created via cron at 02:00 AM IST. Check backup logs and dump file integrity:
```bash
# List recent backup archives
ls -lh /var/backups/ams/

# Verify dump file is non-empty and valid
pg_restore -l /var/backups/ams/ams_db_YYYYMMDD_HHMMSS.dump | head -n 20
```

### 1.3 Outbox Queue Processing
In production without Redis/Celery, the notification outbox is processed periodically via Linux cron:
```bash
# Crontab entry (every 5 minutes):
*/5 * * * * cd /opt/ams && /opt/ams/venv/bin/python manage.py process_notification_outbox >> /var/log/ams/outbox.log 2>&1
```

---

## 2. Semester Rollover & Academic Year Migration

When transitioning between academic terms:
1. **Create New Academic Year / Semester:**
   - Admin navigates to `/admin/academics/academicyear/` and creates the new academic year.
   - Designate `is_current=True` on the new year (automatically deactivating prior active year).
2. **Student Division Promotion:**
   - Ingest updated student master roster spreadsheet via `/api/v1/students/import/`.
   - Existing historical attendance records remain untouched.
3. **Timetable Slot Generation:**
   - Configure weekly recurring slots for the new term via `/api/v1/timetable/slots/`.
   - Instantiation engine builds scheduled lecture sessions for the new calendar dates.

---

## 3. Log Rotation & Storage Management

Configure logrotate for Gunicorn and application logs:
```
/var/log/ams/*.log {
    weekly
    missingok
    rotate 12
    compress
    delaycompress
    notifempty
    create 0640 www-data adm
}
```
