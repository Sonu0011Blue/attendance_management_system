# Safe Demo Environment & Dual-Path Authentication Guide

**Institution:** Government College of Engineering, Kolhapur (GCOEK)  
**System:** Attendance Management System (AMS)  
**Document Purpose:** Setup instructions, synthetic demo credentials, and walkthrough for both independent authentication journeys.

---

## 1. Overview of Two Independent Authentication Paths

The GCOEK AMS features two completely separate, independent login journeys:

```
                                  ┌────────────────────────┐
                                  │   AMS Login Portal     │
                                  └───────────┬────────────┘
                                              │
                      ┌───────────────────────┴───────────────────────┐
                      │                                               │
           [Option 1: Email OTP]                           [Option 2: Authenticator]
                      │                                               │
       1. Enter College Email                          1. Enter Email + Institutional Password
       2. Request 6-digit Email OTP                    2. Server validates password against PBKDF2 hash
       3. Enter OTP from Email                         3. Server verifies MFA enrollment status
       4. Server validates OTP & issues session        4. Server issues 5-minute challenge ticket
                      │                                5. Enter 6-digit TOTP code or Recovery Code
                      │                                6. Server validates TOTP & issues session
                      ▼                                               ▼
         ┌────────────────────────┐                      ┌────────────────────────┐
         │ Authenticated Session  │                      │ Authenticated Session  │
         └────────────────────────┘                      └────────────────────────┘
```

### Key Security Invariants
1. **No Shared Two-Code Sequence**: Neither path forces users into an unwanted two-code sequence. Option 1 never prompts for password or TOTP (unless institutional MFA is enrolled). Option 2 never sends or requests an email OTP.
2. **No Password-Only Bypass**: An account enrolled in Authenticator MFA cannot bypass TOTP by entering only an email and password.
3. **No Email OTP Bypass**: An account enrolled in Authenticator MFA cannot use the Email OTP path to bypass MFA without completing the required authenticator challenge.
4. **Safe Error Messages**: Unregistered emails or unenrolled authenticator attempts receive generic or actionable guidance without leaking sensitive staff existence.

---

## 2. Disposable Development Database Setup

> [!CAUTION]
> **PROTECTED BASELINE DATABASE**: `backend/db.sqlite3` is a protected baseline invariant (`SHA-256: 2F5E417DB92A408412F1B08652501DDA2FE19D191A7B694B67228D5065802293`).
> Never run migrations, reset, or seed this file directly. All local evaluation runs against disposable databases (e.g. `backend/dev.sqlite3`).

### Initializing the Disposable Database
To initialize a clean disposable database and apply all migrations:
```powershell
cd backend
python manage.py setup_disposable_db --seed
```
This command:
1. Verifies that the active database target is NOT `backend/db.sqlite3`.
2. Applies all Django migrations cleanly.
3. Seeds synthetic `@example.test` demo accounts with preconfigured passwords and TOTP secrets.

---

## 3. Synthetic Demo Accounts & Credentials

The demo environment provisions strictly synthetic test accounts on the non-routable `.test` TLD. No real staff accounts are modified or pre-seeded with default passwords.

| Role | Email | Password | Authenticator Enrolled? | Recommended Journey |
|---|---|---|---|---|
| **Faculty (MFA Enrolled)** | `demo.faculty@example.test` | `Demo@AMS2026!` | **Yes** (Secret: `JBSWY3DPEHPK3PXP`) | **Sign in with Authenticator** |
| **Faculty (Unenrolled)** | `demo.nomfa@example.test` | `Demo@AMS2026!` | **No** | **Sign in with Email OTP** |
| **Head of Dept (HOD)** | `demo.hod@example.test` | `Demo@AMS2026!` | **Yes** (Secret: `JBSWY3DPEHPK3PXP`) | **Sign in with Authenticator** |
| **Administrator (Admin)**| `demo.admin@example.test` | `Demo@AMS2026!` | **Yes** (Secret: `JBSWY3DPEHPK3PXP`) | **Sign in with Authenticator** |
| **Principal** | `demo.principal@example.test` | `Demo@AMS2026!` | **Yes** (Secret: `JBSWY3DPEHPK3PXP`) | **Sign in with Authenticator** |
| **Institute Office** | `demo.office@example.test` | `Demo@AMS2026!` | **Yes** (Secret: `JBSWY3DPEHPK3PXP`) | **Sign in with Authenticator** |

### Synthetic Authenticator Secret & Recovery Codes
For synthetic accounts with MFA pre-enrolled (`demo.faculty`, `demo.hod`, `demo.admin`, `demo.principal`, `demo.office`):
- **Base32 TOTP Secret Key**: `JBSWY3DPEHPK3PXP`
  - Can be added directly into Google Authenticator, Microsoft Authenticator, or 1Password via manual key entry.
- **Single-Use Recovery Codes**:
  - `DEMO-RECV-0001`
  - `DEMO-RECV-0002`
  - `DEMO-RECV-0003`
  - `DEMO-RECV-0004`

---

## 4. Step-by-Step Walkthrough

### Journey A: Sign in with Authenticator (Password + TOTP)
1. Navigate to `http://localhost:5173/#/login`.
2. On the login card, select **"Sign in with Authenticator"** (or click the quick pre-fill button in the development demo badge).
3. Verify the form fields display:
   - **College email address**: `demo.faculty@example.test`
   - **Institutional password**: `Demo@AMS2026!`
