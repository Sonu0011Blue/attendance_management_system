# AMS Full-Stack Integration Matrix

**Project:** Government College of Engineering, Kolhapur — Attendance Management System
**Phase:** 3 — Full-Stack Integration
**Date:** 2026-10-23
**Backend Baseline:** Django 5.2 + DRF — 78/78 tests passing
**Frontend Baseline:** Vite + React 18 + TypeScript — 25/25 tests passing

> [!IMPORTANT]
> The backend is the single source of truth for all institutional data. The frontend is a presentation layer only. This matrix maps every user-facing workflow to its authoritative backend implementation.

---

## Status Legend

| Status | Meaning |
|--------|---------|
| ✅ `INTEGRATED` | Frontend correctly connected to backend; end-to-end verified |
| 🔶 `PARTIAL` | Backend exists, frontend partially connected; gaps documented |
| 🔴 `GAP` | Backend exists but frontend uses mock/local data only |
| ⚪ `NOT IMPLEMENTED` | No backend implementation; UI is frontend-only |

---

## 1. Authentication & Session Workflows

| Workflow | Frontend Entry | API Client | Backend Endpoint | Method | Auth | Offline | Status |
|----------|---------------|------------|-----------------|--------|------|---------|--------|
| Request OTP | `Login.tsx` → `sendCode()` | `authApi.requestOtp(email)` | `/api/v1/auth/otp/request/` | POST | None (AllowAny) | No | ✅ INTEGRATED |
| Verify OTP + Login | `Login.tsx` → `verify()` | `authApi.verifyOtp(email, otp)` | `/api/v1/auth/otp/verify/` | POST | None (AllowAny) | No | ✅ INTEGRATED |
| Get Current User | `AppStore.tsx` startup | `authApi.getCurrentUser()` | `/api/v1/auth/me/` | GET | Token/Session | No | ✅ INTEGRATED |
| Role-based routing | `App.tsx` `RequireRole` | Reads localStorage user | — | — | Client-side | — | 🔶 PARTIAL |
| Logout | `Shell.tsx` → `signOut()` | `authApi.logout()` | `/api/v1/auth/logout/` | POST | Session | No | ✅ INTEGRATED |
| Session expiry detection | `AppStore.tsx` startup verify | `authApi.getCurrentUser()` | `/api/v1/auth/me/` | GET | Session | No | ✅ INTEGRATED (Phase 3 fix) |
| CSRF protection | `api.ts` `apiRequest()` | `csrftoken` cookie injection | Django `CsrfViewMiddleware` | — | All mutations | — | ✅ INTEGRATED |

**Integration Notes:**
- `RequireRole` guards in `App.tsx` are supplementary UI controls only — server enforces RBAC on every endpoint
- Token stored in HttpOnly `ams_token` cookie (not localStorage) — XSS safe
- Startup session verification added in Phase 3 to catch stale localStorage state

---

## 2. Faculty Workflows

### 2a. Today's Schedule

| Workflow | Frontend Entry | API Client | Backend Endpoint | Method | Auth | Offline | Status |
|----------|---------------|------------|-----------------|--------|------|---------|--------|
| Load today's sessions | `Today.tsx` `useEffect` | `timetableApi.getSessions()` via `refreshSessions` | `/api/v1/timetable/sessions/` | GET | Faculty | Queue | ✅ INTEGRATED |
| Show pending sync badge | `Today.tsx` | `getAllPendingOperations()` (IndexedDB) | — | — | — | IndexedDB | ✅ INTEGRATED |
| Trigger manual sync | `Today.tsx` → `syncPending()` | `syncApi.syncAttendance()` | `/api/v1/sync/attendance/` | POST | Faculty | Online | ✅ INTEGRATED |
| Cancel session | `Today.tsx` → `cancelSession()` | `timetableApi.cancelSession()` | `/api/v1/timetable/sessions/{id}/cancel/` | POST | Faculty | No | ✅ INTEGRATED |

**Known Gaps (Phase 3 Fixed):**
- `TODAY` was hardcoded to `'2026-10-20'` — fixed to use `new Date().toISOString().slice(0, 10)`
- `facultyId` mapping was hardcoded to `'f-patil'` — fixed to use backend `item.faculty` ID

### 2b. Attendance Marking

