import pytest
from datetime import date, time
from apps.timetable.models import LectureSession
from apps.attendance.models import AttendanceRecord
from apps.attendance.services import calculate_student_attendance

@pytest.mark.django_db
def test_calculation_exact_75_percent_threshold(academic_setup, faculty_user):
    """
    Statutory Rule:
    attendance < 75% means below threshold.
    Exactly 75.00% is NOT below threshold.
    """
    student = academic_setup['students'][0]
    div = academic_setup['division']
    sub = academic_setup['subject_theory']
    room = academic_setup['room_class']

    # Create 4 conducted sessions: student attended 3, absent in 1 -> 3/4 = 75.00%
    for i in range(4):
        sess = LectureSession.objects.create(
            division=div,
            subject=sub,
            faculty=faculty_user,
            room=room,
            session_date=date(2026, 10, i + 1),
            start_time=time(10, 0),
            end_time=time(11, 0),
            status='CONDUCTED'
        )
        status_val = 'PRESENT' if i < 3 else 'ABSENT'
        AttendanceRecord.objects.create(
            session=sess,
            student=student,
            status=status_val,
            marked_by=faculty_user
        )

    metrics = calculate_student_attendance(student, subject_id=sub.id)
    assert metrics['total_conducted'] == 4
    assert metrics['total_attended'] == 3
    assert metrics['overall_percentage'] == 75.00
    assert metrics['is_deficient'] is False # Exactly 75.00% is COMPLIANT

@pytest.mark.django_db
def test_calculation_strictly_below_75_percent(academic_setup, faculty_user):
    """
    If student attends 2 out of 4 sessions -> 50.00% -> strictly deficient (< 75%).
    """
    student = academic_setup['students'][0]
    div = academic_setup['division']
    sub = academic_setup['subject_theory']
    room = academic_setup['room_class']

    for i in range(4):
        sess = LectureSession.objects.create(
            division=div,
            subject=sub,
            faculty=faculty_user,
            room=room,
            session_date=date(2026, 10, i + 1),
            start_time=time(10, 0),
            end_time=time(11, 0),
            status='CONDUCTED'
        )
        status_val = 'PRESENT' if i < 2 else 'ABSENT'
        AttendanceRecord.objects.create(
            session=sess,
            student=student,
            status=status_val,
            marked_by=faculty_user
        )

    metrics = calculate_student_attendance(student, subject_id=sub.id)
    assert metrics['total_conducted'] == 4
    assert metrics['total_attended'] == 2
    assert metrics['overall_percentage'] == 50.00
    assert metrics['is_deficient'] is True # Below 75%

@pytest.mark.django_db
def test_cancelled_sessions_excluded_from_denominator(academic_setup, faculty_user):
    student = academic_setup['students'][0]
    div = academic_setup['division']
    sub = academic_setup['subject_theory']
    room = academic_setup['room_class']

    # 2 Conducted sessions (student attended both)
    for i in range(2):
        sess = LectureSession.objects.create(
            division=div,
            subject=sub,
            faculty=faculty_user,
            room=room,
            session_date=date(2026, 10, i + 1),
            start_time=time(10, 0),
            end_time=time(11, 0),
            status='CONDUCTED'
        )
        AttendanceRecord.objects.create(
            session=sess,
            student=student,
            status='PRESENT',
            marked_by=faculty_user
        )

    # 1 CANCELLED session
    LectureSession.objects.create(
        division=div,
        subject=sub,
        faculty=faculty_user,
        room=room,
        session_date=date(2026, 10, 5),
        start_time=time(10, 0),
        end_time=time(11, 0),
        status='CANCELLED',
        cancellation_reason="College sports day"
    )

    # Denominator should be 2, not 3! Percentage should be 100%, not 66.6%
    metrics = calculate_student_attendance(student, subject_id=sub.id)
    assert metrics['total_conducted'] == 2
    assert metrics['total_attended'] == 2
    assert metrics['overall_percentage'] == 100.00
    assert metrics['is_deficient'] is False


