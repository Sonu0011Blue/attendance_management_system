import pytest
from datetime import timedelta
from django.utils import timezone
from apps.accounts.models import EmailOTP, UserToken, OTPRateLimit

@pytest.mark.django_db
def test_otp_request_and_verify_success(api_client, faculty_user):
    # 1. Request OTP
    resp = api_client.post('/api/v1/auth/otp/request/', {'email': faculty_user.email})
    assert resp.status_code == 200
    assert resp.data['success'] is True

    otp_obj = EmailOTP.objects.filter(user=faculty_user, is_used=False).first()
    assert otp_obj is not None
    assert otp_obj.attempts_remaining == 3

    # Generate a known OTP
    known_otp = EmailOTP.create_for_user(faculty_user)

    # 2. Verify OTP
    verify_resp = api_client.post('/api/v1/auth/otp/verify/', {
        'email': faculty_user.email,
        'otp': known_otp
    })
    assert verify_resp.status_code == 200
    assert verify_resp.data['success'] is True
    assert 'token' in verify_resp.data
    assert verify_resp.data['user']['email'] == faculty_user.email
    assert verify_resp.data['user']['role'] == 'FACULTY'

@pytest.mark.django_db
def test_otp_single_use(api_client, faculty_user):
    known_otp = EmailOTP.create_for_user(faculty_user)

    # First verify: success
    resp1 = api_client.post('/api/v1/auth/otp/verify/', {'email': faculty_user.email, 'otp': known_otp})
    assert resp1.status_code == 200

    # Second verify: must fail (single-use invariant)
    resp2 = api_client.post('/api/v1/auth/otp/verify/', {'email': faculty_user.email, 'otp': known_otp})
    assert resp2.status_code == 401
    assert resp2.data['success'] is False

@pytest.mark.django_db
def test_otp_brute_force_lockout(api_client, faculty_user):
    EmailOTP.create_for_user(faculty_user)

    # 3 invalid attempts
    for _ in range(3):
        resp = api_client.post('/api/v1/auth/otp/verify/', {'email': faculty_user.email, 'otp': '000000'})
        assert resp.status_code == 401

    # OTP should now be marked is_used / locked
    otp_obj = EmailOTP.objects.filter(user=faculty_user).order_by('-created_at').first()
    assert otp_obj.is_used is True
    assert otp_obj.attempts_remaining == 0

@pytest.mark.django_db
def test_otp_expired_fails(api_client, faculty_user):
    known_otp = EmailOTP.create_for_user(faculty_user)
    otp_obj = EmailOTP.objects.filter(user=faculty_user).order_by('-created_at').first()
    otp_obj.expires_at = timezone.now() - timedelta(minutes=1)
    otp_obj.save()

    resp = api_client.post('/api/v1/auth/otp/verify/', {'email': faculty_user.email, 'otp': known_otp})
    assert resp.status_code == 401

@pytest.mark.django_db
def test_otp_rate_limiting(api_client, faculty_user):
    for i in range(3):
        resp = api_client.post('/api/v1/auth/otp/request/', {'email': faculty_user.email})
        assert resp.status_code == 200

    # 4th request within 15 mins should be rejected
    blocked_resp = api_client.post('/api/v1/auth/otp/request/', {'email': faculty_user.email})
    assert blocked_resp.status_code == 400
    assert 'Too many OTP requests' in blocked_resp.data['error']['message']

@pytest.mark.django_db
def test_logout_revokes_token(auth_client_faculty, faculty_token):
    assert UserToken.objects.filter(key_hash=UserToken.hash_token(faculty_token.key)).exists()
    resp = auth_client_faculty.post('/api/v1/auth/logout/')
    assert resp.status_code == 200
    assert not UserToken.objects.filter(key_hash=UserToken.hash_token(faculty_token.key)).exists()

