# Codebase Knowledge Graph Architecture
## College Attendance Management System

### 1. Purpose & Core Question

The **Knowledge Graph** answers:

> *"How does this entire application work, what are its architectural domains, and how do modules, APIs, database entities, business rules, and execution flows relate to each other?"*

It provides structural context across the repository, linking the user-facing React UI down to database tables and regulatory compliance requirements.

---

### 2. Architectural Domains

The Knowledge Graph partitions the College Attendance Management System into 10 cohesive functional domains:

```mermaid
graph TD
  subgraph attendance["Attendance & Rosters"]
    attendance_attendance["attendance"]
  end
  subgraph accounts["Authentication & RBAC"]
    accounts_accounts["accounts"]
  end
  subgraph timetable["Timetable & Sessions"]
    timetable_timetable["timetable"]
    timetable_rooms["rooms"]
  end
  subgraph corrections["Attendance Corrections"]
    corrections_corrections["corrections"]
  end
  subgraph synchronization["Offline Sync"]
    synchronization_synchronization["synchronization"]
  end
  subgraph academics["Academic Structure"]
    academics_academics["academics"]
  end
  subgraph students["Students & Enrollment"]
    students_students["students"]
  end
  subgraph reports["Reports & Exports"]
    reports_reports["reports"]
  end
  subgraph notifications["Notifications & Alerts"]
    notifications_notifications["notifications"]
  end
  subgraph audit["Audit Trail"]
    audit_audit["audit"]
  end

  attendance_attendance --> timetable_timetable
  attendance_attendance --> academics_academics
  corrections_corrections --> attendance_attendance
  synchronization_synchronization --> attendance_attendance
  reports_reports --> attendance_attendance
```

| Domain | Scope & Responsibilities | Key Backend Apps | Key Frontend Surfaces |
|---|---|---|---|
| **Attendance** | Daily lecture rosters, presence/absence marks, conservative session finalization, 75% calculations. | `apps/attendance` | `TakeAttendance.tsx`, `AppStore.tsx` |
| **Accounts** | Passwordless email OTP authentication, session tokens, rate limiting, role permission classes. | `apps/accounts` | `Login.tsx` |
| **Timetable** | Weekly schedule definitions, room allocations, collision detection, semester session generation. | `apps/timetable`, `apps/rooms` | `Timetable.tsx`, `TimetableSetup.tsx` |
| **Corrections** | 24h faculty self-correction window and HOD multi-tier approval workflow. | `apps/corrections` | `MyCorrections.tsx`, `Approvals.tsx` |
| **Sync** | Disconnection-tolerant IndexedDB storage, atomic batch upload, idempotency, conflict detection. | `apps/synchronization` | `offlineStorage.ts`, `AppStore.tsx` |
| **Academics** | Departments, programs, semesters, divisions, laboratory batches, annual academic rollover. | `apps/academics` | `AdminDashboard.tsx` |
| **Students** | Student records, PRN identification, division enrollment, batch CSV/Excel import. | `apps/students` | `StudentsImport.tsx` |
| **Reports** | Statutory attendance exports (CSV, PDF, DOCX), deficiency lists, institutional compliance analytics. | `apps/reports` | `Reports.tsx` |
| **Notifications** | Attendance deficiency alerts, Resend SMTP transport, background database outbox processor. | `apps/notifications` | (Headless background service) |
| **Audit** | Immutable append-only audit trail logging security and attendance change events. | `apps/audit` | `AuditLog.tsx` |

---

### 3. Key Execution Flows

The Knowledge Graph models 5 complete end-to-end execution flows:

1. **`attendance_submission`**: Faculty UI (`TakeAttendance.tsx`) -> `AppStore` -> `attendanceApi.submitRoster` -> `/api/v1/attendance/sessions/{id}/submit/` -> `LectureSessionViewSet.submit_attendance` -> `record_roster_attendance` -> `LectureSession` & `AttendanceRecord` -> Audit Log.
2. **`otp_login`**: Login UI (`Login.tsx`) -> `authApi.verifyOtp` -> `/api/v1/auth/otp/verify/` -> `VerifyOTPView` -> `EmailOTP` -> Auth Token -> User.
3. **`offline_sync`**: IndexedDB (`offlineStorage.ts`) -> `AppStore.syncSingleOperation` -> `/api/v1/synchronization/offline-sync/` -> `OfflineSyncView` -> `process_offline_sync_operation` -> Status / Conflict.
4. **`attendance_calculation`**: Reports UI (`Reports.tsx`) -> `/api/v1/reports/attendance/` -> `calculate_student_attendance` -> Union query for division transfers -> 75% rule evaluation.
5. **`student_import`**: Admin UI (`StudentsImport.tsx`) -> `/api/v1/students/import/` -> `StudentImportService` -> `Student` upsert.

---

### 4. CLI Inspection Commands

```bash
# Print knowledge graph overview and entity counts
python scripts/codebase/cli.py graph overview

# Inspect a specific domain and related business rules
python scripts/codebase/cli.py graph domain attendance

# Trace an end-to-end execution flow
python scripts/codebase/cli.py graph flow attendance_submission

# Inspect an individual entity and all its connections
python scripts/codebase/cli.py graph entity model:LectureSession

# Export architectural Mermaid diagram
python scripts/codebase/cli.py graph export-mermaid
```
