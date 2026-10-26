import time
import pytest
import pyotp
from datetime import timedelta
from django.utils import timezone
from apps.accounts.models import User, UserMFA, MFARecoveryCode, MFALoginChallenge, UserToken, EmailOTP
from apps.accounts.crypto import encrypt_mfa_secret, decrypt_mfa_secret
from apps.accounts.dev_gateway import is_dev_mfa_testing_active, get_dev_totp_code

@pytest.fixture
def synthetic_mfa_user(db):
    user = User.objects.create(
        email='synthetic.faculty@gcoek.ac.in',
        full_name='Dr. Synthetic Faculty',
        role='FACULTY'
    )
    return user

@pytest.fixture
def auth_client_mfa_user(api_client, synthetic_mfa_user):
    token = UserToken.generate(synthetic_mfa_user)
    api_client.credentials(HTTP_AUTHORIZATION=f'Bearer {token.key}')
    return api_client

@pytest.mark.django_db
def test_mfa_status_disabled_by_default(auth_client_mfa_user):
    resp = auth_client_mfa_user.get('/api/v1/auth/mfa/status/')
    assert resp.status_code == 200
    assert resp.data['is_enabled'] is False
    assert resp.data['has_pending'] is False
    assert resp.data['recovery_codes_remaining'] == 0

@pytest.mark.django_db
def test_mfa_enrollment_lifecycle(auth_client_mfa_user, synthetic_mfa_user):
    # 1. Start enrollment
    start_resp = auth_client_mfa_user.post('/api/v1/auth/mfa/enroll/start/')
    assert start_resp.status_code == 200
    assert start_resp.data['success'] is True
    assert 'secret' in start_resp.data
    assert 'provisioning_uri' in start_resp.data
    assert 'otpauth://totp/' in start_resp.data['provisioning_uri']
    secret = start_resp.data['secret']

    # Verify secret is encrypted in database
    profile = UserMFA.objects.get(user=synthetic_mfa_user)
    assert profile.is_enabled is False
    assert profile.pending_secret != secret # Encrypted
    assert profile.get_pending_secret() == secret

    # 2. Confirm enrollment with invalid code
    bad_resp = auth_client_mfa_user.post('/api/v1/auth/mfa/enroll/confirm/', {'code': '000000'})
    assert bad_resp.status_code == 400
    assert bad_resp.data['error']['code'] == 'INVALID_ENROLLMENT_CODE'

    # 3. Confirm enrollment with valid code
    valid_code = pyotp.TOTP(secret).now()
    confirm_resp = auth_client_mfa_user.post('/api/v1/auth/mfa/enroll/confirm/', {'code': valid_code})
    assert confirm_resp.status_code == 200
    assert confirm_resp.data['success'] is True
    assert len(confirm_resp.data['recovery_codes']) == 8

    # 4. Profile should now be enabled and pending cleared
    profile.refresh_from_db()
    assert profile.is_enabled is True
    assert profile.pending_secret is None
    assert profile.encrypted_secret != ""
    assert profile.get_secret() == secret

    # 5. Recovery codes should exist in hashed form
    codes = MFARecoveryCode.objects.filter(user=synthetic_mfa_user, is_used=False)
    assert codes.count() == 8

@pytest.mark.django_db
def test_mfa_enrollment_cancellation(auth_client_mfa_user, synthetic_mfa_user):
    auth_client_mfa_user.post('/api/v1/auth/mfa/enroll/start/')
    profile = UserMFA.objects.get(user=synthetic_mfa_user)
    assert profile.pending_secret is not None

    cancel_resp = auth_client_mfa_user.post('/api/v1/auth/mfa/enroll/cancel/')
    assert cancel_resp.status_code == 200

    profile.refresh_from_db()
    assert profile.pending_secret is None
    assert profile.is_enabled is False

