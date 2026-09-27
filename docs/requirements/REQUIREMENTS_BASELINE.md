# Attendance Management System — Requirements Baseline

**Document ID:** REQ-BASE-001  
**Version:** 1.0 — Baseline Requirements Freeze Draft  
**Date:** September 27, 2026  
**Status:** Requirements Baseline (Pending Stakeholder Clarification on Open Register)  
**Target Environment:** College / Higher Education Institutional Deployment  

---

## Classification Taxonomy

Every statement, capability, and constraint in this document is explicitly labeled:

- `[CONFIRMED]` — Explicitly mandated and verified by college teaching staff / academic stakeholders.
- `[PROVISIONAL]` — Current working assumption or preference; active baseline but subject to formal ratification.
- `[PROPOSED]` — Professional technical or engineering recommendation by the development team.
- `[TBD / AMBIGUOUS]` — Critical operational or institutional parameter requiring explicit clarification.
- `[FUTURE]` — Explicitly deferred to post-initial deployment phases; excluded from the active scope.

---

## 1. Project Overview `[CONFIRMED]`

The **College Attendance Management System (AMS)** is a specialized academic web application designed for real institutional deployment. Its core purpose is to replace paper-based attendance registers and ad-hoc spreadsheets with a server-authoritative, auditable, and regulatory-compliant digital system.

### Core Objectives:
1. Enable teaching faculty to manually record classroom attendance quickly and accurately on their own devices.
2. Track delivered curriculum by capturing specific lecture topics/points covered in each conducted session.
3. Automatically compute subject-wise and semester-wise attendance against the mandatory **75% institutional threshold**.
4. Automatically notify deficient students through official college email addresses.
5. Generate official, publication-quality A4 printable attendance sheets and Microsoft Word (`.docx`) reports for departmental and administrative archives.

---

## 2. Stakeholders `[CONFIRMED]`

| Stakeholder Group | Representation | Primary Interest |
| :--- | :--- | :--- |
| **Teaching Faculty ("Sir")** | Professors, Assistant Professors, Lecturers | Fast attendance capture, syllabus progress tracking, timetable compliance, attendance editing. |
| **Department Heads (HOD)** | Academic Heads of Department | Departmental compliance monitoring, audit oversight, attendance correction approval, official reports. |
| **Academic Administration** | Registrar, Academic Cell, Principal | Statutory 75% compliance, official Word/A4 records, master student catalogs, exam eligibility. |
| **Students** | Enrolled Undergraduate / Postgraduate Students | Receiving automated notifications when attendance drops below 75%; transparency in topic delivery. |

---

## 3. System Roles & Access Control

### 3.1 Faculty / Sir `[CONFIRMED]`
The primary day-to-day operational user of the system.
- View personal timetable and assigned lectures.
- Record attendance manually for assigned lecture sessions.
- Enter delivered syllabus points/topics as free-text.
- View attendance summaries for assigned subjects and divisions.
- Initiate attendance corrections `[PROVISIONAL - Authorization policy TBD]`.

### 3.2 Head of Department (HOD) `[CONFIRMED]`
Administrative oversight within their academic department.
- View department-wide schedules, conducted lectures, and topic coverage.
- Monitor student attendance percentages across all departmental subjects.
- Review and export monthly and semester-wise A4/Word departmental reports.
- Review and approve/reject attendance correction requests `[PROVISIONAL - Authorization policy TBD]`.

### 3.3 System Administrator `[CONFIRMED]`
System-level configuration and operational maintenance.
- Maintain academic master catalogs (departments, academic years, semesters, divisions, subjects).
- Manage user accounts and role assignments `[PROVISIONAL]`.
- Execute or monitor student data imports `[CONFIRMED]`.
- Configure system-level parameters (email SMTP, threshold limits, term dates).

### 3.4 Students `[CONFIRMED - CURRENT REQUIREMENT]`
> **Explicit Mandate:** Students do **NOT** have user accounts or login access to the application.
- Students exist in the institutional database solely as records.
- Students interact with the system passively through automated **college email notifications**.
- Any student-facing portal or login capability is strictly `[FUTURE]`.

