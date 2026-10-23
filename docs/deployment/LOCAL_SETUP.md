# Local Development Setup Guide

**System:** College Attendance Management System (AMS)
**Target OS:** Windows / Linux / macOS
**Runtimes:** Python 3.11+, Node.js 18+, npm 9+
**Status:** `Verified`

---

## 1. Prerequisites

Verify installed runtime versions in terminal / PowerShell:
```powershell
python --version   # Must be >= 3.11
node --version     # Must be >= 18.0.0
npm --version      # Must be >= 9.0.0
```

---

## 2. Backend Setup

1. **Navigate to backend and create virtual environment**:
   ```powershell
   cd backend
   python -m venv .venv
   .venv\Scripts\Activate.ps1   # On Linux/macOS: source .venv/bin/activate
   ```

2. **Install Python dependencies**:
   ```powershell
   python -m pip install --upgrade pip
   pip install -r requirements.txt
   ```

3. **Configure Environment Variables**:
   Copy `.env.example` from root to `backend/.env`:
   ```powershell
   Copy-Item ..\.env.example .env
   ```

4. **Protected Database Warning**:
   > [!WARNING]
   > Do **NOT** run `python manage.py migrate` or `python manage.py flush` against `backend/db.sqlite3`. This file is a protected baseline.
   > For local development with fresh data, configure a separate disposable database (e.g. `dev.sqlite3`) in your `.env`:
   > ```env
   > DATABASE_URL=sqlite:///dev.sqlite3
   > ```

5. **Start Django Development Server**:
   ```powershell
   python manage.py runserver 127.0.0.1:8000
   ```
   *Backend will be accessible at: `http://127.0.0.1:8000/api/v1/`*

---

## 3. Frontend Setup

1. **Open a new terminal and navigate to `frontend/`**:
   ```powershell
   cd frontend
   npm install
   ```

2. **Start Vite Development Server**:
   ```powershell
   npm run dev
   ```
   *Frontend will launch at: `http://localhost:5173/`*

3. **Sign In & Begin**:
   Navigate to `http://localhost:5173/#/login`.
