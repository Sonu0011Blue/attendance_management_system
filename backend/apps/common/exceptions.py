"""
Unified Exception Handling & Fail-Safe Response Envelope (RELIAB-EXC-01).

Guarantees that EVERY exception returned to an API client conforms to the standardized envelope:
{
  "success": false,
  "error": {
    "code": "...",
    "message": "...",
    "incident_id": "...", // null for standard 4xx; string INC-... for 5xx/database locks
    "retryable": boolean,
    "details": ...
  },
  "timestamp": "..."
}

Catches SQLite concurrency contention (database locks), prevents unhandled HTML crash pages,
sanitizes internal tracebacks, and attaches diagnostic incident IDs for administrative tracing.
"""
import uuid
import logging
import traceback
import sqlite3
from typing import Optional
from django.utils import timezone
from django.db import OperationalError, DatabaseError
from django.db.models import ProtectedError
from rest_framework.views import exception_handler
from rest_framework.response import Response
from rest_framework import status

from apps.common.logging_middleware import (
    get_current_correlation_id,
    set_current_incident_id,
)

logger = logging.getLogger('apps.exceptions')


def generate_incident_id() -> str:
    """Generates a human-friendly timestamped incident reference code (e.g. INC-20261028-A1B2C3)."""
    date_part = timezone.now().strftime('%Y%m%d')
    random_part = uuid.uuid4().hex[:6].upper()
    return f"INC-{date_part}-{random_part}"


def is_database_locked_error(exc: Exception) -> bool:
    """Detects SQLite database concurrency contention or lock timeout."""
    if isinstance(exc, sqlite3.OperationalError):
        msg = str(exc).lower()
        return 'database is locked' in msg or 'database table is locked' in msg or 'busy' in msg
    if isinstance(exc, OperationalError):
        msg = str(exc).lower()
        return 'database is locked' in msg or 'database table is locked' in msg or 'lock' in msg or 'busy' in msg
    return False


def custom_exception_handler(exc, context):
    """
    Unified exception handler transforming DRF and unhandled Python/DB exceptions
    into the production standard fail-safe error envelope.
    """
    request = context.get('request') if context else None
    correlation_id = get_current_correlation_id()
    if request and not correlation_id:
        correlation_id = getattr(request, 'correlation_id', '')

    user_info = ""
    if request and hasattr(request, 'user') and getattr(request.user, 'is_authenticated', False):
        user_info = f"user_id={request.user.id}, role={getattr(request.user, 'role', '')}"

    # 1. Handle SQLite database locking explicitly
    if is_database_locked_error(exc):
        incident_id = generate_incident_id()
        set_current_incident_id(incident_id)
        if request:
            request.incident_id = incident_id

        logger.warning(
            "[%s] [INCIDENT: %s] Database lock contention detected: %s. Context: %s",
            correlation_id, incident_id, str(exc), user_info
        )

        from apps.operations.services.incidents import record_system_incident
        record_system_incident(
            incident_id=incident_id,
            error_code='DATABASE_LOCKED',
            summary='SQLite database is locked due to concurrent transaction contention',
            sanitized_message=str(exc)[:500],
            correlation_id=correlation_id,
            severity='HIGH',
            component='DATABASE',
            user_context=user_info,
        )

        return Response({
            'success': False,
            'error': {
                'code': 'DATABASE_LOCKED',
                'message': 'The database is currently busy. Please retry your request in a few moments.',
                'incident_id': incident_id,
                'retryable': True,
                'details': None,
            },
            'timestamp': timezone.now().isoformat(),
        }, status=status.HTTP_503_SERVICE_UNAVAILABLE)

    # 2. Handle ProtectedError (Institutional referential integrity safety)
    if isinstance(exc, ProtectedError):
        return Response({
            'success': False,
            'error': {
                'code': 'PROTECTED_RELATION_ERROR',
                'message': 'Cannot delete or alter this record because active institutional records depend on it.',
                'incident_id': None,
                'retryable': False,
                'details': [str(obj) for obj in exc.protected_objects],
            },
            'timestamp': timezone.now().isoformat(),
        }, status=status.HTTP_409_CONFLICT)

    # 3. Standard DRF handled exceptions
    response = exception_handler(exc, context)

    if response is None:
        # 4. Unhandled server error (500)
        incident_id = generate_incident_id()
        set_current_incident_id(incident_id)
        if request:
            request.incident_id = incident_id

        tb_str = traceback.format_exc()
        logger.error(
            "[%s] [INCIDENT: %s] Unhandled exception occurred: %s\n%s",
            correlation_id, incident_id, str(exc), tb_str,
            extra={'correlation_id': correlation_id, 'incident_id': incident_id}
        )

        from apps.operations.services.incidents import record_system_incident
        record_system_incident(
            incident_id=incident_id,
            error_code='INTERNAL_SERVER_ERROR',
            summary=f"Unhandled exception: {type(exc).__name__}: {str(exc)[:150]}",
            sanitized_message=str(exc)[:500],
            traceback_summary=tb_str[-2000:],
            correlation_id=correlation_id,
            severity='HIGH',
            component='API',
            user_context=user_info,
        )

        return Response({
            'success': False,
            'error': {
                'code': 'INTERNAL_SERVER_ERROR',
                'message': f'An unexpected internal server error occurred. Please quote incident ID {incident_id} to support.',
                'incident_id': incident_id,
                'retryable': False,
                'details': None,
            },
            'timestamp': timezone.now().isoformat(),
        }, status=status.HTTP_500_INTERNAL_SERVER_ERROR)

    # 5. Format handled DRF exceptions into stable envelope
    error_code = 'VALIDATION_ERROR'
    retryable = False
    incident_id: Optional[str] = None

    if response.status_code == status.HTTP_401_UNAUTHORIZED:
        error_code = 'AUTHENTICATION_REQUIRED'
    elif response.status_code == status.HTTP_403_FORBIDDEN:
        error_code = 'PERMISSION_DENIED'
    elif response.status_code == status.HTTP_404_NOT_FOUND:
        error_code = 'NOT_FOUND'
    elif response.status_code == status.HTTP_409_CONFLICT:
        error_code = 'CONFLICT'
    elif response.status_code == status.HTTP_429_TOO_MANY_REQUESTS:
        error_code = 'RATE_LIMIT_EXCEEDED'
        retryable = True
    elif response.status_code >= 500:
        error_code = 'INTERNAL_SERVER_ERROR'
        incident_id = generate_incident_id()
        set_current_incident_id(incident_id)
        if request:
            request.incident_id = incident_id
        if response.status_code == status.HTTP_503_SERVICE_UNAVAILABLE:
            retryable = True
            error_code = 'SERVICE_UNAVAILABLE'

    message = 'An error occurred while processing your request.'
    details = response.data

    if isinstance(response.data, dict):
        if 'detail' in response.data:
            message = str(response.data['detail'])
            details = None
        elif 'error' in response.data and isinstance(response.data['error'], dict):
            error_code = response.data['error'].get('code', error_code)
            message = response.data['error'].get('message', message)
            details = response.data['error'].get('details', None)
            if 'retryable' in response.data['error']:
                retryable = response.data['error']['retryable']
            if 'incident_id' in response.data['error']:
                incident_id = response.data['error']['incident_id']

    response.data = {
        'success': False,
        'error': {
            'code': error_code,
            'message': message,
            'incident_id': incident_id,
            'retryable': retryable,
            'details': details,
        },
        'timestamp': timezone.now().isoformat(),
    }
    return response
