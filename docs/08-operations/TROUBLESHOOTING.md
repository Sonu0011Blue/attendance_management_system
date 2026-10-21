# Troubleshooting Guide

**Document ID:** OPS-TRB-001
**Project:** College Attendance Management System
**Date:** October 2026

---

## 1. Common Operational Issues & Resolutions

### 1.1 Authentication & OTP Issues

| Symptom | Probable Cause | Diagnostic & Resolution Steps |
| :--- | :--- | :--- |
| **User does not receive OTP email** | 1. Outbound SMTP connection blocked.<br>2. Incorrect SMTP host/port in `.env`.<br>3. Notification queued in Outbox table. | Check `NotificationOutbox` status: `python manage.py shell -c "from apps.notifications.models import NotificationOutbox; print(NotificationOutbox.objects.filter(status='FAILED').values('id', 'recipient_email', 'error_message'))"`. Verify SMTP port 587 outbound firewall rules. |
| **"Invalid or expired OTP" error** | 1. OTP expired (10-minute validity).<br>2. Max attempts exceeded (3 failed tries).<br>3. Replacement OTP requested. | Request a new OTP. Verify system server clock is synchronized with NTP (`timedatectl status`). |
| **"Rate limit exceeded: Please wait before requesting another OTP"** | Exceeded 3 requests within 15 minutes. | Cooldown window is 15 minutes. Wait for cooldown or inspect `apps.accounts.services.otp.OTPService`. |

---

### 1.2 Timetable & Scheduling Conflicts

| Symptom | Probable Cause | Diagnostic & Resolution Steps |
| :--- | :--- | :--- |
| **"Timetable clash detected: Room/Faculty/Division already scheduled"** | Scheduling engine detected overlap. | The system blocks simultaneous bookings. Verify start and end times. HOD/Admin can supply an override justification parameter to force-commit if required by institutional necessity. |
| **"TIMETABLE_WINDOW_WARNING" flag on session** | Attendance marked outside scheduled window. | This is non-blocking; the session is recorded with an audit flag indicating late submission. |

---

### 1.3 Offline Synchronization Issues

| Symptom | Probable Cause | Diagnostic & Resolution Steps |
| :--- | :--- | :--- |
| **"Sync conflict: Session already finalized"** | HOD administratively finalized or locked session before faculty reconnected. | The server rejects offline submission to prevent overwriting locked data. The offline payload is retained; faculty must submit a correction request via the standard workflow. |
| **Duplicate sync submissions detected** | Network re-try sent identical payload twice. | Safe: Idempotency engine recognizes `X-Idempotency-Key` and returns cached HTTP 200 receipt without duplicating marks. |

---

### 1.4 Document Generation Errors

| Symptom | Probable Cause | Diagnostic & Resolution Steps |
| :--- | :--- | :--- |
| **Report generation timeout or 500 error** | Missing system font or template corruption. | Verify `reportlab` and `python-docx` dependencies: `pip list | grep -E "(reportlab|python-docx)"`. Check server memory during high-concurrency PDF compilation. |
