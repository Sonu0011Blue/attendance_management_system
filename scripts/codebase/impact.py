"""
Shotgun Graph — Change Impact Analysis Engine for College Attendance Management System.

Analyzes proposed code, model, API, configuration, or business rule changes, tracing
direct and indirect blast radius, identifying affected frontend/backend components,
relevant tests, documentation, and generating an explainable risk assessment.
"""

from __future__ import annotations

import argparse
import json
import os
import sys
from collections import defaultdict, deque
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any, Dict, List, Optional, Set, Tuple

REPO_ROOT = Path(__file__).resolve().parent.parent.parent
if str(REPO_ROOT) not in sys.path:
    sys.path.insert(0, str(REPO_ROOT))

from scripts.codebase.knowledge_graph import build_knowledge_graph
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


# Keywords and paths that elevate risk
CRITICAL_TRIGGERS = [
    ("migrations", "Database schema migration or structural change"),
    ("EmailOTP", "Authentication credentials and passwordless OTP verification"),
    ("SECRET_KEY", "Core cryptographic secret configuration"),
    ("DATABASE_URL", "Primary database connection and credential management"),
    ("rollover_academic_year", "Irreversible academic advancement and student archival"),
    ("delete_", "Destructive entity deletion operation"),
]

HIGH_TRIGGERS = [
    ("calculate_student_attendance", "Statutory 75% attendance threshold calculation"),
    ("record_roster_attendance", "Attendance marking transaction and finalization"),
    ("OfflineSync", "Disconnection-tolerant offline synchronization and conflict resolution"),
    ("IsFaculty", "Role-Based Access Control security enforcement"),
    ("IsHOD", "Elevated role authorization check"),
    ("review_correction_request", "Attendance correction review and audit integrity"),
    ("LectureSessionViewSet", "Core timetable and attendance session API viewset"),
    ("AttendanceRecord", "Core statutory attendance database entity"),
    ("LectureSession", "Lecture session scheduling and status entity"),
]


@dataclass
class ImpactReport:
    target_id: str
    target_name: str
    target_type: str
    target_file: Optional[str]
    risk_level: RiskLevel
    risk_reasons: List[str] = field(default_factory=list)
    direct_dependencies: List[Dict[str, Any]] = field(default_factory=list)
    direct_dependents: List[Dict[str, Any]] = field(default_factory=list)
    indirect_dependents: List[Dict[str, Any]] = field(default_factory=list)
    affected_endpoints: List[str] = field(default_factory=list)
    affected_frontend: List[str] = field(default_factory=list)
    affected_models: List[str] = field(default_factory=list)
    affected_rules: List[Dict[str, Any]] = field(default_factory=list)
    relevant_tests: List[str] = field(default_factory=list)
    config_implications: List[str] = field(default_factory=list)
    affected_docs: List[str] = field(default_factory=list)
    suggested_commands: List[str] = field(default_factory=list)
    limitations: List[str] = field(default_factory=list)

    def to_dict(self) -> Dict[str, Any]:
        return {
            "target": {
                "id": self.target_id,
                "name": self.target_name,
                "type": self.target_type,
                "file": self.target_file,
            },
            "risk_assessment": {
                "level": self.risk_level.value,
                "reasons": self.risk_reasons,
            },
            "dependencies": {
                "direct_count": len(self.direct_dependencies),
                "items": self.direct_dependencies,
            },
            "dependents": {
                "direct_count": len(self.direct_dependents),
                "indirect_count": len(self.indirect_dependents),
                "direct_items": self.direct_dependents,
                "indirect_items": self.indirect_dependents,
            },
            "affected_domains": {
                "endpoints": self.affected_endpoints,
                "frontend_components": self.affected_frontend,
                "database_models": self.affected_models,
                "business_rules": self.affected_rules,
                "documentation": self.affected_docs,
                "configuration": self.config_implications,
            },
            "recommended_validation": {
                "tests": self.relevant_tests,
                "commands": self.suggested_commands,
            },
            "confidence_and_limitations": self.limitations,
        }


