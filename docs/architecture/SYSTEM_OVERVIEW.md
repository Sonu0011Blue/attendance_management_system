# System Architecture Overview

**System:** College Attendance Management System (AMS)
**Institution:** Government College of Engineering, Kolhapur
**Version:** 1.0.0
**Status:** `Verified`
**Date:** October 2026

---

## 1. High-Level Architectural Pattern

The College Attendance Management System is built as a **Modular Monolith** with a server-authoritative backend and an offline-resilient Single Page Application (SPA) frontend.

```mermaid
flowchart TD
    subgraph Client ["Client Presentation Tier (React 18 + TS + Tailwind)"]
        SPA["Vite SPA Bundle"]
        IDB[("IndexedDB Local Store<br/>Drafts & Offline Queue")]
        Store["AppStore Context<br/>Sync Locks & Role Guard"]
        SPA <--> IDB
        SPA <--> Store
    end

    subgraph Ingress ["Edge & Gateway Tier"]
        Nginx["Nginx 1.25 Alpine Reverse Proxy<br/>SSL Termination & Static Bundle Caching"]
    end

    subgraph Core ["Application Core (Django 5.2 + DRF)"]
        Gunicorn["Gunicorn WSGI Multi-Worker Server"]
        Router["DRF DefaultRouter (/api/v1/)"]
        AuthMiddleware["Token & Cookie Auth Middleware"]
        DomainSubsystems["10 Django Subsystem Apps"]

        Gunicorn --> Router --> AuthMiddleware --> DomainSubsystems
    end

    subgraph Data ["Data & Integration Tier"]
        DB[("PostgreSQL 15 (Prod/Staging)<br/>SQLite (Dev/Pytest)")]
        SMTP["Resend SMTP Email Engine"]
    end

    Client -->|HTTPS / WSS| Nginx
    Nginx -->|Proxy Pass 127.0.0.1:8000| Core
    DomainSubsystems <--> DB
    DomainSubsystems --> SMTP
```

---

## 2. Subsystem Responsibilities & Separation of Concerns

1. **`apps.accounts`**:
   - Custom `User` model with institutional roles (`FACULTY`, `HOD`, `ADMIN`).
   - Passwordless authentication engine generating salted 6-digit numeric OTPs.
   - Session delivery via `HttpOnly`, `SameSite=Lax`, `Secure` cookies and DRF authentication tokens.
2. **`apps.academics`**:
   - Department, Program, Academic Year, Semester, and Division hierarchies.
   - Semester rollover and batch promotion engine (`RULE-ROLL-001`).
3. **`apps.students`**:
   - Student roster master database with unique Permanent Registration Numbers (PRNs).
   - Bulk Excel (`.xlsx`) and CSV spreadsheet import with automated deduplication and upserts.
   - Student privacy masking (`Student.classroom_display`).
4. **`apps.timetable`**:
   - Weekly slot allocation engine with 3-way collision prevention across Faculty, Room, and Division.
   - Concurrency advisory lock manager (`lock_session_schedule`) preventing TOCTOU races.
   - Session generation, topic conduction logging, lecture cancellations, and rescheduling.
5. **`apps.attendance`**:
   - Daily classroom marking session state machine (`SCHEDULED` $\to$ `CONDUCTED` $\to$ `FINALIZED`).
   - Server-authoritative 75.0% threshold calculation engine (`RULE-ATT-001`).
6. **`apps.synchronization`**:
   - Offline batch sync engine with UUID idempotency key verification (`RULE-SYNC-001`).
   - Conflict detection returning HTTP 409 Conflict when syncing to locked or foreign sessions.
7. **`apps.corrections`**:
   - Two-tier hybrid correction engine: automated self-correction within 24 hours (`RULE-CORR-001`); mandatory HOD review and approval beyond 24 hours.
8. **`apps.reports`**:
   - Multi-format statutory register generators: streaming CSV with formula injection sanitization, ReportLab A4 printable PDFs, and python-docx Microsoft Word documents.
9. **`apps.audit`**:
   - Immutable security and administrative compliance ledger recording actor, timestamp, entity, and state diffs.
10. **`apps.notifications`**:
    - Asynchronous email outbox queue decoupling request lifecycles from SMTP latency.
