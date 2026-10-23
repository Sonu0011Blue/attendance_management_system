# Developer Codebase Guide

**System:** College Attendance Management System (AMS)
**Status:** `Verified`

---

## 1. Architectural Map

```mermaid
flowchart LR
    subgraph BackendArchitecture ["backend/apps/"]
        Acc["accounts/ -> User, OTP, Token, RBAC"]
        Acad["academics/ -> Department, Semester, Division"]
        Stud["students/ -> Student, Bulk Import"]
        Time["timetable/ -> TimetableSlot, LectureSession, Clash Engine"]
        Att["attendance/ -> AttendanceRecord, SessionState, Calculator"]
        Corr["corrections/ -> CorrectionRequest, 24h Approval Flow"]
        Sync["synchronization/ -> SyncBatch, Conflict Handler"]
        Rep["reports/ -> PDF, DOCX, CSV Builders"]
        Aud["audit/ -> AuditEntry Immutable Ledger"]
    end

    subgraph FrontendArchitecture ["frontend/src/"]
        Pages["pages/ -> Role Isolated Views"]
        Lib["lib/ -> api.ts, format.ts, offlineStorage.ts"]
        Components["components/ -> ui.tsx, Shell.tsx, ErrorBoundary.tsx"]
        Store["store/ -> AppStore.tsx Context & Locks"]
    end

    FrontendArchitecture --> BackendArchitecture
```

---

## 2. Key Developer Subsystems

1. **Shotgun Impact Engine (`scripts/codebase/cli.py`)**:
   - `python scripts/codebase/cli.py impact --symbol <symbol_name>`: Analyzes blast radius, dependents, and tests before modifying code.
   - `python scripts/codebase/cli.py validate`: Verifies database hash, secret exclusion, and graph schemas.
2. **Protected Baseline Rule**:
   - `backend/db.sqlite3` must never be altered or migrated. All tests must use in-memory SQLite (`:memory:`).
