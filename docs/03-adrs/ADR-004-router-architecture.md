# ADR-004: Client-Side Routing Architecture (HashRouter vs. BrowserRouter)

## Status
**ACCEPTED_DESIGN_DECISION** (Retain `HashRouter` with verified Nginx `try_files` dual compatibility)

## Context
The College Attendance Management System (AMS) uses React Router v6 in `frontend/src/App.tsx`. 
During engineering audits (ARCH-02), modernization from `HashRouter` (`/#/faculty`) to HTML5 `BrowserRouter` (`/faculty`) was evaluated.

## Evaluation & Empirical Trade-Offs

### 1. Offline-First Resilience (Statutory Mandate)
- Faculty members take attendance in physical laboratories, server rooms, and basement workshop blocks where WiFi/cellular coverage is frequently absent.
- The system persists un-synced marks in local IndexedDB (`AMS_OFFLINE_DB`).
- Under `HashRouter`, browser tab reloads, bookmark access, and home-screen PWA launches operate entirely client-side without sending path requests to an origin server.
- Under `BrowserRouter`, if a faculty member reloads a tab or navigates directly to `/faculty/session/42` while disconnected, the browser immediately issues an HTTP GET to the origin. In the absence of an active ServiceWorker cache, this results in a browser offline error (`ERR_INTERNET_DISCONNECTED`), blocking attendance entry.

### 2. Reverse Proxy & Static Asset Compatibility
- Nginx staging configuration in `deploy/nginx/staging.conf` has been verified (`STG-NGINX-01`) with:
  ```nginx
  location / {
      try_files $uri $uri/ /index.html;
  }
  ```
- All automated Nginx proxy tests confirm that deep routes (`/faculty/mark-attendance`) successfully return `index.html`.
- Thus, the server infrastructure is completely prepared for HTML5 history routing without modification.

### 3. Institutional URL Aesthetics vs. Operational Reliability
- While `BrowserRouter` produces cleaner aesthetic URLs (omitting the `#` hash fragment), institutional statutory systems prioritize data retention and zero disruption over URL vanity.

## Decision
1. Retain `HashRouter` as the primary client router to guarantee bulletproof offline reload survivability across all network conditions.
2. Maintain Nginx `try_files $uri $uri/ /index.html;` fallback in staging and production reverse proxy configurations so future migration to `BrowserRouter` requires only changing the React Router wrapper component without infrastructure changes.

## Verification
- Verified in `scripts/maintenance/verify_staging_nginx.py` (Test 3: SPA Deep Route Fallback passes).
- Verified in Playwright browser acceptance test suite (all 10 browser acceptance tests pass).
