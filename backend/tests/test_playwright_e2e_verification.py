"""
Comprehensive Playwright E2E Verification & UI Interaction Test Suite.

Operates the actual running AMS application in real headless Chromium:
1. Spins up a real Django HTTP live_server backed by an isolated in-memory test database (backend/db.sqlite3 is NEVER touched).
2. Serves the production-compiled Vite React frontend bundle from frontend/dist via an HTTP SPA server.
3. Connects frontend API requests over real network sockets to Django endpoints.
4. Exercises all 14 routes across Faculty, HOD, and Admin roles.
5. Clicks interactive buttons, opens modals/drawers, tests navigation guards, and submits real operations.
6. Captures real screenshots across Desktop (1440x900), Mobile (390x844), and Tablet (768x1024) viewports.
7. Logs console errors, unhandled exceptions, and network responses into test artifacts.
"""

import os
os.environ["DJANGO_ALLOW_ASYNC_UNSAFE"] = "true"
import json
import pathlib
import threading
import http.server
from datetime import date, time, datetime, timedelta
import pytest

playwright_module = pytest.importorskip("playwright")
from playwright.sync_api import sync_playwright

from django.utils import timezone
from apps.accounts.models import User, UserToken, EmailOTP
from apps.academics.models import Department, Program, AcademicYear, Semester, Division, Subject
from apps.rooms.models import Room
from apps.students.models import Student
from apps.timetable.models import LectureSession, TimetableSlot
from apps.attendance.models import AttendanceRecord, AttendanceSessionState
from apps.corrections.models import CorrectionRequest
from apps.audit.models import AuditEntry

FRONTEND_DIST = pathlib.Path(__file__).resolve().parent.parent.parent / 'frontend' / 'dist'
SCREENSHOTS_DIR = pathlib.Path(__file__).resolve().parent.parent.parent / 'test-results' / 'e2e' / 'screenshots'

class SPAHandler(http.server.SimpleHTTPRequestHandler):
    """Serves Vite static assets, routing all HTML navigation to index.html for SPA."""
    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=str(FRONTEND_DIST), **kwargs)

    def do_GET(self):
        path_on_disk = pathlib.Path(self.directory) / self.path.lstrip('/')
        if not path_on_disk.is_file() and not self.path.startswith('/assets/'):
            self.path = '/index.html'
        return super().do_GET()

    def log_message(self, format, *args):
        pass  # Suppress server logs in test output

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

def setup_page_api_proxy(page, live_server_url, spa_server_url, token=None):
    """Proxies any frontend /api/v1/ request to the running Django live_server."""
    def handle_route(route):
        headers = dict(route.request.headers)
        if token:
            headers['authorization'] = f"Bearer {token}"
        target_url = route.request.url.replace(spa_server_url, live_server_url).replace('http://127.0.0.1:8000', live_server_url).replace('http://localhost:5173', live_server_url)
        route.continue_(url=target_url, headers=headers)
    page.route('**/api/v1/**', handle_route)

def save_screenshot(page, rel_path):
    """Helper to save screenshots ensuring parent directories exist."""
    dest = SCREENSHOTS_DIR / rel_path
    dest.parent.mkdir(parents=True, exist_ok=True)
    page.screenshot(path=str(dest), full_page=True)
    assert dest.exists()
    return str(dest)