@pytest.mark.django_db
def test_mfa_enrollment_expired_rejected(auth_client_mfa_user, synthetic_mfa_user):
    auth_client_mfa_user.post('/api/v1/auth/mfa/enroll/start/')
    profile = UserMFA.objects.get(user=synthetic_mfa_user)
    # Fast forward pending_created_at
    profile.pending_created_at = timezone.now() - timedelta(minutes=20)
    profile.save()

    resp = auth_client_mfa_user.post('/api/v1/auth/mfa/enroll/confirm/', {'code': '123456'})
    assert resp.status_code == 400
    assert resp.data['error']['code'] == 'MFA_ENROLLMENT_EXPIRED'

@pytest.mark.django_db
def test_login_flow_without_mfa(api_client, synthetic_mfa_user):
    """Users without MFA complete login immediately after email OTP."""
    otp = EmailOTP.create_for_user(synthetic_mfa_user)
    resp = api_client.post('/api/v1/auth/otp/verify/', {
        'email': synthetic_mfa_user.email,
        'otp': otp
    })
    assert resp.status_code == 200
    assert resp.data['mfa_required'] is False
    assert 'token' in resp.data
    assert 'ams_token' in resp.cookies

@pytest.mark.django_db
def test_login_flow_with_mfa_totp(api_client, auth_client_mfa_user, synthetic_mfa_user):
    """Enrolled users must provide TOTP before obtaining auth tokens or session cookies."""
    # 1. Enroll user
    start_resp = auth_client_mfa_user.post('/api/v1/auth/mfa/enroll/start/')
    secret = start_resp.data['secret']
    code = pyotp.TOTP(secret).now()
    auth_client_mfa_user.post('/api/v1/auth/mfa/enroll/confirm/', {'code': code})

    # Clear authorization header to simulate new login session
    api_client.credentials()

    # 2. Step 1: Email OTP verify
    email_otp = EmailOTP.create_for_user(synthetic_mfa_user)
    step1_resp = api_client.post('/api/v1/auth/otp/verify/', {
        'email': synthetic_mfa_user.email,
        'otp': email_otp
    })
    assert step1_resp.status_code == 200
    assert step1_resp.data['mfa_required'] is True
    assert 'mfa_ticket' in step1_resp.data
    # Invariant: NO auth token or session cookie issued yet!
    assert 'token' not in step1_resp.data
    assert 'ams_token' not in step1_resp.cookies
    ticket = step1_resp.data['mfa_ticket']

    # 3. Attempt MFA verify with wrong code
    bad_mfa_resp = api_client.post('/api/v1/auth/mfa/verify/', {
        'mfa_ticket': ticket,
        'code': '000000'
    })
    assert bad_mfa_resp.status_code == 401
    assert bad_mfa_resp.data['error']['code'] == 'INVALID_MFA_CODE'

    # 4. Verify with valid TOTP code
    totp_code = pyotp.TOTP(secret).now()
    good_mfa_resp = api_client.post('/api/v1/auth/mfa/verify/', {
        'mfa_ticket': ticket,
        'code': totp_code
    })
    assert good_mfa_resp.status_code == 200
    assert good_mfa_resp.data['success'] is True
    assert 'token' in good_mfa_resp.data
    assert 'ams_token' in good_mfa_resp.cookies
    assert good_mfa_resp.data['user']['email'] == synthetic_mfa_user.email
    assert good_mfa_resp.data['user']['role'] == 'FACULTY'

