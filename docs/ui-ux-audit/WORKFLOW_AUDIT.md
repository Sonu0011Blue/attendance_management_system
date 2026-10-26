# Institutional Workflow & Journey Audit
## College Attendance Management System (AMS) — GCOE Kolhapur

**Audit Date**: October 24, 2026  
**Auditor**: Antigravity UI/UX Autonomous Specialist  
**Design Direction**: Academic Sovereign  

---

## 1. Overview of Evaluated Workflows

This document presents a step-by-step operational audit of the **10 core institutional workflows** that power the GCOE Kolhapur Attendance Management System. Each workflow is evaluated across user steps, technical execution, edge-case failure modes, cognitive friction points, and concrete redesign optimizations.

```
+-----------------------------------------------------------------------------------+
|                        10 CORE INSTITUTIONAL WORKFLOWS                            |
|                                                                                   |
|  [WF-01] Passwordless Email OTP Login        [WF-06] Statutory Defaulter Reports  |
|  [WF-02] Daily Lecture Roll Call Marking     [WF-07] Student Roster CSV Import    |
|  [WF-03] Offline Sync & Conflict Handling    [WF-08] Master Timetable Setup       |
|  [WF-04] Faculty 24h Self-Correction         [WF-09] Academic Year Rollover       |
|  [WF-05] HOD Correction Review & Approval    [WF-10] Compliance Audit Trail       |
+-----------------------------------------------------------------------------------+
```

---

## 2. Detailed Journey Evaluations

---

### 2.1 Workflow `WF-01`: Passwordless Email OTP Authentication

#### User Journey Narrative
1. Faculty/HOD enters institutional email (`user@gcoek.ac.in`).
2. Backend generates a cryptographically secure 6-digit OTP, records a salted SHA-256 hash in `EmailOTP`, and dispatches an email via Resend SMTP.
3. User receives the email, inputs the 6 digits into the auto-forwarding boxes.
4. Backend verifies the hash, burns the OTP (`is_used=True`), and issues an HttpOnly `ams_token` cookie.
5. Frontend stores user identity in `ams.auth.user` and redirects to the authorized dashboard.

#### Friction Points & Vulnerabilities Identified
- **Typo Recovery**: If a user mistypes their email, having to click back and re-enter is clunky.
- **Resend Countdown Clarity**: The resend button countdown lacked a visible circular progress indicator.
- **Virtual Keyboard Hint**: On mobile devices, input boxes occasionally opened the alpha keyboard rather than the numeric keypad.

#### Academic Sovereign Redesign
- Add `inputMode="numeric"` and `pattern="[0-9]*"` to all 6 PIN inputs.
- Add an animated countdown timer with clear expiration notice.
- Provide a smooth inline "Edit Email" link without wiping valid form state.

---

### 2.2 Workflow `WF-02`: Daily Lecture Roster Roll Call

#### User Journey Narrative
1. Faculty opens `/faculty` and taps "Mark Attendance" on the active lecture spotlight card.
2. The roster loads 60–75 enrolled students sorted by PRN/Roll Number.
3. Faculty selects **Mode 1** (All Present by Default) or **Mode 2** (All Absent by Default).
4. In Mode 1, faculty calls the roll and taps only the students who are absent (marking them red).
5. Faculty enters the mandatory syllabus topic covered.
6. Faculty taps "Review & Finalize Submission".
7. Confirmation dialog summarizes counts (e.g. 57 Present, 3 Absent). Faculty confirms, locking the session.

#### Friction Points & Vulnerabilities Identified
- **Topic Input Position**: Located at the bottom of the long student roster, requiring unnecessary scrolling.
- **Accidental Navigation**: Tapping the browser back button while marks are in-flight could lose changes if IndexedDB autosave hasn't completed.
- **Touch Target Size**: Split toggle buttons were 32px high, causing occasional mis-taps on small phone screens.

#### Academic Sovereign Redesign
- Expand touch targets to a minimum of **48×48px** on mobile roster rows.
- Move the Topic Covered field into the sticky bottom bar or the final submission dialog.
- Implement an unbreakable `NavigationGuard` modal warning faculty if dirty unsaved marks exist.

---

### 2.3 Workflow `WF-03`: Disconnection-Tolerant Offline Sync & Conflict Resolution

#### User Journey Narrative
1. Faculty enters a laboratory or classroom with zero cellular/Wi-Fi connectivity.
2. Faculty marks attendance as normal. Tapping "Save Draft" or "Submit" stores the payload into IndexedDB under `pending_operations` with a unique UUID idempotency key (`RULE-SYNC-001`).
3. The UI badge updates immediately to `Saved Offline (IDB)` with an amber cloud icon.
4. When the device reconnects to Wi-Fi, the background sync queue locks via Web Locks API (`navigator.locks`) and replays the payload to `/api/v1/synchronization/batch/`.
5. Upon 200 OK, the operation is purged from IndexedDB and the session status updates to `Finalized & Synced`.

#### Friction Points & Vulnerabilities Identified
- **Conflict Transparency**: If another user or admin locked the session on the server while the faculty was offline, the backend returns HTTP 409 Conflict (`RULE-SYNC-002`). The client UI did not visually display a side-by-side conflict resolver.

#### Academic Sovereign Redesign
- Introduce a dedicated `SyncConflictResolverModal` displaying the conflicting server state versus the offline draft, giving faculty the choice to override or preserve the offline draft.
- Add an animated pulse to the sync status pill when offline sync is actively processing.

---

### 2.4 Workflow `WF-04`: Faculty 24-Hour Attendance Self-Correction

