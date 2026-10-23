# API Authentication Specification

**System:** College Attendance Management System (AMS)
**Authentication Standard:** Passwordless Email One-Time Password (OTP) & DRF Bearer Tokens / Cookies
**Version:** 1.0.0
**Status:** `Verified`

---

## 1. Authentication Mechanisms

The system supports two complementary authentication channels:

1. **Browser SPA Clients**: Authenticates via `HttpOnly`, `SameSite=Lax`, `Secure` session cookie named `ams_token`. Set automatically upon OTP verification; automatically included in subsequent `credentials: 'include'` fetch calls.
2. **Programmatic / Test Clients**: Authenticates via HTTP Authorization header:
   ```http
   Authorization: Bearer <64_character_hex_token>
   ```

---

## 2. Authentication Flowchart

```mermaid
sequenceDiagram
    autonumber
    actor User as Academic User
    participant Client as Client Application
    participant Auth as Auth View (/api/v1/auth/)
    participant SMTP as Email Gateway
    participant DB as SQLite / PostgreSQL

    User->>Client: Enters user@gcoek.ac.in
    Client->>Auth: POST /api/v1/auth/otp/request/ { email }
    Auth->>DB: Check User exists & is_active=True
    Auth->>Auth: Generate 6-digit cryptographically secure OTP
    Auth->>DB: Save EmailOTP (hash, salt, expires_at = now + 5 min)
    Auth->>SMTP: Dispatch OTP Email
    Auth-->>Client: 200 OK { success: true }

    User->>Client: Enters 6 digits
    Client->>Auth: POST /api/v1/auth/otp/verify/ { email, otp }
    Auth->>DB: Verify OTP hash, check attempt count <= 5
    Auth->>DB: Invalidate OTP (is_used=True)
    Auth->>DB: Issue UserToken
    Auth-->>Client: 200 OK + Set-Cookie: ams_token + JSON { token, user }
```

---

## 3. Rate Limiting & Lockout Safeguards

- **Request Rate Limit**: Maximum 3 OTP requests per email identifier within a 15-minute rolling window (`EmailOTP.check_and_record`).
- **Verification Lockout**: Maximum 5 consecutive failed verification attempts. Upon 5 failures, the challenge is invalidated, requiring a fresh OTP request.
