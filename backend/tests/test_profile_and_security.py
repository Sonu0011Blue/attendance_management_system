import pytest
import secrets
import pyotp
from datetime import timedelta
from django.utils import timezone
from rest_framework import status
from apps.accounts.models import User, UserToken, UserMFA, MFARecoveryCode, EmailOTP, SecurityActionTicket
from apps.audit.models import AuditEntry

@pytest.fixture
def test_user(db):
    user = User.objects.create_user(
        email="faculty.profile@college.edu",
        full_name="Prof. Profile Test",
        role="FACULTY",
        password="InitialPassword123!"
    )
    return user

@pytest.fixture
def other_user(db):
    user = User.objects.create_user(
        email="other.staff@college.edu",
        full_name="Other Staff Member",
        role="HOD",
        password="OtherPassword123!"
    )
    return user

@pytest.fixture
def user_client(auth_client_faculty, test_user):
    token = UserToken.generate(test_user)
    auth_client_faculty.credentials(HTTP_AUTHORIZATION=f'Token {token.key}')
    return auth_client_faculty


# -----------------------------------------------------------------------------
# 1. Profile Retrieval & Permitted Field Updates
# -----------------------------------------------------------------------------

@pytest.mark.django_db
def test_profile_requires_authentication(client):
    resp = client.get('/api/v1/accounts/profile/')
    assert resp.status_code == status.HTTP_401_UNAUTHORIZED


@pytest.mark.django_db
def test_profile_retrieval_success(user_client, test_user):
    resp = user_client.get('/api/v1/accounts/profile/')
    assert resp.status_code == status.HTTP_200_OK
    data = resp.json()
    assert data['success'] is True
    assert data['profile']['email'] == test_user.email
    assert data['profile']['full_name'] == "Prof. Profile Test"
    assert data['profile']['role'] == "FACULTY"
    assert data['profile']['has_usable_password'] is True
    assert 'mfa' in data['profile'] or 'mfa_enabled' in data['profile']
    assert isinstance(data['security_activity'], list)


@pytest.mark.django_db
def test_profile_update_permitted_fields(user_client, test_user):
    payload = {
        'full_name': 'Prof. Updated Name',
        'phone_number': '+91 9876543210'
    }
    resp = user_client.patch('/api/v1/accounts/profile/', payload, format='json')
    assert resp.status_code == status.HTTP_200_OK
    test_user.refresh_from_db()
    assert test_user.full_name == 'Prof. Updated Name'
    assert test_user.phone_number == '+91 9876543210'

    # Audit log entry must exist
    audit = AuditEntry.objects.filter(actor=test_user, entity_name='UserProfile').first()
    assert audit is not None
    assert audit.new_values['full_name'] == 'Prof. Updated Name'


@pytest.mark.django_db
def test_profile_update_forbids_role_and_email_tampering(user_client, test_user):
    payload = {
        'full_name': 'Hacker Name',
        'role': 'ADMIN',
        'email': 'hacked@college.edu',
        'is_superuser': True,
        'is_staff': True
    }
    resp = user_client.patch('/api/v1/accounts/profile/', payload, format='json')
    assert resp.status_code == status.HTTP_200_OK
    test_user.refresh_from_db()
    assert test_user.full_name == 'Hacker Name'
    assert test_user.role == 'FACULTY' # Unchanged!
    assert test_user.email == 'faculty.profile@college.edu' # Unchanged!
    assert test_user.is_superuser is False
    assert test_user.is_staff is False


# -----------------------------------------------------------------------------
# 2. Password Change via Email OTP
# -----------------------------------------------------------------------------

@pytest.mark.django_db
def test_password_change_otp_request_and_rate_limiting(user_client, test_user):
    resp = user_client.post('/api/v1/accounts/profile/password/request-otp/')
    assert resp.status_code == status.HTTP_200_OK
    assert 'Verification code sent' in resp.json()['message']

    otp_record = EmailOTP.objects.filter(user=test_user, purpose='PASSWORD_CHANGE', is_used=False).first()
    assert otp_record is not None
    assert otp_record.attempts_remaining == 3


@pytest.mark.django_db
def test_password_change_otp_verification_issues_ticket(user_client, test_user):
    # Request OTP
    user_client.post('/api/v1/accounts/profile/password/request-otp/')
    otp_record = EmailOTP.objects.filter(user=test_user, purpose='PASSWORD_CHANGE', is_used=False).first()
    
    # Verify candidate OTP
    # For synthetic test in DEBUG, we can inspect and verify
    # In test mode, create a known OTP
    plain_otp = "842915"
    salt = secrets.token_hex(16)
    import hashlib
    otp_hash = hashlib.sha256(f"{salt}:{plain_otp}".encode('utf-8')).hexdigest()
    otp_record.salt = salt
    otp_record.otp_hash = otp_hash
    otp_record.save()

    # Wrong OTP
    resp_wrong = user_client.post('/api/v1/accounts/profile/password/verify-otp/', {'otp': '000000'}, format='json')
    assert resp_wrong.status_code == status.HTTP_400_BAD_REQUEST
    otp_record.refresh_from_db()
    assert otp_record.attempts_remaining == 2

    # Correct OTP
    resp_ok = user_client.post('/api/v1/accounts/profile/password/verify-otp/', {'otp': '842915'}, format='json')
    assert resp_ok.status_code == status.HTTP_200_OK
    ticket_str = resp_ok.json()['ticket']
    assert ticket_str is not None

    ticket = SecurityActionTicket.objects.get(ticket=ticket_str)
    assert ticket.user == test_user
    assert ticket.action == 'PASSWORD_CHANGE'
    assert ticket.is_valid() is True


