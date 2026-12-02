# Test Quarantine Register (R0.4 / Phase 4)

All previously quarantined browser tests have been fixed, unquarantined, and verified passing in CI and locally:

- `test_browser_otp_login_and_role_navigation` (`backend/tests/test_browser_acceptance.py`) — **Active & Passing** (updated `"Send email code"` selector and `/auth/me/` mock).
- `test_e2e_authentication_flow_and_viewports` (`backend/tests/test_playwright_e2e_verification.py`) — **Active & Passing**.
- `test_e2e_faculty_workflows_and_modals` (`backend/tests/test_playwright_e2e_verification.py`) — **Active & Passing**.
- `test_e2e_hod_workflows_and_modals` (`backend/tests/test_playwright_e2e_verification.py`) — **Active & Passing**.
- `test_e2e_admin_workflows_and_modals` (`backend/tests/test_playwright_e2e_verification.py`) — **Active & Passing**.
- `test_real_browser_to_django_live_workflow` (`backend/tests/test_live_browser_integration.py`) — **Active & Passing** (`409` on finalized session).

No non-strict `@pytest.mark.xfail` markers remain in the test suite.
