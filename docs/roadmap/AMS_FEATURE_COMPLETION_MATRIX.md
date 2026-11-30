# AMS — Feature Completion Matrix

Assessment date: 2026-11-30 · Baseline: `main` @ `860a6d7`

## Status legend

| Code | Meaning |
|---|---|
| **CV** | COMPLETE AND VERIFIED — implemented, integrated, permissions correct, executed tests pass |
| **IV** | IMPLEMENTED BUT NOT FULLY VERIFIED — works in code; verification incomplete (e.g. SQLite only, no E2E, no negative tests) |
| **PI** | PARTIALLY IMPLEMENTED — some required behaviour missing or defective |
| **NI-INT** | IMPLEMENTED BUT NOT INTEGRATED — backend or frontend exists without the other side |
| **MOCK** | PLACEHOLDER / MOCK / DEMONSTRATION ONLY |
| **NI** | NOT IMPLEMENTED |
| **EXT** | BLOCKED BY EXTERNAL DEPENDENCY |
| **DEC** | REQUIRES INSTITUTIONAL DECISION |
| **DEF** | Implemented but **defective** (confirmed defect; maps to a P0/P1 gap) |

"Tests executed" refers to this audit's run: backend 431 passed / 12 failed, frontend 124/124 passed. "Probe" refers to the throwaway authorization probes P02–P10 described in the [Assessment](AMS_COMPLETE_SYSTEM_ASSESSMENT.md#21-executed-verification-this-audit).

No feature is classified **CV** if its authorization is defective, if it has only been verified on SQLite while its correctness depends on database concurrency semantics, or if its end-to-end browser test is stale.

---

## 1. Authentication & account security

| Feature | Backend evidence | Frontend evidence | Tests | Status | Notes / gaps |
|---|---|---|---|---|---|
| Email OTP request/verify | `accounts/views.py:56-138`, `accounts/models.py:EmailOTP` (SHA-256 salted, 10 min, 3 attempts) | `pages/auth/Login.tsx` | `test_auth.py` pass | **IV** | Verify is a read-modify-write without a row lock (two concurrent correct submissions can both succeed); policy differs from documentation (RC-02) |
| OTP rate limiting | `OTPRateLimit.check_and_record` (3 per 15 min), Nginx `ams_otp_limit` | — | pass | **IV** | Count-then-insert race; DB-backed limiter not verified on PostgreSQL |
| Password + authenticator TOTP login path | `AuthenticatorLoginStartView`, `MFALoginVerifyView` | Login tab | `test_mfa.py` pass | **IV** | Separate path as intended; password-first factor requires an admin-set password (account provisioning flow undefined) |
| First-time MFA enrollment / QR | `MFAEnrollStart/Confirm`, encrypted pending secret | `MfaSettingsModal.tsx` | `mfa.test.tsx`, `test_mfa.py` pass | **IV** | Key management for `MFA_ENCRYPTION_KEY` (rotation, backup) undocumented → GAP-AUTH-03 |
| Recovery codes, single-use | `MFARecoveryCode.verify_and_consume` (conditional UPDATE) | Profile & Security | pass | **IV** | Good design; untested on PostgreSQL |
| TOTP replay prevention | `UserMFA.last_used_timestamp` | — | pass | **IV** | — |
| MFA lockout | `record_failure` (5 attempts → 15 min) | — | pass | **IV** | — |
| Offline-capable authenticator codes | Standard RFC 6238; server verifies | — | pass | **IV** | Clock-skew window should be documented and tested |
| Dev MFA code endpoint | `MFADevCodeView` gated by `DEV_MFA_TESTING` and `DEBUG` | — | pass | **IV** | Production guard present in settings |
| Session lifecycle / token | `UserToken` (raw 64-hex key **as primary key**, 30 days), HttpOnly cookie + Bearer | `lib/api.ts` | pass | **DEF** | Tokens stored in plaintext; token also returned in the JSON body; no idle timeout, no "sign out all sessions"; `clean_expired_tokens` must be scheduled → GAP-AUTH-01 |
| Logout / revocation | `LogoutView` | Shell menu | pass | **IV** | — |
| Account deactivation | `is_active` checked in auth | User management | partial | **IV** | Deactivation does not revoke existing tokens immediately (checked per request — acceptable) |
| Admin account management | `UserViewSet` (IsAdminRole) | `UserRoleManagement.tsx` | pass | **DEF** | Probe P04: Admin can grant `PLATFORM_ADMIN`; queryset unscoped by institution; new users created with `institution=None`; no audit of role changes → GAP-SEC-01 |
| Password change via OTP | `PasswordChange*` views | Profile & Security | pass | **IV** | — |

