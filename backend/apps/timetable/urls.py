from django.urls import path, include
from rest_framework.routers import DefaultRouter
from .views import (
    TimetableSlotViewSet,
    LectureSessionViewSet,
    TimetableChangeRequestViewSet,
    FacultySchedulingPreferenceViewSet,
    DepartmentTimetableProposalViewSet,
    TeachingRequirementsView,
)

router = DefaultRouter()
router.register(r'slots', TimetableSlotViewSet, basename='timetable-slot')
router.register(r'sessions', LectureSessionViewSet, basename='lecture-session')
router.register(r'change-requests', TimetableChangeRequestViewSet, basename='timetable-change-request')
router.register(r'preferences', FacultySchedulingPreferenceViewSet, basename='faculty-preference')
router.register(r'proposals', DepartmentTimetableProposalViewSet, basename='timetable-proposal')

urlpatterns = [
    path('teaching-requirements/', TeachingRequirementsView.as_view(), name='teaching-requirements'),
    path('', include(router.urls)),
]
