"""
Management command to generate or verify the automated API Authorization Matrix (R1.10).
"""

from pathlib import Path
from django.core.management.base import BaseCommand
from django.urls import URLPattern, URLResolver, get_resolver


def _iter_patterns(patterns, prefix=""):
    for entry in patterns:
        if isinstance(entry, URLResolver):
            yield from _iter_patterns(entry.url_patterns, prefix + str(entry.pattern))
        elif isinstance(entry, URLPattern):
            yield prefix + str(entry.pattern), entry.callback, entry.name


def _describe_permissions(callback):
    view_cls = getattr(callback, "cls", None) or getattr(callback, "view_class", None)
    if view_cls is None:
        return getattr(callback, "__name__", str(callback)), ["DjangoView"]
    perms = getattr(view_cls, "permission_classes", []) or []
    perm_names = [getattr(p, "__name__", str(p)) for p in perms] or ["Default"]
    return view_cls.__name__, perm_names


class Command(BaseCommand):
    help = "Generate automated DRF Authorization Matrix (R1.10) at docs/security/AUTHORIZATION_MATRIX.md"

    def add_arguments(self, parser):
        parser.add_argument(
            "--output",
            default=str(Path(__file__).resolve().parents[5] / "docs" / "security" / "AUTHORIZATION_MATRIX.md"),
            help="Output markdown path",
        )

    def handle(self, *args, **options):
        resolver = get_resolver()
        rows = []
        for route, callback, name in _iter_patterns(resolver.url_patterns):
            if not route.startswith("api/v1/"):
                continue
            view_name, perms = _describe_permissions(callback)
            rows.append((f"/{route}", name or "-", view_name, ", ".join(perms)))

        rows.sort(key=lambda r: r[0])
        lines = [
            "# Automated API Authorization Matrix (R1.10)",
            "",
            f"Total `/api/v1/` endpoints introspected: **{len(rows)}**",
            "",
            "| Endpoint | Route Name | View / ViewSet | Permission Classes |",
            "|---|---|---|---|",
        ]
        for route, name, view_name, perms in rows:
            lines.append(f"| `{route}` | `{name}` | `{view_name}` | `{perms}` |")

        out_path = Path(options["output"])
        out_path.parent.mkdir(parents=True, exist_ok=True)
        out_path.write_text("\n".join(lines) + "\n", encoding="utf-8")
        self.stdout.write(self.style.SUCCESS(f"Wrote {len(rows)} endpoints to {out_path}"))