## 2. Roles, RBAC and tenant isolation

| Feature | Evidence | Status | Notes |
|---|---|---|---|
| Role model (6 roles) | `accounts/models.py:User.ROLE_CHOICES` | **IV** | Faculty Adviser is not a role or an explicit assignment → GAP-ACA-02 |
| Faculty restricted to assigned sessions | Inline checks in attendance/sync/timetable views | **IV** | Correct for FACULTY only |
| Non-faculty write scope | Same views | **DEF** | Every non-faculty role is unrestricted on attendance writes (probe P02) → GAP-SEC-02 |
| HOD department isolation (reads) | Students, corrections list, proposals, reports | **PI** | Audit log (probe P07), faculty assignments and academic master-data writes are not department-scoped → GAP-SEC-07, GAP-SEC-10 |
| Principal institution-wide visibility | Executive reports, defaulters | **IV** | — |
| Institute Office operations | Rooms, space allocation, register, follow-up | **IV** | Office can write attendance for any session (falls under GAP-SEC-02) |
| Tenant isolation | `TenantContextMiddleware`, per-view checks | **DEF** | Fail-open when `institution_id` is null; `check_and_get_division_for_user` has no institution check for non-faculty roles → GAP-SEC-09 |
| Central permission layer | `common/permissions.py` (role-only classes) | **PI** | No object-level policy module; checks duplicated inline → GAP-SEC-12 |

## 3. Academic structure & master data

| Feature | Evidence | Status | Notes |
|---|---|---|---|
| Departments, programs, AY, semesters, divisions, subjects CRUD | `academics/views.py` | **DEF** | HOD can write any department's programs, semesters, divisions and subjects (no department scoping); `Cache-Control: public, max-age=3600` on authenticated responses → GAP-SEC-10 |
| Department create restricted | `DepartmentViewSet.get_permissions` | **CV** (probe P01 refuted the suspected defect) | — |
| Faculty assignments | `faculty/views.py` | **DEF** | HOD can create assignments in any department; reads unscoped for non-faculty |
| Academic year rollover | `academics/management/commands/rollover_academic_year.py`, `test_academics_rollover.py` | **IV** | Not exercised against realistic data or PostgreSQL |
| Institution settings / branding / threshold | `institutions` app, `InstitutionSettings.tsx` | **IV** | Threshold configurable server-side; frontend chart hard-codes 75 → GAP-FE-02 |
| Platform onboarding (multi-institution) | `PlatformDashboard.tsx`, `InstitutionOnboardingModal.tsx` | **DEC** | Out of charter scope → INST-02 |

## 4. Student Information & Attendance History

| Feature | Evidence | Status | Notes |
|---|---|---|---|
| Student master record (PRN, roll, contacts, parent) | `students/models.py` | **IV** | `parent_email` has no verification flag or provenance → GAP-NOT-02 |
| Enrollment history (DivisionEnrollment) | `students/models.py`, `enroll_student_in_division` | **IV** | History exists; the calculation uses it only when enrollment rows exist |
| Student directory with filters | `StudentViewSet`, `StudentDirectory.tsx`, `Students.tsx` | **IV** | Role scoping present; no institution filter for users without an institution |
| Student profile & timeline | `StudentProfileView`, `StudentTimelineView`, `history_services.py`, `StudentProfile.tsx` | **PI** | Subject-wise percentages use the record-count denominator, which disagrees with the engine (GAP-ATT-01) |
| Semester / academic-year history | `history_services.py` | **IV** | Not verified across a real rollover |
| Correction & communication history on profile | Profile service | **IV** | — |
| Student export | `StudentExportView` | **IV** | — |
| CSV/XLSX import with preview, dry-run, atomic commit | `students/services.py`, `operations/services/importer.py`, `DataUploadCentre.tsx` | **PI** | Upsert forces `status='ACTIVE'` and changes division silently; subject import falls back to the first department → GAP-STU-01 |
| Duplicate detection & error reports | `operations/services/validation.py`, `docs/demo-data/*` | **IV** | — |

## 5. Attendance lifecycle