@pytest.mark.django_db
def test_calculation_preserves_historical_division_transfer_records(academic_setup, faculty_user):
    """
    If a student is transferred from Division A to Division B, attendance records
    conducted while in Division A must not be lost from their cumulative calculation.
    """
    from apps.academics.models import Division

    student = academic_setup['students'][0]
    div_a = academic_setup['division']
    sub = academic_setup['subject_theory']
    room = academic_setup['room_class']

    # 1 Conducted session in Div A (attended by student)
    sess_a = LectureSession.objects.create(
        division=div_a,
        subject=sub,
        faculty=faculty_user,
        room=room,
        session_date=date(2026, 10, 1),
        start_time=time(10, 0),
        end_time=time(11, 0),
        status='CONDUCTED'
    )
    AttendanceRecord.objects.create(
        session=sess_a,
        student=student,
        status='PRESENT',
        marked_by=faculty_user
    )

    # Student transferred to Division B
    div_b = Division.objects.create(
        semester=academic_setup['semester'],
        name="Division B",
        code="DIV-B"
    )
    student.division = div_b
    student.save()

    # 1 Conducted session in Div B (attended by student)
    sess_b = LectureSession.objects.create(
        division=div_b,
        subject=sub,
        faculty=faculty_user,
        room=room,
        session_date=date(2026, 10, 2),
        start_time=time(10, 0),
        end_time=time(11, 0),
        status='CONDUCTED'
    )
    AttendanceRecord.objects.create(
        session=sess_b,
        student=student,
        status='PRESENT',
        marked_by=faculty_user
    )

    # Total conducted should be 2 (1 in Div A + 1 in Div B) and total attended 2 (100.00%)
    metrics = calculate_student_attendance(student, subject_id=sub.id)
    assert metrics['total_conducted'] == 2
    assert metrics['total_attended'] == 2
    assert metrics['overall_percentage'] == 100.00
    assert metrics['is_deficient'] is False


@pytest.mark.django_db
def test_calculation_student_with_no_attendance_records(academic_setup, faculty_user):
    """
    1. Student in a division with no conducted sessions has 0 conducted, 0 attended (100.00% default).
    Sessions conducted in other divisions where this student has no records must NOT be counted.
    When sessions are conducted in their own division, conducted increases and attended stays 0 (0.00%).
    """
    from apps.academics.models import Division
    student = academic_setup['students'][0]
    div_a = academic_setup['division']
    sub = academic_setup['subject_theory']
    room = academic_setup['room_class']

    # 3 sessions conducted in Division A for other students
    for i in range(3):
        LectureSession.objects.create(
            division=div_a,
            subject=sub,
            faculty=faculty_user,
            room=room,
            session_date=date(2026, 10, i + 1),
            start_time=time(10, 0),
            end_time=time(11, 0),
            status='CONDUCTED'
        )

    # Student belongs to Division B where 0 sessions have been conducted
    div_b = Division.objects.create(semester=academic_setup['semester'], name="Division B", code="DIV-B")
    student.division = div_b
    student.save()

    metrics = calculate_student_attendance(student, subject_id=sub.id)
    assert metrics['total_conducted'] == 0
    assert metrics['total_attended'] == 0
    assert metrics['overall_percentage'] is None
    assert metrics['display_status'] == 'No sessions held'
    assert metrics['is_deficient'] is False

    # Now Division B conducts 2 sessions which student should have attended, but has no marks yet
    for i in range(2):
        LectureSession.objects.create(
            division=div_b,
            subject=sub,
            faculty=faculty_user,
            room=room,
            session_date=date(2026, 10, 10 + i),
            start_time=time(10, 0),
            end_time=time(11, 0),
            status='CONDUCTED'
        )

    metrics_after = calculate_student_attendance(student, subject_id=sub.id)
    assert metrics_after['total_conducted'] == 2
    assert metrics_after['total_attended'] == 0
    assert metrics_after['overall_percentage'] == 0.00
    assert metrics_after['is_deficient'] is True


