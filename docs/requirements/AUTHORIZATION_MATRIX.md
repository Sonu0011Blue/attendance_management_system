# Authoritative Role–Permission & Scope Matrix (R1.1)

**Status:** Drafted for institutional sign-off (INST-02, INST-09, INST-10, INST-11).
**Default Enforcement Model:** Single-institution, **fail-closed** (`apps/common/policy.py`). Any missing `institution` or `department` scope attribute on an actor or target object denies access (`403 Forbidden`), except `PLATFORM_ADMIN` on explicitly global platform endpoints.

## 1. Roles & Scope Dimensions

| Role | Scope Dimension | Notes |
|---|---|---|
| `PLATFORM_ADMIN` | Global (cross-institution) | Platform administration only; cannot be assigned by `ADMIN`. |
| `ADMIN` | Own `institution` | Institution Administrator; cannot assign `PLATFORM_ADMIN`. |
| `PRINCIPAL` | Own `institution` | Institutional executive oversight, escalations, and analytics. |
| `INSTITUTE_OFFICE` | Own `institution` | Room inventory, timetable room validation, academic operations. |
| `HOD` | Own `institution` + own `department` | Department-scoped leadership; cannot access or mutate other departments. |
| `FACULTY` | Own `institution` + assigned sessions/divisions/subjects | Teaching faculty; Faculty Adviser (`is_primary` / explicit adviser assignment) extends view/escalation scope to advised divisions. |

## 2. Resource × Action × Role × Scope Matrix

| Resource | Action | `FACULTY` | `HOD` | `INSTITUTE_OFFICE` | `PRINCIPAL` | `ADMIN` | `PLATFORM_ADMIN` |
|---|---|---|---|---|---|---|---|
| **LectureSession / Roster** | Read (`view_session`) | Assigned session (`session.faculty == user`) | Own department | Own institution | Own institution | Own institution | Global |
| **Attendance (Draft / Initialize / Sync)** | Write (`write_attendance_draft`) | Assigned session only, while `DRAFT` | Deny (`403`) *(unless INST-10 substitute)* | Deny (`403`) | Deny (`403`) | Deny (`403`) | Deny (`403`) |
| **Attendance (Finalized)** | Direct write | **Deny (`409 USE_CORRECTION_WORKFLOW`) for ALL roles** | **Deny (`409`)** | **Deny (`409`)** | **Deny (`409`)** | **Deny (`409`)** | **Deny (`409`)** |
| **Correction Request** | Submit (`submit_correction`) | Assigned session faculty only | Own department (`HOD_DIRECT` if INST-10 allows, else `403`) | Deny (`403`) | Deny (`403`) | Deny (`403`) | Deny (`403`) |
| **Correction Request** | Review (`approve` / `reject` / `request_info`) | Deny (`403`) | Own department only | Deny (`403`) | Own institution (if escalated) | Deny (`403`) | Deny (`403`) |
| **Correction Evidence** | Download (`download_evidence`) | Requesting faculty / session faculty | Own department | Deny (`403`) | Own institution | Own institution | Global |
| **Students / History / Metrics** | Read (`view_student`) | Taught or advised divisions (own inst) | Own department | Own institution | Own institution | Own institution | Global |
| **Reports (Division / Subject / Statutory)** | Read (`view_report`) | Taught or advised divisions | Own department | Own institution | Own institution | Own institution | Global |
| **Reports (Executive / Institutional)** | Read (`view_executive_report`) | Deny (`403`) | Deny (`403`) | Deny (`403`) | Own institution | Own institution | Global |
| **Academic Master Data** (Programs, Semesters, Divisions, Subjects, Faculty Assignments) | Read | Own institution | Own institution | Own institution | Own institution | Own institution | Global |
| **Academic Master Data** | Write | Deny (`403`) | Own department only | Deny (`403`) | Deny (`403`) | Own institution | Global |
| **Rooms** | Read / Write | Read (own inst) | Read (own inst) | Read & Write (own inst) | Read (own inst) | Read & Write (own inst) | Global |
| **Timetable Proposals** | List / Read | Proposals containing own slots (own inst) | Own department | Own institution | Own institution | Own institution | Global |
| **Timetable Proposals** | Create / Edit / Delete (`DRAFT`) | Deny (`403`) | Own department only | Deny (`403`) | Deny (`403`) | Own institution | Global |
| **Timetable Proposals** | Faculty slot response | Own slots only during `FACULTY_COORDINATION` | Deny (`403`) | Deny (`403`) | Deny (`403`) | Deny (`403`) | Deny (`403`) |
| **Timetable Proposals** | Room validation | Deny (`403`) | Deny (`403`) | Own institution (`ROOM_VALIDATION`) | Deny (`403`) | Own institution | Global |
| **Timetable Proposals** | Publish | Deny (`403`) | Own dept from `DEPARTMENT_FINALIZATION` (per INST-08) | Own inst from `INSTITUTIONAL_REVIEW` | Own inst from `INSTITUTIONAL_REVIEW` | Own inst from `INSTITUTIONAL_REVIEW` | Global |
| **Notifications / Interventions** | Send (`send_intervention`) | Taught/advised students, server-resolved contacts only | Own dept students, server-resolved contacts only | Deny (`403`) | Own inst students, server-resolved contacts only | Own inst students | Deny (`403`) |
| **Escalation Cases** | Read / Comment / Upload / Transition | Case creator, assignee, or advised-division adviser | Own department cases | Assigned cases (own inst) | Own institution cases | Own institution cases | Global |
| **Audit Logs** | Read (`view_audit`) | Deny (`403`) | Own department only | Deny (`403`) *(pending INST-11)* | Own institution only | Own institution only | Global |
| **Users & Roles** | List / Create / Update / Deactivate | Deny (`403`) | Deny (`403`) | Deny (`403`) | Deny (`403`) | Own institution; **cannot assign `PLATFORM_ADMIN`**; cannot deactivate last active `ADMIN` | Global; can assign `PLATFORM_ADMIN` |
| **Institutions (Tenant Management)** | Create / Update / Delete | Deny (`403`) | Deny (`403`) | Deny (`403`) | Deny (`403`) | Read own only | Global |

## 3. Institutional Sign-Off (Pending)

| Decision ID | Topic | Interim Default | Sign-off Owner | Status |
|---|---|---|---|---|
| INST-02 | Single vs Multi-tenant | Single institution, fail-closed | Principal / IT | Pending |
| INST-09 | Master data write authority | HOD own-dept + Admin own-inst | Principal / Admin | Pending |
| INST-10 | HOD direct correction & substitute marking | HOD cannot overwrite finalized attendance; corrections via workflow | Principal / Academic Cell | Pending |
| INST-11 | Audit log visibility for Institute Office | Denied (`403`) for Institute Office; HOD own-dept only | Principal / Admin | Pending |
