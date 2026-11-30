# AMS — Institutional Action Items

Assessment date: 2026-11-30

This is the practical checklist of what the college, the IT department, the administrators and the developers must provide or decide. **Developers must not invent these policies.** Until a decision is recorded, development proceeds with the stated *interim default*. Interim defaults are chosen so they can be changed later without data loss.

Record each decision (date, decision, approver) in `docs/requirements/OPEN_QUESTIONS.md` and link it here.

**Legend — When needed:** the roadmap phase that is blocked (see [Roadmap](AMS_MASTER_IMPLEMENTATION_ROADMAP.md)).

---

## A. Policy decisions (Academic leadership / Principal)

| ID | Decision needed | Why it is needed | Who should provide it | When needed | Interim default — what can proceed | What cannot proceed without it |
|---|---|---|---|---|---|---|
| **INST-02** | Single-institution deployment (GCOEK only) or a multi-institution platform | Drives the tenant model, `PLATFORM_ADMIN` role and onboarding UI | Principal + project sponsor | R1 (week 2) | **Single institution**, tenant checks fail-closed, platform features hidden | Final removal or retention of platform features |
| **INST-05** | Attendance policy: threshold (75%?), whether the comparison uses unrounded values, display rounding, how "no sessions yet" is shown, and recognised statuses (Present/Absent only, or also OD, Medical, Condonation) | Calculation correctness and consistency across all reports | Academic council / Principal | R2 end, R4 start (week 6) | Threshold 75.00 from the institution setting; compare on the unrounded value; show "N/A" for zero sessions; binary statuses | Calculation spec sign-off (R4.1); extended statuses (R2.9) |
| **INST-10** | Correction approval policy: window length (24 working hours?), measured from when, whether HODs may correct directly, whether Admin may, whether a second approver is needed | Data integrity of the statutory register | HOD committee + Principal | R2 (week 5) | 24 working hours from finalization; HOD direct correction **disabled** (HOD approves faculty requests only); Admin no direct correction | R2.5 final behaviour |
| **INST-04** | Faculty Adviser / Class Coordinator: one per division? per batch? who assigns? what can an adviser see and do? | Escalations, communications and adviser dashboards | HODs | R6 (week 9) | One adviser per division assigned by the HOD; read access to advised students | R6.1, adviser permissions in the matrix |
| **INST-08** | Timetable process: who publishes (HOD, Institute Office, Principal), whether institutional review is mandatory, how cross-department disputes are resolved | Workflow state machine (R7) | Principal + Timetable committee | R7 (week 11) | HOD finalizes → Institute Office review → Principal (or delegate) publishes; disputes to the Principal | R7.1 transition table sign-off |
| **INST-09** | Who maintains academic master data (programs, divisions, subjects, assignments): Admin only, or HODs for their department | Permission matrix | Principal | R1 (week 2) | Admin creates; HOD edits own-department subjects and assignments | Matrix sign-off (R1.1) |
| **INST-11** | Audit log visibility: Admin/Principal institution-wide; HOD own department; Institute Office — yes or no? | Privacy of the audit trail | Principal | R1 | Institute Office: **no** audit access | Matrix sign-off |
| **INST-07** | Academic calendar (terms, holidays, exam weeks) and period grid (period times, breaks, lab blocks) | Session generation, correction windows, frontend timetable grid | Academic office | R6 (week 9) | Weekends excluded only; period grid entered manually by the Admin | Correct correction windows across holidays; removal of the static frontend catalog |
| **INST-20** | Escalation routing and deadlines | Escalation workflow | Principal / HODs | R9 | Teacher → Adviser → HOD → Principal; 7-day default deadline | R9.2/R9.4 sign-off |
| **INST-06** | Authentication policy: OTP lifetime and attempts; session idle/absolute timeout; MFA mandatory for which roles | Account security; resolves the documentation/code conflict (RC-02) | IT cell + Principal | R3 (week 5) | OTP 10 min / 3 attempts / 3 requests per 15 min; idle 8 h, absolute 7 days; MFA mandatory for Admin and Principal | R3.4/R3.5 final values |

## B. Data and content (Academic office, departments)

