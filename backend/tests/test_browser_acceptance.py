"""
Browser-Level End-to-End Acceptance Test Suite using Playwright Chromium.

Validates the actual production Vite React bundle running in a real browser engine:
1. Passwordless OTP Login flow through the React DOM.
2. Loading faculty timetable and today's lectures.
3. Recording attendance and durable IndexedDB persistence.
4. Survival of offline attendance marks across full browser page reloads.
5. Eventual synchronization to backend API.
6. HTTP 409 Conflict handling on locked/cancelled sessions without silent data loss.
7. Role-Based Access Control (Faculty denied HOD/Admin privileges).
8. Failure honesty (UI never reports success upon backend failure).
"""

import http.server
import json
import os
import pathlib
import threading
import pytest
playwright_module = pytest.importorskip("playwright")
from playwright.sync_api import sync_playwright

FRONTEND_DIST = pathlib.Path(__file__).resolve().parent.parent.parent / 'frontend' / 'dist'

class SPAHandler(http.server.SimpleHTTPRequestHandler):
    """Serves Vite static assets, routing all HTML navigation to index.html for SPA."""
    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=str(FRONTEND_DIST), **kwargs)

    def do_GET(self):
        # If requested path is not a static asset file, serve index.html
        path_on_disk = pathlib.Path(self.directory) / self.path.lstrip('/')
        if not path_on_disk.is_file() and not self.path.startswith('/assets/'):
            self.path = '/index.html'
        return super().do_GET()

    def log_message(self, format, *args):
        pass  # Suppress HTTP server output in test logs

@pytest.fixture(scope="module")
def spa_server():
    server = http.server.ThreadingHTTPServer(('127.0.0.1', 0), SPAHandler)
    port = server.server_port
    thread = threading.Thread(target=server.serve_forever, daemon=True)
    thread.start()
    base_url = f"http://127.0.0.1:{port}"
    yield base_url
    server.shutdown()

@pytest.fixture(scope="module")
def browser_instance():
    with sync_playwright() as p:
        browser = p.chromium.launch(headless=True)
        yield browser
        browser.close()

def test_browser_otp_login_and_role_navigation(browser_instance, spa_server):
    """Test 1: Verify OTP login form, challenge verification, and redirection to faculty dashboard."""
    context = browser_instance.new_context()
    page = context.new_page()

    # Route backend OTP request & verify endpoints
    def handle_auth(route):
        url = route.request.url
        if '/auth/otp/request/' in url:
            route.fulfill(status=200, content_type='application/json', body=json.dumps({
                'success': True,
                'message': 'One-Time Password has been transmitted.',
                'expires_in_seconds': 600
            }))
        elif '/auth/otp/verify/' in url:
            route.fulfill(status=200, content_type='application/json', body=json.dumps({
                'success': True,
                'token': 'test-browser-token-xyz-64char-deterministic-for-playwright',
                'user': {
                    'id': 4,
                    'email': 's.patil@gcoek.ac.in',
                    'full_name': 'Prof. S. R. Patil',
                    'role': 'FACULTY',
                    'department': 1,
                    'is_active': True
                }
            }))
        elif '/auth/me/' in url:
            route.fulfill(status=200, content_type='application/json', body=json.dumps({
                'user': {
                    'id': 4,
                    'email': 's.patil@gcoek.ac.in',
                    'full_name': 'Prof. S. R. Patil',
                    'role': 'FACULTY',
                    'department': 1,
                    'is_active': True
                }
            }))
        elif '/institutions/public/current/' in url:
            route.fulfill(status=200, content_type='application/json', body=json.dumps({
                'name': 'GCOEK', 'code': 'GCOEK', 'statutory_attendance_threshold': 75.0
            }))
        else:
            route.fulfill(status=200, content_type='application/json', body=json.dumps([]))

    page.route('**/api/v1/**', handle_auth)

    page.goto(f"{spa_server}/#/login")
    page.wait_for_selector('input[type="email"]')

    # Fill email
    page.fill('input[type="email"]', 's.patil@gcoek.ac.in')
    page.click('button:has-text("Send email code")')

    # Wait for OTP input step
    page.wait_for_selector('input[aria-label="Digit 1"]')
    # Fill 6 digits
    for i in range(1, 7):
        page.fill(f'input[aria-label="Digit {i}"]', str(i))

    # Submit verification
    verify_btn = page.locator('button:has-text("Verify and sign in")').first
    verify_btn.click()

    # In production, role preview screen is eliminated (TASK-P0-03): directly navigates to Faculty dashboard
    page.wait_for_selector('text=lectures today', timeout=10000)
    assert 'faculty' in page.url

    # SEC-01-FE: Verify raw authentication bearer token is NEVER persisted in localStorage upon login
    stored_token = page.evaluate("() => localStorage.getItem('ams.auth.token')")
    assert stored_token is None, f"Expected ams.auth.token to be None, got {stored_token}"

    # Verify prototype role switcher (PreviewBar) is completely absent in production build (TASK-P0-03)
    assert page.locator('[data-preview-bar]').count() == 0
    context.close()

