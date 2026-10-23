# Database Integrity & Invariant Protocol

**System:** College Attendance Management System (AMS)
**Status:** `Protected Invariant`

---

## 1. Protected Baseline Invariant

In accordance with Section 2.1 of `AGENTS.md`, `backend/db.sqlite3` is a protected institutional baseline asset.

| Metric | Target Specification |
|---|---|
| **File Path** | `backend/db.sqlite3` |
| **Mandatory SHA-256** | `2F5E417DB92A408412F1B08652501DDA2FE19D191A7B694B67228D5065802293` |
| **Mandatory Byte Size** | `688,128 bytes` |
| **Rule** | **NEVER overwrite, migrate against, seed, or delete this file.** |

---

## 2. Test Database Isolation

All automated tests (unit, integration, and Playwright E2E) run against:
- In-memory SQLite: `sqlite3://:memory:` via `pytest-django`.
- Transient test schemas: Isolated from the filesystem baseline.

To verify database integrity at any time:
```powershell
Get-FileHash backend/db.sqlite3 -Algorithm SHA256; (Get-Item backend/db.sqlite3).Length
```

---

## 3. Referential Constraints & Foreign Key Protection

1. **Session Deletion Guard**:
   Attempting to delete a `LectureSession` with existing `AttendanceRecord` children raises Django `ProtectedError`, intercepted by the custom exception handler to return HTTP 409 Conflict with code `PROTECTED_RELATION_ERROR`.
2. **Attendance Uniqueness**:
   `unique_together = ('session', 'student')` prevents double-marking a student in a single lecture session.
3. **Audit Immutability**:
   `audit_auditentry` contains no foreign key cascades that delete audit entries upon user or student removal (`on_delete=models.SET_NULL`).
