# AMS Project Handover Document

**Project**: College Attendance Management System (AMS)
**Institution**: Government College of Engineering (GCOE), Kolhapur
**Recipient**: Department of Computer Science & Engineering / College IT Cell
**Effective Date**: October 23, 2026
**System Version**: 2.2.0

---

## 1. Handover Overview & Ownership

This document defines the formal handover of the College Attendance Management System from the development team to the GCOE Kolhapur IT Cell and faculty administrators.

### 1.1 Key Stakeholders
- **System Owner**: Principal / Academic Dean, GCOE Kolhapur
- **Institutional Custodian**: Head of Department (HOD), Computer Science & Engineering
- **Technical Operator**: Campus System Administrator / Lead DevOps Engineer

---

## 2. Deliverables Inventory

The handover package includes the following items residing in the repository root:

| Component | Path / Location | Description |
|---|---|---|
| **Backend Source** | `backend/apps/` | 13 modular Django REST Framework domain apps |
| **Frontend Source** | `frontend/src/` | Vite + React 18 + TypeScript SPA |
| **Protected Database Baseline**| `backend/db.sqlite3` | Baseline SQLite reference (SHA-256: `2F5E417D...2293`) |
| **Container & Staging Config** | `deploy/`, `docker-compose.staging.yml` | Nginx reverse proxy, Gunicorn, PostgreSQL configs |
| **Documentation Package**| `docs/` | Comprehensive specifications, architecture, and runbooks |
| **Automated Test Suites** | `backend/tests/`, `frontend/tests/` | 236 backend pytest, 34 frontend vitest, 5 Playwright E2E suites |
| **Operational Tooling** | `scripts/` | Codebase CLI, backup scripts, staging runner |

---

## 3. Operational Responsibilities

### 3.1 GCOE Kolhapur IT Cell
1. **Network Infrastructure**: Maintain physical host server, UPS backup, internal VLAN routing, and campus DNS entry for `ams.gcoek.ac.in`.
2. **Database Backups**: Execute automated daily cron jobs utilizing `scripts/maintenance/backup_database.py` with GPG/AES-256 encryption.
3. **Email Gateway (SMTP)**: Maintain institutional Resend API key or configure college postfix SMTP relay in `.env`.

### 3.2 Academic Administration
1. **Semester Rollover**: Execute academic rollover script (`python manage.py run_rollover`) at the start of each academic semester.
2. **Student Onboarding**: Bulk import newly enrolled students via CSV through the Admin Portal (`/admin/students/import/`).
3. **Timetable Master Generation**: Configure weekly recurring class slots before semester commencement.

---

## 4. Key Security Invariants & Credentials Safeguards

1. **Passwordless OTP**: Users log in strictly via 6-digit email OTPs. No user passwords exist in the database.
2. **Zero Plaintext Secrets**: All sensitive keys (`DJANGO_SECRET_KEY`, `RESEND_API_KEY`, `DATABASE_URL`) are read exclusively from environment variables or secure key vaults.
3. **Database Integrity**: Never modify or delete the baseline `backend/db.sqlite3` file during development or testing.

---

## 5. Pending External Actions for Production Launch

| Action Item | Responsible Party | Status | Blocker Description |
|---|---|---|---|
| **DNS Record Allocation** | Campus IT Cell | Pending | Creation of A record for `ams.gcoek.ac.in` pointing to campus server IP. |
| **SSL Certificate** | Campus IT Cell | Pending | Provisioning institutional wildcard or Let's Encrypt TLS certificate. |
| **SMTP Whitelist** | Network Admin | Pending | Allowing outbound SMTP/HTTPS traffic to email gateway from host IP. |
