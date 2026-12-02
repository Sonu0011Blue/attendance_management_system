import pytest
from datetime import date, time, timedelta
from rest_framework.test import APIClient
from rest_framework import status
from django.contrib.auth import get_user_model
from apps.institutions.models import Institution
from apps.academics.models import Department, Program, AcademicYear, Semester, Division, Subject
from apps.faculty.models import FacultyAssignment
from apps.students.models import Student
from apps.rooms.models import Room, RoomClosure
from apps.rooms.services import check_room_availability, get_room_inventory_and_utilization, validate_proposed_rooms
from apps.timetable.models import (
    TimetableSlot,
    LectureSession,
    DepartmentTimetableProposal,
    TimetableProposalComment,
    FacultySchedulingPreference
)
from apps.timetable.proposal_services import (
    get_department_teaching_requirements,
    detect_proposal_conflicts,
    submit_proposal_for_room_validation,
    review_room_validation,
    send_proposal_to_faculty,
    record_faculty_response,
    finalize_department_proposal,
    publish_timetable_proposal
)
from apps.audit.models import AuditEntry

User = get_user_model()


@pytest.fixture
def setup_collab_data(db):
    inst, _ = Institution.objects.get_or_create(
        code="GCOEK",
        defaults={'name': "Government College of Engineering, Kolhapur", 'slug': "gcoek"}
    )
    dept_cse, _ = Department.objects.get_or_create(
        code="CSE",
        defaults={'name': "Computer Science & Engineering", 'institution': inst}
    )
    dept_aids, _ = Department.objects.get_or_create(
        code="AIDS",
        defaults={'name': "Artificial Intelligence & Data Science", 'institution': inst}
    )
    ay, _ = AcademicYear.objects.get_or_create(
        name="2026-2027",
        institution=inst,
        defaults={'start_date': date(2026, 7, 1), 'end_date': date(2027, 5, 31), 'is_current': True}
    )
    prog_cse, _ = Program.objects.get_or_create(
        code="BTECH-CSE",
        department=dept_cse,
        defaults={'name': "B.Tech Computer Science"}
    )
    sem5, _ = Semester.objects.get_or_create(
        program=prog_cse,
        academic_year=ay,
        semester_number=5,
        defaults={'term_type': 'ODD', 'is_current': True}
    )
    div_a, _ = Division.objects.get_or_create(
        semester=sem5,
        name="Division A"
    )
    sub_cn, _ = Subject.objects.get_or_create(
        code="CS603",
        semester=sem5,
        department=dept_cse,
        defaults={
            'name': "Computer Networks",
            'subject_type': 'THEORY',
            'weekly_theory_hours': 3,
            'weekly_lab_hours': 2,
            'institution': inst,
        }
    )
    sub_cn_lab, _ = Subject.objects.get_or_create(
        code="CS653",
        semester=sem5,
        department=dept_cse,
        defaults={
            'name': "Computer Networks Lab",
            'subject_type': 'LAB',
            'weekly_theory_hours': 0,
            'weekly_lab_hours': 2,
            'institution': inst,
        }
    )

    # Users
    hod_cse = User.objects.create_user(
        email="hod.cse@gcoek.ac.in",
        full_name="Dr. A. Kulkarni",
        role="HOD",
        department=dept_cse,
        institution=inst,
        password="Password@123"
    )
    office_user = User.objects.create_user(
        email="office.academic@gcoek.ac.in",
        full_name="Mr. S. K. Shinde",
        role="INSTITUTE_OFFICE",
        institution=inst,
        password="Password@123"
    )
    faculty_user = User.objects.create_user(
        email="v.verma@gcoek.ac.in",
        full_name="Dr. V. K. Verma",
        role="FACULTY",
        department=dept_cse,
        institution=inst,
        password="Password@123"
    )

    # Assign faculty to subjects
    FacultyAssignment.objects.get_or_create(
        faculty=faculty_user,
        subject=sub_cn,
        division=div_a,
        academic_year=ay,
        defaults={'assignment_type': 'THEORY', 'is_primary': True, 'department': dept_cse, 'institution': inst}
    )

    # Rooms
    room204 = Room.objects.create(
        name="Room 204",
        room_type="CLASSROOM",
        capacity=75,
        building="Academic Block A",
        floor="2nd Floor",
        facilities=["Projector", "Smart Board", "Audio"],
        institution=inst,
        is_active=True
    )
    room205 = Room.objects.create(
        name="Room 205",
        room_type="CLASSROOM",
        capacity=50,  # Small capacity
        building="Academic Block A",
        floor="2nd Floor",
        facilities=["Projector"],
        institution=inst,
        is_active=True
    )
    lab301 = Room.objects.create(
        name="Lab 301",
        room_type="LAB",
        capacity=40,
        building="Computing Complex",
        floor="3rd Floor",
        facilities=["Computers", "Projector", "AC"],
        institution=inst,
        is_active=True
    )

    # Students (enrollment = 70)
    for i in range(1, 71):
        Student.objects.create(
            division=div_a,
            roll_number=f"CSE-{i:03d}",
            prn=f"23060361245{i:03d}",
            full_name=f"Student {i}",
            official_email=f"student{i:03d}@gcoek.ac.in",
            status='ACTIVE',
            institution=inst
        )

    return {
        'inst': inst,
        'dept_cse': dept_cse,
        'dept_aids': dept_aids,
        'ay': ay,
        'sem5': sem5,
        'div_a': div_a,
        'sub_cn': sub_cn,
        'sub_cn_lab': sub_cn_lab,
        'hod_cse': hod_cse,
        'office_user': office_user,
        'faculty_user': faculty_user,
        'room204': room204,
        'room205': room205,
        'lab301': lab301,
    }


