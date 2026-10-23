# AMS Developer Testing Guide

This guide details how developers and QA engineers can execute, author, and debug automated tests across backend, frontend, and end-to-end tiers in the College Attendance Management System.

---

## 1. Automated Testing Pyramid

The Attendance Management System test harness is organized into three distinct tiers:

```
          / \
         /   \      E2E Playwright Tests (5 Suites, Multi-Role, 14 Routes)
        /     \
       /-------\
      /         \   Frontend Vitest Unit/Component Tests (34 Unit Tests)
     /           \
    /-------------\
   /               \  Backend Pytest Suites (236 Tests: Unit, RBAC, Concurrency)
  /_________________\
```

---

## 2. Backend Testing (`backend/tests/`)

### 2.1 Test Environment & Invariants
- **Database Safety**: Pytest executes exclusively against an **in-memory SQLite database** or an isolated temporary database. **NEVER** run tests directly against `backend/db.sqlite3`.
- Django settings module: `config.settings`.
- Test runner: `pytest` with `pytest-django`.

### 2.2 Running Backend Tests

```powershell
cd backend

# Run the complete test suite (236 tests)
python -m pytest tests/ -v

# Run with coverage report
python -m pytest tests/ --cov=apps --cov-report=term-missing

# Run a specific domain test file
python -m pytest tests/test_attendance.py -v

# Run concurrency and SQLite locking tests
python -m pytest tests/test_timetable_concurrency.py -v

# Run authentication and RBAC permissions tests
python -m pytest tests/test_accounts.py tests/test_rbac.py -v

# Run statutory attendance calculation tests (75% threshold)
python -m pytest tests/test_calculation.py -v
```

### 2.3 Writing a Backend Test
All test cases should follow the Arrange-Act-Assert pattern. Example:

```python
import pytest
from apps.attendance.models import AttendanceRecord, AttendanceStatus
from apps.attendance.services import calculate_student_attendance

@pytest.mark.django_db
def test_statutory_75_percent_threshold(student_factory, session_factory):
    """Verify RULE-ATT-001: Students below 75% are flagged as deficient."""
    # Arrange
    student = student_factory()
    for _ in range(3):
        s = session_factory()
        AttendanceRecord.objects.create(session=s, student=student, status=AttendanceStatus.PRESENT)
    for _ in range(2):
        s = session_factory()
        AttendanceRecord.objects.create(session=s, student=student, status=AttendanceStatus.ABSENT)

    # Act: 3 present out of 5 total = 60.0%
    metric = calculate_student_attendance(student.id)

    # Assert
    assert metric['percentage'] == 60.0
    assert metric['is_deficient'] is True
```

---

## 3. Frontend Testing (`frontend/src/`)

### 3.1 Test Framework
- **Runner**: Vitest 1.x
- **DOM Simulation**: jsdom
- **Assertion Library**: `@testing-library/react` and `@testing-library/jest-dom`

### 3.2 Running Frontend Tests

```powershell
cd frontend

# Run all component and unit tests (34 tests)
npm test

# Run tests in watch mode
npm run test:watch

# Run tests with coverage
npm run test:coverage
```

### 3.3 Writing a Frontend Component Test
When testing components that interact with IndexedDB drafts or authentication:

```typescript
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { AttendanceMarkingCockpit } from '@/pages/faculty/AttendanceMarkingCockpit';
import { AppProvider } from '@/store/AppStore';

describe('AttendanceMarkingCockpit Draft Persistence', () => {
  it('preserves offline mark state when toggled', async () => {
    render(
      <AppProvider>
        <AttendanceMarkingCockpit sessionId="session-123" />
      </AppProvider>
    );

    const toggleBtn = await screen.findByRole('button', { name: /toggle PRN-001/i });
    fireEvent.click(toggleBtn);

    await waitFor(() => {
      expect(screen.getByText(/unsaved draft/i)).toBeInTheDocument();
    });
  });
});
```

---

## 4. Playwright End-to-End (E2E) Browser Verification

### 4.1 Prerequisites
Before launching Playwright E2E tests, ensure both backend and frontend servers are running locally:

**Terminal 1 (Backend):**
```powershell
cd backend
python manage.py runserver 127.0.0.1:8000
```

**Terminal 2 (Frontend):**
```powershell
cd frontend
npm run dev
# Running on http://localhost:5173
```

### 4.2 Executing Playwright Tests

```powershell
cd frontend

# Run complete Playwright test suite headlessly
npx playwright test

# Run in UI interactive mode
npx playwright test --ui

# Run a specific spec
npx playwright test tests/e2e/faculty_attendance_flow.spec.ts

# Generate HTML execution report
npx playwright show-report
```

### 4.3 Viewport & Artifact Configuration
Playwright tests are configured to verify cross-device layouts and capture audit evidence:
- **Desktop**: 1920×1080 (Admin & HOD analytics views)
- **Tablet**: 1024×768 (Faculty classroom roster views)
- **Mobile**: 375×812 (Quick OTP authentication views)
- **Screenshots**: Automatically saved to `frontend/test-results/` on failure or explicitly tagged checkpoints.

---

## 5. Pre-Commit Quality Checklist

Before submitting code changes for review, developers must run the following sequence:

1. **Backend Lint & Static Check**:
   ```powershell
   cd backend
   python manage.py check
   ```
2. **Backend Automated Tests**:
   ```powershell
   python -m pytest tests/ -v
   ```
3. **Frontend Automated Tests & Typecheck**:
   ```powershell
   cd ../frontend
   npm run build
   npm test
   ```
4. **Shotgun Intelligence & Index Update**:
   ```powershell
   cd ..
   python scripts/codebase/cli.py index rebuild
   python scripts/codebase/cli.py graph rebuild
   python scripts/codebase/cli.py validate
   ```