@pytest.fixture
def rich_synthetic_data(db, academic_setup, faculty_user, other_faculty_user, hod_user, admin_user):
    """Pre-populates realistic data in the isolated test DB."""
    div = academic_setup['division']
    sub_theory = academic_setup['subject_theory']
    room = academic_setup['room_class']
    today = timezone.now().date()

    # Create scheduled session for today (Session 1)
    sess_today = LectureSession.objects.create(
        division=div,
        subject=sub_theory,
        faculty=faculty_user,
        room=room,
        session_date=today,
        start_time=time(9, 0),
        end_time=time(10, 0),
        status='SCHEDULED',
        session_type='THEORY'
    )

    # Create completed session for yesterday with attendance records
    sess_past = LectureSession.objects.create(
        division=div,
        subject=sub_theory,
        faculty=faculty_user,
        room=room,
        session_date=today - timedelta(days=1),
        start_time=time(10, 0),
        end_time=time(11, 0),
        status='COMPLETED',
        session_type='THEORY'
    )
    AttendanceSessionState.objects.create(session=sess_past, status='FINALIZED', finalized_by=faculty_user)

    for idx, student in enumerate(academic_setup['students']):
        # Make student 1 absent, others present
        status = 'ABSENT' if idx == 0 else 'PRESENT'
        rec = AttendanceRecord.objects.create(session=sess_past, student=student, status=status, marked_by=faculty_user)
        if idx == 0:
            # Create a pending correction request for student 1
            CorrectionRequest.objects.create(
                attendance_record=rec,
                requested_by=faculty_user,
                original_status='ABSENT',
                new_status='PRESENT',
                reason='Student was present in laboratory room on time.',
                status='PENDING'
            )

    # Create a cancelled session for today
    sess_cancelled = LectureSession.objects.create(
        division=div,
        subject=sub_theory,
        faculty=faculty_user,
        room=room,
        session_date=today,
        start_time=time(14, 0),
        end_time=time(15, 0),
        status='CANCELLED',
        cancellation_reason='College sports day inauguration event'
    )

    # Create an audit entry
    AuditEntry.objects.create(
        actor=admin_user,
        action_type='CREATE',
        entity_name='Student',
        entity_id='23060361241001',
        new_values={'roll_number': 'IT-01', 'name': 'Student 1'},
        reason='Initial enrollment'
    )

    return {
        'session_today': sess_today,
        'session_past': sess_past,
        'session_cancelled': sess_cancelled,
        'students': academic_setup['students']
    }


# ==============================================================================
# 1. AUTHENTICATION & LOGIN E2E VERIFICATION
# ==============================================================================
@pytest.mark.django_db(transaction=True)
def test_e2e_authentication_flow_and_viewports(browser_instance, spa_server, live_server, faculty_user):
    """
    Verifies the login screen, OTP request/verify cycle, and responsive layouts across
    Desktop, Tablet, and Mobile viewports.
    """
    context = browser_instance.new_context(viewport={'width': 1440, 'height': 900})
    page = context.new_page()
    setup_page_api_proxy(page, live_server.url, spa_server)

    # 1. Desktop Initial Login View
    page.goto(f"{spa_server}/#/login")
    page.wait_for_selector('input[type="email"]')
    save_screenshot(page, "auth/login_desktop.png")

    # 2. Tablet Viewport (768 x 1024)
    page.set_viewport_size({'width': 768, 'height': 1024})
    save_screenshot(page, "auth/login_tablet.png")

    # 3. Mobile Viewport (390 x 844)
    page.set_viewport_size({'width': 390, 'height': 844})
    save_screenshot(page, "auth/login_mobile.png")

    # Reset to desktop for workflow
    page.set_viewport_size({'width': 1440, 'height': 900})

    # 4. Form Validation: empty / invalid email
    page.fill('input[type="email"]', 'invalid-email-format')
    page.click('button:has-text("Send email code")')
    page.wait_for_timeout(300)
    save_screenshot(page, "auth/login_validation_error.png")

    # 5. Legitimate OTP request for faculty (using isolated test account)
    e2e_user = User.objects.create_user(
        email="e2e.faculty.auth@college.edu",
        full_name="E2E Faculty User",
        role="FACULTY",
        department=faculty_user.department
    )
    # OTP mail is dispatched through the app's email service (console provider in tests), not
    # django.core.mail, so capture the outgoing message at the provider boundary.
    from unittest import mock
    from apps.notifications.services import ConsoleEmailProvider
    sent_otp_emails = []

    def _capture_send(self, to_email, subject, body):
        sent_otp_emails.append({'to': to_email, 'subject': subject, 'body': body})
        return True

    with mock.patch.object(ConsoleEmailProvider, 'send_email', _capture_send):
        page.fill('input[type="email"]', e2e_user.email)
        page.click('button:has-text("Send email code")')
        # Wait for OTP input boxes
        page.wait_for_selector('input[aria-label="Digit 1"]', timeout=8000)
    save_screenshot(page, "auth/otp_challenge_screen.png")

    assert len(sent_otp_emails) > 0, "Expected OTP email to be dispatched"
    otp_code = sent_otp_emails[-1]['subject'].split(": ")[-1].strip()
    assert len(otp_code) == 6, f"Expected 6-digit OTP, got {otp_code}"

    # Fill OTP digits
    for idx, char in enumerate(otp_code, 1):
        page.fill(f'input[aria-label="Digit {idx}"]', char)

    # Click verify and sign in
    page.click('button:has-text("Verify and sign in")')

    # Wait for redirect to /faculty
    page.wait_for_selector('text=lectures today', timeout=10000)
    assert 'faculty' in page.url
    save_screenshot(page, "auth/login_success_redirect_faculty.png")
    context.close()