| Feature | Evidence | Status | Notes |
|---|---|---|---|
| Session generation from slots | `generate_semester_sessions` command | **IV** | Not reconciled when the timetable is republished → GAP-TT-01 |
| Roster generation (division / lab batch) | `SessionRosterView` | **IV** | — |
| Default-present / default-absent / unmarked policy | `initialize_session_attendance`, Institution `default_attendance_status` | **IV** | — |
| Mark all present / absent, invert | `MarkAttendance.tsx` | **IV** | `attendance_present_by_default.test.tsx` pass; browser tests stale |
| Draft save | `record_roster_attendance(finalize=False)` | **IV** | — |
| IndexedDB draft preservation | `lib/offlineStorage.ts` | **IV** | jsdom cannot run IndexedDB; real-browser tests are stale → GAP-QA-02 |
| Finalize with conservative unmarked rule | `attendance/services.py:125-138` | **IV** | — |
| Duplicate submission prevention | Unique `(session, student)`, reconcile endpoint, sync idempotency | **IV** | No row lock on the session state; concurrent submits race → GAP-ATT-02 |
| Post-finalization lock | Only enforced for FACULTY | **DEF** | Probe P02 → GAP-SEC-02 |
| Per-record audit of marks | Only session-level totals; `old_values` hard-coded `{'status':'DRAFT'}` | **DEF** | GAP-AUD-01 |
| Unknown-outcome reconciliation | `SessionReconcileView`, `attendanceApi.reconcileSession` | **IV** | — |
| Large-roster virtualization (FE-01) | — | **NI** (regressed) | `@tanstack/react-virtual` no longer used; browser tests fail (200 / 500 rows mounted) → GAP-FE-01 |
| Late / OD / medical statuses | — | **DEC** | AMB-09, OQ-ACAD-01 |
| Lecture cancellation / reschedule | `LectureSessionViewSet` actions | **IV** | — |

## 6. Attendance calculation & thresholds

| Feature | Evidence | Status | Notes |
|---|---|---|---|
| Authoritative calculation engine | `calculate_student_attendance` | **IV** | Zero-session → 100%; includes historical divisions; theory/lab split |
| Configurable threshold | Institution field + settings fallback | **PI** | Backend yes; frontend constant 75 |
| Consistency across dashboards, reports and profiles | — | **DEF** | Reports and history use records as the denominator and 1-decimal rounding → GAP-ATT-01 |
| Caching and invalidation | Version keys per student/division | **IV** | Invalidation on correction present; DatabaseCache in production unverified |
| Defaulter identification | Engine `is_deficient`; reports' own logic | **PI** | Inconsistent definitions (as above) |

## 7. Corrections & audit trail

| Feature | Evidence | Status | Notes |
|---|---|---|---|
| Faculty self-correction window (24 working hours) | `calculate_working_hours_elapsed` | **PI** | Weekends only; no holiday calendar; measured from the record's `created_at`, not finalization; tests fail on Mondays → GAP-ATT-05, GAP-QA-02 |
| Correction request with reason | `SubmitCorrectionView` | **DEF** | No object-level authorization (probe P03) → GAP-SEC-03 |
| HOD approve / reject / request info | `review_correction_request` | **PI** | Department check present for review; no lock; does not verify that the record still equals `original_status`; double review possible → GAP-ATT-02 |
| Evidence upload validation | `validate_uploaded_evidence` | **IV** | Good — extension + magic bytes + SHA-256 |
| Evidence access control | Preview/download views check access | **DEF** | Bypassed by the public `/media/` route (probe P10) → GAP-SEC-04 |
| Original/updated value, actor, timestamp | `CorrectionRequest` + `AuditEntry` | **IV** | — |
| Audit immutability | `AuditEntry.save/delete` overrides | **PI** | `QuerySet.update/delete` and SQL bypass it; no DB-level protection → GAP-AUD-02 |
| Concurrent correction requests | — | **NI** | Multiple pending requests per record allowed; no conflict handling |

## 8. Timetable & institutional room coordination

