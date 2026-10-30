from django.db import models
from django.utils import timezone
from rest_framework import viewsets, permissions, status, serializers
from rest_framework.decorators import action
from rest_framework.views import APIView
from rest_framework.response import Response
from drf_spectacular.utils import extend_schema, inline_serializer
from apps.common.permissions import IsHODOrAdminRole, IsAdminRole
from .models import NotificationOutbox, NotificationState, AppNotification
from .serializers import (
    NotificationOutboxSerializer,
    NotificationStateSerializer,
    AppNotificationSerializer,
)
from .services import process_outbox_queue, get_notification_queue_health
from .notification_service import NotificationService

class UserNotificationListView(APIView):
    """
    Returns action-oriented, categorized in-app notifications for the authenticated user.
    Automatically syncs and deduplicates notifications based on authoritative domain state.
    Strictly isolated by recipient user and institution.
    """
    permission_classes = [permissions.IsAuthenticated]

    def get(self, request):
        # 1. Sync notifications idempotently based on current user role and DB state
        NotificationService.sync_user_notifications(request.user)

        # 2. Query notifications for this user
        qs = AppNotification.objects.filter(recipient=request.user)
        if getattr(request.user, 'institution', None):
            qs = qs.filter(
                models.Q(institution=request.user.institution) | models.Q(institution__isnull=True)
            )

        filter_type = request.query_params.get('filter', 'all').lower()
        if filter_type == 'unread':
            qs = qs.filter(is_read=False)

        category = request.query_params.get('category')
        if category:
            qs = qs.filter(category=category.upper())

        # Unread count across all categories for this user
        total_qs = AppNotification.objects.filter(recipient=request.user)
        if getattr(request.user, 'institution', None):
            total_qs = total_qs.filter(
                models.Q(institution=request.user.institution) | models.Q(institution__isnull=True)
            )
        unread_count = total_qs.filter(is_read=False).count()
        action_required_count = total_qs.filter(is_read=False, category='ACTION_REQUIRED').count()

        serializer = AppNotificationSerializer(qs[:50], many=True)
        return Response({
            'success': True,
            'unread_count': unread_count,
            'action_required_count': action_required_count,
            'total_count': qs.count(),
            'notifications': serializer.data,
        }, status=status.HTTP_200_OK)


class NotificationMarkReadView(APIView):
    """
    Marks a single notification as read for the authenticated recipient.
    Strictly prevents cross-user modification.
    """
    permission_classes = [permissions.IsAuthenticated]

    def post(self, request, pk):
        try:
            notification = AppNotification.objects.get(id=pk, recipient=request.user)
        except AppNotification.DoesNotExist:
            return Response({
                'success': False,
                'message': 'Notification not found or access denied.'
            }, status=status.HTTP_404_NOT_FOUND)

        notification.mark_as_read()
        return Response({
            'success': True,
            'message': 'Notification marked as read.',
            'notification_id': notification.id,
        }, status=status.HTTP_200_OK)


class NotificationMarkAllReadView(APIView):
    """
    Marks all notifications for the authenticated user as read.
    """
    permission_classes = [permissions.IsAuthenticated]

    def post(self, request):
        now = timezone.now()
        updated_count = AppNotification.objects.filter(
            recipient=request.user,
            is_read=False
        ).update(is_read=True, read_at=now)

        return Response({
            'success': True,
            'message': f"Marked {updated_count} notification(s) as read.",
            'marked_count': updated_count,
        }, status=status.HTTP_200_OK)


class NotificationOutboxViewSet(viewsets.ReadOnlyModelViewSet):
    queryset = NotificationOutbox.objects.all().select_related('student')
    serializer_class = NotificationOutboxSerializer
    permission_classes = [IsHODOrAdminRole]
    filterset_fields = ['status', 'notification_type', 'recipient_email']

    @extend_schema(responses={200: NotificationOutboxSerializer(many=True)})
    @action(detail=False, methods=['get'], permission_classes=[IsAdminRole])
    def dead_letter(self, request):
        """
        NEW-04: Returns notifications that have exhausted all retry attempts and failed permanently.
        """
        exhausted = NotificationOutbox.objects.filter(
            models.Q(status='FAILED_PERMANENT') | models.Q(status='FAILED', retry_count__gte=3)
        ).order_by('-updated_at')
        page = self.paginate_queryset(exhausted)
        if page is not None:
            serializer = self.get_serializer(page, many=True)
            return self.get_paginated_response(serializer.data)
        serializer = self.get_serializer(exhausted, many=True)
        return Response(serializer.data)

class ProcessOutboxView(APIView):
    permission_classes = [IsAdminRole]

    @extend_schema(
        request=None,
        responses={
            200: inline_serializer(
                name='ProcessOutboxResponse',
                fields={
                    'success': serializers.BooleanField(),
                    'message': serializers.CharField(),
                    'dispatched_count': serializers.IntegerField()
                }
            )
        }
    )
    def post(self, request):
        count = process_outbox_queue(batch_size=50)
        return Response({
            'success': True,
            'message': f"Dispatched {count} notification(s).",
            'dispatched_count': count
        }, status=status.HTTP_200_OK)

class NotificationStateViewSet(viewsets.ReadOnlyModelViewSet):
    queryset = NotificationState.objects.all().select_related('student', 'subject')
    serializer_class = NotificationStateSerializer
    permission_classes = [IsHODOrAdminRole]
    filterset_fields = ['is_currently_deficient', 'subject', 'student']


class NotificationQueueHealthView(APIView):
    """
    Operational health check for the notification outbox queue and worker infrastructure.

    Returns health metrics for monitoring dashboards and operational alerting.
    Does NOT expose notification content, recipient emails, or credentials.

    Access levels:
      - HOD/Admin: full metrics including queue depths and worker status.
      - Other authenticated users: simplified status only (healthy/degraded/critical).

    Response status codes:
      - 200: Queue is healthy or degraded (application running normally).
      - 503: Queue is in critical state (dead-letter items or severely delayed).
    """
    permission_classes = [permissions.IsAuthenticated]

    @extend_schema(
        responses={
            200: inline_serializer(
                name='NotificationHealthResponse',
                fields={
                    'status': serializers.ChoiceField(choices=['healthy', 'degraded', 'critical', 'unknown']),
                    'pending_count': serializers.IntegerField(required=False),
                    'processing_count': serializers.IntegerField(required=False),
                    'failed_count': serializers.IntegerField(required=False),
                    'dead_letter_count': serializers.IntegerField(required=False),
                    'oldest_pending_age_seconds': serializers.IntegerField(required=False),
                    'last_sent_seconds_ago': serializers.IntegerField(required=False),
                    'celery_eager_mode': serializers.BooleanField(required=False),
                    'worker_daemon_healthy': serializers.BooleanField(required=False),
                    'broker_url_configured': serializers.BooleanField(required=False),
                }
            )
        }
    )
    def get(self, request):
        health = get_notification_queue_health()

        # Non-admin users only see the summary status
        role = getattr(request.user, 'role', '').upper()
        if role not in ('ADMIN', 'HOD', 'PRINCIPAL', 'INSTITUTE_OFFICE'):
            return Response({'status': health['status']}, status=status.HTTP_200_OK)

        http_status = status.HTTP_503_SERVICE_UNAVAILABLE if health['status'] == 'critical' else status.HTTP_200_OK
        return Response(health, status=http_status)
