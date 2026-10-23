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
   .venv\Scripts\Activate.ps1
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

### Minute 1: Passwordless Login & Faculty Cockpit
1. At the login screen, enter a test faculty email: `faculty@gcoek.ac.in`. Click "Send code".
2. Enter the test OTP `123456` into the 6 digit boxes. Click "Verify and sign in".
3. Browser automatically navigates to `/#/faculty` (Today's Dashboard).
4. Point out the scheduled lecture card with Subject, Room, and Division badges.
5. Click **"Mark Attendance"** to enter the classroom cockpit.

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
1. In navigation, sign in as HOD (`hod@gcoek.ac.in`).
2. Navigate to `/#/hod`. Observe the department-level KPI cards:
   - Total Students
   - Compliant Count ($\ge 75\%$)
   - Defaulter Count ($< 75\%$, flagged with asterisk)
3. Click **"Inspect Defaulter Roster"** to show real-time student percentage breakdown.
4. Navigate to `/#/hod/reports`.
5. Click **"Excel / CSV"** to download the official statutory attendance register.
6. Demonstrate that unauthorized direct navigation to `/#/admin` routes immediately to `/#/access-denied` (RBAC security).
