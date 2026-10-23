# Project Charter — College Attendance Management System (AMS)

**Institution:** Government College of Engineering, Kolhapur (GCOE Kolhapur)
**System:** Attendance Management System (AMS)
**Document Version:** 1.0.0
**Effective Date:** October 2026
**Status:** `Verified`

---

## 1. Project Purpose & Executive Summary

The **College Attendance Management System (AMS)** is an institutional, production-grade attendance tracking, curricular progression logging, and statutory reporting platform engineered for **Government College of Engineering, Kolhapur (GCOE Kolhapur)**.

The system replaces manual paper roll-call registers and disparate spreadsheet files with a centralized, server-authoritative digital architecture that enforces academic attendance regulations, maintains immutable compliance audit trails, and guarantees student privacy by design.

---

## 2. Institutional Stakeholders

| Stakeholder Role | Institutional Representation | Primary Interests & System Value |
|---|---|---|
| **Principal / Patron** | Institutional Leadership, GCOE Kolhapur | Regulatory compliance with university/AICTE statutory guidelines; reliable detention lists. |
| **Head of Department (HOD)** | Academic Department Heads | Division-level aggregate compliance monitoring; 24h+ attendance correction review; statutory report sign-off. |
| **Teaching Faculty** | Professors, Associate & Assistant Professors | Rapid classroom marking (<45s per roster); offline tolerance during network dropouts; topic conduction logging. |
| **System Administrator** | College IT Cell / Registrar Staff | Academic semester setup; student roll-call bulk imports; timetable clash prevention; audit inspection. |
| **Students** | Enrolled Undergraduate & Postgraduate Candidates | Transparent, real-time tracking of statutory 75% attendance threshold; privacy protection against public PRN exposure. |

---

## 3. Project Objectives

1. **Server-Authoritative Regulatory Calculations**: Enforce the mandatory 75.0% minimum attendance threshold (`RULE-ATT-001`). Calculate deficits strictly on the backend to eliminate client-side manipulation.
2. **Offline-Tolerant Classroom Operations**: Enable faculty to record attendance in concrete/shielded classrooms without active cellular/Wi-Fi coverage, storing local drafts in client-side IndexedDB and synchronizing via idempotent batch endpoints upon reconnection.
3. **Student Privacy-by-Design**: Mask sensitive Permanent Registration Numbers (PRNs) on daily classroom marking screens, displaying only the student's name and the last 4 digits of their roll/PRN.
4. **Passwordless Institutional Authentication**: Eliminate password reuse and account recovery overhead by implementing a time-bounded, 6-digit email One-Time Password (OTP) login flow.
5. **Multi-Format Statutory Reporting**: Produce pixel-perfect, printable A4 PDF attendance sheets, editable Microsoft Word (`.docx`) formal registers with institutional headers, and streaming CSV data exports.
6. **Immutable Audit Ledger**: Log every attendance modification, deletion, and correction approval with actor, timestamp, and before/after diffs in an append-only ledger.

---

## 4. Scope and Boundaries

### 4.1 In Scope
- Single Page Application (SPA) for Faculty, HOD, and Administrator personas.
- Passwordless authentication with 5-minute OTP lifespan and brute-force lockout.
- Timetable management with 3-way scheduling clash prevention (Faculty, Room, Division).
- Attendance marking cockpit supporting Mode 1 (all present default) and Mode 2 (all absent default).
- Unsaved changes navigation guard intercepting in-app router clicks and native browser Back navigation.
- 24-hour self-correction window for faculty; mandatory HOD review for requests exceeding 24 hours.
- Bulk student onboarding via Excel (`.xlsx`) and CSV import with duplicate PRN upsertion.
- Statutory defaulter reports highlighting students strictly below 75.0%.

### 4.2 Out of Scope
- Direct student portal / student self-marking via geolocation or QR codes (attendance is strictly faculty-marked).
- Online fee payment gateway integration.
- Examination hall ticket generation (separate institutional exam cell system).
- Native iOS/Android app store packages (delivered as a mobile-optimized responsive Web SPA).

---

## 5. Deliverables

1. **Full-Stack Application Codebase**:
   - Django 5.2+ REST Framework backend (`backend/apps/`).
   - Vite + React 18 + TypeScript + TailwindCSS frontend (`frontend/`).
2. **Automated Verification Suites**:
   - 236 backend pytest tests covering RBAC, calculations, offline sync, and timetable concurrency.
   - 34 frontend Vitest tests covering contracts, formatters, and navigation guards.
   - 5 Playwright E2E browser tests exercising all 14 routes across Desktop, Tablet, and Mobile.
3. **Institutional Documentation Suite**:
   - Comprehensive IEEE 830 Software Requirements Specification (`docs/requirements/`).
   - System Architecture, ADRs, and 12 maintainable Mermaid visual diagrams (`docs/architecture/`, `docs/diagrams/`).
   - Complete API Reference and Database Data Dictionary (`docs/api/`, `docs/data/`).
   - Operations Runbook, Backup/Restore procedures, and Role User Manuals (`docs/operations/`, `docs/user-guides/`).

---

## 6. Assumptions and Constraints

- **Protected SQLite Baseline**: The baseline database `backend/db.sqlite3` is protected and invariant (SHA-256: `2F5E417D...2293`). Testing must operate exclusively on in-memory databases (`:memory:`).
- **Python / Node Runtime**: Target backend requires Python 3.11+; target frontend requires Node.js 18+ and npm 9+.
- **Database Engine Parity**: Local development and testing utilize SQLite with a 30s busy timeout; staging and production deploy PostgreSQL 15+.
- **Zero Real-World PII**: Demo datasets and automated test fixtures use synthetic student PRNs and institutional aliases.

---

## 7. Project Status & Known External Dependencies

- **Local Verification Status**: **100% Complete & Verified** (All 236 backend, 34 frontend, and 5 Playwright E2E tests passing).
- **Physical Staging Status**: **`BLOCKED — EXTERNAL DEPENDENCY`**. The physical staging domain `ams-staging.gcoek.ac.in` requires external campus IT DNS delegation and server host provisioning.
