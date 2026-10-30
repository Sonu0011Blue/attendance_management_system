from django.urls import path
from .views import (
    MonthlyAttendanceReportPDFView, MonthlyAttendanceReportDOCXView,
    MonthlyAttendanceReportCSVView, DeficiencyReportCSVView,
    InstitutionSummaryView, IncompleteSessionsView, SendSessionReminderView,
    DepartmentSummaryView, DepartmentFiltersView, DepartmentSubjectAnalyticsView,
    DepartmentYearComparisonView, ExecutiveAnalyticsView, ExecutiveExportView,
    StatutoryReportFiltersView, StatutoryReportDataView, StatutoryReportExportView
)

urlpatterns = [
    path('statutory-filters/', StatutoryReportFiltersView.as_view(), name='report-statutory-filters'),
    path('statutory-report/', StatutoryReportDataView.as_view(), name='report-statutory-report'),
    path('statutory-export/', StatutoryReportExportView.as_view(), name='report-statutory-export'),
    path('executive-analytics/', ExecutiveAnalyticsView.as_view(), name='report-executive-analytics'),
    path('executive-export/', ExecutiveExportView.as_view(), name='report-executive-export'),
    path('monthly/pdf/', MonthlyAttendanceReportPDFView.as_view(), name='report-monthly-pdf'),
    path('monthly/docx/', MonthlyAttendanceReportDOCXView.as_view(), name='report-monthly-docx'),
    path('monthly/csv/', MonthlyAttendanceReportCSVView.as_view(), name='report-monthly-csv'),
    path('deficiency/csv/', DeficiencyReportCSVView.as_view(), name='report-deficiency-csv'),
    path('institution-summary/', InstitutionSummaryView.as_view(), name='report-institution-summary'),
    path('department-summary/', DepartmentSummaryView.as_view(), name='report-department-summary'),
    path('department-filters/', DepartmentFiltersView.as_view(), name='report-department-filters'),
    path('department-subject-analytics/', DepartmentSubjectAnalyticsView.as_view(), name='report-department-subject-analytics'),
    path('department-year-comparison/', DepartmentYearComparisonView.as_view(), name='report-department-year-comparison'),
    path('incomplete-sessions/', IncompleteSessionsView.as_view(), name='report-incomplete-sessions'),
    path('incomplete-sessions/<int:session_id>/remind/', SendSessionReminderView.as_view(), name='report-session-remind'),
]