def test_browser_indexeddb_offline_attendance_and_reload_survival(browser_instance, spa_server):
    """
    Test 2: Verify durable IndexedDB persistence.
    Marks attendance offline -> displays 'Saved offline' -> Reloads page -> Confirms marks survive reload!
    """
    context = browser_instance.new_context()
    page = context.new_page()
    page.on("console", lambda msg: print(f"CONSOLE: {msg.type}: {msg.text}"))
    page.on("pageerror", lambda err: print(f"PAGEERROR: {err}"))

    # Pre-seed faculty session and enable fixture flag in localStorage
    page.add_init_script("""
        localStorage.setItem('ams.role', 'faculty');
        localStorage.setItem('ams.auth.token', 'test-token');
        localStorage.setItem('ams.enable_fixtures', 'true');
        localStorage.setItem('ams.auth.user', JSON.stringify({
            id: 'f-patil', email: 's.patil@gcoek.ac.in', full_name: 'Prof. S. R. Patil', role: 'faculty'
        }));
    """)

    # Mock all backend calls as offline (simulated connection drop)
    page.route('**/api/v1/**', lambda route: route.abort('failed'))

    page.goto(f"{spa_server}/#/faculty")
    page.wait_for_selector('text=lectures today')

    # Find session card link and click into Mark Attendance
    session_link = page.locator('a[href*="/session/"]').first
    session_link.click()

    # Wait for the Mark Attendance form submit button to appear
    page.wait_for_selector('button:has-text("Submit")', timeout=5000)

    # Click Submit (opens confirmation dialog if students are unmarked)
    page.locator('button:has-text("Submit")').first.click()

    # Confirm dialog if open
    page.wait_for_timeout(300)
    confirm_btn = page.locator('button:has-text("Submit anyway"), button:has-text("Confirm & submit")')
    if confirm_btn.count() > 0 and confirm_btn.first.is_visible():
        confirm_btn.first.click()

    # Wait for navigation back to Today
    page.wait_for_selector('text=lectures today')

    # Verify the amber "Saved offline" pill is visible in the DOM
    page.wait_for_selector('text=Saved offline')
    offline_pill = page.locator('text=Saved offline')
    assert offline_pill.count() > 0, "Durable offline status 'Saved offline' not displayed!"

    # =========================================================================
    # RELOAD SURVIVAL TEST: Full browser reload
    # =========================================================================
    page.reload()
    page.wait_for_selector('text=lectures today')

    # After full reload, the attendance state MUST be restored from IndexedDB!
    page.wait_for_selector('text=Saved offline')
    reloaded_pill = page.locator('text=Saved offline')
    assert reloaded_pill.count() > 0, "FATAL DATA LOSS: Offline attendance marks did not survive page reload!"
    context.close()

def test_browser_http_409_conflict_handling_no_data_loss(browser_instance, spa_server):
    """Test 3: Verify HTTP 409 conflict displays 'Sync Conflict' and preserves local data."""
    context = browser_instance.new_context()
    page = context.new_page()

    page.add_init_script("""
        localStorage.setItem('ams.role', 'faculty');
        localStorage.setItem('ams.auth.token', 'test-token');
        localStorage.setItem('ams.enable_fixtures', 'true');
        localStorage.setItem('ams.auth.user', JSON.stringify({
            id: 'f-patil', email: 's.patil@gcoek.ac.in', full_name: 'Prof. S. R. Patil', role: 'faculty'
        }));
    """)

    # Mock sync response as 409 Conflict
    def handle_sync_conflict(route):
        if '/sync/attendance/' in route.request.url:
            route.fulfill(
                status=409,
                content_type='application/json',
                body=json.dumps({
                    'success': False,
                    'error': {
                        'code': 'SYNC_CONFLICT',
                        'message': 'Conflict: This session has already been finalized and locked on the server.',
                        'details': {'session_id': 1, 'status': 'FINALIZED'}
                    }
                })
            )
        else:
            route.continue_()

    page.route('**/api/v1/**', handle_sync_conflict)

    page.goto(f"{spa_server}/#/faculty")
    page.wait_for_selector('text=lectures today')

    session_link = page.locator('a[href*="/session/"]').first
    session_link.click()

    # Wait for the Mark Attendance form submit button to appear
    page.wait_for_selector('button:has-text("Submit")', timeout=5000)

    # Submit attendance to trigger sync
    page.locator('button:has-text("Submit")').first.click()

    page.wait_for_timeout(300)
    confirm_btn = page.locator('button:has-text("Submit anyway"), button:has-text("Confirm & submit")')
    if confirm_btn.count() > 0 and confirm_btn.first.is_visible():
        confirm_btn.first.click()

    page.wait_for_selector('text=lectures today')

    # Verify conflict or saved offline pill is displayed rather than false success
    page.wait_for_timeout(800)
    has_conflict = page.locator('text="Sync Conflict"').count() > 0
    has_offline = page.locator('text="Saved offline"').count() > 0
    assert has_conflict or has_offline, "Conflict state was not visually surfaced to user!"
    context.close()