@pytest.mark.django_db
def test_current_user_me_endpoint(api_client, auth_client_faculty, faculty_user):
    # Unauthenticated request fails
    unauth_resp = api_client.get('/api/v1/auth/me/')
    assert unauth_resp.status_code == 401

    # Authenticated request succeeds
    auth_resp = auth_client_faculty.get('/api/v1/auth/me/')
    assert auth_resp.status_code == 200
    assert auth_resp.data['success'] is True
    assert auth_resp.data['user']['email'] == faculty_user.email
    assert auth_resp.data['user']['role'] == 'FACULTY'

@pytest.mark.django_db
def test_invalid_email_format_rejected(api_client):
    resp = api_client.post('/api/v1/auth/otp/request/', {'email': 'not-an-email'})
    assert resp.status_code == 400

@pytest.mark.django_db
def test_unregistered_email_safe_response(api_client):
    # Does not leak user non-existence (anti-enumeration)
    resp = api_client.post('/api/v1/auth/otp/request/', {'email': 'unregistered.person@college.edu'})
    assert resp.status_code == 200
    assert resp.data['success'] is True
    # But no OTP is created
    assert EmailOTP.objects.count() == 0

@pytest.mark.django_db
def test_invalid_otp_decrements_attempts(api_client, faculty_user):
    EmailOTP.create_for_user(faculty_user)
    resp = api_client.post('/api/v1/auth/otp/verify/', {
        'email': faculty_user.email,
        'otp': '999999'
    })
    assert resp.status_code == 401
    assert resp.data['success'] is False
    assert 'attempt(s) remaining' in resp.data['error']['message']
    otp_obj = EmailOTP.objects.filter(user=faculty_user).order_by('-created_at').first()
    assert otp_obj.attempts_remaining == 2
    assert otp_obj.is_used is False


def test_trusted_proxy_ip_handling_anti_spoofing(rf, settings):
    """
    TASK-P2-05: get_client_ip ignores spoofed HTTP_X_FORWARDED_FOR headers
    from untrusted remote peers, and only trusts forwarding headers from TRUSTED_PROXIES.
    """
    from apps.accounts.views import get_client_ip

    # Case 1: Direct client request from untrusted IP spoofing X-Forwarded-For
    req_untrusted = rf.get('/', REMOTE_ADDR='198.51.100.23', HTTP_X_FORWARDED_FOR='10.0.0.1')
    assert get_client_ip(req_untrusted) == '198.51.100.23' # Untrusted peer header ignored!

    # Case 2: Real client IP forwarded through a chain of our own proxies, listed by address or CIDR range
    settings.TRUSTED_PROXIES = ['127.0.0.1', '10.0.0.0/8']
    req_trusted = rf.get('/', REMOTE_ADDR='127.0.0.1', HTTP_X_FORWARDED_FOR='203.0.113.195, 10.0.0.1')
    assert get_client_ip(req_trusted) == '203.0.113.195' # Honored!

    # Case 3: Client forges a hop to dodge rate limits; nginx appends the address it really saw
    req_forged = rf.get('/', REMOTE_ADDR='10.0.0.1', HTTP_X_FORWARDED_FOR='1.2.3.4, 198.51.100.23')
    assert get_client_ip(req_forged) == '198.51.100.23'