@pytest.mark.django_db
def test_calculation_double_counting_prevention(academic_setup, faculty_user):
    """
    2. Verify union query .distinct() prevents double-counting when student has records
    in current and previous division sessions, and that subsequent sessions in old division are ignored.
    """
    from apps.academics.models import Division
    student = academic_setup['students'][0]
    div_a = academic_setup['division']
    div_b = Division.objects.create(semester=academic_setup['semester'], name="Division B", code="DIV-B")
    sub = academic_setup['subject_theory']
    room = academic_setup['room_class']

    # Div A session 1 (student attended)
    s1 = LectureSession.objects.create(
        division=div_a, subject=sub, faculty=faculty_user, room=room,
        session_date=date(2026, 10, 1), start_time=time(9, 0), end_time=time(10, 0), status='CONDUCTED'
    )
    AttendanceRecord.objects.create(session=s1, student=student, status='PRESENT', marked_by=faculty_user)

    # Student moves to Div B
    student.division = div_b
    student.save()

    # Div B session 1 (student attended)
    s2 = LectureSession.objects.create(
        division=div_b, subject=sub, faculty=faculty_user, room=room,
        session_date=date(2026, 10, 2), start_time=time(9, 0), end_time=time(10, 0), status='CONDUCTED'
    )
    AttendanceRecord.objects.create(session=s2, student=student, status='PRESENT', marked_by=faculty_user)

    # Div A conducts session 2 AFTER student left (student was not enrolled and has no record)
    LectureSession.objects.create(
        division=div_a, subject=sub, faculty=faculty_user, room=room,
        session_date=date(2026, 10, 3), start_time=time(9, 0), end_time=time(10, 0), status='CONDUCTED'
    )

    metrics = calculate_student_attendance(student, subject_id=sub.id)
    assert metrics['total_conducted'] == 2
    assert metrics['total_attended'] == 2
    assert metrics['overall_percentage'] == 100.00


@pytest.mark.django_db
def test_calculation_lab_batch_eligibility_isolation(academic_setup, faculty_user):
    """
    3. Student in Batch B1 must NOT have Batch B2 lab sessions counted in their denominator or numerator.
    """
    student = academic_setup['students'][0]
    student.batch = "B1"
    student.save()

    div = academic_setup['division']
    sub_lab = academic_setup['subject_lab']
    room = academic_setup['room_lab']

    # Lab session for Batch B1 (student attended)
    lab1 = LectureSession.objects.create(
        division=div, subject=sub_lab, faculty=faculty_user, room=room,
        session_date=date(2026, 10, 1), start_time=time(14, 0), end_time=time(16, 0),
        session_type='LAB', batch='B1', status='CONDUCTED'
    )
    AttendanceRecord.objects.create(session=lab1, student=student, status='PRESENT', marked_by=faculty_user)

    # Lab session for Batch B2 (conducted for different batch, student not in B2)
    LectureSession.objects.create(
        division=div, subject=sub_lab, faculty=faculty_user, room=room,
        session_date=date(2026, 10, 2), start_time=time(14, 0), end_time=time(16, 0),
        session_type='LAB', batch='B2', status='CONDUCTED'
    )

    metrics = calculate_student_attendance(student, subject_id=sub_lab.id)
    assert metrics['lab_conducted'] == 1
    assert metrics['lab_attended'] == 1
    assert metrics['lab_percentage'] == 100.00
    assert metrics['total_conducted'] == 1
    assert metrics['total_attended'] == 1


