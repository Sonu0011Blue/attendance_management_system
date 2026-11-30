import pytest
from datetime import timedelta
from django.utils import timezone
from rest_framework.test import APIClient

from apps.accounts.models import User, UserToken
from apps.academics.models import Department, Program, Semester, Division, Subject, AcademicYear
from apps.students.models import Student
from apps.faculty.models import FacultyAssignment
from apps.escalations.models import (
    EscalationCase,
    EscalationActionDirective,
    EscalationComment,
    EscalationAuditLog,
)
from apps.escalations.services import EscalationWorkflowService


@pytest.fixture
def escalation_setup(db, institution):
    dept_cse = Department.objects.create(name='Computer Science & Engineering', code='CSE', institution=institution)
    dept_mech = Department.objects.create(name='Mechanical Engineering', code='MECH', institution=institution)

    ay = AcademicYear.objects.create(
        institution=institution,
        name='2025-2026',
        start_date='2025-07-01',
        end_date='2026-06-30',
        is_current=True
    )

    prog = Program.objects.create(department=dept_cse, name='B.Tech CSE', code='BTCSE')
    sem = Semester.objects.create(program=prog, semester_number=5, academic_year=ay)
    div = Division.objects.create(semester=sem, name='Div A', code='CSE-A')

    prog_mech = Program.objects.create(department=dept_mech, name='B.Tech MECH', code='BTMECH')
    sem_mech = Semester.objects.create(program=prog_mech, semester_number=5, academic_year=ay)
    div_mech = Division.objects.create(semester=sem_mech, name='Div M', code='MECH-A')

    subj = Subject.objects.create(
        department=dept_cse,
        semester=sem,
        name='Database Systems',
        code='CS501',
        subject_type='THEORY'
    )

    # Users
    faculty = User.objects.create_user(
        email='faculty.test@example.com',
        role='FACULTY',
        institution=institution,
        full_name='Prof. Faculty Test'
    )

    faculty_unassigned = User.objects.create_user(
        email='unassigned.test@example.com',
        role='FACULTY',
        institution=institution,
        full_name='Prof. Unassigned'
    )

    hod_cse = User.objects.create_user(
        email='hod.cse.test@example.com',
        role='HOD',
        institution=institution,
        department=dept_cse,
        full_name='Dr. HOD CSE'
    )

    hod_mech = User.objects.create_user(
        email='hod.mech.test@example.com',
        role='HOD',
        institution=institution,
        department=dept_mech,
        full_name='Dr. HOD MECH'
    )

    principal = User.objects.create_user(
        email='principal.test@example.com',
        role='PRINCIPAL',
        institution=institution,
        full_name='Dr. Principal Test'
    )

    # Active Teaching Assignment
    assignment = FacultyAssignment.objects.create(
        department=dept_cse,
        faculty=faculty,
        subject=subj,
        division=div,
        academic_year=ay,
        is_primary=True,
        is_active=True
    )

    # Students
    student_cse = Student.objects.create(
        roll_number='CSE-01',
        prn='2026CSE0001',
        full_name='Aarav Sharma',
        official_email='aarav@gcoe.ac.in',
        division=div,
        status='ACTIVE'
    )

    student_mech = Student.objects.create(
        roll_number='MECH-01',
        prn='2026MECH0001',
        full_name='Rohan Patil',
        official_email='rohan@gcoe.ac.in',
        division=div_mech,
        status='ACTIVE'
    )

    return {
        'dept_cse': dept_cse,
        'dept_mech': dept_mech,
        'div': div,
        'subj': subj,
        'faculty': faculty,
        'unassigned_faculty': faculty_unassigned,
        'hod_cse': hod_cse,
        'hod_mech': hod_mech,
        'principal': principal,
        'student_cse': student_cse,
        'student_mech': student_mech,
    }


