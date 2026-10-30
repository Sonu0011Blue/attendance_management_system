"""
AMS Celery Application Configuration (PROD-NOTIFY-01)

Operating Modes:
- Development (DEBUG=True): Tasks execute synchronously in-process by default
  (CELERY_TASK_ALWAYS_EAGER=True). Redis is NOT required to start the app.
  Set CELERY_TASK_ALWAYS_EAGER=False + start Redis to test async behaviour locally.

- Production (DEBUG=False): Requires CELERY_BROKER_URL to point to a live Redis instance.
  Application startup validates the variable is set. Workers process the outbox asynchronously.
  Falls back to the polling worker daemon when tasks cannot be dispatched to the broker,
  but never silently pretends synchronous delivery is production-grade.
"""
import os
import logging
from celery import Celery
from django.conf import settings

logger = logging.getLogger(__name__)

# Tell Celery which Django settings module to use
os.environ.setdefault('DJANGO_SETTINGS_MODULE', 'config.settings')

app = Celery('ams')

# Load task modules from all registered Django apps
app.config_from_object('django.conf:settings', namespace='CELERY')
app.autodiscover_tasks()


@app.task(bind=True, ignore_result=True)
def debug_task(self):
    """Diagnostic task used to verify Celery worker connectivity."""
    logger.info("Celery debug_task: request id=%s", self.request.id)
    print(f"Request: {self.request!r}")
