# PHP backend

A PHP 8.3 implementation of the attendance workflow. It uses the same database, tokens, passwords, authenticator secrets and JSON contract as the Django backend, so the React frontend works with either.

It has no Composer dependencies. Django still owns the schema: run its migrations, not anything here.

## What it covers

| Area | Endpoints |
|---|---|
| Sign-in | `auth/otp/request`, `auth/otp/verify`, `auth/authenticator/start`, `auth/mfa/verify`, `auth/me`, `auth/logout`, `auth/logout-all` |
| Attendance | `attendance/sessions/{id}/roster`, `submit`, `initialize`, `reconcile`; `attendance/students/{id}/metrics`; `sync/attendance` |
| Lists (GET) | `timetable/sessions`, `timetable/sessions/{id}`, `timetable/slots`, `students/records`, `rooms/rooms`, `academics/*` |
| Other | `institutions/public/current`, `notifications` (list, read, read-all), `health` |

## What it does not cover

Reports and exports, corrections, escalations, imports, user and profile management, authenticator enrolment and recovery, timetable planning, backups and all other writes. These return `501 NOT_IMPLEMENTED`, so **this is not a full replacement for Django**. Run them side by side:

```
docker compose -f docker-compose.staging.yml -f docker-compose.php.yml up -d --build
```

nginx then sends PHP the endpoints above and Django everything else. Notifications stay on Django, because Django generates them when the list is read.

## Differences to know about

- Django caches attendance percentages for up to 5 minutes. After PHP saves marks, Django's reports can lag by that long. PHP never caches them.
- Django's general request throttling is not reproduced. Login limits are.
- PHP accepts only `LOGIN` codes at `auth/otp/verify`.
- A user with no institution sees no data.

## Configuration

Variable names match Django's. When `DEBUG` is off, `DATABASE_URL` (PostgreSQL), `MFA_ENCRYPTION_KEY` and `EMAIL_PROVIDER=smtp` are required and the service refuses requests without them. In development use `DEBUG=True`, `SECRET_KEY` and `SQLITE_PATH`. It refuses to open the protected `db.sqlite3`.

## Tests

`tests/parity.py` runs both backends on copies of the seeded development database and compares status codes, JSON bodies and the rows each one wrote, then runs PHP-only security checks.

```
docker build -t ams-php backend-php
cd backend
venv/Scripts/python.exe ../backend-php/tests/parity.py
```
