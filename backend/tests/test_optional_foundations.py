import pytest
from apps.common.document_validation import validate_document_content, sanitize_upload_filename
from apps.accounts.sso_provider import MockSSOProvider
from apps.notifications.sms_provider import MockSMSProvider, format_statutory_75_sms_template


def test_document_validation_and_sanitization():
    """
    PROD-01: Verify policy-neutral document upload validation.
    """
    # 1. Filename sanitization
    clean_name = sanitize_upload_filename("../../path/traversal/Medical Certificate (1).pdf")
    assert clean_name == "Medical_Certificate__1_.pdf"
    assert ".." not in clean_name

    # 2. Valid PDF
    valid_pdf_content = b"%PDF-1.4 sample document content here"
    ok, err = validate_document_content(valid_pdf_content, "cert.pdf")
    assert ok is True
    assert err is None

    # 3. Spoofed PDF extension with text content
    fake_pdf = b"This is just a text file masquerading as a pdf."
    ok, err = validate_document_content(fake_pdf, "evil.pdf")
    assert ok is False
    assert "not a valid PDF document" in err

    # 4. Disallowed executable extension
    exe_content = b"MZ executable content"
    ok, err = validate_document_content(exe_content, "malware.exe")
    assert ok is False
    assert "Invalid file extension" in err

    # 5. Oversized file
    big_content = b"%PDF-" + b"0" * (6 * 1024 * 1024)
    ok, err = validate_document_content(big_content, "huge.pdf")
    assert ok is False
    assert "exceeds the 5MB maximum limit" in err


def test_sso_provider_boundary_and_exchange():
    """
    PROD-03: Verify provider-neutral SSO boundary and exchange behavior.
    """
    provider = MockSSOProvider(mock_email="faculty.test@gcoek.ac.in", mock_name="Dr. Test Faculty")

    auth_url = provider.get_authorization_url(
        redirect_uri="https://ams.gcoek.ac.in/auth/callback",
        state="xyz123randomstate"
    )
    assert "https://auth.gcoek.ac.in/oauth2/authorize?" in auth_url
    assert "state=xyz123randomstate" in auth_url

    # Successful code exchange
    user_info = provider.exchange_code_for_user_info("valid_auth_code_99", "https://ams.gcoek.ac.in/auth/callback")
    assert user_info.email == "faculty.test@gcoek.ac.in"
    assert user_info.full_name == "Dr. Test Faculty"
    assert user_info.role_hint == "FACULTY"

    # Invalid code
    with pytest.raises(ValueError, match="Invalid SSO authorization code"):
        provider.exchange_code_for_user_info("invalid_code", "https://ams.gcoek.ac.in/auth/callback")


def test_sms_provider_dlt_template_and_dispatch():
    """
    FEAT-SMS-01: Verify SMS provider boundary, template length, and phone formatting.
    """
    sms = MockSMSProvider()

    # Formatted template strictly <= 160 characters
    msg = format_statutory_75_sms_template(
        student_name="Rahul V. Sharma",
        subject_code="CS603",
        percentage=68.5,
        conducted=20
    )
    assert len(msg) <= 160, f"SMS length ({len(msg)}) exceeds 160 GSM character limit: {msg}"
    assert "Rahul V. Sharma" in msg
    assert "68.5%" in msg

    # Valid Indian mobile number
    res = sms.send_sms("9876543210", msg, template_id="DLT-GCOEK-ATT-01")
    assert res.success is True
    assert res.message_id.startswith("sms-mock-")
    assert len(sms.outbox) == 1

    # Invalid phone number
    res_bad = sms.send_sms("123", msg)
    assert res_bad.success is False
    assert "Invalid phone number format" in res_bad.error_message