@pytest.mark.django_db
def test_case_creation_and_teacher_authorization(escalation_setup):
    """
    Teacher can raise a case for assigned student.
    Unassigned teacher is rejected with 403 / PermissionDenied.
    """
    client = APIClient()

    # 1. Unassigned teacher attempts to raise case -> 403 Forbidden
    client.force_authenticate(user=escalation_setup['unassigned_faculty'])
    payload = {
        'student_id': escalation_setup['student_cse'].id,
        'subject_id': escalation_setup['subj'].id,
        'concern_category': 'ATTENDANCE_DEFICIT',
        'severity': 'HIGH',
        'title': 'Unauthorized attempt',
        'description': 'Should fail because teacher is not assigned to this class.',
    }
    resp = client.post('/api/v1/escalations/cases/', data=payload, format='json')
    assert resp.status_code == 403

    # 2. Assigned teacher raises case -> 201 Created
    client.force_authenticate(user=escalation_setup['faculty'])
    payload['title'] = 'Critical Attendance Gap in CS501'
    payload['description'] = 'Student missed last 5 consecutive lectures without intimation.'
    payload['actions_attempted'] = 'Sent email reminder on Monday.'
    payload['recommended_action'] = 'HOD counseling.'
    payload['intended_recipient_role'] = 'HOD'

    resp = client.post('/api/v1/escalations/cases/', data=payload, format='json')
    assert resp.status_code == 201
    case_data = resp.data
    assert case_data['reference_number'].startswith('ESC-')
    assert case_data['status'] == 'SUBMITTED'
    assert case_data['severity'] == 'HIGH'
    assert case_data['current_role'] == 'HOD'
    assert case_data['initiator_name'] == escalation_setup['faculty'].full_name


@pytest.mark.django_db
def test_upward_and_downward_escalation_workflow(escalation_setup):
    """
    Tests:
    1. Faculty raises case to HOD
    2. HOD escalates to Principal (Upward)
    3. Principal issues directive to HOD (Downward)
    4. HOD assigns action to Subject Teacher
    5. Subject Teacher completes directive action
    6. HOD resolves case
    """
    client = APIClient()

    # 1. Faculty creates case
    case = EscalationWorkflowService.create_case(
        initiator=escalation_setup['faculty'],
        student=escalation_setup['student_cse'],
        concern_category='REPEATED_ABSENCE',
        severity='URGENT',
        title='Chronic Absence in CS501',
        description='Student attendance is at 30%.',
        subject=escalation_setup['subj'],
        intended_recipient_role='HOD'
    )
    assert case.status == 'SUBMITTED'

    # 2. HOD escalates to Principal
    client.force_authenticate(user=escalation_setup['hod_cse'])
    resp = client.post(f'/api/v1/escalations/cases/{case.id}/transition/', data={
        'new_status': 'ESCALATED_PRINCIPAL',
        'reason': 'Departmental counseling unsuccessful. Principal executive intervention required.',
        'reassign_to_id': escalation_setup['principal'].id,
        'reassign_role': 'PRINCIPAL'
    }, format='json')
    assert resp.status_code == 200
    assert resp.data['status'] == 'ESCALATED_PRINCIPAL'
    assert resp.data['current_owner'] == escalation_setup['principal'].id

    # 3. Principal issues downward Directive to HOD
    client.force_authenticate(user=escalation_setup['principal'])
    resp = client.post(f'/api/v1/escalations/cases/{case.id}/transition/', data={
        'new_status': 'DIRECTIVE_ISSUED',
        'directive_text': 'Convene formal parent conference in HOD office and issue debarment warning letter.',
        'action_type': 'PARENT_MEETING',
        'reassign_to_id': escalation_setup['hod_cse'].id,
        'reassign_role': 'HOD',
        'deadline_days': 3
    }, format='json')
    assert resp.status_code == 200
    assert resp.data['status'] == 'DIRECTIVE_ISSUED'
    assert len(resp.data['directives']) >= 1
    directive = resp.data['directives'][0]
    assert directive['action_type'] == 'PARENT_MEETING'
    assert directive['status'] == 'PENDING'

    # 4. HOD delegates action to Subject Teacher
    client.force_authenticate(user=escalation_setup['hod_cse'])
    resp = client.post(f'/api/v1/escalations/cases/{case.id}/transition/', data={
        'new_status': 'ACTION_ASSIGNED',
        'reason': 'Action assigned to Prof. Faculty to prepare subject attendance breakdown for parent meeting.',
        'reassign_to_id': escalation_setup['faculty'].id,
        'reassign_role': 'TEACHER',
        'deadline_days': 2
    }, format='json')
    assert resp.status_code == 200
    assert resp.data['status'] == 'ACTION_ASSIGNED'

    # 5. HOD completes assigned directive
    client.force_authenticate(user=escalation_setup['hod_cse'])
    resp = client.post(f"/api/v1/escalations/directives/{directive['id']}/complete/", data={
        'completion_notes': 'Parent attended meeting on Thursday. Agreed to daily sign-in undertaking.'
    }, format='json')
    assert resp.status_code == 200
    assert resp.data['status'] == 'COMPLETED'

    # 6. HOD resolves the case
    client.force_authenticate(user=escalation_setup['hod_cse'])
    resp = client.post(f'/api/v1/escalations/cases/{case.id}/transition/', data={
        'new_status': 'RESOLVED',
        'reason': 'Parent signed statutory undertaking; daily attendance monitoring activated.',
        'resolution_outcome': 'PARENT_UNDERTAKING_OBTAINED'
    }, format='json')
    assert resp.status_code == 200
    assert resp.data['status'] == 'RESOLVED'
    assert resp.data['resolution_outcome'] == 'PARENT_UNDERTAKING_OBTAINED'


