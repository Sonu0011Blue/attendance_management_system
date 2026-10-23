# API Endpoint Coverage Summary

**System:** College Attendance Management System (AMS)
**Total Canonical Operations:** 108 Operations across 13 Subsystems
**Verified Test Coverage:** 100% Operations Covered by Automated pytests
**Status:** `Verified`

---

## 1. Domain Coverage Breakdown

| Domain Subsystem | Base URL Path | Canonical Operations | Automated Test Coverage | Status |
|---|---|---|---|---|
| **Accounts / Auth** | `/api/v1/auth/` | 14 operations | `test_auth.py`, `test_rbac.py` | `VERIFIED` |
| **Academics** | `/api/v1/academics/` | 22 operations | `test_academics_rollover.py` | `VERIFIED` |
| **Students** | `/api/v1/students/` | 8 operations | `test_students.py` | `VERIFIED` |
| **Timetable** | `/api/v1/timetable/` | 16 operations | `test_timetable.py` | `VERIFIED` |
| **Attendance** | `/api/v1/attendance/` | 14 operations | `test_attendance.py`, `test_calculation.py` | `VERIFIED` |
| **Corrections** | `/api/v1/corrections/` | 8 operations | `test_corrections.py` | `VERIFIED` |
| **Synchronization** | `/api/v1/sync/` | 6 operations | `test_offline_sync.py` | `VERIFIED` |
| **Reports** | `/api/v1/reports/` | 8 operations | `test_reports.py` | `VERIFIED` |
| **Audit** | `/api/v1/audit/` | 4 operations | `test_audit.py` | `VERIFIED` |
| **Rooms** | `/api/v1/rooms/` | 8 operations | `test_timetable.py` | `VERIFIED` |

*For complete operation-by-operation HTTP method and test mapping, see [API Endpoint Coverage Matrix](../09-frontend/API_ENDPOINT_COVERAGE_MATRIX.md).*
