# College Attendance Management System (AMS) — PHP Backend Migration & Interoperability Specification
## Government College of Engineering, Kolhapur (GCOE Kolhapur)

**Document Reference:** `AMS-DOC-CONTRACT-001`  
**Specification Version:** `1.0.0` (API Contract v1)  
**Date:** October 2026  
**Target Architecture:** Modern PHP 8.3+ / Laravel 11+ Drop-in REST Backend  
**Current Architecture:** Python 3.11 / Django 5.2 REST Framework  
**Frontend Client:** React 18 / TypeScript SPA (`frontend/`)  
**Machine-Readable OpenAPI Spec:** `docs/08-contracts/ams-openapi-v1.json` (OpenAPI 3.0.3)  

---

## 1. Executive Summary & Migration Strategy

This specification defines the formal contract, behavioral invariants, data portability rules, and interoperability criteria necessary to implement a **PHP 8.3+ / Laravel 11+ backend** as an exact drop-in replacement for the Django REST Framework backend.

### 1.1 Non-Negotiable Architectural Principles
1. **Zero Frontend Rewrite:** The React 18 Single Page Application (`frontend/`) and its centralized API client (`frontend/src/lib/api.ts`) must function identically against the PHP backend without changing API routes, parameter names, or response shapes.
2. **Offline-First Protocol Fidelity:** The IndexedDB client queue, UUIDv4 idempotency keys, batch synchronization, and HTTP 409 Conflict reconciliation mechanics must be honored without deviation.
3. **Statutory Integrity:** Statutory attendance calculations (strictly $< 75.0\%$ threshold), division transfer continuity, half-open timetable collision prevention, and 24-hour weekend-aware correction windows must yield identical mathematical results.
4. **Unified Database Sharing:** Both backends target PostgreSQL 15 (`deploy/docker-compose.staging.yml`). The PHP implementation can connect directly to the existing relational schema without requiring data remodeling or destructive migrations.

---

## 2. API Contract & Uniform Communication Standards

### 2.1 Base URL & Routing
- All endpoints are rooted at `/api/v1/`.
- Trailing slashes are accepted by default (standardizing on `/api/v1/{domain}/{action}/`).

### 2.2 Uniform Request & Response Headers
| Header | Inbound / Outbound | Description | Requirement |
|---|---|---|---|
| `Content-Type` | Inbound / Outbound | `application/json` | Mandatory on mutating requests |
| `Accept` | Inbound | `application/json` | Default API representation |
| `Authorization` | Inbound | `Bearer <token>` | Accepted for API clients and offline sync replays |
| `Cookie` | Inbound | `ams_token=<token>; csrftoken=<csrf>` | Primary browser authentication mechanism |
| `X-CSRFToken` / `X-XSRF-TOKEN` | Inbound | CSRF token string | Mandatory on mutating cookie-authenticated calls (`POST`, `PUT`, `PATCH`, `DELETE`) |
| `X-Correlation-ID` | Inbound / Outbound | UUID string | Generated if absent; attached to every response and error log |
| `Cache-Control` | Outbound | `public, max-age=3600` | Applied to static academic master data |

### 2.3 Uniform JSON Error Envelope
In the event of validation errors, authorization failures, or system exceptions, the backend must emit a uniform JSON error payload. The frontend client inspects `error.message`, `detail`, and `error.code`:

```json
{
  "error": "Conflict",
  "detail": "Session attendance is already finalized and cannot be modified directly.",
  "code": "SESSION_FINALIZED",
  "status_code": 409,
  "correlation_id": "c89f13e2-8921-4f81-a67b-6c4c0b5377f0",
  "details": {
    "session_id": 142,
    "finalized_by": "prof.sharma@gcoek.ac.in",
    "finalized_at": "2026-10-22T10:15:00Z"
  }
}
```

---

## 3. Complete Endpoint Inventory & Laravel Controller Mapping

