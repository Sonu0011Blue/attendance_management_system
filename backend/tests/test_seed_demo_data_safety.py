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
    """Verify seed_demo_data executes cleanly in isolated test database environment and is idempotent."""
    from apps.accounts.models import User, UserMFA, MFARecoveryCode

    settings.DEBUG = True
    out = StringIO()
    call_command('seed_demo_data', '--confirm-disposable-db', stdout=out)
    output = out.getvalue()
    assert "DEMO DATABASE SEEDING COMPLETED SUCCESSFULLY" in output
    assert "SYNTHETIC DEMO CREDENTIALS" in output
    assert "demo.faculty@example.test" in output

    # Verify synthetic demo users exist and check_password works
    faculty = User.objects.get(email='demo.faculty@example.test')
    assert faculty.check_password('Demo@AMS2026!')
    assert faculty.role == 'FACULTY'

    # Check MFA device and recovery codes for enrolled user
    mfa = UserMFA.objects.get(user=faculty)
    assert mfa.is_enabled is True
    assert MFARecoveryCode.objects.filter(user=faculty).count() == 4

    # Check unenrolled user has no MFA
    nomfa = User.objects.get(email='demo.nomfa@example.test')
    assert nomfa.check_password('Demo@AMS2026!')
    assert not UserMFA.objects.filter(user=nomfa, is_enabled=True).exists()

    # Verify Idempotency - running a second time succeeds without duplicate key errors
    out2 = StringIO()
    call_command('seed_demo_data', '--confirm-disposable-db', stdout=out2)
    assert "DEMO DATABASE SEEDING COMPLETED SUCCESSFULLY" in out2.getvalue()


@pytest.mark.django_db
def test_setup_disposable_db_guards(settings):
    """Verify setup_disposable_db enforces safety invariants against production and baseline db."""
    # Fails when DEBUG=False
    settings.DEBUG = False
    with pytest.raises(CommandError, match="setup_disposable_db can only be run in development"):
        call_command('setup_disposable_db')

    # Fails when pointing directly to db.sqlite3
    settings.DEBUG = True
    settings.DATABASES = {
        'default': {
            'ENGINE': 'django.db.backends.sqlite3',
            'NAME': str(settings.BASE_DIR / 'db.sqlite3'),
        }
    }
    with pytest.raises(CommandError, match="PROTECTED DATABASE INVARIANT VIOLATION"):
        call_command('setup_disposable_db')

