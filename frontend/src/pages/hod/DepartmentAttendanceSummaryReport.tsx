import React from 'react';
import type {
  DepartmentSummaryResponse,
  DepartmentSubjectAnalyticsResponse,
  DepartmentFiltersResponse,
} from '../../lib/api';

export interface DepartmentAttendanceSummaryReportProps {
  summary: DepartmentSummaryResponse | null;
  subjectAnalytics: DepartmentSubjectAnalyticsResponse | null;
  filterOptions: DepartmentFiltersResponse['filters'] | null;
  filters: {
    yearOfStudy: string;
    selectedAyId: string;
    selectedSemId: string;
    selectedDivId: string;
    selectedSubjId: string;
    selectedFacultyId: string;
    selectedStatus: string;
    datePreset: string;
    customStartDate: string;
    customEndDate: string;
    targetThreshold: number;
  };
  institutionName: string;
  shortName?: string;
  logoUrl?: string;
  generatedAt?: string;
  onClose?: () => void;
  isModalPreview?: boolean;
}

export const DepartmentAttendanceSummaryReport: React.FC<DepartmentAttendanceSummaryReportProps> = ({
  summary,
  subjectAnalytics,
  filterOptions,
  filters,
  institutionName,
  shortName = 'GCOE',
  logoUrl,
  generatedAt,
  onClose,
  isModalPreview = false,
}) => {
  const targetThreshold = summary?.threshold ?? filters.targetThreshold ?? 75.0;
  const metrics = summary?.metrics;
  const deptName = summary?.department?.name || 'Department of Computer Science & Engineering';
  const deptCode = summary?.department?.code || 'CSE';

  // Format generation timestamp
  const timestampStr = generatedAt || new Date().toLocaleString('en-IN', {
    dateStyle: 'full',
    timeStyle: 'medium',
  });

  // Resolve human-readable filter labels from filterOptions
  const activeAy = filters.selectedAyId !== 'all'
    ? filterOptions?.academic_years.find((y) => String(y.id) === filters.selectedAyId)?.name || `AY ${filters.selectedAyId}`
    : 'All Academic Years (Current Active Term)';

  const activeSem = filters.selectedSemId !== 'all'
    ? filterOptions?.semesters.find((s) => String(s.id) === filters.selectedSemId)?.label || `Semester ${filters.selectedSemId}`
    : 'All Configured Semesters';

  const activeYearLabel = filters.yearOfStudy === 'all'
    ? 'All Cohorts (FE, SE, TE, BE)'
    : filters.yearOfStudy === 'FE'
    ? 'First Year (FE)'
    : filters.yearOfStudy === 'SE'
    ? 'Second Year (SE)'
    : filters.yearOfStudy === 'TE'
    ? 'Third Year (TE)'
    : 'Final Year (BE)';

  const activeDiv = filters.selectedDivId !== 'all'
    ? filterOptions?.divisions.find((d) => String(d.id) === filters.selectedDivId)?.label || `Division ${filters.selectedDivId}`
    : 'All Divisions';

  const activeSubj = filters.selectedSubjId !== 'all'
    ? filterOptions?.subjects.find((c) => String(c.id) === filters.selectedSubjId)?.name || `Subject ${filters.selectedSubjId}`
    : 'All Department Subjects';

  const activeFaculty = filters.selectedFacultyId !== 'all'
    ? filterOptions?.faculty.find((f) => String(f.id) === filters.selectedFacultyId)?.full_name || `Faculty ${filters.selectedFacultyId}`
    : 'All Assigned Faculty';

  const datePresetLabel = filters.datePreset === 'today'
    ? 'Today Only'
    : filters.datePreset === 'last_7'
    ? 'Last 7 Days'
    : filters.datePreset === 'last_30'
    ? 'Last 30 Days'
    : filters.datePreset === 'this_month'
    ? 'Current Calendar Month'
    : filters.datePreset === 'custom'
    ? `${filters.customStartDate || 'Start'} to ${filters.customEndDate || 'End'}`
    : 'Full Academic Term to Date';

  // Division breakdown list
  const divisionsList = (summary?.divisions || []).filter((d) =>
    filters.yearOfStudy === 'all' || d.year_key === filters.yearOfStudy
  );

  // Subject analytics list
  const subjectsList = subjectAnalytics?.subjects || [];

  // Total sessions recorded count across department subjects
  const totalConductedSessions = subjectsList.reduce((acc, s) => acc + (s.sessions_conducted || s.total_sessions || 0), 0);

  // Defaulters list & calculations
  const totalStudents = metrics?.total_students ?? 0;
  const defaultersCount = metrics?.defaulters_count ?? 0;
  const defaulterPct = totalStudents > 0 ? ((defaultersCount / totalStudents) * 100).toFixed(1) : '0.0';

  // Action items breakdown
  const incompleteSessions = metrics?.incomplete_sessions_count ?? 0;
  const pendingCorrections = metrics?.pending_corrections_count ?? 0;
  const pendingTtRequests = metrics?.pending_timetable_requests_count ?? 0;
  const incompleteByFaculty = summary?.action_items?.incomplete_by_faculty || [];
  const pendingCorrectionsList = summary?.action_items?.pending_corrections || [];

  return (
    <div className={isModalPreview ? 'bg-slate-100 p-4 sm:p-6 text-slate-900 overflow-y-auto max-h-[90vh]' : 'bg-white text-slate-900'}>
      {/* Modal Actions Bar (Preview Mode Only - Hidden in Print) */}
      {isModalPreview && (
        <div className="max-w-[210mm] mx-auto mb-4 flex items-center justify-between gap-3 bg-white p-3 rounded-xl border border-slate-300 shadow-sm print:hidden">
          <div className="flex items-center gap-2">
            <span className="text-sm font-bold text-slate-800">HOD Print Summary Preview (A4 Portrait)</span>
            <span className="text-xs bg-slate-100 text-slate-600 px-2 py-0.5 rounded-full border border-slate-200">
              Formal Institutional Document
            </span>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => window.print()}
              className="flex items-center gap-1.5 px-4 py-2 bg-slate-900 text-white hover:bg-slate-800 rounded-lg text-xs font-semibold shadow-xs transition-colors"
            >
              <span className="material-symbols-outlined text-[16px]">print</span>
              <span>Print / Save as PDF</span>
            </button>
            {onClose && (
              <button
                type="button"
                onClick={onClose}
                className="px-3 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-lg text-xs font-medium border border-slate-300 transition-colors"
              >
                Close Preview
              </button>
            )}
          </div>
        </div>
      )}

      {/* Main A4 Document Sheet */}
      <div className={`mx-auto bg-white text-slate-900 ${isModalPreview ? 'max-w-[210mm] p-8 sm:p-10 shadow-lg border border-slate-300 rounded-sm' : 'w-full p-0'}`}>
        
        {/* =====================================================================
            1. INSTITUTIONAL HEADER & AUDIT METADATA BLOCK
            ===================================================================== */}
        <header className="report-header border-b-2 border-slate-900 pb-4 mb-5">
          <div className="flex items-start justify-between gap-4">
            {/* Left: Crest / Logo */}
            <div className="flex items-center gap-3.5">
              {logoUrl ? (
                <img
                  src={logoUrl}
                  alt={institutionName}
                  className="w-14 h-14 object-contain shrink-0"
                  onError={(e) => {
                    (e.target as HTMLElement).style.display = 'none';
                  }}
                />
              ) : (
                <div className="w-14 h-14 rounded border-2 border-slate-900 bg-slate-900 text-white flex flex-col items-center justify-center font-serif font-bold text-xs tracking-wider shrink-0">
                  <span className="text-[14px] leading-tight font-black">{shortName}</span>
                  <span className="text-[8px] uppercase tracking-widest text-slate-300">AMS</span>
                </div>
              )}
              <div>
                <p className="text-[11px] font-bold uppercase tracking-widest text-slate-600 mb-0.5">
                  Autonomous Institute of Government of Maharashtra
                </p>
                <h1 className="text-lg sm:text-xl font-bold font-serif uppercase tracking-tight text-slate-950 leading-snug">
                  {institutionName}
                </h1>
                <h2 className="text-sm font-semibold uppercase tracking-wide text-slate-800 mt-0.5">
                  {deptName}
                </h2>
              </div>
            </div>

            {/* Right: Document Identity & Reference */}
            <div className="text-right shrink-0">
              <span className="inline-block border border-slate-800 px-2 py-0.5 text-[10px] font-bold uppercase tracking-widest bg-slate-50 text-slate-900 rounded-xs mb-1">
                Official Summary Report
              </span>
              <p className="text-[11px] font-mono text-slate-600">
                REF: AMS-HOD-{deptCode}-{new Date().toISOString().slice(0, 10).replace(/-/g, '')}
              </p>
              <p className="text-[10px] text-slate-500 mt-0.5">
                Statutory Rule: RULE-ATT-001
              </p>
            </div>
          </div>

          {/* Document Title Banner */}
          <div className="mt-4 pt-3 border-t border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div>
              <h3 className="text-base font-bold text-slate-950 uppercase tracking-wide">
                Department Attendance Summary Report
              </h3>
              <p className="text-xs text-slate-600">
                Official Head of Department Attendance Register, Division Benchmarks &amp; Statutory Detainment Audit
              </p>
            </div>
            <div className="text-xs text-slate-600 font-mono text-right">
              Generated: <span className="font-semibold text-slate-800">{timestampStr}</span>
            </div>
          </div>

          {/* Applied Filter & Audit Scope Grid */}
          <div className="mt-3.5 bg-slate-50 border border-slate-200 rounded p-3 text-[11px]">
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-y-2 gap-x-4">
              <div>
                <span className="text-slate-500 font-semibold block uppercase text-[9px] tracking-wider">Academic Year</span>
                <span className="text-slate-900 font-medium">{activeAy}</span>
              </div>
              <div>
                <span className="text-slate-500 font-semibold block uppercase text-[9px] tracking-wider">Academic Term</span>
                <span className="text-slate-900 font-medium">{activeSem}</span>
              </div>
              <div>
                <span className="text-slate-500 font-semibold block uppercase text-[9px] tracking-wider">Cohort Scope</span>
                <span className="text-slate-900 font-medium">{activeYearLabel} · {activeDiv}</span>
              </div>
              <div>
                <span className="text-slate-500 font-semibold block uppercase text-[9px] tracking-wider">Reporting Period</span>
                <span className="text-slate-900 font-medium">{datePresetLabel}</span>
              </div>
            </div>

            <div className="mt-2 pt-2 border-t border-slate-200 flex flex-wrap items-center justify-between gap-2 text-[10px] text-slate-600">
              <div className="flex items-center gap-2 flex-wrap">
                <span className="font-semibold text-slate-700">Applied Filter Constraints:</span>
                <span className="bg-white border border-slate-300 px-1.5 py-0.2 rounded text-slate-700">Subject: {activeSubj}</span>
                <span className="bg-white border border-slate-300 px-1.5 py-0.2 rounded text-slate-700">Faculty: {activeFaculty}</span>
                <span className="bg-white border border-slate-300 px-1.5 py-0.2 rounded text-slate-700">Session Status: {filters.selectedStatus}</span>
              </div>
              <div className="font-semibold text-slate-800">
                Statutory Minimum Benchmark: <span className="text-slate-950 font-mono font-bold">{targetThreshold.toFixed(1)}%</span>
              </div>
            </div>
          </div>
        </header>


        {/* =====================================================================
            SECTION A — EXECUTIVE SUMMARY METRICS TABLE
            ===================================================================== */}
        <section className="report-section mb-6">
          <div className="flex items-center justify-between border-b border-slate-400 pb-1 mb-2.5">
            <h4 className="text-xs font-bold uppercase tracking-wider text-slate-900">
              Section A — Executive Department Metrics & Statutory Compliance Summary
            </h4>
            <span className="text-[10px] text-slate-500 font-mono">Authoritative DB Aggregation</span>
          </div>

          <table className="w-full text-xs border border-slate-300 border-collapse">
            <thead>
              <tr className="bg-slate-100 text-slate-800 border-b border-slate-300 text-[11px]">
                <th className="py-1.5 px-3 text-left font-bold w-1/3">Key Academic Metric</th>
                <th className="py-1.5 px-3 text-left font-bold w-1/4">Authoritative Result</th>
                <th className="py-1.5 px-3 text-left font-bold w-1/5">Statutory Standard</th>
                <th className="py-1.5 px-3 text-left font-bold">Audit Evaluation</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200">
              <tr>
                <td className="py-1.5 px-3 font-semibold text-slate-800">Total Enrolled Students</td>
                <td className="py-1.5 px-3 font-mono font-bold text-slate-900">
                  {totalStudents > 0 ? `${totalStudents} Registered Students` : '— (No enrolled records in scope)'}
                </td>
                <td className="py-1.5 px-3 text-slate-600">Institutional Enrollment Register</td>
                <td className="py-1.5 px-3 font-medium text-slate-700">Official Roster</td>
              </tr>
              <tr className="bg-slate-50/60">
                <td className="py-1.5 px-3 font-semibold text-slate-800">Total Lecture Sessions Recorded</td>
                <td className="py-1.5 px-3 font-mono font-bold text-slate-900">
                  {totalConductedSessions > 0 ? `${totalConductedSessions} Conducted Slots` : 'Sessions recorded across courses'}
                </td>
                <td className="py-1.5 px-3 text-slate-600">Approved Timetable Schedule</td>
                <td className="py-1.5 px-3 font-medium text-slate-700">Delivered Sessions</td>
              </tr>
              <tr>
                <td className="py-1.5 px-3 font-semibold text-slate-800">Department Cumulative Attendance Average</td>
                <td className="py-1.5 px-3 font-mono font-bold text-slate-950 text-sm">
                  {metrics?.cumulative_avg !== undefined ? `${metrics.cumulative_avg.toFixed(1)}%` : '—'}
                </td>
                <td className="py-1.5 px-3 text-slate-600">≥ {targetThreshold.toFixed(1)}% Statutory Target</td>
                <td className="py-1.5 px-3">
                  {metrics?.cumulative_avg !== undefined ? (
                    metrics.cumulative_avg >= targetThreshold ? (
                      <span className="font-bold text-emerald-800">Compliant (Above Statutory Threshold)</span>
                    ) : (
                      <span className="font-bold text-red-700">Deficient (Below Statutory Standard)</span>
                    )
                  ) : (
                    <span className="text-slate-500">Pending Evaluation</span>
                  )}
                </td>
              </tr>
              <tr className="bg-slate-50/60">
                <td className="py-1.5 px-3 font-semibold text-slate-800">
                  Students Strictly Below Threshold (&lt; {targetThreshold.toFixed(1)}%)
                </td>
                <td className="py-1.5 px-3 font-mono font-bold text-red-700">
                  {defaultersCount} Students ({defaulterPct}% of cohort)
                </td>
                <td className="py-1.5 px-3 text-slate-600">0 Permitted per RULE-ATT-001</td>
                <td className="py-1.5 px-3">
                  {defaultersCount === 0 ? (
                    <span className="font-bold text-emerald-800">All Students Compliant (100% Eligible)</span>
                  ) : (
                    <span className="font-bold text-red-700">Action Required: Detainment Review Flagged</span>
                  )}
                </td>
              </tr>
              <tr>
                <td className="py-1.5 px-3 font-semibold text-slate-800">Unsubmitted / Incomplete Attendance Logs</td>
                <td className="py-1.5 px-3 font-mono font-bold text-slate-900">
                  {incompleteSessions} Sessions Pending Markings
                </td>
                <td className="py-1.5 px-3 text-slate-600">24-Hour SLA for Faculty Roster Filing</td>
                <td className="py-1.5 px-3">
                  {incompleteSessions === 0 ? (
                    <span className="text-emerald-800 font-medium">All Sessions Finalized</span>
                  ) : (
                    <span className="text-amber-800 font-semibold">{incompleteSessions} Records Pending Completion</span>
                  )}
                </td>
              </tr>
              <tr className="bg-slate-50/60">
                <td className="py-1.5 px-3 font-semibold text-slate-800">Pending Attendance Duty Corrections</td>
                <td className="py-1.5 px-3 font-mono font-bold text-slate-900">
                  {pendingCorrections} Requests Awaiting Review
                </td>
                <td className="py-1.5 px-3 text-slate-600">HOD Statutory Approval Required</td>
                <td className="py-1.5 px-3">
                  {pendingCorrections === 0 ? (
                    <span className="text-slate-600">Review Queue Clear</span>
                  ) : (
                    <span className="text-slate-900 font-semibold">{pendingCorrections} Requests in HOD Queue</span>
                  )}
                </td>
              </tr>
              <tr>
                <td className="py-1.5 px-3 font-semibold text-slate-800">Pending Timetable Reschedule Requests</td>
                <td className="py-1.5 px-3 font-mono font-bold text-slate-900">
                  {pendingTtRequests} Requests Pending
                </td>
                <td className="py-1.5 px-3 text-slate-600">Collision-Free Slot Allocation</td>
                <td className="py-1.5 px-3">
                  {pendingTtRequests === 0 ? (
                    <span className="text-slate-600">No Pending Swaps</span>
                  ) : (
                    <span className="text-slate-900 font-semibold">{pendingTtRequests} Timetable Updates</span>
                  )}
                </td>
              </tr>
            </tbody>
          </table>
        </section>


        {/* =====================================================================
            SECTION B — CLASS & DIVISION ATTENDANCE PERFORMANCE TABLE
            ===================================================================== */}
        <section className="report-section mb-6">
          <div className="flex items-center justify-between border-b border-slate-400 pb-1 mb-2.5">
            <h4 className="text-xs font-bold uppercase tracking-wider text-slate-900">
              Section B — Class, Division & Academic Cohort Attendance Performance
            </h4>
            <span className="text-[10px] text-slate-500 font-mono">Division-Wise Roster Analysis</span>
          </div>

          <table className="w-full text-xs border border-slate-300 border-collapse">
            <thead>
              <tr className="bg-slate-100 text-slate-800 border-b border-slate-300 text-[11px]">
                <th className="py-1.5 px-3 text-left font-bold w-12">Sr.</th>
                <th className="py-1.5 px-3 text-left font-bold">Class &amp; Division</th>
                <th className="py-1.5 px-3 text-left font-bold">Year of Study</th>
                <th className="py-1.5 px-3 text-right font-bold">Enrolled Strength</th>
                <th className="py-1.5 px-3 text-right font-bold">Attendance Avg (%)</th>
                <th className="py-1.5 px-3 text-right font-bold">Below {targetThreshold.toFixed(0)}% Benchmark</th>
                <th className="py-1.5 px-3 text-left font-bold">Cohort Compliance</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200">
              {divisionsList.length > 0 ? (
                divisionsList.map((div, idx) => {
                  const isLow = div.avg_pct < targetThreshold;
                  return (
                    <tr key={div.id || idx} className={idx % 2 === 1 ? 'bg-slate-50/60' : ''}>
                      <td className="py-1.5 px-3 font-mono text-slate-500">{idx + 1}</td>
                      <td className="py-1.5 px-3 font-bold text-slate-900">{div.name}</td>
                      <td className="py-1.5 px-3 font-medium text-slate-700">
                        {div.year_key === 'FE'
                          ? 'First Year (FE)'
                          : div.year_key === 'SE'
                          ? 'Second Year (SE)'
                          : div.year_key === 'TE'
                          ? 'Third Year (TE)'
                          : 'Final Year (BE)'}
                      </td>
                      <td className="py-1.5 px-3 text-right font-mono text-slate-800">{div.student_count}</td>
                      <td className="py-1.5 px-3 text-right font-mono font-bold text-slate-950">
                        {div.avg_pct.toFixed(1)}%
                      </td>
                      <td className="py-1.5 px-3 text-right font-mono font-bold">
                        {div.defaulters_count > 0 ? (
                          <span className="text-red-700">{div.defaulters_count} Students</span>
                        ) : (
                          <span className="text-emerald-700">0</span>
                        )}
                      </td>
                      <td className="py-1.5 px-3">
                        {isLow ? (
                          <span className="font-bold text-red-700">Deficient Cohort (&lt; {targetThreshold.toFixed(0)}%)</span>
                        ) : (
                          <span className="font-semibold text-emerald-800">Compliant</span>
                        )}
                      </td>
                    </tr>
                  );
                })
              ) : (
                <tr>
                  <td colSpan={7} className="py-3 px-3 text-center text-slate-500 italic">
                    No academic division records found matching the active filter criteria.
                  </td>
                </tr>
              )}
            </tbody>
            {divisionsList.length > 0 && (
              <tfoot>
                <tr className="bg-slate-100 font-bold border-t-2 border-slate-300 text-slate-900">
                  <td colSpan={3} className="py-1.5 px-3 text-left">Department Division Aggregate</td>
                  <td className="py-1.5 px-3 text-right font-mono">
                    {divisionsList.reduce((acc, d) => acc + (d.student_count || 0), 0)}
                  </td>
                  <td className="py-1.5 px-3 text-right font-mono text-slate-950">
                    {divisionsList.length > 0
                      ? (divisionsList.reduce((acc, d) => acc + d.avg_pct, 0) / divisionsList.length).toFixed(1)
                      : '0.0'}%
                  </td>
                  <td className="py-1.5 px-3 text-right font-mono text-red-700">
                    {divisionsList.reduce((acc, d) => acc + (d.defaulters_count || 0), 0)}
                  </td>
                  <td className="py-1.5 px-3 text-slate-700 font-normal text-[10px]">
                    {divisionsList.length} Active Divisions Scoped
                  </td>
                </tr>
              </tfoot>
            )}
          </table>
        </section>


        {/* =====================================================================
            SECTION C — SUBJECT-WISE ATTENDANCE & SYLLABUS SUMMARY TABLE
            ===================================================================== */}
        <section className="report-section mb-6">
          <div className="flex items-center justify-between border-b border-slate-400 pb-1 mb-2.5">
            <h4 className="text-xs font-bold uppercase tracking-wider text-slate-900">
              Section C — Subject-Wise Academic Attendance & Delivery Summary
            </h4>
            <span className="text-[10px] text-slate-500 font-mono">Department Course Coverage</span>
          </div>

          <table className="w-full text-xs border border-slate-300 border-collapse">
            <thead>
              <tr className="bg-slate-100 text-slate-800 border-b border-slate-300 text-[11px]">
                <th className="py-1.5 px-2 text-left font-bold w-20">Code</th>
                <th className="py-1.5 px-3 text-left font-bold">Course Title</th>
                <th className="py-1.5 px-3 text-left font-bold">Faculty Assigned</th>
                <th className="py-1.5 px-2 text-center font-bold w-12">Sem</th>
                <th className="py-1.5 px-2 text-right font-bold w-16">Slots</th>
                <th className="py-1.5 px-2 text-right font-bold w-16">Enrolled</th>
                <th className="py-1.5 px-2 text-right font-bold w-20">Att. %</th>
                <th className="py-1.5 px-2 text-right font-bold w-20">&lt; {targetThreshold.toFixed(0)}%</th>
                <th className="py-1.5 px-2 text-right font-bold w-20">Delivery %</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200">
              {subjectsList.length > 0 ? (
                subjectsList.map((subj, idx) => {
                  const avg = subj.attendance_pct ?? 0;
                  const facultyStr = subj.assigned_faculty?.length ? subj.assigned_faculty.join(', ') : 'Department Faculty';
                  return (
                    <tr key={subj.id || subj.code || idx} className={idx % 2 === 1 ? 'bg-slate-50/60' : ''}>
                      <td className="py-1.5 px-2 font-mono font-bold text-slate-900">{subj.code}</td>
                      <td className="py-1.5 px-3 font-semibold text-slate-900">{subj.name}</td>
                      <td className="py-1.5 px-3 text-slate-700">{facultyStr}</td>
                      <td className="py-1.5 px-2 text-center font-mono text-slate-700">{subj.semester_number || '—'}</td>
                      <td className="py-1.5 px-2 text-right font-mono text-slate-800">{subj.sessions_conducted || subj.total_sessions}</td>
                      <td className="py-1.5 px-2 text-right font-mono text-slate-800">{subj.enrolled_students}</td>
                      <td className="py-1.5 px-2 text-right font-mono font-bold text-slate-950">
                        {avg.toFixed(1)}%
                      </td>
                      <td className="py-1.5 px-2 text-right font-mono font-bold">
                        {(subj.defaulters_count ?? 0) > 0 ? (
                          <span className="text-red-700">{subj.defaulters_count}</span>
                        ) : (
                          <span className="text-emerald-700">0</span>
                        )}
                      </td>
                      <td className="py-1.5 px-2 text-right font-mono text-slate-800">
                        {subj.completion_rate !== undefined ? `${subj.completion_rate.toFixed(1)}%` : '—'}
                      </td>
                    </tr>
                  );
                })
              ) : (
                <tr>
                  <td colSpan={9} className="py-3 px-3 text-center text-slate-500 italic">
                    No course analytics recorded for the selected department filter combination.
                  </td>
                </tr>
              )}
            </tbody>
            {subjectsList.length > 0 && (
              <tfoot>
                <tr className="bg-slate-100 font-bold border-t-2 border-slate-300 text-slate-900">
                  <td colSpan={4} className="py-1.5 px-3 text-left">
                    Department Course Metrics Summary ({subjectsList.length} Subjects Analyzed)
                  </td>
                  <td className="py-1.5 px-2 text-right font-mono">
                    {subjectsList.reduce((acc, s) => acc + (s.sessions_conducted || s.total_sessions || 0), 0)}
                  </td>
                  <td className="py-1.5 px-2 text-right font-mono">
                    {subjectsList.reduce((acc, s) => acc + (s.enrolled_students || 0), 0)}
                  </td>
                  <td className="py-1.5 px-2 text-right font-mono text-slate-950">
                    {subjectAnalytics?.comparison_summary?.average_attendance_pct !== undefined
                      ? `${subjectAnalytics.comparison_summary.average_attendance_pct.toFixed(1)}%`
                      : `${(subjectsList.reduce((acc, s) => acc + (s.attendance_pct ?? 0), 0) / subjectsList.length).toFixed(1)}%`}
                  </td>
                  <td className="py-1.5 px-2 text-right font-mono text-red-700">
                    {subjectsList.reduce((acc, s) => acc + (s.defaulters_count || 0), 0)}
                  </td>
                  <td className="py-1.5 px-2 text-right font-mono text-slate-700 text-[10px]">
                    Syllabus Audit
                  </td>
                </tr>
              </tfoot>
            )}
          </table>
        </section>


        {/* =====================================================================
            SECTION D — STATUTORY FOLLOW-UP ITEMS & ACTION QUEUE
            ===================================================================== */}
        <section className="report-section mb-6">
          <div className="flex items-center justify-between border-b border-slate-400 pb-1 mb-2.5">
            <h4 className="text-xs font-bold uppercase tracking-wider text-slate-900">
              Section D — Departmental Statutory Action Items & Pending Records Queue
            </h4>
            <span className="text-[10px] text-slate-500 font-mono">Administrative Follow-Up</span>
          </div>

          <table className="w-full text-xs border border-slate-300 border-collapse">
            <thead>
              <tr className="bg-slate-100 text-slate-800 border-b border-slate-300 text-[11px]">
                <th className="py-1.5 px-3 text-left font-bold w-1/4">Action Item Type</th>
                <th className="py-1.5 px-3 text-left font-bold w-1/3">Subject / Faculty / Class Reference</th>
                <th className="py-1.5 px-3 text-center font-bold w-20">Pending</th>
                <th className="py-1.5 px-3 text-left font-bold w-1/5">Current Status</th>
                <th className="py-1.5 px-3 text-left font-bold">Required Administrative Follow-Up</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200">
              {incompleteSessions > 0 ? (
                incompleteByFaculty.length > 0 ? (
                  incompleteByFaculty.map((item, idx) => (
                    <tr key={`inc-${idx}`} className={idx % 2 === 1 ? 'bg-slate-50/60' : ''}>
                      <td className="py-1.5 px-3 font-semibold text-amber-900">Unsubmitted Lecture Marks</td>
                      <td className="py-1.5 px-3 font-medium text-slate-900">{item.faculty_name}</td>
                      <td className="py-1.5 px-3 text-center font-mono font-bold text-amber-800">{item.count} Slots</td>
                      <td className="py-1.5 px-3 text-amber-800 font-semibold">24h SLA Elapsed</td>
                      <td className="py-1.5 px-3 text-slate-700">Issue institutional reminder for attendance roster finalization</td>
                    </tr>
                  ))
                ) : (
                  <tr>
                    <td className="py-1.5 px-3 font-semibold text-amber-900">Unsubmitted Lecture Marks</td>
                    <td className="py-1.5 px-3 text-slate-800">Conducted lecture sessions lacking finalized marks</td>
                    <td className="py-1.5 px-3 text-center font-mono font-bold text-amber-800">{incompleteSessions} Slots</td>
                    <td className="py-1.5 px-3 text-amber-800 font-semibold">Pending Entry</td>
                    <td className="py-1.5 px-3 text-slate-700">Instruct faculty to finalize draft attendance logs</td>
                  </tr>
                )
              ) : null}

              {pendingCorrections > 0 ? (
                pendingCorrectionsList.length > 0 ? (
                  pendingCorrectionsList.map((corr, idx) => (
                    <tr key={`corr-${idx}`} className="bg-slate-50/60">
                      <td className="py-1.5 px-3 font-semibold text-slate-900">Attendance Correction Request</td>
                      <td className="py-1.5 px-3 text-slate-800">
                        {corr.faculty_name} · {corr.subject_name || 'Conducted Slot'}
                      </td>
                      <td className="py-1.5 px-3 text-center font-mono font-bold text-slate-900">1 Req</td>
                      <td className="py-1.5 px-3 text-slate-900 font-semibold">Awaiting HOD Review</td>
                      <td className="py-1.5 px-3 text-slate-700">Review justification and approve/reject in HOD queue</td>
                    </tr>
                  ))
                ) : (
                  <tr>
                    <td className="py-1.5 px-3 font-semibold text-slate-900">Attendance Duty Corrections</td>
                    <td className="py-1.5 px-3 text-slate-800">Faculty rectification requests beyond 24h correction window</td>
                    <td className="py-1.5 px-3 text-center font-mono font-bold text-slate-900">{pendingCorrections} Req</td>
                    <td className="py-1.5 px-3 text-slate-900 font-semibold">Awaiting HOD Review</td>
                    <td className="py-1.5 px-3 text-slate-700">Authorize or reject corrections with permanent audit logging</td>
                  </tr>
                )
              ) : null}

              {pendingTtRequests > 0 && (
                <tr>
                  <td className="py-1.5 px-3 font-semibold text-slate-900">Timetable Change Requests</td>
                  <td className="py-1.5 px-3 text-slate-800">Faculty schedule reallocation and room switch requests</td>
                  <td className="py-1.5 px-3 text-center font-mono font-bold text-slate-900">{pendingTtRequests} Req</td>
                  <td className="py-1.5 px-3 text-slate-900 font-semibold">Pending Approval</td>
                  <td className="py-1.5 px-3 text-slate-700">Audit room and faculty availability before approving swap</td>
                </tr>
              )}

              {incompleteSessions === 0 && pendingCorrections === 0 && pendingTtRequests === 0 && (
                <tr>
                  <td colSpan={5} className="py-3 px-3 text-center text-emerald-800 font-medium">
                    No pending statutory action items identified. All conducted lecture sessions are finalized with complete attendance logs.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </section>


        {/* =====================================================================
            SECTION E — STATUTORY METHODOLOGY & NOTES
            ===================================================================== */}
        <section className="report-section mb-7 bg-slate-50 border border-slate-300 rounded p-3.5 text-[11px] leading-relaxed">
          <h4 className="text-[11px] font-bold uppercase tracking-wider text-slate-900 mb-1.5 border-b border-slate-200 pb-1">
            Section E — Statutory Attendance Calculation Methodology & Governance Notes
          </h4>
          <ol className="list-decimal pl-4 space-y-1 text-slate-700 text-[10.5px]">
            <li>
              <strong>Attendance Percentage Formula:</strong> For every enrolled student, Attendance % is calculated as{' '}
              <code className="font-mono text-[10px] bg-white px-1 border border-slate-300 rounded">(Total Attended Sessions / Total Conducted Sessions) × 100</code>.
              Laboratory batches are isolated strictly to students assigned to that specific batch in accordance with statutory rule <strong>RULE-ATT-003</strong>.
            </li>
            <li>
              <strong>Statutory Threshold Standard (RULE-ATT-001):</strong> Government of Maharashtra and college regulations require students to maintain a minimum aggregate attendance of <strong>{targetThreshold.toFixed(1)}%</strong> in each course. Students with attendance strictly below this threshold are flagged for statutory review and potential term-end exam detainment.
            </li>
            <li>
              <strong>Division Transfer Mark Continuity (RULE-ATT-002):</strong> When a student transfers between divisions within an academic term, historical marks from prior divisions are preserved via unified database query to ensure continuity.
            </li>
            <li>
              <strong>Audit Immutability &amp; Data Authenticity:</strong> This report is compiled from authoritative database records in the College Attendance Management System. Every attendance change, faculty correction, and HOD decision is permanently timestamped with cryptographic SHA-256 audit log tracking.
            </li>
          </ol>
        </section>


        {/* =====================================================================
            OFFICIAL SIGNATURES & ENDORSEMENT BLOCK
            ===================================================================== */}
        <div className="signatures-block pt-4 border-t-2 border-slate-800 mt-8 mb-6">
          <div className="grid grid-cols-3 gap-6 text-center text-xs">
            <div>
              <div className="h-12 border-b border-dashed border-slate-400 mb-1 flex items-end justify-center pb-1">
                <span className="text-[10px] text-slate-400 italic">Signature &amp; Stamp</span>
              </div>
              <p className="font-bold text-slate-900">Prepared &amp; Audited By</p>
              <p className="text-[11px] text-slate-600">AMS Department Coordinator</p>
              <p className="text-[10px] text-slate-500 mt-0.5">Date: {new Date().toLocaleDateString('en-IN')}</p>
            </div>

            <div>
              <div className="h-12 border-b border-dashed border-slate-400 mb-1 flex items-end justify-center pb-1">
                <span className="text-[10px] text-slate-400 italic">Signature &amp; Stamp</span>
              </div>
              <p className="font-bold text-slate-900">Verified &amp; Approved By</p>
              <p className="text-[11px] text-slate-600">Head of Department ({deptCode})</p>
              <p className="text-[10px] text-slate-500 mt-0.5">{institutionName}</p>
            </div>

            <div>
              <div className="h-12 border-b border-dashed border-slate-400 mb-1 flex items-end justify-center pb-1">
                <span className="text-[10px] text-slate-400 italic">Signature &amp; Stamp</span>
              </div>
              <p className="font-bold text-slate-900">Countersigned By</p>
              <p className="text-[11px] text-slate-600">Dean (Academics) / Principal</p>
              <p className="text-[10px] text-slate-500 mt-0.5">{institutionName}</p>
            </div>
          </div>
        </div>


        {/* =====================================================================
            FOOTER: RUNNING INSTITUTIONAL AUDIT FOOTER
            ===================================================================== */}
        <footer className="pt-3 border-t border-slate-300 text-[10px] text-slate-500 flex flex-col sm:flex-row items-center justify-between gap-1">
          <div>
            <span className="font-semibold text-slate-700">{institutionName}</span> · {deptName}
          </div>
          <div>
            College Attendance Management System (AMS) · Statutory Report
          </div>
          <div className="font-mono">
            Page 1 of 1 (Summary)
          </div>
        </footer>

      </div>
    </div>
  );
};

export default DepartmentAttendanceSummaryReport;
