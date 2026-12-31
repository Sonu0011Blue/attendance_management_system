"""Backups that can really be restored, failures that are reported, and sign-in limits that let a whole campus in."""
import subprocess
from datetime import datetime
from io import StringIO
from pathlib import Path
from types import SimpleNamespace

import pytest
from django.core.management import CommandError, call_command
from django.test import RequestFactory

from apps.accounts.services import EmailOTPAuthProvider
from apps.common.management.commands import run_backup_schedule
from apps.common.throttling import ClientAnonRateThrottle

KEY = 'a-long-backup-passphrase'
POSTGRES = {'ENGINE': 'django.db.backends.postgresql', 'NAME': 'ams', 'USER': 'u', 'PASSWORD': '', 'HOST': 'h', 'PORT': 5432}


@pytest.fixture
def source(tmp_path, settings, monkeypatch):
    """A small SQLite database plus one uploaded evidence file."""
    import sqlite3
    db = tmp_path / 'live.db'
    conn = sqlite3.connect(db)
    conn.execute('CREATE TABLE t (id INT)')
    conn.commit()
    conn.close()
    media = tmp_path / 'media'
    (media / 'corrections').mkdir(parents=True)
    (media / 'corrections' / 'note.pdf').write_bytes(b'evidence')
    settings.MEDIA_ROOT = media
    monkeypatch.setitem(settings.DATABASES, 'default', {'ENGINE': 'django.db.backends.sqlite3', 'NAME': str(db)})
    monkeypatch.setenv('BACKUP_ENCRYPTION_KEY', KEY)
    return tmp_path


def test_uploaded_files_survive_backup_and_restore(source):
    out, offsite = source / 'out', source / 'offsite'
    call_command('backup_database', output_dir=str(out), offsite_path=str(offsite), include_media=True, encrypt=True, stdout=StringIO())

    names = sorted(p.name for p in out.iterdir())
    assert len(names) == 4 and names == sorted(p.name for p in offsite.iterdir())
    assert not any(b'evidence' in p.read_bytes() for p in out.iterdir())

    archive = next(offsite.glob('ams_media_*.enc'))
    call_command('restore_database', input_file=str(archive), media_dir=str(source / 'restored'), stdout=StringIO())
    assert (source / 'restored' / 'corrections' / 'note.pdf').read_bytes() == b'evidence'


def test_offsite_failure_is_an_error_not_a_warning(source):
    blocked = source / 'not-a-folder'
    blocked.write_text('')
    with pytest.raises(CommandError, match='Offsite sync failed'):
        call_command('backup_database', output_dir=str(source / 'out'), offsite_path=str(blocked), stdout=StringIO())
    assert list((source / 'out').glob('*.enc'))


def test_scheduled_backup_without_a_key_fails(source, monkeypatch):
    monkeypatch.delenv('BACKUP_ENCRYPTION_KEY')
    monkeypatch.delenv('BACKUP_GPG_PASSPHRASE', raising=False)
    with pytest.raises(CommandError):
        call_command('run_backup_schedule', run_once=True, output_dir=str(source / 'out'), stdout=StringIO(), stderr=StringIO())


@pytest.mark.parametrize('now, expected', [
    (datetime(2026, 1, 5, 1, 59, 59), datetime(2026, 1, 5, 2, 0)),
    (datetime(2026, 1, 5, 2, 0), datetime(2026, 1, 6, 2, 0)),
    (datetime(2026, 1, 31, 23, 0), datetime(2026, 2, 1, 2, 0)),
])
def test_next_run(now, expected):
    assert run_backup_schedule.Command._next_run(now, 2, 0) == expected


def test_scheduler_notices_a_missing_recent_backup(tmp_path):
    has_recent = run_backup_schedule.Command._has_recent_backup
    assert not has_recent(str(tmp_path))
    (tmp_path / 'ams_pg_ams_x.dump.enc').write_text('x')
    assert has_recent(str(tmp_path))


