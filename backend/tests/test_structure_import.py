"""A new college can be set up from spreadsheets alone, and no import ever guesses or hides a failure."""
from datetime import date, time, timedelta

import pytest
from django.core.files.uploadedfile import SimpleUploadedFile
from django.core.management import call_command
from rest_framework.test import APIClient

from apps.academics.lookup import DivisionFinder, LookupFailed, find_academic_year, parse_semester_number
from apps.academics.models import AcademicCalendarEvent, AcademicYear, Department, Division, Semester, Subject, TimeSlotDefinition
from apps.accounts.models import User
from apps.faculty.models import FacultyAssignment
from apps.institutions.models import Institution
from apps.students.models import DivisionEnrollment, Student
from apps.students.services import parse_student_file
from apps.timetable.models import LectureSession, TimetableSlot

pytestmark = pytest.mark.django_db


@pytest.fixture
def client(admin_user):
    client = APIClient()
    client.force_authenticate(admin_user)
    return client


def upload(client, dataset, content, policy='UPDATE_EXISTING'):
    return client.post('/api/v1/operations/upload/', {
        'file': SimpleUploadedFile(f'{dataset}.csv', content if isinstance(content, bytes) else content.encode()),
        'dataset_type': dataset, 'import_policy': policy}, format='multipart').json()


def confirm(client, uploaded):
    return client.post(f"/api/v1/operations/confirm-import/{uploaded['job']['id']}/", {}, format='json')


def run(client, dataset, content, policy='UPDATE_EXISTING'):
    uploaded = upload(client, dataset, content, policy)
    return uploaded['preview'], confirm(client, uploaded).json()


def test_new_college_from_templates_to_lectures(db):
    college = Institution.objects.create(name='New College', code='NEWC', slug='newc')
    today = date.today()
    AcademicYear.objects.create(institution=college, name='2026-2027', is_current=True,
                                start_date=today - timedelta(days=30), end_date=today + timedelta(days=200))
    client = APIClient()
    client.force_authenticate(User.objects.create_user('a@newc.test', 'Admin', role='ADMIN', institution=college))

    for dataset, count in (('DEPARTMENTS', 2), ('DIVISIONS', 2), ('SUBJECTS', 2), ('FACULTY', 2), ('STUDENTS', 2), ('TIMETABLE', 3)):
        template = client.get(f'/api/v1/operations/templates/{dataset}/?format=csv')
        assert template.status_code == 200, dataset
        preview, result = run(client, dataset, template.content)
        assert preview['new_records'] == count and not preview['invalid_rows'], (dataset, preview['validation_report'])
        assert result['success'] and result['result']['imported'] == count, (dataset, result)

    # Both lab batches run at the same time, and each teacher may see only what they teach.
    assert TimetableSlot.objects.filter(institution=college, day_of_week=1).count() == 2
    assert FacultyAssignment.objects.filter(institution=college, is_primary=False).count() == 3
    teacher = User.objects.get(email='teacher.one@example.test')
    assert teacher.role == 'FACULTY' and not teacher.has_usable_password()

    monday = today + timedelta(days=(7 - today.weekday()))
    body = {'start_date': str(monday), 'end_date': str(monday + timedelta(days=13))}
    AcademicCalendarEvent.objects.create(institution=college, title='Holiday', event_type='HOLIDAY', start_date=monday, end_date=monday)
    first = client.post('/api/v1/timetable/slots/generate-sessions/', body, format='json').json()
    assert first['created'] == 5 and first['holidays'] == 1  # 1 Monday + 2 x 2 lab batches
    again = client.post('/api/v1/timetable/slots/generate-sessions/', body, format='json').json()
    assert again['created'] == 0 and again['existing'] == 5
    assert set(LectureSession.objects.filter(session_type='LAB').values_list('batch', flat=True)) == {'A1', 'A2'}


def test_preview_changes_nothing_and_matches_the_result(client, academic_setup, department):
    before = Subject.objects.count(), Semester.objects.count()
    rows = f'code,name,department,semester,type\nNEW1,New One,{department.code},7,BOTH\nNEW2,,{department.code},7,LAB\nNEW3,X,NOPE,7,LAB\n'
    uploaded = upload(client, 'SUBJECTS', rows)
    assert (Subject.objects.count(), Semester.objects.count()) == before
    assert (uploaded['preview']['new_records'], uploaded['preview']['invalid_rows']) == (1, 2)
    result = confirm(client, uploaded).json()['result']
    assert (result['imported'], result['errors'], result['status']) == (1, 2, 'COMPLETED_WITH_WARNINGS')
    assert Subject.objects.get(code='NEW1').subject_type == 'BOTH'


def test_a_file_where_every_row_fails_is_not_reported_as_done(client, academic_setup):
    response = confirm(client, upload(client, 'DIVISIONS', 'name,department,semester\nX,NOPE,5\n'))
    assert response.status_code == 400 and "Department 'NOPE' does not exist" in response.json()['error']['message']


