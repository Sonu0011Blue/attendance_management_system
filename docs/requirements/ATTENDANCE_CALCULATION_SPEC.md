# Attendance Calculation Specification (R4.1 / RULE-ATT-001)

**Status:** Drafted for institutional sign-off (INST-05).
**Single Source of Truth:** `backend/apps/attendance/services.py` (`calculate_student_attendance` & bulk aggregation).

## 1. Eligible Sessions (Denominator)
- Only `LectureSession` rows with `status == 'CONDUCTED'` and `is_cancelled == False` are eligible.
- **Division & Transfer Continuity (RULE-ATT-002):** When `DivisionEnrollment` records exist for a student, eligible sessions include `CONDUCTED` sessions in each enrolled division within `[start_date, end_date]`, plus any `CONDUCTED` session where the student has an explicit `AttendanceRecord`.
- **Lab Batch Isolation (RULE-ATT-003):** `THEORY` sessions apply to all students in the division. `LAB` sessions apply only when `session.batch` is empty, matches `student.batch`, or the student has an explicit `AttendanceRecord` for that session.

## 2. Attended Sessions (Numerator)
- Count of `AttendanceRecord` rows with `status == 'PRESENT'` across the student's eligible `CONDUCTED` sessions.
- Unmarked sessions (eligible `CONDUCTED` sessions with no `AttendanceRecord` or `UNMARKED`) count in the denominator and not in the numerator.

## 3. Threshold Comparison & Rounding
- **Unrounded comparison:** `unrounded_pct = (attended / total_conducted) * 100.0`.
- **Deficiency rule:** `is_deficient = (unrounded_pct < threshold)` when `total_conducted > 0`, else `False`. (A student with `74.996%` is deficient even though display rounding shows `75.00%`.)
- **Display rounding:** `round(unrounded_pct, 2)` when `total_conducted > 0`.
- **Zero-session convention:** When `total_conducted == 0`, `is_deficient` is `False` (compliant neutral default) and display surfaces show `"N/A"` / `"—"` (never fabricated percentages).
