# AMS — Gap Register

Assessment date: 2026-11-30 · Baseline `main` @ `860a6d7`

**Priority:** P0 = data integrity, security, incorrect calculations, access-control failures, critical production blockers · P1 = essential institutional workflows · P2 = operational/usability/performance · P3 = enhancements.
**Risk:** Critical / High / Medium / Low (impact × likelihood in real institutional use).

The roadmap phase that closes each gap is given as **→ Rn** (see [Master Implementation Roadmap](AMS_MASTER_IMPLEMENTATION_ROADMAP.md)). Verification IDs (**V-…**) refer to the [Master Verification Plan](AMS_MASTER_VERIFICATION_PLAN.md).

## Summary

| Priority | Count | Gap IDs |
|---|---|---|
| P0 | 17 | SEC-01…10, ATT-01, ATT-02, RPT-01, AUD-01, QA-01, OPS-01, DB-01 |
| P1 | 22 | SEC-11, SEC-12, AUTH-01, AUTH-02, AUTH-03, ATT-03, ATT-05, AUD-02, TT-01, TT-02, ACA-02, STU-01, NOT-01, NOT-02, NOT-03, FE-01, FE-02, QA-02, QA-03, OPS-02, OPS-03, PRIV-01 |
| P2 | 9 | ATT-04, TT-03, ESC-01, RPT-02, PERF-01, OPS-04, DOC-01, A11Y-01, DEP-01 |
| P3 | 4 | FUT-01…04 |

---

## P0 — must be closed before any staging use with real data

### GAP-SEC-01 — Administrator privilege escalation and unscoped user management
| Field | Detail |
|---|---|
| Subsystem | Accounts / user management |
| Requirement | Administrators manage accounts **within their institution**; no one can grant a role above their own; every role change is audited |
| Current implementation | `UserViewSet` (`accounts/views.py:176-200`) uses `IsAdminRole`, `User.objects.all()` queryset, writable `role` field accepting `PLATFORM_ADMIN`; `institution` read-only, so created users get `institution=None`; no audit entry |
| Evidence | Probe P04: Admin `PATCH /api/v1/auth/users/{id}/ {"role":"PLATFORM_ADMIN"}` → 200, role changed |
| Missing work | Role-grant matrix (who may assign which roles); restrict `PLATFORM_ADMIN` assignment to platform admins (or remove the role, INST-02); scope queryset to `request.user.institution`; set the institution on create; audit `CREATE/UPDATE/DEACTIVATE` and role changes with old/new values; prevent self-demotion of the last admin |
| Risk / Priority | Critical / P0 |
| Dependencies | INST-02 (single vs multi-tenant); GAP-SEC-12 (policy layer) |
| Verification | V-RBAC-01, V-RBAC-02 |
| Acceptance criteria | Admin cannot assign `PLATFORM_ADMIN` (403); admin cannot list or modify users of another institution (404); every role change creates an `AuditEntry` with old/new role; tests on SQLite **and** PostgreSQL |
| → | R1 |

### GAP-SEC-02 — Non-faculty roles can write and overwrite finalized attendance anywhere
| Field | Detail |
|---|---|
| Subsystem | Attendance / offline sync |
| Requirement | Only the assigned faculty (and explicitly authorised substitutes) record attendance; finalized sessions change **only** through the correction workflow |
| Current implementation | `SessionRoster/Initialize/Submit` views and `process_offline_sync` restrict only `role == 'FACULTY'`; `record_roster_attendance` blocks re-submission of FINALIZED sessions only for FACULTY (`attendance/services.py:79-80`); the institution check is skipped when either side is null |
| Evidence | Probe P02: HOD of Civil re-submitted a FINALIZED Computer session → 200, record changed PRESENT → ABSENT, with no correction request |
| Missing work | Define the write matrix: Faculty (own sessions), substitute assignment (new, optional), HOD/Admin **no direct writes after finalization**; enforce in a single policy function used by submit, initialize, sync and roster; reject writes to FINALIZED sessions for every role (409 + "use correction"); department and institution fail-closed checks |
| Risk / Priority | Critical / P0 |
| Dependencies | GAP-SEC-12; INST-10 (whether HOD may mark on behalf of faculty) |
| Verification | V-ATT-05, V-ATT-06, V-RBAC-04 |
| Acceptance criteria | For every role other than the assigned faculty: submit/initialize/sync on another department's session → 403; on any FINALIZED session → 409 for all roles; probe P02 converted into a permanent regression test |
| → | R1, R2 |