| HTTP Verb | Endpoint Path | Django View / Controller | Proposed Laravel Route & Controller | Purpose & Contract Constraints |
|---|---|---|---|---|
| `GET` | `/api/v1/health/` | `HealthCheckView` | `HealthController@index` | Health probe; returns `{"status":"healthy","database":"connected","version":"1.0.0"}` (200 or 503). |
| `GET` | `/api/v1/schema/` | `SpectacularAPIView` | `OpenApiController@index` | Returns OpenAPI 3.0 schema JSON. |
| `POST` | `/api/v1/auth/otp/request/` | `OTPRequestView` | `AuthController@requestOtp` | Accepts `{"email": "..."}`; validates institutional format; generates 6-digit OTP (5m expiry); returns 200. Rate limited (5/min). |
| `POST` | `/api/v1/auth/otp/verify/` | `OTPVerifyView` | `AuthController@verifyOtp` | Accepts `{"email": "...", "otp": "..."}`; max 5 failed attempts; sets `ams_token` HttpOnly cookie & `csrftoken` cookie; returns `{token, user}`. |
| `POST` | `/api/v1/auth/logout/` | `LogoutView` | `AuthController@logout` | Revokes active token; clears `ams_token` cookie; returns 200 `{ "detail": "Logged out successfully" }`. |
| `GET` | `/api/v1/auth/me/` | `CurrentUserView` | `AuthController@me` | Returns current user profile with role (`FACULTY`, `HOD`, `ADMIN`), department, and permissions. |
| `GET` | `/api/v1/academics/departments/` | `DepartmentViewSet.list` | `DepartmentController@index` | Master departments list; `Cache-Control: public, max-age=3600`. |
| `GET` | `/api/v1/academics/semesters/` | `SemesterViewSet.list` | `SemesterController@index` | Academic semesters with date ranges; master data cached. |
| `GET` | `/api/v1/academics/divisions/` | `DivisionViewSet.list` | `DivisionController@index` | Division rosters; scoped to department for HOD; all for Admin. |
| `GET` | `/api/v1/academics/batches/` | `BatchViewSet.list` | `BatchController@index` | Laboratory batches (e.g. Batch A, B, C). |
| `GET` | `/api/v1/academics/subjects/` | `SubjectViewSet.list` | `SubjectController@index` | Academic subjects/courses mapped to department & semester. |
| `GET` | `/api/v1/rooms/` | `RoomViewSet.list` | `RoomController@index` | Classrooms and laboratories; `Cache-Control: public, max-age=3600`. |
| `GET` | `/api/v1/timetable/slots/` | `TimetableSlotViewSet.list` | `TimetableSlotController@index` | Timetable schedule slots with faculty, room, division, timeslot. |
| `POST` | `/api/v1/timetable/slots/` | `TimetableSlotViewSet.create` | `TimetableSlotController@store` | Validates half-open `[start, end)` collisions and acquires PG advisory lock before insertion. |
| `GET` | `/api/v1/timetable/sessions/` | `LectureSessionViewSet.list` | `LectureSessionController@index` | Daily lecture sessions; filterable by date, faculty, division, status. |
| `POST` | `/api/v1/timetable/sessions/` | `LectureSessionViewSet.create` | `LectureSessionController@store` | Creates session with advisory lock collision prevention. |
| `POST` | `/api/v1/timetable/sessions/{id}/reschedule/` | `LectureSessionViewSet.reschedule` | `LectureSessionController@reschedule` | Reschedules session date/time; verifies non-overlapping interval. |
| `GET` | `/api/v1/attendance/sessions/{id}/roster/` | `SessionRosterView` | `AttendanceController@roster` | Returns student roster for session (filtered by lab batch if PRACTICAL). |
| `POST` | `/api/v1/attendance/sessions/{id}/submit/` | `SubmitSessionAttendanceView` | `AttendanceController@submit` | Submits marks `{student_id, status: PRESENT\|ABSENT}`; emits `AuditEntry`. |
| `GET` | `/api/v1/attendance/division-summary/` | `DivisionAttendanceSummaryView` | `AttendanceController@divisionSummary` | Aggregated attendance %; rate-limited; verifies faculty division assignment. |
| `GET` | `/api/v1/attendance/students/{id}/metric/` | `StudentAttendanceMetricView` | `AttendanceController@studentMetric` | Returns student attendance %, attended, total, deficiency flag (`< 75.0%`). |
| `POST` | `/api/v1/corrections/requests/` | `SubmitCorrectionRequestView` | `CorrectionController@store` | Submits attendance correction. If $\le 24\text{h}$ (working hours), auto-applies; else queues for HOD review. |
| `GET` | `/api/v1/corrections/pending/` | `ListCorrectionRequestsView` | `CorrectionController@pending` | Scoped to HOD's department; lists pending faculty correction requests. |
| `POST` | `/api/v1/corrections/{id}/review/` | `ReviewCorrectionView` | `CorrectionController@review` | Approves/rejects correction; touches `updated_at`; logs immutable `AuditEntry`. |
| `POST` | `/api/v1/sync/batch/` | `BatchSyncView` | `SyncController@batch` | Offline sync batch endpoint; idempotent on `idempotency_key`; handles 409 conflicts. |
| `GET` | `/api/v1/reports/monthly/` | `MonthlyReportView` | `ReportController@monthly` | Computes monthly attendance grid per division for statutory export. |
| `GET` | `/api/v1/reports/defaulters/` | `DefaulterReportView` | `ReportController@defaulters` | Lists students strictly below 75.0% with parent notification details. |
| `GET` | `/api/v1/audit/logs/` | `AuditLogViewSet.list` | `AuditLogController@index` | Immutable audit trail queryable by Admin and HOD. |

