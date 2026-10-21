# Local Development Setup Guide

**Document ID:** DEV-SETUP-001
**Project:** College Attendance Management System
**Date:** October 2026

---

## 1. Prerequisites

Ensure the following runtimes are installed on your workstation:

- **Python 3.11+** or **3.12+**
- **Node.js 18+** or **20+** and **npm 9+**
- **Git**
- *(Optional for dev, mandatory for prod)* **PostgreSQL 15+** (SQLite is used by default in dev/test)

---

## 2. Backend Setup (Django & DRF)

### 2.1 Virtual Environment & Dependencies
```bash
# Clone the repository (if not already done)
git clone <repo-url>
cd attendance-management-system

# Create and activate Python virtual environment
python -m venv venv

# On Linux / macOS:
source venv/bin/activate
# On Windows (PowerShell):
.\venv\Scripts\Activate.ps1
# On Windows (Command Prompt):
.\venv\Scripts\activate.bat

# Install backend dependencies
pip install -r requirements.txt
```

### 2.2 Environment Configuration
Copy the template configuration file:
```bash
cp .env.example .env
```
Default values in `.env.example` run SQLite in development mode (`DEBUG=True`). No database server configuration is required for initial local development.

### 2.3 Database Migrations & Seed Data
```bash
# Apply database schema migrations
python manage.py migrate

# Seed sample institutional development data (departments, courses, faculty, students, timetable)
python manage.py seed_development_data
```

### 2.4 Run Development Server
```bash
python manage.py runserver
```
The backend API is now accessible at:
- **API Base:** `http://localhost:8000/api/v1/`
- **Swagger Documentation:** `http://localhost:8000/api/v1/docs/`
- **OpenAPI Schema:** `http://localhost:8000/api/v1/schema/`
- **Django Admin:** `http://localhost:8000/admin/`

---

## 3. Frontend Setup (React & Vite)

### 3.1 Installation
In a separate terminal window:
```bash
cd frontend

# Install Node dependencies
npm install
```

### 3.2 Run Vite Development Server
```bash
npm run dev
```
The client application will start at `http://localhost:5173/`.

### 3.3 Prototype Roles & Previews
- The current prototype includes a persistent preview switcher at the top of the interface allowing instant switching between:
  - **Faculty:** Roster marking, timetable, corrections
  - **HOD:** Department oversight, correction approvals, reports
  - **Admin:** Student roster management, timetable scheduling, audit logs

---

## 4. Running Automated Tests

```bash
# Execute full backend test suite (from repository root)
pytest

# Run tests with short traceback
pytest --tb=short

# Run Django system sanity checks
python manage.py check
```

---

## 5. Development Directory Reference

- `backend/apps/`: Django domain modules (academics, accounts, attendance, etc.)
- `backend/tests/`: Automated pytest test cases
- `frontend/src/`: React TypeScript source code
- `frontend/src/store/AppStore.tsx`: Client state management and DRF endpoint mapping
- `docs/`: Comprehensive project documentation and architecture specifications
