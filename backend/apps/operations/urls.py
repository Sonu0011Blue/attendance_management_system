from django.urls import path
from .views import (
    AdminOverviewView,
    DataUploadView,
    ExtractionReviewView,
    ImportConfirmView,
    ImportJobListView,
    ImportJobDetailView,
    TemplateDownloadView,
    DataQualityView,
    UserAdminListView,
    UserRoleChangeView,
    UserStatusChangeView,
    AcademicConfigView,
    BackupManagementView,
    BackupVerificationView,
    SystemIncidentListView,
    SystemIncidentDetailView,
)

urlpatterns = [
    # Admin Overview & Live Metrics
    path('overview/', AdminOverviewView.as_view(), name='admin-overview'),

    # Data Upload & Ingestion
    path('upload/', DataUploadView.as_view(), name='data-upload'),

    # Extraction Review & Editing (Draft stage)
    path('jobs/<int:job_id>/review/', ExtractionReviewView.as_view(), name='extraction-review'),
    path('extract-review/<int:job_id>/', ExtractionReviewView.as_view(), name='extract-review-alias'),

    # Transactional Import Confirmation
    path('jobs/<int:job_id>/confirm/', ImportConfirmView.as_view(), name='import-confirm'),
    path('confirm-import/<int:job_id>/', ImportConfirmView.as_view(), name='confirm-import-alias'),

    # Import Job History
    path('jobs/', ImportJobListView.as_view(), name='import-job-list'),
    path('jobs/<int:job_id>/', ImportJobDetailView.as_view(), name='import-job-detail'),

    # Dataset Templates Download (CSV / XLSX)
    path('templates/<str:dataset_type>/', TemplateDownloadView.as_view(), name='template-download'),

    # Database & Data Quality Diagnostics
    path('quality/', DataQualityView.as_view(), name='data-quality'),
    path('data-quality/', DataQualityView.as_view(), name='data-quality-alias'),

    # User & Role Administration
    path('users/', UserAdminListView.as_view(), name='user-admin-list'),
    path('users/<int:user_id>/role/', UserRoleChangeView.as_view(), name='user-role-change'),
    path('users/<int:user_id>/status/', UserStatusChangeView.as_view(), name='user-status-change'),

    # Academic Configuration
    path('academic-config/', AcademicConfigView.as_view(), name='academic-config'),

    # Backup & Safe Recovery
    path('backups/', BackupManagementView.as_view(), name='backup-management'),
    path('backups/verify/', BackupVerificationView.as_view(), name='backup-verify'),

    # System Incidents & Reliability Triage (RELIAB-INC-02)
    path('incidents/', SystemIncidentListView.as_view(), name='system-incident-list'),
    path('incidents/<str:incident_id>/', SystemIncidentDetailView.as_view(), name='system-incident-detail'),
]
