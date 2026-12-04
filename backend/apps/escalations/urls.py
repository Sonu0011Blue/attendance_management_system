from django.urls import path
from .views import (
    EscalationCaseListView,
    EscalationCaseDetailView,
    TransitionCaseView,
    AddCommentView,
    UploadAttachmentView,
    DownloadEscalationAttachmentView,
    AcknowledgeDirectiveView,
    CompleteDirectiveView,
    DashboardStatsView,
    EligibleStudentsView,
)

app_name = 'escalations'

urlpatterns = [
    path('cases/', EscalationCaseListView.as_view(), name='case-list-create'),
    path('cases/<int:pk>/', EscalationCaseDetailView.as_view(), name='case-detail'),
    path('cases/<int:pk>/transition/', TransitionCaseView.as_view(), name='case-transition'),
    path('cases/<int:pk>/comments/', AddCommentView.as_view(), name='case-add-comment'),
    path('cases/<int:pk>/attachments/', UploadAttachmentView.as_view(), name='case-upload-attachment'),
    path('attachments/<int:attachment_id>/download/', DownloadEscalationAttachmentView.as_view(), name='attachment-download'),
    path('directives/<int:pk>/acknowledge/', AcknowledgeDirectiveView.as_view(), name='directive-acknowledge'),
    path('directives/<int:pk>/complete/', CompleteDirectiveView.as_view(), name='directive-complete'),
    path('dashboard-stats/', DashboardStatsView.as_view(), name='dashboard-stats'),
    path('eligible-students/', EligibleStudentsView.as_view(), name='eligible-students'),
]