@pytest.mark.django_db
def test_calculation_multiple_division_transfers(academic_setup, faculty_user):
    """
    4. Mid-semester multi-transfer: A -> B -> C. Verify all historical conducted sessions
    with attendance records are preserved and non-attended sessions from old divisions are ignored.
    """
    from apps.academics.models import Division
    student = academic_setup['students'][0]
    div_a = academic_setup['division']
    div_b = Division.objects.create(semester=academic_setup['semester'], name="Division B", code="DIV-B")
    div_c = Division.objects.create(semester=academic_setup['semester'], name="Division C", code="DIV-C")
    sub = academic_setup['subject_theory']
    room = academic_setup['room_class']

    # Div A: 2 sessions (attended 2)
    for i in range(2):
        s = LectureSession.objects.create(
            division=div_a, subject=sub, faculty=faculty_user, room=room,
            session_date=date(2026, 10, i + 1), start_time=time(9, 0), end_time=time(10, 0), status='CONDUCTED'
        )
        AttendanceRecord.objects.create(session=s, student=student, status='PRESENT', marked_by=faculty_user)

    # Transfer to Div B
    student.division = div_b
    student.save()

    # Div B: 2 sessions (attended 1, absent 1)
    for i in range(2):
        s = LectureSession.objects.create(
            division=div_b, subject=sub, faculty=faculty_user, room=room,
            session_date=date(2026, 10, 5 + i), start_time=time(9, 0), end_time=time(10, 0), status='CONDUCTED'
        )
        status_val = 'PRESENT' if i == 0 else 'ABSENT'
        AttendanceRecord.objects.create(session=s, student=student, status=status_val, marked_by=faculty_user)

    # Div A conducts session after transfer (no record for student)
    LectureSession.objects.create(
        division=div_a, subject=sub, faculty=faculty_user, room=room,
        session_date=date(2026, 10, 8), start_time=time(9, 0), end_time=time(10, 0), status='CONDUCTED'
    )

    # Transfer to Div C
    student.division = div_c
    student.save()

    # Div C: 2 sessions (attended 2)
    for i in range(2):
        s = LectureSession.objects.create(
            division=div_c, subject=sub, faculty=faculty_user, room=room,
            session_date=date(2026, 10, 10 + i), start_time=time(9, 0), end_time=time(10, 0), status='CONDUCTED'
        )
        AttendanceRecord.objects.create(session=s, student=student, status='PRESENT', marked_by=faculty_user)

    # Div B conducts session after transfer (no record for student)
    LectureSession.objects.create(
        division=div_b, subject=sub, faculty=faculty_user, room=room,
        session_date=date(2026, 10, 15), start_time=time(9, 0), end_time=time(10, 0), status='CONDUCTED'
    )

    metrics = calculate_student_attendance(student, subject_id=sub.id)
    # Total conducted = 2 (Div A) + 2 (Div B) + 2 (Div C) = 6
    # Attended = 2 (A) + 1 (B) + 2 (C) = 5 -> 5/6 = 83.33%
    assert metrics['total_conducted'] == 6
    assert metrics['total_attended'] == 5
    assert metrics['overall_percentage'] == 83.33
    assert metrics['is_deficient'] is False


@pytest.mark.django_db
def test_calculation_inactive_and_archived_student(academic_setup, faculty_user):
    """
    5. Inactive/archived/graduated students still compute historical percentages correctly.
    """
    student = academic_setup['students'][0]
    div = academic_setup['division']
    sub = academic_setup['subject_theory']
    room = academic_setup['room_class']

    # 4 sessions (attended 3, absent 1 -> 75.00%)
    for i in range(4):
        s = LectureSession.objects.create(
            division=div, subject=sub, faculty=faculty_user, room=room,
            session_date=date(2026, 10, i + 1), start_time=time(10, 0), end_time=time(11, 0), status='CONDUCTED'
        )
        AttendanceRecord.objects.create(
            session=s, student=student, status='PRESENT' if i < 3 else 'ABSENT', marked_by=faculty_user
        )

    # Archive student
    student.status = 'ARCHIVED'
    student.save()

    metrics = calculate_student_attendance(student, subject_id=sub.id)
    assert metrics['total_conducted'] == 4
    assert metrics['total_attended'] == 3
    assert metrics['overall_percentage'] == 75.00
    assert metrics['is_deficient'] is False


@pytest.mark.django_db
def test_calculation_cancelled_session_exclusion_theory_and_lab_mix(academic_setup, faculty_user):
    """
    6. Both Theory and Lab cancelled sessions are strictly excluded from denominators.
    """
    student = academic_setup['students'][0]
    student.batch = "B1"
    student.save()

    div = academic_setup['division']
    sub_th = academic_setup['subject_theory']
    sub_lb = academic_setup['subject_lab']
    room_c = academic_setup['room_class']
    room_l = academic_setup['room_lab']

    # Theory: 2 conducted (attended 2), 1 cancelled
    for i in range(2):
        s = LectureSession.objects.create(
            division=div, subject=sub_th, faculty=faculty_user, room=room_c,
            session_date=date(2026, 10, i + 1), start_time=time(9, 0), end_time=time(10, 0),
            session_type='THEORY', status='CONDUCTED'
        )
        AttendanceRecord.objects.create(session=s, student=student, status='PRESENT', marked_by=faculty_user)
    LectureSession.objects.create(
        division=div, subject=sub_th, faculty=faculty_user, room=room_c,
        session_date=date(2026, 10, 3), start_time=time(9, 0), end_time=time(10, 0),
        session_type='THEORY', status='CANCELLED', cancellation_reason="Holiday"
    )

    # Lab: 2 conducted (attended 1, absent 1), 1 cancelled
    for i in range(2):
        s = LectureSession.objects.create(
            division=div, subject=sub_lb, faculty=faculty_user, room=room_l,
            session_date=date(2026, 10, i + 4), start_time=time(14, 0), end_time=time(16, 0),
            session_type='LAB', batch='B1', status='CONDUCTED'
        )
        AttendanceRecord.objects.create(
            session=s, student=student, status='PRESENT' if i == 0 else 'ABSENT', marked_by=faculty_user
        )
    LectureSession.objects.create(
        division=div, subject=sub_lb, faculty=faculty_user, room=room_l,
        session_date=date(2026, 10, 6), start_time=time(14, 0), end_time=time(16, 0),
        session_type='LAB', batch='B1', status='CANCELLED', cancellation_reason="Maintenance"
    )

    metrics = calculate_student_attendance(student)
    assert metrics['theory_conducted'] == 2
    assert metrics['theory_attended'] == 2
    assert metrics['theory_percentage'] == 100.00

    assert metrics['lab_conducted'] == 2
    assert metrics['lab_attended'] == 1
    assert metrics['lab_percentage'] == 50.00

    assert metrics['total_conducted'] == 4
    assert metrics['total_attended'] == 3
    assert metrics['overall_percentage'] == 75.00
    assert metrics['is_deficient'] is False


