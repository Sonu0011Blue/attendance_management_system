# Software Requirements Specification (SRS)
## College Attendance Management System (AMS)

**Standard:** IEEE Std 830-1998 Aligned
**Institution:** Government College of Engineering, Kolhapur (GCOE Kolhapur)
**System:** Attendance Management System (AMS)
**Version:** 1.0.0
**Status:** `Verified`
**Date:** October 2026

---

## 1. Introduction

### 1.1 Purpose
This Software Requirements Specification (SRS) establishes the complete functional and non-functional requirements for the College Attendance Management System (AMS) developed for Government College of Engineering, Kolhapur. It provides an authoritative technical reference for developers, academic evaluators, system administrators, and quality assurance engineers.

### 1.2 Scope of the System
The AMS is a web-based, mobile-responsive software platform that automates:
- Passwordless, email-based authentication for academic personnel.
- Course, curriculum, semester, division, and student roster management.
- Timetable scheduling with automated 3-way collision detection.
- Fast, single-tap classroom attendance marking with offline draft persistence.
- Statutory 75.0% threshold calculation and automated defaulter identification.
- Two-tiered attendance correction workflows (24-hour self-correction and HOD statutory review).
- Multi-format statutory exports (pixel-perfect A4 PDF, Microsoft Word `.docx`, and CSV).
- Immutable security and administrative compliance audit logging.

### 1.3 Definitions, Acronyms, and Abbreviations
- **AMS**: Attendance Management System
- **GCOE Kolhapur**: Government College of Engineering, Kolhapur
- **PRN**: Permanent Registration Number (unique 14-digit university student identifier)
- **HOD**: Head of Department
- **RBAC**: Role-Based Access Control
- **DRF**: Django REST Framework
- **SPA**: Single Page Application
- **OTP**: One-Time Password
- **TOCTOU**: Time-of-Check to Time-of-Use race condition

---

## 2. General Description

### 2.1 Product Perspective
AMS is a server-authoritative application consisting of a React 18 Single Page Application client communicating via REST APIs with a Django 5.2 backend. The system connects to PostgreSQL 15 in staging/production and SQLite in local development.

```mermaid
flowchart LR
    Faculty["Faculty Client<br/>(Mobile / Tablet / PC)"] --> SPA["Vite + React 18 SPA<br/>(IndexedDB Draft Cache)"]
    HOD["HOD / Admin Client<br/>(Desktop PC)"] --> SPA
    SPA --> ReverseProxy["Nginx Reverse Proxy<br/>(SSL & Bundle Cache)"]
    ReverseProxy --> DRF["Django 5.2 Core<br/>(Statutory Engine & RBAC)"]
    DRF --> DB[("PostgreSQL 15 / SQLite<br/>(ACID Transactions)")]
    DRF --> SMTP["Resend SMTP<br/>(Email OTP Delivery)"]
```

### 2.2 User Personas & Characteristics
1. **Teaching Faculty**:
   - Primary Task: Daily lecture attendance marking, syllabus topic logging, rescheduling, and self-correction within 24 hours.
   - Environment: Classroom smartphones, tablets, or faculty room desktops.
2. **Head of Department (HOD)**:
   - Primary Task: Departmental compliance oversight, review of correction requests older than 24 hours, and statutory report sign-off.
   - Environment: Desktop or laptop computer.
3. **System Administrator**:
   - Primary Task: Academic calendar setup, student roster bulk onboarding, timetable slot configuration, and immutable audit inspection.
   - Environment: Office workstation.

### 2.3 General Constraints
- **Hardware/Network**: Classrooms may experience cellular dead zones; client must support offline draft saving without loss.
- **Regulatory**: University mandates that students with aggregate attendance strictly below 75.0% are barred from semester examinations (`RULE-ATT-001`).
- **Data Protection**: Full student PRNs must not be publicly projected or exposed in routine classroom attendance rosters.

---

## 3. Specific Functional Requirements

### 3.1 Authentication & Authorization (`FR-AUTH`)

| Requirement ID | Requirement Description | Verification Method | Status |
|---|---|---|---|
| `FR-AUTH-001` | The system shall authenticate users exclusively via 6-digit numeric One-Time Passwords delivered to their registered institutional email. | Automated test & Playwright | `Implemented & Verified` |
| `FR-AUTH-002` | An OTP shall expire exactly 5 minutes after issuance. | Unit test (`test_auth.py`) | `Implemented & Verified` |
| `FR-AUTH-003` | The system shall lock out further OTP verification attempts after 5 consecutive failed entries. | Integration test | `Implemented & Verified` |
| `FR-AUTH-004` | Post-verification session tokens shall be delivered via an `HttpOnly`, `SameSite=Lax`, `Secure` cookie (`ams_token`). | Browser E2E | `Implemented & Verified` |
| `FR-AUTH-005` | The system shall enforce role-based access control, redirecting unauthorized route access to `/access-denied` (HTTP 403). | Playwright E2E | `Implemented & Verified` |

### 3.2 Timetable & Scheduling (`FR-TIME`)