---

## 4. Authentication, Security & Cookie Lifecycle

### 4.1 Cookie Contract
When the user verifies their OTP via `/api/v1/auth/otp/verify/`, the PHP backend must set the following cookies:
1. **`ams_token`**:
   - `Value`: Cryptographically random 64-character token or Laravel Sanctum plainTextToken.
   - `HttpOnly`: `true` (prohibits JavaScript access).
   - `Secure`: `true` in production HTTPS (`false` only on local HTTP dev).
   - `SameSite`: `Lax`.
   - `Path`: `/`.
   - `Max-Age`: 86400 (24 hours).
2. **`XSRF-TOKEN` / `csrftoken`**:
   - `Value`: 32-character CSRF token.
   - `HttpOnly`: `false` (readable by frontend client).
   - `SameSite`: `Lax`.
   - `Path`: `/`.

### 4.2 Cross-Backend CSRF Middleware in Laravel
```php
namespace App\Http\Middleware;

use Closure;
use Illuminate\Http\Request;

class VerifyAmsCsrfToken
{
    public function handle(Request $request, Closure $next)
    {
        if (in_array($request->method(), ['GET', 'HEAD', 'OPTIONS'])) {
            return $next($request);
        }

        $token = $request->header('X-CSRFToken') ?: $request->header('X-XSRF-TOKEN');
        $cookieToken = $request->cookie('csrftoken') ?: $request->cookie('XSRF-TOKEN');

        if (!$token || !$cookieToken || !hash_equals($cookieToken, $token)) {
            return response()->json([
                'error' => 'CSRF verification failed',
                'detail' => 'Invalid or missing CSRF token header.',
                'status_code' => 403
            ], 403);
        }

        return $next($request);
    }
}
```

---

## 5. Offline-First Synchronization Protocol

### 5.1 Request Payload Specification (`POST /api/v1/sync/batch/`)
```json
{
  "client_id": "browser-uuid-device-1",
  "operations": [
    {
      "idempotency_key": "9b1deb4d-3b7d-4bad-9bdd-2b0d7b3dcb6d",
      "action": "SUBMIT_ATTENDANCE",
      "session_id": 105,
      "client_timestamp": "2026-10-22T09:30:00.000Z",
      "records": [
        {"student_id": 501, "status": "PRESENT"},
        {"student_id": 502, "status": "ABSENT"}
      ]
    }
  ]
}
```

### 5.2 Conflict Handling (HTTP 409)
If another faculty member already finalized the session while the user was offline, the backend must **not** overwrite the session or fail silently. It must return:
- **HTTP Status:** `409 Conflict`
- **Response Body:**
```json
{
  "error": "CONFLICT",
  "conflict_type": "SESSION_ALREADY_FINALIZED",
  "session_id": 105,
  "finalized_by": "prof.deshmukh@gcoek.ac.in",
  "finalized_at": "2026-10-22T09:15:22Z",
  "resolution_path": "HOD_CORRECTION_REQUEST",
  "message": "Session 105 was already finalized. Draft retained in local offline queue."
}
```

---

## 6. Statutory Business Rules & Algorithms

### 6.1 RULE-ATT-001: Statutory 75.0% Attendance Calculation
```php
function calculateStudentAttendance(int $attendedSessions, int $conductedSessions): array
{
    if ($conductedSessions === 0) {
        return [
            'percentage' => 100.0,
            'is_deficient' => false,
            'attended' => 0,
            'conducted' => 0,
        ];
    }

    $raw = ($attendedSessions / $conductedSessions) * 100.0;
    $percentage = round($raw, 2);
    // Strict threshold: strictly less than 75.0 is deficient
    $isDeficient = $percentage < 75.0;

    return [
        'percentage' => $percentage,
        'is_deficient' => $isDeficient,
        'attended' => $attendedSessions,
        'conducted' => $conductedSessions,
    ];
}
```

