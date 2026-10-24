import pytest
from unittest.mock import patch
from django.conf import settings
from apps.notifications.services import (
    get_email_service,
    ConsoleEmailProvider,
    SMTPEmailProvider
)


@pytest.mark.django_db
def test_email_provider_console_default(settings):
    settings.EMAIL_PROVIDER = 'console'
    service = get_email_service()
    assert isinstance(service, ConsoleEmailProvider)
    assert service.send_email(
        to_email="student@college.edu",
        subject="Test Subject",
        body="Test Body"
    ) is True


@pytest.mark.django_db
def test_email_provider_smtp_selected(settings):
    settings.EMAIL_PROVIDER = 'smtp'
    service = get_email_service()
    assert isinstance(service, SMTPEmailProvider)


@pytest.mark.django_db
def test_smtp_missing_credentials_raises_error(settings):
    settings.EMAIL_PROVIDER = 'smtp'
    settings.EMAIL_HOST = 'smtp.resend.com'
    settings.EMAIL_HOST_PASSWORD = ''
    service = get_email_service()

    with pytest.raises(ValueError, match="SMTP host or credentials not configured"):
        service.send_email(
            to_email="student@college.edu",
            subject="Test Subject",
            body="Test Body"
        )


@pytest.mark.django_db
def test_smtp_send_email_calls_django_send_mail(settings):
    settings.EMAIL_PROVIDER = 'smtp'
    settings.EMAIL_HOST = 'smtp.resend.com'
    settings.EMAIL_HOST_PASSWORD = 'dummy-secret-key'
    settings.DEFAULT_FROM_EMAIL = 'onboarding@resend.dev'
    settings.STAGING_EMAIL_OVERRIDE = None
    service = get_email_service()

    with patch('apps.notifications.services.send_mail') as mock_send_mail:
        mock_send_mail.return_value = 1
        res = service.send_email(
            to_email="faculty@college.edu",
            subject="Your Login Code: 123456",
            body="Code is 123456"
        )
        assert res is True
        mock_send_mail.assert_called_once_with(
            subject="Your Login Code: 123456",
            message="Code is 123456",
            from_email='onboarding@resend.dev',
            recipient_list=["faculty@college.edu"],
            fail_silently=False
        )


@pytest.mark.django_db
def test_smtp_send_email_handles_failure(settings):
    settings.EMAIL_PROVIDER = 'smtp'
    settings.EMAIL_HOST = 'smtp.resend.com'
    settings.EMAIL_HOST_PASSWORD = 'dummy-secret-key'
    settings.DEFAULT_FROM_EMAIL = 'onboarding@resend.dev'
    settings.STAGING_EMAIL_OVERRIDE = None
    service = get_email_service()

    with patch('apps.notifications.services.send_mail', side_effect=Exception("SMTP Connection Timeout")):
        with pytest.raises(Exception, match="SMTP Connection Timeout"):
            service.send_email(
                to_email="faculty@college.edu",
                subject="Login Code",
                body="Code"
            )


@pytest.mark.django_db
def test_smtp_staging_email_override_redirects_recipient(settings):
    settings.EMAIL_PROVIDER = 'smtp'
    settings.EMAIL_HOST = 'smtp.resend.com'
    settings.EMAIL_HOST_PASSWORD = 'dummy-secret-key'
    settings.DEFAULT_FROM_EMAIL = 'onboarding@resend.dev'
    settings.STAGING_EMAIL_OVERRIDE = 'computingscloud@gmail.com'
    service = get_email_service()

    with patch('apps.notifications.services.EmailMessage.send') as mock_msg_send:
        mock_msg_send.return_value = 1
        res = service.send_email(
            to_email="unverified.staff@college.edu",
            subject="Your Login Code: 654321",
            body="Code is 654321"
        )
        assert res is True
        assert mock_msg_send.called