class ShotgunImpactAnalyzer:
    def __init__(self, graph: Optional[CodebaseGraph] = None):
        if graph:
            self.graph = graph
        else:
            graph_path = REPO_ROOT / ".codebase" / "knowledge_graph.json"
            if graph_path.exists():
                self.graph = CodebaseGraph.load(str(graph_path))
            else:
                self.graph = build_knowledge_graph()

    def resolve_target(self, query: str) -> Optional[Entity]:
        clean_q = query.strip()
        norm_q = clean_q.replace("\\", "/").lstrip("./")

        # 1. Exact ID match (check file: prefix first if query looks like a path)
        if f"file:{norm_q}" in self.graph.entities:
            return self.graph.entities[f"file:{norm_q}"]
        if clean_q in self.graph.entities:
            return self.graph.entities[clean_q]

        # 2. File path match
        for ent in self.graph.entities.values():
            if ent.file_path and ent.file_path.replace("\\", "/").lstrip("./") == norm_q:
                return ent

        # 3. Model match
        m_id = f"model:{clean_q}"
        if m_id in self.graph.entities:
            return self.graph.entities[m_id]

        # 4. Function match
        f_id = f"function:{clean_q}"
        if f_id in self.graph.entities:
            return self.graph.entities[f_id]

        # 5. Class match
        c_id = f"class:{clean_q}"
        if c_id in self.graph.entities:
            return self.graph.entities[c_id]

        # 6. Component match
        comp_id = f"component:{clean_q}"
        if comp_id in self.graph.entities:
            return self.graph.entities[comp_id]

        # 7. Endpoint match
        ep_id = f"endpoint:{clean_q}"
        if ep_id in self.graph.entities:
            return self.graph.entities[ep_id]

        # 8. Rule match
        r_id = f"rule:{clean_q.upper()}"
        if r_id in self.graph.entities:
            return self.graph.entities[r_id]

        # 9. Partial name / symbol match
        for ent in self.graph.entities.values():
            if ent.name.lower() == clean_q.lower():
                return ent

        return None

    def analyze(self, query: str, depth: int = 3) -> Optional[ImpactReport]:
        target = self.resolve_target(query)
        if not target:
            return None

        # 1. Direct dependencies (Outgoing edges: what target relies upon)
        direct_deps = []
        for rel in self.graph.get_outgoing(target.id):
            dep_ent = self.graph.get_entity(rel.target_id)
            direct_deps.append({
                "id": rel.target_id,
                "name": dep_ent.name if dep_ent else rel.target_id,
                "type": dep_ent.type.value if dep_ent else "UNKNOWN",
                "relation": rel.type.value,
                "confidence": rel.confidence.value,
                "score": rel.confidence_score,
                "evidence": rel.evidence,
            })

        # 2. Direct dependents (Incoming edges: what relies upon target)
        direct_dependents = []
        for rel in self.graph.get_incoming(target.id):
            parent_ent = self.graph.get_entity(rel.source_id)
            direct_dependents.append({
                "id": rel.source_id,
                "name": parent_ent.name if parent_ent else rel.source_id,
                "type": parent_ent.type.value if parent_ent else "UNKNOWN",
                "relation": rel.type.value,
                "confidence": rel.confidence.value,
                "score": rel.confidence_score,
                "evidence": rel.evidence,
            })

        # 3. Indirect dependents (Transitive incoming edges up to depth N)
        visited = {target.id}
        indirect_dependents = []
        queue = deque([(rel.source_id, 2) for rel in self.graph.get_incoming(target.id)])

        while queue:
            curr_id, curr_depth = queue.popleft()
            if curr_id in visited or curr_depth > depth:
                continue
            visited.add(curr_id)

            curr_ent = self.graph.get_entity(curr_id)
            indirect_dependents.append({
                "id": curr_id,
                "name": curr_ent.name if curr_ent else curr_id,
                "type": curr_ent.type.value if curr_ent else "UNKNOWN",
                "depth": curr_depth,
            })

            if curr_depth < depth:
                for parent_rel in self.graph.get_incoming(curr_id):
                    if parent_rel.source_id not in visited:
                        queue.append((parent_rel.source_id, curr_depth + 1))

        # 4. Synthesize Affected Domains
        all_affected_ids = visited.union({d["id"] for d in direct_deps})
        affected_endpoints = set()
        affected_frontend = set()
        affected_models = set()
        affected_rules = []
        relevant_tests = set()
        config_implications = set()
        affected_docs = set()

        for ent_id in all_affected_ids:
            ent = self.graph.get_entity(ent_id)
            if not ent:
                continue

            if ent.type == EntityType.ENDPOINT:
                affected_endpoints.add(ent.name)
            elif ent.type in [EntityType.FRONTEND_COMPONENT, EntityType.FRONTEND_STORE, EntityType.FRONTEND_API_CLIENT]:
                affected_frontend.add(ent.file_path or ent.name)
            elif ent.type == EntityType.DB_MODEL:
                affected_models.add(ent.name)
            elif ent.type == EntityType.BUSINESS_RULE:
                affected_rules.append({
                    "id": ent.id.replace("rule:", ""),
                    "title": ent.name,
                    "risk": ent.metadata.get("risk_level", "HIGH"),
                })
            elif ent.type == EntityType.TEST:
                relevant_tests.add(ent.name)
            elif ent.type == EntityType.CONFIG_VAR:
                config_implications.add(ent.name)
            elif ent.type == EntityType.DOCUMENT:
                affected_docs.add(ent.file_path or ent.name)

        # Connect rules explicitly associated with target
        for rule in BUSINESS_RULES:
            matches_rule = False
            if target.name in str(rule.get("enforced_by", [])) or target.name in rule.get("models", []):
                matches_rule = True
            elif target.file_path and rule.get("domain") in target.file_path:
                matches_rule = True

            if matches_rule:
                if not any(r["id"] == rule["id"] for r in affected_rules):
                    affected_rules.append({
                        "id": rule["id"],
                        "title": rule["title"],
                        "risk": rule["risk_level"].value,
                    })
                for test in rule.get("tests", []):
                    relevant_tests.add(test)
                if rule.get("docs"):
                    affected_docs.add(rule["docs"])

        # Infer additional relevant test files based on target path
        target_path = target.file_path or target.id.replace("file:", "") or target.name
        if target_path:
            norm_target = target_path.replace("\\", "/").lower()
            if "frontend/" in norm_target:
                relevant_tests.add("test_browser_acceptance.py")
                relevant_tests.add("test_live_browser_integration.py")
            if "attendance" in norm_target:
                relevant_tests.add("test_attendance.py")
                relevant_tests.add("test_calculation.py")
            if "account" in norm_target or "auth" in norm_target:
                relevant_tests.add("test_auth.py")
                relevant_tests.add("test_rbac.py")
            if "timetable" in norm_target:
                relevant_tests.add("test_timetable.py")
            if "sync" in norm_target:
                relevant_tests.add("test_offline_sync.py")
            if "correction" in norm_target:
                relevant_tests.add("test_corrections.py")
            if "student" in norm_target:
                relevant_tests.add("test_students.py")
            if "academics" in norm_target:
                relevant_tests.add("test_academics_rollover.py")
            if "report" in norm_target:
                relevant_tests.add("test_reports.py")

        # 5. Risk Assessment Calculation
        risk_level, risk_reasons = self._calculate_risk(target, affected_rules, direct_dependents, indirect_dependents)

        # 6. Suggested Validation Commands
        suggested_commands = []
        pytest_targets = []
        for t in sorted(relevant_tests):
            t_file = t.split("::")[0]
            pytest_targets.append(f"tests/{t_file}" if not t_file.startswith("tests/") else t_file)

        dedup_test_files = sorted(list(set(pytest_targets)))
        if dedup_test_files:
            test_files_arg = " ".join(dedup_test_files[:4])
            suggested_commands.append(f"cd backend && python -m pytest {test_files_arg} -v")

        suggested_commands.append("cd backend && python manage.py check")
        if affected_models:
            suggested_commands.append("cd backend && python manage.py makemigrations --check --dry-run")
        if affected_frontend or (target_path and "frontend/" in target_path.replace("\\", "/")):
            suggested_commands.append("cd frontend && npm run build")

        # 7. Limitations & Uncertainty
        limitations = [
            "Static AST parsing identifies static call chains; dynamic Python getattr / dispatch may not appear in direct graph.",
            "TypeScript to DRF mapping matches route literals and exported API clients; dynamic URL interpolation is classified as INFERRED.",
            "Any change touching database models or migrations requires inspecting backend/db.sqlite3 hash preservation.",
        ]

        return ImpactReport(
            target_id=target.id,
            target_name=target.name,
            target_type=target.type.value,
            target_file=target.file_path,
            risk_level=risk_level,
            risk_reasons=risk_reasons,
            direct_dependencies=direct_deps,
            direct_dependents=direct_dependents,
            indirect_dependents=indirect_dependents,
            affected_endpoints=sorted(list(affected_endpoints)),
            affected_frontend=sorted(list(affected_frontend)),
            affected_models=sorted(list(affected_models)),
            affected_rules=affected_rules,
            relevant_tests=sorted(list(relevant_tests)),
            config_implications=sorted(list(config_implications)),
            affected_docs=sorted(list(affected_docs)),
            suggested_commands=suggested_commands,
            limitations=limitations,
        )

    def _calculate_risk(
        self,
        target: Entity,
        rules: List[Dict[str, Any]],
        direct_deps: List[Dict[str, Any]],
        indirect_deps: List[Dict[str, Any]],
    ) -> Tuple[RiskLevel, List[str]]:
        reasons = []

        # Check CRITICAL triggers
        for pattern, reason in CRITICAL_TRIGGERS:
            if pattern.lower() in target.name.lower() or (target.file_path and pattern.lower() in target.file_path.lower()):
                reasons.append(f"CRITICAL: {reason}")
                return RiskLevel.CRITICAL, reasons

        # Check HIGH triggers
        for pattern, reason in HIGH_TRIGGERS:
            if pattern.lower() in target.name.lower() or (target.file_path and pattern.lower() in target.file_path.lower()):
                reasons.append(f"HIGH: {reason}")

        # Check high-risk business rules
        for r in rules:
            if r.get("risk") == "CRITICAL":
                reasons.append(f"CRITICAL: Directly governs critical rule {r['id']} ({r['title']})")
                return RiskLevel.CRITICAL, reasons
            elif r.get("risk") == "HIGH":
                reasons.append(f"HIGH: Implements statutory rule {r['id']} ({r['title']})")

        total_dependents = len(direct_deps) + len(indirect_deps)
        if total_dependents > 15:
            reasons.append(f"HIGH: Broad blast radius with {total_dependents} direct and transitive dependents")

        if reasons:
            return RiskLevel.HIGH, reasons

        # Check MEDIUM triggers
        if total_dependents >= 3 or target.type in [EntityType.DB_MODEL, EntityType.ENDPOINT]:
            reasons.append(f"MEDIUM: Shared component with {total_dependents} dependent elements")
            return RiskLevel.MEDIUM, reasons

        # Default LOW
        reasons.append("LOW: Isolated component with limited callers and localized scope")
        return RiskLevel.LOW, reasons

    def print_cli_report(self, report: ImpactReport) -> None:
        badge = {
            RiskLevel.LOW: "[LOW RISK]",
            RiskLevel.MEDIUM: "[MEDIUM RISK]",
            RiskLevel.HIGH: "[HIGH RISK - CAUTION]",
            RiskLevel.CRITICAL: "[CRITICAL RISK - STRICT VERIFICATION REQUIRED]",
        }[report.risk_level]

        print("\n" + "=" * 80)
        print(f"SHOTGUN GRAPH: CHANGE IMPACT ANALYSIS")
        print(f"Target: {report.target_name} ({report.target_type})")
        if report.target_file:
            print(f"File:   {report.target_file}")
        print(f"Risk:   {badge}")
        print("=" * 80)

        print("\n[!] Risk Classification Justification:")
        for r in report.risk_reasons:
            print(f"    * {r}")

        print(f"\n[+] Direct Dependencies ({len(report.direct_dependencies)}):")
        if report.direct_dependencies:
            for dep in report.direct_dependencies[:8]:
                print(f"    -> [{dep['confidence']}] {dep['name']} ({dep['type']})")
            if len(report.direct_dependencies) > 8:
                print(f"    ... and {len(report.direct_dependencies) - 8} more")
        else:
            print("    (None)")

        print(f"\n[*] Direct Dependents ({len(report.direct_dependents)}):")
        if report.direct_dependents:
            for dep in report.direct_dependents[:8]:
                print(f"    <- [{dep['confidence']}] {dep['name']} ({dep['type']})")
            if len(report.direct_dependents) > 8:
                print(f"    ... and {len(report.direct_dependents) - 8} more")
        else:
            print("    (None)")

        print(f"\n[~] Indirect Dependents (Depth 2..3: {len(report.indirect_dependents)}):")
        if report.indirect_dependents:
            for dep in report.indirect_dependents[:6]:
                print(f"    <-- [Depth {dep['depth']}] {dep['name']} ({dep['type']})")
            if len(report.indirect_dependents) > 6:
                print(f"    ... and {len(report.indirect_dependents) - 6} more")
        else:
            print("    (None)")

        if report.affected_endpoints:
            print(f"\n[@] Associated API Endpoints ({len(report.affected_endpoints)}):")
            for ep in report.affected_endpoints:
                print(f"    * {ep}")

        if report.affected_frontend:
            print(f"\n[#] Associated Frontend Components ({len(report.affected_frontend)}):")
            for fe in report.affected_frontend:
                print(f"    * {fe}")

        if report.affected_models:
            print(f"\n[D] Database Models Affected ({len(report.affected_models)}):")
            for m in report.affected_models:
                print(f"    * {m}")

        if report.affected_rules:
            print(f"\n[R] Statutory Business Rules Enforced ({len(report.affected_rules)}):")
            for r in report.affected_rules:
                print(f"    * [{r['risk']}] {r['id']}: {r['title']}")

        if report.relevant_tests:
            print(f"\n[T] Prioritized Test Suites to Run ({len(report.relevant_tests)}):")
            for t in report.relevant_tests[:10]:
                print(f"    * {t}")
            if len(report.relevant_tests) > 10:
                print(f"    ... and {len(report.relevant_tests) - 10} more")

        print("\n[$] Suggested Validation Commands:")
        for cmd in report.suggested_commands:
            print(f"    $ {cmd}")

        print("\n[?] Accuracy & Confidence Notes:")
        for lim in report.limitations:
            print(f"    - {lim}")

        print("=" * 80 + "\n")


def main():
    parser = argparse.ArgumentParser(description="Shotgun Graph: Change Impact Analysis for College AMS")
    parser.add_argument("--file", help="Path to file being modified")
    parser.add_argument("--symbol", help="Function, class, or symbol name being modified")
    parser.add_argument("--model", help="Database model being modified")
    parser.add_argument("--rule", help="Business rule ID being modified")
    parser.add_argument("--depth", type=int, default=3, help="Transitive traversal depth (default: 3)")
    parser.add_argument("--json", action="store_true", help="Output machine-readable JSON")

    args = parser.parse_args()
    query = args.file or args.symbol or args.model or args.rule

    if not query:
        parser.print_help()
        sys.exit(1)

    analyzer = ShotgunImpactAnalyzer()
    report = analyzer.analyze(query, depth=args.depth)

    if not report:
        print(f"Error: Target '{query}' could not be resolved in the codebase graph.", file=sys.stderr)
        sys.exit(1)

    if args.json:
        print(json.dumps(report.to_dict(), indent=2))
    else:
        analyzer.print_cli_report(report)


if __name__ == "__main__":
    main()