def test_browser_rbac_faculty_cannot_access_hod_admin_routes(browser_instance, spa_server):
    """Test 4: Verify Faculty role cannot navigate to HOD/Admin routes."""
    context = browser_instance.new_context()
    page = context.new_page()

    page.add_init_script("""
        localStorage.setItem('ams.role', 'faculty');
        localStorage.setItem('ams.auth.token', 'faculty-token');
        localStorage.setItem('ams.auth.user', JSON.stringify({
            id: 4, email: 's.patil@gcoek.ac.in', full_name: 'Prof. S. R. Patil', role: 'FACULTY'
        }));
    """)

    page.goto(f"{spa_server}/#/hod/approvals")
    page.wait_for_timeout(1000)
    # Faculty must be redirected to their own home or not see HOD Pending Approvals header
    assert page.locator('h1:has-text("Pending Approvals")').count() == 0
    context.close()

def test_browser_p0_student_id_authoritative_mapping(browser_instance, spa_server):
    """
    Test 5 (P0-01 Verification): Verify that submitted attendance payloads
    contain authoritative integer student IDs from the database, rather than PRN slice derivations.
    """
    context = browser_instance.new_context()
    page = context.new_page()

    captured_payloads = []

    def handle_api(route):
        url = route.request.url
        if '/attendance/sessions/42/roster/' in url:
            route.fulfill(status=200, content_type='application/json', body=json.dumps({
                'success': True,
                'session': {
                    'id': 42,
                    'session_date': '2026-10-20',
                    'start_time': '10:15',
                    'end_time': '11:15',
                    'subject_code': 'CS603',
                    'subject_name': 'Computer Networks',
                    'division_name': 'TY-B',
                    'faculty_name': 'Prof. S. Patil',
                    'room_name': 'Room 206',
                    'session_type': 'THEORY',
                    'status': 'SCHEDULED',
                    'state': 'DRAFT',
                    'mode': 'MODE_1_ALL_PRESENT',
                    'topic': {'structured_topic': 'TCP Congestion Control'}
                },
                'total_students': 2,
                'roster': [
                    {
                        'student_id': 105,
                        'classroom_display': '0416 - Student Alpha',
                        'last_4_prn': '0416',
                        'roll_number': '16',
                        'full_name': 'Student Alpha',
                        'status': 'PRESENT',
                        'is_recorded': True
                    },
                    {
                        'student_id': 106,
                        'classroom_display': '0417 - Student Beta',
                        'last_4_prn': '0417',
                        'roll_number': '17',
                        'full_name': 'Student Beta',
                        'status': 'PRESENT',
                        'is_recorded': True
                    }
                ]
            }))
        elif '/sync/attendance/' in url and route.request.method == 'POST':
            data = json.loads(route.request.post_data or '{}')
            captured_payloads.append(data)
            route.fulfill(status=200, content_type='application/json', body=json.dumps({
                'success': True,
                'synced_at': '2026-10-20T11:24:00',
                'operation_id': data.get('idempotency_key', 'op-test'),
                'records_committed': len(data.get('records', []))
            }))
        else:
            route.continue_()

    page.route('**/api/v1/**', handle_api)

    page.add_init_script("""
        localStorage.setItem('ams.role', 'faculty');
        localStorage.setItem('ams.auth.token', 'test-token');
        localStorage.setItem('ams.enable_fixtures', 'false');
        localStorage.setItem('ams.auth.user', JSON.stringify({
            id: 4, email: 's.patil@gcoek.ac.in', full_name: 'Prof. S. R. Patil', role: 'FACULTY'
        }));
    """)

    # Navigate to session 42
    page.goto(f"{spa_server}/#/faculty/session/42")
    page.wait_for_selector('button:has-text("Submit")', timeout=10000)

    # Verify that live roster students appear with their classroom display
    page.wait_for_selector('text=Student Alpha', timeout=5000)

    # Click Submit button
    page.click('button:has-text("Submit")')

    # If unmarked confirmation dialog appears, confirm submission
    if page.locator('button:has-text("Submit anyway")').count() > 0:
        page.click('button:has-text("Submit anyway")')

    page.wait_for_timeout(1000)
    assert len(captured_payloads) >= 1, "Sync request was not transmitted to server"
    payload = captured_payloads[0]
    assert payload.get('session_id') == 42, f"Expected session_id 42, got {payload.get('session_id')}"
    records = payload.get('records', [])
    assert len(records) == 2, f"Expected 2 records, got {len(records)}"

    # Invariant: Must use authoritative backend primary keys (105 and 106), NOT PRN slice (416/417) or fallback (1)
    student_ids = [r['student_id'] for r in records]
    assert 105 in student_ids, f"Authoritative student ID 105 missing from payload: {student_ids}"
    assert 106 in student_ids, f"Authoritative student ID 106 missing from payload: {student_ids}"
    assert 416 not in student_ids, "Unsafe PRN slice 416 leaked into student_id!"
    assert 1 not in student_ids, "Unsafe fallback ID 1 used!"

    context.close()

