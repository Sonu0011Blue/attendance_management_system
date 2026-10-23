# AMS Complete UML & Visual Diagrams Specification

**System:** College Attendance Management System (AMS)
**Institution:** Government College of Engineering, Kolhapur (GCOE Kolhapur)
**Version:** 1.0.0
**Status:** `Verified against Codebase`
**Date:** October 2026

---

## Diagram Index

1. [System Context Diagram](#1-system-context-diagram)
2. [UML Use Case Diagram](#2-uml-use-case-diagram)
3. [UML Class & Domain Model](#3-uml-class--domain-model)
4. [Entity-Relationship Diagram (ERD)](#4-entity-relationship-diagram-erd)
5. [UML Component Diagram](#5-uml-component-diagram)
6. [UML Sequence Diagram: Passwordless Authentication](#6-uml-sequence-diagram-passwordless-authentication)
7. [UML Sequence Diagram: Classroom Attendance Marking & Submission](#7-uml-sequence-diagram-classroom-attendance-marking--submission)
8. [UML Sequence Diagram: 24h Hybrid Correction & Approval Flow](#8-uml-sequence-diagram-24h-hybrid-correction--approval-flow)
9. [UML Activity Diagram: Faculty Attendance Cockpit](#9-uml-activity-diagram-faculty-attendance-cockpit)
10. [UML State Machine Diagram: Lecture Session & Attendance Lifecycle](#10-uml-state-machine-diagram-lecture-session--attendance-lifecycle)
11. [Deployment Diagram: Local Verified & Proposed Staging Topologies](#11-deployment-diagram-local-verified--proposed-staging-topologies)
12. [Data-Flow Diagram (DFD): Trust Boundaries & Sensitive Flows](#12-data-flow-diagram-dfd-trust-boundaries--sensitive-flows)

---

## 1. System Context Diagram

```mermaid
flowchart TB
    subgraph Users ["Institutional Users"]
        Fac["Teaching Faculty<br/>(Marks Attendance & Self-Corrects)"]
        HOD["Head of Department<br/>(Oversight & Approvals)"]
        Admin["System Administrator<br/>(Roster Setup & Timetables)"]
        Student["Students<br/>(Viewing Attendance Compliance)"]
    end

    subgraph AMS ["College Attendance Management System (AMS)"]
        Core["AMS Core Platform<br/>React 18 SPA + Django 5.2 Monolith"]
    end

    subgraph External ["External Services & Systems"]
        SMTP["Transactional Email Gateway<br/>(Resend / Institutional SMTP Relay)"]
        Exam["University Exam Portal<br/>(Statutory Defaulter Records)"]
        CollegeNetwork["Campus IT Network<br/>(DNS & Staging Host)"]
    end

    Fac -->|Take attendance, log topics| Core
    HOD -->|Review defaulters, approve requests| Core
    Admin -->|Import CSVs, configure slots| Core
    Student -.->|Inspect percentage badges| Core

    Core -->|Deliver 6-digit OTPs| SMTP
    Core -->|Export statutory CSV/PDF| Exam
    Core -.->|Pending DNS delegation| CollegeNetwork
```

---

## 2. UML Use Case Diagram

```mermaid
flowchart LR
    subgraph Actors
        Fac["Faculty"]
        HOD["Head of Department"]
        Admin["Administrator"]
    end

    subgraph AuthCases ["Authentication"]
        UC_OTP["Request & Verify 6-digit Email OTP"]
        UC_Logout["Terminate Session & Revoke Cookie"]
    end

    subgraph FacultyCases ["Faculty Operations"]
        UC_ViewToday["View Today's Lectures"]
        UC_MarkAtt["Mark Classroom Attendance (Mode 1 / Mode 2)"]
        UC_Draft["Save Offline Draft to IndexedDB"]
        UC_Topic["Log Syllabus Conduction Topic"]
        UC_Resched["Reschedule Lecture with Justification"]
        UC_SelfCorr["Self-Correct Attendance (< 24 Hours)"]
    end

    subgraph HODCases ["Department Oversight"]
        UC_DeptDash["View Aggregate Department Compliance"]
        UC_Defaulters["Inspect <75% Defaulter Student Roster"]
        UC_ReviewCorr["Review & Approve/Reject Late Corrections (> 24h)"]
        UC_StatReports["Generate A4 PDF / Word / CSV Reports"]
    end

    subgraph AdminCases ["Institutional Administration"]
        UC_ImportStudents["Bulk Import Students via Excel/CSV"]
        UC_SetupSlots["Configure Weekly Timetable Slots"]
        UC_ClashCheck["Verify 3-Way Scheduling Clashes"]
        UC_AuditLedger["Inspect Immutable Compliance Audit Ledger"]
    end

    Fac --> UC_OTP
    Fac --> UC_Logout
    Fac --> UC_ViewToday
    Fac --> UC_MarkAtt
    Fac --> UC_Draft
    Fac --> UC_Topic
    Fac --> UC_Resched
    Fac --> UC_SelfCorr

    HOD --> UC_OTP
    HOD --> UC_Logout
    HOD --> UC_DeptDash
    HOD --> UC_Defaulters
    HOD --> UC_ReviewCorr
    HOD --> UC_StatReports

    Admin --> UC_OTP
    Admin --> UC_Logout
    Admin --> UC_ImportStudents
    Admin --> UC_SetupSlots
    Admin --> UC_ClashCheck
    Admin --> UC_AuditLedger
```

---

## 3. UML Class & Domain Model

```mermaid
classDiagram
    class User {
        +int id
        +string email
        +string full_name
        +string role
        +Department department
        +boolean is_active
        +is_faculty() bool
        +is_hod() bool
        +is_admin() bool
    }

    class Department {
        +int id
        +string name
        +string code
    }

    class Division {
        +int id
        +string name
        +Semester semester
        +int academic_year
    }

    class Student {
        +int id
        +string prn
        +string roll_number
        +string full_name
        +string official_email
        +string status
        +classroom_display() string
    }

    class TimetableSlot {
        +int id
        +int day_of_week
        +time start_time
        +time end_time
        +string session_type
        +boolean is_active
    }

    class LectureSession {
        +int id
        +date session_date
        +time start_time
        +time end_time
        +string status
        +string cancelled_reason
    }

    class AttendanceRecord {
        +int id
        +string status
        +datetime recorded_at
    }

    class AttendanceSessionState {
        +int id
        +string status
        +datetime finalized_at
    }

    class CorrectionRequest {
        +int id
        +string requested_status
        +string reason
        +string status
        +string review_remarks
        +is_auto_approved() bool
    }

    class AuditEntry {
        +int id
        +string action_type
        +string entity_name
        +string entity_id
        +json old_values
        +json new_values
        +datetime created_at
    }

    User --> Department : belongs to
    Division --> Department : offered by
    Student --> Division : enrolled in
    TimetableSlot --> Division : schedules
    TimetableSlot --> User : taught by
    LectureSession --> TimetableSlot : instantiated from
    LectureSession --> User : conducted by
    AttendanceRecord --> LectureSession : belongs to
    AttendanceRecord --> Student : tracks
    AttendanceSessionState --> LectureSession : tracks lifecycle
    CorrectionRequest --> AttendanceRecord : requests change
    CorrectionRequest --> User : submitted by
    AuditEntry --> User : performed by
```

---

## 4. Entity-Relationship Diagram (ERD)

```mermaid
erDiagram
    ACCOUNTS_USER ||--o{ ACADEMICS_DIVISION : coordinates
    ACCOUNTS_USER ||--o{ TIMETABLE_LECTURESESSION : conducts
    ACADEMICS_DEPARTMENT ||--o{ ACCOUNTS_USER : employs
    ACADEMICS_DEPARTMENT ||--o{ ACADEMICS_DIVISION : houses
    ACADEMICS_DIVISION ||--o{ STUDENTS_STUDENT : enrolls
    ACADEMICS_DIVISION ||--o{ TIMETABLE_LECTURESESSION : attends

    TIMETABLE_LECTURESESSION ||--o| ATTENDANCE_ATTENDANCESESSIONSTATE : maintains
    TIMETABLE_LECTURESESSION ||--o{ ATTENDANCE_ATTENDANCERECORD : contains
    STUDENTS_STUDENT ||--o{ ATTENDANCE_ATTENDANCERECORD : marked_in
    ATTENDANCE_ATTENDANCERECORD ||--o{ CORRECTIONS_CORRECTIONREQUEST : subject_of

    ACCOUNTS_USER ||--o{ AUDIT_AUDITENTRY : triggers

    ACCOUNTS_USER {
        int id PK
        string email UK
        string full_name
        string role
        boolean is_active
    }
    STUDENTS_STUDENT {
        int id PK
        string prn UK
        string roll_number
        string full_name
        string status
    }
    TIMETABLE_LECTURESESSION {
        int id PK
        date session_date
        time start_time
        time end_time
        string status
    }
    ATTENDANCE_ATTENDANCERECORD {
        int id PK
        int session_id FK
        int student_id FK
        string status
    }
    CORRECTIONS_CORRECTIONREQUEST {
        int id PK
        int attendance_record_id FK
        string requested_status
        string status
    }
    AUDIT_AUDITENTRY {
        int id PK
        int actor_id FK
        string action_type
        string entity_name
        string entity_id
    }
```

---

## 5. UML Component Diagram

```mermaid
flowchart TD
    subgraph FrontendSPA ["Vite + React 18 TypeScript Single Page Application"]
        Router["React Router v6<br/>(/faculty, /hod, /admin)"]
        Store["AppStore React Context<br/>(Live Locks & Auth State)"]
        IDBStorage["offlineStorage.ts<br/>(IndexedDB Local Store)"]
        ApiClient["api.ts<br/>(Typed HTTP REST Client)"]
        Guard["Navigation Guard Modal<br/>(Unsaved Changes Trap)"]

        Router --> Guard
        Guard --> Store
        Store --> IDBStorage
        Store --> ApiClient
    end

    subgraph NginxEdge ["Ingress Reverse Proxy"]
        Nginx["Nginx 1.25 Alpine<br/>(Terminates SSL, Caches Static Assets)"]
    end

    subgraph BackendMonolith ["Django 5.2 REST Framework Core"]
        WSGI["Gunicorn WSGI Workers"]
        AuthView["OTPVerifyView<br/>(Sets HttpOnly Cookie)"]
        SessionView["LectureSessionViewSet<br/>(Select Related & Method Restrict)"]
        AttView["AttendanceViewSet<br/>(Calculator & Roster)"]
        CorrView["CorrectionViewSet<br/>(24h Hybrid Flow)"]
        AuditView["AuditEntryViewSet<br/>(ReadOnlyModelViewSet)"]

        WSGI --> AuthView
        WSGI --> SessionView
        WSGI --> AttView
        WSGI --> CorrView
        WSGI --> AuditView
    end

    subgraph DataStorage ["Persistent Data Layer"]
        Postgres[("PostgreSQL 15 (Prod/Staging)<br/>SQLite (Local Dev)")]
    end

    ApiClient -->|HTTP REST /api/v1/| Nginx
    Nginx -->|Proxy Pass 127.0.0.1:8000| WSGI
    BackendMonolith <--> DataStorage
```

---

## 6. UML Sequence Diagram: Passwordless Authentication

```mermaid
sequenceDiagram
    autonumber
    actor Faculty as Faculty User
    participant Browser as React SPA (Browser)
    participant API as Django API (/api/v1/auth/)
    participant Outbox as Notification Outbox
    participant DB as Database

    Faculty->>Browser: Enters institutional email (user@gcoek.ac.in)
    Browser->>API: POST /api/v1/auth/otp/request/ { email }
    API->>DB: Lookup User & Invalidate Pending OTPs
    API->>API: Generate 6-digit numeric OTP & Compute SHA-256 Hash
    API->>DB: Save EmailOTP (hash, salt, expires_in=5m)
    API->>Outbox: Queue Email Message
    API-->>Browser: 200 OK { message: "OTP sent to institutional email" }

    Faculty->>Browser: Enters 6-digit OTP challenge
    Browser->>API: POST /api/v1/auth/otp/verify/ { email, otp }
    API->>DB: Verify hash, check expiry & attempt count
    API->>DB: Mark OTP as used
    API->>API: Generate UserToken (30 days validity)
    API-->>Browser: 200 OK + Set-Cookie: ams_token (HttpOnly, Secure, SameSite=Lax)
    Browser->>Browser: Save role to memory, initialize AppStore
    Browser-->>Faculty: Automatic redirect to /faculty dashboard
```

---

## 7. UML Sequence Diagram: Classroom Attendance Marking & Submission

```mermaid
sequenceDiagram
    autonumber
    actor Faculty
    participant UI as MarkAttendance.tsx
    participant IDB as IndexedDB (Browser)
    participant API as Django Attendance API
    participant DB as Database

    Faculty->>UI: Selects lecture session & toggles Mode 1 (all present)
    UI->>UI: Renders roster with PRN masking (Name + Last 4 Digits)
    Faculty->>UI: Flips individual absent students

    alt Network Dropout Occurs
        Faculty->>UI: Clicks "Save Draft"
        UI->>IDB: savePendingOperation(draft)
        IDB-->>UI: Draft stored successfully
        UI-->>Faculty: Displays "Draft saved offline" banner
    else Normal Online Submission
        Faculty->>UI: Clicks "Submit Attendance"
        opt Unmarked Students Exist
            UI-->>Faculty: Incomplete records warning modal (Submit vs Back to Roster)
            Faculty->>UI: Confirms submission
        end
        UI->>API: POST /api/v1/attendance/sessions/{id}/submit/ { marks, topic }
        API->>DB: Begin Atomic Transaction
        API->>DB: Validate session state != FINALIZED
        API->>DB: Bulk Create/Update AttendanceRecords
        API->>DB: Update AttendanceSessionState -> FINALIZED
        API->>DB: Insert Immutable AuditEntry
        API->>DB: Commit Transaction
        API-->>UI: 200 OK { status: "FINALIZED" }
        UI-->>Faculty: Reroutes to /faculty with success confirmation
    end
```

---

## 8. UML Sequence Diagram: 24h Hybrid Correction & Approval Flow

```mermaid
sequenceDiagram
    autonumber
    actor Faculty
    actor HOD
    participant API as Django Corrections API
    participant DB as Database

    Faculty->>API: POST /api/v1/corrections/request/ { attendance_record_id, new_status, reason }
    API->>DB: Fetch AttendanceRecord & LectureSession.session_date

    alt Elapsed Time <= 24 Hours
        API->>DB: Auto-approve correction (status='APPROVED')
        API->>DB: Update AttendanceRecord.status = new_status
        API->>DB: Log AuditEntry (Auto-approved self-correction)
        API-->>Faculty: 201 Created { status: "APPROVED", message: "Self-correction applied" }
    else Elapsed Time > 24 Hours
        API->>DB: Create CorrectionRequest (status='PENDING')
        API-->>Faculty: 201 Created { status: "PENDING", message: "Submitted for HOD review" }

        HOD->>API: GET /api/v1/corrections/requests/?status=PENDING
        API-->>HOD: Returns pending requests with session & PRN metadata
        HOD->>API: POST /api/v1/corrections/requests/{id}/review/ { action: "APPROVE", remarks }
        API->>DB: Update CorrectionRequest.status = 'APPROVED'
        API->>DB: Update AttendanceRecord.status = new_status
        API->>DB: Log AuditEntry (HOD approved late correction)
        API-->>HOD: 200 OK { status: "APPROVED" }
    end
```

---

## 9. UML Activity Diagram: Faculty Attendance Cockpit

```mermaid
flowchart TD
    Start([Open Mark Attendance Screen]) --> LoadRoster[Load Student Roster from Server or IDB]
    LoadRoster --> SelectMode{Select Entry Mode}
    SelectMode -->|Mode 1| AllPresent[Default all students to Present]
    SelectMode -->|Mode 2| AllAbsent[Default all students to Absent]

    AllPresent --> InspectStudents[Review and toggle individual student pills]
    AllAbsent --> InspectStudents

    InspectStudents --> EnterTopic[Optionally enter covered lecture topic]
    EnterTopic --> UserAction{User Action}

    UserAction -->|Click Save Draft| SaveLocal[Await IndexedDB persistence]
    SaveLocal --> DraftToast[Display Draft Saved confirmation]
    DraftToast --> InspectStudents

    UserAction -->|Click Back Button| CheckDirty{Is Form Dirty?}
    CheckDirty -->|No| NavigateAway[Navigate back to /faculty]
    CheckDirty -->|Yes| PromptModal[Show 3-Choice Navigation Guard Modal]

    PromptModal --> GuardChoice{Guard Choice}
    GuardChoice -->|Stay & Keep Marking| DismissModal[Close dialog, retain marks] --> InspectStudents
    GuardChoice -->|Discard & Leave| ResetDirty[Discard changes] --> NavigateAway
    GuardChoice -->|Save Draft & Leave| SaveAndLeave[Await IndexedDB write] --> NavigateAway

    UserAction -->|Click Submit| CheckUnrecorded{Are any students unrecorded?}
    CheckUnrecorded -->|Yes| ConfirmIncomplete[Prompt Incomplete Records Confirmation Dialog]
    CheckUnrecorded -->|No| ExecuteSubmit[POST attendance submission to API]

    ConfirmIncomplete --> IncompleteChoice{Confirmation}
    IncompleteChoice -->|Back to Roster| InspectStudents
    IncompleteChoice -->|Confirm Submit| ExecuteSubmit

    ExecuteSubmit --> FinalizeSession[Update Session Lifecycle -> FINALIZED]
    FinalizeSession --> Success[Redirect to /faculty with success toast] --> End([Done])
```

---

## 10. UML State Machine Diagram: Lecture Session & Attendance Lifecycle

```mermaid
stateDiagram-v2
    [*] --> SCHEDULED : Generated from Timetable Slot or Manual Creation

    SCHEDULED --> CONDUCTED : Faculty starts marking attendance
    SCHEDULED --> CANCELLED : Cancelled with mandatory institutional reason
    SCHEDULED --> SCHEDULED : Rescheduled to new date/time/room

    CONDUCTED --> DRAFT_SAVED : Faculty saves local draft to IndexedDB
    DRAFT_SAVED --> CONDUCTED : Faculty resumes marking

    CONDUCTED --> FINALIZED : Submitted with complete student records
    DRAFT_SAVED --> FINALIZED : Synchronized from offline queue

    FINALIZED --> UNDER_CORRECTION : Correction request initiated
    UNDER_CORRECTION --> FINALIZED : Auto-approved (<24h) or Approved by HOD
    UNDER_CORRECTION --> FINALIZED : Rejected by HOD

    FINALIZED --> [*] : Archived at semester rollover
    CANCELLED --> [*]
```

---

## 11. Deployment Diagram: Local Verified & Proposed Staging Topologies

```mermaid
flowchart TD
    subgraph VerifiedLocal ["1. Local Development Topology (Verified & Passing)"]
        BrowserDev["Chromium Browser / Developer Workstation"]
        ViteDev["Vite Development Server (Port 5173)"]
        DjangoDev["Django Test Server (Port 8000)"]
        SQLiteDev[("SQLite Database<br/>(backend/db.sqlite3 Protected Baseline)")]

        BrowserDev <--> ViteDev
        BrowserDev <-->|/api/v1/| DjangoDev
        DjangoDev <--> SQLiteDev
    end

    subgraph ProposedStaging ["2. Institutional Staging Topology (Blocked on Campus DNS)"]
        UserDevice["Client Devices (PC, Phone, Tablet)"]
        NginxStaging["Nginx 1.25 Alpine Container<br/>(ams-staging.gcoek.ac.in)"]
        GunicornStaging["Gunicorn WSGI Container (4 Workers)"]
        PostgresStaging[("PostgreSQL 15 Container<br/>(Persistent Volume ams_staging_pgdata)")]

        UserDevice -->|HTTPS 443| NginxStaging
        NginxStaging -->|Proxy 127.0.0.1:8000| GunicornStaging
        GunicornStaging <--> PostgresStaging
    end
```

---

## 12. Data-Flow Diagram (DFD): Trust Boundaries & Sensitive Flows

```mermaid
flowchart TB
    subgraph UntrustedZone ["Untrusted Public Zone (Browser / Local Device)"]
        User["Faculty / Student"]
        BrowserStorage["IndexedDB & Memory<br/>(Masked PRNs, Session Drafts)"]
    end

    subgraph DemilitarizedZone ["DMZ / Ingress Edge"]
        Nginx["Nginx Reverse Proxy<br/>(SSL Termination, Rate Limiting, Static Asset Cache)"]
    end

    subgraph InstitutionalSecurityZone ["Institutional Application Core (Trusted Zone)"]
        App["Django 5.2 Application Core"]
        AuthModule["Salted SHA-256 OTP Validator"]
        StatutoryCalc["75% Statutory Calculation Engine"]
        AuditLedger["Append-Only Audit Ledger"]
    end

    subgraph IsolatedPersistenceZone ["Data Persistence Zone (Strictly Guarded)"]
        DB[("PostgreSQL 15 Database<br/>(Full 14-Digit PRNs, Historical Marks)")]
    end

    User -->|Plain Touch Input| BrowserStorage
    BrowserStorage -->|HTTPS + Encrypted Cookie| Nginx
    Nginx -->|Internal Sockets| App
    App --> AuthModule
    App --> StatutoryCalc
    App --> AuditLedger
    AuthModule <--> DB
    StatutoryCalc <--> DB
    AuditLedger <--> DB
```