def test_room_availability_service_and_capacity(setup_collab_data):
    """
    Validates that check_room_availability:
    - Filters by day, time interval, room_type, and minimum capacity.
    - Flags rooms where capacity < required enrollment.
    - Accurately detects occupied rooms and closures.
    """
    d = setup_collab_data
    # 1. Initially on Wednesday (day=2) 10:00-11:00, all rooms are free
    res = check_room_availability(
        day_of_week=2,
        start_time=time(10, 0),
        end_time=time(11, 0),
        min_capacity=70,
        room_type='CLASSROOM',
        institution_id=d['inst'].id
    )

    # Room 204 (cap 75) should be in available_rooms
    avail_ids = [r['id'] for r in res['available_rooms']]
    assert d['room204'].id in avail_ids
    # Room 205 (cap 50 < 70) should be in capacity_shortage_rooms
    shortage_ids = [r['id'] for r in res['capacity_shortage_rooms']]
    assert d['room205'].id in shortage_ids
    # Lab 301 is LAB, so not returned for CLASSROOM filter
    assert d['lab301'].id not in avail_ids

    # 2. Add an active slot occupying Room 204
    TimetableSlot.objects.create(
        institution=d['inst'],
        academic_year=d['ay'],
        division=d['div_a'],
        subject=d['sub_cn'],
        faculty=d['faculty_user'],
        room=d['room204'],
        day_of_week=2,
        start_time=time(10, 0),
        end_time=time(11, 0),
        session_type='THEORY',
        is_active=True
    )

    res_occupied = check_room_availability(
        day_of_week=2,
        start_time=time(10, 0),
        end_time=time(11, 0),
        institution_id=d['inst'].id
    )
    occ_ids = [r['id'] for r in res_occupied['occupied_rooms']]
    assert d['room204'].id in occ_ids
    assert "Occupied by CSE" in res_occupied['occupied_rooms'][0]['reason']

    # 3. Add a temporary maintenance closure for Room 205
    RoomClosure.objects.create(
        room=d['room205'],
        start_date=date(2026, 10, 1),
        end_date=date(2026, 11, 1),
        reason="Electrical wiring overhaul",
        closed_by=d['office_user'],
        is_active=True
    )

    res_closure = check_room_availability(
        day_of_week=2,
        session_date=date(2026, 10, 28),
        start_time=time(10, 0),
        end_time=time(11, 0),
        institution_id=d['inst'].id
    )
    closed_match = next((r for r in res_closure['occupied_rooms'] if r['id'] == d['room205'].id), None)
    assert closed_match is not None
    assert "Electrical wiring overhaul" in closed_match['reason']


def test_room_inventory_and_utilization_dashboard(setup_collab_data):
    """
    Verifies that get_room_inventory_and_utilization returns total rooms,
    classroom vs lab counts, and slot allocation utilization.
    """
    d = setup_collab_data
    dashboard = get_room_inventory_and_utilization(institution_id=d['inst'].id)
    assert dashboard['total_rooms'] >= 3
    assert dashboard['classrooms_count'] >= 2
    assert dashboard['laboratories_count'] >= 1
    assert 'rooms' in dashboard
    assert all('weekly_slots_assigned' in r for r in dashboard['rooms'])


def test_hod_department_isolation_teaching_requirements(setup_collab_data):
    """
    Enforces RBAC:
    - HOD can query teaching requirements for their own department.
    - HOD querying another department returns HTTP 403 Forbidden.
    """
    d = setup_collab_data
    client = APIClient()

    # Log in as HOD of CSE
    client.force_authenticate(user=d['hod_cse'])

    # 1. Query own department (CSE) -> 200 OK
    res_own = client.get(f"/api/v1/timetable/teaching-requirements/?department_id={d['dept_cse'].id}&semester_id={d['sem5'].id}&division_id={d['div_a'].id}")
    assert res_own.status_code == status.HTTP_200_OK
    assert res_own.data['success'] is True
    assert res_own.data['data']['estimated_enrollment'] == 70
    assert len(res_own.data['data']['subjects']) >= 2

    # 2. Query other department (AIDS) -> 403 Forbidden
    res_other = client.get(f"/api/v1/timetable/teaching-requirements/?department_id={d['dept_aids'].id}&semester_id={d['sem5'].id}")
    assert res_other.status_code == status.HTTP_403_FORBIDDEN


