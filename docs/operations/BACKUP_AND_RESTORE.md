# Database Backup and Restore Specification

**System:** College Attendance Management System (AMS)
**Status:** `Verified`

---

## 1. Automated Encrypted Backup Engine

The backend provides built-in management commands for AES-256 encrypted database backups (`apps.common.crypto_backup`).

### 1.1 Create Backup
```powershell
python backend/manage.py backup_database --encrypt
```
*Outputs timestamped, encrypted archive under `backups/`.*

### 1.2 Restore Backup
```powershell
python backend/manage.py restore_database --file backups/ams_backup_<timestamp>.enc
```

---

## 2. Protected Baseline Safety Invariant
> [!CAUTION]
> The repository file `backend/db.sqlite3` is a protected institutional baseline. Never restore or overwrite this file. Backup/restore commands must target separate staging or production databases.
