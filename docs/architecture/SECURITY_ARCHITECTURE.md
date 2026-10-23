# Security Architecture Specification

**System:** College Attendance Management System (AMS)
**Institution:** Government College of Engineering, Kolhapur
**Version:** 1.0.0
**Status:** `Verified`
**Date:** October 2026

---

## 1. Security Architecture Principles

```mermaid
flowchart TD
    Edge["1. Edge & Transport Security<br/>HTTPS / TLS 1.3 Strict-Transport-Security"] --> Auth["2. Authentication Tier<br/>Passwordless Email OTP + 5min Expiry"]
    Auth --> Session["3. Session Protection<br/>HttpOnly, SameSite=Lax, Secure Cookie"]
    Session --> RBAC["4. Authorization Tier (RBAC)<br/>Faculty / HOD / Admin Scope Isolation"]
    RBAC --> Privacy["5. Data Privacy Shielding<br/>PRN Masking (Name + Last 4 Digits)"]
    Privacy --> Audit["6. Compliance & Immutability<br/>Append-Only Audit Ledger (Who, When, What)"]
```

---

## 2. Authentication & Credential Security

1. **Passwordless Email OTP**:
   - Cryptographically generated 6-digit integer (`secrets.randbelow`).
   - Stored in the database as a SHA-256 hash combined with a per-challenge random 32-character salt (`apps.accounts.models.EmailOTP`).
   - Expired challenges are invalidated after 5 minutes.
   - Brute-force protection: Locks challenge after 5 consecutive failed verification attempts.
2. **Session Cookie Hardening**:
   - Authentication sets `ams_token` cookie with flags:
     - `HttpOnly`: Inaccessible to client JavaScript, preventing token theft via XSS.
     - `SameSite=Lax`: Prevents Cross-Site Request Forgery (CSRF) on cross-site navigations.
     - `Secure`: Transmitted strictly over encrypted HTTPS connections in staging and production.
     - `Path=/`: Scoped to application root.
     - `Max-Age=2592000` (30 days durable session).

---

## 3. Role-Based Access Control (RBAC) Matrix

| Domain / Resource | Faculty | Head of Department (HOD) | System Administrator |
|---|---|---|---|
| **Daily Classroom Roster** | View & Mark Assigned Sessions | View Department Sessions | View All |
| **Attendance History** | View Assigned Sessions | View Department Sessions | View All |
| **Attendance Self-Correction (< 24h)**| Create & Auto-Apply | N/A | Full Administrative Override |
| **Attendance Review (> 24h)** | Submit Request Only | Review, Approve, Reject | Review, Approve, Reject |
| **Department Compliance KPI** | Restricted | Full Department Scope | Full Institutional Scope |
| **Timetable Slot Setup** | Read-Only | Read-Only | Full CRUD & Clash Resolution |
| **Student Directory Management** | Restricted | Read-Only Directory | Full CRUD & Bulk CSV Import |
| **Immutable Audit Trail** | Restricted | Restricted | Read-Only Inspection |

---

## 4. Student Privacy & Data Masking

- **Classroom Display**: Student Permanent Registration Numbers (PRNs) are 14 digits (e.g. `23060361241001`). Displaying these on classroom projectors exposes student registration records.
- **Privacy Masking Implementation**:
  ```python
  @property
  def classroom_display(self):
      masked_prn = self.prn[-4:] if len(self.prn) >= 4 else self.prn
      return f"{masked_prn} — {self.full_name}"
  ```
- Full PRNs are restricted strictly to authorized administrative views and statutory university examination exports.
