"""
Regression Tests for College AMS Codebase Intelligence, Knowledge Graph, and Shotgun Graph.

Ensures that the indexing engine, knowledge graph builder, impact analyzer, and
secret-exclusion validators operate deterministically and catch regressions.
"""

import json
import sys
from pathlib import Path

REPO_ROOT = Path(__file__).resolve().parent.parent.parent
if str(REPO_ROOT) not in sys.path:
    sys.path.insert(0, str(REPO_ROOT))

import pytest
from scripts.codebase.impact import ShotgunImpactAnalyzer
from scripts.codebase.indexer import CodebaseIndexer
from scripts.codebase.knowledge_graph import build_knowledge_graph
from scripts.codebase.model import CodebaseGraph, EntityType, RiskLevel
from scripts.codebase.validate import (
    check_benchmark_impact_scenarios,
    check_graph_and_index_integrity,
    check_protected_database,
    check_secret_exclusion,
)

REPO_ROOT = Path(__file__).resolve().parent.parent.parent


def test_codebase_indexer_discovers_symbols_and_endpoints():
    indexer = CodebaseIndexer(repo_root=REPO_ROOT)
    indexer.scan_repository()
    data = indexer.to_dict()

    assert data["statistics"]["total_files"] > 100
    assert data["statistics"]["total_symbols"] > 200
    assert data["statistics"]["total_endpoints"] > 20

    # Ensure critical symbols exist
    assert "calculate_student_attendance" in indexer.symbols_index
    assert "LectureSessionViewSet" in indexer.symbols_index
    assert "EmailOTP" in indexer.models_index


def test_knowledge_graph_builds_canonical_entities_and_flows(tmp_path):
    graph = build_knowledge_graph(output_dir=tmp_path)

    assert len(graph.entities) >= 500
    assert sum(len(r) for r in graph.outgoing.values()) >= 800

    # Test presence of business rules
    rule_ent = graph.get_entity("rule:RULE-ATT-001")
    assert rule_ent is not None
    assert rule_ent.type == EntityType.BUSINESS_RULE

    # Test presence of execution flow links
    outgoing = graph.get_outgoing("rule:RULE-ATT-001")
    assert len(outgoing) > 0


def test_shotgun_impact_statutory_calculation():
    analyzer = ShotgunImpactAnalyzer()
    report = analyzer.analyze("calculate_student_attendance")

    assert report is not None
    assert report.risk_level in [RiskLevel.HIGH, RiskLevel.CRITICAL]
    assert any("RULE-ATT-001" in r["id"] for r in report.affected_rules)
    assert any("test_calculation" in t for t in report.relevant_tests)
    assert len(report.suggested_commands) >= 2


def test_shotgun_impact_authentication_critical_rating():
    analyzer = ShotgunImpactAnalyzer()
    report = analyzer.analyze("EmailOTP")

    assert report is not None
    assert report.risk_level == RiskLevel.CRITICAL
    assert any("CRITICAL" in r for r in report.risk_reasons)
    assert any("test_auth" in t for t in report.relevant_tests)


def test_shotgun_impact_database_model_lineage():
    analyzer = ShotgunImpactAnalyzer()
    report = analyzer.analyze("LectureSession")

    assert report is not None
    assert "LectureSession" in report.affected_models
    assert any("makemigrations" in cmd for cmd in report.suggested_commands)


def test_validation_suite_passes_all_checks():
    db_ok, db_msg = check_protected_database()
    assert db_ok, db_msg

    sec_ok, sec_msg = check_secret_exclusion()
    assert sec_ok, sec_msg

    schema_ok, schema_msg = check_graph_and_index_integrity()
    assert schema_ok, schema_msg


def test_openapi_schema_generation_and_validation():
    """
    IMPR-DOC-01: Verify drf-spectacular OpenAPI 3.0 schema generation passes validation.
    """
    from django.core.management import call_command
    from io import StringIO
    out = StringIO()
    call_command('spectacular', validate=True, stdout=out)
    output = out.getvalue()
    assert "openapi: 3.0.3" in output
    assert "College Attendance Management System API" in output


    scenarios_ok, scenarios_msg = check_benchmark_impact_scenarios()
    assert scenarios_ok, scenarios_msg
