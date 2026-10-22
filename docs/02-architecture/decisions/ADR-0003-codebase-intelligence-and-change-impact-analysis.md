# ADR-0003: Codebase Intelligence, Knowledge Graph, and Change Impact Analysis

- **Decision ID:** ADR-0003
- **Date:** 2026-10-22
- **Status:** Accepted

---

## Context

As the College Attendance Management System matured across full-stack implementations (Django REST Framework, React/TypeScript SPA, IndexedDB offline persistence, PostgreSQL staging, and automated reporting), navigating cross-cutting dependencies became increasingly complex for human developers and autonomous AI coding agents (such as Antigravity).

Specifically:
1. Modifying core statutory services (e.g. `calculate_student_attendance` or `record_roster_attendance`) risks breaking dependent report views, division transfer policies, or laboratory batch isolation without immediate developer awareness.
2. Changes to API serializers or viewsets may invalidate client endpoints or IndexedDB offline sync models without clear impact warnings.
3. Repetitive manual prompts were required to remind agents about the protected SQLite database invariants, secret exclusion rules, role boundaries, and relevant test commands.

A documentation-only approach is insufficient because plain markdown docs become stale as code evolves. A standalone heavy graph database (such as Neo4j or an external vector store) introduces unwarranted operational overhead and network dependencies for local development.

---

## Decision

Implement an in-repo, zero-external-dependency Codebase Intelligence System comprising:

1. **Canonical Entity-Relationship Data Model (`scripts/codebase/model.py`)**:
   - Represents modules, files, classes, functions, REST endpoints, React components, database models, migrations, business rules, configuration variables, and tests.
   - Categorizes relationship confidence into `STATIC` (deterministic AST parsing), `FRAMEWORK` (Django URLs/ViewSets/Models), `CURATED` (formal institutional rules), and `INFERRED` (heuristic associations).

2. **Searchable Codebase Index (`scripts/codebase/indexer.py`)**:
   - Parses Python files via standard library `ast` and frontend TypeScript files via regex tokenization.
   - Extracts symbol locations, docstrings, API routes, and maps frontend components to backend endpoints.
   - Exports deterministic snapshot to `.codebase/index.json`.

3. **Knowledge Graph (`scripts/codebase/knowledge_graph.py`)**:
   - Assembles an architectural model of the entire system across 10 institutional domains.
   - Encodes end-to-end execution flows (attendance submission, OTP authentication, offline sync, statutory calculation, and student import).
   - Exports to `.codebase/knowledge_graph.json` and generates architectural Mermaid diagrams.

4. **Shotgun Graph — Change Impact Analysis (`scripts/codebase/impact.py`)**:
   - Computes the direct and transitive blast radius of any proposed file, symbol, database model, or statutory rule change up to depth N.
   - Evaluates reviewable change-risk scores (`LOW`, `MEDIUM`, `HIGH`, `CRITICAL`) with explicit justifications.
   - Recommends prioritized, exact pytest commands to execute.

5. **Automated Verification & CI (`scripts/codebase/validate.py`)**:
   - Verifies graph schema, deterministic rebuilding, zero secret leakage, and the protected SQLite database invariant.
   - Tested automatically under `backend/tests/test_codebase_intelligence.py`.

---

## Alternatives Considered

- **External Vector Database / Semantic Code Search:**
  *Rejected because:* Introduces third-party API keys, heavy dependencies, nondeterministic search results, and complex offline setup.
- **Manual Dependency Documentation:**
  *Rejected because:* Manually written dependency lists rapidly drift and fail to identify exact test suites.
- **Pure Dependency Graph (Call Graph only):**
  *Rejected because:* Pure call graphs fail to link statutory business rules, frontend UI callers, and architectural risk policies to code.

---

## Consequences

- **Positive:**
  - AI agents and developers can instantly query the blast radius and risk rating before making edits (`python scripts/codebase/cli.py impact --symbol <name>`).
  - Automated tests covering affected modules are explicitly identified and prioritized.
  - Zero third-party dependencies required; operates entirely using Python standard library.
  - Integrated into pytest and CI to prevent staleness.
- **Negative / Limitations:**
  - Dynamic runtime reflection (`getattr`, dynamic dispatch) cannot be captured with 100% certainty via static AST analysis alone, requiring clear confidence labeling (`[INFERRED]`).
