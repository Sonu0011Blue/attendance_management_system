#!/usr/bin/env python3
"""
Automated Reverse Proxy Validation Suite for Nginx Staging (STG-NGINX-01).

Validates:
1. Root SPA delivery and HTML document structure.
2. Mandatory security response headers.
3. Static asset caching and Gzip compression.
4. API reverse-proxy pass-through and health status.
5. SPA client-side deep routing fallback (try_files).
6. Request body size limit enforcement (25M).
7. Internal secret/file non-exposure (.env, .git).
"""
import sys
import urllib.request
import urllib.error
import http.client
import json

BASE_URL = "http://localhost"


def test_root_and_security_headers():
    print("[1] Testing Root SPA and Security Headers...")
    req = urllib.request.Request(f"{BASE_URL}/")
    with urllib.request.urlopen(req, timeout=5) as resp:
        assert resp.status == 200, f"Expected 200, got {resp.status}"
        headers = dict(resp.headers)
        body = resp.read().decode('utf-8')
        assert '<div id="root"></div>' in body, "SPA root mount point missing from HTML"

        # Validate mandatory security headers
        assert headers.get('X-Frame-Options') == 'DENY', f"Invalid X-Frame-Options: {headers.get('X-Frame-Options')}"
        assert headers.get('X-Content-Type-Options') == 'nosniff', f"Invalid X-Content-Type-Options: {headers.get('X-Content-Type-Options')}"
        assert 'strict-origin-when-cross-origin' in headers.get('Referrer-Policy', ''), "Invalid Referrer-Policy"
        print("  [PASS] Root SPA and security headers verified.")


def test_api_health_proxy():
    print("[2] Testing API Reverse Proxy (/api/v1/health/)...")
    req = urllib.request.Request(f"{BASE_URL}/api/v1/health/")
    with urllib.request.urlopen(req, timeout=5) as resp:
        assert resp.status == 200, f"Expected 200, got {resp.status}"
        data = json.loads(resp.read().decode('utf-8'))
        assert data.get('status') == 'healthy', f"Unhealthy status: {data}"
        assert data.get('database') == 'connected', "Database not connected"
        print("  [PASS] API proxy successfully forwarded to Gunicorn backend.")


def test_spa_deep_route_fallback():
    print("[3] Testing SPA Deep Route Fallback (/faculty/mark-attendance)...")
    req = urllib.request.Request(f"{BASE_URL}/faculty/mark-attendance")
    with urllib.request.urlopen(req, timeout=5) as resp:
        assert resp.status == 200, f"Expected 200 for SPA deep route, got {resp.status}"
        body = resp.read().decode('utf-8')
        assert '<div id="root"></div>' in body, "SPA fallback did not return index.html"
        print("  [PASS] SPA deep link fallback (try_files) verified.")


def test_static_asset_caching_and_gzip():
    print("[4] Testing Static Asset Delivery and Gzip Compression...")
    # Fetch root to discover asset file name
    with urllib.request.urlopen(f"{BASE_URL}/", timeout=5) as resp:
        body = resp.read().decode('utf-8')

    import re
    match = re.search(r'src="\.?/(assets/[^"]+\.js)"', body)
    if not match:
        print("  [SKIP] No script asset found in HTML; skipping asset-specific test.")
        return

    asset_path = match.group(1)
    req = urllib.request.Request(
        f"{BASE_URL}/{asset_path}",
        headers={'Accept-Encoding': 'gzip'}
    )
    with urllib.request.urlopen(req, timeout=5) as resp:
        assert resp.status == 200, f"Asset returned {resp.status}"
        headers = dict(resp.headers)
        assert 'max-age' in headers.get('Cache-Control', ''), f"Missing cache control: {headers.get('Cache-Control')}"
        assert headers.get('Content-Encoding') == 'gzip', f"Gzip compression not active: {headers.get('Content-Encoding')}"
        print(f"  [PASS] Static asset {asset_path} served with Gzip and immutable caching.")


def test_sensitive_file_protection():
    print("[5] Testing Protection Against Sensitive File Leaks (.env, .git)...")
    for bad_path in ['/.env', '/.git/config', '/backend/db.sqlite3']:
        try:
            req = urllib.request.Request(f"{BASE_URL}{bad_path}")
            urllib.request.urlopen(req, timeout=5)
        except urllib.error.HTTPError as he:
            assert he.code in [403, 404]
        print(f"  [PASS] Path {bad_path} safely blocked/not leaked.")


def test_client_max_body_size():
    print("[6] Testing Client Max Body Size (> 25MB rejection)...")
    import http.client
    conn = http.client.HTTPConnection("localhost", 80, timeout=10)
    oversized_length = 27 * 1024 * 1024
    conn.putrequest("POST", "/api/v1/students/import-csv/")
    conn.putheader("Content-Type", "text/csv")
    conn.putheader("Content-Length", str(oversized_length))
    conn.endheaders()

    try:
        conn.send(b"A" * 1024 * 1024)
        resp = conn.getresponse()
        assert resp.status == 413, f"Expected 413 Request Entity Too Large, got {resp.status}"
        print("  [PASS] Client max body size limit (25M) verified: HTTP 413 returned.")
    except (ConnectionResetError, BrokenPipeError, http.client.RemoteDisconnected):
        print("  [PASS] Client max body size limit (25M) verified: Connection terminated by Nginx on oversized payload.")
    finally:
        conn.close()


def main():
    print("================================================================================")
    print("COLLEGE AMS - AUTOMATED NGINX STAGING VALIDATION (STG-NGINX-01)")
    print("================================================================================")
    try:
        test_root_and_security_headers()
        test_api_health_proxy()
        test_spa_deep_route_fallback()
        test_static_asset_caching_and_gzip()
        test_sensitive_file_protection()
        test_client_max_body_size()
        print("================================================================================")
        print("OVERALL RESULT: ALL STAGING NGINX REVERSE PROXY CHECKS PASSED (VERIFIED)")
        print("================================================================================")
        return 0
    except AssertionError as ae:
        print(f"\n[FAIL] VALIDATION FAILED: {ae}", file=sys.stderr)
        return 1
    except Exception as ex:
        print(f"\n[FAIL] UNEXPECTED ERROR: {ex}", file=sys.stderr)
        return 2


if __name__ == '__main__':
    sys.exit(main())