---

## 4. Functional Requirements

### 4.1 Attendance Capture `[CONFIRMED]`
- **Mode:** Attendance is taken **manually** by the faculty member conducting the lecture.
- **Device Support:** Faculty must be able to record attendance comfortably on desktop, laptop, tablet, or smartphone.
- **Excluded Technologies `[CONFIRMED REJECTED]`:**
  - QR codes
  - Student self-confirmation / student check-in
  - Biometric fingerprint or iris hardware
  - Facial recognition
  - GPS / geofencing
  - RFID / NFC cards
  - Bluetooth beacons
  - AI attendance detection
- **Input Design:** The interface must present an optimized, touch-friendly student roster for the lecture with rapid toggles.

### 4.2 Attendance Status Values `[PROVISIONAL / REQUIRES CONFIRMATION]`
- The system supports two primary states:
  - **Present (P)**
  - **Absent (A)**
- Default state upon opening an attendance roster: All marked Present by default, allowing faculty to toggle only Absentees `[PROPOSED]`.
- Extended statuses (`Late`, `Excused`, `On Duty`, `Medical`, `Official Leave`) are **NOT** included in the initial baseline until explicitly approved by the college `[TBD / AMBIGUOUS]`.

---

## 5. Attendance Workflow & Scheduling

### 5.1 Timetable & Schedule Allocation `[CONFIRMED]`
- Schedules/timetables are allocated upfront by faculty or department coordinators.
- The schedule acts as a formal planning structure defining: Subject, Class/Division, Faculty, Day of Week, Start Time, End Time, and Room/Lab.

### 5.2 Strict Timetable Association `[CONFIRMED DIRECTION]`
- Attendance recording must be linked directly to an expected scheduled lecture instance rather than being recorded as an arbitrary, unlinked event.
- **Recording Window Rules `[TBD / AMBIGUOUS - P0]`:**
  - Can faculty only take attendance during the scheduled time slot?
  - What grace period is permitted (e.g., within 2 hours, same day, or 24 hours)?
  - Can faculty record attendance for a past lecture retroactively without administrative approval?
  - *Current Working Baseline `[PROVISIONAL]`:* Faculty can record attendance on the day of the lecture; past-date submissions require administrative override.

---

## 6. Cancelled & Rescheduled Lectures

### 6.1 Cancelled Lectures `[CONFIRMED DIRECTION]`
- Cancelled lectures must **remain recorded** in the system with status `CANCELLED`.
- Cancelled lectures must **never be deleted** from the historical schedule.
- **Policy Rules `[TBD / AMBIGUOUS - P1]`:**
  - Who has authority to cancel a lecture (Faculty, HOD, Admin)?
  - Is a cancellation reason mandatory?
  - Calculation impact: Cancelled lectures are excluded from both numerator and denominator in student attendance percentage calculations `[PROPOSED]`.
  - Notification impact: Are students notified of lecture cancellations via email `[TBD]`?

### 6.2 Rescheduled Lectures `[CONFIRMED DIRECTION]`
- Rescheduled lectures must preserve historical scheduling data rather than overwriting original slots.
- The system records: Original scheduled date/time, New scheduled date/time, Rescheduling timestamp, Rescheduled by user, and Reason `[PROVISIONAL]`.
- Attendance is recorded against the newly scheduled instance, retaining a permanent reference to the original schedule slot.
- **Policy Rules `[TBD / AMBIGUOUS - P1]`:**
  - Who can reschedule (Faculty or only HOD/Admin)?
  - Are students notified of rescheduled lectures?

---

## 7. Lecture Information & Topic Tracking

### 7.1 Conducted Lecture Parameters `[CONFIRMED]`
Each conducted lecture record must capture:
- Subject
- Class / Division / Semester
- Conducting Faculty member
- Date of conduction
- Actual Start Time and End Time
- Delivered Topics / Points covered

### 7.2 Topic Entry Format `[PROVISIONAL]`
- Delivered topics are entered as **free-text** (bullet points or descriptive summary) by the faculty member.
- Rigid syllabus unit/topic dropdown hierarchies are explicitly avoided unless requested later.

