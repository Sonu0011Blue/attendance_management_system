# OWASP ASVS Self-Review & Data Inventory (R13.2 / R13.3)

**System:** GCOEK Attendance Management System (AMS)  
**Scope:** Software controls implemented and verified across Phases 1–7 (institutional legal DPDP sign-off remains external/pending `INST-21`).

---

## 1. OWASP ASVS Self-Review Summary (Level 1 / Level 2 Core Controls)

| ASVS Category | Control & Implementation Evidence | Verification |
|---|---|---|
| **V1 Architecture & Threat Modeling** | Role-isolated REST API (`/api/v1/`), tenant FK isolation (`institution_id` NOT NULL), `generate_auth_matrix` (`docs/security/AUTHORIZATION_MATRIX.md`) | `test_security_probes_v01_v15.py`, `AUTHORIZATION_MATRIX.md` |
| **V2 Authentication** | Passwordless 6-digit email OTP (`5m` TTL, `5`-attempt lockout), optional TOTP MFA with encrypted secrets (`rotate_mfa_key`), SHA-256 hashed bearer tokens (`UserToken.key_hash`) with idle & absolute expiry | `test_auth.py`, `test_security_probes_v01_v15.py` |
| **V3 Session Management** | Explicit `/api/v1/auth/logout/` & `/api/v1/auth/logout-all/` token revocation; `HttpOnly`/`Secure` cookies in production | `test_browser_acceptance.py` |
| **V4 Access Control** | Fail-closed RBAC (`IsAcademicLeadershipRole`, `_assert_case_access`, `HierarchyResolutionError` with zero cross-dept fallback), HOD removed from timetable publish (`INST-08`), HOD direct correction bypass disabled (`INST-10`) | `test_security_probes_v01_v15.py`, `test_academic_escalations.py` |
| **V5 Validation & Sanitization** | Strict DRF serializers, CSV/XLSX `dry_run` + `strict=True` atomic pre-validation, MIME magic-byte validation on escalation uploads | `test_phase6_notifications_escalations_import.py`, `test_r3_security.py` |
| **V6 Cryptography** | PBKDF2/SHA-256 token hashing, Fernet MFA key encryption with previous-key rotation support, AES-256 encrypted `pg_dump` backups + SHA-256 verification | `pg_backup_restore_drill.py` |
| **V7 Error Handling & Logging** | Structured JSON logging with request correlation IDs, incident IDs (`SystemIncident`), SMTP credential scrubbing in error logs | `test_logging.py`, `test_notification_reliability.py` |
| **V8 Data Protection** | Verified+consented `GuardianContact` allowlist (no legacy `parent_email` fallback), PRN masking in bulk/roster views, immutable PostgreSQL `audit_entry_immutable` trigger | `test_pg_concurrency.py`, `test_attendance_intervention.py` |
| **V12 Files & Resources** | Private media storage (`private/escalation_evidence/...`), authorized download endpoint (`/api/v1/escalations/attachments/<id>/download/`), `ContentSecurityPolicyMiddleware` | `test_r3_security.py` |
| **V14 Configuration** | `DEBUG=False` fails closed without `SECRET_KEY` (>=50 chars) & `POSTGRES_PASSWORD`; `pip-audit` (`0` vulns) and `npm audit --omit=dev` (`0` vulns) enforced in CI | `.github/workflows/ci.yml` |

---

## 2. Institutional Data Inventory & Retention Matrix (R13.3)

| Data Asset | Model / Table | PII / Sensitivity | Retention & Lifecycle | Access Scope |
|---|---|---|---|---|
| **Staff Accounts & Auth Tokens** | `accounts_user`, `accounts_usertoken`, `accounts_usermfa` | Email, full name, role, hashed token, encrypted TOTP secret | Active until safe deactivation (`is_active=False`, `SEC-V-08`); expired tokens pruned | Self, Admin, Platform Admin |
| **Student Academic Roster** | `students_student`, `students_divisionenrollment` | PRN, roll number, full name, institutional email, division/batch history | Active academic tenure + statutory archival on rollover (`RULE-ROLL-01`) | Assigned Faculty, Dept HOD, Office, Principal, Admin |
| **Guardian Contacts** | `students_guardiancontact` | Guardian name, relationship, email, phone, verification & consent flags | Requires `is_verified=True` & `consent_given=True` before outbound notifications | Dept HOD, Office, Principal, Admin |
| **Attendance Ledger** | `attendance_attendancerecord`, `attendance_attendancesessionstate` | Per-session student presence/absence marks, topic, timestamps | Immutable after finalization except via audited `CorrectionRequest` (`RULE-CORR-001/002`) | Assigned Faculty, Dept HOD, Principal, Admin |
| **Escalation Evidence** | `escalations_escalationcase`, `escalations_escalationattachment` | Case notes, medical/counseling attachments | Private storage; case-scoped `_assert_case_access`; SLA tracked | Case initiator, current owner, Dept HOD, Principal |
| **Notification Outbox** | `notifications_notificationoutbox`, `notifications_attendanceintervention` | Recipient email, rendered subject/body, delivery state (`ACCEPTED_BY_PROVIDER`) | Transactional outbox + retry/dead-letter audit | Dept HOD, Principal, Admin |
| **Immutable Audit Journal** | `audit_auditentry` | Actor, action type, entity, before/after state, timestamp | Append-only; PostgreSQL trigger blocks `UPDATE` and `DELETE` | HOD, Principal, Admin |
