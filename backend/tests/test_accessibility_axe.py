"""
Automated Accessibility (axe-core) Audit across primary AMS screens (R10.5).
Asserts 0 serious or critical WCAG 2.1 AA violations on rendered pages.
"""

import json
import pathlib
import pytest

from apps.accounts.models import User, UserToken
from tests.test_playwright_e2e_verification import (
    spa_server,
    browser_instance,
    setup_page_api_proxy,
)

AXE_JS_PATH = (
    pathlib.Path(__file__).resolve().parent.parent.parent
    / "frontend"
    / "node_modules"
    / "axe-core"
    / "axe.min.js"
)


@pytest.mark.django_db(transaction=True)
def test_primary_screens_zero_serious_or_critical_axe_violations(
    live_server, spa_server, browser_instance
):
    assert AXE_JS_PATH.exists(), f"axe.min.js not found at {AXE_JS_PATH}"
    axe_source = AXE_JS_PATH.read_text(encoding="utf-8")

    admin_user, _ = User.objects.get_or_create(
        email="axe.admin@gcoek.ac.in",
        defaults={"full_name": "Axe Admin", "role": "ADMIN", "is_active": True},
    )
    raw_token = UserToken.generate(admin_user).key

    context = browser_instance.new_context(viewport={"width": 1440, "height": 900})
    page = context.new_page()

    try:
        # 1. Login screen (unauthenticated)
        setup_page_api_proxy(page, live_server.url, spa_server, token=None)
        page.goto(f"{spa_server}/#/login", wait_until="networkidle")
        page.wait_for_timeout(400)
        page.add_script_tag(content=axe_source)
        login_results = page.evaluate("() => window.axe.run()")
        login_bad = [
            v for v in login_results["violations"] if v.get("impact") in ("serious", "critical")
        ]
        assert not login_bad, f"Login axe serious/critical violations: {json.dumps(login_bad, indent=2)}"

        # 2. Authenticated primary screens
        setup_page_api_proxy(page, live_server.url, spa_server, token=raw_token)
        page.evaluate(
            f"""() => {{
                localStorage.setItem('ams_auth_token', {json.dumps(raw_token)});
                localStorage.setItem('ams_user', {json.dumps(json.dumps({
                    'id': admin_user.id,
                    'email': admin_user.email,
                    'full_name': admin_user.full_name,
                    'role': 'ADMIN',
                }))});
                localStorage.setItem('ams.role', 'admin');
            }}"""
        )

        routes = [
            "/#/admin",
            "/#/admin/academic-config",
            "/#/admin/students",
            "/#/reports",
        ]
        all_violations = {}
        for route in routes:
            page.goto("about:blank")
            page.goto(f"{spa_server}{route}", wait_until="networkidle")
            page.wait_for_timeout(400)
            page.add_script_tag(content=axe_source)
            res = page.evaluate("() => window.axe.run()")
            bad = [
                {
                    "id": v["id"],
                    "impact": v["impact"],
                    "help": v["help"],
                    "nodes": [n["target"] for n in v.get("nodes", [])[:3]],
                }
                for v in res["violations"]
                if v.get("impact") in ("serious", "critical")
            ]
            if bad:
                all_violations[route] = bad

        assert not all_violations, f"Axe serious/critical violations found: {json.dumps(all_violations, indent=2)}"
    finally:
        context.close()
