# Quarantined Tests (`xfail(strict=True)`)

Last updated: 2026-11-30 (Phase R0.5)

No test may be silently skipped. Quarantined tests are marked `pytest.mark.xfail(strict=True)` with a tracked Gap ID and target phase.

| Test | File | Reason / Gap | Target Phase |
|---|---|---|---|
| `test_browser_otp_login_and_role_navigation` | `backend/tests/test_browser_acceptance.py` | Stale login button selector (`Send code`) after login UI update (GAP-QA-02) | R10 / R12.1 |
| `test_browser_large_roster_virtualization_and_state_preservation` | `backend/tests/test_browser_acceptance.py` | Roster virtualization was removed from `TakeAttendance` (GAP-FE-02) | R10.2 |
| `test_browser_roster_virtualization_500_students_stress_and_state_fidelity` | `backend/tests/test_browser_acceptance.py` | Roster virtualization was removed from `TakeAttendance` (GAP-FE-02) | R10.2 |
| `test_e2e_authentication_flow_and_viewports` | `backend/tests/test_playwright_e2e_verification.py` | Stale Playwright E2E selector/flow after frontend updates (GAP-QA-02) | R10 / R12.1 |
| `test_e2e_faculty_workflows_and_modals` | `backend/tests/test_playwright_e2e_verification.py` | Stale Playwright E2E selector/flow after frontend updates (GAP-QA-02) | R10 / R12.1 |
| `test_e2e_admin_workflows_and_modals` | `backend/tests/test_playwright_e2e_verification.py` | Stale Playwright E2E selector/flow after frontend updates (GAP-QA-02) | R10 / R12.1 |
