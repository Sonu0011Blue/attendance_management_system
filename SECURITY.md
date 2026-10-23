# Security Policy

## Institutional Context
**System:** College Attendance Management System (AMS)
**Institution:** Government College of Engineering, Kolhapur (GCOE Kolhapur)
**Maintained by:** AMS Core Engineering Team & Institutional IT Cell

---

## 1. Supported Versions

Only the latest release running on the `main` branch receives active security patches.

| Version / Branch | Supported | Security Maintenance Level |
| :--- | :--- | :--- |
| `main` (v0.1.0-dev) | Yes | Active vulnerability remediation |
| Legacy / Previous | No | Deprecated |

---

## 2. Core Security Invariants

The Attendance Management System enforces the following non-negotiable security controls:

1. **Passwordless Email OTP Authentication**:
   - 6-digit numeric OTP with cryptographically secure random generation.
   - Fixed 5-minute validity window.
   - Rate-limited to prevent brute-force attacks (5 failed attempts per user locks the challenge).
2. **HttpOnly, Secure Session Cookies**:
   - Authentication tokens are delivered and stored via `ams_token` cookie configured with `HttpOnly=True`, `SameSite=Lax`, and `Secure=True` in production.
   - Immune to client-side DOM XSS token exfiltration.
3. **Student Privacy Shielding (PRN Masking)**:
   - Classroom rosters display only `Student Name + last 4 digits of PRN` (`2024BCS...1001` rendered as `1001 — Rahul Sharma`).
   - Full permanent registration numbers (PRNs) are restricted strictly to HOD, Administrator, and statutory export generators.
4. **Immutable Audit Ledger**:
   - All session deletions, attendance submissions, and correction approvals log append-only records to `audit_auditentry`.
   - Audit entries cannot be modified or deleted via API endpoints.
5. **Role-Based Access Control (RBAC)**:
   - Faculty members can only mark and view their assigned division and subject rosters.
   - Cross-division modifications require Head of Department (HOD) statutory review.

---

## 3. Reporting a Vulnerability

We take the security of institutional data and student privacy with the utmost seriousness. If you discover a security vulnerability or suspect a potential security flaw:

1. **Do NOT open a public GitHub issue** or share vulnerability details in public chat channels.
2. Email the institutional security team with detailed steps to reproduce:
   - **Contact**: `ams-security@gcoek.ac.in` (and CC repository maintainers)
   - **Subject**: `[SECURITY VULNERABILITY] - AMS - <Component Name>`
3. Include the following in your report:
   - Affected endpoint, URL, or frontend component.
   - Proof-of-concept steps or payload (sanitized without real student data).
   - Expected vs observed security behavior.
   - Potential impact classification (Low, Medium, High, Critical).

---

## 4. Vulnerability Disclosure Policy & Response Timeline

- **Initial Acknowledgment**: Within 24 hours of receiving the report.
- **Triage & Reproduction**: Within 72 hours.
- **Fix Deployment**: High-priority patch released within 7 days for Critical/High issues.
- **Public Disclosure**: Coordinated after the fix has been deployed and verified across institutional instances.
