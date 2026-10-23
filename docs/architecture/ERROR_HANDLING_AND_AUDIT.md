# Error Handling and Audit Architecture

**System:** College Attendance Management System (AMS)
**Institution:** Government College of Engineering, Kolhapur
**Version:** 1.0.0
**Status:** `Verified`
**Date:** October 2026

---

## 1. Unified API Error Handling

The application implements a centralized error handler (`backend/apps/common/exceptions.py::custom_exception_handler`) to ensure that all DRF endpoints return predictable, structured error responses across all failure modes:

```json
{
  "success": false,
  "error": {
    "code": "VALIDATION_ERROR",
    "message": "Human-readable description of the constraint failure.",
    "details": {
      "field_name": ["Specific field error message."]
    }
  },
  "timestamp": "2026-10-23T14:30:00.000000Z"
}
```

### Standard Error Codes:
- `VALIDATION_ERROR` (HTTP 400): Form field validation errors, invalid dates, or malformed payloads.
- `AUTHENTICATION_FAILED` (HTTP 401): Missing, malformed, or expired OTP / authentication tokens.
- `PERMISSION_DENIED` (HTTP 403): User role lacks access to requested endpoint or division.
- `NOT_FOUND` (HTTP 404): Requested session, student, or academic record does not exist.
- `PROTECTED_RELATION_ERROR` (HTTP 409): Attempting to delete a record that has active foreign key dependencies (e.g. session with recorded attendance).
- `CONFLICT` (HTTP 409): Timetable schedule collisions or offline sync version mismatches.
- `SERVER_ERROR` (HTTP 500): Unhandled server exceptions (masked from client, logged to file).

---

## 2. Immutable Compliance Audit Ledger

The audit subsystem (`apps.audit`) provides an append-only, tamper-evident record of all sensitive actions taken within the system.

### 2.1 Audit Schema
```mermaid
classDiagram
    class AuditEntry {
        +int id PK
        +User actor FK
        +string action_type
        +string entity_name
        +string entity_id
        +json old_values
        +json new_values
        +string reason
        +string ip_address
        +datetime created_at
    }
```

### 2.2 Audited Operations:
1. **Attendance Marking & Submission**: Logs submitting faculty, session ID, student count, and timestamp.
2. **Attendance Corrections**: Logs whether correction was auto-approved (<24h) or approved by HOD, recording before/after mark changes.
3. **Session Cancellations & Rescheduling**: Logs mandatory cancellation/reschedule justification, old timeslot, and new timeslot.
4. **Session Deletions**: Restricts deletion strictly to `SCHEDULED` pre-attendance sessions, logging deleted session attributes.
5. **Student Status Transitions**: Logs changes between `ACTIVE`, `INACTIVE`, and `ARCHIVED`.

### 2.3 Immutability Guarantee
- `AuditEntryViewSet` is declared as a `ReadOnlyModelViewSet` (providing only `list` and `retrieve`).
- No `PUT`, `PATCH`, or `DELETE` operations are supported by the backend router.
