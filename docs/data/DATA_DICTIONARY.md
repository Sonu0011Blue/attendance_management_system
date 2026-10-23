# AMS Data Dictionary

**System:** College Attendance Management System (AMS)
**Status:** `Verified`
**Reference Schema:** PostgreSQL 15 / SQLite Django ORM

---

## 1. Table: `accounts_user`
| Field Name | Type | Constraints | Description |
|---|---|---|---|
| `id` | BigAutoField | Primary Key | Internal surrogate key. |
| `email` | EmailField | Unique, Indexed, Not Null | Institutional email (`user@gcoek.ac.in`). |
| `full_name` | CharField(255) | Not Null | Official display name. |
| `role` | CharField(20) | Choices (`ADMIN`, `HOD`, `FACULTY`), Not Null | RBAC authority role. |
| `department_id` | ForeignKey | Nullable, ON DELETE SET_NULL | Assigned academic department. |
| `is_active` | BooleanField | Default True | Access active status. |

---

## 2. Table: `students_student`
| Field Name | Type | Constraints | Description |
|---|---|---|---|
| `id` | BigAutoField | Primary Key | Internal surrogate key. |
| `prn` | CharField(20) | Unique, Indexed, Not Null | Permanent Registration Number (e.g. `23060361241001`). |
| `roll_number` | CharField(20) | Not Null | Division roll identifier (e.g. `IT-01`). |
| `full_name` | CharField(255) | Not Null | Full legal student name. |
| `official_email` | EmailField | Nullable | Institutional student email. |
| `division_id` | ForeignKey | ON DELETE CASCADE, Not Null | Enrolled academic division. |
| `batch_id` | ForeignKey | Nullable, ON DELETE SET_NULL | Laboratory batch assignment (A1, A2, etc.). |
| `status` | CharField(20) | Choices (`ACTIVE`, `INACTIVE`, `ARCHIVED`) | Enrollment status. |

---

## 3. Table: `timetable_lecturesession`
| Field Name | Type | Constraints | Description |
|---|---|---|---|
| `id` | BigAutoField | Primary Key | Session identifier. |
| `slot_id` | ForeignKey | Nullable, ON DELETE SET_NULL | Parent weekly timetable slot (if generated). |
| `division_id` | ForeignKey | ON DELETE CASCADE, Not Null | Targeted division. |
| `subject_id` | ForeignKey | ON DELETE CASCADE, Not Null | Academic subject. |
| `faculty_id` | ForeignKey | ON DELETE CASCADE, Not Null | Assigned teaching faculty. |
| `room_id` | ForeignKey | ON DELETE CASCADE, Not Null | Assigned classroom or laboratory. |
| `session_date` | DateField | Indexed, Not Null | Date of conduction. |
| `start_time` | TimeField | Not Null | Scheduled start time. |
| `end_time` | TimeField | Not Null | Scheduled end time. |
| `status` | CharField(20) | Choices (`SCHEDULED`, `CONDUCTED`, `CANCELLED`)| Session lifecycle state. |
| `cancelled_reason` | CharField(500) | Blank allowed | Mandatory justification if cancelled. |

---

## 4. Table: `attendance_attendancerecord`
| Field Name | Type | Constraints | Description |
|---|---|---|---|
| `id` | BigAutoField | Primary Key | Record identifier. |
| `session_id` | ForeignKey | ON DELETE CASCADE, Not Null | Associated lecture session. |
| `student_id` | ForeignKey | ON DELETE CASCADE, Not Null | Associated student. |
| `status` | CharField(10) | Choices (`PRESENT`, `ABSENT`), Not Null | Final attendance status. |
| `recorded_at` | DateTimeField | Auto now add | Timestamp of initial submission. |
| `recorded_by_id` | ForeignKey | Nullable, ON DELETE SET_NULL | Submitting faculty user. |

*Unique Together: `(session_id, student_id)` prevents duplicate marks per student per session.*
