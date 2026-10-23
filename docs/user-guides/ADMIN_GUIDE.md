# Administrator User Guide

**System:** College Attendance Management System (AMS)
**Role:** System Administrator (`role="ADMIN"`)
**Portal Route:** `/#/admin/students`
**Status:** `Verified`

---

## 1. Overview & Authorized Scope

The System Administrator configures academic divisions, manages student directory enrollments, sets up weekly timetable matrices with clash prevention, and audits the immutable compliance trail.

---

## 2. Step-by-Step Administrative Workflows

### 2.1 Student Directory Management (`/#/admin/students`)
1. **Search & Filter**:
   - Filter students by Division (`A`, `B`, `C`), Status (`ACTIVE`, `INACTIVE`, `ARCHIVED`), or search query (PRN, Roll, Name).
2. **Edit Student Status**:
   - Click "Edit / View Details" on any student row.
   - Adjust status between `ACTIVE`, `INACTIVE`, and `ARCHIVED`. Click "Save Changes".
3. **Bulk Student Import**:
   - Click "Import Students" button.
   - Drag and drop college Excel (`.xlsx`) or CSV file.
   - Click "Upload and Process". Existing PRNs are automatically updated (upserted).

### 2.2 Timetable Slot Allocation (`/#/admin/timetable`)
1. Select Academic Year, Department, Program, and Division.
2. Inspect the 5-day weekly slot allocation grid.
3. Click "Add Timetable Slot" to allocate a new slot:
   - Select Day of Week, Start Time, End Time, Subject, Faculty, and Room.
   - Click "Check Clash & Save Slot". If a 3-way conflict exists (Faculty, Room, or Division collision), the clash warning displays conflicting details.

### 2.3 Compliance Audit Ledger (`/#/admin/audit`)
1. Filter audit entries by Action Type (`CREATE`, `UPDATE`, `DELETE`, `REVIEW`) or Entity (`LectureSession`, `Student`, `AttendanceRecord`).
2. Click "View Payload" to inspect the JSON diff showing before and after attribute states.
3. Click "Export CSV" to download an official audit ledger spreadsheet.
