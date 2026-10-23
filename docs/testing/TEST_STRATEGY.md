# Test Strategy & Quality Architecture

**System:** College Attendance Management System (AMS)
**Test Frameworks:** Pytest 9.1+ (Backend), Vitest 2.1+ & JSDOM 25+ (Frontend), Playwright Headless Chromium (E2E)
**Status:** `Verified`

---

## 1. Testing Pyramid

```mermaid
flowchart TD
    E2E["Playwright Browser E2E Tests (5 Tests / 14 Routes)<br/>Real Chromium Browser, Live Django Server, Screenshots & Downloads"]
    Contract["Integration & Contract Tests (34 Vitest + 38 API Coverage)<br/>Navigation Guards, Formats, RBAC Matrix"]
    Unit["Backend Unit & Calculation Tests (236 Pytest)<br/>75% Threshold, Collision Engine, Offline Sync, Rollover"]

    E2E --> Contract --> Unit
```

---

## 2. Test Execution Commands

### 2.1 Complete Backend Pytest Suite (236 Tests)
```powershell
python -m pytest backend/tests/ -q --no-header
```
*Expected: 236 passed, 3 warnings in ~77 seconds.*

### 2.2 Playwright Browser E2E Test Suite (5 Tests / 14 Routes)
```powershell
python -m pytest backend/tests/test_playwright_e2e_verification.py -v
```
*Expected: 5 passed in ~25 seconds, generating 42 screenshots in `test-results/e2e/screenshots/`.*

### 2.3 Frontend Vitest Suite (34 Tests)
```powershell
npm test --prefix frontend -- --run
```
*Expected: 34 passed across 6 test files in ~6 seconds.*

### 2.4 Frontend Production Build & Typecheck
```powershell
npm run build --prefix frontend
```
*Expected: `tsc --noEmit` 0 errors; Vite bundle built in ~7 seconds.*

### 2.5 Codebase Intelligence & Invariant Validation
```powershell
python scripts/codebase/cli.py validate
```
*Expected: Database hash verified, zero secrets, valid graph (`READY`).*
