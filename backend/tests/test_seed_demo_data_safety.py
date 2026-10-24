import pytest
from unittest.mock import patch
from io import StringIO
from django.core.management import call_command
from django.core.management.base import CommandError
from django.conf import settings


@pytest.mark.django_db
def test_seed_demo_data_strictly_fails_in_production(settings):
    """Verify seed_demo_data raises CommandError when DEBUG=False."""
    settings.DEBUG = False
    out = StringIO()
    with pytest.raises(CommandError, match="strictly forbidden in production"):
        call_command('seed_demo_data', stdout=out)


@pytest.mark.django_db
def test_seed_demo_data_refuses_protected_baseline_db(settings):
    """Verify seed_demo_data refuses to execute when database NAME ends with db.sqlite3 without test/demo markers."""
    settings.DEBUG = True
    settings.DATABASES = {
        'default': {
            'ENGINE': 'django.db.backends.sqlite3',
            'NAME': '/path/to/backend/db.sqlite3',
        }
    }
    out = StringIO()
    with pytest.raises(CommandError, match="PROTECTED DATABASE INVARIANT"):
        call_command('seed_demo_data', '--confirm-disposable-db', stdout=out)


@pytest.mark.django_db
def test_seed_demo_data_requires_confirm_disposable_flag(settings):
    """Verify seed_demo_data requires explicit confirmation flag on non-test file databases."""
    settings.DEBUG = True
    settings.DATABASES = {
        'default': {
            'ENGINE': 'django.db.backends.sqlite3',
            'NAME': '/tmp/demo.sqlite3',
        }
    }
    out = StringIO()
    with pytest.raises(CommandError, match="SAFETY CONFIRMATION REQUIRED"):
        call_command('seed_demo_data', stdout=out)


@pytest.mark.django_db
def test_seed_demo_data_succeeds_in_isolated_test_db(settings):
    """Verify seed_demo_data executes cleanly in isolated test database environment."""
    settings.DEBUG = True
    out = StringIO()
    call_command('seed_demo_data', '--confirm-disposable-db', stdout=out)
    output = out.getvalue()
    assert "DEMO DATABASE SEEDING COMPLETED SUCCESSFULLY" in output
    assert "Created Synthetic Demo Accounts" in output
