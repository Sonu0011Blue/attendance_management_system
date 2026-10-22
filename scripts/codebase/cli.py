"""
Unified CLI for College AMS Codebase Intelligence.

Provides single-entry command-line operations for:
1. Codebase Index (rebuild, symbol search, feature search, endpoint search, test discovery)
2. Knowledge Graph (overview, domain exploration, execution flows, entity inspection, mermaid export)
3. Shotgun Graph (change impact analysis, blast-radius detection, risk rating, validation commands)
4. System Validation (integrity, secret exclusion, determinism)
"""

from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path
from typing import Any, Dict, List, Optional

REPO_ROOT = Path(__file__).resolve().parent.parent.parent
if str(REPO_ROOT) not in sys.path:
    sys.path.insert(0, str(REPO_ROOT))

from scripts.codebase.impact import ShotgunImpactAnalyzer
from scripts.codebase.indexer import CodebaseIndexer, rebuild_index
from scripts.codebase.knowledge_graph import DOMAINS, EXECUTION_FLOWS, build_knowledge_graph
from scripts.codebase.model import CodebaseGraph, EntityType, RelationType


def handle_index_commands(args: argparse.Namespace) -> None:
    if args.index_action == "rebuild":
        print("Scanning repository and rebuilding codebase index...")
        out = rebuild_index()
        print(f"Index successfully written to {out}")

    elif args.index_action == "search":
        indexer = CodebaseIndexer()
        index_file = REPO_ROOT / ".codebase" / "index.json"
        if not index_file.exists():
            indexer.scan_repository()
            indexer.save()
        else:
            with open(index_file, "r", encoding="utf-8") as f:
                data = json.load(f)
            indexer.files_index = data.get("files", {})
            indexer.symbols_index = data.get("symbols", {})
            indexer.endpoints_index = data.get("endpoints", {})
            indexer.models_index = data.get("models", {})
            indexer.tests_index = data.get("tests_by_module", {})
            indexer.frontend_api_calls = data.get("frontend_api_calls", {})

        if args.symbol:
            results = indexer.search_symbols(args.symbol)
            print(f"\n--- Symbol Search Results for '{args.symbol}' ({len(results)} matches) ---")
            for res in results[:20]:
                line_str = f":{res['line']}" if res.get("line") else ""
                print(f"  [{res['type'].upper():<18}] {res['name']} -> {res['file']}{line_str}")
            if len(results) > 20:
                print(f"  ... and {len(results) - 20} more.")

        elif args.feature:
            results = indexer.search_features(args.feature)
            print(f"\n--- Feature Search Results for '{args.feature}' ({len(results)} matches) ---")
            for res in results[:15]:
                print(f"  [{res['type'].upper():<12}] {res['file']}")
                print(f"               {res['description'][:90]}")

        elif args.endpoint:
            results = indexer.find_endpoint(args.endpoint)
            print(f"\n--- API Endpoint Results for '{args.endpoint}' ---")
            print("  Backend Handlers:")
            for ep in results["backend_endpoints"]:
                print(f"    * {ep['route']} -> {ep['handler']} ({ep['file']})")
            if not results["backend_endpoints"]:
                print("    (None found)")
            print("  Frontend Callers:")
            for c in results["frontend_consumers"]:
                print(f"    * {c['file']} ({c['component']}) calls {c['route']}")
            if not results["frontend_consumers"]:
                print("    (None found)")

        elif args.tests_for:
            tests = indexer.find_tests_for(args.tests_for)
            print(f"\n--- Tests Associated with '{args.tests_for}' ({len(tests)} found) ---")
            for t in tests:
                print(f"  * {t}")
            if not tests:
                print("  (No direct test match found)")