@pytest.mark.django_db
def test_calculation_theory_vs_lab_consistency(academic_setup, faculty_user):
    """
    7. Verify theory_percentage, lab_percentage, and overall_percentage are all independently correct.
    """
    student = academic_setup['students'][0]
    student.batch = "B1"
    student.save()

    div = academic_setup['division']
    sub_th = academic_setup['subject_theory']
    sub_lb = academic_setup['subject_lab']
    room_c = academic_setup['room_class']
    room_l = academic_setup['room_lab']

    # 4 Theory conducted, all 4 attended -> 100.00%
    for i in range(4):
        s = LectureSession.objects.create(
            division=div, subject=sub_th, faculty=faculty_user, room=room_c,
            session_date=date(2026, 10, i + 1), start_time=time(9, 0), end_time=time(10, 0),
            session_type='THEORY', status='CONDUCTED'
        )
        AttendanceRecord.objects.create(session=s, student=student, status='PRESENT', marked_by=faculty_user)

    # 2 Lab conducted, 1 attended, 1 absent -> 50.00%
    for i in range(2):
        s = LectureSession.objects.create(
            division=div, subject=sub_lb, faculty=faculty_user, room=room_l,
            session_date=date(2026, 10, i + 5), start_time=time(14, 0), end_time=time(16, 0),
            session_type='LAB', batch='B1', status='CONDUCTED'
        )
        AttendanceRecord.objects.create(
            session=s, student=student, status='PRESENT' if i == 0 else 'ABSENT', marked_by=faculty_user
        )

    # Overall: 5 attended out of 6 conducted = 83.33%
    metrics = calculate_student_attendance(student)
    assert metrics['theory_conducted'] == 4
    assert metrics['theory_attended'] == 4
    assert metrics['theory_percentage'] == 100.00

    assert metrics['lab_conducted'] == 2
    assert metrics['lab_attended'] == 1
    assert metrics['lab_percentage'] == 50.00

    assert metrics['total_conducted'] == 6
    assert metrics['total_attended'] == 5
    assert metrics['overall_percentage'] == 83.33
    assert metrics['is_deficient'] is False


@pytest.mark.django_db
def test_calculation_correction_record_updates_percentage(academic_setup, faculty_user, hod_user):
    """
    8. Approving a correction request updates student attendance metrics immediately.
    """
    from apps.corrections.services import submit_correction_request, review_correction_request
    student = academic_setup['students'][0]
    div = academic_setup['division']
    sub = academic_setup['subject_theory']
    room = academic_setup['room_class']

    # 4 sessions: 2 PRESENT, 2 ABSENT -> 50.00%
    records = []
    for i in range(4):
        s = LectureSession.objects.create(
            division=div, subject=sub, faculty=faculty_user, room=room,
            session_date=date(2026, 10, i + 1), start_time=time(9, 0), end_time=time(10, 0), status='CONDUCTED'
        )
        rec = AttendanceRecord.objects.create(
            session=s, student=student, status='PRESENT' if i < 2 else 'ABSENT', marked_by=faculty_user
        )
        records.append(rec)

    # Initial metric: 50.00% (deficient)
    initial_metrics = calculate_student_attendance(student, subject_id=sub.id)
    assert initial_metrics['total_attended'] == 2
    assert initial_metrics['overall_percentage'] == 50.00
    assert initial_metrics['is_deficient'] is True

    # Submit correction for records[2] (change ABSENT -> PRESENT)
    req = submit_correction_request(
        record=records[2],
        new_status='PRESENT',
        reason="Student was present; biometric scanner glitch.",
        user=faculty_user
    )

    # If within 24h grace window, auto-applied; if pending, approve by HOD
    if req.status == 'PENDING':
        review_correction_request(req, approved=True, reviewer=hod_user, remarks="Approved after verification.")

    # Re-calculate metric: 3 attended / 4 conducted -> 75.00% (compliant)
    updated_metrics = calculate_student_attendance(student, subject_id=sub.id)
    assert updated_metrics['total_attended'] == 3
    assert updated_metrics['overall_percentage'] == 75.00
    assert updated_metrics['is_deficient'] is False


