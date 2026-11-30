from django.urls import path, include
from rest_framework.routers import DefaultRouter
from .views import (
    DepartmentViewSet, ProgramViewSet, AcademicYearViewSet,
    SemesterViewSet, DivisionViewSet, SubjectViewSet,
    FacultyAdviserAssignmentViewSet, TimeSlotDefinitionViewSet,
    AcademicCalendarEventViewSet,
)

router = DefaultRouter()
router.register(r'departments', DepartmentViewSet, basename='department')
router.register(r'programs', ProgramViewSet, basename='program')
router.register(r'academic-years', AcademicYearViewSet, basename='academic-year')
router.register(r'semesters', SemesterViewSet, basename='semester')
router.register(r'divisions', DivisionViewSet, basename='division')
router.register(r'subjects', SubjectViewSet, basename='subject')
router.register(r'faculty-advisers', FacultyAdviserAssignmentViewSet, basename='faculty-adviser')
router.register(r'time-slots', TimeSlotDefinitionViewSet, basename='time-slot')
router.register(r'calendar-events', AcademicCalendarEventViewSet, basename='calendar-event')

urlpatterns = [
    path('', include(router.urls)),
]
