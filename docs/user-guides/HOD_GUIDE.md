# Head of Department (HOD) User Guide

**System:** College Attendance Management System (AMS)
**Role:** Head of Department (`role="HOD"`)
**Portal Route:** `/#/hod`
**Status:** `Verified`

---

## 1. Overview & Authorized Scope

The Head of Department provides departmental academic oversight, monitors division-level statutory compliance, conducts statutory review of attendance correction requests older than 24 hours, and signs off on official multi-format attendance registers.

---

## 2. Step-by-Step HOD Workflows

### 2.1 Department Dashboard & Compliance Oversight (`/#/hod`)
1. **Division Selector**: Switch between departmental divisions (`TE Division A`, `BE Division B`).
2. **KPI Metrics Cards**:
   - Total Students enrolled.
   - Compliant Students ($\ge 75.0\%$).
   - Defaulter Students ($< 75.0\%$, highlighted in amber/red).
3. **Defaulter Roster Drilldown**:
   - Click "Inspect Defaulter Roster".
   - View each defaulter student's Roll Number, masked PRN, and aggregate percentage.
   - Click a student to inspect per-subject attendance percentages.

### 2.2 Attendance Correction Approvals (`/#/hod/approvals`)
1. Inspect the "Correction Approvals" list.
2. Filter between `Pending Review`, `Approved`, and `Rejected`.
3. Click "Review Request" on any pending correction:
   - Dialog displays Student Name, Roll Number, Session Date, Subject, Current Status, Requested Status, Faculty Justification, and Elapsed Time.
   - Enter mandatory institutional remarks.
   - Click "Approve Correction" or "Reject Request".
   - Approving commits the mark change and creates an immutable audit entry.

### 2.3 Statutory Reports Generation (`/#/hod/reports`)
1. Choose report type: `Monthly Attendance` or `Defaulter List`.
2. Select Division, Subject, and Month/Year.
3. Click export button:
   - **Print / PDF (A4)**: Downloads an official printable A4 PDF register.
   - **Word (DOCX)**: Downloads an editable Microsoft Word register with institutional headers and signature blocks.
   - **Excel / CSV**: Downloads a formula-sanitized spreadsheet file.
