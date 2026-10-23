# Coding Conventions & Engineering Guidelines

**System:** College Attendance Management System (AMS)
**Status:** `Verified`

---

## 1. Backend Python & Django Standards
- **Python Version**: Python 3.11+.
- **PEP 8 Compliance**: 4 spaces indentation, max line length 100 characters for logic.
- **Explicit Exception Handling**: Never catch broad `Exception` in serializers or services. Catch specific exceptions (`ObjectDoesNotExist`, `ValidationError`, `DatabaseError`).
- **N+1 Query Elimination**: ViewSet querysets must use `select_related(...)` and `prefetch_related(...)` on related foreign keys (e.g. `select_related('division', 'subject', 'faculty', 'room', 'lifecycle_state')`).

---

## 2. Frontend React & TypeScript Standards
- **React Version**: React 18+ Single Page Application with functional components and hooks.
- **Strict Typing**: Zero unvetted `any` types. All API payloads must use typed interfaces in `frontend/src/lib/api.ts`.
- **Awaited Asynchronous Persistence**: Any operation that writes to IndexedDB must be explicitly awaited before triggering router navigation (`await handleSaveDraft()`).
- **Accessible Headers**: Use semantic headings (`<h1>`, `<h2>`) and stable accessible text selectors.