### GAP-SEC-03 — Correction submission lacks object-level authorization; HOD/Admin bypass review
| Field | Detail |
|---|---|
| Subsystem | Corrections |
| Requirement | Corrections are requested by the session's faculty (or an authorised person) and approved by the HOD **of that department**; all changes leave an auditable trail |
| Current implementation | `SubmitCorrectionView` is `IsAuthenticated` with no ownership/department check (`corrections/views.py:22-97`); `submit_correction_request` auto-applies for any `HOD`/`ADMIN`/superuser (`corrections/services.py:160`) |
| Evidence | Probe P03: Civil HOD auto-applied a correction to a Computer record → 200 `AUTO_APPLIED`, record changed |
| Missing work | Object-level check (faculty of the session, HOD of the session's department, Admin only if policy allows); decide whether HOD direct correction is allowed (INST-10) and, if so, require a reason and record it as `HOD_DIRECT`; block requests by unrelated faculty; one active request per record |
| Risk / Priority | Critical / P0 |
| Dependencies | INST-10, GAP-SEC-12 |
| Verification | V-COR-03, V-COR-04 |
| Acceptance criteria | Unrelated HOD/faculty → 403 and no state change; same-department HOD behaviour matches the documented policy; tests cover every role |
| → | R2 |

### GAP-SEC-04 — Uploaded evidence publicly accessible via `/media/`
| Field | Detail |
|---|---|
| Subsystem | Files (corrections, escalations, timetable change documents) |
| Requirement | Evidence files (possibly medical documents) are accessible only to authorised users |
| Current implementation | `config/urls.py:13` serves `MEDIA_ROOT` with `django.views.static.serve` unconditionally (also with `DEBUG=False`); Nginx `location /media/ { alias … }`; escalation files stored as `escalation_evidence/%Y/%m/<original filename>`; correction serializer returns absolute file URLs |
| Evidence | Probe P10: anonymous GET of an existing correction evidence file → 200 |
| Missing work | Remove the public media route; move evidence to a non-web-served private storage path; serve only through authorised views (`X-Accel-Redirect` / `X-Sendfile` behind Nginx `internal`); randomise stored names everywhere; stop exposing direct file URLs; keep public serving only for logos (separate prefix) |
| Risk / Priority | Critical / P0 (privacy of student records) |
| Dependencies | GAP-SEC-05 |
| Verification | V-SEC-04 |
| Acceptance criteria | Anonymous and unauthorised requests to any evidence path → 404/403; authorised download works through the view; Nginx config tested in staging |
| → | R3 |

### GAP-SEC-05 — Escalation comments/attachments IDOR and unvalidated uploads
| Field | Detail |
|---|---|
| Subsystem | Escalations |
| Requirement | Only participants and authorised hierarchy members can read, comment on, upload to or transition a case |
| Current implementation | `AddCommentView`, `UploadAttachmentView` and `CompleteDirectiveView` fetch the case by ID with no access check (`escalations/views.py:296-375`); uploads accept any type (size check only); `transition_status` restricts HOD by department but not faculty; hierarchy resolution falls back to `User.objects.filter(role='HOD').first()` and the first PRINCIPAL/ADMIN globally (`escalations/services.py:130-135`) |
| Evidence | Code inspection (no probe executed) |
| Missing work | Reuse the case-visibility rule from `EscalationCaseDetailView` for every mutating endpoint; reuse `validate_uploaded_evidence`; fail routing explicitly when no HOD/Principal exists for the department/institution instead of picking an arbitrary user |
| Risk / Priority | High / P0 |
| Verification | V-ESC-02, V-ESC-03 |
| Acceptance criteria | Non-participant → 403 on comment/upload/transition/directive; disallowed file types rejected; no cross-department routing in tests |
| → | R3 |

### GAP-SEC-06 — Timetable proposal workflow unguarded
| Field | Detail |
|---|---|
| Subsystem | Timetable / room coordination |
| Requirement | HOD prepares; Institute Office validates rooms; faculty respond; HOD finalizes; institutional review; publish only after review; faculty cannot alter departmental drafts |
| Current implementation | `DepartmentTimetableProposalViewSet` has no `get_permissions` (default `IsAuthenticated`); `perform_create` checks only HOD department; update/destroy unrestricted; faculty queryset filter is `pass`; no institution filter; `publish` allows HOD/Office/Admin/Principal from **any** status (`proposal_services.py:507`) |
| Evidence | Probe P05 (faculty created and deleted another department's proposal → 201/204); Probe P06 (HOD published a `DEPARTMENT_DRAFT` → 200 `PUBLISHED`) |
| Missing work | An explicit state machine with allowed transitions per role; publish permitted only from `INSTITUTIONAL_REVIEW` (or `DEPARTMENT_FINALIZATION`, per INST-08) by the designated authority; faculty limited to responding on their own slots; destroy only in DRAFT by the creator HOD; institution scoping; optimistic concurrency (`version` precondition) |
| Risk / Priority | High / P0 |
| Dependencies | INST-08 (who publishes), GAP-TT-01 |
| Verification | V-TT-01…V-TT-05 |
| Acceptance criteria | A transition table is documented and enforced; every illegal transition → 409; unauthorised roles → 403; probes P05/P06 become regression tests |
| → | R1 (permissions), R7 (state machine) |

### GAP-SEC-07 — Audit log over-exposed; institution not recorded
| Field | Detail |
|---|---|
| Subsystem | Audit |
| Requirement | HODs see audit history for their department only; Principal/Admin see their institution only |
| Current implementation | `AuditEntryViewSet` returns all entries to ADMIN/PRINCIPAL/OFFICE/HOD (`audit/views.py`); `log_audit_entry` never sets `institution`; entries include client IPs and old/new values |
| Evidence | Probe P07 |
| Missing work | Record institution and department on every entry; scope the queryset per role; decide whether Institute Office may see audit data at all (INST-11) |
| Risk / Priority | High / P0 |
| Verification | V-AUD-02 |
| Acceptance criteria | Cross-department HOD sees 0 foreign entries; cross-institution → 0 |
| → | R1 |

### GAP-SEC-08 — Intervention email abuse vector
| Field | Detail |
|---|---|
| Subsystem | Notifications / interventions |
| Requirement | Communications go only to verified contacts of the student or to institutional staff, using approved templates, with bulk safeguards |
| Current implementation | `SendInterventionView` accepts any `recipient_email`, subject and body from any faculty/HOD/Admin with access to the student; sends synchronously via SMTP; no rate limit; bulk endpoint has no server-side cap or confirmation token |
| Evidence | Probe P09: faculty → `anyone@external-example.invalid` accepted (201, recorded as `SENT` under the console provider) |
| Missing work | Resolve recipients server-side from `recipient_type` (student official email, verified guardian contact, assigned staff) — never accept a free address; approved templates with limited free text; per-user and per-student rate limits; bulk: dry-run preview → server-issued confirmation token → enqueue via outbox; record the authorising user |
| Risk / Priority | High / P0 (reputational/legal) |
| Dependencies | GAP-NOT-02, INST-12, INST-13 |
| Verification | V-NOT-06, V-NOT-07 |
| Acceptance criteria | Arbitrary addresses rejected (400); all sends go through the outbox; bulk without a valid confirmation token → 400 |
| → | R8 |

### GAP-SEC-09 — Tenant / scope isolation is fail-open
| Field | Detail |
|---|---|
| Subsystem | Cross-cutting |
| Requirement | Every object access is evaluated fail-closed against institution and department |
| Current implementation | Guards of the form `if session.institution_id and user.institution_id and …` (e.g. `attendance/views.py:41`, `LectureSessionViewSet.retrieve` in `timetable/views.py`); `check_and_get_division_for_user` returns any division for non-faculty roles (`reports/views.py:58-66`); a faculty member with no assignments can access any division of their department; `StudentAttendanceMetricView` has no institution check; corrections list unscoped for ADMIN/PRINCIPAL; `get_current_institution` falls back to `GCOEK` / the first institution for users without one |
| Evidence | Code inspection; test fixtures create institution-less users and records, so these paths are untested |
| Missing work | A single `scope.py` policy module (see GAP-SEC-12) with fail-closed semantics; data migration ensuring every user/student/session has an institution; a NOT NULL constraint after backfill (single-tenant: a default institution) |
| Risk / Priority | High / P0 |
| Dependencies | INST-02 |
| Verification | V-RBAC-05 (cross-tenant matrix) |
| Acceptance criteria | Parameterised tests: every endpoint × role × {same dept, other dept, other institution, null institution} returns the expected code |
| → | R1 |

### GAP-SEC-10 — Academic master data writable across departments; public caching of authenticated data
| Field | Detail |
|---|---|
| Subsystem | Academics, faculty assignments |
| Requirement | HOD modifies only own-department programs, semesters, divisions, subjects and assignments (or none, per INST-09); master data is not cached by shared proxies |
| Current implementation | `BaseAcademicViewSet.get_permissions` → `IsHODOrAdminRole` with no department check; `FacultyAssignmentViewSet` same; `MasterDataCacheHeaderMixin` sets `Cache-Control: public, max-age=3600` |
| Evidence | `academics/views.py:10-25`, `faculty/views.py` |
| Missing work | Department-scoped writes (or admin-only); `Cache-Control: private` |
| Risk / Priority | High / P0 |
| Verification | V-ACA-02 |
| Acceptance criteria | Cross-department write → 403; responses carry `private` |
| → | R1 |

### GAP-ATT-01 — Inconsistent attendance percentage calculations
| Field | Detail |
|---|---|
| Subsystem | Calculation / reports / student history |
| Requirement | One authoritative definition of attended/conducted, threshold comparison and rounding, used everywhere |
| Current implementation | Engine: denominator = applicable conducted sessions (incl. batch/enrollment rules), 2-decimal rounding. Reports (`reports/services.py:138-158, 181-189, 1520-1550, 1637-1673, 1753-1765`) and history (`students/history_services.py:109-187, 281-283`): denominator = count of existing records, often 1-decimal rounding, own threshold logic |
| Evidence | Code inspection; no test asserts equality across modules |
| Missing work | Specify the calculation (RULE-ATT-001) precisely, including unmarked records, mid-term joiners, batch changes, cancelled sessions and rounding (compare unrounded value with threshold); build a set-based calculation service used by every consumer; golden-dataset tests asserting equality across dashboard, profile, report, CSV/PDF, notifications |
| Risk / Priority | Critical / P0 |
| Dependencies | INST-05 (threshold and rounding policy) |
| Verification | V-CALC-01…V-CALC-06 |
| Acceptance criteria | For a 200-student golden dataset with edge cases, every surface reports identical values and identical defaulter sets |
| → | R4 |

### GAP-ATT-02 — Missing concurrency control in attendance and corrections
| Field | Detail |
|---|---|
| Subsystem | Attendance, corrections |
| Requirement | Concurrent submissions/reviews cannot produce lost updates or double application |
| Current implementation | `record_roster_attendance` reads state outside a lock and upserts records without `select_for_update`; `review_correction_request` neither locks the request/record nor checks `record.status == correction.original_status`; multiple pending corrections per record allowed |
| Evidence | `attendance/services.py:77-123`, `corrections/services.py:229-300` |
| Missing work | Lock the session state row (`select_for_update`) for submit/finalize; lock correction + record on review; reject stale approvals (409); unique constraint on one open correction per record (partial unique index on PostgreSQL) |
| Risk / Priority | High / P0 |
| Dependencies | GAP-DB-01 (must be tested on PostgreSQL) |
| Verification | V-ATT-08, V-COR-06 (PostgreSQL concurrency tests) |
| Acceptance criteria | Two parallel approvals → exactly one succeeds; parallel finalize → one FINALIZED state, consistent counts |
| → | R2 |

### GAP-RPT-01 — Fabricated values in executive analytics
| Field | Detail |
|---|---|
| Subsystem | Reports (Principal) |
| Requirement | Reports never display invented data; empty states are explicit |
| Current implementation | `reports/services.py:265-270` injects Jul–Oct 2026 trend values (88.2 / 86.5 / 84.1); line 289 uses `82.5` for academic years without records |
| Evidence | Probe P08 |
| Missing work | Remove all literal fallbacks; return `null` + `empty_reason`; UI shows "No data"; repository-wide search for other literal statistics |
| Risk / Priority | Critical / P0 (misleads institutional decisions) |
| Verification | V-RPT-03 |
| Acceptance criteria | With zero sessions every series is empty and flagged; a lint/test asserts no numeric literals in analytics outputs |
| → | R4 |

### GAP-AUD-01 — Attendance marks are not audited per record
| Field | Detail |
|---|---|
| Subsystem | Audit / attendance |
| Requirement | Every change to an attendance mark records actor, time, original and new values |
| Current implementation | Session-level `SESSION_DRAFT_SAVE` / `SESSION_FINALIZATION` entries with `old_values={'status':'DRAFT'}` hard-coded and totals only; `update_or_create` overwrites marks with no history |
| Evidence | `attendance/services.py:140-170` |
| Missing work | Record per-student diffs (changed records only) in the audit entry or an `AttendanceRecordHistory` table; accurate `old_values` |
| Risk / Priority | High / P0 |
| Verification | V-AUD-01 |
| Acceptance criteria | Re-saving a draft with 3 changed marks produces exactly 3 diff items with correct before/after |
| → | R2 |

### GAP-QA-01 — CI has failed on every recent run; tests never executed in CI
| Field | Detail |
|---|---|
| Subsystem | CI / quality gates |
| Requirement | Every commit to `main` runs backend (SQLite + PostgreSQL), frontend and E2E gates, and they pass |
| Current implementation | The first step, `scripts/codebase/validate.py`, fails because `backend/db.sqlite3` (git-ignored) is absent in CI; later steps never run. 23/23 recent runs failed |
| Evidence | `gh run list`; run 41007736836 log: `[FAIL] Protected Database Integrity … does not exist` |
| Missing work | Make the protected-DB check a local-only check (skip when the file is absent, or run only outside CI); run the full backend suite on PostgreSQL in CI; branch protection requiring green checks |
| Risk / Priority | Critical / P0 (no regression safety net) |
| Verification | V-CI-01 |
| Acceptance criteria | Three consecutive green CI runs including the PostgreSQL job and the browser job |
| → | R0 |

### GAP-OPS-01 — Staging stack cannot boot; background-job architecture undecided
| Field | Detail |
|---|---|
| Subsystem | Deployment / notifications |
| Requirement | A reproducible staging environment equivalent to production |
| Current implementation | `settings.py` raises if `CELERY_BROKER_URL` is absent with `DEBUG=False`; `docker-compose.staging.yml` has no Redis/Celery services and no broker URL; it runs the polling worker instead; AMB-10 decided "no Redis" |
| Evidence | Reproduced: settings import with staging values → `ValueError (PROD-NOTIFY-01)` |
| Missing work | Decide the job runner (RC-01). Recommended: `NOTIFICATION_DISPATCH_MODE = celery|polling`; require a broker only in `celery` mode; add Redis + worker + beat services to compose in celery mode; health check for the selected mode |
| Risk / Priority | Critical / P0 (blocks staging) |
| Dependencies | INST-01 (hosting capabilities) |
| Verification | V-OPS-01 |
| Acceptance criteria | `docker compose up` brings all services healthy in both modes; notification E2E passes in each |
| → | R0 (unblock), R8 (final) |

### GAP-DB-01 — PostgreSQL production compatibility never demonstrated
| Field | Detail |
|---|---|
| Subsystem | Database |
| Requirement | The full test suite passes on PostgreSQL 15/16; concurrency semantics (`select_for_update`, `skip_locked`, advisory locks) verified |
| Current implementation | All executed tests use SQLite; the CI PostgreSQL step (timetable only) never ran; `psycopg2` absent locally; `docs/10-audits/POSTGRESQL_COMPATIBILITY_REPORT.md` is not backed by an executed run |
| Evidence | CI logs; local environment |
| Missing work | A disposable PostgreSQL environment (Docker) for local and CI; run all migrations from zero; full suite; concurrency suite; `EXPLAIN ANALYZE` of the top 10 queries with a realistic dataset |
| Risk / Priority | Critical / P0 |
| Verification | V-PG-01…V-PG-06 |
| Acceptance criteria | 100% of backend tests pass on PostgreSQL in CI; concurrency tests pass 20 consecutive runs |
| → | R5 |

---

## P1 — essential before institutional acceptance

| Gap ID | Subsystem | Requirement → Current state | Evidence | Missing work | Risk | Deps | Verification | → |
|---|---|---|---|---|---|---|---|---|
| **GAP-SEC-11** | Config / hardening | Secure defaults → `DEBUG` defaults to `True`; insecure default `SECRET_KEY`; staging compose ships a usable default secret; no Content-Security-Policy; no HTTPS in the staging Nginx | `settings.py:12-13`, `docker-compose.staging.yml`, `deploy/nginx/staging.conf` | Default `DEBUG=False`; no default secret in compose (fail if unset); CSP + Permissions-Policy headers; TLS in staging | High | — | V-SEC-08 | R3 |
| **GAP-SEC-12** | Authorization architecture | One central object-level policy → inline checks duplicated across ~40 views | `common/permissions.py` role-only | `apps/common/policy.py` with `can_view/can_write(user, obj)` per domain object, used by all views; contract tests | High | — | V-RBAC-05 | R1 |
| **GAP-AUTH-01** | Sessions/tokens | Tokens hashed at rest, bounded lifetime → raw token is the PK; 30-day lifetime; token in the JSON body; no idle timeout | `accounts/models.py:UserToken`, `accounts/views.py:98-118` | Store SHA-256 of the token; return the token only to non-browser clients; idle + absolute expiry (INST-06); list/revoke sessions; schedule `clean_expired_tokens` | High | INST-06 | V-AUTH-06 | R3 |
| **GAP-AUTH-02** | OTP policy | Single policy → docs say 5 min/5 failures, code 10 min/3 attempts; verify not atomic | `AGENTS.md`, `accounts/models.py:EmailOTP` | Settings-driven policy; atomic conditional update on verify; documentation aligned | Medium | INST-06 | V-AUTH-02 | R3 |
| **GAP-AUTH-03** | MFA key management | Documented key lifecycle → `MFA_ENCRYPTION_KEY` rotation, backup and loss procedures absent | `accounts/crypto.py` | Key rotation command (re-encrypt), backup custody procedure, startup check | Medium | INST-15 | V-AUTH-08 | R3 |
| **GAP-ATT-03** | Attendance service | Invalid input rejected → service coerces unknown status to PRESENT (`attendance/services.py:111-113`); missing `status` raises KeyError (500) | code | Raise `ValueError`; keep serializer validation | Medium | — | V-ATT-03 | R2 |
| **GAP-ATT-05** | Correction window | Window per policy and calendar → weekends only, measured from record creation; tests fail on Mondays | `corrections/services.py:103-137`; failing `test_correction_supporting_evidence_upload_and_validation`, `test_hod_review_request_info_and_faculty_response_workflow` | Measure from finalization; academic-calendar holidays (INST-07); make tests freeze time | Medium | INST-07 | V-COR-01 | R2 |
| **GAP-AUD-02** | Audit immutability | Tamper resistance → ORM overrides only | `audit/models.py:58-66` | PostgreSQL trigger blocking UPDATE/DELETE, or a restricted DB role; hash-chain optional; extend to user/role/master-data changes | Medium | GAP-DB-01 | V-AUD-03 | R2 |
| **GAP-TT-01** | Timetable versioning | Permanent changes effective-dated; history preserved; no retroactive effect → publish deactivates slots immediately; no `effective_from/to`; previously generated future sessions remain | `proposal_services.py:507-570`, `TimetableSlot` | `effective_from/effective_to` (or a TimetableVersion entity); on publish, cancel/regenerate future SCHEDULED sessions without attendance after the effective date; conducted sessions untouched | High | INST-08 | V-TT-06, V-TT-07 | R7 |
| **GAP-TT-02** | Timetable concurrency & disputes | Concurrent edit handling; Principal escalation → none | `timetable/views.py` | `version` precondition (409 on mismatch); dispute state routed to the Principal | Medium | INST-08 | V-TT-08 | R7 |
| **GAP-ACA-02** | Faculty Adviser role | Explicit adviser per division → inferred from the first primary assignment | `escalations/services.py:110-125` | `Division.faculty_adviser` (or `AdviserAssignment`) with history; UI to assign; permissions for adviser views | High | INST-04 | V-RBAC-06 | R6 |
| **GAP-STU-01** | Imports | Safe upserts → import forces `ACTIVE` and moves divisions silently; subjects default to the first department | `operations/services/importer.py:87-140` | Explicit change-preview per field; never change status/division without a flag; required department column; import audit diff | High | INST-03 | V-IMP-03 | R6 |
| **GAP-NOT-01** | Delivery honesty | States distinguish queued / accepted / delivered / failed → `SENT` used for SMTP acceptance and for the console provider; `DELIVERED` never set | `notifications/services.py:60-125`, models | Rename to `ACCEPTED_BY_PROVIDER`; console provider → `SIMULATED`; optional provider webhook for delivery/bounce | Medium | INST-13 | V-NOT-03 | R8 |
| **GAP-NOT-02** | Guardian contacts | Verified parent contacts only → plain `parent_email` field | `students/models.py` | Contact model with source, verified_at, verified_by, consent flag; only verified contacts eligible | High | INST-12 | V-NOT-07 | R6/R8 |
| **GAP-NOT-03** | Worker exactly-once | No double delivery with concurrent workers → test fails on SQLite (6 vs 5 deliveries) | `test_notification_reliability.py::test_concurrent_workers_do_not_double_deliver` | Run on PostgreSQL; ensure claim via `UPDATE … WHERE status='PENDING' RETURNING`; mark SQLite-only limitation | Medium | GAP-DB-01 | V-NOT-04 | R8 |
| **GAP-FE-01** | Large rosters | Responsive marking for 200–500 students → virtualization removed; browser tests fail | No `useVirtualizer` in `frontend/src`; `test_browser_acceptance.py` failures | Re-introduce virtualization (or set a measured budget, e.g. interaction < 100 ms at 500 rows); update tests | Medium | — | V-FE-04 | R10 |
| **GAP-FE-02** | Static catalog | All institutional configuration from the API → `data/catalog.ts` constants used in production pages | `frontend/src/data/catalog.ts`; imports in TimetableSetup, Timetable, Today, Corrections, Approvals, Reports, AttendanceChart | Period/break master data API; rooms/subjects/people from the API; threshold from institution settings; delete `PEOPLE`/`ROLE_USER` from production code | High | INST-07 | V-FE-02 | R10 |
| **GAP-QA-02** | Test suite health | Green and deterministic → 3 genuine failures (2 date-dependent, 1 concurrency), 3 env-dependent (assume `EMAIL_PROVIDER=smtp`), 6 stale browser tests | This audit's run | Freeze time; set email settings explicitly in tests; rewrite browser tests against current UI | High | — | V-CI-02 | R0 |
| **GAP-QA-03** | Test isolation | Tests never mutate the repository or real media → `test_codebase_intelligence` rewrites `.codebase/*.json`; uploads/backups written into `backend/media`, `backend/data/backups` | Observed during this audit | `tmp_path` for `MEDIA_ROOT` and backup dirs; deterministic index ordering or write to a temp dir | Medium | — | V-CI-03 | R0 |
| **GAP-OPS-02** | Backup/restore | Verified PostgreSQL backup + restore drill → in-app backup SQLite-only, marks itself verified; no restore evidence | `operations/services/backup.py`; `test_backup_restore.py` only tests `hashlib` | `pg_dump -Fc` + encryption + off-host copy; automated restore into a scratch DB with row-count checks; "verified" only after a restore | High | INST-14 | V-OPS-04, V-OPS-05 | R11 |
| **GAP-OPS-03** | Build hygiene | Images contain no data → `backend/media/` not in `.dockerignore` (evidence files would be baked in) | `.dockerignore` | Exclude `backend/media`, `backend/data`; image scan in CI | High | — | V-OPS-02 | R3 |
| **GAP-PRIV-01** | Privacy / DPDP | Institutional privacy compliance → technical controls only; no privacy notice, retention policy, data-principal request procedure or breach process; email bodies logged by the console provider | — | Data inventory; retention schedule (INST-16); access-request/export procedure; breach runbook; PII-free logs; **legal review** | High | INST-16, INST-17 | V-PRIV-01…03 | R13 |

---

## P2 — important operational improvements

| Gap ID | Subsystem | Issue | Missing work | → |
|---|---|---|---|---|
| GAP-ATT-04 | Attendance statuses | Only PRESENT/ABSENT; OD/medical/condonation undecided | Implement after INST-05 decision; keep the binary model until then | R2 (post-decision) |
| GAP-TT-03 | Timetable constraints | Workload, breaks and session-duration rules not enforced server-side; frontend static `BREAKS` | Server-side rule engine fed by period master data | R7 |
| GAP-ESC-01 | Escalation deadlines | No overdue scheduler or notifications | Periodic task + notification | R9 |
| GAP-RPT-02 | Official layouts | A4 layouts not confirmed (AMB-05) | Align to official samples; sign-off | R11/R16 |
| GAP-PERF-01 | Performance | Per-student calculation loops (division summary, defaulter lists); 2,400-line report service | Set-based aggregation (also closes GAP-ATT-01); load test at 3,000 students × 1 semester | R4, R12 |
| GAP-OPS-04 | Monitoring | No alerting, log shipping or rotation defined | Uptime check, error alerting, log rotation, queue-depth alarm | R11 |
| GAP-DOC-01 | Documentation | Over-claiming status docs; duplicated trees (`01-requirements` vs `requirements`, …); stale numbers | Mark historical audits as superseded; single source per topic; this roadmap is authoritative | R0 |
| GAP-A11Y-01 | Accessibility | No WCAG audit executed | axe-core in Playwright; keyboard paths for marking | R10 |
| GAP-DEP-01 | Dependencies | No vulnerability scan; `@tanstack/react-virtual` in devDependencies; loose version ranges in `requirements.txt` | `pip-audit`, `npm audit` in CI; lockfile-only installs | R13 |

## P3 — enhancements (explicitly deferred)

| Gap ID | Item | Note |
|---|---|---|
| FUT-01 | Student read-only portal | Out of current design (students have no accounts) |
| FUT-02 | Web push notifications | After the notification architecture is stable |
| FUT-03 | Biometric / RFID ingestion | Requires hardware decisions |
| FUT-04 | SMS provider | `sms_provider.py` adapter exists; needs a provider and DLT registration (India) |

---

## Refuted or downgraded suspicions (kept for transparency)

| Suspicion | Result |
|---|---|
| Faculty can create departments | **Refuted** — probe P01 returned 403 (`DepartmentViewSet.get_permissions`) |
| Invalid attendance status via API becomes PRESENT | **Downgraded to P1** (GAP-ATT-03) — the serializer rejects invalid values before the service; coercion is a latent defect |
| Real emails could be sent by the test suite | **Not observed** — Django's test runner forces the locmem backend; this audit additionally forced SMTP off/unreachable |