@pytest.mark.django_db
def test_password_change_confirm_workflow(user_client, test_user):
    ticket_str = SecurityActionTicket.create_for_user(test_user, action='PASSWORD_CHANGE', lifespan_minutes=10)

    # Password complexity failure
    weak_payload = {
        'ticket': ticket_str,
        'new_password': 'simplepassword',
        'confirm_password': 'simplepassword'
    }
    resp_weak = user_client.post('/api/v1/accounts/profile/password/change/', weak_payload, format='json')
    assert resp_weak.status_code == status.HTTP_400_BAD_REQUEST

    # Passwords mismatch
    mismatch_payload = {
        'ticket': ticket_str,
        'new_password': 'StrongPassword123!',
        'confirm_password': 'DifferentPassword123!'
    }
    resp_mismatch = user_client.post('/api/v1/accounts/profile/password/change/', mismatch_payload, format='json')
    assert resp_mismatch.status_code == status.HTTP_400_BAD_REQUEST

    # Successful change
    valid_payload = {
        'ticket': ticket_str,
        'new_password': 'StrongPassword123!',
        'confirm_password': 'StrongPassword123!'
    }
    resp_ok = user_client.post('/api/v1/accounts/profile/password/change/', valid_payload, format='json')
    assert resp_ok.status_code == status.HTTP_200_OK

    test_user.refresh_from_db()
    assert test_user.check_password('StrongPassword123!') is True
    assert test_user.last_password_changed_at is not None

    # Ticket must be consumed (single use)
    ticket = SecurityActionTicket.objects.get(ticket=ticket_str)
    assert ticket.is_used is True

    # Re-using consumed ticket must fail
    resp_reused = user_client.post('/api/v1/accounts/profile/password/change/', valid_payload, format='json')
    assert resp_reused.status_code == status.HTTP_400_BAD_REQUEST


# -----------------------------------------------------------------------------
# 3. Authenticator Management (Enroll, Replace, Disable, Recovery)
# -----------------------------------------------------------------------------

@pytest.mark.django_db
def test_mfa_replace_workflow(user_client, test_user):
    # Set up active MFA first
    profile, _ = UserMFA.objects.get_or_create(user=test_user)
    old_secret = pyotp.random_base32()
    profile.set_secret(old_secret)
    profile.is_enabled = True
    profile.save()

    # Step 1: Request replacement using valid current TOTP code
    current_code = pyotp.TOTP(old_secret).now()
    resp = user_client.post('/api/v1/accounts/mfa/replace/start/', {'current_code': current_code}, format='json')
    assert resp.status_code == status.HTTP_200_OK
    data = resp.json()
    new_secret = data['secret']
    assert new_secret != old_secret

    # Old secret is STILL active until confirmed!
    profile.refresh_from_db()
    assert profile.get_secret() == old_secret
    assert profile.is_enabled is True

    # Step 2: Confirm replacement with new authenticator code
    new_code = pyotp.TOTP(new_secret).now()
    resp_conf = user_client.post('/api/v1/accounts/mfa/enroll/confirm/', {'code': new_code}, format='json')
    assert resp_conf.status_code == status.HTTP_200_OK

    # Now new secret is active!
    profile.refresh_from_db()
    assert profile.get_secret() == new_secret
    assert profile.is_enabled is True


@pytest.mark.django_db
def test_mfa_emergency_recovery_via_email_otp(user_client, test_user):
    # User has lost authenticator
    profile, _ = UserMFA.objects.get_or_create(user=test_user)
    secret = pyotp.random_base32()
    profile.set_secret(secret)
    profile.is_enabled = True
    profile.save()

    # Request recovery OTP
    resp_req = user_client.post('/api/v1/accounts/mfa/recovery/request-otp/')
    assert resp_req.status_code == status.HTTP_200_OK

    # Set known OTP
    otp_record = EmailOTP.objects.filter(user=test_user, purpose='MFA_RECOVERY', is_used=False).first()
    plain_otp = "918273"
    import hashlib
    salt = secrets.token_hex(16)
    otp_record.salt = salt
    otp_record.otp_hash = hashlib.sha256(f"{salt}:{plain_otp}".encode('utf-8')).hexdigest()
    otp_record.save()

    # Verify recovery OTP
    resp_ver = user_client.post('/api/v1/accounts/mfa/recovery/verify-otp/', {'otp': '918273'}, format='json')
    assert resp_ver.status_code == status.HTTP_200_OK
    recovery_ticket = resp_ver.json()['ticket']

    # Disable MFA using verified recovery ticket
    resp_dis = user_client.post('/api/v1/accounts/mfa/disable/', {'recovery_ticket': recovery_ticket}, format='json')
    assert resp_dis.status_code == status.HTTP_200_OK

    profile.refresh_from_db()
    assert profile.is_enabled is False


@pytest.mark.django_db
def test_user_cannot_modify_or_use_tickets_of_another_user(user_client, test_user, other_user):
    # Other user creates a password ticket
    other_ticket = SecurityActionTicket.create_for_user(other_user, action='PASSWORD_CHANGE', lifespan_minutes=10)

    # Current user tries to consume other user's ticket
    payload = {
        'ticket': other_ticket,
        'new_password': 'NewPassword123!',
        'confirm_password': 'NewPassword123!'
    }
    resp = user_client.post('/api/v1/accounts/profile/password/change/', payload, format='json')
    assert resp.status_code == status.HTTP_400_BAD_REQUEST

    other_user.refresh_from_db()
    assert other_user.check_password('OtherPassword123!') is True # Untouched!
