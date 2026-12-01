# AMS — Security Regression Verification (commit `df81e3c`)

Verification date: 2026-11-30 · Verifier: independent audit (no code changed)
Method: code review of `860a6d7..df81e3c`, plus 15 throwaway API probes (`V01`–`V15`). The probes ran against pytest-django's **in-memory SQLite** test database, with SMTP forced to the locmem/console backends. Probe source is kept outside the repository; reproduction steps are given below.

> **Correction to the original audit (2026-11-30, `860a6d7`).** Original probe P07 ("HOD reads whole audit log") queried `/api/v1/audit/`, which is the DRF router root. Its "1 row" was the router index, not an audit entry, so that probe's evidence was invalid. The underlying code finding (unscoped `AuditEntry` queryset, `audit/views.py` at `860a6d7`) was a genuine finding from code inspection. This verification re-tested the real endpoint, `/api/v1/audit/logs/`.

## 1. Summary

| # | Original finding | Verdict at `df81e3c` | Evidence |
|---|---|---|---|
| 1 | Unrelated HOD overwrites finalized attendance (P02) | **FIXED — proven** | V02, V03, V15 |
| 2 | Unrelated HOD applies/approves another department's correction (P03) | **FIXED — proven** (policy caveat) | V04, V05 |
| 3 | Admin grants `PLATFORM_ADMIN` (P04) | **FIXED — proven** | V06 |
| 4 | Correction evidence publicly downloadable (P10) | **FIXED — proven**; introduced 2 regressions | V11, V12 |
| 5 | Escalation attachments public / unvalidated / IDOR | **PARTIALLY FIXED** — access control fixed; new data defect; attachments now unretrievable | V12 |
| 6 | HOD audit log over-exposure (P07) | **FIXED — proven** | V07 |
| 7 | Faculty create/delete other department's proposal (P05) | **FIXED — proven** | V08 |
| 8 | Timetable publication bypasses workflow (P06) | **NOT FIXED** — direct publish blocked, but a two-call bypass remains; faculty can finalize | V08, V08a |
| 9 | Faculty send arbitrary official email to arbitrary addresses (P09) | **PARTIALLY FIXED** — external addresses blocked; unverified guardian addresses and arbitrary staff still allowed; bulk falls back to unverified guardians | V10 |

New defects found by this verification are **SEC-V-01 … SEC-V-09** (section 4).

## 2. Probe results (observed)