@pytest.mark.django_db
def test_clean_expired_tokens_command(faculty_user):
    """
    Tests that clean_expired_tokens management command purges expired UserTokens,
    stale EmailOTPs, and old OTPRateLimits while preserving active/recent ones.
    """
    from datetime import timedelta
    from io import StringIO
    from django.core.management import call_command
    from django.utils import timezone
    from apps.accounts.models import UserToken, EmailOTP, OTPRateLimit

    now = timezone.now()

    # Create active and expired tokens
    active_tok = UserToken.objects.create(key='active_token_123', user=faculty_user, expires_at=now + timedelta(days=10))
    expired_tok = UserToken.objects.create(key='expired_token_456', user=faculty_user, expires_at=now - timedelta(days=1))

    # Create recent and stale OTPs
    recent_otp = EmailOTP.objects.create(
        user=faculty_user, otp_hash='h1', salt='s1',
        attempts_remaining=3, is_used=False,
        expires_at=now + timedelta(minutes=5)
    )
    stale_otp = EmailOTP.objects.create(
        user=faculty_user, otp_hash='h2', salt='s2',
        attempts_remaining=0, is_used=True,
        expires_at=now - timedelta(days=10)
    )

    # Create recent and old rate-limit entries
    recent_rl = OTPRateLimit.objects.create(identifier='recent_user@gcoek.ac.in')
    old_rl = OTPRateLimit.objects.create(identifier='old_user@gcoek.ac.in')
    OTPRateLimit.objects.filter(pk=old_rl.pk).update(requested_at=now - timedelta(days=5))

    # 1. Dry run should report counts without deleting
    out_dry = StringIO()
    call_command('clean_expired_tokens', dry_run=True, stdout=out_dry)
    assert "[DRY-RUN]" in out_dry.getvalue()
    assert UserToken.objects.filter(key=expired_tok.key).exists()
    assert EmailOTP.objects.filter(pk=stale_otp.pk).exists()

    # 2. Execution should delete expired and retain active
    out_exec = StringIO()
    call_command('clean_expired_tokens', stdout=out_exec)
    val = out_exec.getvalue()
    assert "Purged 1 expired token(s)" in val
    assert "1 stale OTP(s)" in val

    assert not UserToken.objects.filter(key=expired_tok.key).exists()
    assert UserToken.objects.filter(key=active_tok.key).exists()
    assert not EmailOTP.objects.filter(pk=stale_otp.pk).exists()
    assert EmailOTP.objects.filter(pk=recent_otp.pk).exists()
    assert not OTPRateLimit.objects.filter(pk=old_rl.pk).exists()
    assert OTPRateLimit.objects.filter(pk=recent_rl.pk).exists()

    # 3. Idempotent: repeated run should cleanly purge 0 records and leave active records intact
    out_idem = StringIO()
    call_command('clean_expired_tokens', stdout=out_idem)
    val_idem = out_idem.getvalue()
    assert "Purged 0 expired token(s)" in val_idem
    assert "0 stale OTP(s)" in val_idem
    assert UserToken.objects.filter(key=active_tok.key).exists()
    assert EmailOTP.objects.filter(pk=recent_otp.pk).exists()


@pytest.mark.django_db
def test_cookie_based_authentication_and_session_lifecycle(api_client, faculty_user):
    """
    SEC-01: Verify HttpOnly session cookie authentication lifecycle:
    1. OTP verification sets ams_token cookie with HttpOnly=True and SameSite='Lax'.
    2. Authenticated requests succeed using ONLY the cookie without any Authorization header.
    3. Logout clears the cookie and revokes the token from the database.
    """
    known_otp = EmailOTP.create_for_user(faculty_user)

    # 1. Verify OTP
    verify_resp = api_client.post('/api/v1/auth/otp/verify/', {
        'email': faculty_user.email,
        'otp': known_otp
    })
    assert verify_resp.status_code == 200
    assert 'ams_token' in verify_resp.cookies
    cookie = verify_resp.cookies['ams_token']
    assert cookie['httponly'] is True
    assert cookie['samesite'].lower() == 'lax'
    assert cookie['path'] == '/'
    assert cookie['max-age'] == 60 * 60 * 24 * 30 # 30 days expiry
    token_val = cookie.value

    # 2. Access /api/v1/auth/me/ using ONLY the cookie (no Authorization header)
    api_client.credentials()  # Clear any default auth headers
    api_client.cookies['ams_token'] = token_val

    me_resp = api_client.get('/api/v1/auth/me/')
    assert me_resp.status_code == 200
    assert me_resp.data['user']['email'] == faculty_user.email
    assert me_resp.data['user']['role'] == 'FACULTY'

    # 3. Logout revokes token and deletes cookie
    logout_resp = api_client.post('/api/v1/auth/logout/')
    assert logout_resp.status_code == 200
    assert not UserToken.objects.filter(key_hash=UserToken.hash_token(token_val)).exists()
    # Cookie should be expired / cleared
    assert logout_resp.cookies['ams_token'].value == '' or logout_resp.cookies['ams_token']['max-age'] == 0


