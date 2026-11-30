"""
Codebase Knowledge Graph Engine for College Attendance Management System.

Models applications, modules, files, classes, functions, database models, API endpoints,
business rules, user roles, background tasks, docker services, documentation, and tests,
along with their directed relationships and execution flows.
"""

from __future__ import annotations

import json
import sys
from pathlib import Path
from typing import Any, Dict, List, Optional, Set

REPO_ROOT = Path(__file__).resolve().parent.parent.parent
if str(REPO_ROOT) not in sys.path:
    sys.path.insert(0, str(REPO_ROOT))

from scripts.codebase.indexer import CodebaseIndexer, rebuild_index
from scripts.codebase.model import (
    CodebaseGraph,
    Confidence,
    Entity,
    EntityType,
    RelationType,
    Relationship,
    RiskLevel,
)
from scripts.codebase.rules_catalog import BUSINESS_RULES

REPO_ROOT = Path(__file__).resolve().parent.parent.parent


DOMAINS = {
    "attendance": {
        "title": "Attendance & Rosters",
        "description": "Daily lecture rosters, status marking, conservative finalization, and statutory calculations.",
        "apps": ["backend/apps/attendance"],
        "frontend": ["frontend/src/pages/faculty/TakeAttendance.tsx", "frontend/src/store/AppStore.tsx"],
    },
    "accounts": {
        "title": "Authentication & RBAC",
        "description": "Passwordless email OTP login, token management, rate limiting, and role isolation.",
        "apps": ["backend/apps/accounts"],
        "frontend": ["frontend/src/pages/auth/Login.tsx"],
    },
    "timetable": {
        "title": "Timetable & Sessions",
        "description": "Lecture scheduling, room assignments, collision detection, and semester session generation.",
        "apps": ["backend/apps/timetable", "backend/apps/rooms"],
        "frontend": ["frontend/src/pages/faculty/Timetable.tsx", "frontend/src/pages/admin/TimetableSetup.tsx"],
    },
    "corrections": {
        "title": "Attendance Corrections & Approvals",
        "description": "24-hour faculty self-service corrections and HOD multi-tier approval workflow.",
        "apps": ["backend/apps/corrections"],
        "frontend": ["frontend/src/pages/faculty/MyCorrections.tsx", "frontend/src/pages/hod/Approvals.tsx"],
    },
    "synchronization": {
        "title": "Offline Synchronization",
        "description": "IndexedDB local draft storage, idempotent batch synchronization, and conflict resolution.",
        "apps": ["backend/apps/synchronization"],
        "frontend": ["frontend/src/lib/offlineStorage.ts", "frontend/src/store/AppStore.tsx"],
    },
    "academics": {
        "title": "Academic Structure & Rollover",
        "description": "Departments, programs, academic years, semesters, divisions, batches, and annual rollover.",
        "apps": ["backend/apps/academics"],
        "frontend": ["frontend/src/pages/admin/"],
    },
    "students": {
        "title": "Students & Enrollment",
        "description": "Student profiles, PRN identity, division assignments, and bulk CSV import.",
        "apps": ["backend/apps/students"],
        "frontend": ["frontend/src/pages/admin/StudentsImport.tsx"],
    },
    "reports": {
        "title": "Reporting & Statutory Exports",
        "description": "Deficiency lists, statutory CSV/PDF exports, and aggregate attendance analytics.",
        "apps": ["backend/apps/reports"],
        "frontend": ["frontend/src/pages/hod/Reports.tsx"],
    },
    "notifications": {
        "title": "Notifications & Alerts",
        "description": "Attendance deficiency warnings, email dispatch outbox, and Resend SMTP transport.",
        "apps": ["backend/apps/notifications"],
        "frontend": [],
    },
    "audit": {
        "title": "Audit Logging",
        "description": "Immutable security and data change audit trail.",
        "apps": ["backend/apps/audit"],
        "frontend": ["frontend/src/pages/admin/AuditLog.tsx"],
    },
}

