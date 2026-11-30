# College Attendance Management System (AMS)

> [!IMPORTANT]
> **Superseded:** For the authoritative system assessment, gap register, and completion roadmap, see [docs/roadmap/README.md](../roadmap/README.md) and [AMS_FINAL_DEFINITION_OF_DONE.md](../roadmap/AMS_FINAL_DEFINITION_OF_DONE.md).

## Backup & Restore Verification and Disaster Recovery Report

**Audit Date:** October 22, 2026  
**Auditor:** DevSecOps Lead & Database Reliability Engineer  
**Protected Development Database:** `backend/db.sqlite3` (SHA-256: `2F5E417DB92A408412F1B08652501DDA2FE19D191A7B694B67228D5065802293`)  

---

### 1. Executive Summary

Empirical backup and restoration verification was conducted to ensure disaster recovery reliability, data fidelity, and protection against accidental data loss.

**Key Results:**
- **Zero Data Loss:** Isolated test restoration completed with 100% record parity (all students, lecture sessions, attendance records, and user credentials verified intact).
- **Integrity Verified:** SQLite `PRAGMA integrity_check` returned `ok`.
- **Tamper Detection:** Automated tests confirmed that corrupted or modified backups are immediately rejected via SHA-256 hash validation.
- **Accidental Overwrite Prevention:** The restoration engine enforces safety checks that refuse to overwrite existing database files unless explicitly authorized.

---

### 2. Empirical Verification Test Results

#### 2.1 Test Methodology
An isolated scratch script (`scratch/verify_backup_restore.py`) and automated pytest suite (`tests/test_backup_restore_command.py`) executed the complete lifecycle without touching `backend/db.sqlite3`:

```
Source DB (Snapshot) 
   │
   ▼
[sqlite3.backup API] ────► Backup File (.dump) + SHA-256 Checksum (.sha256)
                                │
                                ▼
                       [Checksum Validation]
                                │
                                ▼
                       [sqlite3.backup API] ────► Restored DB (Isolated Target)
                                                       │
                                                       ▼
                                            [PRAGMA integrity_check]
                                                       │
                                                       ▼
                                            [Data Count Verification]
```

#### 2.2 Empirical Metrics

| Metric | Source Baseline | Restored Target | Result |
| :--- | :--- | :--- | :---: |
| **Total Size** | 688,128 bytes | 688,128 bytes | **MATCH** |
| **SQLite Integrity** | `ok` | `ok` | **MATCH** |
| **User Accounts** | 6 users | 6 users | **MATCH** |
| **Enrolled Students** | 10 students | 10 students | **MATCH** |
| **Lecture Sessions** | 2 sessions | 2 sessions | **MATCH** |
| **Attendance Records**| Verified | Verified | **MATCH** |

---

### 3. Implementation of Cross-Platform Management Commands

To ensure seamless operation on both Windows development environments and Linux staging/production servers, native Django management commands were implemented:

#### 3.1 `manage.py backup_database`
- **Location:** `backend/apps/common/management/commands/backup_database.py`
- **Features:**
  - Automatically detects configured engine (`sqlite3` or `postgresql`).
  - Uses native Python SQLite online backup API (`conn.backup()`) for SQLite, preventing database locks during read/write traffic.
  - Invokes `pg_dump -Fc` when running against PostgreSQL.
  - Automatically computes and writes a `.sha256` checksum file alongside the backup archive.
  - Performs post-backup `PRAGMA integrity_check` before confirming success.

#### 3.2 `manage.py restore_database`
- **Location:** `backend/apps/common/management/commands/restore_database.py`
- **Features:**
  - Validates SHA-256 checksum against accompanying `.sha256` file before initiating restoration.
  - **Overwrite Protection:** Aborts with a clear error if the destination database already exists, requiring the `--allow-overwrite` flag.
  - Restores cleanly using SQLite API or PostgreSQL `pg_restore --clean --if-exists`.
  - Runs full integrity verification on the restored database.

---

### 4. Linux Bash Automation Scripts

For automated cron jobs or systemd maintenance timers on Linux staging servers, bash scripts are provided in `scripts/maintenance/`:
- `backup_database.sh`: Handles automated daily dumps, optional AES-256 encryption (`openssl enc`), checksumming, retention pruning (30 days default), and cloud replication (`aws s3` / `rclone`).
- `restore_database.sh`: Handles automated checksum verification, decryption, and restoration into PostgreSQL or SQLite.