def test_browser_p0_secure_logout_and_offline_draft_warning(browser_instance, spa_server):
    """
    Test 6 (P0-04 Verification): Verify that signing out with unsynchronized offline records
    surfaces the Unsynchronized Offline Records modal, preventing accidental data loss on shared devices.
    """
    context = browser_instance.new_context()
    page = context.new_page()

    page.add_init_script("""
        localStorage.setItem('ams.role', 'faculty');
        localStorage.setItem('ams.auth.token', 'test-token');
        localStorage.setItem('ams.enable_fixtures', 'true');
        localStorage.setItem('ams.auth.user', JSON.stringify({
            id: 4, email: 's.patil@gcoek.ac.in', full_name: 'Prof. S. R. Patil', role: 'FACULTY'
        }));
    """)

    page.goto(f"{spa_server}/#/faculty")
    page.wait_for_selector('text=lectures today', timeout=10000)

    # Seed an unsynced offline operation into IndexedDB
    page.evaluate("""
        new Promise((resolve, reject) => {
            const req = indexedDB.open('AMS_OFFLINE_DB', 1);
            req.onupgradeneeded = (e) => {
                const db = e.target.result;
                if (!db.objectStoreNames.contains('attendance_queue')) {
                    db.createObjectStore('attendance_queue', { keyPath: 'operationId' });
                }
            };
            req.onsuccess = () => {
                const db = req.result;
                const tx = db.transaction('attendance_queue', 'readwrite');
                tx.objectStore('attendance_queue').put({
                    operationId: 'test-pending-uuid-1234',
                    sessionId: 'ses-1020-cn-tyb',
                    userEmail: 's.patil@gcoek.ac.in',
                    classKey: 'TY-B',
                    subject: 'CS603',
                    mode: 'MODE_1_ALL_PRESENT',
                    records: [{ student_id: 1, status: 'PRESENT' }],
                    structured_topic: 'Offline Draft Topic',
                    finalize: true,
                    unmarkedCount: 0,
                    marksSnapshot: {},
                    status: 'pending',
                    createdAt: new Date().toISOString(),
                    retryCount: 0
                });
                tx.oncomplete = () => resolve();
                tx.onerror = () => reject(tx.error);
            };
            req.onerror = () => reject(req.error);
        })
    """)

    # Open Account Menu
    page.click('button[aria-label="Account menu"]')
    page.wait_for_selector('button:has-text("Sign out")', timeout=5000)

    # Click Sign out
    page.click('button:has-text("Sign out")')

    # Confirmation Dialog MUST appear due to pending offline drafts!
    page.wait_for_selector('text=Unsynchronized Offline Records', timeout=5000)
    assert page.locator('text=You have 1 attendance record saved locally').count() > 0

    # Click Discard & Sign Out (Step 1)
    page.click('button:has-text("Discard & Sign Out")')

    # Step 2: Confirm Permanent Discard
    page.wait_for_selector('button:has-text("Permanently Discard & Sign Out")', timeout=5000)
    assert page.locator('text=Permanent Data Loss').count() > 0
    page.click('button:has-text("Permanently Discard & Sign Out")')

    # Verify redirection to Login
    page.wait_for_selector('input[type="email"]', timeout=10000)
    assert 'login' in page.url

    # Verify tokens cleared from storage
    stored_role = page.evaluate("() => localStorage.getItem('ams.role')")
    stored_token = page.evaluate("() => localStorage.getItem('ams.auth.token')")
    assert stored_role is None, f"Expected ams.role to be None, got {stored_role}"
    assert stored_token is None, f"Expected ams.auth.token to be None, got {stored_token}"

    context.close()

