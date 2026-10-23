# User Stories and Acceptance Criteria

**System:** College Attendance Management System (AMS)
**Institution:** Government College of Engineering, Kolhapur
**Version:** 1.0.0
**Status:** `Verified`
**Date:** October 2026

---

## 1. Faculty Persona User Stories

### US-FAC-01: Rapid Classroom Attendance Marking
- **As a** Teaching Faculty member,
- **I want to** mark an entire classroom division of 75 students in less than 45 seconds,
- **So that** I spend minimal instructional lecture time on administrative roll calls.
- **Acceptance Criteria**:
  1. Cockpit provides Mode 1 (all present default) and Mode 2 (all absent default).
  2. Clicking individual student pills flips mark between Present, Absent, and Unmarked.
  3. Student card renders Name and last 4 digits of PRN.
  4. Submit button requests confirmation if any students remain unrecorded.

### US-FAC-02: Offline Attendance Marking in Dead Zones
- **As a** Teaching Faculty member teaching in a basement lab without cellular reception,
- **I want to** record attendance offline without losing my data,
- **So that** my marks sync automatically when I return to the faculty room Wi-Fi.
- **Acceptance Criteria**:
  1. Clicking "Save Draft" writes the session payload to client-side IndexedDB.
  2. If the user attempts to leave the screen while marks are unsaved, a 3-choice modal warns them ("Stay", "Save Draft & Leave", "Discard & Leave").
  3. Reconnecting to the network automatically pushes queued operations with a unique idempotency key.

### US-FAC-03: Timely Attendance Self-Correction
- **As a** Teaching Faculty member who accidentally marked a present student as absent,
- **I want to** submit a self-correction within 24 hours,
- **So that** the correction is applied immediately without waiting for departmental committee review.
- **Acceptance Criteria**:
  1. Requests submitted within 24 hours of session date/time are automatically approved.
  2. AttendanceRecord status is updated and logged in the immutable audit trail.
  3. Requests older than 24 hours transition to `PENDING` awaiting HOD statutory review.

---

## 2. Head of Department (HOD) Persona User Stories

### US-HOD-01: Real-Time Departmental Compliance Monitoring
- **As a** Head of Department,
- **I want to** view aggregate attendance metrics across all department divisions,
- **So that** I can identify attendance trends and intervene with chronic defaulters before semester exams.
- **Acceptance Criteria**:
  1. Dashboard displays Total Students, Compliant Count ($\ge 75\%$), and Deficient Count ($< 75\%$).
  2. Defaulter list highlights students strictly below 75.0% with an asterisk badge.
  3. Clicking a student row opens a drilldown showing individual subject percentages.

### US-HOD-02: Statutory Review of Late Corrections
- **As a** Head of Department,
- **I want to** review attendance correction requests older than 24 hours,
- **So that** I maintain regulatory oversight and prevent unauthorized historical mark manipulation.
- **Acceptance Criteria**:
  1. Review dialog displays original attendance status, requested status, faculty reason, and elapsed hours.
  2. HOD enters mandatory review remarks.
  3. Approving updates the attendance mark and creates an immutable audit entry recording HOD username and timestamp.

---

## 3. Administrator Persona User Stories

### US-ADM-01: Bulk Student Onboarding via Excel
- **As a** System Administrator,
- **I want to** upload the official college Excel/CSV student master file,
- **So that** student roll calls, PRNs, and divisions are enrolled without manual data entry.
- **Acceptance Criteria**:
  1. System accepts `.xlsx` and `.csv` file formats.
  2. Duplicate PRNs are updated in place (upserted).
  3. Invalid division codes or missing mandatory fields are rejected with descriptive error summaries.
