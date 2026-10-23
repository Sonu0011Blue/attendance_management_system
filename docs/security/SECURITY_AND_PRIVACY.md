# Security and Privacy Architecture

**System:** College Attendance Management System (AMS)
**Institution:** Government College of Engineering, Kolhapur
**Status:** `Verified`

---

## 1. Information Security Architecture

The Attendance Management System enforces defense-in-depth across the application lifecycle:

```mermaid
flowchart LR
    EdgeSec["Edge Security<br/>(TLS 1.3 Strict HTTPS)"] --> AppSec["Application Security<br/>(Django Sanitization & Rate Limits)"]
    AppSec --> DataSec["Data Security<br/>(PRN Masking & Salted Hashes)"]
    DataSec --> AuditSec["Audit Security<br/>(Append-Only Ledger)"]
```

---

## 2. Privacy Engineering: PRN Masking

- **Threat**: In lecture halls, classroom attendance screens projected on large displays or observed by peers expose students' Permanent Registration Numbers (PRNs), which could enable social engineering or unauthorized record lookups in other university portals.
- **Remediation**:
  - The client roster renders `1001 — Rahul Sharma` instead of the 14-digit PRN `23060361241001`.
  - The full PRN is exposed only to authorized HOD and Administrator users on administrative directories and official examination reports.

---

## 3. CSV Formula Injection Defense

- **Threat**: Malicious student records with names or notes beginning with `=cmd|' /C calc'!A0` or `=HYPERLINK(...)` execute commands when opened in Microsoft Excel.
- **Remediation**:
  `generate_attendance_csv()` automatically inspects cell values and prepends a single quote (`'`) to any cell starting with `=`, `+`, `-`, or `@`.