| Workflow | Frontend Entry | API Client | Backend Endpoint | Method | Auth | Offline | Status |
|----------|---------------|------------|-----------------|--------|------|---------|--------|
| Load session roster | `MarkAttendance.tsx` | `attendanceApi.getSessionRoster(id)` | `/api/v1/attendance/sessions/{id}/roster/` | GET | Faculty (own sessions) | No | ✅ INTEGRATED |
| Save draft (offline-safe) | `MarkAttendance.tsx` → `saveDraft()` | IndexedDB persist → `syncApi.syncAttendance()` | `/api/v1/sync/attendance/` | POST | Faculty | IndexedDB + queue | ✅ INTEGRATED |
| Submit attendance | `MarkAttendance.tsx` → `submitSession()` | `attendanceApi.submitAttendance()` | `/api/v1/attendance/sessions/{id}/submit/` | POST | Faculty (own sessions) | Queue | ✅ INTEGRATED |
| Recover offline draft | `AppStore.tsx` mount `useEffect` | `getAllPendingOperations()` (IndexedDB) | — | — | — | IndexedDB | ✅ INTEGRATED |
| Idempotent sync | `syncSlice.ts` | `syncApi.syncAttendance({idempotency_key})` | `/api/v1/sync/attendance/` | POST | Faculty | Online | ✅ INTEGRATED |
| 409 conflict handling | `syncSlice.ts` | HTTP 409 → `status: 'conflict'` in IndexedDB | — | — | — | Preserved | ✅ INTEGRATED |
| Mode 1 / Mode 2 | `MarkAttendance.tsx` | Encoded in `SubmitAttendancePayload.mode` | Request body field | — | — | — | ✅ INTEGRATED |

**Integration Notes:**
- Session state mapping fixed: `INCOMPLETE_RECORDS` → `incomplete`, `FINALIZED` → `finalized`
- Student IDs validated before submission (prevents `student_id <= 0` errors — RULE-ATT-004)
- Authoritative student IDs come from backend roster response

### 2c. Timetable & History

| Workflow | Frontend Entry | API Client | Backend Endpoint | Method | Auth | Offline | Status |
|----------|---------------|------------|-----------------|--------|------|---------|--------|
| View faculty timetable | `Timetable.tsx` | `timetableApi.getSlots()` via `refreshSlots` | `/api/v1/timetable/slots/` | GET | Faculty | No | ✅ INTEGRATED |
| View session history | `History.tsx` | `timetableApi.getSessions()` via `refreshSessions` | `/api/v1/timetable/sessions/` | GET | Faculty | No | ✅ INTEGRATED |

### 2d. Corrections

| Workflow | Frontend Entry | API Client | Backend Endpoint | Method | Auth | Offline | Status |
|----------|---------------|------------|-----------------|--------|------|---------|--------|
| Request correction | `Corrections.tsx` / `MarkAttendance.tsx` → `requestCorrection()` | `correctionsApi.requestCorrection()` | `/api/v1/corrections/request/` | POST | Faculty (own sessions) | No | ✅ INTEGRATED |
| View own corrections (list) | `Corrections.tsx` | `correctionsApi.getRequests()` | `/api/v1/corrections/requests/` | GET | Faculty | No | ✅ INTEGRATED (Phase 3 fix) |

---

## 3. HOD Workflows

| Workflow | Frontend Entry | API Client | Backend Endpoint | Method | Auth | Offline | Status |
|----------|---------------|------------|-----------------|--------|------|---------|--------|
| Department attendance summary | `Dashboard.tsx` | `attendanceApi.getDivisionSummary(divId)` | `/api/v1/attendance/divisions/{id}/summary/` | GET | HOD | No | 🔶 PARTIAL |
| Division list for dropdown | `Dashboard.tsx` | `academicsApi.getDivisions()` | `/api/v1/academics/divisions/` | GET | HOD | No | ✅ INTEGRATED |
| Defaulter list | `Dashboard.tsx` | `attendanceApi.getDivisionSummary()` response | `/api/v1/attendance/divisions/{id}/summary/` | GET | HOD | No | 🔶 PARTIAL |
| Review correction (approve/reject) | `Approvals.tsx` | `correctionsApi.reviewCorrection()` | `/api/v1/corrections/requests/{id}/review/` | POST | HOD | No | ✅ INTEGRATED (Phase 3 fix) |
| List pending corrections | `Approvals.tsx` | `correctionsApi.getRequests({status:'PENDING'})` | `/api/v1/corrections/requests/` | GET | HOD | No | ✅ INTEGRATED (Phase 3 fix) |
| Download monthly PDF report | `Reports.tsx` | `reportsApi.getMonthlyPdfUrl()` + `downloadReport()` | `/api/v1/reports/monthly/pdf/` | GET | HOD | No | ✅ INTEGRATED |
| Download monthly CSV report | `Reports.tsx` | `reportsApi.getMonthlyCsvUrl()` + `downloadReport()` | `/api/v1/reports/monthly/csv/` | GET | HOD | No | ✅ INTEGRATED |
| Download deficiency CSV | `Reports.tsx` | `reportsApi.getDeficiencyCsvUrl()` + `downloadReport()` | `/api/v1/reports/deficiency/csv/` | GET | HOD | No | ✅ INTEGRATED |