#### User Journey Narrative
1. Faculty realizes a student arrived late with an official college entry slip.
2. Within 24 hours of session creation (`RULE-CORR-001`), faculty opens `/faculty/history` or `/faculty/corrections`.
3. The session displays an active "Self-Correct" pill.
4. Faculty updates the mark from Absent to Present, inputs a mandatory note ("Student produced sanctioned late slip"), and saves.
5. The mark updates immediately in the database, touches `updated_at`, and generates an immutable audit entry (`RULE-CORR-002`).

#### Friction Points & Vulnerabilities Identified
- **Time Remaining Uncertainty**: Faculty had no clear countdown indicator showing how much of the 24-hour statutory window remained before the session locked for HOD approval.

#### Academic Sovereign Redesign
- Add a visual countdown chip on eligible sessions: `"Self-correction window closes in 4h 12m"`.

---

### 2.5 Workflow `WF-05`: HOD Correction Review & Approval

#### User Journey Narrative
1. After 24 hours have elapsed, any attendance modification requires explicit Head of Department approval.
2. Faculty submits a formal correction request with attached justification.
3. HOD receives an institutional notification alert on their dashboard (`/hod/approvals`).
4. HOD reviews the request details, verifies the reason, and selects "Approve" or "Reject" with an administrative note.
5. Backend executes an atomic transaction updating the attendance record and creating an audit trail.

#### Friction Points & Vulnerabilities Identified
- **Single-Item Bottleneck**: HOD had to review each request individually, causing administrative friction when an entire batch required adjustment due to a college event.

#### Academic Sovereign Redesign
- Provide a multi-select batch review toolbar allowing the HOD to approve multiple requests with a single shared institutional note.
- Include one-click canned institutional approval reasons.

---

### 2.6 Workflow `WF-06`: Statutory Defaulter Report Generation (75% Threshold)

#### User Journey Narrative
1. HOD or Admin accesses `/hod/reports` or `/admin/reports` at the end of each academic month.
2. Selects "Monthly Statutory Defaulter List" and chooses the division (e.g. `TY-B`).
3. System applies `RULE-ATT-001`: calculates student attended sessions divided by conducted sessions. Strictly flags `< 75.0%` as deficient.
4. System generates an on-screen preview table.
5. User clicks "Download Official PDF" or "Export CSV".

#### Friction Points & Vulnerabilities Identified
- **Division Transfer Marks**: Under `RULE-ATT-002`, when students transfer divisions, historical marks must be preserved via union queries. The UI didn't visually flag that a student had historical marks from a prior division.

#### Academic Sovereign Redesign
- Add a division transfer badge (`"Transferred from TY-A on Aug 12"`) next to affected student records.
- Provide a 1-click "Download Institutional Letterhead PDF" formatted with GCOE Kolhapur signature blocks.

---

### 2.7 Workflow `WF-07`: Student Roster & Bulk CSV Import

#### User Journey Narrative
1. Administrator navigates to `/admin` and opens the "Bulk Import" modal.
2. Uploads a college ERP student roster spreadsheet (`.csv` or `.xlsx`).
3. Backend parses headers, validates PRN uniqueness, validates division existence (`RULE-STUD-001`), and upserts records.
4. System displays added, updated, and skipped rows.

#### Friction Points & Vulnerabilities Identified
- **Validation Visibility**: If 3 rows out of 200 failed validation, the error feedback was generic text without an inline error table showing exact line numbers and invalid fields.

#### Academic Sovereign Redesign
- Implement a pre-import validation preview table highlighting rows with red borders and exact error explanations (e.g. "Row 42: Invalid division 'TY-C' does not exist").

---

### 2.8 Workflow `WF-08`: Master Timetable Setup & Collision Prevention

#### User Journey Narrative
1. Administrator accesses `/admin/timetable`.
2. Adds recurring lecture or laboratory slots across days and periods.
3. Backend checks against `RULE-TIME-001`: prevents faculty double-booking, room double-booking, and division timeslot collisions.
4. On success, slot is saved and visible in the weekly matrix.

#### Friction Points & Vulnerabilities Identified
- **Collision Visual Feedback**: When a collision occurred, the conflicting slot was not highlighted on the visual timetable grid.

#### Academic Sovereign Redesign
- Visually pulse the conflicting slot on the calendar grid with an amber/red outline and provide a "Jump to Conflict" button.

---

### 2.9 Workflow `WF-09`: Academic Year Rollover

#### User Journey Narrative
1. At the conclusion of the academic year, administrator executes the rollover protocol (`RULE-ROLL-001`).
2. Final-year students are archived into alumni records; remaining students advance semesters; divisions are updated.
3. Historical attendance records are locked into immutable archives.

#### Friction Points & Vulnerabilities Identified
- **Accidental Execution Risk**: Academic rollover is irreversible. It requires multi-step confirmation and administrative password/OTP re-authentication.

#### Academic Sovereign Redesign
- Two-step safety modal requiring the administrator to type the exact phrase `"ROLLOVER-2026-27"` and verify with an instant OTP before executing.

---

### 2.10 Workflow `WF-10`: Institutional Compliance Audit Trail

#### User Journey Narrative
1. Administrator or University Accreditation inspector visits `/admin/audit`.
2. Searches by actor, date range, or action type (`MARK_UPDATED`, `SESSION_CANCELLED`).
3. Clicks "Inspect" on any record to view the before/after mutation diff.

#### Friction Points & Vulnerabilities Identified
- **Unformatted JSON Diffs**: The state diff was displayed as unformatted string text rather than a structured visual diff.

#### Academic Sovereign Redesign
- Render state mutations using a side-by-side or inline color-coded diff inspector with green highlights for additions and red highlights for deletions.
