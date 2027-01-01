"""Attendance lists must not run queries per student: a department page used to take 1,500+ queries."""
import pytest
from django.db import connection
from django.test.utils import CaptureQueriesContext
from rest_framework.test import APIClient

from apps.students.models import Student


def _count(client, url):
    with CaptureQueriesContext(connection) as captured:
        response = client.get(url)
    assert response.status_code == 200, response.content
    return len(captured)


@pytest.mark.django_db
def test_attendance_lists_use_a_constant_number_of_queries(hod_user, academic_setup):
    division = academic_setup['division']
    client = APIClient()
    client.force_authenticate(hod_user)
    urls = [
        '/api/v1/students/records/?page_size=200',
        '/api/v1/reports/department-summary/?threshold=75',
        f'/api/v1/attendance/divisions/{division.id}/summary/',
    ]

    def add(start, stop):
        for i in range(start, stop):
            Student.objects.create(
                prn=f'BULK{i:06d}', roll_number=f'BULK-{i}', full_name=f'Bulk {i}', official_email=f'bulk{i}@example.test',
                division=division, institution=hod_user.institution, batch='A1',
            )

    add(0, 2)
    few = [_count(client, url) for url in urls]
    add(2, 30)
    many = [_count(client, url) for url in urls]
    assert many == few


@pytest.mark.django_db
def test_eligible_students_for_escalation_are_scoped_to_role_and_institution(
    hod_user, principal_user, faculty_user, academic_setup
):
    from apps.institutions.models import Institution

    other = Institution.objects.create(name='Other College', slug='other-college', code='OTHER', status='ACTIVE')
    division = academic_setup['division']
    common = {'division': division, 'batch': 'A1'}
    Student.objects.create(prn='ESC0001', roll_number='ESC-1', full_name='Own Student', official_email='own@example.test',
                           institution=hod_user.institution, **common)
    Student.objects.create(prn='ESC0002', roll_number='ESC-2', full_name='Foreign Student', official_email='foreign@example.test',
                           institution=other, **common)

    for user in (hod_user, principal_user, faculty_user):
        client = APIClient()
        client.force_authenticate(user)
        response = client.get('/api/v1/escalations/eligible-students/?search=ESC-&limit=oops')
        assert response.status_code == 200
        names = [s['full_name'] for s in response.data]
        assert 'Foreign Student' not in names
        if user != faculty_user:
            assert names == ['Own Student']
