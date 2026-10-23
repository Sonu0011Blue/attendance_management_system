# Faculty User Guide

**System:** College Attendance Management System (AMS)
**Role:** Teaching Faculty (`role="FACULTY"`)
**Portal Route:** `/#/faculty`
**Status:** `Verified`

---

## 1. Overview & Authorized Scope

Teaching Faculty record daily classroom attendance, log syllabus conduction topics, reschedule or cancel sessions when necessary, and self-correct clerical errors within 24 hours.

---

## 2. Step-by-Step Faculty Workflows

### 2.1 Today's Lectures Dashboard (`/#/faculty`)
1. View today's scheduled lectures with timeslot, division, subject, and room badges.
2. Session action triggers:
   - **Mark Attendance**: Enters high-speed classroom attendance cockpit.
   - **Topic Log**: Enter structured syllabus units and free-text lecture notes.
   - **Reschedule**: Shift lecture to another date/timeslot with mandatory reason.
   - **Cancel Lecture**: Cancel session with institutional justification.

### 2.2 Attendance Marking Cockpit (`/#/faculty/session/:id`)
1. **Choose Entry Mode**:
   - **Mode 1 (All Present Default)**: Marks all students Present; tap absent students to toggle them Absent. Recommended for high-attendance classes.
   - **Mode 2 (All Absent Default)**: Marks all students Absent; tap present students to toggle them Present.
2. **Student Privacy Masking**:
   - Roster displays `Last 4 Digits of PRN — Student Name` (e.g. `1001 — Rahul Sharma`), protecting student privacy.
3. **Saving Offline Drafts**:
   - If Wi-Fi is weak or absent, click "Save Draft". Draft is safely stored in browser IndexedDB.
4. **Navigation Guard on Unsaved Marks**:
   - If you attempt to navigate away while marks are unsaved, a 3-choice modal warns you:
     - **Stay & Keep Marking**: Keeps you on screen with your marks preserved.
     - **Save Draft & Leave**: Awaits local draft save before navigating away.
     - **Discard & Leave**: Drops uncommitted changes and routes away.
5. **Submitting Attendance**:
   - Click "Submit Attendance". If unrecorded students exist, a confirmation dialog appears. Click "Confirm Submit" to finalize the session.

### 2.3 Attendance Corrections (`/#/faculty/corrections`)
1. Navigate to "Corrections".
2. Click "New Correction Request".
3. Select Student, Lecture Session, Requested Status (`PRESENT`/`ABSENT`), and Justification.
4. If session was conducted within the last 24 hours, the change is **automatically approved** (`RULE-CORR-001`).
5. If session is older than 24 hours, it routes to the HOD Approvals queue for review.