---

## 8. Attendance Corrections & Auditability

### 8.1 Correction Support `[CONFIRMED]`
The system must support correcting mistaken attendance marks while guaranteeing institutional integrity.

### 8.2 Authorization Policy `[TBD / AMBIGUOUS - P0]`
Two models are currently under evaluation:
- **Model A (Faculty Self-Correction):** Faculty may directly edit attendance within a limited time window (e.g., 24 hours post-submission). Edits after the window require HOD approval.
- **Model B (HOD Approval Only):** Any correction post-submission requires formal review and approval by the HOD.
- *Current Working Baseline `[PROVISIONAL]`:* Architecture must support both workflows via a configurable permission flag.

### 8.3 Immutable Audit Trail `[CONFIRMED]`
Every correction must generate an immutable audit log capturing:
- Student ID & Name
- Lecture Session ID
- Original Status (e.g., Absent)
- Updated Status (e.g., Present)
- Modified By (User ID & Name)
- Modification Timestamp
- Justification / Reason for change
- Approval Status (Pending / Approved / Rejected)
- Approving Authority (User ID & Name, if applicable)
- The audit record must be append-only and cannot be overwritten or deleted.

---

## 9. Attendance Calculation Engine `[CONFIRMED]`

### 9.1 Required Metrics
1. **Subject-Wise Attendance Percentage:**
   $$\text{Subject Attendance \%} = \left( \frac{\text{Attended Conducted Lectures in Subject}}{\text{Total Conducted Lectures in Subject}} \right) \times 100$$
2. **Cumulative Semester Attendance Percentage:**
   $$\text{Semester Attendance \%} = \left( \frac{\text{Total Attended Lectures Across All Enrolled Subjects}}{\text{Total Conducted Lectures Across All Enrolled Subjects}} \right) \times 100$$

### 9.2 Statutory Threshold `[CONFIRMED]`
- Mandatory regulatory threshold is **75.00%**.
- A student whose calculated percentage is $< 75.00\%$ is flagged as **Deficient / At Risk**.

### 9.3 Scope of Calculation Rules `[CONFIRMED DIRECTION]`
- Denominator includes only **conducted** lectures.
- Cancelled lectures are excluded from both numerator and denominator.
- No unconfirmed special weighting for practicals, labs, or medical leaves is applied until explicitly mandated by the college.

---

## 10. Automated 75% Email Notifications

### 10.1 Email Channel `[CONFIRMED]`
- Students have official college email addresses (e.g., `@college.edu` or institutional domain).
- Warning notices must be transmitted directly to the student's institutional email address.

### 10.2 Notification Delivery Policy `[TBD / AMBIGUOUS - P1]`
- **Trigger Strategy `[TBD]`:**
  - *Option A (Real-time):* Immediately upon attendance submission if the student's percentage drops below 75%.
  - *Option B (Scheduled Batch - Recommended):* Periodic scheduled run (e.g., weekly on Friday evening or monthly) computing current percentages and dispatching notices.
- **Notification Throttle / Anti-Spam `[PROVISIONAL]`:**
  - Do not spam students on every missed lecture.
  - Implement a cooldown period (e.g., minimum 7 days between warning notices per subject) unless there is a significant status change.
- **Copying Stakeholders `[TBD]`:**
  - Should the Class Teacher, HOD, or Mentor receive a consolidated CC or digest?
- **Delivery Logging `[PROPOSED]`:**
  - Maintain a persistent `NotificationLog` table recording: Student, Trigger Date/Time, Subject, Calculated Percentage, Email Payload, SMTP Response Code, Delivery Status (Sent/Failed/Retrying).

---

## 11. Reporting & Institutional Output

### 11.1 Required Reports `[CONFIRMED]`
1. **Monthly Departmental Attendance Report:** Grid view of students vs dates/lectures for a specific month and subject/division.
2. **Semester Consolidated Attendance Report:** Comprehensive summary showing total lectures conducted, total attended, and percentage per subject for all enrolled students.
3. **Subject-Wise Deficiency Report (<75% Warning List):** Targeted roster of students failing the 75% requirement with shortfall lecture count.

