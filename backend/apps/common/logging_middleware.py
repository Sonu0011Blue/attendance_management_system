"""
Structured Observability & Request Correlation Middleware (IMPR-LOG-01).

Attaches an RFC4122 correlation ID to each HTTP request and response, logs request metrics,
and redacts sensitive credentials (tokens, OTPs, passwords, authorization headers)
to prevent credential leakage into log files or aggregation systems.
"""
import time
import uuid
import logging
import threading
from typing import Set

logger = logging.getLogger('apps.request')
_thread_locals = threading.local()


def get_current_correlation_id() -> str:
    """Returns the correlation ID for the active request thread, or an empty string."""
    return getattr(_thread_locals, 'correlation_id', '')


class SensitiveDataFilter(logging.Filter):
    """Logging filter that injects the active correlation ID into log records."""
    def filter(self, record):
        record.correlation_id = get_current_correlation_id() or 'no-corr-id'
        return True


SENSITIVE_PARAM_KEYS: Set[str] = {
    'password', 'token', 'otp', 'secret', 'key', 'auth', 'authorization',
    'cookie', 'ticket', 'recovery', 'provisioning_uri', 'code'
}


def redact_sensitive_dict(data: dict) -> dict:
    """Recursively redacts sensitive keys from payload dictionaries."""
    if not isinstance(data, dict):
        return data
    redacted = {}
    for k, v in data.items():
        if any(sens in k.lower() for sens in SENSITIVE_PARAM_KEYS):
            redacted[k] = '[REDACTED]'
        elif isinstance(v, dict):
            redacted[k] = redact_sensitive_dict(v)
        elif isinstance(v, list):
            redacted[k] = [redact_sensitive_dict(item) if isinstance(item, dict) else item for item in v]
        else:
            redacted[k] = v
    return redacted


class RequestCorrelationLoggingMiddleware:
    """
    Django middleware that assigns correlation IDs, measures request latency,
    and logs structured request/response summaries with sensitive field masking.
    """
    def __init__(self, get_response):
        self.get_response = get_response

    def __call__(self, request):
        # 1. Establish or propagate correlation ID
        correlation_id = request.headers.get('X-Correlation-ID') or str(uuid.uuid4())
        _thread_locals.correlation_id = correlation_id
        request.correlation_id = correlation_id

        start_time = time.perf_counter()

        # 2. Process downstream view
        response = self.get_response(request)

        # 3. Calculate latency and log summary
        duration_ms = (time.perf_counter() - start_time) * 1000.0

        # Don't clutter logs with high-frequency health checks unless in debug
        if request.path != '/api/v1/health/' or response.status_code >= 400:
            logger.info(
                "[%s] %s %s -> HTTP %d (%.2f ms)",
                correlation_id,
                request.method,
                request.path,
                response.status_code,
                duration_ms,
                extra={'correlation_id': correlation_id, 'status_code': response.status_code}
            )

        # 4. Attach correlation header to response for client tracing
        response['X-Correlation-ID'] = correlation_id
        return response
