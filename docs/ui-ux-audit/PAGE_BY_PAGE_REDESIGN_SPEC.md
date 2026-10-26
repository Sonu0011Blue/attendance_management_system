# Page-by-Page Redesign Specification
## College Attendance Management System (AMS) — GCOE Kolhapur

**Design Direction**: Academic Sovereign  
**Auditor**: Antigravity UI/UX Autonomous Specialist  
**Target Viewports**: Desktop (1280px+), Tablet (768px–1024px), Mobile (375px–767px)  

---

## 1. Overview & Architectural Philosophy

The **Academic Sovereign** redesign elevates the Government College of Engineering, Kolhapur (GCOEK) Attendance Management System into a world-class, institutional-grade application.

Key design tenants:
- **Authority & Dignity**: Grounded in Deep Slate Navy (`#0B132B`), Secondary Navy (`#1C2541`), and high-energy Electric Cyan (`#00B4D8`) accents.
- **Speed in the Lecture Hall**: Attendance marking must require minimal cognitive load and zero unnecessary clicks. Roster actions must be accessible with single taps even on small mobile screens.
- **Clarity in Statutory Compliance**: Every attendance figure, defaulter flag, and 75.0% threshold computation must be rendered using tabular numerals (`tabular-nums`) with clear visual compliance boundaries.
- **Durable Offline Feedback**: Unsynced marks, background synchronization, and network connectivity states must be communicated clearly without obstructing the user's flow.

---

## 2. Redesign Specification by Page & Route

---

### 2.1 Route `RT-01`: Institutional Staff Sign In (`/#/login`)

#### Purpose & Goal
Deliver an authoritative, secure institutional authentication portal that instills trust and guides faculty, HODs, and administrators smoothly through passwordless email OTP verification.

#### Visual Layout & Structure
- **Desktop (1280px+)**: Split-screen 50/50 hero layout.
  - *Left Panel (Institutional Heritage)*: Deep Slate Navy (`#0B132B`) background with subtle radial gradient. Features official GCOE Kolhapur emblem (`size={64}`), college accreditation badge ("Autonomous Institute Established 1984"), bold serif-influenced institutional headline, and 3 key compliance highlights with cyan checkmarks.
  - *Right Panel (Authentication Surface)*: Off-white canvas (`#F8FAFC`) centering a crisp white card (`#FFFFFF`) with subtle shadow (`0 10px 25px -5px rgba(11,19,43,0.08)`), refined slate border (`#E2E8F0`), and clean typography.
- **Mobile (375px–767px)**:
  - Collapses into a vertical stack.
  - Compact institutional header bar with college crest and title.
  - Authentication card expands to fill the viewport width with generous touch padding.

#### Component Breakdown & State Transitions
1. **Step 1: Email Challenge**
   - Header: Key icon badge in Electric Cyan soft container (`#00B4D8`/15%), title "Institutional Access", subtitle "Enter your official @gcoek.ac.in faculty email address".
   - Input Field: Single line with leading mail icon, autofocus, clear button, and inline validation message.
   - Demo Role Testing Bar: Encapsulated into a collapsible accordion titled `Local Demo Identities` so it does not crowd the live authentication form.
   - Primary CTA: High-contrast Sovereign Blue button (`#0077B6` hover `#005F92`), `size="lg"`, with clear loading spinner.
2. **Step 2: 6-Digit Cryptographic OTP Verification**
   - Header: Shield icon, email pill showing recipient, and "Change Email" action link.
   - Digits Container: 6 individual numeric boxes (`w-12 h-14` on desktop, `w-10 h-12` on mobile) with bold tabular numbers (`text-xl font-bold font-mono`). Active box features 2px Electric Cyan focus ring (`#00B4D8`).
   - Countdown & Resend: Animated radial or text countdown timer displaying `Expires in MM:SS`. "Resend Code" disabled until countdown reaches zero.
   - Error Banner: High-contrast red callout (`#FEF2F2`, border `#FCA5A5`, text `#991B1B`) showing remaining attempts.
