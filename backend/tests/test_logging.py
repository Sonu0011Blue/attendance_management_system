import pytest
from apps.common.logging_middleware import redact_sensitive_dict, get_current_correlation_id


def test_redact_sensitive_dict():
    """
    IMPR-LOG-01: Verify sensitive credentials and payload fields are cleanly redacted.
    """
    raw_payload = {
        'email': 'faculty@college.edu',
        'password': 'SuperSecretPassword123!',
        'otp': '123456',
        'auth_token': 'abcdef1234567890',
        'nested': {
            'user_token': 'tok_xyz',
            'public_field': 'visible_data'
        },
        'list_of_items': [
            {'secret_key': 'key_123', 'name': 'item1'},
            {'public': 'safe_value'}
        ]
    }

    cleaned = redact_sensitive_dict(raw_payload)

    assert cleaned['email'] == 'faculty@college.edu'
    assert cleaned['password'] == '[REDACTED]'
    assert cleaned['otp'] == '[REDACTED]'
    assert cleaned['auth_token'] == '[REDACTED]'
    assert cleaned['nested']['user_token'] == '[REDACTED]'
    assert cleaned['nested']['public_field'] == 'visible_data'
    assert cleaned['list_of_items'][0]['secret_key'] == '[REDACTED]'
    assert cleaned['list_of_items'][0]['name'] == 'item1'
    assert cleaned['list_of_items'][1]['public'] == 'safe_value'


@pytest.mark.django_db
def test_correlation_id_middleware_attachment(api_client):
    """
    IMPR-LOG-01: Verify request correlation middleware generates and attaches X-Correlation-ID.
    """
    resp = api_client.get('/api/v1/health/')
    assert resp.status_code == 200
    assert 'X-Correlation-ID' in resp.headers
    corr_id = resp.headers['X-Correlation-ID']
    assert len(corr_id) >= 32

    # Propagate explicit correlation ID
    custom_id = "test-custom-tracing-correlation-id-999"
    resp2 = api_client.get('/api/v1/health/', HTTP_X_CORRELATION_ID=custom_id)
    assert resp2.status_code == 200
    assert resp2.headers.get('X-Correlation-ID') == custom_id
