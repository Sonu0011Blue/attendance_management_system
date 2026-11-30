from django.urls import path, include
from rest_framework.routers import DefaultRouter
from .views import (
    StudentViewSet, StudentImportView, StudentImportLogViewSet,
    StudentFilterOptionsView, StudentProfileView, StudentTimelineView, StudentExportView,
    GuardianContactViewSet,
)

router = DefaultRouter()
router.register(r'records', StudentViewSet, basename='student')
router.register(r'import-logs', StudentImportLogViewSet, basename='student-import-log')
router.register(r'guardian-contacts', GuardianContactViewSet, basename='guardian-contact')

urlpatterns = [
    path('filter-options/', StudentFilterOptionsView.as_view(), name='student-filter-options'),
    path('<int:student_id>/profile/', StudentProfileView.as_view(), name='student-profile'),
    path('<int:student_id>/timeline/', StudentTimelineView.as_view(), name='student-timeline'),
    path('<int:student_id>/export/', StudentExportView.as_view(), name='student-export'),
    path('import/', StudentImportView.as_view(), name='student-import'),
    path('', include(router.urls)),
]
