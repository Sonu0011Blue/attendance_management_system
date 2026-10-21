#!/usr/bin/env python
"""
Outbox Queue Maintenance Runner
Dispatches queued notifications (75% statutory alerts, correction updates).
Designed to be executed periodically via system cron.
"""
import os
import sys
from pathlib import Path

root_dir = Path(__file__).resolve().parent.parent.parent
backend_dir = root_dir / 'backend'
if str(backend_dir) not in sys.path:
    sys.path.insert(0, str(backend_dir))

os.environ.setdefault('DJANGO_SETTINGS_MODULE', 'config.settings')

try:
    import django
    django.setup()
    from apps.notifications.services import process_outbox_queue
    print("📬 Processing notification outbox...")
    dispatched = process_outbox_queue()
    print(f"✅ Outbox processed: {dispatched} notifications dispatched.")
except Exception as e:
    print(f"❌ Error processing outbox: {e}", file=sys.stderr)
    sys.exit(1)