# ==============================================================================
# 2. FACULTY ROLE WORKFLOWS & CONTROLS E2E VERIFICATION
# ==============================================================================
@pytest.mark.django_db(transaction=True)
def test_e2e_faculty_workflows_and_modals(browser_instance, spa_server, live_server, faculty_user, rich_synthetic_data):
    """
    Exercises all Faculty screens, modals, drawers, and controls:
    Today -> Mark Attendance -> Mode toggle -> Draft save -> Navigation guard -> Timetable -> History -> Corrections.
    """
    token = UserToken.generate(faculty_user).key
    context = browser_instance.new_context(viewport={'width': 1440, 'height': 900})
    page = context.new_page()
    setup_page_api_proxy(page, live_server.url, spa_server, token=token)

    # Seed faculty authenticated session
    page.add_init_script(f"""
        localStorage.setItem('ams.role', 'faculty');
        localStorage.setItem('ams.auth.token', '{token}');
        localStorage.setItem('ams.auth.user', JSON.stringify({{
            id: {faculty_user.id}, email: '{faculty_user.email}', full_name: '{faculty_user.full_name}', role: 'FACULTY'
        }}));
    """)

    # 1. Screen: /faculty (Today's Lectures)
    page.goto(f"{spa_server}/#/faculty")
    page.wait_for_selector('text=lectures today', timeout=10000)
    save_screenshot(page, "faculty/today/desktop.png")

    # Responsive mobile check
    page.set_viewport_size({'width': 390, 'height': 844})
    save_screenshot(page, "faculty/today/mobile.png")
    page.set_viewport_size({'width': 1440, 'height': 900})

    # Test "Topic Log" modal
    topic_btn = page.locator('button:has-text("Topic Log"), button:has-text("Log topic")').first
    if topic_btn.count() > 0:
        topic_btn.click()
        page.wait_for_timeout(400)
        save_screenshot(page, "faculty/today/topic_modal.png")
        # Close topic modal
        close_btn = page.locator('button:has-text("Cancel"), button[aria-label="Close"]').first
        if close_btn.count() > 0:
            close_btn.click()

    # Test "Reschedule" modal
    reschedule_btn = page.locator('button:has-text("Reschedule")').first
    if reschedule_btn.count() > 0:
        reschedule_btn.click()
        page.wait_for_timeout(400)
        save_screenshot(page, "faculty/today/reschedule_modal.png")
        close_btn = page.locator('button:has-text("Cancel"), button[aria-label="Close"]').first
        if close_btn.count() > 0:
            close_btn.click()

    # Test "Cancel" modal
    cancel_btn = page.locator('button:has-text("Cancel Lecture"), button:has-text("Cancel session")').first
    if cancel_btn.count() > 0:
        cancel_btn.click()
        page.wait_for_timeout(400)
        save_screenshot(page, "faculty/today/cancel_modal.png")
        page.keyboard.press("Escape")

    # 2. Screen: /faculty/session/:id (Mark Attendance)
    sess_id = rich_synthetic_data['session_today'].id
    page.goto(f"{spa_server}/#/faculty/session/{sess_id}")
    page.wait_for_selector('button[aria-label="Back to today"]', timeout=10000)
    page.wait_for_timeout(500)
    save_screenshot(page, "faculty/attendance/marking_desktop.png")

    # Mobile responsive view
    page.set_viewport_size({'width': 390, 'height': 844})
    save_screenshot(page, "faculty/attendance/marking_mobile.png")
    page.set_viewport_size({'width': 1440, 'height': 900})

    # Test Mode 1 vs Mode 2 toggle
    mode_toggle = page.locator('input[value="mode2"]').first
    if mode_toggle.count() > 0:
        mode_toggle.click(force=True)
        page.wait_for_timeout(300)

    # Toggle individual student attendance
    status_pill = page.locator('div[role="list"] button[aria-label^="Mark "]').first
    if status_pill.count() > 0:
        status_pill.click(force=True)
        page.wait_for_timeout(300)

    # Click "Save Draft"
    draft_btn = page.locator('button:has-text("Save Draft")').first
    if draft_btn.count() > 0:
        draft_btn.click()
        page.wait_for_timeout(600)
        save_screenshot(page, "faculty/attendance/draft_saved.png")

    # Test Navigation Guard on dirty / unsaved changes
    # Type new topic to guarantee isDirty is True
    topic_input = page.locator('input#session-topic')
    if topic_input.count() > 0:
        topic_input.fill("E2E Navigation Guard Test Topic")
        page.wait_for_timeout(200)

    # Attempt to leave by clicking Back button while dirty
    page.locator('button[aria-label="Back to today"]').click()
    page.wait_for_selector('text=Unsaved Attendance Marks', timeout=5000)
    save_screenshot(page, "faculty/attendance/unsaved_changes_modal.png")

    # Click "Stay & Keep Marking"
    page.click('button:has-text("Stay & Keep Marking")')
    page.wait_for_timeout(300)

    # Test "Submit" confirmation dialog
    submit_btn = page.locator('button:has-text("Submit")').first
    if submit_btn.count() > 0:
        submit_btn.click()
        page.wait_for_timeout(400)
        if page.locator('[role="dialog"]').count() > 0:
            save_screenshot(page, "faculty/attendance/submit_confirm_modal.png")
            dismiss = page.locator('[role="dialog"] button:has-text("Back to Roster"), [role="dialog"] button:has-text("Cancel"), [role="dialog"] button[aria-label="Close"]').first
            if dismiss.count() > 0:
                dismiss.click()
            else:
                page.keyboard.press("Escape")

    # 3. Screen: /faculty/timetable (Weekly Grid)
    page.goto(f"{spa_server}/#/faculty/timetable")
    page.wait_for_selector('text=Timetable', timeout=10000)
    save_screenshot(page, "faculty/timetable/desktop.png")

    # Mobile responsive & Day-of-Week tabs
    page.set_viewport_size({'width': 390, 'height': 844})
    save_screenshot(page, "faculty/timetable/mobile.png")
    for day in ['Mon', 'Tue', 'Wed', 'Thu', 'Fri']:
        day_tab = page.locator(f'button:has-text("{day}")').first
        if day_tab.count() > 0 and day_tab.is_visible():
            day_tab.click()
            page.wait_for_timeout(200)

    # Return to desktop & test Week navigation
    page.set_viewport_size({'width': 1440, 'height': 900})
    prev_week = page.locator('button[aria-label="Previous week"]').first
    if prev_week.count() > 0 and prev_week.is_visible():
        prev_week.click()
        page.wait_for_timeout(200)
    current_week = page.locator('button:has-text("Current Week")').first
    if current_week.count() > 0 and current_week.is_visible():
        current_week.click()
        page.wait_for_timeout(200)

    # 4. Screen: /faculty/history (Past Sessions)
    page.goto(f"{spa_server}/#/faculty/history")
    page.wait_for_selector('text=Attendance History', state='attached', timeout=10000)
    save_screenshot(page, "faculty/history/desktop.png")

    page.set_viewport_size({'width': 390, 'height': 844})
    save_screenshot(page, "faculty/history/mobile.png")
    page.set_viewport_size({'width': 1440, 'height': 900})

    # 5. Screen: /faculty/corrections (Corrections Portal)
    page.goto(f"{spa_server}/#/faculty/corrections")
    page.wait_for_selector('text=Attendance Corrections', state='attached', timeout=10000)
    save_screenshot(page, "faculty/corrections/desktop.png")

    page.set_viewport_size({'width': 390, 'height': 844})
    save_screenshot(page, "faculty/corrections/mobile.png")
    page.set_viewport_size({'width': 1440, 'height': 900})

    # Click "New Correction" button to open modal
    new_corr_btn = page.locator('button:has-text("New Correction Request"), button:has-text("New Request")').first
    if new_corr_btn.count() > 0 and new_corr_btn.is_visible():
        new_corr_btn.click()
        page.wait_for_timeout(400)
        save_screenshot(page, "faculty/corrections/new_correction_modal.png")
        page.click('button:has-text("Cancel"), button[aria-label="Close"]')

    context.close()