def test_policies_for_existing_records(client, academic_setup, department):
    rows = f'code,name,department,semester,type\nCS301,Renamed,{department.code},5,THEORY\n'
    for policy, action, name in (('CREATE_ONLY', 'SKIPPED', 'Database Systems'), ('SKIP_DUPLICATES', 'SKIPPED', 'Database Systems'),
                                 ('REJECT_CONFLICTS', 'ERROR', 'Database Systems'), ('UPDATE_EXISTING', 'UPDATE', 'Renamed')):
        preview, _ = run(client, 'SUBJECTS', rows, policy)
        assert preview['preview_rows'][0]['action'] == action, policy
        assert Subject.objects.get(code='CS301').name == name, policy


def test_faculty_file_cannot_raise_roles_or_touch_other_colleges(client, admin_user, department):
    other = Institution.objects.create(name='Other', code='OTH', slug='oth')
    foreign = User.objects.create_user('foreign@oth.test', 'Foreign', role='FACULTY', institution=other)
    preview, result = run(client, 'FACULTY', 'full_name,email,department,designation\n'
                          f'Boss,boss@college.edu,{department.code},ADMIN\nHead,head@college.edu,{department.code},HOD\n'
                          f'Stolen,{foreign.email},{department.code},\nMe,{admin_user.email},{department.code},\n')
    assert result['result']['imported'] == 2 and result['result']['errors'] == 2
    assert set(User.objects.filter(email__in=['boss@college.edu', 'head@college.edu']).values_list('role', flat=True)) == {'FACULTY'}
    foreign.refresh_from_db()
    assert foreign.full_name == 'Foreign'


def test_timetable_clashes_and_periods(client, academic_setup, faculty_user, institution):
    header = 'day,period,subject_code,division,room,batch,faculty_email\n'
    preview, _ = run(client, 'TIMETABLE', header + f'1,1,CS301,Division A,Room 204,,{faculty_user.email}\n')
    assert 'No periods are set up' in preview['validation_report'][0]['errors'][0]
    for n, hour in ((1, 9), (2, 10), (3, 11)):
        TimeSlotDefinition.objects.create(institution=institution, slot_number=n, label=f'P{n}', start_time=time(hour), end_time=time(hour + 1))
    _, result = run(client, 'TIMETABLE', header
                    + f'Mon,1,CS301,Division A,Room 204,,{faculty_user.email}\n'
                    + f'Mon,1,CS301,Division A,Room 999,,{faculty_user.email}\n'   # same teacher and class, other room: an update
                    + f'Tue,2,CS302,Division A,Lab 3,A1,{faculty_user.email}\n'
                    + f'Tue,3,CS301,Division A,Room 204,,{faculty_user.email}\n')  # overlaps the two-period practical
    assert (result['result']['imported'], result['result']['updated'], result['result']['errors']) == (2, 1, 1)
    lab = TimetableSlot.objects.get(subject__code='CS302')
    assert (lab.start_time, lab.end_time, lab.session_type) == (time(10), time(12), 'LAB')


@pytest.fixture
def twin_division(academic_setup):
    """A second "Division A", in another semester."""
    semester = Semester.objects.create(program=academic_setup['program'], academic_year=academic_setup['academic_year'], semester_number=3)
    return Division.objects.create(semester=semester, name='Division A')


@pytest.mark.parametrize('division, expected', [('Division A', 'exists more than once'), ('Division Z', 'does not exist'), ('', 'Division')])
def test_student_is_never_put_in_a_guessed_class(client, academic_setup, twin_division, division, expected):
    row = f'prn,roll_number,full_name,official_email,division\nP1,1,New,p1@college.edu,{division}\n'
    preview, result = run(client, 'STUDENTS', row)
    assert expected in preview['validation_report'][0]['errors'][0]
    assert not result['success'] and not Student.objects.filter(prn='P1').exists()
    parsed = parse_student_file(SimpleUploadedFile('s.csv', row.encode()))
    assert parsed['errors'] == 1 and not Student.objects.filter(prn='P1').exists()


def test_semester_column_picks_the_right_class(client, academic_setup, twin_division, department):
    header = 'prn,roll_number,full_name,official_email,division,semester\n'
    run(client, 'STUDENTS', header + 'P1,1,New,p1@college.edu,Division A,III\n')
    student = Student.objects.get(prn='P1')
    assert student.division == twin_division and student.batch == ''
    parse_student_file(SimpleUploadedFile('s.csv', (header + 'P2,2,New,p2@college.edu,Division A,3\n').encode()))
    assert Student.objects.get(prn='P2').division == twin_division


