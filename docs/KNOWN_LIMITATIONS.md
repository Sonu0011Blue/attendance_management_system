# AMS Known Limitations & Roadmap

> [!IMPORTANT]
> **Superseded for readiness & gaps:** For the authoritative current system assessment, gap register, and completion roadmap, see [docs/roadmap/README.md](roadmap/README.md) and [AMS_FINAL_DEFINITION_OF_DONE.md](roadmap/AMS_FINAL_DEFINITION_OF_DONE.md).

This document catalogs existing architectural constraints, non-blocking edge cases, and future enhancements for the College Attendance Management System.

---

## 1. Known Architectural Limitations

### 1.1 Local SQLite Database Concurrency
- **Limitation**: While SQLite connection timeout and serialized transactions prevent lock crashes in single-node development, SQLite does not support true concurrent row-level write transactions across multiple high-throughput processes.
- **Remediation**: Staging and Production deployments must strictly use **PostgreSQL 15+** via the provided `docker-compose.staging.yml` configuration.
- **Reference**: [ADR-0004: Relational Database Strategy](architecture/ARCHITECTURE_DECISION_RECORDS.md).

### 1.2 Student Self-Service Portal
- **Limitation**: In accordance with statutory institutional policy, students do not possess user login accounts in AMS v2.2.0.
- **Remediation**: Students receive automated statutory deficiency notices via email. A read-only mobile student portal is scheduled for AMS v3.0.

### 1.3 Offline Client Sync Scope
- **Limitation**: Offline IndexedDB draft synchronization is designed for single-faculty roster entry. If two faculties attempt to take attendance for the same lecture division simultaneously offline, the second sync will receive an HTTP 409 conflict.
- **Remediation**: The system safely preserves the second faculty's unmerged draft in local storage rather than overwriting the finalized database record.

### 1.4 External Campus Staging Domain
- **Limitation**: Public access to `ams-staging.gcoek.ac.in` is currently blocked.
- **Root Cause**: External dependency on GCOE Kolhapur campus network IT administration for DNS record binding and firewall port mapping.
- **Workaround**: Local containerized staging testing is available via `docker compose -f docker-compose.staging.yml up`.

---

## 2. Future Roadmap (v3.0 Planning)

| Feature | Description | Target Timeline |
|---|---|---|
| **Biometric / RFID Integration** | Physical classroom door scanner ingestion webhook | Q1 2027 |
| **Push Notifications** | Web Push API integration for instant HOD approval requests | Q2 2027 |
| **Student Read-Only Portal** | PRN-based OTP lookup for students to view personal attendance history | Q3 2027 |
| **Native Mobile Apps** | React Native wrapper for offline-first faculty field operations | Q4 2027 |