@pytest.mark.django_db
def test_cookie_secure_attribute_under_target_deployment_https(api_client, faculty_user, settings):
    """
    SEC-01-HTTPS: Explicitly verifies that under target deployment configuration (DEBUG=False, HTTPS),
    the ams_token cookie is issued with the Secure attribute set to True, whereas in local development
    (DEBUG=True), the Secure flag is disabled so HTTP browsers do not drop the cookie.
    """
    known_otp = EmailOTP.create_for_user(faculty_user)

    # 1. Target Deployment (Production / Staging with HTTPS): DEBUG = False
    settings.DEBUG = False
    resp_prod = api_client.post('/api/v1/auth/otp/verify/', {
        'email': faculty_user.email,
        'otp': known_otp
    })
    assert resp_prod.status_code == 200
    prod_cookie = resp_prod.cookies['ams_token']
    assert prod_cookie['secure'] is True
    assert prod_cookie['httponly'] is True
    assert prod_cookie['samesite'].lower() == 'lax'
    assert prod_cookie['path'] == '/'
    assert prod_cookie['max-age'] == 2592000

    # 2. Local Development (HTTP): DEBUG = True
    new_otp = EmailOTP.create_for_user(faculty_user)
    settings.DEBUG = True
    resp_dev = api_client.post('/api/v1/auth/otp/verify/', {
        'email': faculty_user.email,
        'otp': new_otp
    })
    assert resp_dev.status_code == 200
    dev_cookie = resp_dev.cookies['ams_token']
    assert bool(dev_cookie['secure']) is False
    assert dev_cookie['httponly'] is True
    assert dev_cookie['samesite'].lower() == 'lax'
    assert dev_cookie['path'] == '/'
    assert dev_cookie['max-age'] == 2592000


@pytest.mark.django_db
def test_cookie_csrf_protection_on_state_modifying_requests(faculty_user):
    """
    SEC-01: Verify CSRF defense enforcement on cookie-authenticated unsafe requests.
    A state-changing request (POST) using cookie auth without a valid CSRF token is rejected.
    """
    from rest_framework.test import APIClient
    token = UserToken.generate(faculty_user)

    # Setup client with CSRF enforcement and cookie auth ONLY
    client = APIClient(enforce_csrf_checks=True)
    client.cookies['ams_token'] = token.key

    # Direct POST without CSRF token must be rejected with 403 Forbidden
    client_csrf = client.post('/api/v1/auth/logout/')
    assert client_csrf.status_code == 403
    assert 'CSRF' in str(client_csrf.data)

    # POST with invalid / mismatched CSRF token must be rejected with 403 Forbidden
    client.cookies['csrftoken'] = 'valid-format-csrf-token-1234567890123456789012'
    mismatched_resp = client.post(
        '/api/v1/auth/logout/',
        HTTP_X_CSRFTOKEN='completely-wrong-mismatched-csrf-token'
    )
    assert mismatched_resp.status_code == 403
    assert 'CSRF' in str(mismatched_resp.data)

    # POST with valid matching CSRF token succeeds
    from django.middleware.csrf import _get_new_csrf_string, _mask_cipher_secret
    raw_csrf = _get_new_csrf_string()
    masked_csrf = _mask_cipher_secret(raw_csrf)
    valid_client = APIClient(enforce_csrf_checks=True)
    valid_client.cookies['ams_token'] = token.key
    valid_client.cookies['csrftoken'] = raw_csrf
    resp_valid = valid_client.post('/api/v1/auth/logout/', HTTP_X_CSRFTOKEN=masked_csrf)
    assert resp_valid.status_code == 200
    assert not UserToken.objects.filter(key_hash=UserToken.hash_token(token.key)).exists()

    # Bearer token via Authorization header bypasses CSRF check (machine API client)
    token2 = UserToken.generate(faculty_user)
    header_client = APIClient(enforce_csrf_checks=True)
    header_client.credentials(HTTP_AUTHORIZATION=f'Bearer {token2.key}')
    resp_header = header_client.post('/api/v1/auth/logout/')
    assert resp_header.status_code == 200