4. Click **"Continue to Authenticator"**.
   - Notice: **Zero email OTPs are dispatched**.
5. The card transitions to the **"Enter Authenticator Code"** screen.
6. Enter a valid 6-digit TOTP code generated from secret `JBSWY3DPEHPK3PXP`, OR:
   - In development mode (`DEV_MFA_TESTING=true`), click the quick helper badge to copy the active code.
   - Alternatively, click **"Use a recovery code instead"** and enter `DEMO-RECV-0001`.
7. Click **"Verify & Sign In"**.
8. You are instantly authenticated and routed to `/faculty` with full faculty permissions.

### Journey B: Sign in with Email OTP
1. On the login card, select **"Sign in with Email OTP"**.
2. Enter `demo.nomfa@example.test`.
3. Click **"Send code"**.
4. In development mode with static test OTP active, enter `123456`.
5. Click **"Verify and sign in"**.
6. Because `demo.nomfa@example.test` is not enrolled in MFA, access is granted immediately without prompting for an authenticator code.

### Journey C: Unenrolled User Attempts Authenticator Path
1. Select **"Sign in with Authenticator"**.
2. Enter `demo.nomfa@example.test` and password `Demo@AMS2026!`.
3. Click **"Continue to Authenticator"**.
4. The system safely returns an actionable guidance alert:
   > *"Authenticator MFA is not enabled for this account. Sign in using the Email OTP path first, then set up an Authenticator in profile settings."*
5. Click the highlighted **"Switch to Email OTP"** button to proceed immediately.

---

## 5. Security Differences: Development vs. Production

| Feature | Development Mode (`DEBUG=True`) | Production Mode (`DEBUG=False`) |
|---|---|---|
| **Static OTP Fallback (`123456`)** | Enabled only when `ALLOW_TEST_OTP=true` | **Strictly Forbidden** (Raises 500 error if attempted) |
| **Dev Code Helper Gateway** | Active only when `DEV_MFA_TESTING=true` | **Completely Disabled** (Returns HTTP 403) |
| **Demo Seeding Command** | Permitted with `--confirm-disposable-db` | **Strictly Prohibited** (`CommandError`) |
| **Email Delivery** | Console / Mock backend | Resend SMTP with TLS verification |
| **Cookie Security** | `SameSite=Lax`, `Secure=False` | `SameSite=Lax`, `Secure=True`, `HttpOnly=True` |
| **Rate Limiting** | Active (5 email / 20 IP per 15 min) | Active & Enforced via Redis / Cache |

---

## 6. Institutional Role Matrix & Endpoints

The GCOEK AMS implements five distinct institutional roles with strict separation of duties and zero horizontal escalation:

### Role Permissions Matrix

| Capability / Resource | Faculty | HOD | Admin | Principal | Institute Office |
|---|:---:|:---:|:---:|:---:|:---:|
| **Classroom Attendance Entry & Drafts** | ✅ Assigned | ❌ | ❌ | ❌ | ❌ |
| **Self-Correction (< 24h)** | ✅ Own | ❌ | ❌ | ❌ | ❌ |
| **Approve Attendance Corrections** | ❌ | ✅ Dept | ✅ System | ❌ | ❌ |
| **Department Reports & Defaulters** | ✅ Own Div | ✅ Dept | ✅ System | ✅ All Depts | ✅ System |
| **Institution Executive Analytics** | ❌ | ❌ | ✅ System | ✅ Full View | ❌ |
| **Student Registry & PRN Directory** | ❌ (Masked) | ✅ Dept | ✅ System | ✅ Masked | ✅ Full PRN Lookup |
| **Space & Timetable Inspection** | ✅ Own Slots | ✅ Dept | ✅ System | ✅ All Depts | ✅ Campus Allocation |
| **Incomplete Session Follow-Up** | ❌ | ✅ Dept | ✅ System | ❌ (Read-only) | ✅ Send Reminders |
| **Immutable Audit Trail Viewer** | ❌ | ❌ | ✅ System | ✅ Read-only | ✅ Read-only |
| **System Settings & User Admin** | ❌ | ❌ | ✅ Full Admin | ❌ | ❌ |

### Key Institutional Endpoints

- **`GET /api/v1/reports/institution-summary/`**: Cross-department metrics, compliance averages, executive defaulter alerts, and governance feed. Allowed for `PRINCIPAL`, `ADMIN`.
- **`GET /api/v1/reports/incomplete-sessions/`**: Overdue unfinalized lecture sessions across all departments. Allowed for `INSTITUTE_OFFICE`, `HOD`, `ADMIN`.
- **`POST /api/v1/reports/incomplete-sessions/<id>/remind/`**: Dispatches formal compliance reminders to faculty and logs an immutable audit event. Allowed for `INSTITUTE_OFFICE`, `HOD`, `ADMIN`.
- **`GET /api/v1/students/records/`**: Centralized student directory with search by roll number, PRN, name, and department filter. Allowed for `INSTITUTE_OFFICE`, `HOD`, `ADMIN`.
- **`GET /api/v1/audit/logs/`**: Institutional governance and compliance audit ledger. Allowed for `PRINCIPAL`, `INSTITUTE_OFFICE`, `ADMIN`.

