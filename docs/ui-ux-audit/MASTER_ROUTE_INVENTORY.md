# Master Route & Viewport Inventory
## College Attendance Management System (AMS) — GCOE Kolhapur

**Audit Date**: October 24, 2026  
**Auditor**: Antigravity UI/UX Autonomous Specialist  
**Design Direction**: Academic Sovereign  
**Base Architecture**: Vite + React 18 SPA + HashRouter (`/#/...`) + Django 5.2 REST Framework backend  

---

## 1. Executive Route Summary

The Attendance Management System application consists of **15 distinct routes** segmented into 4 privilege domains: Public/Authentication, Teaching Faculty, Head of Department (HOD), and Institutional Administration, along with comprehensive error and guard boundaries.

| Route Index | Hash Route Path | Primary Component File | Permitted Roles | Layout Shell | Responsive Layout Support |
|:---:|:---|:---|:---:|:---:|:---:|
| **RT-01** | `/#/login` | `frontend/src/pages/auth/Login.tsx` | Public / All | Split Screen Hero | Desktop, Tablet, Mobile |
| **RT-02** | `/#/access-denied` | `frontend/src/pages/shared/AccessDenied.tsx` | All Authenticated | Centered Guard Surface | Desktop, Tablet, Mobile |
| **RT-03** | `/#/faculty` | `frontend/src/pages/faculty/Today.tsx` | `FACULTY` | Faculty AppLayout | Desktop, Tablet, Mobile (BottomNav) |
| **RT-04** | `/#/faculty/timetable` | `frontend/src/pages/faculty/Timetable.tsx` | `FACULTY` | Faculty AppLayout | Desktop, Tablet, Mobile (BottomNav) |
| **RT-05** | `/#/faculty/history` | `frontend/src/pages/faculty/History.tsx` | `FACULTY` | Faculty AppLayout | Desktop, Tablet, Mobile (BottomNav) |
| **RT-06** | `/#/faculty/corrections` | `frontend/src/pages/faculty/Corrections.tsx` | `FACULTY` | Faculty AppLayout | Desktop, Tablet, Mobile (BottomNav) |
| **RT-07** | `/#/faculty/session/:id` | `frontend/src/pages/faculty/MarkAttendance.tsx` | `FACULTY` | Roll-Call Focused Shell | Desktop, Tablet, Mobile (Optimized Touch) |
| **RT-08** | `/#/hod` | `frontend/src/pages/hod/Dashboard.tsx` | `HOD` | Departmental AppLayout | Desktop, Tablet, Mobile (Drawer) |
| **RT-09** | `/#/hod/approvals` | `frontend/src/pages/hod/Approvals.tsx` | `HOD` | Departmental AppLayout | Desktop, Tablet, Mobile (Drawer) |
| **RT-10** | `/#/hod/reports` | `frontend/src/pages/shared/Reports.tsx` | `HOD`, `ADMIN` | Shared Report Shell | Desktop, Tablet, Mobile (Drawer) |
| **RT-11** | `/#/admin` | `frontend/src/pages/admin/Students.tsx` | `ADMIN` | Administrative AppLayout | Desktop, Tablet, Mobile (Drawer) |
| **RT-12** | `/#/admin/timetable` | `frontend/src/pages/admin/TimetableSetup.tsx` | `ADMIN` | Administrative AppLayout | Desktop, Tablet, Mobile (Drawer) |
| **RT-13** | `/#/admin/reports` | `frontend/src/pages/shared/Reports.tsx` | `ADMIN`, `HOD` | Shared Report Shell | Desktop, Tablet, Mobile (Drawer) |
| **RT-14** | `/#/admin/audit` | `frontend/src/pages/admin/AuditLog.tsx` | `ADMIN` | Administrative AppLayout | Desktop, Tablet, Mobile (Drawer) |
| **RT-15** | `/*` (Wildcard Fallback) | `frontend/src/pages/shared/NotFound.tsx` | Public / All | Centered Error Surface | Desktop, Tablet, Mobile |

---

## 2. Exhaustive Route Specifications

