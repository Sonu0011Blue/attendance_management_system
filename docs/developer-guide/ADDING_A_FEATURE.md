# Guide: Adding a New Feature to AMS

**System:** College Attendance Management System (AMS)
**Protocol:** Shotgun Impact Protocol Aligned (`AGENTS.md`)
**Status:** `Verified`

---

## 1. Five-Step Feature Development Lifecycle

```mermaid
flowchart LR
    Step1["1. Target Discovery<br/>(cli.py index search)"] --> Step2["2. Shotgun Analysis<br/>(cli.py impact)"]
    Step2 --> Step3["3. Implement & Test<br/>(Django & React)"]
    Step3 --> Step4["4. Targeted Pytests<br/>(pytest tests/ -v)"]
    Step4 --> Step5["5. Validate Graph<br/>(cli.py validate)"]
```

### Step 1: Discover Target & Context
Search the codebase index for existing models, viewsets, and frontend components:
```bash
python scripts/codebase/cli.py index search --feature "attendance report"
```

### Step 2: Run Shotgun Impact Analysis
Analyze the blast radius and affected business rules before modifying any file:
```bash
python scripts/codebase/cli.py impact --file backend/apps/attendance/views.py
```

### Step 3: Implement Code & Regression Tests
- Add model/service changes under `backend/apps/<domain>/`.
- Expose typed methods in `frontend/src/lib/api.ts`.
- Write dedicated automated tests in `backend/tests/test_<domain>.py`.

### Step 4: Run Validation Suite
Run targeted backend and frontend tests to ensure zero regressions:
```powershell
python -m pytest backend/tests/test_<domain>.py -v
npm test --prefix frontend -- --run
```

### Step 5: Rebuild Codebase Intelligence & Validate
```powershell
python scripts/codebase/cli.py index rebuild
python scripts/codebase/cli.py graph rebuild
python scripts/codebase/cli.py validate
```
