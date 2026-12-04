import pytest
from datetime import date, time
from django.utils import timezone
from apps.attendance.models import AttendanceRecord
from apps.timetable.models import LectureSession
from apps.faculty.models import FacultyAssignment
from apps.notifications.models import AttendanceIntervention
from apps.academics.models import Department, Program, Semester, AcademicYear, Division, Subject
from apps.students.models import GuardianContact, Student
from apps.accounts.models import User

@pytest.mark.django_db
def test_student_intervention_context_success(auth_client_principal, academic_setup, faculty_user):
    student = academic_setup['students'][0]
    GuardianContact.objects.create(
        institution=student.institution,
        student=student,
        relationship='FATHER',
        full_name="Mr. Suresh Sharma",
        email="suresh.sharma@example.com",
        phone="+91 98765 43210",
        is_verified=True,
        consent_given=True,
        is_primary=True,
    )

    # Assign faculty to subject
    FacultyAssignment.objects.create(
        faculty=faculty_user,
        subject=academic_setup['subject_theory'],
        division=academic_setup['division'],
        academic_year=academic_setup['academic_year'],
        is_primary=True,
        is_active=True
    )

    # Conduct 4 sessions, student attended 2 -> 50% attendance (below 75% threshold)
    for i in range(4):
        sess = LectureSession.objects.create(
            division=academic_setup['division'],
            subject=academic_setup['subject_theory'],
            faculty=faculty_user,
            room=academic_setup['room_class'],
            session_date=date(2026, 8, 1 + i),
            start_time=time(10, 0),
            end_time=time(11, 0),
            session_type='THEORY',
            status='CONDUCTED'
        )
        AttendanceRecord.objects.create(
            session=sess,
            student=student,
            marked_by=faculty_user,
            status='PRESENT' if i < 2 else 'ABSENT'
        )

    res = auth_client_principal.get(f"/api/v1/notifications/intervention/student-context/?student_id={student.id}")
    assert res.status_code == 200
    data = res.json()
    assert data['success'] is True

    # Student metadata & privacy display
    assert data['student']['id'] == student.id
    assert data['student']['roll_number'] == student.roll_number
    assert data['student']['last_4_prn'] == student.last_4_prn

    # Authoritative attendance metrics
    att = data['attendance']
    assert att['total_conducted'] == 4
    assert att['total_attended'] == 2
    assert att['overall_percentage'] == 50.0
    assert att['is_deficient'] is True
    assert att['recovery_lectures_needed'] > 0

    # Contacts verification
    contacts = data['contacts']
    assert contacts['student']['email'] == student.official_email
    assert contacts['student']['available'] is True

    assert contacts['parent']['email'] == "suresh.sharma@example.com"
    assert contacts['parent']['name'] == "Mr. Suresh Sharma"
    assert contacts['parent']['available'] is True

    assert len(contacts['teachers']) > 0
    assert contacts['teachers'][0]['email'] == faculty_user.email

    assert contacts['class_coordinator']['email'] == faculty_user.email
    assert contacts['class_coordinator']['available'] is True

    # Pre-rendered templates
    templates = data['templates']
    assert 'PARENT_ALERT' in templates
    assert 'STUDENT_WARNING' in templates
    assert student.full_name in templates['PARENT_ALERT']['body']
    assert "50.0%" in templates['PARENT_ALERT']['body']


@pytest.mark.django_db
def test_student_intervention_context_missing_parent_contact(auth_client_principal, academic_setup):
    student = academic_setup['students'][1]
    student.parent_email = None
    student.parent_name = ""
    student.save()

    res = auth_client_principal.get(f"/api/v1/notifications/intervention/student-context/?student_id={student.id}")
    assert res.status_code == 200
    data = res.json()
    parent_contact = data['contacts']['parent']

    assert parent_contact['available'] is False
    assert parent_contact['email'] is None
    assert parent_contact['missing_reason'] is not None


@pytest.mark.django_db(transaction=True)
def test_send_single_intervention_success(auth_client_principal, academic_setup):
    student = academic_setup['students'][0]
    GuardianContact.objects.create(
        institution=student.institution,
        student=student,
        relationship='GUARDIAN',
        full_name="Mr. Guardian",
        email="guardian@example.com",
        is_verified=True,
        consent_given=True,
        is_primary=True,
    )

    payload = {
        'student_id': student.id,
        'recipient_type': 'PARENT',
        'recipient_name': 'Mr. Guardian',
        'recipient_email': 'guardian@example.com',
        'template_type': 'PARENT_ALERT',
        'subject_line': 'Statutory Notice: Attendance Below Required Threshold',
        'message_body': 'Dear Mr. Guardian, your ward has fallen below 75% attendance.',
    }

    res = auth_client_principal.post("/api/v1/notifications/intervention/send/", data=payload, format='json')
    assert res.status_code == 201
    data = res.json()
    assert data['success'] is True
    assert data['intervention']['recipient_email'] == 'guardian@example.com'
    assert data['intervention']['status'] in ('QUEUED', 'ACCEPTED_BY_PROVIDER')

    # Check database persistence
    saved = AttendanceIntervention.objects.get(id=data['intervention']['id'])
    assert saved.student == student
    assert saved.recipient_email == 'guardian@example.com'
    assert saved.outbox_item is not None
    if saved.status == 'QUEUED':
        from apps.notifications.tasks import dispatch_outbox_notification
        dispatch_outbox_notification(saved.outbox_item_id)
        saved.refresh_from_db()
    assert saved.status == 'ACCEPTED_BY_PROVIDER'
    assert saved.sent_at is not None