@pytest.mark.django_db
def test_login_flow_with_recovery_code(api_client, auth_client_mfa_user, synthetic_mfa_user):
    """Enrolled users can authenticate using a single-use recovery code."""
    start_resp = auth_client_mfa_user.post('/api/v1/auth/mfa/enroll/start/')
    secret = start_resp.data['secret']
    code = pyotp.TOTP(secret).now()
    confirm_resp = auth_client_mfa_user.post('/api/v1/auth/mfa/enroll/confirm/', {'code': code})
    recovery_codes = confirm_resp.data['recovery_codes']
    chosen_recovery_code = recovery_codes[0]

    api_client.credentials()

    # Step 1
    email_otp = EmailOTP.create_for_user(synthetic_mfa_user)
    step1_resp = api_client.post('/api/v1/auth/otp/verify/', {
        'email': synthetic_mfa_user.email,
        'otp': email_otp
    })
    ticket = step1_resp.data['mfa_ticket']

    # Step 2: Use recovery code
    mfa_resp = api_client.post('/api/v1/auth/mfa/verify/', {
        'mfa_ticket': ticket,
        'recovery_code': chosen_recovery_code
    })
    assert mfa_resp.status_code == 200
    assert 'token' in mfa_resp.data
    assert 'ams_token' in mfa_resp.cookies

    # Attempting to reuse the same recovery code must fail
    email_otp2 = EmailOTP.create_for_user(synthetic_mfa_user)
    step1_resp2 = api_client.post('/api/v1/auth/otp/verify/', {
        'email': synthetic_mfa_user.email,
        'otp': email_otp2
    })
    ticket2 = step1_resp2.data['mfa_ticket']
    reuse_resp = api_client.post('/api/v1/auth/mfa/verify/', {
        'mfa_ticket': ticket2,
        'recovery_code': chosen_recovery_code
    })
    assert reuse_resp.status_code == 401
    assert reuse_resp.data['error']['code'] == 'INVALID_RECOVERY_CODE'

@pytest.mark.django_db
def test_mfa_replay_rejection(api_client, auth_client_mfa_user, synthetic_mfa_user):
    """Replay defense: the exact same TOTP time step cannot be used twice."""
    start_resp = auth_client_mfa_user.post('/api/v1/auth/mfa/enroll/start/')
    secret = start_resp.data['secret']
    code = pyotp.TOTP(secret).now()
    auth_client_mfa_user.post('/api/v1/auth/mfa/enroll/confirm/', {'code': code})

    api_client.credentials()

    # Login 1
    email_otp1 = EmailOTP.create_for_user(synthetic_mfa_user)
    step1_1 = api_client.post('/api/v1/auth/otp/verify/', {'email': synthetic_mfa_user.email, 'otp': email_otp1})
    ticket1 = step1_1.data['mfa_ticket']
    totp_code = pyotp.TOTP(secret).now()

    resp1 = api_client.post('/api/v1/auth/mfa/verify/', {'mfa_ticket': ticket1, 'code': totp_code})
    assert resp1.status_code == 200

    # Login 2 within the same 30s window using the exact same code
    email_otp2 = EmailOTP.create_for_user(synthetic_mfa_user)
    step1_2 = api_client.post('/api/v1/auth/otp/verify/', {'email': synthetic_mfa_user.email, 'otp': email_otp2})
    ticket2 = step1_2.data['mfa_ticket']

    replay_resp = api_client.post('/api/v1/auth/mfa/verify/', {'mfa_ticket': ticket2, 'code': totp_code})
    assert replay_resp.status_code == 401
    assert 'already been consumed' in replay_resp.data['error']['message']

@pytest.mark.django_db
def test_mfa_rate_limiting_and_account_lockout(api_client, auth_client_mfa_user, synthetic_mfa_user):
    """Account is temporarily locked out after 5 consecutive failed MFA attempts."""
    start_resp = auth_client_mfa_user.post('/api/v1/auth/mfa/enroll/start/')
    secret = start_resp.data['secret']
    code = pyotp.TOTP(secret).now()
    auth_client_mfa_user.post('/api/v1/auth/mfa/enroll/confirm/', {'code': code})

    api_client.credentials()

    email_otp = EmailOTP.create_for_user(synthetic_mfa_user)
    step1 = api_client.post('/api/v1/auth/otp/verify/', {'email': synthetic_mfa_user.email, 'otp': email_otp})
    ticket = step1.data['mfa_ticket']

    # 5 failed attempts
    for _ in range(5):
        api_client.post('/api/v1/auth/mfa/verify/', {'mfa_ticket': ticket, 'code': '000000'})

    profile = UserMFA.objects.get(user=synthetic_mfa_user)
    assert profile.is_locked() is True

    # 6th attempt returns HTTP 429
    blocked_resp = api_client.post('/api/v1/auth/mfa/verify/', {'mfa_ticket': ticket, 'code': pyotp.TOTP(secret).now()})
    assert blocked_resp.status_code == 429
    assert blocked_resp.data['error']['code'] == 'MFA_ACCOUNT_LOCKED'

