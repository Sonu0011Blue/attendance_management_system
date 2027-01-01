# College Attendance Management System (AMS) Documentation Hub

Welcome to the central, authoritative engineering and operational documentation repository for the **College Attendance Management System (AMS)** engineered for **Government College of Engineering (GCOE), Kolhapur**.

---

## 1. Quick Navigation by Audience

> **Current status and completion plan (2026-11-30):** see [`roadmap/`](roadmap/README.md). The system assessment, gap register and master roadmap there supersede earlier readiness claims in `06-quality/`, `10-audits/` and the release notes.

| Role / Audience | Primary Starting Point | Key Reference Documents |
|---|---|---|
| **Project Lead & Institution** | [Completion Roadmap](roadmap/README.md) | [System Assessment](roadmap/AMS_COMPLETE_SYSTEM_ASSESSMENT.md), [Gap Register](roadmap/AMS_GAP_REGISTER.md), [Institutional Action Items](roadmap/AMS_INSTITUTIONAL_ACTION_ITEMS.md), [Definition of Done](roadmap/AMS_FINAL_DEFINITION_OF_DONE.md) |
| **Evaluators & Stakeholders** | [Project Charter](PROJECT_CHARTER.md) | [Quick Demo Guide](user-guides/QUICK_DEMO_GUIDE.md), [SRS](requirements/SRS.md), [Release Notes](RELEASE_NOTES.md) |
| **Faculty Members** | [Faculty User Guide](user-guides/FACULTY_GUIDE.md) | [Quick Demo Guide](user-guides/QUICK_DEMO_GUIDE.md), [24h Corrections](requirements/FUNCTIONAL_SPECIFICATION.md#2-hybrid-attendance-correction-flow) |
| **HODs & Academic Deans** | [HOD User Guide](user-guides/HOD_GUIDE.md) | [Statutory 75% Rules](requirements/SRS.md#32-statutory-attendance-tracking--reporting), [Audit Logs](architecture/ERROR_HANDLING_AND_AUDIT.md) |
| **System Administrators** | [Admin User Guide](user-guides/ADMIN_GUIDE.md) | [Operations Runbook](operations/RUNBOOK.md), [Backup & Restore](operations/BACKUP_AND_RESTORE.md) |
| **Software Developers** | [Developer Codebase Guide](developer-guide/CODEBASE_GUIDE.md) | [Local Setup](deployment/LOCAL_SETUP.md), [Testing Guide](developer-guide/TESTING_GUIDE.md), [Feature Protocol](developer-guide/ADDING_A_FEATURE.md) |
| **DevOps & IT Cell** | [Going Live](deployment/GO_LIVE.md) | [Production Deployment Guide](deployment/PRODUCTION_DEPLOYMENT_GUIDE.md), [Readiness Audit](deployment/PRODUCTION_READINESS_AUDIT.md), [Go-Live Checklist](deployment/PRODUCTION_GO_LIVE_CHECKLIST.md), [Infra Requirements](deployment/INFRASTRUCTURE_REQUIREMENTS.md) |

---

## 2. Master Documentation Sitemap

```
docs/
├── README.md                              # This master documentation index
├── PROJECT_CHARTER.md                     # Institutional mission, scope, stakeholders, and risks
├── PROJECT_STRUCTURE.md                   # Repository directory layout and placement rules
├── RELEASE_NOTES.md                       # Version 2.2.0 release summary and quality gates
├── PROJECT_HANDOVER.md                    # Formal IT cell handover document and pending actions
├── KNOWN_LIMITATIONS.md                   # Architecture constraints and v3.0 roadmap
│
├── roadmap/                               # AUTHORITATIVE completion plan (2026-11-30 audit)
│   ├── README.md                          # Index and reading order
│   ├── AMS_COMPLETE_SYSTEM_ASSESSMENT.md  # Evidence-based assessment of the current system
│   ├── AMS_FEATURE_COMPLETION_MATRIX.md   # Subsystem-by-subsystem status with evidence
│   ├── AMS_GAP_REGISTER.md                # Prioritised P0–P3 gaps with acceptance criteria
│   ├── AMS_MASTER_IMPLEMENTATION_ROADMAP.md # Phases R0–R18, units, dependencies, effort
│   ├── AMS_MASTER_VERIFICATION_PLAN.md    # Test environments, E2E scenarios, verification matrix
│   ├── AMS_PRODUCTION_READINESS_PLAN.md   # Architecture, hosting comparison, operations
│   ├── AMS_INSTITUTIONAL_ACTION_ITEMS.md  # Decisions/resources required from the college
│   └── AMS_FINAL_DEFINITION_OF_DONE.md    # Measurable production-readiness conditions
│
├── requirements/                          # IEEE 830-Compliant Requirements Suite
│   ├── SRS.md                             # Software Requirements Specification (Stable IDs)
│   ├── FUNCTIONAL_SPECIFICATION.md        # Core flows, hybrid corrections, offline sync
│   ├── NON_FUNCTIONAL_REQUIREMENTS.md     # Performance, security, uptime, concurrency
│   ├── USER_STORIES_AND_ACCEPTANCE_CRITERIA.md # Detailed stories for Admin, HOD, and Faculty
│   ├── REQUIREMENT_TRACEABILITY_MATRIX.md # Matrix mapping requirements to code and tests
│   └── OPEN_QUESTIONS.md                  # Stakeholder open questions & decisions register
│
├── architecture/                          # Architectural Foundations & Decisions
│   ├── SYSTEM_OVERVIEW.md                 # Server-authoritative modular monolith architecture
│   ├── ARCHITECTURE_DECISION_RECORDS.md   # ADR-001 through ADR-005
│   ├── SECURITY_ARCHITECTURE.md           # Passwordless OTP, PRN masking, RBAC matrix
│   └── ERROR_HANDLING_AND_AUDIT.md        # RFC 7807 problem details and immutable audit logging
│
├── diagrams/                              # Visual Architecture & Workflows
│   └── README.md                          # 12 Complete Mermaid Diagrams (Context, Class, ERD, Sequences, DFD)
│
├── api/                                   # REST API Interface Specifications
│   ├── API_REFERENCE.md                   # Complete REST endpoints with curl examples
│   ├── API_AUTHENTICATION.md              # OTP generation, verification, and rate limits
│   ├── API_ERROR_CATALOG.md               # RFC 7807 standardized error codes and payload schemas
│   └── ENDPOINT_COVERAGE.md               # Audit matrix of 108 backend API routes
│
├── data/                                  # Data Engineering & Schema
│   ├── DATA_MODEL.md                      # High-level domain entities and relationships
│   ├── DATA_DICTIONARY.md                 # Exhaustive table fields, types, and constraints
│   └── DATABASE_INTEGRITY.md              # Baseline protection rules and referential integrity
│
├── security/                              # Security Architecture & Risk Analysis
│   ├── SECURITY_AND_PRIVACY.md            # Security policy, session handling, PRN privacy
│   └── THREAT_MODEL.md                    # STRIDE threat model and mitigation matrix
│
├── testing/                               # Quality Assurance & Verification
│   ├── TEST_STRATEGY.md                   # Testing pyramid, pytest, vitest, and playwright
│   ├── TEST_CASES.md                      # Key test suites (236 backend, 34 frontend)
│   ├── E2E_TEST_COVERAGE.md               # Playwright browser coverage (14 routes, 42 screenshots)
│   └── QUALITY_GATES.md                   # 5 automated pre-release validation gates
│
├── deployment/                            # Deployment Runbooks & Infrastructure
│   ├── PRODUCTION_READINESS_AUDIT.md      # Comprehensive production readiness verification
│   ├── INFRASTRUCTURE_REQUIREMENTS.md     # Server hardware sizing, networking, and IT checklist
│   ├── PRODUCTION_DEPLOYMENT_GUIDE.md     # Step-by-step VPS & Linux server deployment runbook
│   ├── ENVIRONMENT_VARIABLES_REFERENCE.md # Complete Twelve-Factor configuration reference
│   ├── PRODUCTION_GO_LIVE_CHECKLIST.md    # Pre-flight, execution, and acceptance checklist
│   ├── LOCAL_SETUP.md                     # Quickstart local dev environment instructions
│   ├── CONFIGURATION_REFERENCE.md         # Comprehensive environment variable reference
│   ├── STAGING_DEPLOYMENT.md              # Staging deployment topology and scripts
│   ├── PRODUCTION_DEPLOYMENT.md           # Production Nginx, Gunicorn, and PostgreSQL guide
│   └── RELEASE_CHECKLIST.md               # Pre-flight release verification checklist
│
├── operations/                            # Operational Runbooks & Maintenance
│   ├── RUNBOOK.md                         # Daily administration and service management
│   ├── BACKUP_AND_RESTORE.md              # AES-256 encrypted automated backup procedures
│   ├── TROUBLESHOOTING.md                 # Port clashes, SQLite timeout, CORS resolution
│   └── INCIDENT_RESPONSE.md               # Severity classification and incident procedures
│
├── user-guides/                           # Role-Specific End-User Manuals
│   ├── ADMIN_GUIDE.md                     # Administrative manual (students, faculty, timetable)
│   ├── HOD_GUIDE.md                       # Department head manual (approvals, statutory reports)
│   ├── FACULTY_GUIDE.md                   # Faculty manual (marking cockpit, offline drafts)
│   └── QUICK_DEMO_GUIDE.md                # 3–5 minute comprehensive evaluation script
│
├── developer-guide/                       # Engineering Contributor Guidelines
│   ├── CODEBASE_GUIDE.md                  # Subsystem map, directory layout, Shotgun CLI
│   ├── CODING_CONVENTIONS.md              # Python PEP 8, Django standards, TypeScript strictness
│   ├── ADDING_A_FEATURE.md                # 5-step Shotgun feature implementation protocol
│   └── TESTING_GUIDE.md                   # Writing and running pytest, vitest, and playwright
│
└── [Chronological Reference Archives]     # Preserved Historical Specifications
    ├── 01-requirements/                   # Requirements Baseline & Ambiguity Register
    ├── 02-architecture/                   # Architecture Overview & ADRs
    ├── 03-database/                       # Database Design & Initial ERD
    ├── 04-api/                            # API Overview & Error Models
    ├── 05-development/                    # Development Setup & Coding Standards
    ├── 06-testing/                        # Initial Testing Strategy
    ├── 07-deployment/                     # Deployment Architecture
    ├── 08-operations/                     # Troubleshooting & Maintenance
    └── 09-frontend/                       # Frontend Design System & Mockups
```

---

## 3. Core Architectural Principles

1. **Server-Authoritative Calculation**:
   - The Django backend is the single source of truth for all business logic, statutory 75% attendance calculations, and timetable conflict detection.
2. **Passwordless Security**:
   - Authentication relies strictly on 6-digit cryptographic email OTPs delivered to institutional `@gcoek.ac.in` addresses.
3. **Disconnection-Tolerant Resilience**:
   - Faculty can mark attendance offline via IndexedDB client-side drafts; synchronization uses UUID idempotency keys to guarantee at-most-once commits.
4. **Protected Baseline Invariant**:
   - The SQLite development baseline (`backend/db.sqlite3`) is strictly protected against unintended migrations or modifications (SHA-256: `2F5E417DB92A408412F1B08652501DDA2FE19D191A7B694B67228D5065802293`).