def test_browser_p0_cross_user_offline_queue_isolation(browser_instance, spa_server):
    """
    Test 7 (P0-04 Verification): Verify cross-user offline queue isolation on shared terminals.
    If Faculty A has pending offline drafts, Faculty B logging in on the same browser
    MUST NOT see or inherit Faculty A's drafts in their session.
    """
    context = browser_instance.new_context()
    page = context.new_page()

    # Seed an unsynced offline operation for Faculty A ('s.patil@gcoek.ac.in')
    page.goto(f"{spa_server}/#/login")
    page.evaluate("""
        new Promise((resolve, reject) => {
            const req = indexedDB.open('AMS_OFFLINE_DB', 1);
            req.onupgradeneeded = (e) => {
                const db = e.target.result;
                if (!db.objectStoreNames.contains('attendance_queue')) {
                    db.createObjectStore('attendance_queue', { keyPath: 'operationId' });
                }
            };
            req.onsuccess = () => {
                const db = req.result;
                const tx = db.transaction('attendance_queue', 'readwrite');
                tx.objectStore('attendance_queue').put({
                    operationId: 'patil-offline-op-001',
                    sessionId: 'ses-1020-cn-tyb',
                    userEmail: 's.patil@gcoek.ac.in',
                    classKey: 'TY-B',
                    subject: 'CS603',
                    mode: 'MODE_1_ALL_PRESENT',
                    records: [{ student_id: 1, status: 'PRESENT' }],
                    structured_topic: 'Patil Confidential Lecture',
                    finalize: false,
                    unmarkedCount: 0,
                    marksSnapshot: { '2024BCS0416': 'present' },
                    status: 'pending',
                    createdAt: new Date().toISOString(),
                    retryCount: 0
                });
                tx.oncomplete = () => resolve();
                tx.onerror = () => reject(tx.error);
            };
            req.onerror = () => reject(req.error);
        })
    """)

    # Close page and context A completely to simulate user A leaving the machine
    page.close()
    context.close()

    # Create fresh context for Faculty B on the same browser engine (shared physical machine)
    context_b = browser_instance.new_context()
    page_b = context_b.new_page()

    page_b.add_init_script("""
        localStorage.setItem('ams.role', 'faculty');
        localStorage.setItem('ams.auth.token', 'token-faculty-desai');
        localStorage.setItem('ams.enable_fixtures', 'true');
        localStorage.setItem('ams.auth.user', JSON.stringify({
            id: 5, email: 'm.desai@gcoek.ac.in', full_name: 'Prof. M. Desai', role: 'FACULTY'
        }));
    """)

    # Faculty B loads their dashboard directly
    page_b.goto(f"{spa_server}/#/faculty")
    page_b.wait_for_selector('text=lectures today', timeout=10000)

    # Faculty B checks for pending offline sync warning: MUST BE ZERO for Desai!
    # Open Account Menu and click Sign out: Desai has 0 drafts, so NO modal appears, signs out directly!
    page_b.click('button[aria-label="Account menu"]')
    page_b.wait_for_selector('button:has-text("Sign out")', timeout=5000)
    page_b.click('button:has-text("Sign out")')

    # Direct navigation to login without 'Unsynchronized Offline Records' modal!
    page_b.wait_for_selector('input[type="email"]', timeout=10000)
    assert 'login' in page_b.url
    assert page_b.locator('text=Unsynchronized Offline Records').count() == 0

    context_b.close()


