# AMS API Reference Specification

**Base URL:** `/api/v1/`
**Authentication:** Header `Authorization: Bearer <token>` or Cookie `ams_token`
**Data Format:** JSON (`application/json`)
**Status:** `Verified against Django URL Routing & OpenAPI Schema`

---

## 1. Authentication Endpoints (`/api/v1/auth/`)

### 1.1 Request OTP
- **Method & Route:** `POST /api/v1/auth/otp/request/`
- **Permissions:** AllowAny (Unauthenticated)
- **Request Payload:**
  ```json
  {
    "email": "faculty@gcoek.ac.in"
  }
  ```
- **Responses:**
  - `200 OK`: `{"success": true, "message": "OTP has been dispatched to your institutional email."}`
  - `400 Bad Request`: `{"success": false, "error": {"code": "VALIDATION_ERROR", "message": "Enter a valid institutional email address."}}`

### 1.2 Verify OTP
- **Method & Route:** `POST /api/v1/auth/otp/verify/`
- **Permissions:** AllowAny (Unauthenticated)
- **Request Payload:**
  ```json
  {
    "email": "faculty@gcoek.ac.in",
    "otp": "123456"
  }
  ```
- **Responses:**
  - `200 OK`: Sets `ams_token` cookie; returns:
    ```json
    {
      "token": "a1b2c3d4e5f6...",
      "user": {
        "id": 1,
        "email": "faculty@gcoek.ac.in",
        "full_name": "Prof. A. B. Joshi",
        "role": "FACULTY"
      }
    }
    ```
  - `400 Bad Request`: `{"success": false, "error": {"code": "INVALID_OTP", "message": "Invalid or expired OTP code."}}`

---

## 2. Timetable & Lecture Session Endpoints (`/api/v1/timetable/`)

### 2.1 List / Filter Lecture Sessions
- **Method & Route:** `GET /api/v1/timetable/sessions/`
- **Permissions:** IsAuthenticated (Faculty receives only their sessions; HOD/Admin receives all)
- **Query Parameters:** `session_date` (`YYYY-MM-DD`), `division` (int), `subject` (int), `status` (`SCHEDULED`, `CONDUCTED`, `CANCELLED`)
- **Responses:**
  - `200 OK`:
    ```json
    {
      "count": 1,
      "results": [
        {
          "id": 101,
          "session_date": "2026-10-25",
          "start_time": "10:00:00",
          "end_time": "11:00:00",
          "subject": 1,
          "division": 1,
          "faculty": 2,
          "room": 3,
          "status": "SCHEDULED",
          "session_state": "DRAFT"
        }
      ]
    }
    ```

### 2.2 Cancel Lecture Session
- **Method & Route:** `POST /api/v1/timetable/sessions/{id}/cancel/`
- **Permissions:** Faculty assigned to session or HOD/Admin
- **Request Payload:** `{"reason": "Faculty attending institutional academic council meeting"}`
- **Responses:**
  - `200 OK`: `{"success": true, "status": "CANCELLED"}`

### 2.3 Reschedule Lecture Session
- **Method & Route:** `POST /api/v1/timetable/sessions/{id}/reschedule/`
- **Permissions:** Faculty assigned to session or HOD/Admin
- **Request Payload:**
  ```json
  {
    "new_date": "2026-10-27",
    "new_start_time": "14:00:00",
    "new_end_time": "15:00:00",
    "new_room_id": 3,
    "reason": "Lab maintenance shift"
  }
  ```
- **Responses:**
  - `200 OK`: `{"success": true, "new_session_id": 102}`
  - `400 Bad Request`: Returns conflict details if collision detected.

---

## 3. Classroom Attendance Endpoints (`/api/v1/attendance/`)

### 3.1 Fetch Session Roster
- **Method & Route:** `GET /api/v1/attendance/sessions/{id}/roster/`
- **Permissions:** Assigned Faculty, HOD, or Admin
- **Responses:**
  - `200 OK`:
    ```json
    {
      "session_id": 101,
      "session_state": "DRAFT",
      "students": [
        {
          "id": 1,
          "roll_number": "IT-01",
          "display_name": "1001 — Rahul Sharma",
          "current_status": "UNMARKED"
        }
      ]
    }
    ```

### 3.2 Submit Session Attendance
- **Method & Route:** `POST /api/v1/attendance/sessions/{id}/submit/`
- **Permissions:** Assigned Faculty or HOD/Admin
- **Request Payload:**
  ```json
  {
    "structured_topic": "Database Normalization BCNF",
    "marks": [
      { "student_id": 1, "status": "PRESENT" },
      { "student_id": 2, "status": "ABSENT" }
    ]
  }
  ```
- **Responses:**
  - `200 OK`: `{"success": true, "session_state": "FINALIZED"}`

---

## 4. Attendance Corrections (`/api/v1/corrections/`)

### 4.1 Submit Correction Request
- **Method & Route:** `POST /api/v1/corrections/request/`
- **Permissions:** Faculty
- **Request Payload:**
  ```json
  {
    "attendance_record_id": 501,
    "requested_status": "PRESENT",
    "reason": "Student was attending official NSS camp with prior approval"
  }
  ```
- **Responses:**
  - `201 Created`: `{"id": 12, "status": "APPROVED"}` (if $\le 24$h) or `{"id": 12, "status": "PENDING"}` (if $> 24$h)

### 4.2 HOD Review Correction Request
- **Method & Route:** `POST /api/v1/corrections/requests/{id}/review/`
- **Permissions:** HOD or Admin
- **Request Payload:** `{"action": "APPROVE", "remarks": "Verified with NSS coordinator"}`
- **Responses:**
  - `200 OK`: `{"success": true, "status": "APPROVED"}`

---

## 5. Statutory Reports (`/api/v1/reports/`)

### 5.1 Monthly Attendance CSV Export
- **Method & Route:** `GET /api/v1/reports/monthly/csv/?division_id=1&month=10&year=2026`
- **Permissions:** Faculty (assigned division), HOD, Admin
- **Response:** Streaming CSV file (`Content-Type: text/csv`) with sanitized headers.

### 5.2 Monthly Attendance PDF Register
- **Method & Route:** `GET /api/v1/reports/monthly/pdf/?division_id=1&month=10&year=2026`
- **Response:** A4 PDF binary (`Content-Type: application/pdf`) starting with `%PDF` magic bytes.

### 5.3 Monthly Attendance Word Register
- **Method & Route:** `GET /api/v1/reports/monthly/docx/?division_id=1&month=10&year=2026`
- **Response:** Microsoft Word document (`Content-Type: application/vnd.openxmlformats-officedocument.wordprocessingml.document`).