def test_reimport_keeps_status_and_closes_the_old_class(client, academic_setup, twin_division, admin_user):
    header = 'prn,roll_number,full_name,official_email,division,semester\n'
    student = academic_setup['students'][0]
    DivisionEnrollment.objects.create(student=student, division=student.division, academic_year=academic_setup['academic_year'],
                                      start_date=date.today() - timedelta(days=60))
    Student.objects.filter(pk=student.pk).update(status='DETAINED', batch='A2')
    parse_student_file(SimpleUploadedFile('s.csv', (header + f'{student.prn},90,{student.full_name},{student.official_email},Division A,3\n').encode()),
                       uploaded_by=admin_user)
    student.refresh_from_db()
    assert (student.status, student.batch, student.division) == ('DETAINED', 'A2', twin_division)
    assert list(student.enrollments.filter(end_date__isnull=True).values_list('division', flat=True)) == [twin_division.id]


def test_student_file_cannot_change_another_college(academic_setup, admin_user):
    other = Institution.objects.create(name='Other', code='OTH', slug='oth')
    foreign_admin = User.objects.create_user('a@oth.test', 'A', role='ADMIN', institution=other)
    student = academic_setup['students'][0]
    row = f'prn,roll_number,full_name,official_email,division\n{student.prn},1,Hacked,h@oth.test,Division A\n'
    result = parse_student_file(SimpleUploadedFile('s.csv', row.encode()), uploaded_by=foreign_admin,
                                default_division_id=academic_setup['division'].id)
    student.refresh_from_db()
    assert result['errors'] == 1 and student.full_name != 'Hacked'


def test_lookups(academic_setup, institution):
    assert [parse_semester_number(x) for x in ('5', '5.0', 'V', 'Sem 5', 'Semester V')] == [5] * 5
    with pytest.raises(LookupFailed):
        parse_semester_number('9')
    assert find_academic_year(institution, '2026-27') == academic_setup['academic_year']
    assert DivisionFinder(institution).find('division a') == academic_setup['division']


def test_generate_command_uses_the_current_year(academic_setup, faculty_user, capsys):
    TimetableSlot.objects.create(
        academic_year=academic_setup['academic_year'], division=academic_setup['division'], subject=academic_setup['subject_lab'],
        faculty=faculty_user, room=academic_setup['room_lab'], day_of_week=0, start_time=time(9), end_time=time(11),
        session_type='LAB', batch='A1')
    call_command('generate_semester_sessions', start_date='2026-11-02', end_date='2026-11-02')
    session = LectureSession.objects.get()
    assert (session.batch, session.duration_minutes) == ('A1', 120)


def test_override_and_impossible_clash(client, academic_setup, faculty_user, other_faculty_user):
    base = {'academic_year': academic_setup['academic_year'].id, 'division': academic_setup['division'].id,
            'subject': academic_setup['subject_theory'].id, 'faculty': faculty_user.id, 'room': academic_setup['room_class'].id,
            'day_of_week': 0, 'start_time': '09:00:00', 'end_time': '10:00:00', 'session_type': 'THEORY'}
    post = lambda **changes: client.post('/api/v1/timetable/slots/', {**base, **changes}, format='json')
    assert post().status_code == 201
    other = {'faculty': other_faculty_user.id, 'room': academic_setup['room_lab'].id}
    assert post(**other).status_code == 400
    assert post(**other, override_conflicts=True, override_reason='Guest lecture').status_code == 201
    # The database allows one class per teacher and start time, override or not.
    assert post(override_conflicts=True, override_reason='x').status_code == 400


def test_setup_college_is_repeatable_and_never_takes_over_an_account(institution, faculty_user, capsys):
    from django.core.management import CommandError
    command = lambda email: call_command('setup_college', admin_email=email, admin_name='First Admin', year='2026-2027', college_code=institution.code)
    command('first@college.edu')
    command('first@college.edu')
    admin = User.objects.get(email='first@college.edu')
    assert (admin.role, admin.institution, admin.is_superuser, admin.has_usable_password()) == ('ADMIN', institution, False, False)
    assert AcademicYear.objects.get(institution=institution).is_current
    with pytest.raises(CommandError, match='another account'):
        command(faculty_user.email)


def test_shared_email_or_roll_number_is_reported_per_row(client, academic_setup, admin_user):
    taken = academic_setup['students'][0]
    content = ('prn,roll_number,full_name,official_email,division\n'
               f'N1,1,A,{taken.official_email},Division A\nN2,{taken.roll_number},B,b@college.edu,Division A\n'
               'N3,3,C,c@college.edu,Division A\nN4,4,D,C@college.edu,Division A\n')
    preview, result = run(client, 'STUDENTS', content)
    assert (preview['new_records'], preview['invalid_rows']) == (1, 3)
    assert (result['result']['imported'], result['result']['errors']) == (1, 3)
    DivisionEnrollment.objects.filter(student__prn='N3').delete()
    Student.objects.filter(prn='N3').delete()
    file = lambda: SimpleUploadedFile('s.csv', content.encode())
    check = parse_student_file(file(), uploaded_by=admin_user, dry_run=True)
    done = parse_student_file(file(), uploaded_by=admin_user)
    assert (check['would_import'], check['errors']) == (done['imported'], done['errors']) == (1, 3)