@pytest.mark.parametrize('stderr, ok', [
    ('pg_restore: error: could not execute query: ERROR:  unrecognized configuration parameter "transaction_timeout"\n'
     'pg_restore: warning: errors ignored on restore: 1', True),
    ('pg_restore: error: could not execute query: ERROR:  relation "students_student" already exists\n'
     'pg_restore: warning: errors ignored on restore: 1', False),
])
def test_restore_reports_real_postgres_errors(tmp_path, settings, monkeypatch, stderr, ok):
    dump = tmp_path / 'ams_pg.dump'
    dump.write_bytes(b'x')
    monkeypatch.setitem(settings.DATABASES, 'default', POSTGRES)
    monkeypatch.setattr(subprocess, 'run', lambda cmd, **k: SimpleNamespace(returncode=1, stderr=stderr, stdout='0'))
    if ok:
        call_command('restore_database', input_file=str(dump), stdout=StringIO())
    else:
        with pytest.raises(CommandError, match='incomplete'):
            call_command('restore_database', input_file=str(dump), stdout=StringIO())


def test_restore_does_not_replace_a_used_postgres_database_unasked(tmp_path, settings, monkeypatch):
    dump = tmp_path / 'ams_pg.dump'
    dump.write_bytes(b'x')
    monkeypatch.setitem(settings.DATABASES, 'default', POSTGRES)
    ran = []
    monkeypatch.setattr(subprocess, 'run', lambda cmd, **k: ran.append(cmd[0]) or SimpleNamespace(returncode=0, stderr='', stdout='62'))
    with pytest.raises(CommandError, match='already has 62 tables'):
        call_command('restore_database', input_file=str(dump), stdout=StringIO())
    assert ran == ['psql']
    call_command('restore_database', input_file=str(dump), allow_overwrite=True, stdout=StringIO())
    assert ran == ['psql', 'pg_restore']


@pytest.mark.django_db
def test_campus_address_is_not_locked_out_but_strangers_are(settings):
    settings.DEBUG = False
    settings.CAMPUS_NETWORKS = ['203.0.113.0/28']
    ask = lambda n, ip: EmailOTPAuthProvider().request_challenge(f'nobody{n}@example.test', ip)[0]

    assert all(ask(n, '203.0.113.5') for n in range(30))
    assert [ask(n, '198.51.100.7') for n in range(100, 112)] == [True] * 10 + [False] * 2
    # One account is still limited, wherever the requests come from.
    assert [ask(500, '203.0.113.5') for _ in range(4)] == [True] * 3 + [False]


def test_anonymous_throttle_ignores_forged_addresses(settings):
    settings.TRUSTED_PROXIES = ['127.0.0.1']
    settings.CAMPUS_NETWORKS = ['203.0.113.5']
    ident = lambda forwarded: ClientAnonRateThrottle().get_ident(RequestFactory().get('/', HTTP_X_FORWARDED_FOR=forwarded))
    assert ident('1.1.1.1, 198.51.100.7') == ident('2.2.2.2, 198.51.100.7') == '198.51.100.7'


def test_email_check_refuses_console_provider_and_reports_failures(settings, monkeypatch):
    settings.EMAIL_PROVIDER = 'console'
    with pytest.raises(CommandError, match='only written to the log'):
        call_command('send_test_email', to='a@example.test')

    def refuse(**kwargs):
        raise OSError('535 Authentication failed')
    monkeypatch.setattr('apps.common.management.commands.send_test_email.get_email_service',
                        lambda: SimpleNamespace(is_simulated=False, send_email=refuse))
    with pytest.raises(CommandError, match='535 Authentication failed'):
        call_command('send_test_email', to='a@example.test', stdout=StringIO())