3. **Step 3: Authenticated Welcome Transition**
   - Clean success checkmark animation in Emerald (`#10B981`).
   - User identity card displaying full name, department, and assigned role badge.
   - Primary button: "Continue to Faculty/HOD/Admin Portal".

---

### 2.2 Route `RT-03`: Faculty Today’s Schedule (`/#/faculty`)

#### Purpose & Goal
Serve as the daily mission control for teaching staff, displaying the day's lecture periods, highlighting the immediate active lecture, and providing one-tap access to roster marking.

#### Visual Layout & Structure
- **Page Header**:
  - Greeting: Personalized greeting ("Good morning, Prof. S. Patil") in bold Deep Navy (`#0B132B`).
  - Meta: Date chip (`Calendar` icon, formatted long date), Academic Term 2026–27 pill.
  - Action Slot: Manual "Sync Now" button with rotation animation and badge showing pending offline count.
- **KPI Metrics Bar (4 Columns on Desktop, 2x2 Grid on Mobile)**:
  - *Card 1 (Today's Lectures)*: Total scheduled count with green/slate tone.
  - *Card 2 (Pending Attendance)*: Highlights unrecorded sessions requiring attention in Amber tone (`#F59E0B`).
  - *Card 3 (Finalized & Synced)*: Confirmed submissions locked to server in Emerald tone (`#10B981`).
  - *Card 4 (Incomplete Rosters)*: High-priority deficiency indicator in Crimson tone (`#EF4444`).
- **Spotlight Active Lecture Card**:
  - Elevated card with subtle 2px Cyan gradient border (`from-[#00B4D8]/40 via-transparent to-transparent`).
  - Period chip: "Period 2 · 11:15 – 12:15" in Deep Slate Navy pill.
  - Class & Room: "TY-B · Room 206 (Lab Batch B1)".
  - Subject Name: Large 22px bold title with subject code.
  - Enrolled Count: Users icon with student count.
  - Prominent CTA: Full-width or primary button "Mark Attendance (Roll Call)" in Electric Cyan / Sovereign Blue.
- **Daily Lecture Schedule Grid**:
  - Two-column cards on desktop, single-column stack on mobile.
  - Each card features: Period time chip, Subject title, Division pill, Room badge, Status badge (`Conducted`, `Draft Saved`, `Scheduled`, `Cancelled`), and "Conduct Session" button.
  - Lecture cancellation action: Moved into a subtle secondary menu or properly sized button (`min-h-[44px]`).

---

### 2.3 Route `RT-07`: Faculty Daily Roster Roll Call (`/#/faculty/session/:id`)

#### Purpose & Goal
Enable fast, error-free, one-handed attendance entry in high-density classroom environments with immediate offline resilience.

#### Visual Layout & Structure
- **Sticky Session Header (Top)**:
  - Back navigation button with confirmation guard if unsaved marks exist.
  - Subject code and name, division, room, and period timeslot.
  - Live Synchronization Pill: Shows "Server Synced" (green check) or "Saved Offline (IDB)" (amber cloud).
  - Search & Filter Toolbar: Fast text filter by Roll No, PRN, or Student Name.
- **Attendance Mode Bar**:
  - Segmented toggle:
    - *Mode 1 (Default All Present)*: Quick marking where tapping flags absentees in red.
    - *Mode 2 (Default All Absent)*: Verification marking where tapping flags attendees in green.
  - Bulk Quick Actions: "Mark All Present" (emerald pill), "Mark All Absent" (red pill), "Reset to Unmarked".
- **Student Roster List / Cards**:
  - Desktop view: High-density clean table with Roll No, PRN, Student Name, 30-Day Attendance Pill, and large split toggle buttons (`Present` / `Absent`).
  - Mobile view: Touch-optimized list cards. Left side shows Roll No and Name; right side features large 48×48px tap targets for Present (P) and Absent (A) with distinct active states.
  - Visual Feedback:
    - Present: Emerald background (`#ECFDF5`), border (`#A7F3D0`), text (`#065F46`).
    - Absent: Crimson background (`#FEF2F2`), border (`#FECACA`), text (`#991B1B`).
    - Unmarked: Light gray background (`#F1F5F9`), dashed border (`#CBD5E1`), text (`#64748B`).
- **Topic & Syllabus Progress Section**:
  - Mandatory text field: "Topic Covered / Syllabus Unit" with character counter and syllabus chapter hints.
- **Sticky Bottom Action Toolbar**:
  - Elevated surface with top shadow (`0 -4px 16px rgba(11,19,43,0.08)`).
  - Status Summary: "56 Present · 4 Absent · 0 Unmarked (Total 60)".
  - Secondary CTA: "Save Local Draft" (saves immediately to IndexedDB).
  - Primary CTA: "Review & Finalize Submission" (triggers final confirmation modal).
- **Review & Finalize Submission Modal**:
  - Dialog summarizing total present, total absent, and list of flagged absentees for verbal roll-call confirmation.
  - "Confirm & Submit" button locks session and queues for DRF background synchronization.

---

### 2.4 Route `RT-04`: Faculty Weekly Timetable (`/#/faculty/timetable`)

#### Purpose & Goal
Provide teaching staff with a comprehensive weekly visual schedule of their theoretical lectures, laboratory batches, room allocations, and allocated breaks.

#### Visual Layout & Structure
- **Desktop (1280px+)**:
  - Full 6-day (Monday to Saturday) grid across 8 academic periods (10:15 AM to 5:15 PM).
  - Columns represent Days; Rows represent Timeslots.
  - Slots display: Subject code, Division (e.g. `TY-A`), Room number, and Lab Batch pill if applicable.
  - Empty slots feature subtle dashed borders indicating free periods or preparation windows.
- **Mobile (375px–767px)**:
  - Segmented Day Filter Tabs (Mon, Tue, Wed, Thu, Fri, Sat) horizontally scrollable at the top.
  - Chronological timeline cards for the selected day, avoiding awkward horizontal table squishing.

---

### 2.5 Route `RT-05`: Faculty Historical Lectures (`/#/faculty/history`)

#### Purpose & Goal
Enable faculty to review past conducted sessions, monitor student attendance trends over time, and initiate statutory corrections when necessary.

#### Visual Layout & Structure
- **Filter Header**:
  - Date range picker (Last 7 days, Last 30 days, Entire Semester, Custom).
  - Class/Division filter dropdown.
  - Record status tabs: All, Finalized, Incomplete, Saved Offline.
- **Historical Sessions Table**:
  - Columns: Date & Period, Subject Name, Division/Batch, Headcount (Present / Total), Attendance %, Status, Actions.
  - Attendance % Pill: Color-coded based on statutory 75.0% threshold:
    - `>= 75.0%`: Emerald badge (`#ECFDF5`).
    - `< 75.0%`: Amber warning badge (`#FFFBEB`).
    - `< 60.0%`: Crimson alert badge (`#FEF2F2`).
  - Action Dropdown: "View Roster", "Download Session Report", "Self-Correct (within 24h)", "Request HOD Approval (after 24h)".
- **Mobile Responsive Behavior**:
  - Collapses into historical lecture summary cards with attendance progress bar and quick actions.

---

### 2.6 Route `RT-06`: Faculty Attendance Corrections (`/#/faculty/corrections`)

#### Purpose & Goal
Manage the statutory 24-hour self-correction window (`RULE-CORR-001`) and track institutional review requests submitted to the Head of Department.

#### Visual Layout & Structure
- **Split Section Architecture**:
  - *Section A: 24-Hour Active Window*: Displays lectures conducted within the last 24 hours that are eligible for immediate faculty self-correction. Clicking opens the roster directly.
  - *Section B: Formal HOD Approval Requests*: Table of formal requests submitted for sessions older than 24 hours.
- **Requests Table**:
  - Columns: Requested At, Session Date & Subject, Student PRN & Name, Original Mark -> Proposed Mark, Reason / Justification, HOD Review Status, Decision Note.
  - Status Badges:
    - `Pending`: Amber pill with clock icon.
    - `Approved`: Emerald pill with check icon.
    - `Rejected`: Crimson pill with X icon.
- **Request Correction Modal**:
  - Searchable session picker with period and date.
  - Searchable student picker with PRN and Roll number.
  - Toggle: Change to Present or Change to Absent.
  - Justification Textarea: Mandatory institutional explanation (e.g. "Medical certificate submitted to departmental office on Oct 22").

---

### 2.7 Route `RT-08`: Head of Department Dashboard (`/#/hod`)

#### Purpose & Goal
Provide departmental leadership with real-time statutory compliance intelligence, identify chronic absenteeism early, and manage departmental review queues.

#### Visual Layout & Structure
- **Department Header**:
  - Title: "Department Dashboard · Computer Science & Engineering".
  - Subtitle: "Autonomous Curriculum · Academic Year 2026–27 · Semester VI".
  - Quick Export CTA: "Generate Monthly Defaulter Report".
- **Department KPI Summary Bar**:
  - *Card 1 (Average Dept Attendance)*: Aggregate attendance across all divisions (e.g. `81.4%`).
  - *Card 2 (Statutory Defaulters)*: Count of students strictly `< 75.0%` in Amber/Crimson.
  - *Card 3 (Critical Defaulters)*: Count of students `< 65.0%` facing semester detention risk.
  - *Card 4 (Pending Approvals)*: Badge showing faculty correction requests awaiting HOD action.
- **Division Attendance Progress Matrix**:
  - Comparative cards for SE-A, SE-B, TE-A, TE-B, BE-A, BE-B.
  - Each card shows: Division Name, Class Teacher, Conducted Lectures, and a visual progress bar with an explicit marker line at `75.0%`.
- **Top Defaulter Risk Table**:
  - Top 10 lowest attendance students with Roll No, PRN, Name, Division, Attended/Total Sessions, Exact %, and "Send Warning SMS/Email" action.

---

### 2.8 Route `RT-09`: HOD Attendance Correction Approvals (`/#/hod/approvals`)

#### Purpose & Goal
Review and execute authoritative sign-offs on faculty correction requests, logging immutable audit trails for Maharashtra University regulatory inspections.

#### Visual Layout & Structure
- **Pending Requests Queue**:
  - Card-based or table-based layout.
  - Detailed card view: Faculty name & photo, Lecture date & period, Student PRN & name, Previous Mark vs Proposed Mark, Faculty justification note, Submission timestamp.
- **Review Actions**:
  - "Approve Correction": Prompts confirmation dialog with optional institutional endorsement note.
  - "Reject Request": Prompts dialog requiring mandatory explanation communicated back to faculty.
  - Multi-select batch approval toolbar for handling multiple student adjustments simultaneously.
- **Decision Audit History**:
  - Tab toggling to historical approved/rejected requests with timestamp and decision log.

---

### 2.9 Route `RT-10` & `RT-13`: Statutory Reports & Exports (`/#/hod/reports`, `/#/admin/reports`)

#### Purpose & Goal
Generate legally compliant, audit-ready attendance sheets, statutory monthly defaulter lists, and individual student transcripts for the Principal's office and University auditors.

#### Visual Layout & Structure
- **Report Configuration Surface**:
  - Report Type Segmented Selector:
    1. *Monthly Statutory Defaulter List* (Formatted as per Maharashtra University Act guidelines).
    2. *Cumulative Subject-Wise Attendance Sheet*.
    3. *Division Comprehensive Matrix*.
    4. *Individual Student Transcript*.
  - Parameter Selectors: Academic Year, Semester, Division (e.g. `TY-B`), Date Range (From – To), Threshold Filter (Defaults strictly to `75.0%`).
- **Interactive Data Preview Table**:
  - High-density tabular layout with sticky column headers and horizontal pan affordance.
  - Columns: Sr. No., Student PRN, Roll No, Full Name, Total Lectures Conducted, Lectures Attended, Percentage (with tabular numbers), Compliance Status (`Compliant` / `Deficient`).
  - Search bar to instantly locate specific students in the generated sheet.
- **Export Toolbar**:
  - "Download Official PDF": Generates printable PDF formatted with GCOE Kolhapur institutional letterhead, HOD signature block, and Principal stamp block.
  - "Export CSV / Excel": Generates clean spreadsheet export encoded with UTF-8 BOM for Microsoft Excel compatibility.

---

### 2.10 Route `RT-11`: Administrator Student Roster (`/#/admin`)

#### Purpose & Goal
Maintain the authoritative student directory, manage division and lab batch allocations, and execute bulk admissions data imports from college ERP exports.

#### Visual Layout & Structure
- **Student Directory Table**:
  - Global search by PRN, Roll No, Name, or Division.
  - Filters: Class/Division (All, SE-A, SE-B, TE-A, TE-B, BE-A, BE-B), Lab Batch (B1, B2, B3), Status (Active, Inactive, Archived).
  - Row Actions: Edit Student, Reassign Division/Batch, Change Status, View Individual Attendance Record.
- **Add Single Student Dialog**:
  - Modal form: Full Name, PRN (validated for uniqueness), Roll Number, Division, Lab Batch, Email, Phone Number.
- **Bulk CSV / Excel Import Modal**:
  - Drag-and-drop file upload zone supporting `.csv` and `.xlsx`.
  - Column Mapping Inspector: Maps incoming columns (PRN, Roll, Name, Division, Batch) to database attributes.
  - Pre-Import Validation Preview: Highlights missing divisions, duplicate PRNs, or malformed entries prior to database commit.
  - Results Summary: Displays "Added: X, Updated: Y, Skipped: Z" with error download link.

---

### 2.11 Route `RT-12`: Master Timetable Administration (`/#/admin/timetable`)

#### Purpose & Goal
Configure institutional recurring slot allocations, prevent room/faculty double-booking, and generate daily lecture session instances.

#### Visual Layout & Structure
- **Master Timetable Allocation Matrix**:
  - Multi-view selector: By Division, By Room, By Faculty Member.
  - Interactive calendar grid showing scheduled theory lectures and concurrent laboratory sessions.
- **Add Recurring Slot Modal**:
  - Fields: Day of Week, Period Slot (Period 1–8), Division, Lab Batch (optional), Subject Code, Assigned Faculty, Classroom/Lab Room.
  - Real-Time Collision Detector: Immediately validates if the selected faculty or room is already booked in that timeslot, displaying instant visual conflict callouts (`RULE-TIME-001`).
- **Session Generator Controls**:
  - "Generate Daily Sessions" dialog allowing administrators to instantiate calendar session instances for upcoming weeks or months.

---

### 2.12 Route `RT-14`: Compliance Audit Trail (`/#/admin/audit`)

#### Purpose & Goal
Provide administrators and university compliance inspectors with an immutable, cryptographically verifiable log of all system mutations and attendance alterations.

#### Visual Layout & Structure
- **Audit Table**:
  - Columns: Timestamp (Formatted in ISO and localized format with tabular numerals), Actor (Name, Email, Role pill), Action Type (e.g. `MARK_UPDATED`, `SESSION_CANCELLED`, `STUDENT_IMPORTED`), Target Entity, Summary Description, Inspect CTA.
  - Action Type Filter Pills: Filter by specific event categories.
- **Entity State Mutation Diff Inspector Modal**:
  - Side-by-side or unified visual diff.
  - Before State vs After State displayed with clear green background for added values and red background for removed values.
  - Metadata block: IP address, user agent, authorization token identifier.

---

### 2.13 Route `RT-02` & `RT-15`: Guard & Error Surfaces (`/#/access-denied`, `/*`)

#### Purpose & Goal
Provide clear, reassuring institutional boundaries and helpful recovery pathways when unauthorized access is attempted or an unknown route is requested.

#### Visual Layout & Structure
- **Centered Surface Card**:
  - Clear iconography: Sovereign Shield for Access Denied; Institutional Compass for 404 Not Found.
  - Title & Context: Clear explanation of RBAC boundary or missing URL.
  - Diagnostic Details: Displays the attempted path and current active role.
  - Primary Recovery Button: "Return to [User Role] Dashboard" in Electric Cyan / Sovereign Blue.
