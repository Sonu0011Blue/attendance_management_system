"""
Searchable Codebase Indexer for College Attendance Management System.

Extracts symbols, file responsibilities, API routes, models, frontend components,
imports, configuration variables, and associated tests into a fast, queryable index.
"""

from __future__ import annotations

import ast
import json
import os
import re
from pathlib import Path
from typing import Any, Dict, List, Optional, Set

REPO_ROOT = Path(__file__).resolve().parent.parent.parent

EXCLUDE_DIRS = {
    ".git",
    "node_modules",
    "venv",
    ".venv",
    "env",
    "ENV",
    "__pycache__",
    ".pytest_cache",
    ".trunk",
    "dist",
    "build",
    "coverage",
    "htmlcov",
    ".idea",
    ".vscode",
}

EXCLUDE_FILES = {
    "db.sqlite3",
    "email.txt",
    ".env",
    ".env.staging",
    ".env.production",
}


class CodebaseIndexer:
    def __init__(self, repo_root: Path = REPO_ROOT):
        self.repo_root = repo_root
        self.files_index: Dict[str, Dict[str, Any]] = {}
        self.symbols_index: Dict[str, List[Dict[str, Any]]] = {}
        self.endpoints_index: Dict[str, Dict[str, Any]] = {}
        self.models_index: Dict[str, Dict[str, Any]] = {}
        self.tests_index: Dict[str, List[str]] = {}
        self.frontend_api_calls: Dict[str, List[Dict[str, Any]]] = {}

    def should_index(self, path: Path) -> bool:
        rel_parts = path.relative_to(self.repo_root).parts
        for part in rel_parts:
            if part in EXCLUDE_DIRS:
                return False
        if path.name in EXCLUDE_FILES:
            return False
        if path.suffix.lower() in [".sqlite3", ".dump", ".bin", ".pyc", ".png", ".jpg", ".zip"]:
            return False
        return True

    def index_python_file(self, file_path: Path) -> None:
        rel_path = file_path.relative_to(self.repo_root).as_posix()
        try:
            with open(file_path, "r", encoding="utf-8") as f:
                content = f.read()
            tree = ast.parse(content, filename=str(file_path))
        except Exception:
            return

        docstring = ast.get_docstring(tree) or ""
        imports = []
        classes = []
        functions = []

        for node in ast.walk(tree):
            if isinstance(node, ast.Import):
                for alias in node.names:
                    imports.append(alias.name)
            elif isinstance(node, ast.ImportFrom):
                mod = node.module or ""
                for alias in node.names:
                    imports.append(f"{mod}.{alias.name}" if mod else alias.name)

        is_test_file = file_path.name.startswith("test_") or "tests" in rel_path.split("/")

        for node in tree.body:
            if isinstance(node, ast.ClassDef):
                c_doc = ast.get_docstring(node) or ""
                base_names = []
                for b in node.bases:
                    if isinstance(b, ast.Name):
                        base_names.append(b.id)
                    elif isinstance(b, ast.Attribute):
                        base_names.append(f"{b.value.id if isinstance(b.value, ast.Name) else ''}.{b.attr}")

                methods = [m.name for m in node.body if isinstance(m, (ast.FunctionDef, ast.AsyncFunctionDef))]
                class_calls, class_model_queries = self._extract_calls_and_queries(node)
                
                # CBINT-01: Custom AST inspector for DRF ViewSets dynamic querysets and serializer linkages
                drf_models = self._inspect_drf_viewset(node)
                if drf_models:
                    class_model_queries = sorted(list(set(class_model_queries) | drf_models))

                class_info = {
                    "name": node.name,
                    "bases": base_names,
                    "docstring": c_doc,
                    "line": node.lineno,
                    "file": rel_path,
                    "methods": methods,
                    "calls": class_calls,
                    "model_queries": class_model_queries,
                }
                classes.append(class_info)

                # Index symbol
                self._add_symbol(node.name, "class", rel_path, node.lineno, c_doc, calls=class_calls, queries=class_model_queries)

                # Detect Django Model (must inherit models.Model, TimeStampedModel, etc. in models.py)
                is_model = (
                    "models.py" in rel_path
                    and any(
                        b in ["Model", "models.Model", "TimeStampedModel", "AbstractUser", "AbstractBaseUser"]
                        or b.endswith("Model")
                        for b in base_names
                    )
                    and not any("ViewSet" in b or "Manager" in b for b in base_names)
                )
                if is_model and "backend/apps" in rel_path:
                    fields = []
                    for item in node.body:
                        if isinstance(item, ast.Assign):
                            for target in item.targets:
                                if isinstance(target, ast.Name):
                                    fields.append(target.id)
                    self.models_index[node.name] = {
                        "name": node.name,
                        "file": rel_path,
                        "line": node.lineno,
                        "fields": fields,
                        "docstring": c_doc,
                    }

            elif isinstance(node, (ast.FunctionDef, ast.AsyncFunctionDef)):
                f_doc = ast.get_docstring(node) or ""
                f_calls, f_queries = self._extract_calls_and_queries(node)
                func_info = {
                    "name": node.name,
                    "docstring": f_doc,
                    "line": node.lineno,
                    "file": rel_path,
                    "calls": f_calls,
                    "model_queries": f_queries,
                }
                functions.append(func_info)
                self._add_symbol(node.name, "function", rel_path, node.lineno, f_doc, calls=f_calls, queries=f_queries)

                if is_test_file and node.name.startswith("test_"):
                    test_id = f"{file_path.name}::{node.name}"
                    # Associate test with module
                    base_module = file_path.stem.replace("test_", "")
                    self.tests_index.setdefault(base_module, []).append(test_id)

        # Detect Django URLs / ViewSets
        self._extract_django_endpoints(rel_path, content, tree)

        self.files_index[rel_path] = {
            "path": rel_path,
            "type": "python",
            "docstring": docstring,
            "classes": [c["name"] for c in classes],
            "functions": [f["name"] for f in functions],
            "imports": list(set(imports)),
            "line_count": len(content.splitlines()),
        }

    def _extract_django_endpoints(self, rel_path: str, content: str, tree: ast.AST) -> None:
        if "urls.py" in rel_path:
            app_prefixes = {
                "accounts": "api/v1/auth",
                "academics": "api/v1/academics",
                "students": "api/v1/students",
                "faculty": "api/v1/faculty",
                "rooms": "api/v1/rooms",
                "timetable": "api/v1/timetable",
                "attendance": "api/v1/attendance",
                "corrections": "api/v1/corrections",
                "synchronization": "api/v1/sync",
                "reports": "api/v1/reports",
                "notifications": "api/v1/notifications",
                "audit": "api/v1/audit",
            }

            matched_prefix = "api/v1"
            for app_name, pfx in app_prefixes.items():
                if f"apps/{app_name}/" in rel_path or f"apps\\{app_name}\\" in rel_path:
                    matched_prefix = pfx
                    break

            # Match router.register or path(...)
            path_matches = re.findall(r"path\(['\"]([^'\"]+)['\"]\s*,\s*([A-Za-z0-9_.]+)", content)
            for route, view in path_matches:
                clean_r = route.strip('/')
                clean_route = f"/{matched_prefix}/{clean_r}/" if clean_r else f"/{matched_prefix}/"
                self.endpoints_index[clean_route] = {
                    "route": clean_route,
                    "handler": view,
                    "file": rel_path,
                }

            router_matches = re.findall(r"router\.register\(['\"]([^'\"]+)['\"]\s*,\s*([A-Za-z0-9_]+)", content)
            for prefix, viewset in router_matches:
                clean_p = prefix.strip('/')
                clean_route = f"/{matched_prefix}/{clean_p}/" if clean_p else f"/{matched_prefix}/"
                self.endpoints_index[clean_route] = {
                    "route": clean_route,
                    "handler": viewset,
                    "file": rel_path,
                    "is_viewset": True,
                }

    def index_frontend_file(self, file_path: Path) -> None:
        rel_path = file_path.relative_to(self.repo_root).as_posix()
        try:
            with open(file_path, "r", encoding="utf-8") as f:
                content = f.read()
        except Exception:
            return

        lines = content.splitlines()
        components = []
        exported_symbols = []

        # Find exported functions/components/objects
        for match in re.finditer(r"export\s+(?:function|const|class|interface|type)\s+([A-Za-z0-9_]+)", content):
            sym = match.group(1)
            exported_symbols.append(sym)
            if sym[0].isupper() and not sym.startswith("API"):
                components.append(sym)
                self._add_symbol(sym, "frontend_component", rel_path, None, f"React component {sym}")
            else:
                self._add_symbol(sym, "frontend_symbol", rel_path, None, f"Frontend symbol {sym}")

        # Find API calls:
        # A) Explicit /api/v1/ or apiRequest(...) paths in api.ts
        api_routes_found = set()
        for match in re.finditer(r"apiRequest<[^>]*>\(\s*['\"]([^'\"]+)['\"]", content):
            raw_path = match.group(1)
            clean_route = f"/api/v1/{raw_path.lstrip('/')}"
            api_routes_found.add(clean_route)

        for match in re.finditer(r"['\"](/api/v1/[^'\"]+)['\"]", content):
            api_routes_found.add(match.group(1))

        # B) Method calls on api objects like attendanceApi.submitRoster, authApi.verifyOtp, syncApi.submitOfflineSync
        api_obj_calls = re.findall(r"\b(authApi|attendanceApi|timetableApi|correctionsApi|studentsApi|reportsApi|syncApi)\.([A-Za-z0-9_]+)", content)
        if api_obj_calls:
            for api_obj, method in api_obj_calls:
                domain = api_obj.replace("Api", "")
                inferred_route = f"/api/v1/{domain}/* ({method})"
                api_routes_found.add(inferred_route)

        if api_routes_found:
            self.frontend_api_calls[rel_path] = [
                {"route": route, "component": comp}
                for route in sorted(api_routes_found)
                for comp in (components or [Path(rel_path).stem])
            ]

        self.files_index[rel_path] = {
            "path": rel_path,
            "type": "frontend",
            "components": components,
            "exports": exported_symbols,
            "api_calls": sorted(list(api_routes_found)),
            "line_count": len(lines),
        }

    def index_docs_file(self, file_path: Path) -> None:
        rel_path = file_path.relative_to(self.repo_root).as_posix()
        try:
            with open(file_path, "r", encoding="utf-8") as f:
                content = f.read()
        except Exception:
            return

        headings = re.findall(r"^#+\s+(.+)$", content, flags=re.MULTILINE)
        title = headings[0] if headings else file_path.stem

        self.files_index[rel_path] = {
            "path": rel_path,
            "type": "documentation",
            "title": title,
            "headings": headings[:10],
            "line_count": len(content.splitlines()),
        }
        self._add_symbol(title, "documentation", rel_path, 1, f"Documentation: {title}")

    def _extract_calls_and_queries(self, node: ast.AST) -> Tuple[List[str], List[str]]:
        calls = set()
        model_queries = set()
        for inner in ast.walk(node):
            if isinstance(inner, ast.Call):
                if isinstance(inner.func, ast.Name):
                    calls.add(inner.func.id)
                elif isinstance(inner.func, ast.Attribute):
                    calls.add(inner.func.attr)
                    val = inner.func.value
                    if isinstance(val, ast.Attribute) and val.attr == "objects":
                        if isinstance(val.value, ast.Name):
                            model_queries.add(val.value.id)
                    elif isinstance(val, ast.Name):
                        model_queries.add(val.id)
        return sorted(list(calls)), sorted(list(model_queries))

    def _inspect_drf_viewset(self, node: ast.ClassDef) -> Set[str]:
        """
        CBINT-01: Custom AST inspector for DRF ViewSets and Views.
        Extracts models referenced in get_queryset() return expressions, queryset class attributes,
        and serializer_class assignments.
        """
        models_found = set()
        for item in node.body:
            # 1. queryset = Model.objects...
            if isinstance(item, ast.Assign):
                for target in item.targets:
                    if isinstance(target, ast.Name):
                        if target.id == "queryset":
                            for inner in ast.walk(item.value):
                                if isinstance(inner, ast.Attribute) and inner.attr == "objects":
                                    if isinstance(inner.value, ast.Name):
                                        models_found.add(inner.value.id)
                        elif target.id == "serializer_class":
                            if isinstance(item.value, ast.Name) and item.value.id.endswith("Serializer"):
                                possible_model = item.value.id[:-10]
                                if possible_model:
                                    models_found.add(possible_model)

            # 2. def get_queryset(self): ... return Model.objects...
            elif isinstance(item, (ast.FunctionDef, ast.AsyncFunctionDef)) and item.name == "get_queryset":
                for inner in ast.walk(item):
                    if isinstance(inner, ast.Return) and inner.value:
                        for ret_node in ast.walk(inner.value):
                            if isinstance(ret_node, ast.Attribute) and ret_node.attr == "objects":
                                if isinstance(ret_node.value, ast.Name):
                                    models_found.add(ret_node.value.id)
                            elif isinstance(ret_node, ast.Call):
                                if isinstance(ret_node.func, ast.Attribute) and isinstance(ret_node.func.value, ast.Name):
                                    models_found.add(ret_node.func.value.id)

        return models_found

    def _add_symbol(
        self,
        name: str,
        sym_type: str,
        file_path: str,
        line: Optional[int],
        doc: str,
        calls: Optional[List[str]] = None,
        queries: Optional[List[str]] = None,
    ) -> None:
        if name not in self.symbols_index:
            self.symbols_index[name] = []
        self.symbols_index[name].append({
            "name": name,
            "type": sym_type,
            "file": file_path,
            "line": line,
            "docstring": (doc or "").strip()[:200],
            "calls": calls or [],
            "model_queries": queries or [],
        })

    def scan_repository(self) -> None:
        """Traverse the repository and index all source, doc, and config files."""
        for root, dirs, files in os.walk(self.repo_root):
            # Prune excluded directories in-place
            dirs[:] = [d for d in dirs if d not in EXCLUDE_DIRS]

            for file in files:
                file_path = Path(root) / file
                if not self.should_index(file_path):
                    continue

                ext = file_path.suffix.lower()
                if ext == ".py":
                    self.index_python_file(file_path)
                elif ext in [".ts", ".tsx", ".js", ".jsx"]:
                    self.index_frontend_file(file_path)
                elif ext == ".md":
                    self.index_docs_file(file_path)

    def to_dict(self) -> Dict[str, Any]:
        return {
            "version": "1.0.0",
            "statistics": {
                "total_files": len(self.files_index),
                "total_symbols": len(self.symbols_index),
                "total_endpoints": len(self.endpoints_index),
                "total_models": len(self.models_index),
                "frontend_components_with_api": len(self.frontend_api_calls),
            },
            "files": self.files_index,
            "symbols": self.symbols_index,
            "endpoints": self.endpoints_index,
            "models": self.models_index,
            "tests_by_module": self.tests_index,
            "frontend_api_calls": self.frontend_api_calls,
        }

    def save(self, output_path: Optional[Path] = None) -> Path:
        out = output_path or (self.repo_root / ".codebase" / "index.json")
        out.parent.mkdir(parents=True, exist_ok=True)
        with open(out, "w", encoding="utf-8") as f:
            json.dump(self.to_dict(), f, indent=2, sort_keys=True)
        return out

    # =========================================================================
    # Search and Query Methods
    # =========================================================================

    def search_symbols(self, query: str) -> List[Dict[str, Any]]:
        query_lower = query.lower()
        results = []
        for name, occurrences in self.symbols_index.items():
            if query_lower in name.lower():
                results.extend(occurrences)
        return results

    def search_features(self, query: str) -> List[Dict[str, Any]]:
        query_lower = query.lower()
        results = []
        for file_path, data in self.files_index.items():
            doc = (data.get("docstring") or data.get("title") or "").lower()
            if query_lower in file_path.lower() or query_lower in doc:
                results.append({
                    "file": file_path,
                    "type": data.get("type"),
                    "description": data.get("docstring") or data.get("title") or "Source file",
                    "symbols": data.get("classes", []) + data.get("functions", []) + data.get("components", []),
                })
        return results

    def find_endpoint(self, route_query: str) -> Dict[str, Any]:
        clean_q = route_query.strip()
        matched_endpoints = []
        for route, ep in self.endpoints_index.items():
            if clean_q in route:
                matched_endpoints.append(ep)

        frontend_callers = []
        for file_path, calls in self.frontend_api_calls.items():
            for c in calls:
                if clean_q in c["route"]:
                    frontend_callers.append({"file": file_path, "route": c["route"], "component": c["component"]})

        return {
            "query": route_query,
            "backend_endpoints": matched_endpoints,
            "frontend_consumers": frontend_callers,
        }

    def find_tests_for(self, target_path: str) -> List[str]:
        target = target_path.replace("\\", "/").lower()
        matched_tests = []

        # Find direct matches in tests_index
        stem = Path(target).stem.replace("test_", "")
        if stem in self.tests_index:
            matched_tests.extend(self.tests_index[stem])

        # Find tests in test files that mention the target or import it
        for file_path, file_data in self.files_index.items():
            if "tests/" in file_path and file_data.get("type") == "python":
                if stem in file_path.lower():
                    for func in file_data.get("functions", []):
                        if func.startswith("test_"):
                            matched_tests.append(f"{Path(file_path).name}::{func}")

        return sorted(list(set(matched_tests)))


def rebuild_index() -> Path:
    indexer = CodebaseIndexer()
    indexer.scan_repository()
    out = indexer.save()
    return out


if __name__ == "__main__":
    rebuild_index()
    print("Codebase index built successfully.")
