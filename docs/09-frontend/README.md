# Frontend Architecture & Prototype Specifications

The web client lives in [`frontend/`](../../frontend/) — built with **React 18 + TypeScript + Vite + Tailwind CSS** (as designated in [ADR-0002](../02-architecture/decisions/ADR-0002-technology-stack.md)).

---

## 1. Status & Overview

- **Current State:** Fully connected production-ready web client built with **React 18 + TypeScript + Vite + Tailwind CSS**.
- **Data & API Layer:** Connected to Django REST Framework (DRF) backend endpoints via strongly-typed API modules in [`frontend/src/api/`](../../frontend/src/api/) (`authApi`, `attendanceApi`, `timetableApi`, `correctionsApi`, `syncApi`).
- **Durable Offline Storage:** Backed by browser-native IndexedDB database `AMS_OFFLINE_DB` (`frontend/src/lib/offlineStorage.ts`), ensuring offline attendance survives browser restarts and full page reloads.
- **Production Fixture Gating:** Production builds (`import.meta.env.DEV === false`) strictly disable mock seed fixtures unless explicitly opted-in via `VITE_ENABLE_DEMO_FIXTURES=true` or test automation flags. Real institutional views default to empty live states rather than fabricated data.
- **End-to-End Acceptance Tests:** Automated real-browser Playwright Chromium test suite ([`backend/tests/test_browser_acceptance.py`](../../backend/tests/test_browser_acceptance.py)) verifies passwordless OTP login, offline attendance recording, IndexedDB reload survival, HTTP 409 conflict handling, and RBAC denial.
- **Visual Design Assets:** High-fidelity UI mockups are preserved in [`docs/09-frontend/designs/`](designs/).
- **Archived Mockups:** Legacy v0.1 HTML stitch prototypes are preserved in [`docs/archive/previous-version/stitch_college_attendance_management_system.zip`](../archive/previous-version/stitch_college_attendance_management_system.zip).

---

## 2. Roles & Screen Inventory

> [!IMPORTANT]
> **Authentication is restricted to institutional staff (Faculty, HOD, Admin) via passwordless Email OTP.**<br/>
> There is **NO student login portal** — students interact passively via automated threshold warning emails sent to their official institutional email address (as defined in [Requirements Baseline (v2.0)](../01-requirements/REQUIREMENTS_BASELINE.md)).

| Role | Screens & Workflows | Responsive Layout | Mockup Reference |
| :--- | :--- | :--- | :--- |
| **Faculty** | **Today:** Daily scheduled sessions summary<br>**Roll Call:** Mode 1 (all present) / Mode 2 (all absent), offline indicator, draft saving<br>**Timetable:** Interactive weekly timetable grid<br>**History:** Historical session log & topic coverage<br>**Corrections:** Self-service correction submissions | Phone-first (bottom navigation tab bar), switching to persistent sidebar on desktop ( $\ge 768\text{px}$ ) | `Faculty - Today@1x.png`<br>`Faculty - Take Attendance@1x.png`<br>`Faculty - Timetable (day list)@1x.png`<br>`Faculty - History & correction form@1x.png`<br>`Faculty - My corrections@1x.png` |
| **HOD** | **Department Dashboard:** Attendance percentages, high-risk deficiency lists<br>**Correction Approvals:** Review & approve/reject corrections $>24\text{h}$<br>**Reports:** Departmental aggregated attendance and faculty conduction sheets | Desktop-first (data tables & filters), collapsing to sliding drawer on mobile devices | `HOD - Dashboard@1x.png`<br>`HOD - Correction approvals@1x.png`<br>`Reports (HOD Admin)@1x.png` |
| **Admin** | **Students:** Master student roster, status management, CSV/Excel import<br>**Timetable Setup:** Clash detection and schedule builder<br>**Reports:** Institution-wide compliance and deficiency exports<br>**Audit Log:** Immutable institutional change logs with JSON diffs | Desktop-first, table-oriented administrative layout | `Admin - Students & import@1x.png`<br>`Admin - Timetable setup@1x.png`<br>`Admin - Audit log@1x.png`<br>`Login - passwordless OTP@1x.png` |

A preview bar (*"Prototype · preview as"*) is available at the top of the prototype in development mode to test role-switching seamlessly without re-authenticating.

---

## 3. Institutional Design Principles Carried into Code

1. **Dual-Coded Status Representation:** Status is always indicated by color **plus** an explicit textual label (`StatusPill`, `MarkPill`, `RecordPill`) to guarantee accessibility and avoid ambiguity.
2. **Strict 75% Regulatory Threshold Line:** Every compliance calculation is measured against the statutory 75.00% requirement. Metric values turn warning red only when strictly below 75.00% (e.g. $74.99\%$).
3. **Conservative Attendance Recording (Never Guess Unmarked):** Submitting a roster with unmarked students marks the session as `INCOMPLETE_RECORDS` rather than auto-filling Present or Absent.
4. **Accountability on Critical Actions:** Destructive or override actions (cancelling a session, rejecting a correction, overriding a timetable clash, archiving a student) require a mandatory justification text and write to the audit log.
5. **Classroom PRN Privacy:** Roster screens display only the **Student Name + last 4 digits of PRN** (e.g., `1234 — Rahul Sharma`) to prevent student identity snooping in classroom environments. Admin screens and formal reports expose the full PRN.

---

## 4. API Wiring Guide

The client data mutations are isolated in [`frontend/src/store/AppStore.tsx`](../../frontend/src/store/AppStore.tsx). Each store action is connected with its corresponding DRF backend endpoint:

| Store Action | Backend REST Endpoint | Method | Status |
| :--- | :--- | :---: | :---: |
| `requestOtp(email)` | `/api/v1/accounts/otp/request/` | `POST` | Connected |
| `verifyOtp(email, otp)` | `/api/v1/accounts/otp/verify/` | `POST` | Connected |
| `submitAttendance(sessionId, records, topics)` | `/api/v1/attendance/sessions/<id>/submit/` | `POST` | Connected |
| `syncOfflineBatch(payload)` | `/api/v1/sync/attendance/` | `POST` | Connected |
| `submitCorrection(recordId, status, reason)` | `/api/v1/corrections/request/` | `POST` | Connected |
| `reviewCorrection(requestId, decision, remarks)`| `/api/v1/corrections/requests/<id>/review/` | `POST` | Connected |
| `importStudents(formData)` | `/api/v1/students/import/` | `POST` | Connected |
| `fetchMonthlyPdf(params)` | `/api/v1/reports/monthly/pdf/` | `GET` | Connected |
| `fetchMonthlyDocx(params)` | `/api/v1/reports/monthly/docx/` | `GET` | Connected |
| `fetchDeficiencyCsv(params)` | `/api/v1/reports/deficiency/csv/` | `GET` | Connected |

---

## 5. Development & Build Commands

```bash
cd frontend

# Install dependencies
npm install

# Start local Vite development server (http://localhost:5173)
npm run dev

# Compile production-ready static assets (output: frontend/dist/)
npm run build

# Preview production build locally
npm run preview
```

### Production Deployment Note
The `frontend/dist/` output consists of static HTML, CSS, and JS assets using hash routing and relative paths. It can be served directly via Nginx, or uploaded directly to any static web hosting directory (e.g., Hostinger `public_html/`) without requiring a Node.js process in production.
