# Configuration Reference Specification

**System:** College Attendance Management System (AMS)
**Configuration Source:** Environment variables (`.env`) loaded by `backend/config/settings.py`
**Status:** `Verified`

---

## 1. Environment Variables Reference

| Variable Name | Required | Default Value | Description |
|---|---|---|---|
| `DJANGO_SECRET_KEY` | Yes (in Prod) | `django-insecure-dev-key...` | Cryptographic signing key for sessions and tokens. |
| `DEBUG` | No | `False` | Enables debug traceback and browsable API when `True`. Set `False` in staging/production. |
| `ALLOWED_HOSTS` | Yes (in Prod) | `127.0.0.1,localhost` | Comma-separated list of allowed host header domains. |
| `DATABASE_URL` | No | `sqlite:///db.sqlite3` | Database connection string (e.g., `postgresql://user:pass@host:5432/ams`). |
| `DB_CONN_MAX_AGE` | No | `600` | Connection persistence in seconds for PostgreSQL connection pool. |
| `EMAIL_BACKEND` | No | `django.core.mail.backends.smtp.EmailBackend` | Django email delivery backend. In tests: `locmem`. |
| `RESEND_API_KEY` | No | None | API key for Resend SMTP service. |
| `AUTH_COOKIE_SECURE`| No | `True` (when `DEBUG=False`) | Enforces `Secure` flag on `ams_token` cookie over HTTPS. |
| `CORS_ALLOWED_ORIGINS`| No | `http://localhost:5173` | Comma-separated list of allowed cross-origin web origins. |
