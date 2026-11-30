import datetime
import pytest
from django.utils import timezone
from rest_framework.test import APIClient

from apps.accounts.models import User
from apps.academics.models import AcademicCalendarEvent, FacultyAdviserAssignment, TimeSlotDefinition
from apps.corrections.services import calculate_working_hours_elapsed
from apps.students.models import GuardianContact, Student


@pytest.mark.django_db
def test_r6_faculty_adviser_timeslots_and_calendar_apis(academic_setup):
    inst = academic_setup['academic_year'].institution
    div = academic_setup['division']
    ay = academic_setup['academic_year']
    sem = academic_setup['semester']

    admin = User.objects.create_user(
        email='admin_r6@gcoek.ac.in',
        password='p',
        full_name='Admin R6',
        role='ADMIN',
        institution=inst,
    )
    faculty = User.objects.create_user(
        email='adv_r6@gcoek.ac.in',
        password='p',
        full_name='Adviser R6',
        role='FACULTY',
        institution=inst,
    )

    client = APIClient()
    client.force_authenticate(user=admin)

    # R6.1: FacultyAdviserAssignment
    resp = client.post('/api/v1/academics/faculty-advisers/', {
        'division': div.id,
        'faculty': faculty.id,
        'effective_from': '2026-07-01',
        'is_active': True,
    }, format='json')
    assert resp.status_code == 201, resp.content
    assert FacultyAdviserAssignment.objects.filter(division=div, faculty=faculty, institution=inst).exists()

    # R6.2: TimeSlotDefinition
    resp = client.post('/api/v1/academics/time-slots/', {
        'semester': sem.id,
        'slot_number': 1,
        'label': 'Period 1',
        'start_time': '09:00:00',
        'end_time': '10:00:00',
        'is_break': False,
    }, format='json')
    assert resp.status_code == 201, resp.content
    assert TimeSlotDefinition.objects.filter(institution=inst, slot_number=1).exists()

    # R6.4: AcademicCalendarEvent + correction window holiday exclusion
    resp = client.post('/api/v1/academics/calendar-events/', {
        'academic_year': ay.id,
        'title': 'Independence Day',
        'event_type': 'HOLIDAY',
        'start_date': '2026-08-15',
        'end_date': '2026-08-15',
        'blocks_classes': True,
        'blocks_correction_clock': True,
    }, format='json')
    assert resp.status_code == 201, resp.content
    assert AcademicCalendarEvent.objects.filter(institution=inst, title='Independence Day').exists()

    # 2026-08-14 (Friday) 10:00 -> 2026-08-17 (Monday) 10:00 spans Sat + Sun (and Aug 15 Sat)
    # Test a mid-week holiday: Wednesday 2026-08-19
    AcademicCalendarEvent.objects.create(
        institution=inst,
        academic_year=ay,
        title='Midweek Holiday',
        event_type='HOLIDAY',
        start_date=datetime.date(2026, 8, 19),
        end_date=datetime.date(2026, 8, 19),
        blocks_classes=True,
        blocks_correction_clock=True,
    )
    tz = timezone.get_current_timezone()
    start_dt = timezone.make_aware(datetime.datetime(2026, 8, 18, 10, 0, 0), tz)
    end_dt = timezone.make_aware(datetime.datetime(2026, 8, 20, 10, 0, 0), tz)
    elapsed = calculate_working_hours_elapsed(start_dt, end_dt, institution_id=inst.id)
    assert 23.9 <= elapsed <= 24.1


@pytest.mark.django_db
def test_r6_guardian_contact_verify_and_consent(academic_setup):
    inst = academic_setup['academic_year'].institution
    div = academic_setup['division']
    admin = User.objects.create_user(
        email='admin_g@gcoek.ac.in',
        password='p',
        full_name='Admin G',
        role='ADMIN',
        institution=inst,
    )
    student = Student.objects.create(
        institution=inst,
        prn='23060361240099',
        roll_number='IT-99',
        full_name='Guardian Test Student',
        official_email='student99@gcoek.ac.in',
        division=div,
    )

    client = APIClient()
    client.force_authenticate(user=admin)

    resp = client.post('/api/v1/students/guardian-contacts/', {
        'student': student.id,
        'relationship': 'MOTHER',
        'full_name': 'Mrs. Test',
        'email': 'mother99@example.com',
        'phone': '9876543210',
        'is_primary': True,
    }, format='json')
    assert resp.status_code == 201, resp.content
    contact_id = resp.data['id']
    contact = GuardianContact.objects.get(id=contact_id)
    assert contact.is_verified is False
    assert contact.consent_given is False

    v_resp = client.post(f'/api/v1/students/guardian-contacts/{contact_id}/verify/', {}, format='json')
    assert v_resp.status_code == 200
    c_resp = client.post(f'/api/v1/students/guardian-contacts/{contact_id}/record_consent/', {'consent_given': True}, format='json')
    assert c_resp.status_code == 200

    contact.refresh_from_db()
    assert contact.is_verified is True
    assert contact.verified_by_id == admin.id
    assert contact.consent_given is True