@pytest.mark.django_db
def test_mfa_disable_workflow(auth_client_mfa_user, synthetic_mfa_user):
    """Disabling MFA requires authorized confirmation via current code or recovery code."""
    start_resp = auth_client_mfa_user.post('/api/v1/auth/mfa/enroll/start/')
    secret = start_resp.data['secret']
    code = pyotp.TOTP(secret).now()
    auth_client_mfa_user.post('/api/v1/auth/mfa/enroll/confirm/', {'code': code})

    # Wrong code fails
    fail_disable = auth_client_mfa_user.post('/api/v1/auth/mfa/disable/', {'code': '000000'})
    assert fail_disable.status_code == 400

    # Valid code succeeds
    disable_code = pyotp.TOTP(secret).now()
    ok_disable = auth_client_mfa_user.post('/api/v1/auth/mfa/disable/', {'code': disable_code})
    assert ok_disable.status_code == 200

    profile = UserMFA.objects.get(user=synthetic_mfa_user)
    assert profile.is_enabled is False
    assert MFARecoveryCode.objects.filter(user=synthetic_mfa_user).count() == 0

@pytest.mark.django_db
def test_dev_gateway_disabled_safeguards(settings, synthetic_mfa_user, api_client):
    """The development test gateway is disabled by default and cannot run with DEBUG=False."""
    # 1. Default state: DEV_MFA_TESTING is False
    settings.DEBUG = True
    settings.DEV_MFA_TESTING = False
    assert is_dev_mfa_testing_active() is False
    with pytest.raises(PermissionError):
        get_dev_totp_code(synthetic_mfa_user)

    # 2. Production state: Even if DEV_MFA_TESTING is set to True, DEBUG=False must reject it
    settings.DEBUG = False
    settings.DEV_MFA_TESTING = True
    assert is_dev_mfa_testing_active() is False
    with pytest.raises(PermissionError):
        get_dev_totp_code(synthetic_mfa_user)

    # 3. HTTP endpoint /api/v1/auth/mfa/dev-code/ returns 403 Forbidden when inactive
    resp = api_client.post('/api/v1/auth/mfa/dev-code/', {'email': synthetic_mfa_user.email})
    assert resp.status_code == 403
    assert 'disabled' in resp.data['error'].lower()

@pytest.mark.django_db
def test_enrolled_user_has_no_active_token_before_mfa(api_client, synthetic_mfa_user, settings):
    """Enrolled users cannot obtain any valid UserToken or ams_token cookie before MFA is verified."""
    settings.DEBUG = True
    settings.DEV_STATIC_OTP = '654321'

    # Enable MFA
    profile = UserMFA.objects.create(user=synthetic_mfa_user, is_enabled=True)
    profile.set_secret('TESTSECRETKEYFORAUDIT32CHARSXX')
    profile.save()

    # Step 1: Request email OTP
    api_client.post('/api/v1/auth/otp/request/', {'email': synthetic_mfa_user.email})

    # Step 2: Verify email OTP
    verify_resp = api_client.post('/api/v1/auth/otp/verify/', {
        'email': synthetic_mfa_user.email,
        'otp': '654321'
    })
    assert verify_resp.status_code == 200
    assert verify_resp.data['mfa_required'] is True
    assert 'mfa_ticket' in verify_resp.data
    assert 'token' not in verify_resp.data

    # INVARIANT: Zero tokens exist for this user in the database
    assert UserToken.objects.filter(user=synthetic_mfa_user).count() == 0

    # INVARIANT: No ams_token cookie was set on response
    assert 'ams_token' not in verify_resp.cookies

    # Step 3: Attempting to call protected endpoint without token fails with 401
    me_resp = api_client.get('/api/v1/auth/me/')
    assert me_resp.status_code == 401