def test_faculty_scheduling_preferences_and_recommender(setup_collab_data):
    """
    Verifies that faculty can submit scheduling preferences and that
    suggest_alternative_slots respects hard constraints and scores preferences.
    """
    d = setup_collab_data
    client = APIClient()
    client.force_authenticate(user=d['faculty_user'])

    # 1. Faculty sets preferences: Preferred Mondays (0) and Tuesdays (1),
    # and hard unavailable on Wednesday (2) 14:15-16:15 for PhD Research.
    pref_payload = {
        'preferred_days': [0, 1],
        'preferred_time_blocks': ['MORNING'],
        'unavailable_slots': [
            {
                'day_of_week': 2,
                'start_time': '14:15',
                'end_time': '16:15',
                'reason': 'PhD Research Seminar',
                'is_hard_constraint': True
            }
        ],
        'lab_preferences': 'Prefer 2-hour morning practical blocks',
        'max_hours_per_day': 3,
        'notes': 'Cannot take afternoon lectures on Wednesdays.'
    }
    res = client.post("/api/v1/timetable/preferences/me/", pref_payload, format='json')
    assert res.status_code == status.HTTP_200_OK
    assert res.data['success'] is True

    # 2. Recommender evaluates alternative slots
    from apps.timetable.services import suggest_alternative_slots
    rec_res = suggest_alternative_slots(
        division_id=d['div_a'].id,
        faculty_id=d['faculty_user'].id,
        subject_id=d['sub_cn'].id,
        institution_id=d['inst'].id
    )
    assert rec_res['success'] is True
    recs = rec_res['recommendations']
    assert len(recs) > 0

    # Verify no recommendation is on Wednesday afternoon 14:15-16:15
    for r in recs:
        if r['day_of_week'] == 2 and r['start_time'] == '14:15':
            pytest.fail("Recommender violated faculty hard constraint slot!")


def test_cross_department_faculty_conflict_detection(setup_collab_data):
    """
    Verifies that if Dr. Verma is already assigned to a lecture in AIDS on Monday 09:15-10:15,
    a proposed slot in CSE on the same day/time is flagged with FACULTY_COLLISION.
    """
    d = setup_collab_data

    # Book Dr. Verma in AIDS department
    prog_aids, _ = Program.objects.get_or_create(code="BTECH-AIDS", department=d['dept_aids'])
    sem_aids, _ = Semester.objects.get_or_create(program=prog_aids, academic_year=d['ay'], semester_number=3)
    div_aids, _ = Division.objects.get_or_create(semester=sem_aids, name="Div AIDS-1")
    sub_ai, _ = Subject.objects.get_or_create(code="AI301", semester=sem_aids, department=d['dept_aids'])

    TimetableSlot.objects.create(
        institution=d['inst'],
        academic_year=d['ay'],
        division=div_aids,
        subject=sub_ai,
        faculty=d['faculty_user'],
        room=d['room204'],
        day_of_week=0,  # Monday
        start_time=time(9, 15),
        end_time=time(10, 15),
        session_type='THEORY',
        is_active=True
    )

    # Now HOD creates a proposal for CSE with Dr. Verma on Monday 09:15-10:15
    proposal = DepartmentTimetableProposal.objects.create(
        institution=d['inst'],
        department=d['dept_cse'],
        academic_year=d['ay'],
        semester=d['sem5'],
        division=d['div_a'],
        title="Proposal CSE Semester 5 Draft",
        status='DEPARTMENT_DRAFT',
        created_by=d['hod_cse'],
        proposed_slots=[
            {
                'id': 'slot-1',
                'day_of_week': 0,
                'start_time': '09:15',
                'end_time': '10:15',
                'subject_id': d['sub_cn'].id,
                'faculty_id': d['faculty_user'].id,
                'room_id': d['room204'].id,
                'session_type': 'THEORY',
            }
        ]
    )

    conflict_report = detect_proposal_conflicts(proposal)
    assert conflict_report['has_hard_conflicts'] is True
    fac_clash = next((c for c in conflict_report['conflicts'] if c['type'] == 'FACULTY_COLLISION'), None)
    assert fac_clash is not None
    assert "AIDS" in fac_clash['message']


