from django.urls import path, include
from rest_framework.routers import DefaultRouter
from .views import (
    SubmitCorrectionView, CorrectionRequestViewSet, ReviewCorrectionView,
    RespondCorrectionView, CorrectionAttachmentUploadView,
    CorrectionAttachmentPreviewView, CorrectionAttachmentDownloadView
)

router = DefaultRouter()
router.register(r'requests', CorrectionRequestViewSet, basename='correction-request')

urlpatterns = [
    path('request/', SubmitCorrectionView.as_view(), name='correction-request-submit'),
    path('requests/<int:pk>/review/', ReviewCorrectionView.as_view(), name='correction-review'),
    path('requests/<int:pk>/respond/', RespondCorrectionView.as_view(), name='correction-respond'),
    path('requests/<int:pk>/attachments/', CorrectionAttachmentUploadView.as_view(), name='correction-attach'),
    path('attachments/<int:pk>/preview/', CorrectionAttachmentPreviewView.as_view(), name='correction-attachment-preview'),
    path('attachments/<int:pk>/download/', CorrectionAttachmentDownloadView.as_view(), name='correction-attachment-download'),
    path('', include(router.urls)),
]