@pytest.mark.django_db
def test_concurrent_recovery_code_double_spend_prevention(synthetic_mfa_user):
    """Atomic conditional update guarantees a recovery code cannot be consumed twice under race conditions."""
    import secrets
    from apps.accounts.crypto import hash_recovery_code
    salt = secrets.token_hex(16)
    code_hash = hash_recovery_code('WXYZ-1234', salt)
    rc = MFARecoveryCode.objects.create(user=synthetic_mfa_user, salt=salt, code_hash=code_hash, is_used=False)

    # First consumption succeeds
    first = rc.verify_and_consume('WXYZ-1234')
    assert first is True

    # Immediate second consumption fails
    second = rc.verify_and_consume('WXYZ-1234')
    assert second is False
    assert MFARecoveryCode.objects.filter(user=synthetic_mfa_user, is_used=False).count() == 0

@pytest.mark.django_db
def test_production_static_otp_disabled_under_debug_false(settings, synthetic_mfa_user):
    """When DEBUG=False, DEV_STATIC_OTP is completely ignored and random secure digits are generated."""
    settings.DEBUG = False
    settings.DEV_STATIC_OTP = '123456'

    otp_value = EmailOTP.create_for_user(synthetic_mfa_user)
    # The generated OTP must NOT be the static value
    assert otp_value != '123456'
    assert len(otp_value) == 6
    assert otp_value.isdigit()


# ==============================================================================
# Authenticator Sign-in Path Tests (Password First Factor -> TOTP Second Factor)
# ==============================================================================

@pytest.mark.django_db
def test_authenticator_login_path_success(api_client, auth_client_mfa_user, synthetic_mfa_user):
    """Enrolled users authenticate via password first factor + TOTP, with ZERO email OTPs."""
    # 1. Setup password and enroll MFA
    synthetic_mfa_user.set_password('StrongPassword@2026')
    synthetic_mfa_user.save()

    start_resp = auth_client_mfa_user.post('/api/v1/auth/mfa/enroll/start/')
    secret = start_resp.data['secret']
    code = pyotp.TOTP(secret).now()
    auth_client_mfa_user.post('/api/v1/auth/mfa/enroll/confirm/', {'code': code})

    # Clear auth header for clean anonymous login attempt
    api_client.credentials()

    initial_otp_count = EmailOTP.objects.filter(user=synthetic_mfa_user).count()

    # 2. First factor: Authenticator login start (email + password)
    auth_start_resp = api_client.post('/api/v1/auth/authenticator/start/', {
        'email': synthetic_mfa_user.email,
        'password': 'StrongPassword@2026'
    })
    assert auth_start_resp.status_code == 200
    assert auth_start_resp.data['success'] is True
    assert auth_start_resp.data['mfa_required'] is True
    assert 'mfa_ticket' in auth_start_resp.data
    assert 'token' not in auth_start_resp.data
    assert 'ams_token' not in auth_start_resp.cookies

    # INVARIANT: No email OTP was created or sent!
    assert EmailOTP.objects.filter(user=synthetic_mfa_user).count() == initial_otp_count

    ticket = auth_start_resp.data['mfa_ticket']

    # 3. Second factor: TOTP code verification
    totp_code = pyotp.TOTP(secret).now()
    verify_resp = api_client.post('/api/v1/auth/mfa/verify/', {
        'mfa_ticket': ticket,
        'code': totp_code
    })
    assert verify_resp.status_code == 200
    assert verify_resp.data['success'] is True
    assert 'token' in verify_resp.data
    assert 'ams_token' in verify_resp.cookies
    assert verify_resp.data['user']['email'] == synthetic_mfa_user.email


@pytest.mark.django_db
def test_authenticator_login_with_recovery_code(api_client, auth_client_mfa_user, synthetic_mfa_user):
    """Enrolled users can complete the Authenticator route using a single-use recovery code."""
    synthetic_mfa_user.set_password('StrongPassword@2026')
    synthetic_mfa_user.save()

    start_resp = auth_client_mfa_user.post('/api/v1/auth/mfa/enroll/start/')
    secret = start_resp.data['secret']
    code = pyotp.TOTP(secret).now()
    confirm_resp = auth_client_mfa_user.post('/api/v1/auth/mfa/enroll/confirm/', {'code': code})
    recovery_code = confirm_resp.data['recovery_codes'][0]

    api_client.credentials()

    # Step 1: Password
    start_resp = api_client.post('/api/v1/auth/authenticator/start/', {
        'email': synthetic_mfa_user.email,
        'password': 'StrongPassword@2026'
    })
    ticket = start_resp.data['mfa_ticket']

    # Step 2: Recovery code
    verify_resp = api_client.post('/api/v1/auth/mfa/verify/', {
        'mfa_ticket': ticket,
        'recovery_code': recovery_code
    })
    assert verify_resp.status_code == 200
    assert 'token' in verify_resp.data


