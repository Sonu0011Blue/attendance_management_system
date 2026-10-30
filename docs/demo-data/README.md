# AMS — Demonstration & CSV Ingestion Test Data

**System:** College Attendance Management System (AMS)  
**Purpose:** Sample CSV and Excel datasets for verifying bulk student rosters, curriculum subject ingestion, and data validation gates.

---

## Files Inventory

| Filename | Format | Description & Test Objective |
|---|---|---|
| `valid_students_roster.csv` | CSV | Standard valid student roster across departments (CSE, MECH, CIVIL, ENTC) with valid PRNs, roll numbers, names, and emails. |
| `valid_students_roster.xlsx` | Excel (XLSX) | Excel spreadsheet matching the official format exported from academic ERPs for student batch registration. |
| `valid_subjects_curriculum.csv` | CSV | Valid curriculum subjects list with course codes, titles, credits, lecture/lab types, and semester allocations. |
| `duplicate_identifiers_test.csv` | CSV | Test dataset with intentional duplicate PRNs and roll numbers to verify idempotent upsert and clash detection. |
| `invalid_fields_test.csv` | CSV | Test dataset containing missing emails, malformed phone numbers, and invalid division codes to test validation error reporting. |
| `review_required_sample.csv` | CSV | Dataset containing edge-case records that trigger the Data Upload Centre's manual review workbench. |

---

## Usage Instructions
1. Log in to the AMS web application as **Administrator** (`demo.admin@example.test`) or **Institute Office** (`demo.office@example.test`).
2. Navigate to **Data Upload Centre** (`/#/admin/upload` or `/#/office/upload`).
3. Select the file type (Student Master Roster or Curriculum Subjects) and drag & drop any sample file above to preview the parser, schema validation, and database ingestion.