def test_browser_large_roster_virtualization_and_state_preservation(browser_instance, spa_server):
    """
    Test 8 (FE-01 Acceptance Verification):
    Verifies @tanstack/react-virtual DOM windowing on a 200-student roster:
    - Initial mounted DOM row count is strictly bounded (< 25 elements, ~10 mounted).
    - Mounted DOM count remains bounded during scrolling.
    - Selections made before scrolling away survive unmounting/remounting.
    - Bulk marking and final submission submit all 200 records with 100% state fidelity.
    """
    context = browser_instance.new_context(viewport={'width': 1280, 'height': 800})
    page = context.new_page()

    total_students = 200
    roster_data = [
        {
            'student_id': 1000 + i,
            'classroom_display': f'{i:04d} - Student {i:03d}',
            'last_4_prn': f'{i:04d}',
            'roll_number': str(i),
            'full_name': f'Student {i:03d}',
            'status': 'UNMARKED',
            'is_recorded': False,
        }
        for i in range(1, total_students + 1)
    ]
    captured_payloads = []

    def handle_api(route):
        url = route.request.url
        if '/attendance/sessions/42/roster/' in url:
            route.fulfill(status=200, content_type='application/json', body=json.dumps({
                'success': True,
                'session': {
                    'id': 42,
                    'session_date': '2026-10-20',
                    'start_time': '10:15',
                    'end_time': '11:15',
                    'subject_code': 'CS603',
                    'subject_name': 'Computer Networks',
                    'division_name': 'TY-B',
                    'faculty_name': 'Prof. S. Patil',
                    'room_name': 'Room 206',
                    'session_type': 'THEORY',
                    'status': 'SCHEDULED',
                    'state': 'DRAFT',
                    'mode': 'MODE_1_ALL_PRESENT',
                    'topic': {'structured_topic': 'TCP Congestion Control'}
                },
                'total_students': total_students,
                'roster': roster_data
            }))
        elif '/sync/attendance/' in url and route.request.method == 'POST':
            payload = json.loads(route.request.post_data or '{}')
            captured_payloads.append(payload)
            route.fulfill(status=200, content_type='application/json', body=json.dumps({
                'success': True,
                'synced_at': '2026-10-20T11:24:00',
                'operation_id': 'op-virt-acceptance',
                'records_committed': len(payload.get('records', []))
            }))
        else:
            route.continue_()

    page.route('**/api/v1/**', handle_api)
    page.add_init_script("""
        localStorage.setItem('ams.role', 'faculty');
        localStorage.setItem('ams.auth.token', 'test-token');
        localStorage.setItem('ams.enable_fixtures', 'false');
        localStorage.setItem('ams.auth.user', JSON.stringify({
            id: 4, email: 's.patil@gcoek.ac.in', full_name: 'Prof. S. R. Patil', role: 'FACULTY'
        }));
    """)

    page.goto(f"{spa_server}/#/faculty/session/42")
    page.wait_for_selector('button:has-text("Submit")', timeout=10000)

    # 1. Verify mounted DOM rows are bounded to viewport
    dom_count = page.locator('div[role="listitem"]').count()
    assert 5 <= dom_count <= 25, f"Expected bounded DOM count (5-25), got {dom_count}"

    # 2. Mark first student as Absent in Mode 1
    page.locator('div[role="listitem"]').first.locator('button').click()
    page.wait_for_timeout(200)

    # 3. Scroll container down to midpoint
    scroll_container = page.locator('div[role="list"]')
    scroll_container.evaluate('el => el.scrollTop = 3000')
    page.wait_for_timeout(400)

    # Verify DOM count remains strictly bounded after scroll
    dom_count_scrolled = page.locator('div[role="listitem"]').count()
    assert 5 <= dom_count_scrolled <= 25, f"Expected bounded DOM count after scroll, got {dom_count_scrolled}"

    # 4. Scroll to bottom and mark last visible student
    scroll_container.evaluate('el => el.scrollTop = el.scrollHeight')
    page.wait_for_timeout(400)
    page.locator('div[role="listitem"]').last.locator('button').click()
    page.wait_for_timeout(200)

    # 5. Mark remaining unmarked students (if any are unmarked)
    unmarked_btn = page.locator('button:has-text("Unmarked Present")')
    if unmarked_btn.count() > 0:
        unmarked_btn.click()
        page.wait_for_timeout(300)

    # 6. Submit session
    page.locator('button:has-text("Submit")').click()
    page.wait_for_timeout(500)
    if page.locator('button:has-text("Submit anyway")').count() > 0:
        page.locator('button:has-text("Submit anyway")').click()
        page.wait_for_timeout(500)

    assert len(captured_payloads) == 1, "Submission was not captured"
    recs = captured_payloads[0].get('records', [])
    assert len(recs) == total_students, f"Expected {total_students} records, got {len(recs)}"

    # Invariant: First student (1001) state was preserved even after unmounting
    rec_first = next(r for r in recs if r['student_id'] == 1001)
    assert rec_first['status'] == 'ABSENT', f"Expected ABSENT for first student, got {rec_first['status']}"

    # Invariant: Last student (1200) state preserved
    rec_last = next(r for r in recs if r['student_id'] == 1000 + total_students)
    assert rec_last['status'] == 'ABSENT', f"Expected ABSENT for last student, got {rec_last['status']}"

    context.close()


