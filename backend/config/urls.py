from django.contrib import admin
from django.urls import path, re_path, include
from django.conf import settings
from django.views.static import serve
from drf_spectacular.views import SpectacularAPIView, SpectacularSwaggerView, SpectacularRedocView
from apps.common.views import HealthCheckView, ReadinessProbeView, MetricsView

urlpatterns = [
    path('admin/', admin.site.urls),

    # Health and Readiness Probes (RELIAB-PROBE-01)
    path('api/v1/health/', HealthCheckView.as_view(), name='health-check'),
    path('api/v1/health/live/', HealthCheckView.as_view(), name='health-liveness'),
    path('api/v1/health/ready/', ReadinessProbeView.as_view(), name='health-readiness'),

    # Operational Metrics & Observability (PERF-METRICS-01)
    path('api/v1/metrics/', MetricsView.as_view(), name='metrics'),

    # OpenAPI Schema & Interactive Documentation
    path('api/v1/schema/', SpectacularAPIView.as_view(), name='schema'),
    path('api/v1/docs/', SpectacularSwaggerView.as_view(url_name='schema'), name='swagger-ui'),
    path('api/v1/redoc/', SpectacularRedocView.as_view(url_name='schema'), name='redoc'),

    # Modular Domain APIs (v1)
    path('api/v1/auth/', include('apps.accounts.urls')),
    path('api/v1/accounts/', include('apps.accounts.urls')),
    path('api/v1/academics/', include('apps.academics.urls')),
    path('api/v1/students/', include('apps.students.urls')),
    path('api/v1/faculty/', include('apps.faculty.urls')),
    path('api/v1/rooms/', include('apps.rooms.urls')),
    path('api/v1/timetable/', include('apps.timetable.urls')),
    path('api/v1/attendance/', include('apps.attendance.urls')),
    path('api/v1/corrections/', include('apps.corrections.urls')),
    path('api/v1/sync/', include('apps.synchronization.urls')),
    path('api/v1/reports/', include('apps.reports.urls')),
    path('api/v1/notifications/', include('apps.notifications.urls')),
    path('api/v1/audit/', include('apps.audit.urls')),
    path('api/v1/operations/', include('apps.operations.urls')),
    path('api/v1/institutions/', include('apps.institutions.urls')),
    path('api/v1/escalations/', include('apps.escalations.urls')),
]

if settings.DEBUG:
    urlpatterns += [
        re_path(r'^media/public/(?P<path>.*)$', serve, {'document_root': settings.MEDIA_ROOT / 'public'}),
    ]

# Standard Uniform JSON Error Handlers for API Clients & External Proxies
handler400 = 'apps.common.views.custom_bad_request_view'
handler403 = 'apps.common.views.custom_permission_denied_view'
handler404 = 'apps.common.views.custom_not_found_view'
handler500 = 'apps.common.views.custom_server_error_view'

