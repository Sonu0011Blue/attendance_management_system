# Threat Model (STRIDE Framework)

**System:** College Attendance Management System (AMS)
**Methodology:** Microsoft STRIDE Threat Modeling
**Status:** `Verified`

---

## 1. Threat Analysis by Category

| STRIDE Category | Identified Threat | System Countermeasure / Mitigation | Residual Risk |
|---|---|---|---|
| **Spoofing** | Adversary attempts to authenticate as a faculty member using guessed OTP codes. | Salted SHA-256 OTP hashing, 5-minute expiry, lockout after 5 consecutive failures, rate limit of 3 requests / 15 minutes. | Low (dependent on email account security). |
| **Tampering** | Student attempts to alter attendance marks in transit or replay an offline sync batch. | Offline sync requires valid `idempotency_key` and active faculty token; server re-verifies session assignment. | Low (HTTPS encryption prevents MITM tampering). |
| **Repudiation** | Faculty denies making or deleting an attendance entry. | Append-only `audit_auditentry` logs actor ID, action type, client IP, old values, new values, and timestamp. | Low (audit entries cannot be edited or deleted). |
| **Information Disclosure** | Classroom projection exposes full student university PRNs. | PRN privacy masking reduces display to student name and last 4 digits. Full PRN restricted to Admin/HOD. | Low. |
| **Denial of Service** | Concurrent attendance submissions lock SQLite database. | 30.0s SQLite busy timeout; PostgreSQL row/advisory locking in production; `find_timetable_conflicts` serialized via advisory lock. | Low. |
| **Elevation of Privilege** | Faculty modifies HOD approval status or administrative student master records. | DRF permission classes (`IsHODRole`, `IsAdminRole`) enforce strict object-level and route-level authorization. | Low. |