| Feature | Evidence | Status | Notes |
|---|---|---|---|
| Recurring master slots with collision checks | `TimetableSlot`, `concurrency.py` advisory locks | **IV** | PostgreSQL advisory-lock tests exist but never ran in CI |
| Department proposal (HOD) | `DepartmentTimetableProposal`, `DepartmentTimetablePlanner.tsx` | **DEF** | Faculty can create, update and delete (probe P05); no institution scoping on the queryset |
| Faculty availability / preferences | `FacultySchedulingPreference` | **IV** | — |
| Faculty accept / suggest alternatives | `record_faculty_response` | **IV** | — |
| Room inventory, closures, facilities | `rooms` app, `SpaceAllocation.tsx` | **IV** | — |
| Room validation by Institute Office | `submit_proposal_for_room_validation`, `review_room_validation` | **IV** | Can be skipped entirely (see publish) |
| Cross-department faculty/class/room/lab-batch conflict detection | `detect_proposal_conflicts` | **IV** | Conflicts inside a single proposal (slot vs slot) need explicit tests |
| Workload / breaks / session duration constraints | Preferences `max_hours_per_day`; frontend static `BREAKS` | **PI** | Not enforced server-side as hard rules |
| Alternative slot recommendations | `alternative_slot_recommendation` JSON on change requests | **PI** | — |
| Explanation of unavailable slots | Conflict report payloads | **IV** | — |
| Temporary vs permanent changes | `TimetableChangeRequest.change_type`, effective/end dates | **IV** | `test_timetable_change_requests.py` pass |
| Publication | `publish_timetable_proposal` | **DEF** | No state precondition (probe P06); deactivates slots immediately; no effective date; previously generated future sessions are not reconciled → GAP-SEC-06, GAP-TT-01 |
| Versioning & historical preservation | `version` counter + JSON history | **PI** | Master slots overwritten (deactivated) without a version link |
| Principal escalation of cross-department disputes | — | **NI** | No dispute or escalation state wired to the Principal |
| Concurrent edit handling | — | **NI** | No optimistic concurrency (ETag or version check) on proposal updates |
| HOD privacy during institution-wide conflict checks | Conflict report content | **IV** | Must verify that reports don't disclose other departments' details beyond "occupied" |

## 9. Notifications & communication

| Feature | Evidence | Status | Notes |
|---|---|---|---|
| Transactional outbox | `NotificationOutbox`, `on_commit` scheduling | **IV** | — |
| Celery dispatch + Beat sweeps | `notifications/tasks.py`, `CELERY_BEAT_SCHEDULE` | **IV** | Never run against a real Redis in this audit; staging has no broker → GAP-OPS-01 |
| Polling worker fallback | `run_notification_worker`, systemd unit | **IV** | Used by staging compose |
| Retry / backoff / dead-letter | `FAILED`, `FAILED_PERMANENT`, backoff list | **IV** | Tests pass |
| Concurrent worker exactly-once claim | `select_for_update(skip_locked)` | **PI** | `test_concurrent_workers_do_not_double_deliver` fails on SQLite (6 deliveries vs 5); PostgreSQL unverified → GAP-NOT-03 |
| Queue health endpoint / heartbeat | `/api/v1/notifications/health/` | **IV** | — |
| Honest delivery states | `SENT` = SMTP accepted; console provider also returns `SENT` | **PI** | `DELIVERED` never set; no provider webhook → GAP-NOT-01 |
| In-app notifications | `AppNotification`, bell dropdown | **IV** | — |
| Threshold warnings with cooldown | `evaluate_threshold_for_division` | **IV** | — |
| Interventions (single / bulk) | `intervention_views.py`, principal modals | **DEF** | Arbitrary recipient (probe P09); synchronous; no server-side bulk cap or confirmation token → GAP-SEC-08 |
| Configurable templates & preview | Template types + composer UI | **PI** | Templates are UI-side; no institution-managed template store |
| Parent/guardian verified contacts | `parent_email` field only | **NI** | GAP-NOT-02, INST-12 |
| SMS | `sms_provider.py` adapter | **MOCK** | No provider → EXT |

## 10. Academic escalations

| Feature | Evidence | Status | Notes |
|---|---|---|---|
| Case creation, routing (Teacher → Adviser → HOD → Principal) | `escalations/services.py` | **PI** | Routing falls back to an arbitrary HOD and the first PRINCIPAL/ADMIN globally |
| Downward directives | `EscalationActionDirective` | **IV** | — |
| Comments / discussion | `AddCommentView` | **DEF** | No case-level access check → GAP-SEC-05 |
| Evidence attachments | `UploadAttachmentView` | **DEF** | No type/magic validation; original filename; publicly served → GAP-SEC-04/05 |
| State transitions & audit | `transition_status`, `EscalationAuditLog` | **PI** | Faculty can transition cases they don't own |
| Deadlines | `deadline_days` | **PI** | No overdue scheduler/notification observed |
| UI | `EscalationsList.tsx`, modals | **IV** | `academic_escalations.test.tsx` pass |

