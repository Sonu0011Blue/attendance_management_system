import os
import json
import time
import shutil
from pathlib import Path
from datetime import datetime, timezone
from rest_framework.views import APIView
from rest_framework.response import Response
from rest_framework import permissions, status
from django.db import connection
from django.http import JsonResponse
from django.conf import settings
from drf_spectacular.utils import extend_schema, inline_serializer
from rest_framework import serializers

from apps.common.circuit_breaker import get_all_circuit_breakers
from apps.common.exceptions import generate_incident_id


class HealthCheckView(APIView):
    """
    Public health check endpoint (/api/v1/health/) validating service liveness
    and database connectivity. Returns HTTP 200 when healthy, or HTTP 503
    when the database is unreachable.
    """
    permission_classes = [permissions.AllowAny]

    @extend_schema(
        summary="Service Health Check",
        description="Returns system liveness and database connectivity status.",
        responses={200: dict, 503: dict}
    )
    def get(self, request):
        try:
            connection.ensure_connection()
            return Response(
                {
                    "status": "healthy",
                    "database": "connected",
                    "service": "ams-backend",
                    "timestamp": datetime.now(timezone.utc).isoformat(),
                    "version": "1.0.0"
                },
                status=status.HTTP_200_OK
            )
        except Exception as e:
            return Response(
                {
                    "status": "unhealthy",
                    "database": "disconnected",
                    "service": "ams-backend",
                    "timestamp": datetime.now(timezone.utc).isoformat(),
                    "version": "1.0.0",
                    "error": str(e)
                },
                status=status.HTTP_503_SERVICE_UNAVAILABLE
            )


class ReadinessProbeView(APIView):
    """
    Deep readiness probe validating active database connectivity,
    external service circuit breaker states, and disk availability.
    """
    permission_classes = [permissions.AllowAny]

    @extend_schema(
        summary="Service Readiness Probe",
        description="Validates all critical internal dependencies (database, storage, circuit breakers).",
        responses={200: dict, 503: dict}
    )
    def get(self, request):
        db_connected = False
        db_error = None
        try:
            with connection.cursor() as cursor:
                cursor.execute("SELECT 1")
                cursor.fetchone()
            db_connected = True
        except Exception as e:
            db_error = str(e)

        circuit_breakers = get_all_circuit_breakers()
        degraded = any(cb.get('state') == 'OPEN' for cb in circuit_breakers.values())

        # Disk space check
        disk_info = {}
        try:
            total, used, free = shutil.disk_usage(str(settings.BASE_DIR))
            disk_info = {
                'total_gb': round(total / (1024**3), 2),
                'free_gb': round(free / (1024**3), 2),
                'percent_free': round((free / total) * 100, 1)
            }
        except Exception:
            pass

        db_engine = settings.DATABASES.get('default', {}).get('ENGINE', '').split('.')[-1]

        payload = {
            "status": "ready" if (db_connected and not degraded) else ("degraded" if db_connected else "unhealthy"),
            "database": {
                "connected": db_connected,
                "engine": db_engine,
                "error": db_error
            },
            "circuit_breakers": circuit_breakers,
            "disk": disk_info,
            "timestamp": datetime.now(timezone.utc).isoformat(),
        }

        if not db_connected:
            return Response(payload, status=status.HTTP_503_SERVICE_UNAVAILABLE)
        return Response(payload, status=status.HTTP_200_OK)


class IsAdminOrMetricsToken(permissions.BasePermission):
    """
    Allows access to Admin/Staff users or requests with a valid X-Metrics-Token header.
    """
    def has_permission(self, request, view):
        expected_token = os.getenv('METRICS_AUTH_TOKEN')
        if expected_token and request.headers.get('X-Metrics-Token') == expected_token:
            return True
        user = getattr(request, 'user', None)
        if user and user.is_authenticated:
            return getattr(user, 'role', '') in ['ADMIN', 'HOD'] or user.is_staff or user.is_superuser
        return False


