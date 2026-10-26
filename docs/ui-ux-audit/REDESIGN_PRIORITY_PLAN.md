# Academic Sovereign Redesign Priority & Execution Plan
## College Attendance Management System (AMS) — GCOE Kolhapur

**Audit Date**: October 24, 2026  
**Auditor**: Antigravity UI/UX Autonomous Specialist  
**Execution Strategy**: 4 Phased Milestones · Risk-Tiered Gates · Zero-Regression Mandate  

---

## 1. Execution Principles & Protection Invariants

Before executing any component rewrite, the implementation team must adhere strictly to the following engineering invariants:
1. **Protected Baseline Invariant**: `backend/db.sqlite3` must remain strictly untouched (SHA-256 `2F5E417DB92A408412F1B08652501DDA2FE19D191A7B694B67228D5065802293`).
2. **Business Rule Integrity**: No changes to the underlying attendance calculation engine (`RULE-ATT-001`), division transfer marks (`RULE-ATT-002`), offline idempotency key generation (`RULE-SYNC-001`), or 24-hour self-correction windows (`RULE-CORR-001`).
3. **Evidence Before Assertions**: Every phase must conclude with automated Playwright visual verification and full test suite passing (`npm test -- --run` and `pytest`).

---

## 2. Four-Phase Redesign Roadmap

```
Phase 1: Design Tokens & Base UI Library
├── Tailwind configuration update (sovereign colors, tabular nums)
└── Base UI components in frontend/src/components/ui.tsx (Buttons, Pills, Cards, Dialogs)
     │
     ▼
Phase 2: Navigation Shell & Authentication Portal
├── Unified AppLayout (Institutional Desktop Header, Sidebar, Mobile Drawer, BottomNav)
└── Institutional Staff Sign In (Split Hero, OTP boxes, Keyboard hints)
     │
     ▼
Phase 3: Core Operational Faculty Experience
├── Faculty Today Dashboard (KPI cards, Spotlight lecture card, Sync trigger)
├── Mark Attendance Roster (48px touch targets, Mode 1 & 2 toggles, Sticky action bar)
└── History & 24h Corrections (Countdown chips, Mobile responsive card views)
     │
     ▼
Phase 4: Departmental Leadership & Administrative Intelligence
├── HOD Dashboard & Multi-Select Batch Approvals
├── Statutory Defaulter Reports (Official PDF Letterhead generator)
├── Master Timetable Matrix & Collision Detector
└── Compliance Audit Trail (Visual Green/Red Diff Inspector)
```

---

## 3. Detailed Milestone Tasks

### 3.1 Phase 1: Design Tokens & Base UI Component Library
- **Risk Level**: `LOW` (Presentational / Component Layer)
- **Target Files**:
  - `frontend/tailwind.config.js`: Add Sovereign Navy (`#0B132B`, `#1C2541`), Electric Cyan (`#00B4D8`), Sovereign Blue (`#0077B6`), and tabular numerals font utilities.
  - `frontend/src/index.css`: Define standard focus rings, scrollbar aesthetics, and tabular figures.
  - `frontend/src/components/ui.tsx`: Update `Button`, `Pill`, `PctPill`, `Card`, `KpiCard`, `Dialog`, `Banner`, `Field`, `Input`, `Textarea`.
- **Success Criteria**:
  - All UI component variants render with exact Academic Sovereign color tokens.
  - Minimum 44px touch targets enabled on mobile buttons.
  - `PctPill` strictly enforces 75.0% threshold coloring with tabular numerals.

### 3.2 Phase 2: Navigation Shell & Authentication Experience
- **Risk Level**: `MEDIUM` (Shell & Routing Context)
- **Target Files**:
  - `frontend/src/components/Shell.tsx`: Standardize `AppLayout`, unify desktop header and mobile drawer across Faculty, HOD, and Admin.
  - `frontend/src/pages/auth/Login.tsx`: Enhance split-screen hero, style OTP inputs with 2px cyan active rings, add radial timer, and encapsulate testing identity selector.
  - `frontend/src/pages/shared/AccessDenied.tsx` & `NotFound.tsx`: Style with Sovereign iconography and quick recovery buttons.
- **Success Criteria**:
  - Navigation is symmetrical and accessible across desktop, tablet, and mobile.
  - Skip-to-content links work smoothly on all layouts.
  - Passwordless email OTP verification works cleanly without layout jumps.

### 3.3 Phase 3: Core Operational Faculty Experience
- **Risk Level**: `HIGH` (Attendance Recording & Offline Sync)
- **Target Files**:
  - `frontend/src/pages/faculty/Today.tsx`: Implement new KPI metrics, spotlight lecture card, and status badges.
  - `frontend/src/pages/faculty/MarkAttendance.tsx`: Implement 48px touch toggles, Mode 1/2 switcher, search filter, topic field in sticky toolbar, and review confirmation modal.
  - `frontend/src/pages/faculty/Timetable.tsx`: Day tab switcher on mobile, batch pills.
  - `frontend/src/pages/faculty/History.tsx` & `Corrections.tsx`: Add 24h countdown chips and responsive card layouts.
- **Success Criteria**:
  - Faculty can complete a 60-student roll call in under 30 seconds using Mode 1.
  - Offline IndexedDB drafts persist properly across browser reloads.
  - Unsaved mark warning modal triggers if faculty attempts to leave without saving.

### 3.4 Phase 4: Departmental Leadership & Administrative Intelligence
- **Risk Level**: `MEDIUM` (Reporting & Administrative Matrix)
- **Target Files**:
  - `frontend/src/pages/hod/Dashboard.tsx`: Add division progress bars with 75.0% markers and defaulter risk table.
  - `frontend/src/pages/hod/Approvals.tsx`: Add multi-select batch approval toolbar and canned reasons.
  - `frontend/src/pages/shared/Reports.tsx`: Add PDF export with official GCOE Kolhapur letterhead and pagination.
  - `frontend/src/pages/admin/Students.tsx`: Add drag-and-drop CSV upload with validation preview.
  - `frontend/src/pages/admin/TimetableSetup.tsx`: Add visual conflict callouts on collision detection.
  - `frontend/src/pages/admin/AuditLog.tsx`: Add color-coded JSON state mutation diff inspector.
- **Success Criteria**:
  - Statutory defaulter reports strictly reflect `RULE-ATT-001` (75% threshold).
  - Audit log modal renders before/after diffs cleanly in green and red.

---

## 4. Verification & Quality Gates

Each phase transition requires passing the following automated validation checklist:

1. **Frontend Vitest Suite**:
   ```bash
   cd frontend
   npm test -- --run
   ```
2. **Backend Pytest Suite**:
   ```bash
   cd backend
   python -m pytest tests/test_email_config.py -v
   ```
3. **Database Integrity Verification**:
   ```powershell
   (Get-FileHash backend/db.sqlite3).Hash -eq "2F5E417DB92A408412F1B08652501DDA2FE19D191A7B694B67228D5065802293"
   ```
4. **Automated Playwright Multi-Viewport Verification Sweep**:
   - Zero horizontal overflow (`scrollWidth <= innerWidth`).
   - Zero console errors or network failures.
   - All interactive touch targets >= 44px on mobile.
