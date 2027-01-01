import importlib

import pytest
from django.apps import apps as django_apps

from apps.accounts.models import User
from apps.institutions.models import Institution

migration = importlib.import_module('apps.accounts.migrations.0008_backfill_user_institution')


def _make_user(email, role, institution=None):
    return User.objects.create_user(email=email, full_name=email, role=role, institution=institution)


@pytest.mark.django_db
def test_backfill_assigns_single_institution_and_skips_platform_admins():
    # The migrated test database already contains exactly one institution.
    inst = Institution.objects.get()
    faculty = _make_user('faculty.bf@example.test', 'FACULTY')
    platform = _make_user('platform.bf@example.test', 'PLATFORM_ADMIN')
    assert faculty.institution_id is None

    migration.backfill_user_institution(django_apps, None)

    faculty.refresh_from_db()
    platform.refresh_from_db()
    assert faculty.institution_id == inst.id
    assert platform.institution_id is None


@pytest.mark.django_db
def test_backfill_does_not_guess_when_several_institutions_exist():
    Institution.objects.create(name='College B', slug='college-b', code='COLLEGE-B', status='ACTIVE')
    faculty = _make_user('ambiguous.bf@example.test', 'FACULTY')

    migration.backfill_user_institution(django_apps, None)

    faculty.refresh_from_db()
    assert faculty.institution_id is None