| Requirement ID | Requirement Description | Verification Method | Status |
|---|---|---|---|
| `FR-TIME-001` | The system shall prevent timetable slot allocation clashes across three dimensions: Faculty, Room, and Division. | Service test (`test_timetable.py`)| `Implemented & Verified` |
| `FR-TIME-002` | Concurrent slot allocations for the same resource shall be serialized using advisory mutual exclusion locks (`lock_session_schedule`). | Multi-connection stress test | `Implemented & Verified` |
| `FR-TIME-003` | Faculty shall be able to reschedule or cancel scheduled lecture sessions with mandatory institutional justification. | Playwright dialog test | `Implemented & Verified` |
| `FR-TIME-004` | Deletion of scheduled sessions shall be restricted strictly to pre-attendance `SCHEDULED` sessions and shall record an audit log. | View test (`test_timetable.py`)| `Implemented & Verified` |

### 3.3 Classroom Attendance Marking (`FR-ATT`)

| Requirement ID | Requirement Description | Verification Method | Status |
|---|---|---|---|
| `FR-ATT-001` | The marking cockpit shall provide Mode 1 (all present default) and Mode 2 (all absent default) for rapid entry under 45 seconds. | Playwright E2E | `Implemented & Verified` |
| `FR-ATT-002` | Unsaved attendance marks shall be intercepted by a 3-choice navigation guard modal ("Stay", "Save Draft", "Discard") on in-app routing or browser Back (`popstate`). | Vitest contract test | `Implemented & Verified` |
| `FR-ATT-003` | Draft attendance records shall be persisted to client-side IndexedDB with an explicit await before navigation. | Vitest contract test | `Implemented & Verified` |
| `FR-ATT-004` | Submitting attendance with unrecorded students shall require explicit faculty confirmation warning against unrecorded marks (`RULE-ATT-004`). | Playwright modal test | `Implemented & Verified` |
| `FR-ATT-005` | Classroom rosters shall display only `Student Name + last 4 digits of PRN`, masking the full PRN from public view. | Component audit | `Implemented & Verified` |

### 3.4 Attendance Corrections (`FR-CORR`)

| Requirement ID | Requirement Description | Verification Method | Status |
|---|---|---|---|
| `FR-CORR-001` | Faculty shall be permitted to self-correct attendance marks within a strict 24-hour window from session conduction (`RULE-CORR-001`). | Unit test (`test_corrections.py`)| `Implemented & Verified` |
| `FR-CORR-002` | Attendance correction requests submitted after 24 hours shall require Head of Department (HOD) review and formal approval. | Playwright review test | `Implemented & Verified` |
| `FR-CORR-003` | Approved correction requests shall automatically update the underlying attendance record and write an immutable audit log. | Integration test | `Implemented & Verified` |

### 3.5 Statutory Calculations & Reports (`FR-REP`)

| Requirement ID | Requirement Description | Verification Method | Status |
|---|---|---|---|
| `FR-REP-001` | The backend shall calculate aggregate student attendance percentage: $\text{Pct} = (\text{Attended} / \text{Conducted}) \times 100$. | Calculation tests | `Implemented & Verified` |
| `FR-REP-002` | Students with aggregate attendance strictly below 75.0% shall be flagged as Defaulters (`RULE-ATT-001`). | Report tests | `Implemented & Verified` |
| `FR-REP-003` | The system shall generate streaming monthly attendance CSV reports sanitized against CSV formula injection (`=`, `+`, `-`, `@`). | Security test (`test_reports.py`)| `Implemented & Verified` |
| `FR-REP-004` | The system shall generate official A4 printable PDF reports with institutional header, signature blocks, and tabular rosters. | Integration test | `Implemented & Verified` |
| `FR-REP-005` | The system shall generate editable Microsoft Word (`.docx`) attendance registers with formatted tables. | Integration test | `Implemented & Verified` |

### 3.6 Student Registry & Administration (`FR-STUD`)

| Requirement ID | Requirement Description | Verification Method | Status |
|---|---|---|---|
| `FR-STUD-001` | Administrators shall be able to import student rosters in bulk via Excel (`.xlsx`) or CSV spreadsheets. | Integration test (`test_students.py`)| `Implemented & Verified` |
| `FR-STUD-002` | Existing student PRNs encountered during bulk import shall be updated (upserted) rather than duplicating records. | Unit test | `Implemented & Verified` |
| `FR-STUD-003` | Student records shall support lifecycle states: `ACTIVE`, `INACTIVE`, and `ARCHIVED`. | Admin drawer test | `Implemented & Verified` |

---

## 4. Non-Functional Requirements

### 4.1 Security Requirements (`NFR-SEC`)
- `NFR-SEC-001`: Passwords and raw authentication tokens must never be written to logs or error messages.
- `NFR-SEC-002`: The baseline database `backend/db.sqlite3` is a protected institutional asset and must never be altered or migrated against.
- `NFR-SEC-003`: All state-modifying POST/PATCH/DELETE endpoints must require authenticated tokens or valid session cookies.

### 4.2 Performance & Scalability (`NFR-PERF`)
- `NFR-PERF-001`: Daily roster loading (`GET /api/v1/attendance/sessions/{id}/roster/`) must complete in under 300ms for a standard division of 75 students.
- `NFR-PERF-002`: Report generation queries must scale with $O(1)$ database query count using bulk aggregation rather than $O(N)$ individual student queries.
- `NFR-PERF-003`: SQLite database connections must maintain a 30-second busy timeout to withstand concurrent classroom mark submissions.

### 4.3 Reliability & Availability (`NFR-REL`)
- `NFR-REL-001`: Client-side attendance marking must function during temporary network dropouts via IndexedDB caching.
- `NFR-REL-002`: Offline sync operations must be idempotent, utilizing UUID `idempotency_key` headers to prevent duplicate attendance marks.
