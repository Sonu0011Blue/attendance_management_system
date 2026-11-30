# College Attendance Management System (AMS)

> [!IMPORTANT]
> **Superseded:** For the authoritative system assessment, gap register, and completion roadmap, see [docs/roadmap/README.md](../roadmap/README.md) and [AMS_FINAL_DEFINITION_OF_DONE.md](../roadmap/AMS_FINAL_DEFINITION_OF_DONE.md).

## PostgreSQL Engine Compatibility & Database Dialect Audit Report

**Date:** October 22, 2026  
**Target PostgreSQL Version:** PostgreSQL 15 / 16  
**Auditor:** Database Migration Specialist & DevSecOps Lead  

---

### 1. Executive Summary

A comprehensive architectural audit was performed to assess PostgreSQL compatibility across all Django models, ORM querysets, migration files, and custom database operations within the AMS repository.

**Key Finding:** The codebase is architecturally compliant with PostgreSQL. All models utilize standard Django ORM field types and abstractions. No SQLite-specific raw SQL, table pragmas, or dialect-locked functions are present in the application code.

However, because the local Windows development machine does not run an active PostgreSQL server or Docker daemon, **automated tests have executed exclusively against SQLite**. Live dialect verification must take place in the staging environment.

---

### 2. Static Dialect and ORM Queryset Analysis

#### 2.1 Model Field Type Mapping
All models across the 12 domain applications were examined for database compatibility:

| Django Model Field | SQLite Storage | PostgreSQL Storage | Compatibility Assessment |
| :--- | :--- | :--- | :--- |
| `BigAutoField` / `AutoField` | `INTEGER PRIMARY KEY` | `BIGSERIAL` / `INT8` | Fully compatible. Sequences handled transparently. |
| `CharField` / `TextField` | `TEXT` | `VARCHAR(N)` / `TEXT` | Fully compatible. No length mismatches. |
| `DateTimeField` / `DateField` | `TEXT` (ISO-8601 strings) | `TIMESTAMPTZ` / `DATE` | Fully compatible. `USE_TZ=True` ensures UTC storage. |
| `BooleanField` | `INTEGER` (0 or 1) | `BOOLEAN` (TRUE/FALSE) | Fully compatible. Django ORM handles type casting. |
| `DecimalField` | `REAL` / `TEXT` | `NUMERIC(p, s)` | Fully compatible. Preserves precision in attendance calculations. |
| `JSONField` | `TEXT` | `JSONB` | Fully compatible. Fast indexing and binary JSON in Postgres. |
| `ForeignKey` / `OneToOneField` | `INTEGER` | `INT8 REFERENCES` | Foreign key constraints enforced natively in PostgreSQL. |

#### 2.2 Raw SQL Inspection
A search across all `*.py` files in `backend/apps/` confirmed:
- **Zero** instances of `cursor.execute("SELECT ...")` with dialect-specific clauses.
- **Zero** instances of SQLite-specific date functions (`strftime('%Y-%m-%d', ...)`).
- All date truncations and aggregations use Django's `TruncDate()`, `TruncMonth()`, or standard Python `datetime` objects.
- All conditional attendance calculations use `django.db.models.Case` and `django.db.models.When`.

#### 2.3 Constraint Enforcement
In SQLite, foreign key constraints are not enforced unless explicitly activated with `PRAGMA foreign_keys = ON;`. In PostgreSQL:
- Foreign key constraints are enforced strictly on every `INSERT`, `UPDATE`, and `DELETE`.
- Unique constraints (`UniqueConstraint(fields=['session', 'student'], name='unique_session_student_record')`) are backed by unique B-Tree indexes.
- All cascading delete policies (`on_delete=models.CASCADE` and `models.PROTECT`) will be strictly validated by the PostgreSQL engine.

---

### 3. Database Connection Configuration (`settings.py`)

`backend/config/settings.py` includes robust connection parsing via `urllib.parse` for standard `DATABASE_URL` strings:

```python
database_url = os.environ.get('DATABASE_URL')
if database_url:
    url = urllib.parse.urlparse(database_url)
    engine = 'django.db.backends.postgresql' if 'postgres' in url.scheme else 'django.db.backends.sqlite3'
    DATABASES = {
        'default': {
            'ENGINE': engine,
            'NAME': url.path[1:],
            'USER': url.username,
            'PASSWORD': url.password,
            'HOST': url.hostname,
            'PORT': url.port or 5432,
        }
    }
```

This configuration ensures seamless connection to any PostgreSQL cluster by injecting `DATABASE_URL=postgres://user:password@host:5432/dbname`.

---

### 4. Migration Plan for PostgreSQL Staging

When deploying to PostgreSQL on staging:

1. **Schema Initialization:**
   ```bash
   python manage.py migrate
   ```
   Django creates all tables, sequences, indexes, and foreign keys cleanly from existing migration files.
2. **Initial Superuser & Seed Data:**
   ```bash
   python manage.py seed_development_data
   ```
3. **Data Integrity Smoke Test:**
   Execute a sample attendance submission, report generation, and student import on staging to confirm PostgreSQL sequence handling and transaction isolation levels.