def handle_graph_commands(args: argparse.Namespace) -> None:
    graph_file = REPO_ROOT / ".codebase" / "knowledge_graph.json"
    if args.graph_action == "rebuild":
        print("Rebuilding complete Knowledge Graph from repository...")
        graph = build_knowledge_graph()
        print(f"Knowledge Graph successfully generated ({len(graph.entities)} entities, {sum(len(r) for r in graph.outgoing.values())} relationships).")
        return

    if not graph_file.exists():
        graph = build_knowledge_graph()
    else:
        graph = CodebaseGraph.load(str(graph_file))

    if args.graph_action == "overview":
        print("\n================================================================================")
        print("COLLEGE ATTENDANCE MANAGEMENT SYSTEM — KNOWLEDGE GRAPH OVERVIEW")
        print("================================================================================")
        print(f"Total Entities in Graph:      {len(graph.entities)}")
        print(f"Total Directed Relationships: {sum(len(r) for r in graph.outgoing.values())}")
        print("\nBreakdown by Entity Type:")
        type_counts = {}
        for ent in graph.entities.values():
            type_counts[ent.type.value] = type_counts.get(ent.type.value, 0) + 1
        for t_name, count in sorted(type_counts.items(), key=lambda x: -x[1]):
            print(f"  - {t_name:<20}: {count}")

        print("\nArchitectural Domains:")
        for dom_key, dom_data in DOMAINS.items():
            print(f"  * {dom_data['title']:<32} [{dom_key}]")
            print(f"    {dom_data['description']}")
        print("================================================================================\n")

    elif args.graph_action == "domain":
        dom_name = args.domain_name.lower()
        if dom_name not in DOMAINS:
            print(f"Error: Unknown domain '{dom_name}'. Available: {', '.join(DOMAINS.keys())}")
            return
        dom_data = DOMAINS[dom_name]
        print(f"\n--- Domain Architecture: {dom_data['title']} ---")
        print(f"Description: {dom_data['description']}")
        print("\nBackend Apps:")
        for app in dom_data["apps"]:
            print(f"  * {app}")
        print("\nFrontend Surfaces:")
        for fe in dom_data["frontend"]:
            print(f"  * {fe}")

        print("\nRelated Business Rules:")
        for ent in graph.entities.values():
            if ent.type == EntityType.BUSINESS_RULE and ent.metadata.get("domain") == dom_name:
                print(f"  * [{ent.metadata.get('risk_level', 'HIGH')}] {ent.id}: {ent.name}")

    elif args.graph_action == "flow":
        flow_key = args.flow_name.lower()
        if flow_key not in EXECUTION_FLOWS:
            print(f"Error: Unknown flow '{flow_key}'. Available: {', '.join(EXECUTION_FLOWS.keys())}")
            return
        flow = EXECUTION_FLOWS[flow_key]
        print(f"\n================================================================================")
        print(f"EXECUTION FLOW: {flow['title'].upper()}")
        print(f"Description:   {flow['description']}")
        print("================================================================================")
        for idx, step in enumerate(flow["steps"], 1):
            print(f"\nStep {idx}. [{step['role']}] {step['entity']}")
            print(f"   -> Action: {step['action']}")
        print("\n================================================================================\n")

    elif args.graph_action == "entity":
        ent = graph.get_entity(args.entity_id)
        if not ent:
            print(f"Error: Entity '{args.entity_id}' not found.")
            return
        print(f"\nEntity: {ent.id}")
        print(f"Name:   {ent.name}")
        print(f"Type:   {ent.type.value}")
        if ent.file_path:
            print(f"File:   {ent.file_path}")
        print(f"Desc:   {ent.description}")
        print("\nOutgoing Connections (Dependencies):")
        for rel in graph.get_outgoing(ent.id):
            print(f"  -> [{rel.type.value}] {rel.target_id} ({rel.confidence.value})")
        print("\nIncoming Connections (Dependents):")
        for rel in graph.get_incoming(ent.id):
            print(f"  <- [{rel.type.value}] {rel.source_id} ({rel.confidence.value})")

    elif args.graph_action == "export-mermaid":
        mermaid_lines = ["graph TD", "  %% Domain Architecture Diagram for College AMS"]
        for dom_key, dom_data in DOMAINS.items():
            safe_dom = dom_key.replace("-", "_")
            mermaid_lines.append(f'  subgraph {safe_dom}["{dom_data["title"]}"]')
            for app in dom_data["apps"]:
                app_name = app.split("/")[-1]
                mermaid_lines.append(f'    {safe_dom}_{app_name}["{app_name}"]')
            mermaid_lines.append("  end")
        mermaid_lines.append("  attendance_attendance --> timetable_timetable")
        mermaid_lines.append("  attendance_attendance --> academics_academics")
        mermaid_lines.append("  corrections_corrections --> attendance_attendance")
        mermaid_lines.append("  synchronization_synchronization --> attendance_attendance")
        mermaid_lines.append("  reports_reports --> attendance_attendance")
        print("\n".join(mermaid_lines))


