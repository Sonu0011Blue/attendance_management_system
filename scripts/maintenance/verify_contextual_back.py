import sys
import asyncio
from playwright.async_api import async_playwright

AUTH_TOKEN = 'de267dabb8ec46bff1e43f589576df1e82e262a05104ab6a66e30c0cf001560c'
AUTH_USER = {
    'id': 13,
    'email': 'demo.nomfa@example.test',
    'role': 'FACULTY',
    'full_name': 'Demo Faculty (Email OTP Only)'
}

async def run():
    async with async_playwright() as p:
        browser = await p.chromium.launch(headless=True)
        context = await browser.new_context(viewport={"width": 1400, "height": 900})
        await context.add_init_script(f"""
            localStorage.setItem('ams.auth.token', '{AUTH_TOKEN}');
            localStorage.setItem('ams.auth.user', JSON.stringify({AUTH_USER}));
            localStorage.setItem('ams.role', 'faculty');
        """)

        page = await context.new_page()

        # -------------------------------------------------------------
        # TEST 1: History (Lectures Archive) with query params -> Session -> Back
        # -------------------------------------------------------------
        print("\n[TEST 1] Testing Lectures Archive with query params -> Session -> Back -> Archive")
        history_url = "http://localhost:5173/#/faculty/history?subject=CS653&completion=all"
        await page.goto(history_url, wait_until="networkidle")
        await page.wait_for_timeout(1500)

        # Verify session links exist
        session_links = page.locator('a[href*="/faculty/session/"]')
        sess_count = await session_links.count()
        print(f"Found {sess_count} session links on Lectures Archive page")
        assert sess_count > 0, "Expected session link on history page"

        # Click the first session
        await session_links.first.click()
        await page.wait_for_url(lambda u: "/faculty/session/" in u, timeout=5000)
        await page.wait_for_timeout(1000)
        print(f"Opened session URL: {page.url}")

        # Check the Back button title and aria-label
        back_btn = page.locator('button[title*="Back to"]')
        title = await back_btn.get_attribute("title")
        aria_label = await back_btn.get_attribute("aria-label")
        print(f"Back button title: '{title}', aria-label: '{aria_label}'")
        assert "Lectures Archive" in title, f"Expected 'Lectures Archive' in title, got: {title}"
        assert "Lectures Archive" in aria_label, f"Expected 'Lectures Archive' in aria-label, got: {aria_label}"

        # Click Back
        await back_btn.click()
        await page.wait_for_timeout(1000)
        print(f"Returned URL after Archive back: {page.url}")
        assert "/faculty/history" in page.url, f"Expected /faculty/history in URL, got {page.url}"
        assert "subject=CS653" in page.url, f"Expected subject=CS653 preserved, got {page.url}"
        assert "completion=all" in page.url, f"Expected completion=all preserved, got {page.url}"
        print("[PASS] Test 1 Passed: Query params and origin cleanly preserved on Back navigation.")

        # -------------------------------------------------------------
        # TEST 2: Dirty Session Form -> Guard Dialog -> Discard & Leave -> Origin
        # -------------------------------------------------------------
        print("\n[TEST 2] Testing Dirty State Navigation Guard Dialog with Contextual Back")
        sess_links = page.locator('a[href*="/faculty/session/"]')
        await sess_links.first.click()
        await page.wait_for_url(lambda u: "/faculty/session/" in u, timeout=5000)
        await page.wait_for_timeout(1000)

        # Make an edit to mark the form dirty
        topic_input = page.locator('input[placeholder*="Optional — e.g. SVM kernels"]')
        await topic_input.fill("E2E Playwright Guard Test Topic")
        await page.wait_for_timeout(500)

        # Click Back while dirty
        await back_btn.click()
        await page.wait_for_timeout(500)

        # Confirm dialog is visible
        modal = page.locator('text=Unsaved Attendance Marks')
        assert await modal.count() > 0, "Unsaved Attendance Marks dialog did not appear!"
        print("[PASS] Unsaved marks modal displayed successfully.")

        # Click "Discard & Leave"
        discard_btn = page.locator('button:has-text("Discard & Leave")')
        await discard_btn.click()
        await page.wait_for_timeout(1000)

        # Should return cleanly to the filtered Lectures Archive
        print(f"URL after Discard & Leave: {page.url}")
        assert "/faculty/history" in page.url, "Did not return to history page after discard"
        assert "subject=CS653" in page.url, "Subject query param lost after discard"
        print("[PASS] Test 2 Passed: Discard & Leave routed back to originating page.")

        # -------------------------------------------------------------
        # TEST 3: Direct Link / Fresh Bookmark Navigation (No Router State)
        # -------------------------------------------------------------
        print("\n[TEST 3] Testing Direct Link / Refresh Fallback")
        direct_page = await context.new_page()
        # Direct URL entry to a session
        await direct_page.goto("http://localhost:5173/#/faculty/session/88", wait_until="networkidle")
        await direct_page.wait_for_timeout(1000)

        direct_back = direct_page.locator('button[title*="Back to"]')
        direct_title = await direct_back.get_attribute("title")
        print(f"Direct entry back button title: '{direct_title}'")
        # Direct entry has no state, so it resolves to role default (/faculty = Today's Schedule)
        assert "Today" in direct_title or "Faculty" in direct_title, f"Unexpected fallback title: {direct_title}"

        # Click Back
        await direct_back.click()
        await direct_page.wait_for_timeout(1000)
        print(f"URL after direct back: {direct_page.url}")
        assert "/faculty" in direct_page.url and "/session/" not in direct_page.url, "Did not safely fallback to role home"
        print("[PASS] Test 3 Passed: Safe role fallback executed on direct entry.")

        print("\n========================================================")
        print("ALL CONTEXTUAL BACK NAVIGATION E2E VERIFICATIONS PASSED!")
        print("========================================================")
        await browser.close()

if __name__ == "__main__":
    asyncio.run(run())