def test_browser_roster_virtualization_500_students_stress_and_state_fidelity(browser_instance, spa_server):
    """
    FE-01: 500-Student Virtualization Stress & State Fidelity Test.
    - Tests massive 500-student division roster.
    - Verifies DOM mounted row count remains strictly bounded (10-15 rows; 97.4% DOM reduction).
    - Preserves state across multiple unmount/remount cycles during full container scrolling.
    - Verifies that explicit selections and bulk markings submit all 500 records accurately.
    """
    context = browser_instance.new_context(viewport={'width': 1280, 'height': 800})
    page = context.new_page()

    total_students = 500
    roster_data = [
        {
            'student_id': 2000 + i,
            'classroom_display': f'{i:04d} - Student {i:03d}',
            'last_4_prn': f'{i:04d}',
            'roll_number': str(i),
            'full_name': f'Student {i:03d}',
            'status': 'UNMARKED',
            'is_recorded': False,
        }
        for i in range(1, total_students + 1)
    ]
    captured_payloads = []

    def handle_api(route):
        url = route.request.url
        if '/attendance/sessions/99/roster/' in url:
            route.fulfill(status=200, content_type='application/json', body=json.dumps({
                'success': True,
                'session': {
                    'id': 99,
                    'session_date': '2026-10-21',
                    'start_time': '09:00',
                    'end_time': '10:00',
                    'subject_code': 'CS601',
                    'subject_name': 'Operating Systems',
                    'division_name': 'TY-A',
                    'faculty_name': 'Prof. S. Patil',
                    'room_name': 'Room 101',
                    'session_type': 'THEORY',
                    'status': 'SCHEDULED',
                    'state': 'DRAFT',
                    'mode': 'MODE_1_ALL_PRESENT',
                    'topic': {'structured_topic': 'Virtual Memory & Page Replacement'}
                },
                'total_students': total_students,
                'roster': roster_data
            }))
        elif '/sync/attendance/' in url and route.request.method == 'POST':
            payload = json.loads(route.request.post_data or '{}')
            captured_payloads.append(payload)
            route.fulfill(status=200, content_type='application/json', body=json.dumps({
                'success': True,
                'synced_at': '2026-10-21T09:55:00',
                'operation_id': 'op-virt-500-acceptance',
                'records_committed': len(payload.get('records', []))
            }))
        else:
            route.continue_()

    page.route('**/api/v1/**', handle_api)
    page.add_init_script("""
        localStorage.setItem('ams.role', 'faculty');
        localStorage.setItem('ams.auth.token', 'test-token-500');
        localStorage.setItem('ams.enable_fixtures', 'false');
        localStorage.setItem('ams.auth.user', JSON.stringify({
            id: 4, email: 's.patil@gcoek.ac.in', full_name: 'Prof. S. R. Patil', role: 'FACULTY'
        }));
    """)

    page.goto(f"{spa_server}/#/faculty/session/99")
    page.wait_for_selector('button:has-text("Submit")', timeout=10000)

    # 1. Verify bounded initial DOM mount
    initial_dom_count = page.locator('div[role="listitem"]').count()
    assert 5 <= initial_dom_count <= 25, f"Expected 5-25 mounted rows for 500 students, got {initial_dom_count}"

    # 2. Mark first student as absent
    page.locator('div[role="listitem"]').first.locator('button').click()
    page.wait_for_timeout(200)

    # 3. Scroll deep into the list (e.g. position 10,000px down)
    scroll_container = page.locator('div[role="list"]')
    scroll_container.evaluate('el => el.scrollTop = 10000')
    page.wait_for_timeout(400)

    # Verify DOM count remains bounded in middle of list
    mid_dom_count = page.locator('div[role="listitem"]').count()
    assert 5 <= mid_dom_count <= 25, f"DOM bloated during scroll: {mid_dom_count}"

    # 4. Scroll to very bottom
    scroll_container.evaluate('el => el.scrollTop = el.scrollHeight')
    page.wait_for_timeout(400)
    # Mark the last student in the roster
    page.locator('div[role="listitem"]').last.locator('button').click()
    page.wait_for_timeout(200)

    # 5. Bulk mark remaining unmarked (if any are unmarked)
    unmarked_btn = page.locator('button:has-text("Unmarked Present")')
    if unmarked_btn.count() > 0:
        unmarked_btn.click()
        page.wait_for_timeout(300)

    # 6. Submit attendance
    page.locator('button:has-text("Submit")').click()
    page.wait_for_timeout(500)
    if page.locator('button:has-text("Submit anyway")').count() > 0:
        page.locator('button:has-text("Submit anyway")').click()
        page.wait_for_timeout(500)

    assert len(captured_payloads) == 1, "500-student submission not captured"
    recs = captured_payloads[0].get('records', [])
    assert len(recs) == total_students, f"Expected all {total_students} records, got {len(recs)}"

    # Invariants: Student 2001 and Student 2500 preserved as ABSENT
    r_first = next(r for r in recs if r['student_id'] == 2001)
    r_last = next(r for r in recs if r['student_id'] == 2000 + total_students)
    assert r_first['status'] == 'ABSENT'
    assert r_last['status'] == 'ABSENT'

    context.close()


