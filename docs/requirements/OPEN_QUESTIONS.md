# Stakeholder Open Questions & Pending Decisions

**System:** College Attendance Management System (AMS)
**Institution:** Government College of Engineering, Kolhapur
**Version:** 1.0.0
**Status:** `Pending Institutional Decision`
**Date:** October 2026

---

## 1. Academic Policy Questions

### OQ-ACAD-01: Medical Condonation & Extra-Curricular Duty Leaves
- **Question**: Does the college academic council allow automatic attendance condonation up to 10% for verified medical leaves or university-approved sports/cultural duty leaves?
- **Impact on System**: If condoned leaves count towards statutory compliance, an administrative `CondonationRequest` workflow must be introduced. Currently, attendance is calculated purely on conducted vs attended sessions (`RULE-ATT-001`).
- **Owner**: Academic Dean / Principal.

### OQ-ACAD-02: Elective Subject Cross-Division Batching
- **Question**: When final-year Open Elective subjects combine students from Computer Science, Information Technology, and Electronics, how should cross-department division rosters be generated?
- **Impact on System**: Requires multi-department division assignments in `apps.academics`.
- **Owner**: College Timetable Committee.

---

## 2. Infrastructure & Deployment Questions

### OQ-INFRA-01: Staging Subdomain DNS Delegation
- **Question**: When will the campus network cell assign the DNS A-record for `ams-staging.gcoek.ac.in` pointing to the designated staging VPS?
- **Impact on System**: Currently blocking physical deployment verification (`INFRA-E2E-001`). Local Docker staging environment is tested and ready.
- **Owner**: College IT Network Administrator.

### OQ-INFRA-02: Institutional SMTP Relay vs Commercial API
- **Question**: Should production email OTP notifications be routed through the Government College internal SMTP relay or via commercial transactional providers (e.g., Resend, SendGrid)?
- **Impact on System**: Configuration in `backend/config/settings.py` (`EMAIL_BACKEND` and `RESEND_API_KEY`).
- **Owner**: Systems Administrator / IT Cell.
