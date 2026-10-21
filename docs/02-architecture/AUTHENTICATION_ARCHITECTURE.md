# Authentication & RBAC Architecture

**Document ID:** ARCH-AUTH-001  
**Project:** College Attendance Management System  
**Date:** October 2026  
**Pattern:** Email OTP behind Provider Abstraction  

---

## 1. Zero Passwords Rationale

Traditional password authentication creates significant operational and security overhead in educational institutions:
- Forgotten passwords requiring frequent administrative intervention.
- Weak or shared passwords across faculty members.
- Phishing and credential stuffing risks.

To achieve immediate production security with zero user friction, the system implements **Email OTP (One-Time Password) Authentication** transmitted directly to verified institutional email addresses.

---

## 2. OTP Security Controls

```text
User Enters Institutional Email
           │
           ▼
[Check Rate Limits: Max 3 requests / 15 mins per IP & Email]
           │
           ▼
[Generate Cryptographically Secure 6-Digit Code (secrets.choice)]
           │
           ▼
[Store SHA-256 Salted Hash in DB (Never Plaintext OTP)]
  - expires_at = now() + 10 minutes
  - attempts_remaining = 3
  - is_used = False
           │
           ▼
[Transmit OTP via Configured Email Provider (College SMTP / Console)]
           │
           ▼
User Enters 6-Digit Code
           │
           ▼
[Validate OTP Hash & Expiry & Attempts]
           ├── Valid -> Mark is_used=True, Issue Session Bearer Token, Return User Role.
           └── Invalid -> Decrement attempts_remaining. If 0, immediately invalidate.
```

---

## 3. Extensible Provider Abstraction

Authentication logic is encapsulated behind an abstract `BaseAuthProvider`:
```python
class BaseAuthProvider(ABC):
    @abstractmethod
    def initiate_login(self, identifier: str) -> dict: ...

    @abstractmethod
    def verify_login(self, identifier: str, challenge_token: str) -> UserSession: ...
```

This guarantees that when the college later introduces **Google Workspace SSO**, **Microsoft 365 OIDC**, or **Campus LDAP**, an adapter implementation can be plugged into Django settings without modifying any domain models or API endpoints.

---

## 4. Server-Side Role-Based Access Control (RBAC)

Three initial roles exist:
1. `ADMIN` — Full system administration, academic master catalogs, user role management.
2. `HOD` — Department oversight, schedule override, older correction approvals, departmental reports.
3. `FACULTY` — View personal schedule, take attendance, 24h corrections, view assigned classes.

### Permission Invariants:
- All API views enforce `IsAuthenticated` by default.
- Role permissions are verified through explicit DRF permission classes (`IsAdminUserRole`, `IsHODUserRole`, `IsFacultyUserRole`, `IsAssignedFacultyOrHOD`).
- Object-level permissions verify that faculty can only view and modify sessions to which they are formally allocated.

---

## 5. Token Storage, Threat Model & HttpOnly Cookies Roadmap

### 5.1 Current Architecture: Bearer Token in LocalStorage
In the current decoupled frontend-backend setup (Vite on `:5173`, Django on `:8000`), the client receives an authentication token upon successful OTP verification and persists it in browser `localStorage` (`ams.auth.token` / `ams.auth.user`):
- **Authorization Header**: Requests transmit `Authorization: Bearer <token>`.
- **Offline / Disconnect Persistence**: Persisting client credentials allows offline timetable inspection and indexed queuing of locally marked attendance.
- **Server Revocation**: Calling `POST /api/v1/auth/logout/` deletes the token from Django's backend `authtoken_token` table, preventing reuse even if retained on the client.

### 5.2 XSS Threat Analysis & Defenses
- **Risk**: Storing authorization tokens in `localStorage` exposes them to script access if an attacker executes arbitrary JavaScript via a Cross-Site Scripting (XSS) vulnerability.
- **Present Defenses**:
  1. **Strict Contextual Escaping**: React JSX automatically escapes all interpolated expressions, neutralizing standard reflected/stored XSS vectors.
  2. **Zero `dangerouslySetInnerHTML`**: No unvalidated raw HTML rendering exists anywhere in the frontend codebase.
  3. **Backend Serializer Sanitization**: Django REST Framework serializers enforce strict typing, regex validation, and length constraints on all input fields.
  4. **HTTP Security Headers**: Backend settings enforce `SECURE_CONTENT_TYPE_NOSNIFF = True` and `X_FRAME_OPTIONS = 'DENY'` to thwart MIME-sniffing and clickjacking.

### 5.3 Roadmap: Transition to Secure `HttpOnly` Cookies
For high-assurance institutional deployment behind an Nginx reverse proxy (where frontend and API are served from the same domain or subdomain e.g., `attendance.college.edu` and `attendance.college.edu/api/`), the architecture will migrate from `localStorage` to **Secure `HttpOnly` Cookies**:
1. **Cookie Configuration**:
   - `HttpOnly = True` — Prevents all JavaScript read/write access, eliminating token exfiltration via XSS.
   - `Secure = True` — Ensures transmission strictly over TLS/HTTPS.
   - `SameSite = 'Lax'` — Protects against Cross-Site Request Forgery (CSRF) on cross-origin requests.
2. **CSRF Token Handling**: Django's standard double-submit CSRF cookie pattern (`csrftoken` + `X-CSRFToken` request header) will be enforced for all state-mutating requests (`POST`, `PUT`, `PATCH`, `DELETE`).
3. **Offline Mode Compatibility**: User profile metadata (name, role, department) may remain cached in `localStorage` for offline display, while the authoritative authentication credential remains isolated inside the `HttpOnly` cookie jar.
