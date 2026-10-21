# System Documentation Hub

Welcome to the authoritative engineering documentation repository for the **College Attendance Management System (AMS)**.

The documentation is organized in a natural, chronological engineering order — from requirements baseline to architecture, database schemas, API contracts, local development, test strategies, deployment, operations, and frontend design.

---

## Documentation Navigation Index

```
docs/
├── README.md                              # This master documentation index
│
├── 01-requirements/                       # Requirements Baseline & Scope
│   ├── README.md
│   ├── REQUIREMENTS_BASELINE.md           # Authoritative frozen requirements (v2.0)
│   ├── AMBIGUITY_REGISTER.md              # P0–P3 open items and assumptions register
│   └── REQUIREMENTS_TRACEABILITY.md       # Matrix linking requirements to code and tests
│
├── 02-architecture/                       # System Topology & Decisions
│   ├── README.md
│   ├── SYSTEM_ARCHITECTURE.md             # Server-authoritative modular monolith topology
│   ├── TECHNOLOGY_STACK.md                # Consolidated tech stack evaluation and rationale
│   ├── AUTHENTICATION_ARCHITECTURE.md     # Passwordless Email OTP & rate-limiting specs
│   ├── OFFLINE_SYNC_ARCHITECTURE.md       # Offline roster caching & idempotent synchronization
│   └── decisions/                         # Architecture Decision Records (ADRs)
│       ├── README.md
│       ├── ADR-0001-project-restart-and-clean-baseline.md
│       └── ADR-0002-technology-stack.md
│
├── 03-database/                           # Data Models & Schemas
│   ├── README.md
│   ├── DATABASE_DESIGN.md                 # Entity specifications, fields, and constraints
│   ├── ERD.md                             # Mermaid Entity-Relationship Diagram
│   └── DATA_OWNERSHIP.md                  # Institutional ERP boundary vs AMS domain
│
├── 04-api/                                # Interface Specifications
│   ├── README.md
│   ├── API_OVERVIEW.md                    # REST principles, headers, pagination, auth
│   ├── API_CONTRACTS.md                   # Canonical endpoint definitions and JSON payloads
│   └── ERROR_MODEL.md                     # Standardized HTTP error formats
│
├── 05-development/                        # Developer Onboarding
│   ├── DEVELOPMENT_SETUP.md               # Step-by-step local setup for Python/Django and React/Vite
│   ├── CODING_STANDARDS.md                # Python/Django and React/TS conventions
│   └── CONTRIBUTING.md                    # Contributor workflow and PR guidelines
│
├── 06-testing/                            # Quality Assurance
│   ├── TEST_STRATEGY.md                   # Testing methodology and boundary conditions
│   └── BACKEND_TEST_PLAN.md               # Automated pytest suite register (29 tests)
│
├── 07-deployment/                         # Production Infrastructure
│   ├── DEPLOYMENT.md                      # Hostinger Linux VPS, Nginx, Gunicorn, systemd
│   ├── HOSTINGER_REQUIREMENTS.md          # Hostinger tier assessment and IT checklist
│   └── BACKUP_RECOVERY.md                 # Daily automated pg_dump and disaster recovery
│
├── 08-operations/                         # Runbooks & Support
│   ├── TROUBLESHOOTING.md                 # Diagnostic matrix for common errors
│   └── MAINTENANCE.md                     # Routine maintenance, outbox cron, semester rollover
│
├── 09-frontend/                           # Client Application & UI Designs
│   ├── README.md                          # React 18 prototype architecture and screen inventory
│   └── designs/                           # 14 high-fidelity PNG mockups (Claude design export)
│
└── archive/                               # Historical Materials & Preserved Lineage
    ├── README.md                          # Historical archive context guide
    ├── PROJECT_RESTART.md                 # Record of September 27, 2026 clean restart
    ├── TECHNOLOGY_ARCHITECTURE_DECISION.md # Detailed 17-factor architecture evaluation matrix
    └── previous-version/                  # Preliminary v0.1 SRS, generators, and stitch prototypes
```

---

## Authoritative Baseline Principles

1. **Single Source of Truth:** For every domain, consult the designated authoritative document above before making changes.
2. **Server-Authoritative:** Calculations, access permissions, and timetable clash checks are executed strictly on the backend.
3. **Conservative Lifecycle:** The system never guesses unmarked students; unrecorded rosters produce `INCOMPLETE_RECORDS` requiring human resolution.
4. **Zero Untracked Changes:** All post-finalization modifications create permanent, append-only audit entries.
