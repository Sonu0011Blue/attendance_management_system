# AMS Data Model Specification

**System:** College Attendance Management System (AMS)
**ORM Framework:** Django 5.2 ORM
**Engines:** PostgreSQL 15 (Staging/Production) / SQLite (Local Dev)
**Status:** `Verified`

---

## 1. Domain Entities & Relationships

```mermaid
erDiagram
    Department ||--o{ Program : offers
    Program ||--o{ AcademicYear : regulates
    AcademicYear ||--o{ Semester : contains
    Semester ||--o{ Division : divides
    Division ||--o{ Student : enrolls
    Division ||--o{ TimetableSlot : schedules

    User ||--o{ TimetableSlot : assigned_to
    Room ||--o{ TimetableSlot : hosts
    Subject ||--o{ TimetableSlot : covers

    TimetableSlot ||--o{ LectureSession : generates
    LectureSession ||--o| AttendanceSessionState : lifecycle
    LectureSession ||--o{ AttendanceRecord : records
    Student ||--o{ AttendanceRecord : marked_in
    AttendanceRecord ||--o{ CorrectionRequest : corrected_by
```

---

## 2. Core Entity Descriptions

1. **`User` (`apps.accounts.models.User`)**:
   - Institutional actor. Fields: `email` (unique), `full_name`, `role` (`FACULTY`, `HOD`, `ADMIN`), `department` (FK), `is_active`.
2. **`Student` (`apps.students.models.Student`)**:
   - Enrolled student. Fields: `prn` (14-digit unique string), `roll_number`, `full_name`, `official_email`, `division` (FK), `batch` (FK, nullable), `status` (`ACTIVE`, `INACTIVE`, `ARCHIVED`).
3. **`TimetableSlot` (`apps.timetable.models.TimetableSlot`)**:
   - Recurring weekly slot allocation. Fields: `academic_year` (FK), `division` (FK), `subject` (FK), `faculty` (FK), `room` (FK), `day_of_week` (0=Mon to 5=Sat), `start_time`, `end_time`, `session_type` (`THEORY`, `LAB`).
4. **`LectureSession` (`apps.timetable.models.LectureSession`)**:
   - Concrete dated session occurrence. Fields: `slot` (FK, nullable), `division` (FK), `subject` (FK), `faculty` (FK), `room` (FK), `session_date`, `start_time`, `end_time`, `status` (`SCHEDULED`, `CONDUCTED`, `CANCELLED`), `cancelled_reason`.
5. **`AttendanceRecord` (`apps.attendance.models.AttendanceRecord`)**:
   - Individual student attendance mark. Fields: `session` (FK), `student` (FK), `status` (`PRESENT`, `ABSENT`), `recorded_at`, `recorded_by` (FK). Unique together on `(session, student)`.
6. **`CorrectionRequest` (`apps.corrections.models.CorrectionRequest`)**:
   - Correction request. Fields: `attendance_record` (FK), `requested_status`, `reason`, `status` (`PENDING`, `APPROVED`, `REJECTED`), `reviewed_by` (FK), `review_remarks`, `applied_at`.
7. **`AuditEntry` (`apps.audit.models.AuditEntry`)**:
   - Compliance ledger entry. Fields: `actor` (FK), `action_type` (`CREATE`, `UPDATE`, `DELETE`, `REVIEW`), `entity_name`, `entity_id`, `old_values` (JSON), `new_values` (JSON), `reason`, `ip_address`, `created_at`.
