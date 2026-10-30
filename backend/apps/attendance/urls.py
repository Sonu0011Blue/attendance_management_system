from django.urls import path
from .views import (
    SessionRosterView, SubmitSessionAttendanceView, InitializeSessionAttendanceView,
    SessionReconcileView, StudentAttendanceMetricView, DivisionAttendanceSummaryView,
    AttendanceHistoryView, AttendanceHistoryOptionsView
)

urlpatterns = [
    path('history/', AttendanceHistoryView.as_view(), name='attendance-history'),
    path('history/options/', AttendanceHistoryOptionsView.as_view(), name='attendance-history-options'),
    path('sessions/<int:session_id>/roster/', SessionRosterView.as_view(), name='session-roster'),
    path('sessions/<int:session_id>/initialize/', InitializeSessionAttendanceView.as_view(), name='session-initialize'),
    path('sessions/<int:session_id>/submit/', SubmitSessionAttendanceView.as_view(), name='session-submit'),
    path('sessions/<int:session_id>/reconcile/', SessionReconcileView.as_view(), name='session-reconcile'),
    path('students/<int:student_id>/metrics/', StudentAttendanceMetricView.as_view(), name='student-metrics'),
    path('divisions/<int:division_id>/summary/', DivisionAttendanceSummaryView.as_view(), name='division-summary'),
]