### 11.2 Output Formats & Constraints `[CONFIRMED REQUIREMENT]`
- **A4 Print Optimization:** Layouts must be formatted with exact margins, headers, pagination, and orientation (Landscape for wide multi-day grids, Portrait for summary rosters) ready for physical A4 printing.
- **Microsoft Word (`.docx`) Integration:** Official reports must be exportable directly to native `.docx` format for offline administrative editing, inclusion in academic board dossiers, and accreditation filings.
- **PDF Generation `[PROVISIONAL / TBD]`:** Direct PDF generation alongside `.docx`.

### 11.3 Layout & Institutional Metadata `[TBD / AMBIGUOUS - P1]`
- Concrete college report templates are required to finalize:
  - Header structure (College Crest, Department Name, Academic Year, Term).
  - Column ordering (Roll Number, University PRN, Student Name, Lecture Counts, %).
  - Signature blocks (Subject Teacher Signature, Class Coordinator, HOD, Principal).

---

## 12. Student Data Integration

### 12.1 Existing Student Master `[CONFIRMED]`
- The college already maintains an official student list/database.
- Faculty will **not** manually create student profiles one by one.

### 12.2 Integration Mechanism `[TBD / AMBIGUOUS - P0]`
- Is the source data provided as:
  - Excel (`.xlsx`) or CSV files?
  - Direct connection to an existing SQL database?
  - Academic ERP / Student Information System (SIS) API?
  - Institutional portal export?
- *Current Working Baseline `[PROVISIONAL]`:* Structured **Excel / CSV batch import engine** with strict column mapping and validation.

### 12.3 Lifecycle Operations `[TBD / AMBIGUOUS - P1]`
- How are late student admissions handled?
- How are students transferring divisions or leaving the college marked?
- How is academic year / semester progression (rollover) executed?
- Authority: The external college master remains the primary source of truth for student identity.

---

## 13. Authentication & Account Management

### 13.1 Working Approach `[PROVISIONAL / TBD - P1]`
- Standard secure username/email + strong password authentication.
- Password hashing utilizing PBKDF2 or Argon2.

### 13.2 Institutional Auth Integration `[TBD / AMBIGUOUS - P1]`
- Does the college utilize Microsoft 365 / Google Workspace / LDAP / Active Directory?
- **Architectural Requirement `[PROPOSED]`:** Authentication layer must be decoupled so that institutional Single Sign-On (SSO / OAuth2 / SAML) can be plugged in later without modifying core domain models.

---

## 14. Non-Functional Requirements (NFRs)

| NFR ID | Category | Requirement Specification | Status |
| :--- | :--- | :--- | :--- |
| **NFR-01** | **Server Authority** | All calculations, threshold checks, validations, permissions, and timestamps are strictly enforced on the server. | `[CONFIRMED]` |
| **NFR-02** | **Data Integrity** | Strict database referential integrity; cascading rules; composite unique keys on `(lecture_id, student_id)`. | `[CONFIRMED]` |
| **NFR-03** | **Auditability** | Attendance modifications and cancellations must be append-only with immutable historical records. | `[CONFIRMED]` |
| **NFR-04** | **Performance** | Loading a class attendance roster (60-80 students) must render in $< 500\text{ ms}$; submission in $< 1\text{ s}$. | `[PROPOSED]` |
| **NFR-05** | **Availability** | System must be operational during all academic lecture hours (8:00 AM - 6:00 PM). | `[PROPOSED]` |
| **NFR-06** | **Portability** | System must not be tightly coupled to Hostinger; should run on any Linux VPS or standard container environment. | `[CONFIRMED DIRECTION]` |
| **NFR-07** | **Security** | OWASP Top 10 compliance: CSRF protection, SQL injection prevention, XSS escaping, secure cookies. | `[CONFIRMED]` |

---

## 15. Platform & Multi-Device Strategy