EXECUTION_FLOWS = {
    "attendance_submission": {
        "title": "Live Faculty Attendance Submission Flow",
        "description": "End-to-end journey from faculty UI marking to atomic database record persistence.",
        "steps": [
            {"entity": "file:frontend/src/pages/faculty/TakeAttendance.tsx", "role": "UI Component", "action": "Teacher marks roster and submits"},
            {"entity": "file:frontend/src/store/AppStore.tsx", "role": "State Manager", "action": "Validates state, stores in IndexedDB, invokes API"},
            {"entity": "function:attendanceApi.submitRoster", "role": "API Client", "action": "Sends POST request to submit endpoint"},
            {"entity": "endpoint:/api/v1/attendance/sessions/{id}/submit/", "role": "REST Endpoint", "action": "Routes payload to ViewSet"},
            {"entity": "class:LectureSessionViewSet", "role": "DRF ViewSet", "action": "Validates authorization (assigned faculty only)"},
            {"entity": "function:record_roster_attendance", "role": "Domain Service", "action": "Atomic transaction creates records, checks completeness, finalizes session"},
            {"entity": "model:AttendanceRecord", "role": "Database Model", "action": "Stores student presence/absence marks with unique constraint"},
            {"entity": "model:LectureSession", "role": "Database Model", "action": "Updates status to CONDUCTED and updates timestamp"},
            {"entity": "test:test_attendance.py::test_submit_attendance_api_success", "role": "Regression Test", "action": "Verifies end-to-end submission integrity"},
        ],
    },
    "otp_login": {
        "title": "Passwordless Email OTP Authentication Flow",
        "description": "Security journey from email input to token generation and session establishment.",
        "steps": [
            {"entity": "file:frontend/src/pages/auth/Login.tsx", "role": "UI Component", "action": "User submits email and OTP"},
            {"entity": "function:authApi.verifyOtp", "role": "API Client", "action": "Sends POST request with email and 6-digit OTP"},
            {"entity": "endpoint:/api/v1/auth/otp/verify/", "role": "REST Endpoint", "action": "Routes to VerifyOTPView"},
            {"entity": "class:VerifyOTPView", "role": "DRF APIView", "action": "Checks rate limits, verifies OTP, generates auth token"},
            {"entity": "model:EmailOTP", "role": "Database Model", "action": "Marks OTP as used, decrements attempts, verifies expiration"},
            {"entity": "model:User", "role": "Database Model", "action": "Retrieves user role (FACULTY, HOD, ADMIN) and profile"},
            {"entity": "test:test_auth.py::test_otp_request_and_verify_success", "role": "Regression Test", "action": "Verifies token issuance and single-use security"},
        ],
    },
    "offline_sync": {
        "title": "Offline Attendance Synchronization & Conflict Resolution",
        "description": "Disconnection tolerance journey from IndexedDB queue to backend sync.",
        "steps": [
            {"entity": "file:frontend/src/lib/offlineStorage.ts", "role": "Local Storage", "action": "Queues attendance operations in browser IndexedDB"},
            {"entity": "file:frontend/src/store/AppStore.tsx", "role": "Sync Engine", "action": "Acquires lock and transmits pending operation"},
            {"entity": "endpoint:/api/v1/synchronization/offline-sync/", "role": "REST Endpoint", "action": "Accepts idempotent sync payload"},
            {"entity": "function:process_offline_sync_operation", "role": "Sync Service", "action": "Verifies idempotency key, checks session state, returns 409 if locked"},
            {"entity": "model:SyncIdempotencyLog", "role": "Database Model", "action": "Records idempotency key and prevents double processing"},
            {"entity": "test:test_offline_sync.py::test_offline_sync_idempotency", "role": "Regression Test", "action": "Verifies at-most-once delivery guarantee"},
        ],
    },
    "attendance_calculation": {
        "title": "Statutory 75% Attendance Calculation & Division Transfer Flow",
        "description": "Authoritative calculation preserving transfer records and lab batch isolation.",
        "steps": [
            {"entity": "file:frontend/src/pages/hod/Reports.tsx", "role": "UI Component", "action": "HOD requests division attendance summary"},
            {"entity": "endpoint:/api/v1/reports/attendance/", "role": "REST Endpoint", "action": "Routes request with division query parameter"},
            {"entity": "function:calculate_student_attendance", "role": "Statutory Calculation Engine", "action": "Executes union query for transfers, scopes lab sessions to batch"},
            {"entity": "rule:RULE-ATT-001", "role": "Statutory Rule", "action": "Evaluates overall, theory, and lab % against 75.0% threshold"},
            {"entity": "test:test_calculation.py::test_calculation_preserves_historical_division_transfer_records", "role": "Regression Test", "action": "Ensures denominator and numerator accuracy"},
        ],
    },
    "student_import": {
        "title": "Bulk Student CSV Import & PRN Upsert Flow",
        "description": "Administrative roster population and validation.",
        "steps": [
            {"entity": "file:frontend/src/pages/admin/StudentsImport.tsx", "role": "UI Component", "action": "Admin uploads student CSV file"},
            {"entity": "endpoint:/api/v1/students/import/", "role": "REST Endpoint", "action": "Accepts multipart form upload"},
            {"entity": "class:StudentImportService", "role": "Import Service", "action": "Validates division code without fallback, deduplicates PRN"},
            {"entity": "model:Student", "role": "Database Model", "action": "Upserts student record atomically"},
            {"entity": "test:test_students.py::test_import_student_invalid_division_rejected_without_fallback", "role": "Regression Test", "action": "Guarantees strict division validation"},
        ],
    },
}


