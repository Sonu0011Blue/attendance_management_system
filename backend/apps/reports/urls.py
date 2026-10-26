from django.urls import path
from .views import (
    MonthlyAttendanceReportPDFView, MonthlyAttendanceReportDOCXView,
    MonthlyAttendanceReportCSVView, DeficiencyReportCSVView,
    InstitutionSummaryView, IncompleteSessionsView, SendSessionReminderView
)

urlpatterns = [
    path('monthly/pdf/', MonthlyAttendanceReportPDFView.as_view(), name='report-monthly-pdf'),
    path('monthly/docx/', MonthlyAttendanceReportDOCXView.as_view(), name='report-monthly-docx'),
    path('monthly/csv/', MonthlyAttendanceReportCSVView.as_view(), name='report-monthly-csv'),
    path('deficiency/csv/', DeficiencyReportCSVView.as_view(), name='report-deficiency-csv'),
    path('institution-summary/', InstitutionSummaryView.as_view(), name='report-institution-summary'),
    path('incomplete-sessions/', IncompleteSessionsView.as_view(), name='report-incomplete-sessions'),
    path('incomplete-sessions/<int:session_id>/remind/', SendSessionReminderView.as_view(), name='report-session-remind'),
]