@pytest.mark.django_db
def test_email_normalization_and_role_integrity(api_client, faculty_user):
    """
    RULE-AUTH-001 & RULE-AUTH-002: One email corresponds to one verified role.
    Whitespace and mixed casing must normalize cleanly to lowercase, yielding the exact
    authoritative role without ambiguity or role escalation.
    """
    # 1. Request challenge with mixed-case and whitespace
    resp = api_client.post('/api/v1/auth/otp/request/', {
        'email': f"  {faculty_user.email.upper()}  "
    })
    assert resp.status_code == 200
    assert resp.data['success'] is True

    # 2. Invalidate and create a known OTP for this user
    known_otp = EmailOTP.create_for_user(faculty_user)

    # 3. Verify challenge with different mixed-case whitespace string
    verify_resp = api_client.post('/api/v1/auth/otp/verify/', {
        'email': f"  {faculty_user.email.title()} ",
        'otp': known_otp
    })
    assert verify_resp.status_code == 200
    assert verify_resp.data['success'] is True
    assert verify_resp.data['user']['email'] == faculty_user.email.lower()
    assert verify_resp.data['user']['role'] == 'FACULTY'


@pytest.mark.django_db
def test_duplicate_email_case_insensitivity_prevention():
    """
    Ensure the User model and manager normalize email on clean() and save()
    preventing duplicate user accounts for the same email with different casing.
    """
    from apps.accounts.models import User
    from django.db import IntegrityError

    u1 = User.objects.create(
        email="unique.faculty@gcoek.ac.in",
        full_name="Prof. Unique Faculty",
        role="FACULTY"
    )
    assert u1.email == "unique.faculty@gcoek.ac.in"

    # Attempting to create a second user with uppercase email must normalize and trigger IntegrityError
    with pytest.raises(IntegrityError):
        User.objects.create(
            email="  UNIQUE.FACULTY@GCOEK.AC.IN  ",
            full_name="Prof. Impersonator",
            role="ADMIN"
        )


@pytest.mark.django_db
def test_unregistered_email_verify_rejected(api_client):
    """
    Verifying an OTP for an unregistered email returns HTTP 401 Unauthorized.
    """
    resp = api_client.post('/api/v1/auth/otp/verify/', {
        'email': 'unregistered.person@gcoek.ac.in',
        'otp': '123456'
    })
    assert resp.status_code == 401
    assert resp.data['success'] is False
    assert resp.data['error']['code'] == 'OTP_VERIFICATION_FAILED'


@pytest.mark.django_db
def test_b1_token_stored_hashed_idle_expiry_and_logout_all(api_client, faculty_user):
    tok1 = UserToken.generate(faculty_user)
    tok2 = UserToken.generate(faculty_user)
    raw1 = tok1.key
    raw2 = tok2.key

    # DB must NEVER contain the raw plaintext token
    assert not UserToken.objects.filter(key=raw1).exists()
    assert UserToken.objects.filter(key_hash=UserToken.hash_token(raw1)).exists()

    # Authenticating with raw1 works
    api_client.credentials(HTTP_AUTHORIZATION=f'Bearer {raw1}')
    assert api_client.get('/api/v1/auth/me/').status_code == 200

    # Idle timeout invalidates stale last_used_at
    UserToken.objects.filter(key_hash=UserToken.hash_token(raw2)).update(
        last_used_at=timezone.now() - timedelta(days=30)
    )
    api_client.credentials(HTTP_AUTHORIZATION=f'Bearer {raw2}')
    assert api_client.get('/api/v1/auth/me/').status_code == 401

    # Logout-all revokes all active sessions for the user
    api_client.credentials(HTTP_AUTHORIZATION=f'Bearer {raw1}')
    r_all = api_client.post('/api/v1/auth/logout-all/')
    assert r_all.status_code == 200
    assert r_all.data['revoked_sessions'] == 2
    assert UserToken.objects.filter(user=faculty_user).count() == 0
    assert api_client.get('/api/v1/auth/me/').status_code == 401


