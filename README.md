# Attendance Management System

A college-focused attendance management platform intended for real institutional deployment.

---

## 1. Project Purpose

The **Attendance Management System (AMS)** is an institutional web platform designed for colleges and universities to reliably record lecture-level student attendance, track syllabus topic coverage, monitor statutory attendance thresholds (e.g., 75%), notify deficient students, and generate formal academic reports (A4 printable PDFs and Microsoft Word exports) for administrative workflows.

This is a production-grade institutional platform engineered to maintain high data integrity, strict auditability, and role-based operational controls.

---

## 2. Current Development Status

- **Phase:** **Requirements Intake & Baseline Formulation**
- **Status:** The repository has undergone a clean restart. Preliminary draft specifications, document scripts, and prototype UI screens (v0.1) have been relocated to `archive/previous-version/`.
- **Active Focus:** Integrating confirmed college requirements into the formal requirements specification (`docs/requirements/`) prior to architectural design and implementation.
- **Reference:** See [`docs/PROJECT_RESTART.md`](docs/PROJECT_RESTART.md) and [`docs/decisions/ADR-0001-project-restart-and-clean-baseline.md`](docs/decisions/ADR-0001-project-restart-and-clean-baseline.md).

---

## 3. Repository Structure

```text
attendance_management_system/
│
├── docs/                      # Central documentation repository
│   ├── README.md              # Documentation index and conventions
│   ├── PROJECT_RESTART.md     # Archival record and baseline restart notice
│   ├── requirements/          # Confirmed college requirements and SRS
│   ├── architecture/          # High-level architecture, components, and workflows
│   ├── database/              # Schema design, data dictionaries, and migrations
│   ├── frontend/              # UI specifications, component hierarchy, and design
│   ├── api/                   # Interface contracts, OpenAPI specs, and endpoints
│   ├── deployment/            # Docker, environment configuration, and server setups
│   └── decisions/             # Architecture Decision Records (ADRs)
│
├── archive/                   # Preserved historical materials (reference only)
│   └── previous-version/      # v0.1 preliminary drafts, build scripts, UI mockups
│
├── .gitignore                 # Repository ignore rules (secrets, builds, caches)
└── README.md                  # Project root overview (this document)
```

*(Implementation directories such as `backend/`, `frontend/`, and `tests/` will be established once the technology stack and architecture are formally ratified).*

---

## 4. High-Level Architecture Placeholder

The system architecture will follow a modular, tiered pattern:

1. **Client / Presentation Layer:** Responsive web portal tailored for Students, Faculty, and Academic Administrators.
2. **Application / Service Layer:** Robust API backend managing business logic, attendance rules, topic tracking, and calculation engines.
3. **Data Layer:** Relational database with strict referential integrity, constraints, and audit logging.
4. **Integration Services:** College SMTP email relay for threshold alerts and document generation engines for A4/DOCX reporting.

*Full architectural specifications will be documented in [`docs/architecture/`](docs/architecture/) after requirements sign-off.*

---

## 5. Development Setup Placeholder

*Instructions will be populated once the technology stack is finalized.*

Expected baseline requirements:
- Python 3.11+ / Node.js LTS (as determined by architecture)
- Relational Database Engine (PostgreSQL recommended for production)
- Git for version control

---

## 6. How to Run the Project (Once Implemented)

Detailed instructions for starting the backend API service, frontend development server, background workers, and database migrations will be provided here once the core components are structured.

---

## 7. Testing Instructions (Once Tests Exist)

Testing conventions will enforce high test coverage across:
- **Unit Tests:** Business logic, threshold percentage calculations, and permission checks.
- **Integration Tests:** Attendance submission, lecture creation, and report generation workflows.
- **API Tests:** Endpoint contract validation and authentication boundaries.

Commands to execute the test suite will be documented as the test framework is installed.

---

## 8. Documentation Location

All active project documentation is centrally maintained in the [`docs/`](docs/) directory.

---

## 9. Development & Governance Conventions

- **Engineering Progression:**
  $$\text{Requirements} \longrightarrow \text{Updated Blueprint/SRS} \longrightarrow \text{Architecture} \longrightarrow \text{Database} \longrightarrow \text{Backend} \longrightarrow \text{Frontend} \longrightarrow \text{Testing} \longrightarrow \text{Deployment}$$
- **No Premature Coding:** Feature implementation occurs only after requirements and data models are documented and reviewed.
- **Historical Material:** Anything in `archive/previous-version/` is historical reference only and not the source of truth for new development.
- **Security First:** Never commit credentials, tokens, or `.env` files. Maintain clean commit hygiene.