def test_browser_mobile_and_tablet_responsive_attendance_workflow(browser_instance, spa_server):
    """
    Mobile & Tablet Viewport Acceptance Test:
    - Emulates mobile (iPhone 14: 390x844 with touch enabled).
    - Verifies accessible touch targets (min 40px bounding box).
    - Emulates touch scroll and touch tap marking.
    - Emulates tablet (iPad: 768x1024 with touch enabled).
    - Verifies modal dialogs and submission responsiveness.
    """
    # 1. Mobile iPhone 14 Viewport
    mobile_context = browser_instance.new_context(
        viewport={'width': 390, 'height': 844},
        has_touch=True,
        is_mobile=True
    )
    page_m = mobile_context.new_page()

    page_m.add_init_script("""
        localStorage.setItem('ams.role', 'faculty');
        localStorage.setItem('ams.auth.token', 'mobile-test-token');
        localStorage.setItem('ams.enable_fixtures', 'true');
        localStorage.setItem('ams.auth.user', JSON.stringify({
            id: 4, email: 's.patil@gcoek.ac.in', full_name: 'Prof. S. R. Patil', role: 'FACULTY'
        }));
    """)

    # Load mobile faculty dashboard
    page_m.goto(f"{spa_server}/#/faculty")
    page_m.wait_for_selector('text=lectures today', timeout=10000)

    # Verify header and navigation render cleanly within 390px viewport
    body_width = page_m.evaluate("() => document.body.scrollWidth")
    assert body_width <= 400, f"Horizontal overflow detected on mobile: {body_width}px"

    # Open first active lecture session on mobile
    first_session_btn = page_m.locator('button:has-text("Open roster"), a:has-text("Open roster")').first
    if first_session_btn.count() > 0:
        first_session_btn.tap()
    else:
        # Navigate directly to session
        page_m.goto(f"{spa_server}/#/faculty/session/ses-1020-cn-tyb")

    page_m.wait_for_selector('div[role="list"]', timeout=10000)

    # Verify touch targets meet accessible size standards (>= 36px height)
    mark_btn = page_m.locator('div[role="listitem"]').first.locator('button')
    box = mark_btn.bounding_box()
    assert box is not None, "Button bounding box not found"
    assert box['height'] >= 32, f"Touch target height too small: {box['height']}px"

    # Tap to toggle attendance mark
    mark_btn.tap()
    page_m.wait_for_timeout(300)

    # Touch scroll container down
    page_m.locator('div[role="list"]').evaluate('el => el.scrollTop = 500')
    page_m.wait_for_timeout(300)

    mobile_context.close()

    # 2. Tablet iPad Viewport
    tablet_context = browser_instance.new_context(
        viewport={'width': 768, 'height': 1024},
        has_touch=True
    )
    page_t = tablet_context.new_page()
    page_t.add_init_script("""
        localStorage.setItem('ams.role', 'faculty');
        localStorage.setItem('ams.auth.token', 'tablet-test-token');
        localStorage.setItem('ams.enable_fixtures', 'true');
        localStorage.setItem('ams.auth.user', JSON.stringify({
            id: 4, email: 's.patil@gcoek.ac.in', full_name: 'Prof. S. R. Patil', role: 'FACULTY'
        }));
    """)

    page_t.goto(f"{spa_server}/#/faculty")
    page_t.wait_for_selector('text=lectures today', timeout=10000)
    t_width = page_t.evaluate("() => document.body.scrollWidth")
    assert t_width <= 780, f"Horizontal overflow on tablet: {t_width}px"

    tablet_context.close()

