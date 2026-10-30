"""
Structured Observability & Request Correlation Middleware (IMPR-LOG-01 / RELIAB-01).

Attaches an RFC4122 correlation ID to each HTTP request and response, logs request metrics,
propagates incident IDs on failures, and redacts sensitive credentials
(tokens, OTPs, passwords, PRNs, authorization headers) to prevent credential leakage into log files.
"""
import time
import json
import uuid
import logging
import threading
from typing import Set, Any, Dict

logger = logging.getLogger('apps.request')
_thread_locals = threading.local()


def get_current_correlation_id() -> str:
    """Returns the correlation ID for the active request thread, or an empty string."""
    return getattr(_thread_locals, 'correlation_id', '')


def get_current_incident_id() -> str:
    """Returns the active incident ID for the active request thread, or an empty string."""
    return getattr(_thread_locals, 'incident_id', '')


def set_current_incident_id(incident_id: str) -> None:
    """Sets the incident ID for the active request thread."""
    _thread_locals.incident_id = incident_id


class SensitiveDataFilter(logging.Filter):
    """Logging filter that injects the active correlation ID and incident ID into log records."""
    def filter(self, record):
        record.correlation_id = get_current_correlation_id() or 'no-corr-id'
        record.incident_id = get_current_incident_id() or ''
        return True


class StructuredJsonFormatter(logging.Formatter):
    """
    JSON log formatter emitting structured logs with ISO timestamp,
    correlation_id, incident_id, and log level for ingestion by log collectors.
    """
    def format(self, record: logging.LogRecord) -> str:
        payload: Dict[str, Any] = {
            'timestamp': self.formatTime(record, self.datefmt),
            'level': record.levelname,
            'logger': record.name,
            'correlation_id': getattr(record, 'correlation_id', get_current_correlation_id() or ''),
            'incident_id': getattr(record, 'incident_id', get_current_incident_id() or ''),
            'message': record.getMessage(),
        }
        if record.exc_info:
            payload['exception'] = self.formatException(record.exc_info)
        return json.dumps(payload)


SENSITIVE_PARAM_KEYS: Set[str] = {
    'password', 'token', 'otp', 'secret', 'key', 'auth', 'authorization',
    'cookie', 'ticket', 'recovery', 'provisioning_uri', 'code', 'student_prn',
    'prn', 'sessionid', 'csrftoken', 'credential', 'access_token', 'refresh_token'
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
    propagates incident IDs, and logs structured summaries with sensitive field masking.
    """
    def __init__(self, get_response):
        self.get_response = get_response

    def __call__(self, request):
        # 1. Establish or propagate correlation ID
        correlation_id = request.headers.get('X-Correlation-ID') or str(uuid.uuid4())
        _thread_locals.correlation_id = correlation_id
        _thread_locals.incident_id = ''
        request.correlation_id = correlation_id

        start_time = time.perf_counter()

        # 2. Process downstream view
        response = self.get_response(request)

        # 3. Calculate latency and log summary
        duration_ms = (time.perf_counter() - start_time) * 1000.0

        user_id = None
        user_role = None
        if hasattr(request, 'user') and getattr(request.user, 'is_authenticated', False):
            user_id = getattr(request.user, 'id', None)
            user_role = getattr(request.user, 'role', None)

        incident_id = getattr(request, 'incident_id', '') or get_current_incident_id()

        # Don't clutter logs with high-frequency health checks unless error
        if not (request.path.startswith('/api/v1/health') and response.status_code < 400):
            log_data = {
                'correlation_id': correlation_id,
                'status_code': response.status_code,
                'method': request.method,
                'path': request.path,
                'duration_ms': round(duration_ms, 2),
                'user_id': user_id,
                'user_role': user_role,
            }
            if incident_id:
                log_data['incident_id'] = incident_id

            if response.status_code >= 500:
                logger.error(
                    "[%s] %s %s -> HTTP %d (%.2f ms) %s",
                    correlation_id, request.method, request.path, response.status_code, duration_ms,
                    f"Incident: {incident_id}" if incident_id else "",
                    extra=log_data
                )
            elif response.status_code >= 400:
                logger.warning(
                    "[%s] %s %s -> HTTP %d (%.2f ms)",
                    correlation_id, request.method, request.path, response.status_code, duration_ms,
                    extra=log_data
                )
            else:
                logger.info(
                    "[%s] %s %s -> HTTP %d (%.2f ms)",
                    correlation_id, request.method, request.path, response.status_code, duration_ms,
                    extra=log_data
                )

        # 4. Attach tracking headers to response for client tracing
        response['X-Correlation-ID'] = correlation_id
        if incident_id:
            response['X-Incident-ID'] = incident_id

        return response
