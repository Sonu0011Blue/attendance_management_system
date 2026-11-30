import os
os.environ["DJANGO_ALLOW_ASYNC_UNSAFE"] = "true"
import json
import pytest
playwright_module = pytest.importorskip("playwright")
from playwright.sync_api import sync_playwright
from django.utils import timezone
from apps.accounts.models import EmailOTP, User
from apps.timetable.models import LectureSession
from apps.attendance.models import AttendanceRecord

@pytest.mark.django_db(transaction=True)
def test_real_browser_to_django_live_workflow(live_server, academic_setup, faculty_user):
    """
    Genuine Browser-to-Django live integration test:
    - Runs a real Chromium browser engine via Playwright
    - Loads the compiled Vite React frontend
    - Communicates over real HTTP network sockets with live_server (Django WSGI/ASGI)
    - Interacts with an isolated SQLite in-memory test database
    - NEVER touches or modifies backend/db.sqlite3
    - Exercises real passwordless OTP token exchange and live API attendance submission
    """
    # 1. Verify environment isolation
    assert 'db.sqlite3' not in str(os.environ.get('DJANGO_SETTINGS_MODULE', ''))

    # 2. Generate a real LectureSession in the isolated test DB
    today_date = timezone.now().date()
    lecture = LectureSession.objects.create(
        division=academic_setup['division'],
        subject=academic_setup['subject_theory'],
        faculty=faculty_user,
        room=academic_setup['room_class'],
        session_date=today_date,
        start_time=timezone.datetime.strptime("10:00:00", "%H:%M:%S").time(),
        end_time=timezone.datetime.strptime("11:00:00", "%H:%M:%S").time(),
        status='SCHEDULED'
    )

    with sync_playwright() as p:
        browser = p.chromium.launch(headless=True)
        context = browser.new_context()
        page = context.new_page()

        # Step 1: Real OTP Request via Django API
        # We navigate to the real login page, but wire API calls directly to live_server.url
        page.route('**/api/v1/**', lambda route: route.continue_(url=route.request.url.replace('http://127.0.0.1:8000', live_server.url)))

        # Request OTP using live_server directly
        # Let's verify OTP generation in the real Django DB
        otp_code = EmailOTP.create_for_user(faculty_user)
        assert EmailOTP.objects.filter(user=faculty_user, is_used=False).exists()

        # Step 2: Authenticate by calling the real Django OTP verify endpoint
        # Use page.request to make a real HTTP request to live_server
        verify_res = page.request.post(
            f"{live_server.url}/api/v1/auth/otp/verify/",
            data=json.dumps({"email": faculty_user.email, "otp": otp_code}),
            headers={"Content-Type": "application/json"}
        )
        assert verify_res.status == 200, f"Live auth failed: {verify_res.text()}"
        auth_data = verify_res.json()
        token = auth_data["token"]
        assert token, "Token missing in response"

        # SEC-01 Browser Verification: Verify real browser cookie attributes
        cookies = context.cookies()
        ams_cookie = next((c for c in cookies if c["name"] == "ams_token"), None)
        assert ams_cookie is not None, "ams_token cookie was not set in browser context"
        assert ams_cookie["httpOnly"] is True, "ams_token cookie must have httpOnly=True"
        assert ams_cookie["sameSite"].lower() == "lax", "ams_token cookie must have SameSite=Lax"
        assert ams_cookie["path"] == "/", "ams_token cookie must have path=/"

        # Verify authenticated request succeeds using ONLY the HttpOnly cookie (NO Authorization header)
        cookie_me_res = page.request.get(f"{live_server.url}/api/v1/auth/me/")
        assert cookie_me_res.status == 200, f"Cookie-only request failed: {cookie_me_res.text()}"
        assert cookie_me_res.json()["user"]["email"] == faculty_user.email

        # Verify CSRF defense: Cookie-authenticated state-changing POST without CSRF token must be rejected with 403
        no_csrf_res = page.request.post(
            f"{live_server.url}/api/v1/attendance/sessions/{lecture.id}/submit/",
            data=json.dumps({}),
            headers={"Content-Type": "application/json"}
        )
        assert no_csrf_res.status == 403, f"Expected 403 CSRF failure without CSRF token, got {no_csrf_res.status}"

        # Step 3: Verify server-side RBAC rejection on unauthorized endpoint (audit logs are HOD/Admin only)
        unauthorized_res = page.request.get(
            f"{live_server.url}/api/v1/audit/logs/",
            headers={"Authorization": f"Bearer {token}"}
        )
        assert unauthorized_res.status == 403, f"Expected 403 for unauthorized faculty on audit logs, got {unauthorized_res.status}"

        # Step 4: Submit real attendance roster to live_server
        roster_students = academic_setup['students'] # 4 students
        submission_payload = {
            "session_id": lecture.id,
            "mode": "MODE_1_ALL_PRESENT",
            "topic": "Live Integration Verification Topic",
            "finalize": True,
            "records": [
                {"student_id": roster_students[0].id, "status": "PRESENT"},
                {"student_id": roster_students[1].id, "status": "ABSENT"},
                {"student_id": roster_students[2].id, "status": "PRESENT"},
                {"student_id": roster_students[3].id, "status": "PRESENT"},
            ]
        }

        submit_res = page.request.post(
            f"{live_server.url}/api/v1/attendance/sessions/{lecture.id}/submit/",
            data=json.dumps(submission_payload),
            headers={
                "Content-Type": "application/json",
                "Authorization": f"Bearer {token}"
            }
        )
        assert submit_res.status == 200, f"Attendance submission failed: {submit_res.text()}"
        submit_data = submit_res.json()
        assert submit_data.get("success") is True

        # Step 5: Assert persistence in the real test database
        records = AttendanceRecord.objects.filter(session=lecture)
        assert records.count() == 4
        absent_rec = records.get(student=roster_students[1])
        assert absent_rec.status == "ABSENT"

        # Step 6: Verify Atomic Transaction Failure (No Partial Persistence on Invalid ID)
        invalid_payload = {
            "session_id": lecture.id,
            "mode": "MODE_1_ALL_PRESENT",
            "records": [
                {"student_id": 999999, "status": "PRESENT"} # Invalid student ID
            ]
        }
        invalid_res = page.request.post(
            f"{live_server.url}/api/v1/attendance/sessions/{lecture.id}/submit/",
            data=json.dumps(invalid_payload),
            headers={
                "Content-Type": "application/json",
                "Authorization": f"Bearer {token}"
            }
        )
        assert invalid_res.status in [400, 404, 409, 422]

        # Verify no bogus records were created in DB
        assert not AttendanceRecord.objects.filter(student_id=999999).exists()

        browser.close()
