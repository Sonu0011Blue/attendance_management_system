from django.urls import path, include
from rest_framework.routers import DefaultRouter
from .views import (
    NotificationOutboxViewSet,
    ProcessOutboxView,
    NotificationStateViewSet,
    UserNotificationListView,
    NotificationMarkReadView,
    NotificationMarkAllReadView,
    NotificationQueueHealthView,
)
from .intervention_views import (
    StudentInterventionContextView,
    SendInterventionView,
    BulkSendInterventionView,
    InterventionHistoryView,
)

router = DefaultRouter()
router.register(r'outbox', NotificationOutboxViewSet, basename='notification-outbox')
router.register(r'states', NotificationStateViewSet, basename='notification-state')

urlpatterns = [
    path('intervention/student-context/', StudentInterventionContextView.as_view(), name='intervention-student-context'),
    path('intervention/send/', SendInterventionView.as_view(), name='intervention-send'),
    path('intervention/bulk-send/', BulkSendInterventionView.as_view(), name='intervention-bulk-send'),
    path('intervention/history/', InterventionHistoryView.as_view(), name='intervention-history'),
    path('', UserNotificationListView.as_view(), name='user-notifications-list'),
    path('read-all/', NotificationMarkAllReadView.as_view(), name='notification-mark-all-read'),
    path('<int:pk>/read/', NotificationMarkReadView.as_view(), name='notification-mark-read'),
    path('outbox/process/', ProcessOutboxView.as_view(), name='notification-process'),
    path('health/', NotificationQueueHealthView.as_view(), name='notification-health'),
    path('', include(router.urls)),
]