def handle_impact_commands(args: argparse.Namespace) -> None:
    query = args.file or args.symbol or args.model or args.rule
    if not query:
        print("Error: Specify --file, --symbol, --model, or --rule for impact analysis.", file=sys.stderr)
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


def handle_validate_commands(args: argparse.Namespace) -> None:
    from scripts.codebase.validate import run_all_validations
    success = run_all_validations()
    if not success:
        sys.exit(1)


def main():
    parser = argparse.ArgumentParser(
        description="College Attendance Management System — Intelligent Codebase CLI",
        formatter_class=argparse.RawDescriptionHelpFormatter,
    )
    subparsers = parser.add_subparsers(dest="command", required=True)

    # 1. Index Subcommand
    idx_parser = subparsers.add_parser("index", help="Searchable Codebase Index operations")
    idx_sub = idx_parser.add_subparsers(dest="index_action", required=True)
    idx_sub.add_parser("rebuild", help="Rebuild the codebase index from source")
    search_parser = idx_sub.add_parser("search", help="Search the codebase index")
    search_parser.add_argument("--symbol", help="Search by class, function, or symbol name")
    search_parser.add_argument("--feature", help="Search by feature keyword or responsibility")
    search_parser.add_argument("--endpoint", help="Search by API endpoint route")
    search_parser.add_argument("--tests-for", help="Find all automated tests covering a file or module")

    # 2. Graph Subcommand
    graph_parser = subparsers.add_parser("graph", help="Codebase Knowledge Graph operations")
    graph_sub = graph_parser.add_subparsers(dest="graph_action", required=True)
    graph_sub.add_parser("rebuild", help="Rebuild the Knowledge Graph from source")
    graph_sub.add_parser("overview", help="Print architectural overview and entity counts")
    dom_p = graph_sub.add_parser("domain", help="Inspect a specific domain and related rules")
    dom_p.add_argument("domain_name", help="Name of domain (e.g. attendance, accounts, timetable, synchronization)")
    flow_p = graph_sub.add_parser("flow", help="Trace an end-to-end execution flow")
    flow_p.add_argument("flow_name", help="Name of flow (e.g. attendance_submission, otp_login, offline_sync, attendance_calculation, student_import)")
    ent_p = graph_sub.add_parser("entity", help="Inspect a specific graph entity")
    ent_p.add_argument("entity_id", help="Entity ID (e.g. model:LectureSession, rule:RULE-ATT-001)")
    graph_sub.add_parser("export-mermaid", help="Export architectural Mermaid diagram")

    # 3. Impact Subcommand (Shotgun Graph)
    imp_parser = subparsers.add_parser("impact", help="Shotgun Graph: Change Impact Analysis")
    imp_parser.add_argument("--file", help="Path to file being modified")
    imp_parser.add_argument("--symbol", help="Function, class, or symbol name being modified")
    imp_parser.add_argument("--model", help="Database model being modified")
    imp_parser.add_argument("--rule", help="Business rule ID being modified")
    imp_parser.add_argument("--depth", type=int, default=3, help="Transitive traversal depth (default: 3)")
    imp_parser.add_argument("--json", action="store_true", help="Output machine-readable JSON")

    # 4. Validate Subcommand
    subparsers.add_parser("validate", help="Run automated integrity, schema, and secret-exclusion checks")

    args = parser.parse_args()

    if args.command == "index":
        handle_index_commands(args)
    elif args.command == "graph":
        handle_graph_commands(args)
    elif args.command == "impact":
        handle_impact_commands(args)
    elif args.command == "validate":
        handle_validate_commands(args)


if __name__ == "__main__":
    main()