| ID | Item | Why | Provider | When | Can proceed without | Cannot proceed without |
|---|---|---|---|---|---|---|
| **INST-03** | Official student, faculty and subject datasets (format, field definitions, data owner) | Imports, UAT, go-live | Academic office, departments | R6 dry-run (week 9); R15 load | Development with synthetic data (`docs/demo-data/`) | Import dry-run on real data; UAT; launch |
| **INST-12** | Guardian contact verification process and the lawful basis/consent for contacting guardians | Prevent contacting unverified addresses; privacy | Academic office + legal adviser | R8 (week 14) | Guardian messaging disabled; student and staff messaging only | Any guardian communication |
| **INST-18** | Official report layouts (sample PDFs/Word files), signatories, crest usage | Statutory reports | Academic cell | R11 (week 18) | Current A4 layouts | Report sign-off (GAP-RPT-02) |
| **INST-19** | Authoritative room inventory (rooms, capacities, types, facilities, owners) | Room validation | Institute Office | R7 (week 11) | Demo rooms | Real timetable validation; UAT |

## C. Infrastructure (College IT / administration)

| ID | Item | Why | Provider | When | Can proceed without | Cannot proceed without |
|---|---|---|---|---|---|---|
| **INST-01** | Hosting allocation (on-premise server, VPS or managed cloud) and whether persistent background processes and Redis are allowed | Production topology; resolves RC-01 (Celery vs polling) | Administration + IT | Decision by R8 (week 14); server by R15 (week 21) | All development; local and compose staging | Staging deployment; final dispatch mode |
| **INST-21** | Domain/subdomain (e.g. `ams.gcoek.ac.in`, `ams-staging.gcoek.ac.in`) and DNS changes | Access, TLS, email authentication | IT network admin | R15 | Local staging | Public staging/production |
| **INST-22** | TLS certificate approach (Let's Encrypt or institutional CA) | HTTPS | IT | R15 | — | Staging/production with real users |
| **INST-13** | Institutional email: SMTP relay or provider, sender address, SPF/DKIM/DMARC, sending limits, bulk-communication policy (who may bulk-send, maximum recipients per request) | OTP delivery and notifications | IT + Principal | R8 (week 14) | locmem/console/sink; staging override | Real OTP login on staging; launch |
| **INST-23** | Network and server access: firewall rules, SSH access policy, VPN, who holds root | Deployment and operations | IT | R15 | — | Staging deployment |
| **INST-14** | Backup and disaster-recovery ownership: off-host storage location, retention, who runs and witnesses restore drills, RPO/RTO targets | Data preservation | Administration + IT | R11 (week 18) | Scripts and drills on staging-like environments | Production readiness sign-off |
| **INST-15** | Custody of encryption keys (MFA secret key, backup key): who holds them, escrow, rotation schedule | Losing the MFA key locks out MFA users; losing the backup key makes backups unusable | Principal + IT | R3 (week 5) design; R15 custody | Development keys | Production key generation |

## D. Governance, legal and acceptance

| ID | Item | Why | Provider | When | Can proceed without | Cannot proceed without |
|---|---|---|---|---|---|---|
| **INST-16** | Data retention policy for attendance, corrections, audit logs, communications, evidence files, backups and logs | Long-term preservation without unlawful over-retention; **no routine deletion of attendance history without this policy** | Administration + legal adviser | R13 (week 19) | Retain everything; no deletion features | Any archival or deletion feature; log retention settings |
| **INST-17** | Legal/privacy review of AMS against the Digital Personal Data Protection Act, 2023 and applicable rules, plus any university/state requirements (privacy notice, purpose limitation, guardian data, breach notification, data-principal requests) | Technical controls alone don't establish compliance | Institution's legal adviser | R13 (week 19) | Technical privacy controls | Go-live |
| **INST-24** | Authorised administrators and role holders (names, institutional emails), plus a quarterly access-review owner | Account provisioning; least privilege | Principal | R15 | Demo accounts on disposable DBs | Staging with real users |
| **INST-25** | UAT participants per role, pilot department, acceptance criteria approval, go-live approval authority | Institutional acceptance | Principal | R16 (week 22) | — | UAT and launch |

---

## E. Developer responsibilities (for clarity)

| Responsibility | Phase |
|---|---|
| All engineering in R0–R13, using interim defaults and keeping decisions configurable | R0–R13 |
| Draft documents for institutional sign-off: authorization matrix, calculation spec, timetable transition table, retention configuration options, privacy data inventory | R1, R4, R7, R13 |
| Sizing support, deployment scripts, runbooks, training material | R14–R16 |
| Never purchase services, create production credentials, send real institutional emails, or deploy without explicit written approval | Always |
| Never modify, migrate, seed or test against `backend/db.sqlite3` | Always |

## F. Decision tracker (to be maintained)

| ID | Status | Decision | Approved by | Date |
|---|---|---|---|---|
| INST-01 … INST-25 | Open | — | — | — |