class KnowledgeGraphBuilder:
    def __init__(self, indexer: CodebaseIndexer):
        self.indexer = indexer
        self.graph = CodebaseGraph()

    def build(self) -> CodebaseGraph:
        # 1. Populate Entities from Indexer
        self._build_file_and_symbol_entities()

        # 2. Populate Curated Business Rules
        self._build_business_rules()

        # 3. Populate Domains and Apps
        self._build_domain_entities()

        # 4. Populate Infrastructure and Deployment Entities
        self._build_infrastructure_entities()

        # 5. Populate Execution Flows
        self._build_execution_flows()

        # 6. Link Tests to Implementations
        self._link_tests_to_code()

        # 7. Link Documentation
        self._link_documentation()

        return self.graph

    def _build_file_and_symbol_entities(self) -> None:
        for file_path, f_data in self.indexer.files_index.items():
            f_id = f"file:{file_path}"
            f_type = EntityType.FILE
            self.graph.add_entity(Entity(
                id=f_id,
                name=Path(file_path).name,
                type=f_type,
                file_path=file_path,
                line_number=1,
                description=f_data.get("docstring") or f_data.get("title") or "Source file",
                metadata={"lines": f_data.get("line_count", 0), "type": f_data.get("type")},
            ))

            # File imports
            for imp in f_data.get("imports", []):
                self.graph.add_relationship(Relationship(
                    source_id=f_id,
                    target_id=f"module:{imp}",
                    type=RelationType.IMPORTS,
                    confidence=Confidence.STATIC,
                ))

        # Add Models
        for model_name, m_data in self.indexer.models_index.items():
            m_id = f"model:{model_name}"
            self.graph.add_entity(Entity(
                id=m_id,
                name=model_name,
                type=EntityType.DB_MODEL,
                file_path=m_data["file"],
                line_number=m_data.get("line", 1),
                description=m_data.get("docstring") or f"Django Model {model_name}",
                metadata={"fields": m_data.get("fields", [])},
            ))
            # Link file to model
            self.graph.add_relationship(Relationship(
                source_id=f"file:{m_data['file']}",
                target_id=m_id,
                type=RelationType.EXTENDS,
                confidence=Confidence.STATIC,
            ))

        # Add Endpoints
        for route, ep_data in self.indexer.endpoints_index.items():
            ep_id = f"endpoint:{route}"
            self.graph.add_entity(Entity(
                id=ep_id,
                name=route,
                type=EntityType.ENDPOINT,
                file_path=ep_data["file"],
                description=f"REST API Endpoint handled by {ep_data['handler']}",
                metadata={"handler": ep_data["handler"]},
            ))
            self.graph.add_relationship(Relationship(
                source_id=f"file:{ep_data['file']}",
                target_id=ep_id,
                type=RelationType.EXPOSES_ENDPOINT,
                confidence=Confidence.FRAMEWORK,
            ))

        # Add Functions and Classes from AST symbols
        for sym_name, occurrences in self.indexer.symbols_index.items():
            for occ in occurrences:
                sym_type_str = occ.get("type", "")
                if sym_type_str == "function":
                    e_type = EntityType.FUNCTION
                    e_id = f"function:{sym_name}"
                elif sym_type_str == "class":
                    e_type = EntityType.CLASS
                    e_id = f"class:{sym_name}"
                elif sym_type_str == "frontend_component":
                    e_type = EntityType.FRONTEND_COMPONENT
                    e_id = f"component:{sym_name}"
                else:
                    continue

                if e_id not in self.graph.entities:
                    self.graph.add_entity(Entity(
                        id=e_id,
                        name=sym_name,
                        type=e_type,
                        file_path=occ.get("file"),
                        line_number=occ.get("line"),
                        description=occ.get("docstring") or f"{sym_type_str} {sym_name}",
                    ))
                    # Link file to symbol
                    if occ.get("file"):
                        self.graph.add_relationship(Relationship(
                            source_id=f"file:{occ['file']}",
                            target_id=e_id,
                            type=RelationType.EXTENDS if e_type == EntityType.CLASS else RelationType.CALLS,
                            confidence=Confidence.STATIC,
                        ))

                # Connect function calls
                for called_name in occ.get("calls", []):
                    if called_name in self.indexer.symbols_index:
                        target_id = f"function:{called_name}"
                        self.graph.add_relationship(Relationship(
                            source_id=e_id,
                            target_id=target_id,
                            type=RelationType.CALLS,
                            confidence=Confidence.STATIC,
                            confidence_score=1.0,
                        ))

                # Connect model queries
                for model_queried in occ.get("model_queries", []):
                    if model_queried in self.indexer.models_index:
                        self.graph.add_relationship(Relationship(
                            source_id=e_id,
                            target_id=f"model:{model_queried}",
                            type=RelationType.QUERIES_MODEL,
                            confidence=Confidence.STATIC,
                            confidence_score=1.0,
                        ))

        # Add Frontend Components & API calls
        for file_path, calls in self.indexer.frontend_api_calls.items():
            for c in calls:
                target_ep = f"endpoint:{c['route']}"
                self.graph.add_relationship(Relationship(
                    source_id=f"file:{file_path}",
                    target_id=target_ep,
                    type=RelationType.CALLS_API,
                    confidence=Confidence.STATIC if not c['route'].endswith(")") else Confidence.INFERRED,
                    confidence_score=1.0 if not c['route'].endswith(")") else 0.8,
                    evidence=f"API consumer in {c['component']}",
                ))

    def _build_business_rules(self) -> None:
        for rule in BUSINESS_RULES:
            r_id = f"rule:{rule['id']}"
            self.graph.add_entity(Entity(
                id=r_id,
                name=rule["title"],
                type=EntityType.BUSINESS_RULE,
                description=rule["description"],
                metadata={
                    "domain": rule["domain"],
                    "risk_level": rule["risk_level"].value,
                    "docs": rule["docs"],
                },
            ))

            for enforcer in rule["enforced_by"]:
                self.graph.add_relationship(Relationship(
                    source_id=enforcer,
                    target_id=r_id,
                    type=RelationType.ENFORCES_RULE,
                    confidence=Confidence.CURATED,
                    confidence_score=1.0,
                ))

            for model in rule["models"]:
                self.graph.add_relationship(Relationship(
                    source_id=r_id,
                    target_id=f"model:{model}",
                    type=RelationType.QUERIES_MODEL,
                    confidence=Confidence.CURATED,
                ))

            for test in rule["tests"]:
                self.graph.add_relationship(Relationship(
                    source_id=r_id,
                    target_id=f"test:{test}",
                    type=RelationType.TESTED_BY,
                    confidence=Confidence.CURATED,
                ))

    def _build_domain_entities(self) -> None:
        for domain_name, data in DOMAINS.items():
            d_id = f"domain:{domain_name}"
            self.graph.add_entity(Entity(
                id=d_id,
                name=data["title"],
                type=EntityType.MODULE,
                description=data["description"],
                metadata={"apps": data["apps"], "frontend": data["frontend"]},
            ))

    def _build_infrastructure_entities(self) -> None:
        # Docker Services
        services = ["ams-staging-db", "ams-staging-backend", "ams-staging-nginx"]
        for s in services:
            s_id = f"service:{s}"
            self.graph.add_entity(Entity(
                id=s_id,
                name=s,
                type=EntityType.DOCKER_SERVICE,
                file_path="docker-compose.staging.yml",
                description=f"Docker containerized service: {s}",
            ))

        # Core Configuration Variables
        configs = [
            ("SECRET_KEY", "Django cryptographic signing key", RiskLevel.CRITICAL),
            ("DATABASE_URL", "Database connection string for PostgreSQL / SQLite", RiskLevel.CRITICAL),
            ("EMAIL_HOST_PASSWORD", "Resend SMTP authentication credential", RiskLevel.CRITICAL),
            ("ALLOWED_HOSTS", "HTTP Host header security whitelist", RiskLevel.HIGH),
            ("SECURE_SSL_REDIRECT", "HTTPS redirection enforcement", RiskLevel.HIGH),
            ("CORS_ALLOWED_ORIGINS", "Frontend origin whitelist", RiskLevel.MEDIUM),
        ]
        for var_name, desc, risk in configs:
            c_id = f"config:{var_name}"
            self.graph.add_entity(Entity(
                id=c_id,
                name=var_name,
                type=EntityType.CONFIG_VAR,
                file_path="backend/config/settings.py",
                description=desc,
                metadata={"risk_level": risk.value},
            ))

    def _build_execution_flows(self) -> None:
        for flow_id, flow_data in EXECUTION_FLOWS.items():
            prev_entity = None
            for step in flow_data["steps"]:
                ent_id = step["entity"]
                if prev_entity:
                    self.graph.add_relationship(Relationship(
                        source_id=prev_entity,
                        target_id=ent_id,
                        type=RelationType.CALLS,
                        confidence=Confidence.CURATED,
                        confidence_score=1.0,
                        description=f"Flow step in '{flow_data['title']}': {step['action']}",
                    ))
                prev_entity = ent_id

    def _link_tests_to_code(self) -> None:
        for target_module, tests in self.indexer.tests_index.items():
            for test in tests:
                t_id = f"test:{test}"
                self.graph.add_entity(Entity(
                    id=t_id,
                    name=test,
                    type=EntityType.TEST,
                    file_path=f"backend/tests/{test.split('::')[0]}",
                    description=f"Automated test {test}",
                ))
                # Link module to test
                self.graph.add_relationship(Relationship(
                    source_id=f"module:{target_module}",
                    target_id=t_id,
                    type=RelationType.TESTED_BY,
                    confidence=Confidence.FRAMEWORK,
                ))

    def _link_documentation(self) -> None:
        docs_map = [
            ("docs/01-requirements/REQUIREMENTS_BASELINE.md", ["domain:attendance", "domain:corrections", "domain:students"]),
            ("docs/02-architecture/AUTHENTICATION_ARCHITECTURE.md", ["domain:accounts", "rule:RULE-AUTH-001"]),
            ("docs/02-architecture/OFFLINE_SYNC_ARCHITECTURE.md", ["domain:synchronization", "rule:RULE-SYNC-001", "rule:RULE-SYNC-002"]),
            ("docs/02-architecture/SYSTEM_ARCHITECTURE.md", ["domain:attendance", "domain:timetable", "domain:notifications"]),
            ("docs/03-database/DATABASE_DESIGN.md", ["model:LectureSession", "model:AttendanceRecord", "model:Student"]),
        ]
        for doc_path, targets in docs_map:
            doc_id = f"doc:{doc_path}"
            self.graph.add_entity(Entity(
                id=doc_id,
                name=Path(doc_path).name,
                type=EntityType.DOCUMENT,
                file_path=doc_path,
                description=f"Architecture documentation: {Path(doc_path).stem}",
            ))
            for target in targets:
                self.graph.add_relationship(Relationship(
                    source_id=target,
                    target_id=doc_id,
                    type=RelationType.DOCUMENTED_IN,
                    confidence=Confidence.CURATED,
                ))


def build_knowledge_graph(save: bool = True, output_dir: Optional[Path] = None) -> CodebaseGraph:
    indexer = CodebaseIndexer()
    indexer.scan_repository()
    if save:
        idx_out = (output_dir / "index.json") if output_dir else None
        indexer.save(output_path=idx_out)

    builder = KnowledgeGraphBuilder(indexer)
    graph = builder.build()
    if save:
        out_path = (output_dir / "knowledge_graph.json") if output_dir else (REPO_ROOT / ".codebase" / "knowledge_graph.json")
        out_path.parent.mkdir(parents=True, exist_ok=True)
        graph.save(str(out_path))
    return graph


if __name__ == "__main__":
    g = build_knowledge_graph()
    print(f"Knowledge Graph generated: {len(g.entities)} entities, {sum(len(r) for r in g.outgoing.values())} relationships.")