## 11. Reports & exports

| Report | Evidence | Status | Notes |
|---|---|---|---|
| Monthly PDF / DOCX / CSV | `reports/views.py`, builders | **IV** | CSV injection sanitised (`sanitize_csv_cell`) |
| Statutory (subject-wise, defaulter, semester) | `build_statutory_report_data` | **PI** | Record-based denominators (GAP-ATT-01) |
| Department summary / subject analytics / year comparison | `reports/views.py` | **PI** | Same |
| Executive (Principal) analytics & export | `build_executive_analytics` | **DEF** | Fabricated fallback values (probe P08) → GAP-RPT-01 |
| Incomplete sessions + reminders | `IncompleteSessionsView`, `SendSessionReminderView` | **IV** | — |
| A4 print layout | `hod_print_summary.test.tsx` | **IV** | Official layout not yet confirmed (AMB-05) → DEC |
| Daily attendance report | — | **PI** | Available through the register/history views; no dedicated daily statutory export |
| Faculty-wise report | — | **PI** | Partial via filters |

## 12. Offline sync, reliability & operations

| Feature | Evidence | Status | Notes |
|---|---|---|---|
| Offline batch sync with idempotency | `synchronization/services.py` | **IV** | Inherits GAP-SEC-02; no institution check |
| Conflict handling (cancelled/finalized → 409) | same | **IV** | Applies to FACULTY only |
| Error envelope / handlers | `common/exceptions.py`, `config/urls.py` handlers | **IV** | — |
| Correlation IDs & PII filter | `common/logging_middleware.py` | **IV** | Console email provider logs full message bodies (PII) |
| Frontend error boundary, loading/empty states | `ErrorBoundary.tsx`, `loading_states.test.tsx` | **IV** | — |
| Health / readiness / metrics | `common/views.py` | **IV** | Metrics token-protected |
| Incident register | `operations/services/incidents.py` | **IV** | — |
| Backup (in-app) | `operations/services/backup.py` | **PI** | SQLite-only; marks `is_verified=True` without a restore |
| Backup (CLI, PostgreSQL `pg_dump`, AES-256-GCM) | `backup_database` command, `scripts/maintenance/*.sh` | **IV** | Never executed against PostgreSQL in evidence |
| Restore | `restore_database` command | **IV** | No restore drill evidence; `test_backup_restore.py` only exercises Python `hashlib` on a toy SQLite file |
| Data quality diagnostics, extraction workbench | `operations` app, admin pages | **IV** | — |

## 13. Frontend integration

| Area | Status | Notes |
|---|---|---|
| Role-specific routing & access-denied page | **IV** | Client gating only — the backend is authoritative |
| API client and error handling | **IV** | `lib/api.ts` (≈2,400 lines) |
| Static institution catalog in production pages | **MOCK** (residual) | `data/catalog.ts` `PERIODS`, `BREAKS`, `ROOMS`, `SUBJECTS`, `PEOPLE`, `FACULTY_IDS`, `THRESHOLD`, `COLLEGE` used by TimetableSetup, Timetable, Today, Corrections, Approvals, Reports → GAP-FE-02 |
| Demo seed fixtures | **IV** | Gated by `ALLOW_DEMO_SEED` / `VITE_ENABLE_DEMO_FIXTURES` |
| Accessibility & responsiveness | **IV** | `resilience_and_a11y.test.tsx` pass; no axe/WCAG audit run |

## 14. Testing, CI & deployment

| Area | Status | Notes |
|---|---|---|
| Backend unit/integration suite | **PI** | 431/443 pass; 3 genuine failures, 3 environment-dependent, 6 stale browser |
| Frontend unit suite | **IV** | 124/124 pass |
| Browser E2E (Playwright) | **DEF** | 6/6 executed browser tests fail (stale selectors, virtualization removed) |
| CI | **DEF** | 23/23 recent runs failed at the first step; backend tests never ran in CI |
| PostgreSQL validation | **NI** | Never executed |
| Staging compose | **DEF** | Fails to boot (broker) |
| Production deployment | **EXT** | Hosting, DNS, TLS and SMTP not provisioned |