### 15.1 Target Form Factors `[CONFIRMED]`
- Faculty and administrators will access the system from:
  - Desktop / Workstations (Office / Staff room)
  - Laptops
  - Tablets (iPad / Android tablets in classrooms)
  - Smartphones (Mobile browsers in classrooms)

### 15.2 Delivery Strategy `[PROPOSED DIRECTION]`
- **Responsive Web Application with Progressive Web App (PWA) capabilities.**
- Single responsive codebase adapting smoothly across screen sizes.
- Native mobile applications (Android / iOS) are explicitly deferred to `[FUTURE]`.

---

## 16. Offline Operation & Classroom Connectivity

### 16.1 Reality of Classroom WiFi `[PROVISIONAL / PROPOSED]`
- College classrooms often suffer from spotty or intermittent WiFi/cellular data.
- Faculty need reassurance that submitting attendance will not fail abruptly if a network blip occurs.

### 16.2 Technical Scope & Constraints `[PROPOSED]`
- **What Can Be Cached:** Read-only class rosters and current day's scheduled lectures.
- **Queueing Attendance Submissions:** If the network drops while marking attendance, the client queues the marked payload in local browser storage (`IndexedDB`) with an explicit visual indicator ("Queued Offline — Pending Sync").
- **Conflict & Authority Rules `[CRITICAL]`:**
  - The server remains the sole authority.
  - Offline submissions must include the exact client capture timestamp and the authenticated faculty session token.
  - The server verifies that the lecture session is still open and unfinalized before accepting backfilled records.
  - Any conflict or rejection must be prominently reported back to faculty.
  - *Note:* Do not claim "full offline mode" until server conflict protocols are confirmed.

---

## 17. Hostinger Deployment & Infrastructure Constraints

### 17.1 Subscription Context `[CONFIRMED]`
- The college maintains an active Hostinger subscription where the application must be deployed.

### 17.2 Technical Unknowns `[TBD / AMBIGUOUS - P0]`
The exact Hostinger plan must be confirmed:
- Is it a **Hostinger VPS** (e.g., KVM 1, 2, 4 with full root access, Docker, and systemd)?
- Or is it a **Hostinger Shared / Cloud Web Hosting** plan (managed cPanel/hPanel, limited background daemons, shared resources)?

### 17.3 Infrastructure Requirements `[PROPOSED]`
- If VPS: Standard Linux (Ubuntu LTS), Nginx reverse proxy, PostgreSQL 15+, Gunicorn application server, systemd services.
- If Shared Hosting: Significant constraints on Python/PostgreSQL versions, background workers, and ports.

---

## 18. Ambiguity & Clarification Register

| ID | Clarification Item | Why It Matters | Priority | Current Working Assumption | Owner |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **AMB-01** | **Exact Hostinger Plan** | Determines whether Docker, PostgreSQL, and background daemons can run freely or require shared-host workarounds. | **P0** | Assumed VPS with root access; must confirm if it is Cloud/Shared. | College Admin / Sir |
| **AMB-02** | **Student Data Import Source** | Dictates parser requirements: Excel/CSV vs direct database/API connection. | **P0** | Assumed standard structured Excel / CSV import. | College Admin / Sir |
| **AMB-03** | **Attendance Marking Window** | Determines timetable enforcement logic (can faculty take attendance anytime or only during/near class?). | **P0** | Assumed permitted on the scheduled day; retroactive marking requires override. | Teaching Staff |
| **AMB-04** | **Correction Authorization Policy** | Dictates whether faculty edit directly (Model A) or must route through HOD approval (Model B). | **P0** | Support both via configurable permission flag; default to Model A with 24h window. | HOD / Staff |
| **AMB-05** | **Official Report Samples** | Layout, columns, official branding, and signatures needed for A4 printable and Word reports. | **P1** | Request 1 sample monthly report and 1 sample semester report. | Teaching Staff / HOD |
| **AMB-06** | **College SMTP Details** | Host, port, credentials, and hourly sending limits for dispatching 75% warning emails. | **P1** | Standard college mail relay or Google Workspace / M365 SMTP relay. | College IT |
| **AMB-07** | **75% Notification Frequency** | Prevents spamming students while maintaining institutional compliance. | **P1** | Weekly batch digest or event-driven with 7-day cooldown per student/subject. | Teaching Staff / HOD |
| **AMB-08** | **Cancelled Lecture Policy** | Whether reasons are mandatory, who authorizes cancellation, and if students get notified. | **P1** | Faculty/HOD can cancel with mandatory text reason; excluded from 75% denominator. | Teaching Staff |
| **AMB-09** | **Authentication System** | Whether internal credentials or college SSO (Google/M365/LDAP) is used. | **P1** | Internal username/password baseline; auth service kept decoupled. | College IT |
| **AMB-10** | **Attendance Status Values** | Confirm whether Present/Absent is truly sufficient or if "On Duty" / "Medical" is needed. | **P2** | Present / Absent only. | Teaching Staff |

