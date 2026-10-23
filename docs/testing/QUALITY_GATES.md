# Institutional Quality Gates Specification

**System:** College Attendance Management System (AMS)
**Status:** `Active Enforced Baseline`

---

## 1. Automated Release Gate Checklist

Before any code modification can be committed, merged, or deployed, it must satisfy all 5 mandatory quality gates:

```mermaid
flowchart LR
    Gate1["1. Database Invariant<br/>SHA-256 Match & Size"] --> Gate2["2. Backend Pytest<br/>236 / 236 Passing"]
    Gate2 --> Gate3["3. Frontend Vitest<br/>34 / 34 Passing"]
    Gate3 --> Gate4["4. Production Build<br/>tsc 0 errors & Vite Build"]
    Gate4 --> Gate5["5. Codebase Validate<br/>0 Secrets & Valid Graph"]
    Gate5 --> ReleaseReady["Release Gate: READY"]
```

### Gate 1: Protected Database Invariant
- **Target**: `backend/db.sqlite3`
- **Rule**: Must retain SHA-256 `2F5E417DB92A408412F1B08652501DDA2FE19D191A7B694B67228D5065802293` and length `688,128 bytes`. Zero writes permitted against this file.

### Gate 2: Zero Backend Test Regressions
- **Target**: `python -m pytest backend/tests/ -q --no-header`
- **Rule**: All 236 tests must pass. Zero failures or unhandled exceptions permitted.

### Gate 3: Zero Frontend Test Regressions
- **Target**: `npm test --prefix frontend -- --run`
- **Rule**: All 34 tests across 6 files must pass.

### Gate 4: Zero TypeScript Compilation Errors
- **Target**: `npm run build --prefix frontend`
- **Rule**: `tsc --noEmit` must exit with code 0. Vite must generate clean bundles under `frontend/dist/`.

### Gate 5: Secret Sanitization & Codebase Integrity
- **Target**: `python scripts/codebase/cli.py validate`
- **Rule**: Zero API keys or private tokens detected in code or logs.