@pytest.mark.django_db
def test_bulk_send_intervention_with_missing_contacts(auth_client_principal, academic_setup):
    s1 = academic_setup['students'][0]
    GuardianContact.objects.create(
        institution=s1.institution,
        student=s1,
        relationship='GUARDIAN',
        full_name="Parent One",
        email="parent1@example.com",
        is_verified=True,
        consent_given=True,
        is_primary=True,
    )

    s2 = academic_setup['students'][1]
    s2.parent_email = None
    s2.parent_name = ""
    s2.save()

    payload = {
        'student_ids': [s1.id, s2.id],
        'recipient_category': 'PARENT',
        'template_type': 'PARENT_ALERT',
    }

    res = auth_client_principal.post("/api/v1/notifications/intervention/bulk-send/", data=payload, format='json')
    assert res.status_code == 200
    data = res.json()
    summary = data['summary']

    assert summary['total_requested'] == 2
    assert summary['sent_count'] == 1
    assert summary['skipped_missing_count'] == 1

    assert len(data['sent']) == 1
    assert data['sent'][0]['student_id'] == s1.id

    assert len(data['skipped_missing']) == 1
    assert data['skipped_missing'][0]['student_id'] == s2.id
    assert "No verified parent email" in data['skipped_missing'][0]['reason']


@pytest.mark.django_db
def test_intervention_history_filtering_and_search(auth_client_principal, academic_setup, principal_user):
    student = academic_setup['students'][0]

    AttendanceIntervention.objects.create(
        student=student,
        initiated_by=principal_user,
        recipient_type='PARENT',
        recipient_name='Parent Alpha',
        recipient_email='alpha.parent@example.com',
        template_type='PARENT_ALERT',
        subject_line='Attendance Deficiency Notice Alpha',
        message_body='Details Alpha',
        attendance_percentage=60.0,
        status='ACCEPTED_BY_PROVIDER'
    )
    AttendanceIntervention.objects.create(
        student=student,
        initiated_by=principal_user,
        recipient_type='STUDENT',
        recipient_name=student.full_name,
        recipient_email=student.official_email,
        template_type='STUDENT_WARNING',
        subject_line='Attendance Warning Beta',
        message_body='Details Beta',
        attendance_percentage=60.0,
        status='ACCEPTED_BY_PROVIDER'
    )

    # Filter by recipient_type=PARENT
    res = auth_client_principal.get("/api/v1/notifications/intervention/history/?recipient_type=PARENT")
    assert res.status_code == 200
    assert len(res.json()['interventions']) == 1
    assert res.json()['interventions'][0]['recipient_type'] == 'PARENT'

    # Search by text
    res2 = auth_client_principal.get("/api/v1/notifications/intervention/history/?search=Alpha")
    assert res2.status_code == 200
    assert len(res2.json()['interventions']) == 1
    assert "Alpha" in res2.json()['interventions'][0]['subject_line']


@pytest.mark.django_db
def test_rbac_access_control_other_department_denied(auth_client_hod, academic_setup):
    # The HOD in auth_client_hod belongs to 'department' in conftest.
    # Create another department and student
    other_dept = Department.objects.create(name="Mechanical Eng", code="MECH")
    other_prog = Program.objects.create(department=other_dept, name="B.Tech Mech", code="ME")
    other_ay = AcademicYear.objects.create(name="2026-2027-ME", start_date=date(2026, 7, 1), end_date=date(2027, 5, 31), is_current=True)
    other_sem = Semester.objects.create(program=other_prog, academic_year=other_ay, semester_number=3)
    other_div = Division.objects.create(semester=other_sem, name="Div M1")
    other_student = Student.objects.create(
        prn="23060361999999",
        roll_number="ME-01",
        full_name="Mech Student",
        official_email="mech@example.com",
        division=other_div,
        status='ACTIVE'
    )

    # HOD attempting to access other department student must receive 403 Forbidden
    res = auth_client_hod.get(f"/api/v1/notifications/intervention/student-context/?student_id={other_student.id}")
    assert res.status_code == 403