def test_collaborative_proposal_workflow_and_atomic_publish(setup_collab_data):
    """
    Tests complete collaborative timetable workflow:
    1. HOD creates proposal (DEPARTMENT_DRAFT)
    2. Submits to Office for Room Validation (ROOM_VALIDATION)
    3. Office reviews and approves rooms (FACULTY_COORDINATION)
    4. Faculty responds with ACCEPTED
    5. HOD finalizes proposal (DEPARTMENT_FINALIZATION)
    6. Office/Admin publishes proposal (PUBLISHED)
    7. Atomically creates TimetableSlots and logs AuditEntry
    """
    d = setup_collab_data
    client = APIClient()

    # Step 1: HOD creates draft proposal
    client.force_authenticate(user=d['hod_cse'])
    payload = {
        'department': d['dept_cse'].id,
        'academic_year': d['ay'].id,
        'semester': d['sem5'].id,
        'division': d['div_a'].id,
        'title': "Collaborative Timetable Proposal Fall 2026",
        'proposed_slots': [
            {
                'id': 'prop-slot-101',
                'day_of_week': 3,  # Thursday
                'start_time': '09:15',
                'end_time': '10:15',
                'subject_id': d['sub_cn'].id,
                'subject_code': d['sub_cn'].code,
                'faculty_id': d['faculty_user'].id,
                'faculty_name': d['faculty_user'].full_name,
                'room_id': d['room204'].id,
                'room_name': d['room204'].name,
                'session_type': 'THEORY',
                'enrollment': 70,
            }
        ]
    }
    create_res = client.post("/api/v1/timetable/proposals/", payload, format='json')
    assert create_res.status_code == status.HTTP_201_CREATED
    proposal_id = create_res.data['id']
    assert create_res.data['status'] == 'DEPARTMENT_DRAFT'

    # Step 2: HOD submits for room validation
    sub_res = client.post(f"/api/v1/timetable/proposals/{proposal_id}/submit_room_validation/")
    assert sub_res.status_code == status.HTTP_200_OK
    assert sub_res.data['data']['status'] == 'ROOM_VALIDATION'

    # Step 3: Institute Office reviews and validates rooms
    client.force_authenticate(user=d['office_user'])
    val_res = client.post(
        f"/api/v1/timetable/proposals/{proposal_id}/validate_rooms/",
        {'is_approved': True, 'comments': "Room 204 capacity 75 verified for 70 students."},
        format='json'
    )
    assert val_res.status_code == status.HTTP_200_OK
    assert val_res.data['data']['status'] == 'FACULTY_COORDINATION'

    # Step 4: Faculty responds to proposed slot
    client.force_authenticate(user=d['faculty_user'])
    resp_res = client.post(
        f"/api/v1/timetable/proposals/{proposal_id}/faculty_respond/",
        {
            'slot_id': 'prop-slot-101',
            'status': 'ACCEPTED',
            'comment': "Slot is perfect, no teaching overlap."
        },
        format='json'
    )
    assert resp_res.status_code == status.HTTP_200_OK
    assert resp_res.data['data']['faculty_responses']['prop-slot-101']['status'] == 'ACCEPTED'

    # Step 5: HOD finalizes proposal and submits for institutional review
    client.force_authenticate(user=d['hod_cse'])
    fin_res = client.post(f"/api/v1/timetable/proposals/{proposal_id}/finalize_department/")
    assert fin_res.status_code == status.HTTP_200_OK
    assert fin_res.data['data']['status'] == 'DEPARTMENT_FINALIZATION'

    rev_res = client.post(f"/api/v1/timetable/proposals/{proposal_id}/submit_institutional_review/")
    assert rev_res.status_code == status.HTTP_200_OK
    assert rev_res.data['data']['status'] == 'INSTITUTIONAL_REVIEW'

    # Step 6: Institute Office publishes proposal
    client.force_authenticate(user=d['office_user'])
    pub_res = client.post(f"/api/v1/timetable/proposals/{proposal_id}/publish/")
    assert pub_res.status_code == status.HTTP_200_OK, pub_res.data
    assert pub_res.data['data']['status'] == 'PUBLISHED'

    # Step 7: Verify authoritative TimetableSlot was created
    active_slot = TimetableSlot.objects.filter(
        division=d['div_a'],
        subject=d['sub_cn'],
        is_active=True
    ).first()
    assert active_slot is not None
    assert active_slot.day_of_week == 3
    assert active_slot.start_time == time(9, 15)

    # Step 8: Verify AuditEntry was recorded
    audit_log = AuditEntry.objects.filter(
        action_type='IMPLEMENT_TIMETABLE_CHANGE',
        entity_name='DepartmentTimetableProposal',
        entity_id=str(proposal_id)
    ).first()
    assert audit_log is not None
    assert audit_log.actor == d['office_user']