| Probe | Action | Observed | Verdict |
|---|---|---|---|
| V01 | Assigned faculty submits + finalizes own session | 200, state FINALIZED | Legitimate path works |
| V02 | Re-submit a FINALIZED session as other-dept HOD, same-dept HOD, Admin, Principal, owning faculty, other-institution HOD | 403, 403, 403, 403, **409**, 403; record unchanged (PRESENT) | Fixed |
| V03 | Offline sync on a finalized session: other HOD / owning faculty | 403 / 409; record unchanged | Fixed |
| V04 | Correction request on another department's record: other-dept HOD, other-institution HOD, Admin | 403, 403, 403; record unchanged | Fixed |
| V04 | Same-department HOD correction | 200 `AUTO_APPLIED`, record changed; audit `HOD_DIRECT_CORRECTION` | Works **by design**. This contradicts the roadmap's interim default (HOD direct correction disabled until INST-10). Needs an institutional decision |
| V05 | Faculty late correction → other-dept HOD review → same-dept approve after the record changed | `PENDING`; 403; **409 `STALE_CORRECTION`** | Fixed (stale detection works) |
| V06 | Admin sets another user / self to `PLATFORM_ADMIN`; creates a `PLATFORM_ADMIN`; reads another institution's user; legitimate FACULTY→HOD | 403; 403; 403; 404; 200 with an audit entry `{'role':'FACULTY'} → {'role':'HOD'}` | Fixed |
| V07 | `/api/v1/audit/logs/` as other-dept HOD, own-dept HOD, other-institution Admin | 0 rows; 1 row (own `SESSION_FINALIZATION`); 0 rows | Fixed |
| V08 | Faculty creates a proposal for another dept; other-dept HOD creates; faculty deletes | 403; 403; 403 | Fixed |
| V08 | HOD publishes a `DEPARTMENT_DRAFT` directly | 409 `ILLEGAL_TRANSITION` | Fixed for the single-call path |
| **V08a** | **Faculty listed in the slots calls `finalize_department` on a DRAFT** | **200, status → `DEPARTMENT_FINALIZATION`** | **Defect SEC-V-01** |
| **V08** | **HOD: `finalize_department` on DRAFT, then `publish`** | **200 → `DEPARTMENT_FINALIZATION`; 200 → `PUBLISHED`** | **Defect SEC-V-01** (room validation and faculty coordination bypassed) |
| V09 | PATCH with stale `If-Match`; fresh `If-Match`; **no precondition** | 409; 200; **200** | Precondition is optional (SEC-V-04) |
| V10 | Faculty single send to: an external address; the student's **unverified** `parent_email`; an arbitrary staff member (Principal) | 400; **201**; **201** | **Defect SEC-V-02** |
| V10 | Faculty who doesn't teach the division sends to the student | 403 | Fixed |
| V10 | Principal bulk send, category PARENT, student with **no verified GuardianContact** | **200; sent to `unverified.parent@…`** | **Defect SEC-V-02** |
| V11 | Anonymous GET of a correction-evidence file under `/media/` | 404 | Fixed |
| V11 | Anonymous GET `/media/logos/<file>` (where logo uploads are saved) | 404 | **Regression SEC-V-05**: logos are no longer served by Django or Nginx |
| V12 | Escalation upload (valid PDF) as the case initiator | 201; stored `mime_type` = `"('application/pdf', '2b7c…')"`; `file_url` = `/media/private/…` | **Defects SEC-V-03, SEC-V-06** |
| V12 | Unrelated faculty comments on the case | 403 | Fixed |
| V13 | Calculation consistency (see the [Verification Report](AMS_INDEPENDENT_VERIFICATION_REPORT.md#4-attendance-correctness)) | Engine: 50% deficient; executive analytics: 0 defaulters | **GAP-ATT-01 open** |
| V14 | Executive analytics with zero data | No `88.2` / `82.5` / `Jul 2026`; overall value `null` | Fixed |
| V15 | Other-institution HOD: roster, metrics, division summary, profile | 403 × 4 | Fixed |

## 3. Fix inspection notes (backend enforcement)

| Area | Implementation | Assessment |
|---|---|---|
| Central policy | `backend/apps/common/policy.py` (`user_scope`, `can`, fail-closed `same_institution` / `same_department`) | Real backend enforcement, used by attendance, sync, corrections, users and proposals. Defects: escalation branch reads non-existent `created_by_id`/`assigned_to_id` (the model has `initiator`/`current_owner`), so that branch is dead (escalations use their own `_assert_case_access`, which is correct); `view_proposal` calls `obj.slots`, which doesn't exist on `DepartmentTimetableProposal`, but nothing calls it; the `download_evidence` faculty branch reads `.record` instead of `.attendance_record`, so session faculty fall back to "requester only"; `review_correction` for the Principal checks status `ESCALATED`, which isn't a valid status |
| Attendance | `attendance/services.py`: `SessionFinalizedError` for every role, `select_for_update` on the state row, invalid status rejected, `changed_records` diffs in audit | Correct. Concurrency under PostgreSQL isn't specifically tested |
| Corrections | `can('submit_correction')`, one open correction per record (partial unique index + check), row locks, stale check | Correct. HOD direct correction is enabled (policy decision pending) |
| Users | Queryset scoped to the institution; `assign_role` rule; last-admin protection; audit on create/update/delete | Correct. Hard delete of a user with audit entries will raise on PostgreSQL (the audit trigger blocks the `SET NULL` update), so expect a 500 rather than a clean error (SEC-V-08) |
| Media | Public route limited to `/media/public/` in DEBUG; Nginx `/_protected_media/` internal; correction download via `X-Accel-Redirect` when `USE_X_ACCEL_REDIRECT` | Evidence privacy achieved. Logos and escalation downloads broken (SEC-V-05, SEC-V-06) |
| Proposals | `can()` on create/edit/delete; state guard **only** in `publish_timetable_proposal`; optional version precondition | Incomplete state machine (SEC-V-01, SEC-V-04) |
| Interventions | Allowlist = student official email ∪ `student.parent_email` ∪ **all active staff in the institution**; bulk cap 100 | Unverified contacts allowed; free text to any staff (SEC-V-02) |

### Equivalent-endpoint sweep

| Endpoint family | Checked | Result |
|---|---|---|
| Proposal transitions `send_faculty_coordination`, `finalize_department`, `faculty_respond` | Code | `finalize_department` and `send_faculty_coordination` have no role check or state precondition |
| Proposal `validate_rooms` | Code | Requires status `ROOM_VALIDATION` (from `review_room_validation`) |
| Escalation directive completion | Code | `_assert_case_access` added |
| Corrections list / review | V05 | Scoped |
| Student metrics / profile / division summary | V15 | Scoped |
| `UserViewSet` destroy | Code | Audited; PostgreSQL trigger interaction untested |

## 4. New or remaining defects

| ID | Severity | Defect | Reproduction | Affected files | Recommended correction |
|---|---|---|---|---|---|
| **SEC-V-01** | **High (P0)** | The timetable workflow can be bypassed. `finalize_department` has no role check and no state precondition, so DRAFT → finalize → publish skips room validation, faculty coordination and institutional review. Faculty listed in the slots can trigger finalization | HOD: `POST /api/v1/timetable/proposals/{id}/finalize_department/` on a DRAFT → 200; then `POST …/publish/` → 200 `PUBLISHED`. Faculty (in `proposed_slots`): `finalize_department` → 200 | `timetable/views.py` (`finalize_department`, `send_faculty_coordination`), `timetable/proposal_services.py` (`finalize_department_proposal`, `send_proposal_to_faculty`) | Single transition table enforced in the service layer for every action; role check via `can()`; publish only from `INSTITUTIONAL_REVIEW` per INST-08 |
| **SEC-V-02** | **High (P0)** | Interventions still reach unverified guardians and arbitrary staff. The single-send allowlist includes the legacy unverified `student.parent_email` and every active staff email; bulk PARENT falls back to `parent_email` when no verified/consented `GuardianContact` exists | V10: faculty → `student.parent_email` (unverified) → 201; faculty → Principal with arbitrary body → 201; Principal bulk PARENT → sent to the unverified address | `notifications/intervention_views.py` (single and bulk) | Resolve recipients server-side from `recipient_type`; guardians only from `GuardianContact(is_verified=True, consent_given=True)`; staff only by assignment relationship; templated bodies |
| **SEC-V-03** | Medium (P1) | Escalation attachment `mime_type` stores the tuple returned by `validate_uploaded_evidence` (`"('application/pdf', '<sha256>')"`, ≈ 87 chars, `max_length=128`). The SHA-256 is not stored separately. Data is corrupt for every new upload | V12 | `escalations/views.py` (`UploadAttachmentView`) | Unpack `content_type, sha256 = validate_uploaded_evidence(f)`; data migration to repair rows |
| **SEC-V-04** | Medium (P1) | Optimistic concurrency is optional. Updates without `If-Match`/`version` are accepted, and the frontend never sends the header; the check isn't atomic (no lock or conditional update) | V09: PATCH without a header → 200 | `timetable/views.py` (`perform_update`), `frontend/src/lib/api.ts` | Require the precondition (428 if absent); `UPDATE … WHERE version = n` |
| **SEC-V-05** | Medium (P1, regression) | Institution logos are saved to `MEDIA_ROOT/logos/` with `logo_url=/media/logos/…`, but only `/media/public/` is served (Django DEBUG route and Nginx), so logos 404 everywhere | V11 | `institutions/views.py` (logo upload ≈ lines 490–503), `config/urls.py`, `deploy/nginx/staging.conf` | Save logos under `public/logos/`; migrate existing files and URLs |
| **SEC-V-06** | Medium (P1, regression) | Escalation attachments can no longer be retrieved: no authorised download endpoint exists, and the serializer returns `/media/private/…`, which nothing serves | V12 `file_url` | `escalations/urls.py`, `escalations/serializers.py` | Add an authorised download view (same pattern as corrections) |
| **SEC-V-07** | Medium (P1) | Existing pre-fix evidence was not migrated (R3.2): legacy escalation files remain at `escalation_evidence/%Y/%m/<original filename>`; correction files remain outside `private/` | Code; `backend/media/` layout | storage | Migration command per roadmap R3.2 |
| **SEC-V-08** | Low (P2) | On PostgreSQL the audit trigger blocks the `SET NULL` cascade when a user, or an institution referenced by audit rows, is deleted. `UserViewSet.destroy` will 500 | Code reasoning (PostgreSQL only; not executed) | `audit/migrations/0005…`, `accounts/views.py` | Replace hard delete with deactivation; catch and return 409 |
| **SEC-V-09** | Medium (P1) | Secure defaults still missing: `DEBUG` defaults to `True`, an insecure default `SECRET_KEY`, compose files ship default secrets, no CSP; token hashing (R3.4) and MFA key rotation (R3.8) not done | `config/settings.py:12-13`; `docker-compose.staging.yml` | settings, compose | Per roadmap R3.4, R3.6, R3.8 |

## 5. Dependency vulnerabilities (`npm audit`, reproduced)

Result: **9 vulnerabilities (2 moderate, 5 high, 2 critical)**, the same totals as previously reported. Classification differs from the execution tracker, which says all 9 are in the "dev/build toolchain".

| Package | Severity | Direct? | Ships in the production bundle? | Exploitability for AMS | Fix available | Priority |
|---|---|---|---|---|---|---|
| `react-router-dom` → `react-router`, `@remix-run/router` | High (×3 entries) | Direct (runtime dependency) | **Yes** | Open-redirect / external-redirect advisories in client routing; real but limited (AMS uses internal routes; exploitation needs crafted links or paths) | `react-router-dom@6.30.6` (non-major, within 6.x) | **P1 — upgrade within 6.x and run the frontend suite** |
| `postcss` | High | Direct (dev) | No (build-time) | Build-time only; risk only with untrusted CSS input | 8.5.34 (non-major) | P2 |
| `vite`, `esbuild` | High / moderate | Direct / transitive (dev) | No | Dev-server file-access issues; affects developer machines running `vite dev` on reachable interfaces | `vite@5.4.21` (non-major) | P2 |
| `vitest`, `@vitest/mocker`, `tinypool` | Critical / moderate / critical | Direct / transitive (dev) | No | Test runner / UI server only; not in production | `vitest@5.x` (**major**, needs a compatibility check) | P2 (schedule) |

No upgrades were performed (verification-only scope). Python dependencies were not audited: `pip-audit` is not installed, and running it would need a download and approval.