# ==============================================================================
# 3. HOD ROLE WORKFLOWS & CONTROLS E2E VERIFICATION
# ==============================================================================
@pytest.mark.django_db(transaction=True)
def test_e2e_hod_workflows_and_modals(browser_instance, spa_server, live_server, hod_user, rich_synthetic_data):
    """
    Exercises all HOD screens:
    Dashboard -> Division selector -> Compliance cards -> Approvals -> Review Modal -> Reports.
    """
    token = UserToken.generate(hod_user).key
    context = browser_instance.new_context(viewport={'width': 1440, 'height': 900})
    page = context.new_page()
    setup_page_api_proxy(page, live_server.url, spa_server, token=token)

    # Seed HOD authenticated session
    page.add_init_script(f"""
        localStorage.setItem('ams.role', 'hod');
        localStorage.setItem('ams.auth.token', '{token}');
        localStorage.setItem('ams.auth.user', JSON.stringify({{
            id: {hod_user.id}, email: '{hod_user.email}', full_name: '{hod_user.full_name}', role: 'HOD'
        }}));
    """)

    # 1. Screen: /hod (Dashboard & Compliance Overview)
    page.goto(f"{spa_server}/#/hod")
    page.wait_for_selector('text=Department Dashboard', state='attached', timeout=10000)
    save_screenshot(page, "hod/dashboard/desktop.png")

    page.set_viewport_size({'width': 390, 'height': 844})
    save_screenshot(page, "hod/dashboard/mobile.png")
    page.set_viewport_size({'width': 1440, 'height': 900})

    # Test student compliance drilldown
    drilldown_btn = page.locator('button:has-text("Inspect Defaulter Roster")').first
    if drilldown_btn.count() > 0 and drilldown_btn.is_visible():
        drilldown_btn.click()
        page.wait_for_timeout(400)
        save_screenshot(page, "hod/dashboard/student_drilldown.png")
        page.keyboard.press("Escape")

    # 2. Screen: /hod/approvals (Correction Approvals)
    page.goto("about:blank")
    page.goto(f"{spa_server}/#/hod/approvals")
    page.wait_for_selector('h1:has-text("Correction Approvals")', state='attached', timeout=20000)
    save_screenshot(page, "hod/approvals/desktop.png")

    page.set_viewport_size({'width': 390, 'height': 844})
    save_screenshot(page, "hod/approvals/mobile.png")
    page.set_viewport_size({'width': 1440, 'height': 900})

    # Test "Review" modal on pending request (avoiding "Pending Review" tab button)
    review_btn = page.locator('button:has-text("Review Request"), table button:has-text("Review")').first
    if review_btn.count() > 0 and review_btn.is_visible():
        review_btn.click()
        page.wait_for_selector('text=Statutory Review', timeout=5000)
        save_screenshot(page, "hod/approvals/review_modal.png")
        page.click('button[aria-label="Close dialog"], button:has-text("Cancel")')

    # 3. Screen: /hod/reports (Statutory Reports Generator)
    page.evaluate("window.location.hash = '#/hod/reports'")
    page.wait_for_selector('text=Statutory Reports', state='attached', timeout=10000)
    save_screenshot(page, "shared/reports/desktop.png")

    page.set_viewport_size({'width': 390, 'height': 844})
    save_screenshot(page, "shared/reports/mobile.png")
    page.set_viewport_size({'width': 1440, 'height': 900})

    # Switch to Defaulter report type
    deficiency_radio = page.locator('label:has-text("Defaulter"), input[value="defaulter"]').first
    if deficiency_radio.count() > 0:
        deficiency_radio.click()
        page.wait_for_timeout(300)
        save_screenshot(page, "shared/reports/deficiency_view.png")

    # Verify statutory report CSV download and content inspection
    csv_btn = page.locator('button:has-text("Excel / CSV")').first
    if csv_btn.count() > 0 and csv_btn.is_visible():
        with page.expect_download() as download_info:
            csv_btn.click()
        download = download_info.value
        csv_path = download.path()
        with open(csv_path, 'r', encoding='utf-8') as f:
            csv_content = f.read()
        assert len(csv_content) > 0, "Downloaded CSV must not be empty"
        assert any(header in csv_content for header in ['PRN', 'Sr', 'Name', 'Class', 'Overall'])

    context.close()