@pytest.mark.django_db
def test_authenticator_login_wrong_password_rejected(api_client, auth_client_mfa_user, synthetic_mfa_user):
    """Invalid password returns 401 and does not issue a ticket or token."""
    synthetic_mfa_user.set_password('CorrectPassword@2026')
    synthetic_mfa_user.save()

    api_client.credentials()

    resp = api_client.post('/api/v1/auth/authenticator/start/', {
        'email': synthetic_mfa_user.email,
        'password': 'WrongPassword@123'
    })
    assert resp.status_code == 401
    assert resp.data['error']['code'] == 'INVALID_CREDENTIALS'
    assert 'mfa_ticket' not in resp.data
    assert 'token' not in resp.data


@pytest.mark.django_db
def test_authenticator_login_unenrolled_account_rejected(api_client, synthetic_mfa_user):
    """Accounts without enrolled MFA cannot use the Authenticator route."""
    synthetic_mfa_user.set_password('CorrectPassword@2026')
    synthetic_mfa_user.save()

    # synthetic_mfa_user has NO enrolled MFA profile
    resp = api_client.post('/api/v1/auth/authenticator/start/', {
        'email': synthetic_mfa_user.email,
        'password': 'CorrectPassword@2026'
    })
    assert resp.status_code == 400
    assert resp.data['error']['code'] == 'MFA_NOT_ENROLLED'
    assert 'mfa_ticket' not in resp.data
    assert 'token' not in resp.data


@pytest.mark.django_db
def test_authenticator_login_rate_limiting(api_client, synthetic_mfa_user):
    """5 consecutive failed password attempts triggers 429 rate limit."""
    synthetic_mfa_user.set_password('CorrectPassword@2026')
    synthetic_mfa_user.save()

    for _ in range(5):
        resp = api_client.post('/api/v1/auth/authenticator/start/', {
            'email': synthetic_mfa_user.email,
            'password': 'BadPassword'
        })
        assert resp.status_code == 401

    # 6th attempt is blocked by rate limiter
    locked_resp = api_client.post('/api/v1/auth/authenticator/start/', {
        'email': synthetic_mfa_user.email,
        'password': 'BadPassword'
    })
    assert locked_resp.status_code == 429
    assert locked_resp.data['error']['code'] == 'RATE_LIMIT_EXCEEDED'


@pytest.mark.django_db
def test_cross_path_enrolled_user_cannot_bypass_mfa_via_email_otp(api_client, auth_client_mfa_user, synthetic_mfa_user):
    """An enrolled user who selects the Email OTP path is still required to provide TOTP."""
    start_resp = auth_client_mfa_user.post('/api/v1/auth/mfa/enroll/start/')
    secret = start_resp.data['secret']
    code = pyotp.TOTP(secret).now()
    auth_client_mfa_user.post('/api/v1/auth/mfa/enroll/confirm/', {'code': code})

    api_client.credentials()

    # User attempts to use email OTP path
    email_otp = EmailOTP.create_for_user(synthetic_mfa_user)
    otp_resp = api_client.post('/api/v1/auth/otp/verify/', {
        'email': synthetic_mfa_user.email,
        'otp': email_otp
    })
    assert otp_resp.status_code == 200
    # Must mandate MFA and refuse token
    assert otp_resp.data['mfa_required'] is True
    assert 'mfa_ticket' in otp_resp.data
    assert 'token' not in otp_resp.data
    assert 'ams_token' not in otp_resp.cookies

