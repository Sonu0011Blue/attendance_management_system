# Playwright E2E Test Coverage Specification

**System:** College Attendance Management System (AMS)
**Engine:** Playwright Headless Chromium (`C:\Users\DELL\AppData\Local\ms-playwright\chromium-1234\chrome-win64\chrome.exe`)
**Suite Location:** `backend/tests/test_playwright_e2e_verification.py`
**Execution Time:** ~25 seconds
**Status:** `5 / 5 Tests Passing (100% Verified)`

---

## 1. Verified Route Matrix (14 of 14 Routes Covered)

| # | Route | Authorized Role | Viewports Verified | Modals & Controls Verified | Screenshot Proof |
|---|---|---|---|---|---|
| 1 | `/#/login` | Public | Desktop, Tablet, Mobile | Email input, 6-digit OTP challenge, error validation | `auth/login_desktop.png`, `auth/otp_challenge_screen.png` |
| 2 | `/#/faculty` | Faculty | Desktop, Mobile | Topic log modal, reschedule modal, cancel modal | `faculty/today/desktop.png`, `faculty/today/reschedule_modal.png` |
| 3 | `/#/faculty/session/:id` | Faculty | Desktop, Mobile | Mode 1/2 switch, roster pills, draft save, unsaved guard, submit modal | `faculty/attendance/marking_desktop.png`, `faculty/attendance/unsaved_changes_modal.png` |
| 4 | `/#/faculty/timetable` | Faculty | Desktop, Mobile | 5-day weekly grid, day-of-week tab navigation | `faculty/timetable/desktop.png`, `faculty/timetable/mobile.png` |
| 5 | `/#/faculty/history` | Faculty | Desktop, Mobile | Past sessions table, date range filters | `faculty/history/desktop.png` |
| 6 | `/#/faculty/corrections` | Faculty | Desktop, Mobile | Correction requests table, new correction request modal | `faculty/corrections/desktop.png`, `faculty/corrections/new_correction_modal.png` |
| 7 | `/#/hod` | HOD | Desktop, Mobile | Compliance KPI cards, defaulter student drilldown | `hod/dashboard/desktop.png`, `hod/dashboard/student_drilldown.png` |
| 8 | `/#/hod/approvals` | HOD | Desktop, Mobile | Pending requests, 24h statutory badge, statutory review modal | `hod/approvals/desktop.png`, `hod/approvals/review_modal.png` |
| 9 | `/#/hod/reports` | HOD / Admin | Desktop, Mobile | Division/Subject filters, Defaulter mode toggle, CSV export download | `shared/reports/desktop.png`, `shared/reports/deficiency_view.png` |
| 10 | `/#/admin/students` | Admin | Desktop, Mobile | Search filter, edit student drawer, bulk CSV import modal | `admin/students/desktop.png`, `admin/students/import_modal.png` |
| 11 | `/#/admin/timetable` | Admin | Desktop, Mobile | Slot allocation matrix, add slot modal with clash detection | `admin/timetable/desktop.png`, `admin/timetable/add_slot_modal.png` |
| 12 | `/#/admin/audit` | Admin | Desktop, Mobile | Search filter, JSON payload drawer, audit CSV export download | `admin/audit/desktop.png`, `admin/audit/payload_drawer.png` |
| 13 | `/#/access-denied` | Shared | Desktop, Mobile | RBAC 403 screen, return to authorized area button | `shared/access_denied_desktop.png` |
| 14 | `/#/not-found` | Shared | Desktop, Mobile | 404 recovery screen, return to dashboard button | `shared/not_found_desktop.png` |