@pytest.mark.django_db
def test_confidential_discussion_thread_and_internal_notes(escalation_setup):
    """
    Confidential internal notes should be visible only to HOD and Principal,
    and hidden from ordinary Faculty.
    """
    client = APIClient()

    case = EscalationWorkflowService.create_case(
        initiator=escalation_setup['faculty'],
        student=escalation_setup['student_cse'],
        concern_category='BEHAVIORAL_CONCERN',
        severity='MEDIUM',
        title='Disciplinary Discrepancy',
        description='Sensitive inquiry.',
        subject=escalation_setup['subj']
    )

    # 1. HOD adds an internal note
    client.force_authenticate(user=escalation_setup['hod_cse'])
    resp = client.post(f'/api/v1/escalations/cases/{case.id}/comments/', data={
        'message': 'CONFIDENTIAL: Student disclosed private medical situation during HOD inquiry.',
        'comment_type': 'INTERNAL_NOTE',
        'is_internal': True
    }, format='json')
    assert resp.status_code == 201
    assert resp.data['is_internal'] is True

    # 2. HOD inspects case: internal note is present
    resp_hod = client.get(f'/api/v1/escalations/cases/{case.id}/')
    assert any(c['is_internal'] is True for c in resp_hod.data['comments'])

    # 3. Faculty inspects case: internal note is filtered out
    client.force_authenticate(user=escalation_setup['faculty'])
    resp_faculty = client.get(f'/api/v1/escalations/cases/{case.id}/')
    assert resp_faculty.status_code == 200
    assert not any(c['is_internal'] is True for c in resp_faculty.data['comments'])