### 2.1 Route `RT-01`: Institutional Staff Sign In (`/#/login`)
- **Component**: [`frontend/src/pages/auth/Login.tsx`](file:///c:/Users/DELL/Downloads/Projects/Attendance/attendance_management_system/frontend/src/pages/auth/Login.tsx)
- **Privilege**: Public (Redirects to role landing page if already signed in).
- **Core State Machine**:
  1. `step === 'email'`: User inputs college email. In development/demo mode, a testing role dropdown facilitates synthetic profile testing.
  2. `step === 'otp'`: 6-digit cryptographic PIN entry boxes with automatic auto-focus forwarding, paste parsing, 10-minute expiry countdown, and lock-out guards.
  3. `step === 'done'`: Post-verification transition displaying authenticated user welcome, primary role continue CTA, and secondary preview role switchers.
- **Key Interactivity**:
  - `sendCode(e)`: Calls backend REST endpoint `/api/v1/auth/otp/request/`.
  - `verify(e)`: Calls backend REST endpoint `/api/v1/auth/otp/verify/`, setting the HttpOnly cookie `ams_token` and storing user info in `ams.auth.user`.
- **Layout Model**: Two-column layout on Desktop (`lg:flex-row`). Left panel is institutional navy branding; right panel houses the interactive sign-in card. Vertically stacked on mobile.

---

### 2.2 Route `RT-02`: Access Restricted / Role Mismatch Guard (`/#/access-denied`)
- **Component**: [`frontend/src/pages/shared/AccessDenied.tsx`](file:///c:/Users/DELL/Downloads/Projects/Attendance/attendance_management_system/frontend/src/pages/shared/AccessDenied.tsx)
- **Privilege**: Authenticated users who attempt to enter an unauthorized role scope.
- **Visual Design**: Shield alert emblem in warning amber/red, explicit explanation of institutional RBAC boundary, current active role tag, and quick redirect button to their permitted dashboard.

---

### 2.3 Route `RT-03`: Faculty Today’s Schedule & Sessions (`/#/faculty`)
- **Component**: [`frontend/src/pages/faculty/Today.tsx`](file:///c:/Users/DELL/Downloads/Projects/Attendance/attendance_management_system/frontend/src/pages/faculty/Today.tsx)
- **Privilege**: `FACULTY` (Enforced by `<RequireRole role="faculty">`).
- **Core Sections**:
  1. **Faculty App Bar (Mobile)**: Navy header with college emblem, department title, notification bell, and account avatar.
  2. **Page Header**: Date display, academic semester badge, and personalized welcome greeting with time-of-day greeting.
  3. **Operational KPI Summary Cards**:
     - Today's Lectures (Scheduled vs Cancelled count)
     - Pending Attendance (Requiring faculty submission)
     - Finalized & Synced (Conducted sessions locked to server)
     - Incomplete Roster (Sessions with unrecorded students)
  4. **Featured Spotlight Lecture Card**: Highlighting the immediate or next active lecture with subject code, division, room, enrolled count, and primary "Mark Attendance" CTA.
  5. **Daily Schedule Grid**: Cards for all assigned periods with period time chips, batch isolation tags, room indicators, and offline sync pills.
  6. **Lecture Cancellation Dialog**: Reason-mandated cancellation dialog.

---

### 2.4 Route `RT-04`: Faculty Weekly Timetable (`/#/faculty/timetable`)
- **Component**: [`frontend/src/pages/faculty/Timetable.tsx`](file:///c:/Users/DELL/Downloads/Projects/Attendance/attendance_management_system/frontend/src/pages/faculty/Timetable.tsx)
- **Privilege**: `FACULTY`.
- **Core Sections**:
  1. **Weekly Grid Matrix**: Monday through Saturday view, periods 1 through 8.
  2. **Class & Room Pills**: Clear division labels (TY-A, TY-B, BT-A) with room allocation tags.
  3. **Batch Sub-allocations**: Explicit tagging for Lab Batches (B1, B2, B3).
  4. **Day Filter Tabs**: Segmented day picker for mobile viewports where horizontal table scrolling is constrained.

---

### 2.5 Route `RT-05`: Faculty Historical Lectures & Marks (`/#/faculty/history`)
- **Component**: [`frontend/src/pages/faculty/History.tsx`](file:///c:/Users/DELL/Downloads/Projects/Attendance/attendance_management_system/frontend/src/pages/faculty/History.tsx)
- **Privilege**: `FACULTY`.
- **Core Sections**:
  1. **Historical Filter Bar**: Date range selector, division filter, and record status toggle (`finalized`, `draft`, `incomplete`).
  2. **Session Records Table**: Date, period, subject, class/division, present/absent count, percentage attendance, and synchronization status.
  3. **Direct Correction Action**: Trigger for 24-hour self-correction window or HOD approval request.

---

### 2.6 Route `RT-06`: Faculty Attendance Corrections (`/#/faculty/corrections`)
- **Component**: [`frontend/src/pages/faculty/Corrections.tsx`](file:///c:/Users/DELL/Downloads/Projects/Attendance/attendance_management_system/frontend/src/pages/faculty/Corrections.tsx)
- **Privilege**: `FACULTY`.
- **Core Sections**:
  1. **Self-Correction (Within 24 Hours)**: Overview of instant marks modified within the statutory 24-hour window.
  2. **HOD Approval Requests (After 24 Hours)**: Table of pending, approved, and rejected correction requests with administrative notes and timestamps.
  3. **Request Correction Dialog**: Comprehensive modal requiring Session ID, Student PRN, new mark (Present/Absent), and mandatory institutional justification.

---

### 2.7 Route `RT-07`: Faculty Daily Roster Roll Call (`/#/faculty/session/:id`)
- **Component**: [`frontend/src/pages/faculty/MarkAttendance.tsx`](file:///c:/Users/DELL/Downloads/Projects/Attendance/attendance_management_system/frontend/src/pages/faculty/MarkAttendance.tsx)
- **Privilege**: `FACULTY`.
- **Core Sections**:
  1. **Sticky Session Header**: Subject title, division, lab batch, period timing, and live offline synchronization badge.
  2. **Attendance Entry Mode Switcher**:
     - *Mode 1 (All Present by Default)*: Faculty selectively marks absentees. High-speed recording for standard lecture sizes (60+ students).
     - *Mode 2 (All Absent by Default)*: Strict verification mode where only attending students are checked.
  3. **Quick Action Controls**: "Mark All Present", "Mark All Absent", "Clear All", Search by Roll/PRN/Name.
  4. **Student Roster List / Grid**: Roll number, student PRN, full student name, lab batch badge, previous 30-day attendance percentage pill, and large touch-friendly Present/Absent toggle buttons.
  5. **Session Topic Input**: Required lecture topic and syllabus unit covered for regulatory compliance.
  6. **Review & Finalize Submission Modal**: Breakdown of Present vs Absent counts, warning for any remaining unrecorded students, and final commit button triggering durable IndexedDB save and background DRF sync.

---

### 2.8 Route `RT-08`: Head of Department Dashboard (`/#/hod`)
- **Component**: [`frontend/src/pages/hod/Dashboard.tsx`](file:///c:/Users/DELL/Downloads/Projects/Attendance/attendance_management_system/frontend/src/pages/hod/Dashboard.tsx)
- **Privilege**: `HOD`.
- **Core Sections**:
  1. **Department Health KPI Cards**: Overall department attendance percentage, total active divisions, total deficient students (< 75.0%), and pending correction requests requiring sign-off.
  2. **Class & Division Attendance Breakdown**: Comparative progress bars and percentage metrics for SE-A, SE-B, TE-A, TE-B, BE-A, BE-B.
  3. **Defaulter Risk Register**: List of critically deficient students (< 65% and 65%–74.9%) with contact options and alert status.

---

### 2.9 Route `RT-09`: HOD Attendance Correction Approvals (`/#/hod/approvals`)
- **Component**: [`frontend/src/pages/hod/Approvals.tsx`](file:///c:/Users/DELL/Downloads/Projects/Attendance/attendance_management_system/frontend/src/pages/hod/Approvals.tsx)
- **Privilege**: `HOD`.
- **Core Sections**:
  1. **Pending Approvals Queue**: Cards/table showing faculty name, lecture timestamp, student name & PRN, previous mark, requested mark, and faculty's submitted justification.
  2. **Single & Bulk Review Action**: Approve or reject with mandatory HOD decision note.
  3. **Historical Approvals Audit**: Read-only log of previously decided corrections with timestamp and auditor signatures.

---

### 2.10 Route `RT-10` & `RT-13`: Statutory Reports & Exports (`/#/hod/reports`, `/#/admin/reports`)
- **Component**: [`frontend/src/pages/shared/Reports.tsx`](file:///c:/Users/DELL/Downloads/Projects/Attendance/attendance_management_system/frontend/src/pages/shared/Reports.tsx)
- **Privilege**: `HOD`, `ADMIN`.
- **Core Sections**:
  1. **Report Type Selector**:
     - *Monthly Statutory Defaulter List* (Maharashtra University Act format)
     - *Cumulative Subject-Wise Attendance Sheet*
     - *Division-Wise Summary Sheet*
     - *Student Individual Transcript*
  2. **Date Range & Filter Bar**: Academic semester, division, subject, and percentage threshold slider (defaults strictly to 75.0%).
  3. **Data Preview Table**: Tabular preview showing student roll, PRN, name, conducted sessions, attended sessions, and exact calculated percentage.
  4. **Export Engine**:
     - Direct CSV Download with standard UTF-8 BOM encoding.
     - Formatted PDF Export with official GCOE Kolhapur institutional letterhead.

---

### 2.11 Route `RT-11`: Administrator Student Roster (`/#/admin`)
- **Component**: [`frontend/src/pages/admin/Students.tsx`](file:///c:/Users/DELL/Downloads/Projects/Attendance/attendance_management_system/frontend/src/pages/admin/Students.tsx)
- **Privilege**: `ADMIN`.
- **Core Sections**:
  1. **Student Directory Table**: Searchable, sortable list of students with PRN, Roll No, Full Name, Class/Division, Batch, and Status (`Active`, `Inactive`, `Archived`).
  2. **Add Individual Student Dialog**: Form for enrolling a new student with division assignment.
  3. **Bulk CSV Import Modal**: File upload zone supporting `.csv` and `.xlsx`, pre-import column mapping validation, division existence verification, and real-time error summary for malformed rows.

---

### 2.12 Route `RT-12`: Master Timetable Administration (`/#/admin/timetable`)
- **Component**: [`frontend/src/pages/admin/TimetableSetup.tsx`](file:///c:/Users/DELL/Downloads/Projects/Attendance/attendance_management_system/frontend/src/pages/admin/TimetableSetup.tsx)
- **Privilege**: `ADMIN`.
- **Core Sections**:
  1. **Master Timetable Allocation Matrix**: Room, faculty, and division slot viewer across all days and periods.
  2. **Add Recurring Slot Modal**: Form validating against faculty, room, and division timeslot collisions (`RULE-TIME-001`).
  3. **Session Generator Trigger**: Action to instantiate daily `LectureSession` records from active timetable slots for upcoming calendar dates.

---

### 2.13 Route `RT-14`: Compliance Audit Trail (`/#/admin/audit`)
- **Component**: [`frontend/src/pages/admin/AuditLog.tsx`](file:///c:/Users/DELL/Downloads/Projects/Attendance/attendance_management_system/frontend/src/pages/admin/AuditLog.tsx)
- **Privilege**: `ADMIN`.
- **Core Sections**:
  1. **Immutable Security Audit Log Table**: Timestamp, actor identity, role, action, target entity, before value, and after value.
  2. **Security & Event Filters**: Filter by actor, role, action type (e.g., `MARK_UPDATED`, `CORRECTION_APPROVED`, `SESSION_CANCELLED`, `STUDENT_IMPORTED`).
  3. **Audit Event Detail Modal**: Deep diff viewer showcasing full JSON representation of entity state mutations.

---

### 2.14 Route `RT-15`: 404 Not Found Fallback (`/*`)
- **Component**: [`frontend/src/pages/shared/NotFound.tsx`](file:///c:/Users/DELL/Downloads/Projects/Attendance/attendance_management_system/frontend/src/pages/shared/NotFound.tsx)
- **Privilege**: Public / All.
- **Visual Design**: Institutional compass graphic, missing route diagnostic path, and recovery CTA directing the user back to their active authenticated home route.
