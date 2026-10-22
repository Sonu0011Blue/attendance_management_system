# Intelligent Change Workflow & Pre-Commit Discipline
## College Attendance Management System

This document outlines the standard engineering protocol for modifying code, database models, business rules, or deployment infrastructure.

---

## 1. The 5-Stage Change Protocol

```
+-----------------------------------------------------------------------------------+
| 1. DISCOVERY    | Search index for symbols, files, and routes                     |
| 2. SHOTGUN      | Run impact analysis to trace blast radius and risk rating       |
| 3. REVIEW RULES | Inspect statutory rules and execution flows                     |
| 4. TEST FIRST   | Execute recommended pytest suites and frontend build            |
| 5. VALIDATE     | Run validation script and verify protected SQLite hash          |
+-----------------------------------------------------------------------------------+
```

---

## 2. Step-by-Step Instructions

### Step 1: Discover Target & Context
Locate files and symbols using the fast codebase indexer:
```bash
python scripts/codebase/cli.py index search --symbol <symbol_name>
python scripts/codebase/cli.py index search --feature "<keyword>"
python scripts/codebase/cli.py index search --endpoint <api_route>
```

### Step 2: Run Shotgun Change Impact Analysis
Never edit code blindly. Run the change impact analysis:
```bash
python scripts/codebase/cli.py impact --symbol <symbol_name>
# or
python scripts/codebase/cli.py impact --file <relative_file_path>
```
Review:
- The assigned **Risk Level** (`LOW`, `MEDIUM`, `HIGH`, `CRITICAL`).
- The explicit **Risk Justification**.
- Direct & indirect dependents across Django apps and React components.
- The statutory business rules that govern this component.

### Step 3: Implement Targeted Changes
- Maintain documentation integrity: do not delete comments or docstrings unrelated to your change.
- Follow existing architecture conventions.
- Never weaken authorization checks or bypass statutory thresholds.

### Step 4: Run Prioritized Tests
Execute the exact verification commands recommended by the impact analysis report:
```bash
cd backend
python -m pytest <recommended_tests> -v
python manage.py check
```
If frontend files were modified:
```bash
cd frontend
npm run build
```

### Step 5: Regenerate Codebase Knowledge & Validate
Keep the codebase intelligence up to date:
```bash
python scripts/codebase/cli.py index rebuild
python scripts/codebase/cli.py graph rebuild
python scripts/codebase/cli.py validate
```

---

## 3. Git Commit & Review Discipline

Before staging any changes:
1. **Verify Database Invariant**:
   ```powershell
   powershell -Command "(Get-FileHash backend\db.sqlite3 -Algorithm SHA256).Hash; (Get-Item backend\db.sqlite3).Length"
   ```
   Must match SHA-256 `2F5E417DB92A408412F1B08652501DDA2FE19D191A7B694B67228D5065802293` and 688,128 bytes.
2. **Verify Secret Exclusion**:
   Confirm that `.env`, `email.txt`, or credentials are NOT staged (`git status`).
3. **Inspect Diff**:
   Review `git diff` to ensure changes are clean, focused, and free of extraneous edits.
