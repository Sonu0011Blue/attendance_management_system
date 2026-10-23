# Functional Specification Document (FSD)

**System:** College Attendance Management System (AMS)
**Institution:** Government College of Engineering, Kolhapur
**Version:** 1.0.0
**Status:** `Verified`
**Date:** October 2026

---

## 1. Domain Deconstruction & Module Boundaries

The AMS functional architecture is organized into 10 decoupled business domains:

```mermaid
flowchart TD
    subgraph Core ["Core Academic Management"]
        ACAD["apps.academics<br/>Curriculum & Semesters"]
        STUD["apps.students<br/>Student Registry & PRN"]
        ROOM["apps.rooms<br/>Physical Spaces"]
        TIME["apps.timetable<br/>Slots, Clash Engine, Sessions"]
    end

    subgraph Operations ["Classroom Operations"]
        ATT["apps.attendance<br/>Marking Cockpit & Calculator"]
        SYNC["apps.synchronization<br/>Idempotent Batch Sync"]
        CORR["apps.corrections<br/>24h Hybrid Approval Flow"]
    end

    subgraph Governance ["Platform Governance"]
        ACC["apps.accounts<br/>Passwordless OTP & RBAC"]
        AUD["apps.audit<br/>Immutable Compliance Ledger"]
        REP["apps.reports<br/>PDF, Word & CSV Generators"]
        NOTIF["apps.notifications<br/>Email Outbox Service"]
    end

    ACAD --> TIME
    ROOM --> TIME
    TIME --> ATT
    STUD --> ATT
    ATT --> SYNC
    ATT --> CORR
    ATT --> REP
    ACC -.-> Operations
    Operations -.-> AUD
```

---

## 2. Core Functional Flows

### 2.1 Passwordless Authentication Flow (`FLOW-AUTH-01`)
1. User enters their institutional email (`@gcoek.ac.in`).
2. Backend validates user record, generates a cryptographically random 6-digit numeric OTP, stores SHA-256 hash with salt, and places message in notification outbox.
3. User enters the 6 digits on `/#/login`.
4. Backend verifies hash, marks OTP as used, issues `ams_token` cookie and DRF token.
5. Frontend inspects user `role` (`FACULTY`, `HOD`, `ADMIN`) and automatically navigates to authorized dashboard (`/faculty`, `/hod`, or `/admin/students`).

### 2.2 Classroom Attendance Entry & Offline Sync (`FLOW-ATT-01`)
1. Faculty opens `/#/faculty` and selects today's scheduled lecture session.
2. Roster is loaded with privacy masking: `Student Name + last 4 digits of PRN`.
3. Faculty toggles Mode 1 (all present) or Mode 2 (all absent).
4. Faculty adjusts absent/present status for individual students.
5. If connectivity drops, faculty clicks "Save Draft". Payload is serialized and written to IndexedDB store `ams_pending_operations`.
6. When connectivity restores, synchronization engine sends batch request `POST /api/v1/sync/attendance/` with UUID idempotency key.
7. Backend validates session status. If locked or conducted by another faculty, returns HTTP 409 Conflict; otherwise inserts marks atomically.

### 2.3 Attendance Correction Lifecycle (`FLOW-CORR-01`)
1. Within 24 hours of session conduction:
   - Faculty submits correction request specifying student and corrected status.
   - System automatically applies correction, updates `AttendanceRecord`, and logs audit trail (`RULE-CORR-001`).
2. Beyond 24 hours of session conduction:
   - Request is queued with status `PENDING` and assigned to HOD.
   - HOD inspects request in `/#/hod/approvals`, enters justification remarks, and approves or rejects.
   - Upon approval, record is updated and immutable audit entry is committed.

### 2.4 Timetable Collision Engine (`FLOW-TIME-01`)
1. Administrator or scheduler creates or reschedules a lecture session.
2. System executes 3-way conflict verification query:
   $$\text{Collision} \iff (\text{Start}_A < \text{End}_B) \land (\text{End}_A > \text{Start}_B) \land (\text{Faculty}_A = \text{Faculty}_B \lor \text{Room}_A = \text{Room}_B \lor \text{Div}_A = \text{Div}_B)$$
3. If overlap exists, transaction aborts with HTTP 400 Bad Request containing conflicting session IDs and human-readable collision details.