@pytest.mark.django_db
def test_zero_eligible_sessions_does_not_flag_deficiency(academic_setup, faculty_user):
    """
    A student with no conducted sessions (e.g. semester just started)
    must NOT be flagged as attendance-deficient.
    The API returns total_conducted=0, total_attended=0, overall_percentage=100.00,
    is_deficient=False — and reports must treat this as 'no data' not '100% compliant'.
    """
    from apps.notifications.services import evaluate_threshold_for_division
    from apps.notifications.models import NotificationOutbox, NotificationState
    from apps.reports.views import build_report_data

    student = academic_setup['students'][0]
    div = academic_setup['division']
    sub = academic_setup['subject_theory']

    # No sessions have been conducted
    metrics = calculate_student_attendance(student, subject_id=sub.id)
    assert metrics['total_conducted'] == 0
    assert metrics['total_attended'] == 0
    assert metrics['total_absent'] == 0
    assert metrics['overall_percentage'] is None
    assert metrics['display_status'] == 'No sessions held'
    assert metrics['is_deficient'] is False

    # Notification evaluator must skip zero-conducted students and NOT create warnings or state
    evaluate_threshold_for_division(div, sub)
    assert NotificationOutbox.objects.filter(student=student).count() == 0
    assert NotificationState.objects.filter(student=student, subject=sub).count() == 0

    # Report builder must mark zero-conducted sessions as No sessions held, not DEFICIENT
    _, _, _, headers, rows = build_report_data(div.id, sub.id)
    student_row = [r for r in rows if r[0] == student.roll_number][0]
    assert student_row[3] == 0  # Conducted = 0
    assert student_row[4] == 0  # Attended = 0
    assert student_row[8] == "No sessions held"
    assert student_row[9] == "No sessions held"


