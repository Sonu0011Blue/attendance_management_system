from rest_framework.views import APIView
from rest_framework.response import Response
from rest_framework import permissions, status
from django.db import connection
from django.http import JsonResponse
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