---

## 19. Decisions Already Settled (Do Not Reopen)

| Settled Decision | Categorization | Established Rationale |
| :--- | :--- | :--- |
| Attendance is recorded manually by Faculty / Sir | `[CONFIRMED]` | Rejected all biometric, QR, GPS, and student self-check-in schemes. |
| Students do not have application user accounts | `[CONFIRMED]` | Eliminates student portal attack surface and unnecessary complexity. |
| Supported core roles: Faculty, HOD, System Admin | `[CONFIRMED]` | Matches institutional hierarchy and governance. |
| Deployment target: College Hostinger subscription | `[CONFIRMED]` | Client infrastructure constraint. |
| Cancelled lectures remain recorded (never deleted) | `[CONFIRMED DIRECTION]` | Preserves historical auditability and timetable tracking. |
| Rescheduled lectures preserve original schedule link | `[CONFIRMED DIRECTION]` | Prevents unlogged schedule alterations. |
| Student data sourced from existing college lists | `[CONFIRMED]` | Eliminates error-prone manual student data re-entry. |
| College email used for <75% warnings | `[CONFIRMED]` | Official institutional communication channel. |
| Statutory threshold fixed at 75% | `[CONFIRMED]` | College / University regulatory requirement. |
| Official reports must support A4 print & Word DOCX | `[CONFIRMED]` | Essential for departmental archives and academic dossiers. |
| Architecture is server-authoritative | `[CONFIRMED]` | Client can never independently compute official records or bypass rules. |

---

## 20. Preliminary Conceptual Domain Model `[PROPOSED]`

```text
┌─────────────────┐       ┌─────────────────┐       ┌─────────────────┐
│   Department    │──────<│     Program     │──────<│  Semester/Term  │
└─────────────────┘       └─────────────────┘       └─────────────────┘
         │                                                   │
         │                                                   │
┌─────────────────┐       ┌─────────────────┐       ┌─────────────────┐
│  FacultyUser    │       │     Subject     │       │ Class/Division  │
└─────────────────┘       └─────────────────┘       └─────────────────┘
         │                         │                         │
         │         ┌───────────────┴───────────────┐         │
         │         │                               │         │
         └─────────┼───────────────┐               │         │
                   ▼               ▼               ▼         │
         ┌──────────────────┐    ┌──────────────────┐        │
         │  FacultySubject  │    │  ScheduleSlot    │<───────┘
         │   Allocation     │    │ (Planned Timetable)
         └──────────────────┘    └──────────────────┘
                                           │
                                           ▼
                                 ┌──────────────────┐
                                 │  LectureSession  │
                                 │(Conducted/Cancel)│
                                 │+ Delivered Topics│
                                 └──────────────────┘
                                           │
                       ┌───────────────────┴───────────────────┐
                       ▼                                       ▼
             ┌──────────────────┐                    ┌──────────────────┐
             │ AttendanceRecord │                    │ AttendanceAudit  │
             │(Present/Absent)  │                    │ Log & Correction │
             └──────────────────┘                    └──────────────────┘
                       ▲
                       │
             ┌──────────────────┐       ┌──────────────────┐
             │     Student      │<─────>│  Enrollment /    │
             │ (Profile & Email)│       │ Division Roster  │
             └──────────────────┘       └──────────────────┘
```

