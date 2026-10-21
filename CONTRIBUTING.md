# Contributing to College Attendance Management System

Thank you for contributing to the College Attendance Management System (AMS). This project maintains strict engineering standards to ensure high reliability, security, and statutory compliance.

---

## 1. Development Principles

1. **Understand Requirements First:** Read the [Requirements Baseline](docs/01-requirements/REQUIREMENTS_BASELINE.md) and [System Architecture](docs/02-architecture/SYSTEM_ARCHITECTURE.md) before implementing changes.
2. **Server-Authoritative Core:** Never relocate business logic or calculations to the frontend client.
3. **Preserve Git History:** Do not rewrite git history or make destructive force pushes.
4. **No Secrets in Git:** Check all files before staging to ensure no passwords, keys, or credentials are committed.

---

## 2. Engineering Workflow

Follow this step-by-step workflow for all modifications:

```
Understand requirements & constraints
                 ↓
Review architecture and decisions (ADRs)
                 ↓
Inspect database models & API contracts
                 ↓
Implement a focused change
                 ↓
Create or update automated pytest tests
                 ↓
Run migrations and Django system checks
                 ↓
Run full automated test suite (pytest)
                 ↓
Review and update documentation links
                 ↓
Commit and open a pull request
```

---

## 3. Pre-Commit Checklist

Before opening a pull request, run the following verification commands:

```bash
# 1. Django system checks
python manage.py check

# 2. Database migrations check
python manage.py makemigrations --check --dry-run

# 3. Full automated test suite
pytest

# 4. OpenAPI schema validation
python manage.py spectacular --validate
```

All 4 checks must pass cleanly.

---

## 4. Coding & Architecture Guides

- [Development Setup Guide](docs/05-development/DEVELOPMENT_SETUP.md)
- [Coding Standards](docs/05-development/CODING_STANDARDS.md)
- [Test Strategy](docs/06-testing/TEST_STRATEGY.md)
- [Database Design](docs/03-database/DATABASE_DESIGN.md)
- [API Contracts](docs/04-api/API_CONTRACTS.md)
- [Ambiguity Register](docs/01-requirements/AMBIGUITY_REGISTER.md)