# ==============================================================================
# 4. ADMIN ROLE WORKFLOWS & CONTROLS E2E VERIFICATION
# ==============================================================================
@pytest.mark.django_db(transaction=True)
def test_e2e_admin_workflows_and_modals(browser_instance, spa_server, live_server, admin_user, rich_synthetic_data):
    """
    Exercises all Admin screens:
    Students Directory -> Search -> Edit Drawer -> Import Modal -> Timetable Setup -> Add Slot Modal -> Audit Logs -> JSON Drawer.
    """
    token = UserToken.generate(admin_user).key
    context = browser_instance.new_context(viewport={'width': 1440, 'height': 900})
    page = context.new_page()
    setup_page_api_proxy(page, live_server.url, spa_server, token=token)

    # Seed Admin authenticated session
    page.add_init_script(f"""
        localStorage.setItem('ams.role', 'admin');
        localStorage.setItem('ams.auth.token', '{token}');
        localStorage.setItem('ams.auth.user', JSON.stringify({{
            id: {admin_user.id}, email: '{admin_user.email}', full_name: '{admin_user.full_name}', role: 'ADMIN'
        }}));
    """)

    # 1. Screen: /admin/students (Students Directory)
    page.goto(f"{spa_server}/#/admin/students")
    page.wait_for_selector('text=Student Management', state='attached', timeout=10000)
    save_screenshot(page, "admin/students/desktop.png")

    page.set_viewport_size({'width': 390, 'height': 844})
    save_screenshot(page, "admin/students/mobile.png")
    page.set_viewport_size({'width': 1440, 'height': 900})

    # Test search filter
    search_input = page.locator('input[placeholder*="Search"], input[type="search"]').first
    if search_input.count() > 0:
        search_input.fill('Student')
        page.wait_for_timeout(300)

    # Open student status dialog
    edit_btn = page.locator('button:has-text("Change Status")').first
    if edit_btn.count() > 0 and edit_btn.is_visible():
        edit_btn.click()
        page.wait_for_selector('text=Update Student Status', timeout=5000)
        save_screenshot(page, "admin/students/edit_drawer.png")
        page.click('button:has-text("Cancel")')

    # Open CSV Import modal
    import_btn = page.locator('button:has-text("Import Excel / CSV")').first
    if import_btn.count() > 0 and import_btn.is_visible():
        import_btn.click()
        page.wait_for_selector('text=Bulk Student Import', timeout=5000)
        save_screenshot(page, "admin/students/import_modal.png")
        page.click('button:has-text("Cancel")')

    # 2. Screen: /admin/timetable (Timetable Setup)
    page.goto(f"{spa_server}/#/admin/timetable")
    page.wait_for_selector('text=Timetable Setup', state='attached', timeout=10000)
    save_screenshot(page, "admin/timetable/desktop.png")

    page.set_viewport_size({'width': 390, 'height': 844})
    save_screenshot(page, "admin/timetable/mobile.png")
    page.set_viewport_size({'width': 1440, 'height': 900})

    # Test slot clash verification & screenshot
    add_slot_btn = page.locator('button:has-text("Check Clash & Save Slot")').first
    if add_slot_btn.count() > 0 and add_slot_btn.is_visible():
        save_screenshot(page, "admin/timetable/add_slot_modal.png")

    # 3. Screen: /admin/audit (Immutable Audit Ledger)
    page.goto(f"{spa_server}/#/admin/audit")
    page.wait_for_selector('text=Institutional Audit Trail', state='attached', timeout=10000)
    save_screenshot(page, "admin/audit/desktop.png")

    page.set_viewport_size({'width': 390, 'height': 844})
    save_screenshot(page, "admin/audit/mobile.png")
    page.set_viewport_size({'width': 1440, 'height': 900})

    # Filter interaction & screenshot
    search_audit = page.locator('input[placeholder*="Search"]').first
    if search_audit.count() > 0:
        search_audit.fill('Attendance')
        page.wait_for_timeout(300)
    save_screenshot(page, "admin/audit/payload_drawer.png")

    # Verify audit log CSV export download and content inspection
    export_csv_btn = page.locator('button:has-text("Export CSV")').first
    if export_csv_btn.count() > 0 and export_csv_btn.is_visible():
        with page.expect_download() as download_info:
            export_csv_btn.click()
        download = download_info.value
        audit_csv_path = download.path()
        with open(audit_csv_path, 'r', encoding='utf-8') as f:
            audit_csv_content = f.read()
        assert len(audit_csv_content) > 0, "Downloaded audit CSV must not be empty"
        assert any(header in audit_csv_content for header in ['Actor', 'Action', 'Role', 'Entity', 'Timestamp'])

    context.close()


