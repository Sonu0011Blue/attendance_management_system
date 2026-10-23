# Architecture Decision Records (ADRs)

**System:** College Attendance Management System (AMS)
**Institution:** Government College of Engineering, Kolhapur
**Status:** `Canonical Reference`

---

## ADR-001: Modular Monolith vs Microservices Architecture
- **Status:** Accepted
- **Context:** GCOE Kolhapur requires high reliability with zero additional cloud infrastructure costs (budget: ₹0). Microservices introduce operational overhead, distributed transaction complexity, and network latency.
- **Decision:** Build a cohesive Modular Monolith in Django 5.2 with strictly decoupled domain applications (`apps/*`) and clear service boundaries.
- **Consequences:** ACID guarantees across all timetable and attendance operations within a single database instance; simplified maintenance for college IT staff.

---

## ADR-002: Passwordless Email OTP Authentication
- **Status:** Accepted
- **Context:** Faculty and staff frequently forget passwords or reuse weak credentials across institutional services, causing high support burden.
- **Decision:** Authenticate users exclusively via 6-digit numeric OTP delivered to verified institutional emails (`@gcoek.ac.in`). Enforce a 5-minute lifespan and lockout after 5 consecutive failures.
- **Consequences:** Eliminates password storage, credential spraying, and account recovery overhead. Depends on reliable outbound SMTP.

---

## ADR-003: Offline-First Client Architecture via IndexedDB
- **Status:** Accepted
- **Context:** Campus classrooms frequently experience network dead zones due to reinforced concrete structures. Faculty cannot be blocked from taking attendance due to connectivity loss.
- **Decision:** Implement client-side draft persistence using browser IndexedDB with an in-app navigation guard and background synchronization using idempotent UUID batches.
- **Consequences:** Zero attendance data loss during classroom network outages. Requires server-side conflict detection (HTTP 409) for stale replays.

---

## ADR-004: Concurrency Serialization via Advisory Locks
- **Status:** Accepted
- **Context:** When scheduling lecture sessions or timetable slots on an initially empty schedule, standard `SELECT FOR UPDATE` queries cannot lock non-existent rows, creating a Time-of-Check to Time-of-Use (TOCTOU) race condition.
- **Decision:** Implement resource-scoped advisory locking (`lock_session_schedule`): PostgreSQL `pg_advisory_xact_lock` in production and in-process mutual exclusion with a 30s timeout in SQLite development/testing.
- **Consequences:** 100% deterministic conflict prevention across concurrent workers. Verified in multi-threaded concurrency stress test (`test_timetable.py`).

---

## ADR-005: Two-Tiered Hybrid Attendance Correction Policy
- **Status:** Accepted
- **Context:** Faculty make minor clerical entry errors in classrooms that should be quickly self-corrected, while older historical changes must be protected against tampering.
- **Decision:** Enforce a strict 24-hour self-correction window (`RULE-CORR-001`). Requests submitted within 24 hours apply immediately with an audit log; older requests require explicit Head of Department (HOD) review.
- **Consequences:** Balances faculty convenience with institutional integrity and university statutory compliance.
