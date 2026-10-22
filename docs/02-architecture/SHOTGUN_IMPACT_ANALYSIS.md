# Shotgun Graph — Change Impact Analysis Architecture
## College Attendance Management System

### 1. Purpose & Core Question

The **Shotgun Graph** is the change-impact analysis engine of the College Attendance Management System. It answers:

> *"If I modify this component, function, API endpoint, database model, configuration value, or business rule, what else might be affected, which other files might need updating, and which tests should be run?"*

It shifts the engineering paradigm from reactive debugging to **predictive change planning** by calculating the potential blast radius of proposed modifications before writing code.

---

### 2. Multi-Tier Impact Traversal Architecture

```
                  +-------------------------+
                  |  Target (Symbol / File) |
                  +------------+------------+
                               |
               +---------------+---------------+
               |                               |
       (Outgoing Edges)                 (Incoming Edges)
     Direct Dependencies               Direct Dependents
  [What Target Relies Upon]        [What Relies Upon Target]
               |                               |
        Confidence Badge               Transitive Breadth-First
  [STATIC | FRAMEWORK | CURATED]        Search (Depth 2..N)
                                               |
                                     +---------+---------+
                                     |                   |
                                API Endpoints    Frontend Consumers
                                     |                   |
                              Database Models     Business Rules
                                     |                   |
                              Relevant Tests    Validation Commands
```

#### Traversal Depth & Layers:
1. **Target Resolution**: Normalizes input from file paths, symbol names, model identifiers, API routes, or statutory rule codes into a canonical graph entity.
2. **Direct Dependencies (Outgoing)**: Inspects what the target component calls or imports, with explicit confidence scoring.
3. **Direct Dependents (Incoming)**: Identifies files, views, services, or UI components that directly import or invoke the target.
4. **Indirect Dependents (Transitive closure)**: Traverses callers-of-callers up to configurable depth (default: 3 layers) to uncover ripple effects across the application.
5. **Cross-Layer Domain Synthesis**:
   - Maps backend endpoints to frontend React components and stores calling them.
   - Maps database models to active migrations and dependent foreign-key models.
   - Maps statutory rules to formal verification test cases.

---

### 3. Reviewable Change-Risk Assessment

The risk classification is governed by deterministic, transparent institutional rules rather than opaque AI generation:

| Level | Badge | Trigger Conditions | Action Required |
|---|---|---|---|
| **CRITICAL** | `[CRITICAL RISK]` | Touching database schema migrations, passwordless OTP credentials (`EmailOTP`), cryptographic keys (`SECRET_KEY`), primary database config (`DATABASE_URL`), or bulk student rollover (`rollover_academic_year`). | Deep impact inspection, preflight database backups, and mandatory execution of security regression test suite. |
| **HIGH** | `[HIGH RISK]` | Touching statutory 75% calculation (`calculate_student_attendance`), attendance roster finalization (`record_roster_attendance`), offline sync conflict resolution, role permission checks (`IsFaculty`, `IsHOD`), or core models (`AttendanceRecord`, `LectureSession`). | Run full domain pytest suite, verify division-transfer and lab-batch test cases, execute Django system checks. |
| **MEDIUM** | `[MEDIUM RISK]` | Modifying shared serializers, timetable collision detection, report generators, or components with 3+ direct callers. | Run targeted test suites and verify frontend build compilation. |
| **LOW** | `[LOW RISK]` | Modifying isolated UI presentation widgets, styling classes, or standalone helper functions with single callers. | Standard linting and targeted unit test run. |

---

### 4. Confidence Badge Legend

Every reported relationship is explicitly labeled with its extraction certainty:

- `[STATIC]`: Discovered with 100% mathematical certainty via Python standard library `ast` parsing.
- `[FRAMEWORK]`: Discovered via Django URL routing, DRF ViewSet actions, or model field declarations.
- `[CURATED]`: Explicit institutional invariant, statutory rule mapping, or architectural decision.
- `[INFERRED]`: Heuristic association (e.g. dynamic URL interpolation in TypeScript). Clearly flagged with confidence < 1.0.

---

### 5. CLI Usage Examples

```bash
# Analyze impact on a domain calculation service
python scripts/codebase/cli.py impact --symbol calculate_student_attendance

# Analyze impact on an API view file
python scripts/codebase/cli.py impact --file backend/apps/attendance/views.py

# Analyze impact on a core database model
python scripts/codebase/cli.py impact --model LectureSession

# Analyze impact on a statutory institutional rule
python scripts/codebase/cli.py impact --rule RULE-ATT-001

# Machine-readable output for CI / tools
python scripts/codebase/cli.py impact --symbol EmailOTP --json
```