### 6.2 RULE-TIME-001: Half-Open Timetable Overlap & PostgreSQL Advisory Locks
- **Interval Check:** $[S_1, E_1)$ overlaps with $[S_2, E_2)$ if and only if $S_1 < E_2 \land S_2 < E_1$. Adjacent slots (e.g. `09:00–10:00` and `10:00–11:00`) do **not** overlap.
- **PostgreSQL Advisory Lock Function:**
```php
namespace App\Services;

use Illuminate\Support\Facades\DB;

class TimetableAdvisoryLockService
{
    public static function lockTimetableResources(int $facultyId, int $roomId, int $divisionId, string $date): void
    {
        $keys = [
            self::generateLockKey("FACULTY:{$facultyId}:{$date}"),
            self::generateLockKey("ROOM:{$roomId}:{$date}"),
            self::generateLockKey("DIVISION:{$divisionId}:{$date}"),
        ];

        // Sort keys to prevent deadlocks (ABBA)
        sort($keys, SORT_NUMERIC);

        foreach ($keys as $key) {
            DB::statement("SELECT pg_advisory_xact_lock(?)", [$key]);
        }
    }

    private static function generateLockKey(string $descriptor): int
    {
        $hash = hash('sha256', "AMS_TIMETABLE_LOCK_NAMESPACE:{$descriptor}");
        $hex = substr($hash, 0, 16);
        // Convert to signed 64-bit integer
        $val = hexdec($hex);
        if ($val > 0x7FFFFFFFFFFFFFFF) {
            $val -= 0x10000000000000000;
        }
        return (int)$val;
    }
}
```

### 6.3 RULE-CORR-001: 24h Correction Window with Weekend Awareness
- Faculty auto-correction window is 24 working hours.
- If a session is conducted on Friday afternoon, Saturday and Sunday are excluded from the elapsed hours calculation, preserving faculty grace period until Monday afternoon.

---

## 7. Database Portability & Schema Mapping

The database schema is completely portable. When deploying Laravel, the existing PostgreSQL 15 database tables match Laravel Eloquent conventions through explicit `$table` and primary key configurations:

| PostgreSQL Table | Django Model | Laravel Eloquent Model | Key Columns & Indexes |
|---|---|---|---|
| `accounts_user` | `apps.accounts.User` | `App\Models\User` | `id`, `email` (UNIQUE), `role`, `department_id`, `is_active` |
| `accounts_otp` | `apps.accounts.EmailOTP` | `App\Models\EmailOtp` | `id`, `email`, `otp_hash`, `expires_at`, `attempts` |
| `academics_department` | `apps.academics.Department` | `App\Models\Department` | `id`, `name`, `code` (UNIQUE) |
| `academics_semester` | `apps.academics.Semester` | `App\Models\Semester` | `id`, `academic_year`, `semester_number`, `start_date`, `end_date` |
| `academics_division` | `apps.academics.Division` | `App\Models\Division` | `id`, `semester_id`, `name` |
| `academics_batch` | `apps.academics.Batch` | `App\Models\Batch` | `id`, `division_id`, `name` |
| `students_student` | `apps.students.Student` | `App\Models\Student` | `id`, `prn` (UNIQUE), `roll_number`, `division_id`, `batch_id` |
| `students_divisionenrollment`| `apps.students.DivisionEnrollment` | `App\Models\DivisionEnrollment` | `student_id`, `division_id`, `start_date`, `end_date` |
| `rooms_room` | `apps.rooms.Room` | `App\Models\Room` | `id`, `room_number` (UNIQUE), `capacity`, `is_lab` |
| `timetable_timetableslot` | `apps.timetable.TimetableSlot` | `App\Models\TimetableSlot` | `id`, `faculty_id`, `room_id`, `division_id`, `day_of_week`, `start_time`, `end_time` |
| `timetable_lecturesession` | `apps.timetable.LectureSession` | `App\Models\LectureSession` | `id`, `slot_id`, `faculty_id`, `date`, `start_time`, `end_time`, `status` |
| `attendance_attendancerecord`| `apps.attendance.AttendanceRecord` | `App\Models\AttendanceRecord`| `id`, `session_id`, `student_id`, `status`, `marked_at` (UNIQUE session+student) |
| `corrections_correctionrequest`| `apps.corrections.CorrectionRequest` | `App\Models\CorrectionRequest`| `id`, `attendance_record_id`, `requested_by_id`, `new_status`, `status` |
| `audit_auditentry` | `apps.audit.AuditEntry` | `App\Models\AuditEntry` | `id`, `actor_id`, `action`, `resource_type`, `resource_id`, `payload`, `timestamp` |
| `notifications_notificationoutbox`| `apps.notifications.NotificationOutbox`| `App\Models\NotificationOutbox`| `id`, `recipient_email`, `subject`, `status` (`PENDING`,`DISPATCHED`,`FAILED_PERMANENT`) |

---

## 8. Verification & Interoperability Gate

A future PHP backend is considered certified for production cutover when:
1. It passes all automated contract tests in `backend/tests/test_api_contract_interoperability.py`.
2. The React frontend builds cleanly against its API with zero TypeScript changes.
3. All 10 Playwright acceptance tests (`backend/tests/test_browser_acceptance.py`) pass against the live PHP backend service.
4. Timetable concurrent insertion tests pass under 20 concurrent workers without a single slot collision.
5. Offline sync batch submissions with simulated network drops and 409 conflict simulations retain 100% data fidelity.
