# Quick Demonstration Guide (3–5 Minute Walkthrough)

**System:** College Attendance Management System (AMS)  
**Institution:** Government College of Engineering, Kolhapur  
**Purpose:** Rapid Evaluator & Stakeholder Hands-on Demonstration  
**Status:** `Verified`

---

## 1. Setup Demo Environment (< 2 Minutes)

1. **Terminal 1 — Launch Backend**:
   ```powershell
   cd backend
   python manage.py runserver 127.0.0.1:8000
   ```
2. **Terminal 2 — Launch Frontend**:
   ```powershell
   cd frontend
   npm run dev
   ```
3. Open browser at: `http://localhost:5173/#/login`

---

## 2. 3-Minute Guided Demo Script

### Minute 1: Dual-Path Login & Faculty Cockpit
The system provides two distinct, non-overlapping login paths:

**Path A: Sign in with Authenticator (Password + TOTP)**
1. On the login screen, select **"Sign in with Authenticator"** (or use synthetic demo account `demo.faculty@example.test`).
2. Enter password `Demo@AMS2026!` and click **"Continue to Authenticator"**. (Notice: Zero email OTPs are sent).
3. Enter current 6-digit TOTP code (or recovery code `DEMO-RECV-0001`) and submit.
4. Browser navigates directly to `/#/faculty`.

**Path B: Sign in with Email OTP**
1. Select **"Sign in with Email OTP"**.
2. Enter `demo.nomfa@example.test` (unenrolled faculty) and click **"Send code"**.
3. Enter test OTP `123456` and submit. Completes without authenticator prompts.

Point out the scheduled lecture card with Subject, Room, and Division badges.
Click **"Mark Attendance"** to enter the classroom cockpit.

### Minute 2: Attendance Marking & Navigation Guard
1. Notice student roster displays `1001 — Rahul Sharma` (demonstrates PRN privacy masking).
2. Toggle between **Mode 1** (all present) and **Mode 2** (all absent). Tap a student pill to toggle absent/present.
3. In the topic box, type `Introduction to Graph Algorithms`.
4. Click the Back button (`<`).
5. **Notice the Unsaved Changes Warning Modal**: Explains that marks are unsaved and gives 3 safe choices.
6. Click **"Stay & Keep Marking"**. Form and topic remain dirty and intact.
7. Click **"Save Draft"**. Notice the draft saved banner (demonstrating IndexedDB persistence).
8. Click **"Submit Attendance"** and confirm. Roster finalizes and redirects back to dashboard.

### Minute 3: HOD Compliance & Defaulter Reports
1. In navigation, sign in as HOD (`demo.hod@example.test` via Authenticator path).
2. Navigate to `/#/hod`. Observe the department-level KPI cards:
   - Total Students
   - Compliant Count ($\ge 75\%$)
   - Defaulter Count ($< 75\%$, flagged with asterisk)
3. Click **"Inspect Defaulter Roster"** to show real-time student percentage breakdown.
4. Navigate to `/#/hod/reports`.
5. Click **"Excel / CSV"** to download the official statutory attendance register.
6. Demonstrate that unauthorized direct navigation to `/#/admin` routes immediately to `/#/access-denied` (RBAC security).

### Minute 4: Principal Executive Oversight & Inter-Department Comparison
1. Sign in as Principal (`demo.principal@example.test`, password `Demo@AMS2026!`, TOTP or code from secret `JBSWY3DPEHPK3PXP`).
2. Browser lands at `/#/principal` (Principal Executive Dashboard):
   - Institution-wide metrics: Total Enrolled Students (100 across 4 departments), Institutional Attendance Average (77.8%), Defaulter Count (15 students <75%).
   - Department Comparative Matrix: Compare CSE, MECH, CIVIL, and ENTC compliance rates side-by-side.
   - Quick Defaulters Watchlist and Recent Institutional Activity audit trail.
3. Navigate to `/#/principal/analytics`:
   - View cross-disciplinary attendance benchmarks and statutory threshold alerts.
4. Navigate to `/#/principal/defaulters`:
   - Inspect institution-wide list of at-risk students with direct department and division breakdowns.
5. Notice Principal cannot mark attendance or alter records (strict executive oversight role).

### Minute 5: Institute Office Operational Hub & Incomplete Follow-Up
1. Sign in as Institute Office (`demo.office@example.test`, password `Demo@AMS2026!`, TOTP or recovery code `DEMO-RECV-0001`).
2. Browser lands at `/#/office` (Office Operations Dashboard):
   - Real-time operational widgets: Total Registered Students, Active Classrooms/Labs, Overdue Attendance Submissions (2 pending), Today's Completed Filings.
3. Click **"Follow Up Incomplete Attendance"** (or navigate to `/#/office/incomplete`):
   - Notice overdue lecture sessions flagged with red tags (e.g., 2 days overdue in MECH, 1 day overdue in CSE).
   - Click **"Send Reminder"** on an overdue session.
   - Notice instant green confirmation banner: *"Official compliance reminder sent to faculty. Audit event logged."*
4. Navigate to `/#/office/students` (Central Student Directory):
   - Search by roll number, name, or PRN (unmasked official PRN format `PRN2023001001`).
5. Navigate to `/#/office/space` (Campus Space Allocation):
   - Filter classrooms and laboratories by day of week to inspect room occupancy and detect scheduling bottlenecks.
6. Navigate to `/#/office/register` (Statutory Attendance Register):
   - Generate official department and division attendance registers for university submission.
