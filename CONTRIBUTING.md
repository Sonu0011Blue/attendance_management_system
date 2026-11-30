# Contributing to College Attendance Management System (AMS)

Thank you for contributing to the College Attendance Management System (AMS) engineered for **Government College of Engineering (GCOE), Kolhapur**. This project enforces strict engineering standards to ensure high reliability, security, and statutory compliance.

---

## 1. Protected Invariants (DO NOT VIOLATE)

1. **Protected Database Invariant**:
   - `backend/db.sqlite3` is a production baseline with expected SHA-256 hash `2F5E417DB92A408412F1B08652501DDA2FE19D191A7B694B67228D5065802293` and size `688,128 bytes`.
   - **NEVER** run migrations, seed data, run automated tests, or modify this file. All testing must use isolated in-memory databases.
2. **Server-Authoritative Calculation**:
   - Never relocate business logic, RBAC checks, or attendance percentage calculation to the frontend client. The backend is the single source of truth.
3. **No Secrets or Ephemeral Dumps in Git**:
   - Never commit `.env` files, API keys, credentials, or transient test run artifacts.
4. **Preserve Git History**:
   - Never force-push (`git push -f`) or amend commits previously pushed to `main`.

---

## 2. Engineering Workflow (Shotgun Impact Protocol)

Before implementing any non-trivial change, contributors must execute the 5-step protocol:

```
[1. Target Discovery] -> [2. Shotgun Impact Analysis] -> [3. Controlled Edit] -> [4. Targeted Tests] -> [5. Validation]
```

### Step 1: Discover Target via Codebase Index
Search for relevant symbols, endpoints, and file responsibilities:
```bash
python scripts/codebase/cli.py index search --symbol calculate_student_attendance
python scripts/codebase/cli.py index search --endpoint /api/v1/attendance/sessions/
```

### Step 2: Run Shotgun Graph Impact Analysis
Analyze blast radius, dependent components, relevant tests, and risk classification:
```bash
python scripts/codebase/cli.py impact --symbol calculate_student_attendance
python scripts/codebase/cli.py impact --file backend/apps/attendance/views.py
```

### Step 3: Implement Focused Changes
Make minimal, atomic modifications adhering to [Coding Conventions](docs/developer-guide/CODING_CONVENTIONS.md).

### Step 4: Run Targeted & Full Tests
```bash
cd backend
python -m pytest tests/ -v
python manage.py check

cd ../frontend
npm test
npm run build
```

### Step 5: Regenerate Codebase Intelligence & Validate
```bash
python scripts/codebase/cli.py index rebuild
python scripts/codebase/cli.py graph rebuild
python scripts/codebase/cli.py validate
```

---

## 3. Git Commit Standards

Commits must follow the **Conventional Commits** specification:

- `feat(attendance): add batch selection filter in cockpit`
- `fix(timetable): resolve sqlite busy locking in concurrent booking`
- `test(e2e): complete Playwright verification and remediate defects`
- `docs(api): document 24h hybrid correction endpoint`
- `refactor(academics): simplify semester promotion queryset`

---

## 4. Documentation & Architectural References

- [System Overview & Architecture](docs/architecture/SYSTEM_OVERVIEW.md)
- [Software Requirements Specification (SRS)](docs/requirements/SRS.md)
- [Complete Diagrams Index (12 Mermaid Diagrams)](docs/diagrams/README.md)
- [REST API Reference](docs/api/API_REFERENCE.md)
- [Data Dictionary & ERD](docs/data/DATA_DICTIONARY.md)
- [Developer Testing Guide](docs/developer-guide/TESTING_GUIDE.md)
- [How to Add a Feature](docs/developer-guide/ADDING_A_FEATURE.md)

---

## 5. Branch Protection & Required CI Checks

Repository administrators should enable branch protection on `main` with:
- Require a pull request before merging (no direct pushes to `main`, no force-pushes, no branch deletion).
- Require status checks to pass before merging:
  - `validate-and-test` (Codebase Intelligence validation, Django checks, backend SQLite & PostgreSQL suites)
  - `frontend-build` (TypeScript typecheck, Vitest unit tests, Vite production build)
  - `browser-acceptance` (Playwright Chromium E2E acceptance suite)
- Require branches to be up to date before merging.