---

## 21. Future Capabilities `[FUTURE - OUT OF SCOPE]`

The following capabilities are recognized as potential future enhancements but are strictly excluded from the current baseline:
1. Student-facing self-service portal or mobile application.
2. Parent / Guardian notification portal or SMS gateway integration.
3. Automated barcode / ID-card scanning.
4. Biometric or facial verification integrations.
5. Elective subject cross-departmental bidding portals.
6. Real-time GPS location validation.

---

## 22. Requirements-to-Architecture Traceability Matrix

| Req ID | Requirement Summary | Status | Architecture Impact | Database Impact | Backend Impact | Frontend Impact | Open Question / Dependency |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| **TR-01** | Manual Faculty Attendance Capture | `[CONFIRMED]` | Web-first API client | `AttendanceRecord` table with `(lecture_id, student_id)` unique index | Batch attendance submission endpoint | Rapid toggle roster UI with bulk "All Present" action | Touch responsiveness on mobile/tablet |
| **TR-02** | No Student Accounts | `[CONFIRMED]` | Zero auth/session overhead for students | No user credentials on `Student` table | No student login endpoints | No student portal screens | N/A |
| **TR-03** | Upfront Timetable Scheduling | `[CONFIRMED]` | Schedule-driven session generator | `ScheduleSlot` entity linked to Subject, Faculty, Division | Timetable CRUD & validation logic | Visual timetable grid & daily class picker | Grace period / marking window rules |
| **TR-04** | Cancelled Lectures Preserved | `[CONFIRMED DIRECTION]` | Soft-state lifecycle | `status` enum on `LectureSession` (`SCHEDULED`, `CONDUCTED`, `CANCELLED`) | Cancellation service with mandatory reason | Visual strike-through / cancelled badge | Who has authority to cancel |
| **TR-05** | Rescheduled Lectures Tracked | `[CONFIRMED DIRECTION]` | Relational lineage | `rescheduled_from_id` foreign key on `LectureSession` | Reschedule workflow preserving original slot | Reschedule dialog with date/time pickers | Notification to students on reschedule |
| **TR-06** | Free-text Topic Coverage | `[CONFIRMED]` | Simple payload attribute | `topics_covered` text column on `LectureSession` | Mandatory topic validation on session completion | Multi-line text field in attendance screen | Character limits / formatting |
| **TR-07** | 75% Calculation Engine | `[CONFIRMED]` | Server-authoritative domain service | Aggregate queries over `AttendanceRecord` & `LectureSession` | Real-time calculation endpoint & background batch aggregator | Color-coded status badge ($<75\%$ in Red) | Inclusion rules for edge-case sessions |
| **TR-08** | College Email Warnings | `[CONFIRMED]` | Outbox pattern with background worker | `NotificationLog` table with SMTP response codes | SMTP client with exponential backoff & rate limiting | None (internal background worker) | SMTP host credentials & sending limits |
| **TR-09** | A4 Print & Word DOCX Reports | `[CONFIRMED]` | Server-side document generation pipeline | Read-only reporting view queries | `python-docx` and HTML-to-PDF / ReportLab engines | Download trigger buttons & report parameter filters | College report layout samples |
| **TR-10** | Immutable Audit Trail | `[CONFIRMED]` | Append-only event store | `AttendanceAuditLog` table with old/new values & author | Audit recording interceptor / middleware | View-only audit history log for HOD/Admin | Model A vs Model B approval workflow |
| **TR-11** | Existing Student Master Import | `[CONFIRMED]` | Ingestion engine with validation pipeline | Bulk insertion into `Student` & `Enrollment` tables | Multi-part file upload with schema validation & error report | Drag-and-drop CSV/Excel uploader | Exact CSV/Excel columns from college |
| **TR-12** | Deployable on Hostinger | `[CONFIRMED]` | Containerized / portable modular monolith | PostgreSQL instance (local or managed) | Lightweight WSGI/ASGI service | Static asset bundle served via Nginx | Hostinger VPS vs Shared plan details |
