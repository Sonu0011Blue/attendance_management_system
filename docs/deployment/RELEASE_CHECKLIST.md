# Production Release Checklist

**System:** College Attendance Management System (AMS)
**Status:** `Active Enforced Release Gate`

---

## 1. Pre-Deployment Verification
- [x] All 236 backend pytest tests pass cleanly without errors.
- [x] All 34 frontend Vitest tests pass cleanly.
- [x] All 5 Playwright E2E browser tests pass across Desktop, Tablet, and Mobile.
- [x] Production build passes (`tsc --noEmit && vite build`).
- [x] `backend/db.sqlite3` retains SHA-256 `2F5E417DB92A408412F1B08652501DDA2FE19D191A7B694B67228D5065802293` (688,128 bytes).
- [x] `python scripts/codebase/cli.py validate` returns `READY`.
- [x] Working tree is clean of hardcoded API keys and secrets.

---

## 2. Campus Infrastructure Pre-Requisites (Pending)
- [ ] College IT network team assigns DNS A-record for `ams-staging.gcoek.ac.in`.
- [ ] Firewall port 80 (HTTP) and port 443 (HTTPS) opened on host server.
- [ ] SMTP relay credentials provisioned for outbound email OTPs.
