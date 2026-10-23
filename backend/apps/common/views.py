import os
import json
import time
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

class HealthCheckView(APIView):
    """
    Lightweight health and readiness check endpoint for load balancers,
    Nginx reverse proxy, Docker orchestrators, and uptime monitors.
    Validates active web server response and operational database connectivity.
    """
    permission_classes = [permissions.AllowAny]

    @extend_schema(
        summary="Service Health Check",
        description="Returns system health and active database connectivity status.",
        responses={
            200: inline_serializer(
                name='HealthCheckSuccessResponse',
                fields={
                    'status': serializers.CharField(),
                    'database': serializers.CharField(),
                    'version': serializers.CharField(),
                }
            ),
            503: inline_serializer(
                name='HealthCheckFailureResponse',
                fields={
                    'status': serializers.CharField(),
                    'database': serializers.CharField(),
                    'error': serializers.CharField(),
                }
            )
        }
    )
    def get(self, request):
        try:
            connection.ensure_connection()
            db_status = "connected"
        except Exception as e:
            return Response(
                {
                    "status": "unhealthy",
                    "database": "disconnected",
                    "error": str(e)
                },
                status=status.HTTP_503_SERVICE_UNAVAILABLE
            )

        return Response(
            {
                "status": "healthy",
                "database": db_status,
                "version": "1.0.0"
            },
            status=status.HTTP_200_OK
        )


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
            'sent': NotificationOutbox.objects.filter(status='SENT').count(),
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
        "error": "Bad Request",
        "detail": "The request could not be understood or was missing required parameters.",
        "status_code": 400
    }
    if correlation_id:
        payload["correlation_id"] = correlation_id
    return JsonResponse(payload, status=400)


def custom_permission_denied_view(request, exception=None):
    """Uniform JSON 403 Forbidden error envelope for root and non-DRF routes."""
    correlation_id = getattr(request, 'correlation_id', None)
    payload = {
        "error": "Forbidden",
        "detail": "You do not have permission to perform this action.",
        "status_code": 403
    }
    if correlation_id:
        payload["correlation_id"] = correlation_id
    return JsonResponse(payload, status=403)


def custom_not_found_view(request, exception=None):
    """Uniform JSON 404 Not Found error envelope for root and non-DRF routes."""
    correlation_id = getattr(request, 'correlation_id', None)
    payload = {
        "error": "Not Found",
        "detail": "The requested resource was not found on this server.",
        "status_code": 404
    }
    if correlation_id:
        payload["correlation_id"] = correlation_id
    return JsonResponse(payload, status=404)


def custom_server_error_view(request):
    """Uniform JSON 500 Internal Server Error envelope for root and unhandled exceptions."""
    correlation_id = getattr(request, 'correlation_id', None)
    payload = {
        "error": "Internal Server Error",
        "detail": "An unexpected error occurred. Please contact the administrator with the correlation ID.",
        "status_code": 500
    }
    if correlation_id:
        payload["correlation_id"] = correlation_id
    return JsonResponse(payload, status=500)

