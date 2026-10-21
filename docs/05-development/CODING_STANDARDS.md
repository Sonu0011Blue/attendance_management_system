# Coding Standards & Architecture Conventions

**Document ID:** DEV-STD-001
**Project:** College Attendance Management System
**Date:** October 2026

---

## 1. General Principles

1. **Server-Authoritative Authority:** The server is the sole source of truth for calculations, access control, threshold compliance, and business logic. The client never calculates official attendance metrics.
2. **Conservative Defaults:** Never guess ambiguous academic data. If records are unrecorded or conflicting, mark state as `INCOMPLETE_RECORDS` and alert authorized personnel.
3. **Auditability First:** Mutating operations must log changes to `audit_entry` capturing actor, action, timestamp, old and new values.
4. **Preserve Referential Integrity:** Foreign keys must use `models.PROTECT` on academic master entities (`Department`, `Subject`, `Student`, `LectureSession`) to prevent accidental cascading deletion.

---

## 2. Python & Django Standards

### 2.1 Style & Formatting
- Code adheres to **PEP 8** style guidelines.
- Maximum line length is 100 characters for logic, 120 for strings/docstrings.
- Use explicit type annotations on service functions and analytical calculation methods.

### 2.2 Domain Separation
- **Fat Services, Thin Views:** Views and ViewSets are strictly responsible for request parsing, serializer validation, permission checking, and HTTP response formatting. Business workflows (e.g. attendance finalization, correction approvals, clash detection) belong in `<app>/services.py`.
- **Custom Exceptions:** Use domain exceptions defined in `apps.common.exceptions` (such as `ConflictError`, `ValidationError`) rather than raw Django or generic Python exceptions in service layers.

### 2.3 Database Queries
- Always use `select_related()` and `prefetch_related()` when fetching relational objects to avoid $N+1$ query issues.
- Never write raw SQL strings unless benchmarked and approved for institutional analytical reports.
- Ensure composite uniqueness constraints are defined at the model level via `Meta.constraints` (e.g., `UniqueConstraint(fields=['session', 'student'], name='unique_session_student_attendance')`).

---

## 3. Frontend & TypeScript Standards

### 3.1 Component Organization
- Page components live in `frontend/src/pages/<role>/`.
- Shared UI primitives (Buttons, Pills, Inputs, Modals) live in `frontend/src/components/ui.tsx`.
- Charts and specialized widgets live in `frontend/src/components/`.

### 3.2 State & API Wiring
- All mutating actions are centralized in `frontend/src/store/AppStore.tsx`.
- Never scatter ad-hoc `fetch()` calls across presentation components.
- Ensure every status display uses dual-coding (color **plus** text label).

---

## 4. Git & Commit Guidelines

- Commit messages follow conventional commits format:
  - `feat: add student CSV import progress reporting`
  - `fix: resolve division clash check on ad-hoc sessions`
  - `docs: update deployment checklist for Hostinger VPS`
  - `test: add edge case tests for 74.99% boundary condition`
- Never commit secrets, `.env` files, temporary databases, or build artifacts.
