# API Error Catalog

**System:** College Attendance Management System (AMS)
**Standard:** RFC 7807 Aligned Centralized JSON Error Payloads
**Status:** `Verified`

---

## 1. Error Payload Structure

All API error responses adhere to the standard JSON structure:

```json
{
  "success": false,
  "error": {
    "code": "ERROR_CODE_STRING",
    "message": "Human-readable explanation of error.",
    "details": {}
  },
  "timestamp": "2026-10-23T14:30:00.000000Z"
}
```

---

## 2. Comprehensive Error Catalog

| HTTP Status | Error Code | Trigger Condition | Client Recovery Action |
|---|---|---|---|
| **400 Bad Request** | `VALIDATION_ERROR` | Required fields missing, invalid time range ($t_{\text{start}} \ge t_{\text{end}}$), or malformed email. | Display inline form validation message next to invalid field. |
| **400 Bad Request** | `INVALID_OTP` | Entered 6 digits do not match the active challenge hash. | Allow user to re-enter digits; prompt for new OTP if attempts exhausted. |
| **400 Bad Request** | `SCHEDULE_COLLISION` | Timetable slot or session clashes with an existing room, division, or faculty slot. | Prompt user to choose alternative room or timeslot, or provide override justification. |
| **401 Unauthorized** | `AUTHENTICATION_FAILED` | No authentication token/cookie provided or token has expired. | Redirect user to `/#/login` to initiate a fresh OTP challenge. |
| **403 Forbidden** | `PERMISSION_DENIED` | Faculty accessing administrative routes, or accessing divisions not assigned to them. | Redirect user to `/#/access-denied` with recovery link back to authorized area. |
| **404 Not Found** | `NOT_FOUND` | Session ID, student ID, or report division does not exist in database. | Render 404 recovery view or prompt user to select a valid entity. |
| **409 Conflict** | `PROTECTED_RELATION_ERROR` | Attempting to delete a lecture session that already has recorded student attendance. | Inform user that conducted sessions cannot be deleted; cancellation is required. |
| **409 Conflict** | `SYNC_CONFLICT` | Offline sync attempts to submit marks to a session that was locked, cancelled, or finalized. | Keep local draft safe in IndexedDB; prompt faculty to review conflict. |
| **429 Too Many Requests** | `THROTTLED` | Exceeded 3 OTP requests within a 15-minute window. | Display countdown timer informing user when next OTP can be requested. |
| **500 Server Error** | `SERVER_ERROR` | Unexpected database or backend execution crash. | Display generic institutional support contact; error is logged to backend file. |