@pytest.mark.django_db
def test_division_transfer_denominator_with_historical_absences(academic_setup, faculty_user):
    """
    Concern B Scenario 1:
    Student was in Division A (sessions 1-5 conducted), transfers to Division B (sessions 6-10 conducted).
    - Records for sessions 1-3 in Div A (Present: 1, 2; Absent: 3)
    - NO record for sessions 4, 5 in Div A (transferred before those sessions were held)
    - Records for sessions 6-9 in Div B (Present: 6, 7, 8; Absent: 9)
    - NO record for session 10 in Div B (one session after the data we have)

    Expected denominator: Sessions 1, 2, 3 (from Div A with records) + Sessions 6, 7, 8, 9, 10 (Div B is current division, all conducted sessions count)
    = 8 sessions in denominator
    Expected attended: 2 + 3 = 5 sessions
    Expected %: 5/8 = 62.5% -> DEFICIENT
    """
    from apps.academics.models import Division

    student = academic_setup['students'][0]
    div_a = academic_setup['division']
    sub = academic_setup['subject_theory']
    room = academic_setup['room_class']

    # Div A: sessions 1 to 5 conducted
    # Sessions 1-3 have records (Present: 1, 2; Absent: 3)
    for i in range(1, 4):
        sess = LectureSession.objects.create(
            division=div_a, subject=sub, faculty=faculty_user, room=room,
            session_date=date(2026, 10, i), start_time=time(9, 0), end_time=time(10, 0),
            session_type='THEORY', status='CONDUCTED'
        )
        AttendanceRecord.objects.create(
            session=sess, student=student,
            status='PRESENT' if i in [1, 2] else 'ABSENT',
            marked_by=faculty_user
        )

    # Sessions 4, 5 in Div A conducted without student record (transferred before these sessions)
    for i in range(4, 6):
        LectureSession.objects.create(
            division=div_a, subject=sub, faculty=faculty_user, room=room,
            session_date=date(2026, 10, i), start_time=time(9, 0), end_time=time(10, 0),
            session_type='THEORY', status='CONDUCTED'
        )

    # Student transfers to Division B
    div_b = Division.objects.create(
        semester=academic_setup['semester'],
        name="Division B",
        code="DIV-B"
    )
    student.division = div_b
    student.save()

    # Div B: sessions 6 to 10 conducted
    # Sessions 6-9 have records (Present: 6, 7, 8; Absent: 9)
    for i in range(6, 10):
        sess = LectureSession.objects.create(
            division=div_b, subject=sub, faculty=faculty_user, room=room,
            session_date=date(2026, 10, i), start_time=time(9, 0), end_time=time(10, 0),
            session_type='THEORY', status='CONDUCTED'
        )
        AttendanceRecord.objects.create(
            session=sess, student=student,
            status='PRESENT' if i in [6, 7, 8] else 'ABSENT',
            marked_by=faculty_user
        )

    # Session 10 in Div B conducted, but no record exists yet for this student
    LectureSession.objects.create(
        division=div_b, subject=sub, faculty=faculty_user, room=room,
        session_date=date(2026, 10, 10), start_time=time(9, 0), end_time=time(10, 0),
        session_type='THEORY', status='CONDUCTED'
    )

    metrics = calculate_student_attendance(student, subject_id=sub.id)
    # Denominator: 3 (Div A with records) + 5 (Div B current conducted) = 8
    assert metrics['total_conducted'] == 8
    # Attended: 2 (Div A) + 3 (Div B) = 5
    assert metrics['total_attended'] == 5
    # Total absent: 8 - 5 = 3
    assert metrics['total_absent'] == 3
    # Percentage: 5/8 * 100 = 62.5%
    assert metrics['overall_percentage'] == 62.50
    # 62.50% < 75.00% -> DEFICIENT
    assert metrics['is_deficient'] is True


@pytest.mark.django_db
def test_lab_batch_transfer_within_same_division(academic_setup, faculty_user):
    """
    Concern B Scenario 2:
    Student starts in Division A, Batch B1.
    Lab sessions 1-3 for Batch B1 conducted (student attended 1, 2; absent in 3).
    Student switches to Batch B2 mid-semester.
    Lab sessions 4-6 for Batch B2 conducted (student attended 4, 5, 6).
    Session 7 conducted for Batch B1 after transfer (student has NO record).

    Expected:
    - B1 lab sessions with student records: 1, 2, 3 (2 attended, 1 absent)
    - B2 lab sessions conducted: 4, 5, 6 (3 attended)
    - B1 session 7 has no record -> excluded
    Denominator = 6 lab sessions
    Attended = 2 + 3 = 5 lab sessions
    Lab % = 5/6 = 83.33% -> NOT DEFICIENT
    """
    student = academic_setup['students'][0]
    student.batch = "B1"
    student.save()

    div = academic_setup['division']
    sub_lab = academic_setup['subject_lab']
    room_lab = academic_setup['room_lab']

    # B1 Lab sessions 1-3 conducted: Present in 1, 2; Absent in 3
    for i in range(1, 4):
        sess = LectureSession.objects.create(
            division=div, subject=sub_lab, faculty=faculty_user, room=room_lab,
            session_date=date(2026, 10, i), start_time=time(14, 0), end_time=time(16, 0),
            session_type='LAB', batch='B1', status='CONDUCTED'
        )
        AttendanceRecord.objects.create(
            session=sess, student=student,
            status='PRESENT' if i in [1, 2] else 'ABSENT',
            marked_by=faculty_user
        )

    # Student switches to Batch B2 mid-semester
    student.batch = "B2"
    student.save()

    # B2 Lab sessions 4-6 conducted: Present in 4, 5, 6
    for i in range(4, 7):
        sess = LectureSession.objects.create(
            division=div, subject=sub_lab, faculty=faculty_user, room=room_lab,
            session_date=date(2026, 10, i), start_time=time(14, 0), end_time=time(16, 0),
            session_type='LAB', batch='B2', status='CONDUCTED'
        )
        AttendanceRecord.objects.create(
            session=sess, student=student,
            status='PRESENT',
            marked_by=faculty_user
        )

    # B1 Lab session 7 conducted after transfer; student is in B2 so has no record
    LectureSession.objects.create(
        division=div, subject=sub_lab, faculty=faculty_user, room=room_lab,
        session_date=date(2026, 10, 7), start_time=time(14, 0), end_time=time(16, 0),
        session_type='LAB', batch='B1', status='CONDUCTED'
    )

    metrics = calculate_student_attendance(student, subject_id=sub_lab.id)
    assert metrics['lab_conducted'] == 6
    assert metrics['lab_attended'] == 5
    assert metrics['lab_percentage'] == 83.33
    assert metrics['total_conducted'] == 6
    assert metrics['total_attended'] == 5
    assert metrics['overall_percentage'] == 83.33
    assert metrics['is_deficient'] is False