**HOD Dashboard Note:** The KPI cards and student table in `Dashboard.tsx` partially use backend data (division summary API is called) but fall back to seeded mock students for display. This is `PARTIAL` — the authoritative deficiency data comes from the backend division summary, but the student-level display table is still populated from mock seed.

---

## 4. Admin Workflows

| Workflow | Frontend Entry | API Client | Backend Endpoint | Method | Auth | Offline | Status |
|----------|---------------|------------|-----------------|--------|------|---------|--------|
| List students | `Students.tsx` | `studentsApi.getStudents()` via `refreshStudents` | `/api/v1/students/records/` | GET | Admin | No | ✅ INTEGRATED |
| Import students (CSV/Excel) | `Students.tsx` → `importStudents()` | `studentsApi.importFile(file)` | `/api/v1/students/import/` | POST | Admin | No | ✅ INTEGRATED |
| Change student status | `Students.tsx` → `setStudentStatus()` | `studentsApi.updateStatus()` | `/api/v1/students/records/{id}/` | PATCH | Admin | No | ✅ INTEGRATED |
| List timetable slots | `TimetableSetup.tsx` | `timetableApi.getSlots()` via `refreshSlots` | `/api/v1/timetable/slots/` | GET | Admin | No | ✅ INTEGRATED |
| Create timetable slot | `TimetableSetup.tsx` → `handleCreateSlot()` | `timetableApi.createSlot()` | `/api/v1/timetable/slots/` | POST | Admin | No | ✅ INTEGRATED (Phase 3 fix) |
| Divisions dropdown | `TimetableSetup.tsx` | `academicsApi.getDivisions()` | `/api/v1/academics/divisions/` | GET | Admin | No | ✅ INTEGRATED (Phase 3 fix) |
| Subjects dropdown | `TimetableSetup.tsx` | `academicsApi.getSubjects()` | `/api/v1/academics/subjects/` | GET | Admin | No | ✅ INTEGRATED (Phase 3 fix) |
| Rooms dropdown | `TimetableSetup.tsx` | `roomsApi.getRooms()` | `/api/v1/rooms/rooms/` | GET | Admin | No | ✅ INTEGRATED (Phase 3 fix) |
| Faculty dropdown | `TimetableSetup.tsx` | `facultyApi.getFaculty()` | `/api/v1/auth/users/?role=FACULTY` | GET | Admin | No | ✅ INTEGRATED (Phase 3 fix) |
| Academic year selection | `TimetableSetup.tsx` | `academicsApi.getAcademicYears()` | `/api/v1/academics/academic-years/` | GET | Admin | No | ✅ INTEGRATED (Phase 3 fix) |
| View audit log | `AuditLog.tsx` | `auditApi.getAuditEntries()` | `/api/v1/audit/logs/` | GET | Admin | No | ✅ INTEGRATED (Phase 3 fix) |
| Download audit CSV | `AuditLog.tsx` | Client-side `toCsv()` + `downloadFile()` | — | — | — | — | ⚪ NOT IMPLEMENTED (backend) |
| HOD reports | `Reports.tsx` | `reportsApi.*` | `/api/v1/reports/*` | GET | HOD/Admin | No | ✅ INTEGRATED |

---

## 5. Offline Synchronization

| Scenario | Mechanism | Status |
|----------|-----------|--------|
| Draft persistence across reloads | IndexedDB `pending_operations` store | ✅ INTEGRATED |
| Idempotency (duplicate delivery prevention) | UUID `idempotency_key` in sync payload | ✅ INTEGRATED |
| Cross-user leakage prevention | Operations scoped by `userEmail` | ✅ INTEGRATED |
| Reconnect auto-retry | `syncPending()` called on session restore | ✅ INTEGRATED |
| 409 conflict handling | `conflictDetails` stored in IndexedDB, `status: 'conflict'` | ✅ INTEGRATED |
| Auth expiry before retry | `lastErrorCategory: 'AUTH'` gates auto-retry | ✅ INTEGRATED |
| Concurrent sync prevention | Web Locks API (`withSyncLock`) | ✅ INTEGRATED |
| Server-authoritative state after sync | Roster refresh after successful sync | ✅ INTEGRATED |

---

## 6. API Contract Summary