class MetricsView(APIView):
    """
    Proportionate operational metrics endpoint exposing request counts,
    worker heartbeat status, queue backlog, and backup status.
    """
    permission_classes = [IsAdminOrMetricsToken]

    @extend_schema(
        summary="Operational Metrics",
        description="Returns system metrics including queue backlog, worker heartbeat, and backup state.",
        responses={
            200: inline_serializer(
                name='OperationalMetricsResponse',
                fields={
                    'timestamp': serializers.CharField(),
                    'system_status': serializers.CharField(),
                    'database': serializers.DictField(),
                    'outbox_queue': serializers.DictField(),
                    'notification_worker': serializers.DictField(),
                    'backups': serializers.DictField(),
                }
            )
        }
    )
    def get(self, request):
        # Database connectivity check
        try:
            connection.ensure_connection()
            db_connected = True
        except Exception:
            db_connected = False

        db_engine = settings.DATABASES.get('default', {}).get('ENGINE', '').split('.')[-1]
        conn_max_age = settings.DATABASES.get('default', {}).get('CONN_MAX_AGE', 0)

        # Queue backlog from NotificationOutbox
        from apps.notifications.models import NotificationOutbox
        queue_stats = {
            'pending': NotificationOutbox.objects.filter(status='PENDING').count(),
            'processing': NotificationOutbox.objects.filter(status='PROCESSING').count(),
            'sent': NotificationOutbox.objects.filter(status='ACCEPTED_BY_PROVIDER').count(),
            'failed_permanent': NotificationOutbox.objects.filter(status='FAILED_PERMANENT').count(),
        }

        # Worker heartbeat status
        heartbeat_file = os.getenv(
            'NOTIFICATION_WORKER_HEARTBEAT_FILE',
            os.path.join(os.environ.get('TEMP', os.environ.get('TMPDIR', '/tmp')), 'ams_notification_worker_heartbeat.json')
        )
        worker_info = {
            'heartbeat_file': heartbeat_file,
            'status': 'offline',
            'heartbeat_age_seconds': None,
            'iterations': 0,
            'dispatched_total': 0
        }
        if os.path.exists(heartbeat_file):
            try:
                with open(heartbeat_file, 'r', encoding='utf-8') as f:
                    data = json.load(f)
                hb_time = data.get('timestamp', 0)
                age = time.time() - hb_time
                worker_info['status'] = data.get('status', 'unknown')
                worker_info['heartbeat_age_seconds'] = round(age, 2)
                worker_info['iterations'] = data.get('iterations', 0)
                worker_info['dispatched_total'] = data.get('dispatched_total', 0)
                worker_info['is_stale'] = age > 60
            except Exception as e:
                worker_info['error'] = str(e)

        # Backup status
        backup_dir = settings.BASE_DIR / 'backups'
        backup_files = list(backup_dir.glob("ams_*.dump*")) if backup_dir.exists() else []
        latest_backup = None
        if backup_files:
            latest = max(backup_files, key=lambda f: f.stat().st_mtime)
            latest_backup = {
                'filename': latest.name,
                'size_bytes': latest.stat().st_size,
                'created_at': datetime.fromtimestamp(latest.stat().st_mtime, tz=timezone.utc).isoformat()
            }

        payload = {
            'timestamp': datetime.now(timezone.utc).isoformat(),
            'system_status': 'healthy' if (db_connected and not worker_info.get('is_stale', False)) else 'degraded',
            'database': {
                'connected': db_connected,
                'engine': db_engine,
                'conn_max_age': conn_max_age
            },
            'outbox_queue': queue_stats,
            'notification_worker': worker_info,
            'backups': {
                'count': len(backup_files),
                'latest_backup': latest_backup
            }
        }
        return Response(payload, status=status.HTTP_200_OK)


def custom_bad_request_view(request, exception=None):
    """Uniform JSON 400 Bad Request error envelope for root and non-DRF routes."""
    correlation_id = getattr(request, 'correlation_id', None)
    payload = {
        "success": False,
        "error": {
            "code": "BAD_REQUEST",
            "message": "The request could not be understood or was missing required parameters.",
            "incident_id": None,
            "retryable": False,
            "details": None,
        },
        "timestamp": datetime.now(timezone.utc).isoformat()
    }
    response = JsonResponse(payload, status=400)
    if correlation_id:
        response['X-Correlation-ID'] = correlation_id
    return response


def custom_permission_denied_view(request, exception=None):
    """Uniform JSON 403 Forbidden error envelope for root and non-DRF routes."""
    correlation_id = getattr(request, 'correlation_id', None)
    payload = {
        "success": False,
        "error": {
            "code": "PERMISSION_DENIED",
            "message": "You do not have permission to perform this action.",
            "incident_id": None,
            "retryable": False,
            "details": None,
        },
        "timestamp": datetime.now(timezone.utc).isoformat()
    }
    response = JsonResponse(payload, status=403)
    if correlation_id:
        response['X-Correlation-ID'] = correlation_id
    return response


def custom_not_found_view(request, exception=None):
    """Uniform JSON 404 Not Found error envelope for root and non-DRF routes."""
    correlation_id = getattr(request, 'correlation_id', None)
    payload = {
        "success": False,
        "status_code": 404,
        "error": {
            "code": "NOT_FOUND",
            "message": "The requested resource was not found on this server.",
            "incident_id": None,
            "retryable": False,
            "details": None,
        },
        "timestamp": datetime.now(timezone.utc).isoformat()
    }
    response = JsonResponse(payload, status=404)
    if correlation_id:
        response['X-Correlation-ID'] = correlation_id
    return response


def custom_server_error_view(request):
    """Uniform JSON 500 Internal Server Error envelope with incident ID."""
    correlation_id = getattr(request, 'correlation_id', None)
    incident_id = generate_incident_id()

    from apps.operations.services.incidents import record_system_incident
    record_system_incident(
        incident_id=incident_id,
        error_code='INTERNAL_SERVER_ERROR',
        summary='Unhandled root server error (HTTP 500)',
        correlation_id=correlation_id or '',
        severity='HIGH',
        component='CORE'
    )

    payload = {
        "success": False,
        "error": {
            "code": "INTERNAL_SERVER_ERROR",
            "message": f"An internal server error occurred. Please quote incident ID {incident_id} to support.",
            "incident_id": incident_id,
            "retryable": False,
            "details": None,
        },
        "timestamp": datetime.now(timezone.utc).isoformat()
    }
    response = JsonResponse(payload, status=500)
    if correlation_id:
        response['X-Correlation-ID'] = correlation_id
    response['X-Incident-ID'] = incident_id
    return response