@pytest.mark.django_db
def test_division_enrollment_history_scopes_denominators(academic_setup, faculty_user):
    """
    DATA-01: Verify that when DivisionEnrollment records are present, statutory calculation
    scopes session denominators strictly to the intervals of active enrollment.
    """
    from apps.academics.models import Division
    from apps.students.models import Student, DivisionEnrollment
    from apps.students.services import enroll_student_in_division

    div_a = Division.objects.create(name='Division Alpha', semester=academic_setup['semester'])
    div_b = Division.objects.create(name='Division Beta', semester=academic_setup['semester'])
    sub = academic_setup['subject_theory']
    room = academic_setup['room_class']

    student = Student.objects.create(
        prn='23060361247777',
        roll_number='ENR-01',
        full_name='Enrollment Test Student',
        official_email='enrollment.student@gcoek.ac.in',
        division=div_a
    )

    # 1. Enrolled in Div A for August (2026-08-01 to 2026-08-31)
    enroll_student_in_division(student, div_a, start_date=date(2026, 8, 1))

    # Conduct 4 sessions in Div A in August (Attended 3)
    for i in range(1, 5):
        s = LectureSession.objects.create(
            division=div_a, subject=sub, faculty=faculty_user, room=room,
            session_date=date(2026, 8, i), start_time=time(9, 0), end_time=time(10, 0), status='CONDUCTED'
        )
        AttendanceRecord.objects.create(
            session=s, student=student,
            status='PRESENT' if i <= 3 else 'ABSENT',
            marked_by=faculty_user
        )

    # Div B conducts 4 sessions in August (before student enrolled in Div B!) at non-colliding time
    for i in range(1, 5):
        LectureSession.objects.create(
            division=div_b, subject=sub, faculty=faculty_user, room=room,
            session_date=date(2026, 8, i), start_time=time(11, 0), end_time=time(12, 0), status='CONDUCTED'
        )

    # 2. Transfer student to Div B on 2026-09-01
    enroll_student_in_division(student, div_b, start_date=date(2026, 9, 1))

    # Div A conducts 3 sessions in September (after student transferred out of Div A!) at non-colliding time
    for i in range(1, 4):
        LectureSession.objects.create(
            division=div_a, subject=sub, faculty=faculty_user, room=room,
            session_date=date(2026, 9, i), start_time=time(11, 0), end_time=time(12, 0), status='CONDUCTED'
        )

    # Div B conducts 6 sessions in September (Attended all 6)
    for i in range(1, 7):
        s = LectureSession.objects.create(
            division=div_b, subject=sub, faculty=faculty_user, room=room,
            session_date=date(2026, 9, i), start_time=time(9, 0), end_time=time(10, 0), status='CONDUCTED'
        )
        AttendanceRecord.objects.create(
            session=s, student=student,
            status='PRESENT',
            marked_by=faculty_user
        )

    # 3. Calculate metrics:
    # Denominator should be: 4 (Div A August) + 6 (Div B September) = 10 sessions.
    # Numerator should be: 3 (Div A August) + 6 (Div B September) = 9 sessions.
    # Percentage = 9 / 10 = 90.00%.
    metrics = calculate_student_attendance(student, subject_id=sub.id)
    assert metrics['total_conducted'] == 10
    assert metrics['total_attended'] == 9
    assert metrics['overall_percentage'] == 90.00
    assert metrics['is_deficient'] is False