@pytest.mark.django_db
def test_cross_department_rbac_isolation(escalation_setup):
    """
    HOD of MECH cannot inspect, list, or transition a CSE escalation case.
    """
    client = APIClient()

    case = EscalationWorkflowService.create_case(
        initiator=escalation_setup['faculty'],
        student=escalation_setup['student_cse'],
        concern_category='ATTENDANCE_DEFICIT',
        severity='HIGH',
        title='CSE Specific Concern',
        description='Attendance issue in CSE.'
    )

    # HOD MECH attempts to view CSE case
    client.force_authenticate(user=escalation_setup['hod_mech'])
    resp = client.get(f'/api/v1/escalations/cases/{case.id}/')
    assert resp.status_code == 403

    # HOD MECH attempts to transition CSE case
    resp_trans = client.post(f'/api/v1/escalations/cases/{case.id}/transition/', data={
        'new_status': 'RESOLVED',
        'reason': 'Cross-dept unauthorized closure'
    }, format='json')
    assert resp_trans.status_code == 403


@pytest.mark.django_db
def test_state_machine_invalid_transitions(escalation_setup):
    """
    Enforces that invalid transitions (e.g. SUBMITTED directly to REOPENED)
    are rejected with validation error.
    """
    client = APIClient()

    case = EscalationWorkflowService.create_case(
        initiator=escalation_setup['faculty'],
        student=escalation_setup['student_cse'],
        concern_category='ATTENDANCE_DEFICIT',
        severity='LOW',
        title='Validations Check',
        description='Testing state constraints.'
    )

    client.force_authenticate(user=escalation_setup['hod_cse'])
    resp = client.post(f'/api/v1/escalations/cases/{case.id}/transition/', data={
        'new_status': 'REOPENED',
        'reason': 'Cannot reopen a case that was never resolved.'
    }, format='json')
    assert resp.status_code == 400 or resp.status_code == 422


@pytest.mark.django_db
def test_dashboard_stats_endpoint(escalation_setup):
    """
    Verifies that /api/v1/escalations/dashboard-stats/ returns dynamically
    computed metrics for the user's role.
    """
    client = APIClient()

    # Create one case
    EscalationWorkflowService.create_case(
        initiator=escalation_setup['faculty'],
        student=escalation_setup['student_cse'],
        concern_category='ACADEMIC_DIFFICULTY',
        severity='HIGH',
        title='Stats Test Case',
        description='Testing dashboard counts.'
    )

    # 1. Faculty stats
    client.force_authenticate(user=escalation_setup['faculty'])
    resp_fac = client.get('/api/v1/escalations/dashboard-stats/')
    assert resp_fac.status_code == 200
    assert resp_fac.data['my_cases'] >= 1

    # 2. HOD stats
    client.force_authenticate(user=escalation_setup['hod_cse'])
    resp_hod = client.get('/api/v1/escalations/dashboard-stats/')
    assert resp_hod.status_code == 200
    assert resp_hod.data['total_cases'] >= 1
    assert len(resp_hod.data['categories']) >= 1

    # 3. Principal stats
    client.force_authenticate(user=escalation_setup['principal'])
    resp_princ = client.get('/api/v1/escalations/dashboard-stats/')
    assert resp_princ.status_code == 200
    assert resp_princ.data['total_cases'] >= 1