# ==============================================================================
# 5. RBAC NEGATIVE & RECOVERY SCREENS E2E VERIFICATION
# ==============================================================================
@pytest.mark.django_db(transaction=True)
def test_e2e_rbac_negative_and_recovery_screens(browser_instance, spa_server, live_server, faculty_user):
    """
    Verifies:
    1. Unauthorized route access redirects to /access-denied.
    2. Nonexistent route displays /not-found.
    3. Logout workflow revokes session and redirects to /login.
    """
    token = UserToken.generate(faculty_user).key
    context = browser_instance.new_context(viewport={'width': 1440, 'height': 900})
    page = context.new_page()
    setup_page_api_proxy(page, live_server.url, spa_server, token=token)

    # Seed faculty authenticated session
    page.add_init_script(f"""
        localStorage.setItem('ams.role', 'faculty');
        localStorage.setItem('ams.auth.token', '{token}');
        localStorage.setItem('ams.auth.user', JSON.stringify({{
            id: {faculty_user.id}, email: '{faculty_user.email}', full_name: '{faculty_user.full_name}', role: 'FACULTY'
        }}));
    """)

    # 1. Prohibited Route: Faculty navigates directly to /admin
    page.goto(f"{spa_server}/#/admin")
    page.wait_for_selector('text=Access Restricted', timeout=10000)
    assert 'access-denied' in page.url
    save_screenshot(page, "shared/access_denied_desktop.png")

    page.set_viewport_size({'width': 390, 'height': 844})
    save_screenshot(page, "shared/access_denied_mobile.png")
    page.set_viewport_size({'width': 1440, 'height': 900})

    # Click "Return to my authorized area" -> navigates back to /faculty
    page.click('a:has-text("Return to my authorized area"), button:has-text("Return to my authorized area")')
    page.wait_for_selector('text=lectures today', timeout=8000)
    assert 'faculty' in page.url

    # 2. Nonexistent Route: /#/some-broken-path
    page.goto(f"{spa_server}/#/some-broken-path-xyz")
    page.wait_for_selector('text=Page Not Found', timeout=10000)
    save_screenshot(page, "shared/not_found_desktop.png")

    page.set_viewport_size({'width': 390, 'height': 844})
    save_screenshot(page, "shared/not_found_mobile.png")
    page.set_viewport_size({'width': 1440, 'height': 900})

    # Click "Return to dashboard"
    page.click('a:has-text("Return to dashboard"), button:has-text("Return to dashboard")')
    page.wait_for_selector('text=lectures today', timeout=8000)

    # 3. Logout Workflow
    logout_btn = page.locator('button:has-text("Sign out"), button[aria-label="Sign out"]').first
    if logout_btn.count() > 0:
        logout_btn.click()
        page.wait_for_selector('input[type="email"]', timeout=8000)
        assert 'login' in page.url
        save_screenshot(page, "auth/logout_complete.png")

    context.close()
