# Operations Troubleshooting Guide

**System:** College Attendance Management System (AMS)
**Status:** `Verified`

---

## 1. Common Issues & Resolving Steps

### 1.1 Port 8000 or Port 5173 Already in Use
- **Symptom**: `Error: listen EADDRINUSE: address already in use 127.0.0.1:8000`.
- **Resolution**:
  ```powershell
  # Find process holding port 8000
  netstat -ano | findstr :8000
  # Terminate process by PID
  taskkill /PID <PID> /F
  ```

### 1.2 SQLite Table Lock Contention
- **Symptom**: `OperationalError: database table is locked`.
- **Resolution**:
  Verify `DATABASES['default']['OPTIONS']['timeout'] = 30` is set in `backend/config/settings.py`. Under SQLite, avoid running concurrent long-running external write scripts while tests are active.

### 1.3 CORS or Missing Authentication Cookie on API Calls
- **Symptom**: HTTP 401 Unauthorized on subsequent requests after successful login.
- **Resolution**:
  Verify `credentials: 'include'` is set on frontend fetch calls in `frontend/src/lib/api.ts`. In local development, verify `CORS_ALLOWED_ORIGINS` includes `http://localhost:5173`.

### 1.4 Staging Domain Unreachable
- **Symptom**: `ping ams-staging.gcoek.ac.in` returns host not found.
- **Resolution**:
  This is an expected external blocker (`INFRA-E2E-001`). Contact GCOE Kolhapur IT Cell to delegate the DNS A-record.