@pytest.mark.django_db
def test_interactive_summary_card_filters_and_consistent_counts(escalation_setup):
    """
    Verifies that summary card metrics and case list query results use 100%
    consistent filter definitions for all 6 cards.
    """
    from apps.escalations.models import EscalationCase, EscalationActionDirective
    from django.utils import timezone
    from datetime import timedelta

    client = APIClient()
    hod = escalation_setup['hod_cse']
    faculty = escalation_setup['faculty']
    student = escalation_setup['student_cse']

    now = timezone.now()

    # 1. Overdue & High severity active case assigned to HOD
    c1 = EscalationWorkflowService.create_case(
        initiator=faculty,
        student=student,
        concern_category='ATTENDANCE_DEFICIT',
        severity='HIGH',
        title='Overdue High Priority Case',
        description='Detailed info'
    )
    c1.deadline = now - timedelta(days=2)
    c1.current_owner = hod
    c1.status = EscalationCase.Status.SUBMITTED
    c1.save()

    # 2. Urgent active case assigned to HOD
    c2 = EscalationWorkflowService.create_case(
        initiator=faculty,
        student=student,
        concern_category='REPEATED_ABSENCE',
        severity='URGENT',
        title='Urgent Escalation Case',
        description='Immediate inquiry required'
    )
    c2.current_owner = hod
    c2.status = EscalationCase.Status.SUBMITTED
    c2.save()

    # 3. Active case with downward Directive
    c3 = EscalationWorkflowService.create_case(
        initiator=faculty,
        student=student,
        concern_category='ACADEMIC_DIFFICULTY',
        severity='MEDIUM',
        title='Case With Directive',
        description='Counseling assigned'
    )
    EscalationActionDirective.objects.create(
        case=c3,
        issued_by=hod,
        assigned_to=faculty,
        assigned_role='FACULTY',
        action_type='COUNSELING',
        directive_text='Conduct student counseling session',
        status=EscalationActionDirective.Status.PENDING
    )

    # 4. Resolved case
    c4 = EscalationWorkflowService.create_case(
        initiator=faculty,
        student=student,
        concern_category='DISPUTED_RECORD',
        severity='LOW',
        title='Resolved Case',
        description='Record rectified'
    )
    c4.status = EscalationCase.Status.RESOLVED
    c4.resolved_at = now
    c4.resolved_by = hod
    c4.save()

    client.force_authenticate(user=hod)

    # Fetch stats
    stats_resp = client.get('/api/v1/escalations/dashboard-stats/')
    assert stats_resp.status_code == 200
    stats = stats_resp.data

    # Card 1: Total Active Cases
    res_active = client.get('/api/v1/escalations/cases/?view_type=active')
    assert res_active.status_code == 200
    active_cases = res_active.data
    assert len(active_cases) == stats['total_active_cases']
    assert not any(c['id'] == c4.id for c in active_cases)  # Excludes resolved

    # Card 2: Awaiting My Action
    res_awaiting = client.get('/api/v1/escalations/cases/?view_type=awaiting_action')
    assert res_awaiting.status_code == 200
    assert len(res_awaiting.data) == stats['awaiting_action']

    # Card 3: Overdue SLA
    res_overdue = client.get('/api/v1/escalations/cases/?view_type=overdue')
    assert res_overdue.status_code == 200
    overdue_cases = res_overdue.data
    assert len(overdue_cases) == stats['overdue_cases']
    assert any(c['id'] == c1.id for c in overdue_cases)

    # Card 4: Urgent / High
    res_urgent_high = client.get('/api/v1/escalations/cases/?view_type=urgent_high')
    assert res_urgent_high.status_code == 200
    urgent_high_cases = res_urgent_high.data
    assert len(urgent_high_cases) == stats['urgent_high_cases']
    assert any(c['id'] == c1.id for c in urgent_high_cases)
    assert any(c['id'] == c2.id for c in urgent_high_cases)
    assert not any(c['id'] == c4.id for c in urgent_high_cases)  # Excludes resolved

    # Card 5: Directives
    res_directives = client.get('/api/v1/escalations/cases/?view_type=directives')
    assert res_directives.status_code == 200
    directives_cases = res_directives.data
    assert len(directives_cases) == stats['directives_cases_count']
    assert any(c['id'] == c3.id for c in directives_cases)

    # Card 6: Resolved Cases
    res_resolved = client.get('/api/v1/escalations/cases/?view_type=resolved')
    assert res_resolved.status_code == 200
    resolved_cases = res_resolved.data
    assert len(resolved_cases) == stats['resolved_cases']
    assert any(c['id'] == c4.id for c in resolved_cases)

    # Combined filter: Card filter + Search query
    res_combined = client.get(f'/api/v1/escalations/cases/?view_type=urgent_high&search={c1.reference_number}')
    assert res_combined.status_code == 200
    assert len(res_combined.data) == 1
    assert res_combined.data[0]['id'] == c1.id