| API Section | Base Path | Frontend Module | Contract Source |
|-------------|-----------|----------------|----------------|
| Authentication | `/api/v1/auth/` | `authApi` | `accounts/views.py` |
| Attendance | `/api/v1/attendance/` | `attendanceApi` | `attendance/views.py` |
| Timetable | `/api/v1/timetable/` | `timetableApi` | `timetable/views.py` |
| Corrections | `/api/v1/corrections/` | `correctionsApi` | `corrections/views.py` |
| Sync | `/api/v1/sync/` | `syncApi` | `synchronization/views.py` |
| Students | `/api/v1/students/` | `studentsApi` | `students/views.py` |
| Reports | `/api/v1/reports/` | `reportsApi` | `reports/views.py` |
| Audit | `/api/v1/audit/logs/` | `auditApi` | `audit/views.py` |
| Academics | `/api/v1/academics/` | `academicsApi` | `academics/views.py` |
| Rooms | `/api/v1/rooms/rooms/` | `roomsApi` | `rooms/views.py` |
| Faculty (users) | `/api/v1/auth/users/` | `facultyApi` | `accounts/views.py` |

---

## 7. Identified Gaps & Resolutions

| Gap ID | Description | Priority | Resolution |
|--------|------------|----------|-----------|
| GAP-1 | `auditApi` called `/audit/` instead of `/audit/logs/` | HIGH | Fixed in `api.ts` |
| GAP-2 | `addSlot` used hardcoded `division:1, subject:1, room:1, faculty:1` | HIGH | Fixed in `TimetableSetup.tsx` |
| GAP-3 | HOD `Approvals.tsx` read only mock corrections | HIGH | Fixed — fetches from backend |
| GAP-4 | Faculty `Corrections.tsx` read only mock corrections | HIGH | Fixed — fetches from backend |
| GAP-5 | `requestCorrection` / `decideCorrection` silently swallowed errors | MEDIUM | Surfaces errors; reloads server state |
| GAP-6 | Reports client-preview used mock data | MEDIUM | Download uses backend; preview labeled |
| GAP-7 | `TODAY` hardcoded to `'2026-10-20'` | HIGH | Fixed to `new Date().toISOString().slice(0,10)` |
| GAP-8 | `refreshSessions` hardcoded `facultyId: 'f-patil'` | MEDIUM | Fixed to use `item.faculty` |
| GAP-9 | `RequireRole` trusted stale localStorage only | MEDIUM | Added startup server verification |
| GAP-10 | HOD `decideCorrection` was mock-only | MEDIUM | Replaced with direct API call |
| GAP-11 | TimetableSetup dropdowns missing backend data | HIGH | Fixed — fetches divisions/subjects/rooms/faculty |
| GAP-12 | `api.ts` missing `roomsApi`, `facultyApi`, subjects/years | HIGH | Added to `api.ts` |
| GAP-13 | `INCOMPLETE_RECORDS` → `incomplete_records` mapping error | MEDIUM | Fixed state mapping |
| GAP-14 | HOD Dashboard hardcoded fallback division IDs | MEDIUM | Removed hardcoded fallback |

---

## 8. Remaining Gaps (Not Implemented in Backend)

| Feature | Status | Reason |
|---------|--------|--------|
| Admin audit CSV download | ⚪ NOT IMPLEMENTED | No backend CSV export for audit; client-side CSV is provided as interim |
| HOD student-level dashboard table | ⚪ PARTIAL | Backend division summary provides aggregated data; per-student display still uses local state |
| Faculty reminder notifications | ⚪ NOT IMPLEMENTED | Backend `notifications` app exists but no frontend trigger endpoint defined |
| Real-time session updates | ⚪ NOT IMPLEMENTED | No WebSocket; polling via `refreshSessions` is the mechanism |

---

## 9. Security Verification

| Requirement | Implementation | Status |
|-------------|---------------|--------|
| Server-side auth on every protected endpoint | DRF `IsAuthenticated` default + role permissions | ✅ |
| CSRF protection for mutations | `csrftoken` cookie → `X-CSRFToken` header | ✅ |
| HttpOnly session cookie (no token in localStorage) | `ams_token` cookie set server-side | ✅ |
| Faculty cannot access HOD/Admin data | `IsHODRole`, `IsAdminRole` permission classes | ✅ |
| Object-level access for sessions | Faculty can only roster/submit own sessions | ✅ |
| No secrets in source code | `.env` excluded, no hardcoded keys | ✅ |
| No stale role after expiry | Startup session verification added | ✅ |

---

## 10. Database Integrity

| Check | Value |
|-------|-------|
| SHA-256 | `2F5E417DB92A408412F1B08652501DDA2FE19D191A7B694B67228D5065802293` |
| Size | `688,128 bytes` |
| Modified | ✅ UNCHANGED |