def test_generated_settings_are_complete_and_never_overwritten(tmp_path):
    import sys
    from cryptography.fernet import Fernet
    script = Path(__file__).resolve().parents[2] / 'scripts' / 'deployment' / 'generate_env.py'
    target = tmp_path / '.env.production'
    command = [sys.executable, str(script), '--domain', 'ams.example.ac.in', '--output', str(target)]
    first = subprocess.run(command, capture_output=True, text=True)
    assert first.returncode == 0, first.stderr
    values = dict(line.split('=', 1) for line in target.read_text().splitlines() if line and not line.startswith('#'))
    Fernet(values['MFA_ENCRYPTION_KEY'])
    assert len(values['SECRET_KEY']) >= 50 and len(values['BACKUP_ENCRYPTION_KEY']) >= 32
    assert values['SECRET_KEY'] not in first.stdout + first.stderr
    before = target.read_text()
    assert subprocess.run(command, capture_output=True).returncode != 0
    assert target.read_text() == before


@pytest.fixture
def breaker():
    from apps.common.circuit_breaker import get_circuit_breaker
    breaker = get_circuit_breaker('smtp_email', failure_threshold=3, recovery_timeout=60.0)
    breaker.reset()
    yield breaker
    breaker.reset()


@pytest.mark.django_db
def test_mail_outage_leaves_notices_waiting_without_retry_storm(settings, breaker):
    from apps.notifications.models import NotificationOutbox
    from apps.notifications.services import process_outbox_queue
    from apps.notifications.tasks import dispatch_outbox_notification
    settings.EMAIL_PROVIDER = 'smtp'
    settings.EMAIL_HOST, settings.EMAIL_HOST_PASSWORD = 'mail.invalid', 'x'
    items = [NotificationOutbox.objects.create(recipient_email=f's{i}@example.test', subject_line='s', body_text='b') for i in range(5)]
    for _ in range(3):
        breaker.record_failure(OSError('down'))

    dispatch_outbox_notification.apply(args=[items[0].id], throw=True)  # a retry would raise here
    assert process_outbox_queue() == 0
    assert set(NotificationOutbox.objects.values_list('status', 'retry_count')) == {('PENDING', 0)}


def test_bad_recipient_does_not_block_other_mail(settings, breaker, monkeypatch):
    import smtplib
    from apps.notifications.services import SMTPEmailProvider
    settings.EMAIL_HOST, settings.EMAIL_HOST_PASSWORD = 'mail.invalid', 'x'
    settings.ALLOWED_HOSTS = ['ams.example.ac.in']

    def refuse(**kwargs):
        raise smtplib.SMTPRecipientsRefused({'x': (550, b'no such user')})
    monkeypatch.setattr('apps.notifications.services.send_mail', refuse)
    for _ in range(5):
        with pytest.raises(smtplib.SMTPRecipientsRefused):
            SMTPEmailProvider().send_email('x@example.test', 's', 'b')
    assert breaker.can_execute()


@pytest.mark.django_db
@pytest.mark.parametrize('days_ago, window, expected', [(8, 24, 'PENDING'), (0, 24, 'AUTO_APPLIED'), (8, 2000, 'AUTO_APPLIED')])
def test_correction_window_follows_finalisation_and_college_setting(academic_setup, institution, faculty_user, days_ago, window, expected):
    from datetime import time, timedelta
    from django.utils import timezone
    from apps.attendance.models import AttendanceRecord, AttendanceSessionState
    from apps.corrections.services import submit_correction_request
    from apps.faculty.models import FacultyAssignment
    from apps.timetable.models import LectureSession
    institution.faculty_correction_window_hours = window
    institution.save()
    when = timezone.now() - timedelta(days=days_ago)
    common = {'division': academic_setup['division'], 'subject': academic_setup['subject_theory'], 'faculty': faculty_user}
    FacultyAssignment.objects.create(institution=institution, academic_year=academic_setup['academic_year'], **common)
    session = LectureSession.objects.create(
        institution=institution, room=academic_setup['room_class'], session_date=when.date(),
        start_time=time(9), end_time=time(10), status='CONDUCTED', **common)
    AttendanceSessionState.objects.create(session=session, status='FINALIZED', finalized_by=faculty_user, finalized_at=when)
    record = AttendanceRecord.objects.create(session=session, student=academic_setup['students'][0], status='PRESENT', marked_by=faculty_user)
    assert submit_correction_request(record, 'ABSENT', 'Marked wrongly', faculty_user).status == expected
