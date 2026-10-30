import { useEffect, useState, useMemo } from 'react';
import { useNavigate, useLocation } from 'react-router-dom';
import {
  Users,
  TrendingUp,
  AlertTriangle,
  CalendarDays,
  FileText,
  ArrowRight,
  RefreshCw,
  CheckCircle2,
  Activity,
  BarChart3,
  LineChart,
  Layers,
  ChevronDown,
  ChevronUp,
  Filter,
  FileDown,
  FileSpreadsheet,
  FileType,
  Download,
  X,
  RotateCcw,
  BookOpen,
  Building2,
  Calendar,
  Check,
  Clock
} from 'lucide-react';
import { reportsApi, ExecutiveAnalyticsResponse } from '../../lib/api';
import { useDocumentTitle } from '../../lib/useDocumentTitle';
import { Button, Banner } from '../../components/ui';
import { cn } from '../../lib/format';
import { useInstitution } from '../../context/InstitutionContext';

export default function PrincipalDashboard() {
  useDocumentTitle('Principal Executive Dashboard');
  const navigate = useNavigate();
  const location = useLocation();

  const navTo = (path: string) => {
    navigate(path, { state: { from: `${location.pathname}${location.search}`, fromTitle: 'Executive Dashboard' } });
  };
  const { statutoryAttendanceThreshold } = useInstitution();
  const threshold = statutoryAttendanceThreshold;

  // Primary Institutional Summary State
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [data, setData] = useState<{
    metrics: {
      total_students: number;
      overall_attendance_percentage: number;
      total_defaulters: number;
      total_departments: number;
      total_faculty: number;
      sessions_today: number;
      conducted_today: number;
      pending_today: number;
      incomplete_past_sessions: number;
    };
    departments: Array<{
      id: number;
      name: string;
      code: string;
      total_students: number;
      average_attendance: number;
      defaulters_count: number;
      faculty_count: number;
      sessions_conducted: number;
    }>;
    defaulters: any[];
    recent_activity: any[];
  } | null>(null);

  // Optional Visualizations & Analytics State
  const [showVisualizations, setShowVisualizations] = useState(true);
  const [analyticsLoading, setAnalyticsLoading] = useState(false);
  const [analyticsError, setAnalyticsError] = useState<string | null>(null);
  const [analyticsData, setAnalyticsData] = useState<ExecutiveAnalyticsResponse | null>(null);

  // Dynamic Filters State
  const [selectedDept, setSelectedDept] = useState<string>('');
  const [selectedYear, setSelectedYear] = useState<string>('');
  const [selectedSemester, setSelectedSemester] = useState<string>('');
  const [selectedSubject, setSelectedSubject] = useState<string>('');
  const [chartType, setChartType] = useState<'bar' | 'line' | 'stacked'>('bar');

  // Export Modal State
  const [isExportModalOpen, setIsExportModalOpen] = useState(false);
  const [exportFormat, setExportFormat] = useState<'pdf' | 'csv' | 'docx'>('pdf');
  const [exportScope, setExportScope] = useState<'current_view' | 'institutional'>('current_view');
  const [isExporting, setIsExporting] = useState(false);
  const [exportError, setExportError] = useState<string | null>(null);
  const [exportSuccessMessage, setExportSuccessMessage] = useState<string | null>(null);
  const [includeVisualizations, setIncludeVisualizations] = useState(false);
  const [selectedCharts, setSelectedCharts] = useState<string[]>([
    'dept_comparison',
    'trends',
    'subject_comparison',
    'defaulter_dist',
  ]);

  const handleToggleOverallVisualizations = (checked: boolean) => {
    setIncludeVisualizations(checked);
    if (checked && selectedCharts.length === 0) {
      setSelectedCharts(['dept_comparison', 'trends', 'subject_comparison', 'defaulter_dist']);
    }
  };

  const handleToggleChart = (chartKey: string, checked: boolean) => {
    if (checked) {
      if (!selectedCharts.includes(chartKey)) {
        setSelectedCharts((prev) => [...prev, chartKey]);
      }
      setIncludeVisualizations(true);
    } else {
      const next = selectedCharts.filter((c) => c !== chartKey);
      setSelectedCharts(next);
      if (next.length === 0) {
        setIncludeVisualizations(false);
      }
    }
  };

  // Load Primary Summary
  const fetchSummary = async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await reportsApi.getInstitutionSummary();
      if (res.ok && res.data) {
        setData(res.data);
      } else {
        setError(res.error?.message || 'Failed to load institutional summary.');
      }
    } catch (e: any) {
      setError(e.message || 'Error communicating with attendance API.');
    } finally {
      setLoading(false);
    }
  };

  // Load Analytics Data based on active filters
  const fetchAnalytics = async () => {
    setAnalyticsLoading(true);
    setAnalyticsError(null);
    try {
      const params: Record<string, string | number> = {
        threshold: threshold,
      };
      if (selectedDept) params.department_id = selectedDept;
      if (selectedYear) params.academic_year_id = selectedYear;
      if (selectedSemester) params.semester_id = selectedSemester;
      if (selectedSubject) params.subject_id = selectedSubject;

      const res = await reportsApi.getExecutiveAnalytics(params);
      if (res.ok && res.data) {
        setAnalyticsData(res.data);
      } else {
        setAnalyticsError(res.error?.message || 'Failed to aggregate visualization data.');
      }
    } catch (e: any) {
      setAnalyticsError(e.message || 'Error communicating with analytics service.');
    } finally {
      setAnalyticsLoading(false);
    }
  };

  useEffect(() => {
    fetchSummary();
  }, []);

  useEffect(() => {
    fetchAnalytics();
  }, [selectedDept, selectedYear, selectedSemester, selectedSubject]);

  const handleResetFilters = () => {
    setSelectedDept('');
    setSelectedYear('');
    setSelectedSemester('');
    setSelectedSubject('');
  };

  const handleExportDownload = async () => {
    setIsExporting(true);
    setExportError(null);
    setExportSuccessMessage(null);
    try {
      const params: any = {
        format: exportFormat,
        scope: exportScope,
        threshold: threshold,
        include_visualizations: includeVisualizations,
        charts: includeVisualizations ? selectedCharts.join(',') : undefined,
      };

      if (exportScope === 'current_view') {
        if (selectedDept) params.department_id = selectedDept;
        if (selectedYear) params.academic_year_id = selectedYear;
        if (selectedSemester) params.semester_id = selectedSemester;
        if (selectedSubject) params.subject_id = selectedSubject;
      }

      await reportsApi.downloadExecutiveExport(params);
      setExportSuccessMessage(`Report exported successfully as ${exportFormat.toUpperCase()}.`);
      setTimeout(() => {
        setIsExportModalOpen(false);
        setExportSuccessMessage(null);
      }, 1500);
    } catch (e: any) {
      setExportError(e.message || `Failed to export ${exportFormat.toUpperCase()} report.`);
    } finally {
      setIsExporting(false);
    }
  };

  // Filtered Subjects based on selected Department
  const filteredSubjects = useMemo(() => {
    if (!analyticsData?.filters_available?.subjects) return [];
    if (!selectedDept) return analyticsData.filters_available.subjects;
    const deptIdNum = Number(selectedDept);
    return analyticsData.filters_available.subjects.filter(s => s.department_id === deptIdNum);
  }, [analyticsData?.filters_available?.subjects, selectedDept]);

  if (loading) {
    return (
      <div className="flex min-h-[50vh] items-center justify-center">
        <div className="flex flex-col items-center gap-3">
          <div className="h-8 w-8 animate-spin rounded-full border-4 border-blue-600 border-t-transparent" />
          <span className="text-sm font-medium text-slate-500">Aggregating institutional performance metrics...</span>
        </div>
      </div>
    );
  }

  const m = data?.metrics || {
    total_students: 0,
    overall_attendance_percentage: 100,
    total_defaulters: 0,
    total_departments: 0,
    total_faculty: 0,
    sessions_today: 0,
    conducted_today: 0,
    pending_today: 0,
    incomplete_past_sessions: 0,
  };

  const hasActiveFilters = Boolean(selectedDept || selectedYear || selectedSemester || selectedSubject);

  return (
    <div className="space-y-6 max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-6">
      {/* Executive Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 pb-4 border-b border-slate-200">
        <div>
          <h1 className="text-2xl font-bold text-slate-900 tracking-tight">Institutional Executive Oversight</h1>
          <p className="text-sm text-slate-500 mt-1">
            Government College of Engineering, Kolhapur · Academic Performance &amp; Statutory Compliance Ledger
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Button variant="secondary" onClick={() => { fetchSummary(); fetchAnalytics(); }} className="flex items-center gap-2 text-xs">
            <RefreshCw className="h-3.5 w-3.5" />
            Refresh Metrics
          </Button>
          <Button
            variant="secondary"
            onClick={() => setIsExportModalOpen(true)}
            className="flex items-center gap-2 text-xs font-semibold text-blue-700 bg-blue-50 hover:bg-blue-100 border border-blue-200"
          >
            <FileDown className="h-4 w-4 text-blue-600" />
            Export Reports
          </Button>
          <Button variant="primary" onClick={() => navTo('/principal/reports')} className="flex items-center gap-2 text-xs">
            <FileText className="h-3.5 w-3.5" />
            Statutory Reports
          </Button>
        </div>
      </div>

      {error && (
        <Banner tone="red">
          {error}
        </Banner>
      )}

      {/* Primary KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        {/* Overall Attendance */}
        <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs transition hover:shadow-md">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-slate-500 uppercase tracking-wider">Institution Average</span>
            <div className={cn(
              "flex h-9 w-9 items-center justify-center rounded-lg",
              m.overall_attendance_percentage >= threshold ? "bg-emerald-50 text-emerald-600" : "bg-rose-50 text-rose-600"
            )}>
              <TrendingUp className="h-5 w-5" />
            </div>
          </div>
          <div className="mt-3 flex items-baseline gap-2">
            <span className={cn(
              "text-3xl font-extrabold tracking-tight",
              m.overall_attendance_percentage >= threshold ? "text-emerald-700" : "text-rose-700"
            )}>
              {m.overall_attendance_percentage}%
            </span>
            <span className="text-xs text-slate-400">Statutory min {threshold.toFixed(1)}%</span>
          </div>
          <div className="mt-2 w-full bg-slate-100 rounded-full h-1.5 overflow-hidden">
            <div
              className={cn("h-1.5 rounded-full", m.overall_attendance_percentage >= threshold ? "bg-emerald-500" : "bg-rose-500")}
              style={{ width: `${Math.min(100, m.overall_attendance_percentage)}%` }}
            />
          </div>
        </div>

        {/* Total Enrolled Students */}
        <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs transition hover:shadow-md">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-slate-500 uppercase tracking-wider">Total Active Students</span>
            <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-blue-50 text-blue-600">
              <Users className="h-5 w-5" />
            </div>
          </div>
          <div className="mt-3 flex items-baseline gap-2">
            <span className="text-3xl font-extrabold text-slate-900 tracking-tight">{m.total_students}</span>
            <span className="text-xs text-slate-500">across {m.total_departments} depts</span>
          </div>
          <div className="mt-2 text-xs text-slate-500">
            {m.total_faculty} teaching faculty deployed
          </div>
        </div>

        {/* Defaulter / At-Risk Count */}
        <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs transition hover:shadow-md cursor-pointer" onClick={() => navTo('/principal/defaulters')}>
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-slate-500 uppercase tracking-wider">Defaulters (&lt;{threshold.toFixed(0)}%)</span>
            <div className={cn(
              "flex h-9 w-9 items-center justify-center rounded-lg",
              m.total_defaulters > 0 ? "bg-amber-50 text-amber-600" : "bg-emerald-50 text-emerald-600"
            )}>
              <AlertTriangle className="h-5 w-5" />
            </div>
          </div>
          <div className="mt-3 flex items-baseline gap-2">
            <span className={cn(
              "text-3xl font-extrabold tracking-tight",
              m.total_defaulters > 0 ? "text-amber-700" : "text-emerald-700"
            )}>
              {m.total_defaulters}
            </span>
            <span className="text-xs text-slate-500">at-risk students</span>
          </div>
          <div className="mt-2 flex items-center justify-between text-xs text-blue-600 font-medium">
            <span>View Defaulter Roster</span>
            <ArrowRight className="h-3 w-3" />
          </div>
        </div>

        {/* Sessions Today & Compliance */}
        <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs transition hover:shadow-md">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-slate-500 uppercase tracking-wider">Today's Conduction</span>
            <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-indigo-50 text-indigo-600">
              <CalendarDays className="h-5 w-5" />
            </div>
          </div>
          <div className="mt-3 flex items-baseline gap-2">
            <span className="text-3xl font-extrabold text-slate-900 tracking-tight">
              {m.conducted_today} <span className="text-lg font-normal text-slate-400">/ {m.sessions_today}</span>
            </span>
            <span className="text-xs text-slate-500">conducted</span>
          </div>
          <div className="mt-2 text-xs text-slate-500">
            {m.incomplete_past_sessions > 0 ? (
              <span className="text-amber-600 font-medium">{m.incomplete_past_sessions} past sessions pending mark</span>
            ) : (
              <span className="text-emerald-600 font-medium">All historical sessions reconciled</span>
            )}
          </div>
        </div>
      </div>

      {/* ========================================================================= */}
      {/* 1. Optional Visualization & Institutional Analytics Section               */}
      {/* ========================================================================= */}
      <div className="rounded-xl border border-slate-200 bg-white shadow-xs overflow-hidden transition-all duration-300">
        {/* Collapsible Header */}
        <div
          onClick={() => setShowVisualizations(prev => !prev)}
          className="flex flex-col sm:flex-row sm:items-center sm:justify-between px-6 py-4 bg-gradient-to-r from-slate-50 to-indigo-50/30 border-b border-slate-200 cursor-pointer select-none hover:bg-slate-100/60 transition"
        >
          <div className="flex items-center gap-3">
            <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-indigo-100 text-indigo-700">
              <BarChart3 className="h-5 w-5" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h2 className="text-base font-bold text-slate-900">Visualizations &amp; Institutional Analytics</h2>
                <span className="px-2 py-0.5 rounded-full text-[10px] font-extrabold bg-indigo-100 text-indigo-800 border border-indigo-200">
                  6 Visualizations Available
                </span>
                {analyticsLoading && (
                  <span className="flex items-center gap-1 text-[11px] text-blue-600 font-medium animate-pulse">
                    <RefreshCw className="h-3 w-3 animate-spin" /> Aggregating...
                  </span>
                )}
              </div>
              <p className="text-xs text-slate-500 mt-0.5">
                Multi-dimensional academic cohort trends, cross-department comparisons, and statutory completion matrices
              </p>
            </div>
          </div>
          <div className="flex items-center gap-3 mt-3 sm:mt-0">
            <span className="text-xs font-semibold text-indigo-600">
              {showVisualizations ? 'Collapse Section' : 'Expand Visualizations'}
            </span>
            <div className="h-7 w-7 rounded-full bg-white border border-slate-200 flex items-center justify-center text-slate-600 shadow-2xs">
              {showVisualizations ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
            </div>
          </div>
        </div>

        {/* Collapsible Body */}
        {showVisualizations && (
          <div className="p-6 space-y-6">
            {/* Filter Panel */}
            <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-4 space-y-3">
              <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
                <div className="flex items-center gap-2 text-xs font-bold text-slate-700 uppercase tracking-wider">
                  <Filter className="h-3.5 w-3.5 text-indigo-600" />
                  Dynamic Executive Filters
                </div>
                <div className="flex items-center gap-2">
                  {/* Chart Type Toggle */}
                  <div className="flex items-center rounded-lg border border-slate-200 bg-white p-0.5 text-xs shadow-2xs">
                    <button
                      onClick={() => setChartType('bar')}
                      className={cn(
                        "flex items-center gap-1 px-2.5 py-1 rounded-md font-semibold transition",
                        chartType === 'bar' ? "bg-indigo-600 text-white" : "text-slate-600 hover:text-slate-900"
                      )}
                    >
                      <BarChart3 className="h-3 w-3" /> Bar
                    </button>
                    <button
                      onClick={() => setChartType('line')}
                      className={cn(
                        "flex items-center gap-1 px-2.5 py-1 rounded-md font-semibold transition",
                        chartType === 'line' ? "bg-indigo-600 text-white" : "text-slate-600 hover:text-slate-900"
                      )}
                    >
                      <LineChart className="h-3 w-3" /> Line Trend
                    </button>
                    <button
                      onClick={() => setChartType('stacked')}
                      className={cn(
                        "flex items-center gap-1 px-2.5 py-1 rounded-md font-semibold transition",
                        chartType === 'stacked' ? "bg-indigo-600 text-white" : "text-slate-600 hover:text-slate-900"
                      )}
                    >
                      <Layers className="h-3 w-3" /> Stacked
                    </button>
                  </div>

                  {hasActiveFilters && (
                    <Button
                      variant="secondary"
                      onClick={handleResetFilters}
                      className="flex items-center gap-1 text-[11px] h-7 px-2.5 text-slate-600 hover:text-slate-900"
                    >
                      <RotateCcw className="h-3 w-3" /> Reset
                    </Button>
                  )}
                </div>
              </div>

              {/* Filter Select Controls */}
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
                {/* Department Filter */}
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Department</label>
                  <select
                    value={selectedDept}
                    onChange={(e) => {
                      setSelectedDept(e.target.value);
                      setSelectedSubject(''); // reset subject when department changes
                    }}
                    className="w-full rounded-md border border-slate-300 bg-white py-1.5 px-2.5 text-xs text-slate-800 shadow-2xs focus:border-indigo-500 focus:ring-1 focus:ring-indigo-500"
                  >
                    <option value="">All Departments (Institutional)</option>
                    {analyticsData?.filters_available?.departments?.map((d) => (
                      <option key={d.id} value={d.id}>
                        {d.code} - {d.name}
                      </option>
                    ))}
                  </select>
                </div>

                {/* Academic Year Filter */}
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Academic Year</label>
                  <select
                    value={selectedYear}
                    onChange={(e) => setSelectedYear(e.target.value)}
                    className="w-full rounded-md border border-slate-300 bg-white py-1.5 px-2.5 text-xs text-slate-800 shadow-2xs focus:border-indigo-500 focus:ring-1 focus:ring-indigo-500"
                  >
                    <option value="">All Academic Years</option>
                    {analyticsData?.filters_available?.academic_years?.map((y) => (
                      <option key={y.id} value={y.id}>
                        {y.name} {y.is_current ? '(Current)' : ''}
                      </option>
                    ))}
                  </select>
                </div>

                {/* Semester Filter */}
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Semester</label>
                  <select
                    value={selectedSemester}
                    onChange={(e) => setSelectedSemester(e.target.value)}
                    className="w-full rounded-md border border-slate-300 bg-white py-1.5 px-2.5 text-xs text-slate-800 shadow-2xs focus:border-indigo-500 focus:ring-1 focus:ring-indigo-500"
                  >
                    <option value="">All Semesters</option>
                    {analyticsData?.filters_available?.semesters?.map((s) => (
                      <option key={s.id} value={s.id}>
                        Semester {s.number} ({s.term})
                      </option>
                    ))}
                  </select>
                </div>

                {/* Subject Filter */}
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Subject</label>
                  <select
                    value={selectedSubject}
                    onChange={(e) => setSelectedSubject(e.target.value)}
                    className="w-full rounded-md border border-slate-300 bg-white py-1.5 px-2.5 text-xs text-slate-800 shadow-2xs focus:border-indigo-500 focus:ring-1 focus:ring-indigo-500"
                  >
                    <option value="">All Subjects</option>
                    {filteredSubjects.map((sub) => (
                      <option key={sub.id} value={sub.id}>
                        {sub.code} - {sub.name}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              {/* Active Filter Tags */}
              {hasActiveFilters && (
                <div className="flex flex-wrap items-center gap-1.5 pt-1 text-[11px]">
                  <span className="font-semibold text-slate-500">Active Scope:</span>
                  {selectedDept && (
                    <span className="inline-flex items-center gap-1 rounded bg-indigo-50 px-2 py-0.5 font-medium text-indigo-700 border border-indigo-200">
                      Dept: {analyticsData?.filters_available?.departments?.find(d => String(d.id) === selectedDept)?.name || selectedDept}
                      <X className="h-3 w-3 cursor-pointer" onClick={() => setSelectedDept('')} />
                    </span>
                  )}
                  {selectedYear && (
                    <span className="inline-flex items-center gap-1 rounded bg-indigo-50 px-2 py-0.5 font-medium text-indigo-700 border border-indigo-200">
                      Year: {analyticsData?.filters_available?.academic_years?.find(y => String(y.id) === selectedYear)?.name || selectedYear}
                      <X className="h-3 w-3 cursor-pointer" onClick={() => setSelectedYear('')} />
                    </span>
                  )}
                  {selectedSemester && (
                    <span className="inline-flex items-center gap-1 rounded bg-indigo-50 px-2 py-0.5 font-medium text-indigo-700 border border-indigo-200">
                      Semester: {analyticsData?.filters_available?.semesters?.find(s => String(s.id) === selectedSemester)?.number ? `Sem ${analyticsData?.filters_available?.semesters?.find(s => String(s.id) === selectedSemester)?.number}` : selectedSemester}
                      <X className="h-3 w-3 cursor-pointer" onClick={() => setSelectedSemester('')} />
                    </span>
                  )}
                  {selectedSubject && (
                    <span className="inline-flex items-center gap-1 rounded bg-indigo-50 px-2 py-0.5 font-medium text-indigo-700 border border-indigo-200">
                      Subject: {filteredSubjects.find(s => String(s.id) === selectedSubject)?.code || selectedSubject}
                      <X className="h-3 w-3 cursor-pointer" onClick={() => setSelectedSubject('')} />
                    </span>
                  )}
                </div>
              )}
            </div>

            {analyticsError && (
              <Banner tone="red">{analyticsError}</Banner>
            )}

            {/* =================================================================== */}
            {/* 6 Visualizations Grid                                               */}
            {/* =================================================================== */}
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">

              {/* ----------------------------------------------------------------- */}
              {/* Viz A: Institutional Attendance Trend                             */}
              {/* ----------------------------------------------------------------- */}
              <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-2xs flex flex-col justify-between">
                <div>
                  <div className="flex items-center justify-between pb-3 border-b border-slate-100">
                    <div className="flex items-center gap-2">
                      <div className="flex h-7 w-7 items-center justify-center rounded-md bg-blue-50 text-blue-600">
                        <TrendingUp className="h-4 w-4" />
                      </div>
                      <div>
                        <h3 className="font-bold text-slate-900 text-sm">A. Institutional Attendance Trend</h3>
                        <p className="text-[11px] text-slate-500">Periodic progression and compliance over time</p>
                      </div>
                    </div>
                    <span className="text-[11px] font-mono font-semibold px-2 py-0.5 rounded bg-slate-100 text-slate-700">
                      Statutory Min: {threshold}%
                    </span>
                  </div>

                  <div className="mt-4">
                    {(!analyticsData?.visualizations?.attendance_trend || analyticsData.visualizations.attendance_trend.length === 0) ? (
                      <div className="py-12 text-center text-xs text-slate-400">
                        No periodic lecture sessions found for active filters.
                      </div>
                    ) : (
                      <div className="space-y-3">
                        {analyticsData.visualizations.attendance_trend.map((t) => {
                          const isCompliant = t.attendance_pct >= threshold;
                          return (
                            <div key={t.period} className="space-y-1">
                              <div className="flex items-center justify-between text-xs">
                                <span className="font-semibold text-slate-800">{t.label}</span>
                                <div className="flex items-center gap-3">
                                  <span className="text-slate-500 text-[11px]">{t.conducted_sessions} sessions</span>
                                  <span className={cn(
                                    "font-bold px-1.5 py-0.5 rounded text-[11px]",
                                    isCompliant ? "bg-emerald-50 text-emerald-700" : "bg-rose-50 text-rose-700 font-extrabold"
                                  )}>
                                    {t.attendance_pct}%
                                  </span>
                                </div>
                              </div>
                              <div className="w-full bg-slate-100 rounded-full h-2.5 overflow-hidden relative">
                                <div
                                  className={cn(
                                    "h-2.5 rounded-full transition-all duration-500",
                                    isCompliant ? "bg-emerald-500" : "bg-rose-500"
                                  )}
                                  style={{ width: `${Math.min(100, t.attendance_pct)}%` }}
                                />
                                {/* Statutory 75% tick mark */}
                                <div
                                  className="absolute top-0 bottom-0 w-0.5 bg-slate-700/40 z-10"
                                  style={{ left: `${threshold}%` }}
                                  title={`Statutory Requirement: ${threshold}%`}
                                />
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                </div>

                <div className="mt-4 pt-3 border-t border-slate-100 flex items-center justify-between text-[11px] text-slate-500">
                  <span className="flex items-center gap-1">
                    <span className="inline-block w-2.5 h-2.5 rounded-full bg-emerald-500" /> Compliant (&ge;{threshold}%)
                  </span>
                  <span className="flex items-center gap-1">
                    <span className="inline-block w-2.5 h-2.5 rounded-full bg-rose-500" /> Deficient (&lt;{threshold}%)
                  </span>
                  <span className="text-slate-400">Vertical line marks {threshold}%</span>
                </div>
              </div>

              {/* ----------------------------------------------------------------- */}
              {/* Viz B: Cross-Department Comparison                                */}
              {/* ----------------------------------------------------------------- */}
              <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-2xs flex flex-col justify-between">
                <div>
                  <div className="flex items-center justify-between pb-3 border-b border-slate-100">
                    <div className="flex items-center gap-2">
                      <div className="flex h-7 w-7 items-center justify-center rounded-md bg-indigo-50 text-indigo-600">
                        <Building2 className="h-4 w-4" />
                      </div>
                      <div>
                        <h3 className="font-bold text-slate-900 text-sm">B. Department Comparison Matrix</h3>
                        <p className="text-[11px] text-slate-500">Averages, student enrollment &amp; conducted sessions</p>
                      </div>
                    </div>
                    <span className="text-[11px] font-semibold text-slate-500">
                      {analyticsData?.visualizations?.department_comparison?.length || 0} Departments
                    </span>
                  </div>

                  <div className="mt-4">
                    {(!analyticsData?.visualizations?.department_comparison || analyticsData.visualizations.department_comparison.length === 0) ? (
                      <div className="py-12 text-center text-xs text-slate-400">
                        No departmental records matching criteria.
                      </div>
                    ) : (
                      <div className="space-y-3">
                        {analyticsData.visualizations.department_comparison.map((dept) => {
                          const isCompliant = dept.average_attendance >= threshold;
                          return (
                            <div key={dept.id} className="space-y-1">
                              <div className="flex items-center justify-between text-xs">
                                <div className="flex items-center gap-1.5">
                                  <span className="px-1.5 py-0.5 rounded font-mono font-bold text-[10px] bg-slate-200 text-slate-700">
                                    {dept.code}
                                  </span>
                                  <span className="font-medium text-slate-800 line-clamp-1">{dept.name}</span>
                                </div>
                                <div className="flex items-center gap-2">
                                  <span className="text-[11px] text-slate-400">{dept.student_count} students</span>
                                  <span className={cn(
                                    "font-bold px-1.5 py-0.5 rounded text-[11px]",
                                    isCompliant ? "bg-emerald-50 text-emerald-700" : "bg-rose-50 text-rose-700"
                                  )}>
                                    {dept.average_attendance}%
                                  </span>
                                </div>
                              </div>
                              <div className="w-full bg-slate-100 rounded-full h-2 overflow-hidden">
                                <div
                                  className={cn(
                                    "h-2 rounded-full",
                                    isCompliant ? "bg-indigo-600" : "bg-rose-500"
                                  )}
                                  style={{ width: `${Math.min(100, dept.average_attendance)}%` }}
                                />
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                </div>

                <div className="mt-4 pt-3 border-t border-slate-100 flex items-center justify-between text-[11px] text-slate-500">
                  <span>Ordered alphabetically by department</span>
                  <span className="font-mono text-slate-400">Total Enrolled: {analyticsData?.metrics?.total_students || 0}</span>
                </div>
              </div>

              {/* ----------------------------------------------------------------- */}
              {/* Viz C: Subject-Wise Performance Comparison                        */}
              {/* ----------------------------------------------------------------- */}
              <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-2xs flex flex-col justify-between">
                <div>
                  <div className="flex items-center justify-between pb-3 border-b border-slate-100">
                    <div className="flex items-center gap-2">
                      <div className="flex h-7 w-7 items-center justify-center rounded-md bg-emerald-50 text-emerald-600">
                        <BookOpen className="h-4 w-4" />
                      </div>
                      <div>
                        <h3 className="font-bold text-slate-900 text-sm">C. Subject-Wise Performance</h3>
                        <p className="text-[11px] text-slate-500">Ranked attendance, sessions conducted, and assigned faculty</p>
                      </div>
                    </div>
                    <span className="text-[11px] font-semibold text-slate-500">
                      {analyticsData?.visualizations?.subject_comparison?.length || 0} Subjects
                    </span>
                  </div>

                  <div className="mt-3 max-h-64 overflow-y-auto pr-1 space-y-2.5">
                    {(!analyticsData?.visualizations?.subject_comparison || analyticsData.visualizations.subject_comparison.length === 0) ? (
                      <div className="py-12 text-center text-xs text-slate-400">
                        No subject session records available for selected scope.
                      </div>
                    ) : (
                      analyticsData.visualizations.subject_comparison.map((sub) => {
                        const isCompliant = sub.average_attendance >= threshold;
                        return (
                          <div key={sub.id} className="p-2.5 rounded-lg border border-slate-100 bg-slate-50/50 hover:bg-slate-50 transition">
                            <div className="flex items-center justify-between text-xs">
                              <div>
                                <div className="flex items-center gap-1.5">
                                  <span className="font-mono font-bold text-[10px] text-slate-500">{sub.code}</span>
                                  <span className="font-bold text-slate-900">{sub.name}</span>
                                </div>
                                <div className="text-[10px] text-slate-500 mt-0.5">
                                  Dept: <span className="font-medium text-slate-700">{sub.department_code}</span> · Faculty: {sub.faculty_name}
                                </div>
                              </div>
                              <div className="text-right">
                                <div className={cn(
                                  "font-extrabold text-sm",
                                  isCompliant ? "text-emerald-700" : "text-rose-700"
                                )}>
                                  {sub.average_attendance}%
                                </div>
                                <div className="text-[10px] text-slate-400">{sub.sessions_conducted} sessions</div>
                              </div>
                            </div>
                            <div className="mt-1.5 w-full bg-slate-200 rounded-full h-1.5 overflow-hidden">
                              <div
                                className={cn("h-1.5 rounded-full", isCompliant ? "bg-emerald-500" : "bg-rose-500")}
                                style={{ width: `${Math.min(100, sub.average_attendance)}%` }}
                              />
                            </div>
                          </div>
                        );
                      })
                    )}
                  </div>
                </div>

                <div className="mt-4 pt-3 border-t border-slate-100 text-[11px] text-slate-500 flex items-center justify-between">
                  <span>Sorted by attendance percentage</span>
                  <span className="text-slate-400">Threshold: {threshold}%</span>
                </div>
              </div>

              {/* ----------------------------------------------------------------- */}
              {/* Viz D: At-Risk Defaulter Overview by Department                   */}
              {/* ----------------------------------------------------------------- */}
              <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-2xs flex flex-col justify-between">
                <div>
                  <div className="flex items-center justify-between pb-3 border-b border-slate-100">
                    <div className="flex items-center gap-2">
                      <div className="flex h-7 w-7 items-center justify-center rounded-md bg-amber-50 text-amber-600">
                        <AlertTriangle className="h-4 w-4" />
                      </div>
                      <div>
                        <h3 className="font-bold text-slate-900 text-sm">D. At-Risk Defaulter Distribution</h3>
                        <p className="text-[11px] text-slate-500">Defaulter counts strictly below statutory {threshold}% threshold</p>
                      </div>
                    </div>
                    <span className="text-[11px] font-extrabold px-2 py-0.5 rounded bg-rose-50 text-rose-700 border border-rose-200">
                      Total: {analyticsData?.metrics?.total_defaulters || 0}
                    </span>
                  </div>

                  <div className="mt-4">
                    {(!analyticsData?.visualizations?.at_risk_overview || analyticsData.visualizations.at_risk_overview.length === 0) ? (
                      <div className="py-12 text-center text-xs text-slate-400">
                        No defaulter records found.
                      </div>
                    ) : (
                      <div className="space-y-3">
                        {analyticsData.visualizations.at_risk_overview.map((dept) => {
                          const hasDefaulters = dept.defaulters_count > 0;
                          return (
                            <div key={dept.department_id} className="space-y-1">
                              <div className="flex items-center justify-between text-xs">
                                <span className="font-semibold text-slate-800">{dept.department_name} ({dept.department_code})</span>
                                <div className="flex items-center gap-2">
                                  <span className={cn(
                                    "font-bold px-1.5 py-0.5 rounded text-[11px]",
                                    hasDefaulters ? "bg-rose-50 text-rose-700" : "bg-emerald-50 text-emerald-700"
                                  )}>
                                    {dept.defaulters_count} Defaulters ({dept.defaulter_rate}%)
                                  </span>
                                </div>
                              </div>
                              <div className="w-full bg-slate-100 rounded-full h-2 overflow-hidden">
                                <div
                                  className={cn("h-2 rounded-full", hasDefaulters ? "bg-amber-500" : "bg-emerald-500")}
                                  style={{ width: `${Math.min(100, dept.defaulter_rate)}%` }}
                                />
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                </div>

                <div className="mt-4 pt-3 border-t border-slate-100 flex items-center justify-between text-[11px]">
                  <span className="text-slate-500">Institutional Defaulter Rate: </span>
                  <span className="font-bold text-rose-700 font-mono">
                    {analyticsData?.metrics?.defaulter_rate || 0}% of active students
                  </span>
                </div>
              </div>

              {/* ----------------------------------------------------------------- */}
              {/* Viz E: Attendance Completion Status                               */}
              {/* ----------------------------------------------------------------- */}
              <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-2xs flex flex-col justify-between">
                <div>
                  <div className="flex items-center justify-between pb-3 border-b border-slate-100">
                    <div className="flex items-center gap-2">
                      <div className="flex h-7 w-7 items-center justify-center rounded-md bg-purple-50 text-purple-600">
                        <Clock className="h-4 w-4" />
                      </div>
                      <div>
                        <h3 className="font-bold text-slate-900 text-sm">E. Timetable Completion Status</h3>
                        <p className="text-[11px] text-slate-500">Conducted vs Scheduled vs Past Incomplete Sessions</p>
                      </div>
                    </div>
                    <span className="text-[11px] font-bold px-2 py-0.5 rounded bg-purple-50 text-purple-700 border border-purple-200">
                      {analyticsData?.visualizations?.attendance_completion?.completion_rate || 0}% Conduction Index
                    </span>
                  </div>

                  <div className="mt-4 space-y-4">
                    {/* Visual Segmented Progress Bar */}
                    <div className="space-y-1.5">
                      <div className="flex items-center justify-between text-xs text-slate-600">
                        <span>Conduction Progress</span>
                        <span className="font-bold font-mono">
                          {analyticsData?.visualizations?.attendance_completion?.conducted || 0} / {
                            (analyticsData?.visualizations?.attendance_completion?.conducted || 0) +
                            (analyticsData?.visualizations?.attendance_completion?.scheduled || 0) +
                            (analyticsData?.visualizations?.attendance_completion?.incomplete || 0)
                          } Slots
                        </span>
                      </div>
                      <div className="w-full bg-slate-100 rounded-full h-3 overflow-hidden flex">
                        <div
                          className="bg-emerald-500 h-3 transition-all"
                          style={{
                            width: `${(analyticsData?.visualizations?.attendance_completion?.conducted || 0) > 0 ? 60 : 0}%`
                          }}
                          title="Conducted"
                        />
                        <div
                          className="bg-amber-500 h-3 transition-all"
                          style={{
                            width: `${(analyticsData?.visualizations?.attendance_completion?.incomplete || 0) > 0 ? 15 : 0}%`
                          }}
                          title="Incomplete Past"
                        />
                        <div
                          className="bg-blue-300 h-3 transition-all"
                          style={{
                            width: `${(analyticsData?.visualizations?.attendance_completion?.scheduled || 0) > 0 ? 25 : 0}%`
                          }}
                          title="Scheduled Future"
                        />
                      </div>
                    </div>

                    {/* Metric Cards Breakdown */}
                    <div className="grid grid-cols-3 gap-3 text-center text-xs">
                      <div className="rounded-lg border border-emerald-200 bg-emerald-50/50 p-2.5">
                        <div className="text-xl font-extrabold text-emerald-700">{analyticsData?.visualizations?.attendance_completion?.conducted || 0}</div>
                        <div className="text-[10px] font-semibold text-emerald-800 uppercase mt-0.5">Conducted</div>
                      </div>
                      <div className="rounded-lg border border-amber-200 bg-amber-50/50 p-2.5">
                        <div className="text-xl font-extrabold text-amber-700">{analyticsData?.visualizations?.attendance_completion?.incomplete || 0}</div>
                        <div className="text-[10px] font-semibold text-amber-800 uppercase mt-0.5">Past Incomplete</div>
                      </div>
                      <div className="rounded-lg border border-blue-200 bg-blue-50/50 p-2.5">
                        <div className="text-xl font-extrabold text-blue-700">{analyticsData?.visualizations?.attendance_completion?.scheduled || 0}</div>
                        <div className="text-[10px] font-semibold text-blue-800 uppercase mt-0.5">Scheduled</div>
                      </div>
                    </div>
                  </div>
                </div>

                <div className="mt-4 pt-3 border-t border-slate-100 flex items-center justify-between text-[11px] text-slate-500">
                  <span>Enforces daily reconciliation protocol</span>
                  {Number(analyticsData?.visualizations?.attendance_completion?.incomplete || 0) > 0 ? (
                    <span className="font-semibold text-amber-600">Requires faculty reminders</span>
                  ) : (
                    <span className="font-semibold text-emerald-600">All historical sessions logged</span>
                  )}
                </div>
              </div>

              {/* ----------------------------------------------------------------- */}
              {/* Viz F: Multi-Year Cohort Comparison                               */}
              {/* ----------------------------------------------------------------- */}
              <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-2xs flex flex-col justify-between">
                <div>
                  <div className="flex items-center justify-between pb-3 border-b border-slate-100">
                    <div className="flex items-center gap-2">
                      <div className="flex h-7 w-7 items-center justify-center rounded-md bg-teal-50 text-teal-600">
                        <Calendar className="h-4 w-4" />
                      </div>
                      <div>
                        <h3 className="font-bold text-slate-900 text-sm">F. Multi-Year Academic Cohorts</h3>
                        <p className="text-[11px] text-slate-500">Historical comparison across institutional academic cycles</p>
                      </div>
                    </div>
                    <span className="text-[11px] font-semibold text-slate-500">
                      {analyticsData?.visualizations?.multi_year_analysis?.length || 0} Academic Cycles
                    </span>
                  </div>

                  <div className="mt-4">
                    {(!analyticsData?.visualizations?.multi_year_analysis || analyticsData.visualizations.multi_year_analysis.length === 0) ? (
                      <div className="py-12 text-center text-xs text-slate-400">
                        No multi-year academic records found.
                      </div>
                    ) : (
                      <div className="space-y-3">
                        {analyticsData.visualizations.multi_year_analysis.map((yr) => {
                          const isCompliant = yr.average_attendance >= threshold;
                          return (
                            <div key={yr.academic_year} className="p-3 rounded-lg border border-slate-200 bg-slate-50/50 space-y-1.5">
                              <div className="flex items-center justify-between text-xs">
                                <div className="flex items-center gap-1.5">
                                  <span className="font-bold text-slate-900">{yr.academic_year}</span>
                                </div>
                                <div className="flex items-center gap-2">
                                  <span className="text-[11px] text-slate-500">{yr.sessions_count} sessions</span>
                                  <span className={cn(
                                    "font-bold px-1.5 py-0.5 rounded text-[11px]",
                                    isCompliant ? "bg-emerald-50 text-emerald-700" : "bg-rose-50 text-rose-700"
                                  )}>
                                    {yr.average_attendance}%
                                  </span>
                                </div>
                              </div>
                              <div className="w-full bg-slate-200 rounded-full h-2 overflow-hidden">
                                <div
                                  className={cn("h-2 rounded-full", isCompliant ? "bg-teal-600" : "bg-rose-500")}
                                  style={{ width: `${Math.min(100, yr.average_attendance)}%` }}
                                />
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                </div>

                <div className="mt-4 pt-3 border-t border-slate-100 text-[11px] text-slate-500 flex items-center justify-between">
                  <span>Authoritative multi-cohort comparison</span>
                  <span className="font-mono text-slate-400">Institutional Database</span>
                </div>
              </div>

            </div>
          </div>
        )}
      </div>

      {/* ========================================================================= */}
      {/* 2. Departmental Comparative Performance Matrix (Existing)                 */}
      {/* ========================================================================= */}
      <div className="rounded-xl border border-slate-200 bg-white shadow-xs overflow-hidden">
        <div className="flex items-center justify-between px-6 py-4 border-b border-slate-100 bg-slate-50/60">
          <div>
            <h2 className="text-base font-bold text-slate-900">Departmental Comparative Attendance Matrix</h2>
            <p className="text-xs text-slate-500 mt-0.5">Statutory {threshold.toFixed(0)}% threshold compliance breakdown across academic disciplines</p>
          </div>
          <Button variant="secondary" onClick={() => navTo('/principal/overview')} className="text-xs">
            Deep-Dive Matrix
          </Button>
        </div>

        <div className="p-6">
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
            {data?.departments?.map((dept) => {
              const isCompliant = dept.average_attendance >= threshold;
              return (
                <div key={dept.id} className="rounded-xl border border-slate-200 bg-slate-50/50 p-4 hover:border-blue-300 transition">
                  <div className="flex items-start justify-between">
                    <div>
                      <span className="inline-block px-2 py-0.5 rounded text-[11px] font-bold bg-slate-200 text-slate-700">
                        {dept.code}
                      </span>
                      <h3 className="font-bold text-slate-900 text-sm mt-1.5 line-clamp-1">{dept.name}</h3>
                    </div>
                    <span className={cn(
                      "px-2 py-0.5 rounded-full text-[10px] font-bold",
                      isCompliant ? "bg-emerald-100 text-emerald-800" : "bg-rose-100 text-rose-800"
                    )}>
                      {isCompliant ? "Compliant" : "Deficient"}
                    </span>
                  </div>

                  <div className="mt-4 flex items-baseline justify-between">
                    <span className="text-xs text-slate-500">Avg Attendance</span>
                    <span className={cn(
                      "text-xl font-extrabold",
                      isCompliant ? "text-emerald-700" : "text-rose-700"
                    )}>
                      {dept.average_attendance}%
                    </span>
                  </div>

                  <div className="mt-1.5 w-full bg-slate-200 rounded-full h-1.5 overflow-hidden">
                    <div
                      className={cn("h-1.5 rounded-full", isCompliant ? "bg-emerald-500" : "bg-rose-500")}
                      style={{ width: `${Math.min(100, dept.average_attendance)}%` }}
                    />
                  </div>

                  <div className="mt-4 pt-3 border-t border-slate-200 grid grid-cols-3 gap-2 text-center text-xs">
                    <div>
                      <div className="font-bold text-slate-800">{dept.total_students}</div>
                      <div className="text-[10px] text-slate-500">Students</div>
                    </div>
                    <div>
                      <div className={cn("font-bold", dept.defaulters_count > 0 ? "text-rose-600" : "text-slate-800")}>
                        {dept.defaulters_count}
                      </div>
                      <div className="text-[10px] text-slate-500">&lt;{threshold.toFixed(0)}% Risk</div>
                    </div>
                    <div>
                      <div className="font-bold text-slate-800">{dept.sessions_conducted}</div>
                      <div className="text-[10px] text-slate-500">Sessions</div>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </div>

      {/* ========================================================================= */}
      {/* 3. Two-Column Lower Grid: Defaulters Roster & Audit Ledger                 */}
      {/* ========================================================================= */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Top At-Risk Students Preview */}
        <div className="rounded-xl border border-slate-200 bg-white shadow-xs overflow-hidden flex flex-col">
          <div className="flex items-center justify-between px-6 py-4 border-b border-slate-100 bg-slate-50/60">
            <div className="flex items-center gap-2">
              <AlertTriangle className="h-4 w-4 text-amber-600" />
              <h2 className="text-base font-bold text-slate-900">Institutional At-Risk Defaulters (&lt;{threshold.toFixed(0)}%)</h2>
            </div>
            <Button variant="secondary" onClick={() => navTo('/principal/defaulters')} className="text-xs">
              View All ({data?.defaulters?.length || 0})
            </Button>
          </div>

          <div className="p-4 flex-1 overflow-x-auto">
            {(!data?.defaulters || data.defaulters.length === 0) ? (
              <div className="flex flex-col items-center justify-center p-8 text-center text-slate-500">
                <CheckCircle2 className="h-8 w-8 text-emerald-500 mb-2" />
                <p className="text-sm font-medium">All enrolled students meet the statutory {threshold.toFixed(0)}% attendance threshold!</p>
              </div>
            ) : (
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-slate-100 text-slate-500 font-semibold uppercase tracking-wider">
                    <th className="pb-2">Roll &amp; Name</th>
                    <th className="pb-2">Dept / Div</th>
                    <th className="pb-2 text-right">Attended / Total</th>
                    <th className="pb-2 text-right">Percentage</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {data.defaulters.slice(0, 5).map((s) => (
                    <tr key={s.student_id} className="hover:bg-slate-50">
                      <td className="py-2.5">
                        <div className="font-semibold text-slate-900">{s.full_name}</div>
                        <div className="text-[11px] text-slate-400 font-mono">{s.roll_number} · PRN: {s.prn.slice(-4)}</div>
                      </td>
                      <td className="py-2.5 text-slate-600">
                        <div>{s.department_code}</div>
                        <div className="text-[11px] text-slate-400">{s.division_name}</div>
                      </td>
                      <td className="py-2.5 text-right font-medium text-slate-700">
                        {s.total_attended} / {s.total_conducted}
                      </td>
                      <td className="py-2.5 text-right">
                        <span className="inline-block px-2 py-0.5 rounded-full font-bold bg-rose-50 text-rose-700 border border-rose-200">
                          {s.attendance_pct}%
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        </div>

        {/* Recent Institutional Activity & Compliance Ledger */}
        <div className="rounded-xl border border-slate-200 bg-white shadow-xs overflow-hidden flex flex-col">
          <div className="flex items-center justify-between px-6 py-4 border-b border-slate-100 bg-slate-50/60">
            <div className="flex items-center gap-2">
              <Activity className="h-4 w-4 text-blue-600" />
              <h2 className="text-base font-bold text-slate-900">Recent Institutional Governance Ledger</h2>
            </div>
            <Button variant="secondary" onClick={() => navTo('/principal/audit')} className="text-xs">
              Audit Vault
            </Button>
          </div>

          <div className="p-4 flex-1">
            <div className="space-y-3">
              {(!data?.recent_activity || data.recent_activity.length === 0) ? (
                <div className="p-6 text-center text-sm text-slate-500">No recent audit log entries recorded.</div>
              ) : (
                data.recent_activity.slice(0, 5).map((log) => (
                  <div key={log.id} className="flex items-start gap-3 p-2.5 rounded-lg border border-slate-100 hover:bg-slate-50 transition">
                    <div className="flex h-7 w-7 items-center justify-center rounded-full bg-slate-100 text-slate-600 text-xs font-bold mt-0.5">
                      {log.action_type.slice(0, 2)}
                    </div>
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-semibold text-slate-900 text-xs">{log.action_type} · {log.entity_name}</span>
                        <span className="text-[10px] text-slate-400">
                          {new Date(log.timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                        </span>
                      </div>
                      <p className="text-xs text-slate-600 mt-0.5 line-clamp-1">{log.reason || 'Routine compliance logging.'}</p>
                      <div className="text-[10px] text-slate-400 mt-1">
                        Actor: <span className="font-medium text-slate-700">{log.actor_name}</span> ({log.actor_role})
                      </div>
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      </div>

      {/* ========================================================================= */}
      {/* 4. Multi-Format Report Export Modal                                       */}
      {/* ========================================================================= */}
      {isExportModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-xs animate-in fade-in duration-200">
          <div className="relative w-full max-w-xl rounded-2xl bg-white shadow-2xl border border-slate-200 overflow-hidden">
            {/* Modal Header */}
            <div className="flex items-center justify-between px-6 py-4 border-b border-slate-100 bg-slate-50">
              <div className="flex items-center gap-2.5">
                <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-blue-100 text-blue-700 shadow-2xs">
                  <FileDown className="h-5 w-5" />
                </div>
                <div>
                  <h3 className="text-base font-bold text-slate-900">Export Institutional Attendance Report</h3>
                  <p className="text-xs text-slate-500">Multi-format statutory export directly from verified database records</p>
                </div>
              </div>
              <button
                onClick={() => setIsExportModalOpen(false)}
                className="h-8 w-8 rounded-full flex items-center justify-center text-slate-400 hover:text-slate-600 hover:bg-slate-200/60 transition"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            {/* Modal Body */}
            <div className="p-6 space-y-5">
              {exportError && (
                <Banner tone="red">{exportError}</Banner>
              )}
              {exportSuccessMessage && (
                <Banner tone="green">{exportSuccessMessage}</Banner>
              )}

              {/* Scope Selector */}
              <div>
                <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider mb-2">
                  1. Report Scope
                </label>
                <div className="grid grid-cols-2 gap-3 text-xs">
                  <div
                    onClick={() => setExportScope('current_view')}
                    className={cn(
                      "p-3 rounded-xl border-2 cursor-pointer transition select-none",
                      exportScope === 'current_view'
                        ? "border-blue-600 bg-blue-50/40 text-blue-900"
                        : "border-slate-200 hover:border-slate-300 bg-white text-slate-700"
                    )}
                  >
                    <div className="flex items-center justify-between font-bold mb-1">
                      <span>Current Filtered View</span>
                      {exportScope === 'current_view' && <Check className="h-4 w-4 text-blue-600" />}
                    </div>
                    <p className="text-[11px] text-slate-500 leading-relaxed">
                      Exports based on active dashboard filters (selected department, year, semester, or subject).
                    </p>
                  </div>

                  <div
                    onClick={() => setExportScope('institutional')}
                    className={cn(
                      "p-3 rounded-xl border-2 cursor-pointer transition select-none",
                      exportScope === 'institutional'
                        ? "border-blue-600 bg-blue-50/40 text-blue-900"
                        : "border-slate-200 hover:border-slate-300 bg-white text-slate-700"
                    )}
                  >
                    <div className="flex items-center justify-between font-bold mb-1">
                      <span>Full Institutional Report</span>
                      {exportScope === 'institutional' && <Check className="h-4 w-4 text-blue-600" />}
                    </div>
                    <p className="text-[11px] text-slate-500 leading-relaxed">
                      Comprehensive institution-wide statutory audit across all departments and academic programs.
                    </p>
                  </div>
                </div>
              </div>

              {/* Format Selector Cards */}
              <div>
                <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider mb-2">
                  2. Document Format
                </label>
                <div className="grid grid-cols-3 gap-3">
                  {/* PDF Card */}
                  <div
                    onClick={() => setExportFormat('pdf')}
                    className={cn(
                      "p-3.5 rounded-xl border-2 cursor-pointer text-center transition select-none flex flex-col items-center justify-center gap-1.5",
                      exportFormat === 'pdf'
                        ? "border-rose-500 bg-rose-50/40 text-rose-900"
                        : "border-slate-200 hover:border-slate-300 bg-white text-slate-700"
                    )}
                  >
                    <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-rose-100 text-rose-600">
                      <FileType className="h-5 w-5" />
                    </div>
                    <span className="font-bold text-xs">PDF Document</span>
                    <span className="text-[10px] text-slate-400">Print-ready A4 (.pdf)</span>
                  </div>

                  {/* CSV Card */}
                  <div
                    onClick={() => setExportFormat('csv')}
                    className={cn(
                      "p-3.5 rounded-xl border-2 cursor-pointer text-center transition select-none flex flex-col items-center justify-center gap-1.5",
                      exportFormat === 'csv'
                        ? "border-emerald-600 bg-emerald-50/40 text-emerald-900"
                        : "border-slate-200 hover:border-slate-300 bg-white text-slate-700"
                    )}
                  >
                    <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-emerald-100 text-emerald-700">
                      <FileSpreadsheet className="h-5 w-5" />
                    </div>
                    <span className="font-bold text-xs">Excel / CSV</span>
                    <span className="text-[10px] text-slate-400">Escaped formulas (.csv)</span>
                  </div>

                  {/* Word (DOCX) Card */}
                  <div
                    onClick={() => setExportFormat('docx')}
                    className={cn(
                      "p-3.5 rounded-xl border-2 cursor-pointer text-center transition select-none flex flex-col items-center justify-center gap-1.5",
                      exportFormat === 'docx'
                        ? "border-blue-600 bg-blue-50/40 text-blue-900"
                        : "border-slate-200 hover:border-slate-300 bg-white text-slate-700"
                    )}
                  >
                    <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-blue-100 text-blue-700">
                      <FileText className="h-5 w-5" />
                    </div>
                    <span className="font-bold text-xs">Word Document</span>
                    <span className="text-[10px] text-slate-400">Editable format (.docx)</span>
                  </div>
                </div>
              </div>

              {/* 3. Optional Report Contents & Visualizations */}
              <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3.5 space-y-3">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold uppercase tracking-wider text-slate-700">
                    3. Report Contents & Visualizations
                  </span>
                  <span className="text-[10px] uppercase font-semibold text-blue-700 bg-blue-50 px-1.5 py-0.5 rounded border border-blue-200">
                    Configurable
                  </span>
                </div>

                <label className="flex items-start gap-2.5 cursor-not-allowed opacity-90 select-none">
                  <input
                    type="checkbox"
                    checked={true}
                    disabled={true}
                    className="mt-0.5 h-4 w-4 rounded border-slate-300 text-blue-600 focus:ring-blue-500"
                  />
                  <div className="text-xs">
                    <span className="font-semibold text-slate-900 block">Attendance Tables & Statistical Summaries</span>
                    <span className="text-[11px] text-slate-500 block">Department rosters, conducted sessions, turnout %</span>
                  </div>
                </label>

                <hr className="border-slate-200" />

                <label className="flex items-start gap-2.5 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={includeVisualizations}
                    onChange={(e) => handleToggleOverallVisualizations(e.target.checked)}
                    className="mt-0.5 h-4 w-4 rounded border-slate-300 text-blue-600 focus:ring-blue-500"
                  />
                  <div className="text-xs">
                    <span className="font-semibold text-slate-900 block">Include Visualizations & Charts</span>
                    <span className="text-[11px] text-slate-500 block">Embed vector/image charts in PDF/Word and companion blocks in CSV</span>
                  </div>
                </label>

                {includeVisualizations && (
                  <div className="pl-6 space-y-2 border-l-2 border-blue-400 ml-2 pt-1 transition-all">
                    <label className="flex items-start gap-2 cursor-pointer select-none">
                      <input
                        type="checkbox"
                        checked={selectedCharts.includes('dept_comparison')}
                        onChange={(e) => handleToggleChart('dept_comparison', e.target.checked)}
                        className="mt-0.5 h-3.5 w-3.5 rounded border-slate-300 text-blue-600 focus:ring-blue-500"
                      />
                      <span className="text-xs text-slate-700">Department Comparison Matrix</span>
                    </label>

                    <label className="flex items-start gap-2 cursor-pointer select-none">
                      <input
                        type="checkbox"
                        checked={selectedCharts.includes('trends')}
                        onChange={(e) => handleToggleChart('trends', e.target.checked)}
                        className="mt-0.5 h-3.5 w-3.5 rounded border-slate-300 text-blue-600 focus:ring-blue-500"
                      />
                      <span className="text-xs text-slate-700">Periodic Attendance Trends</span>
                    </label>

                    <label className="flex items-start gap-2 cursor-pointer select-none">
                      <input
                        type="checkbox"
                        checked={selectedCharts.includes('subject_comparison')}
                        onChange={(e) => handleToggleChart('subject_comparison', e.target.checked)}
                        className="mt-0.5 h-3.5 w-3.5 rounded border-slate-300 text-blue-600 focus:ring-blue-500"
                      />
                      <span className="text-xs text-slate-700">Subject-wise Breakdown</span>
                    </label>

                    <label className="flex items-start gap-2 cursor-pointer select-none">
                      <input
                        type="checkbox"
                        checked={selectedCharts.includes('defaulter_dist')}
                        onChange={(e) => handleToggleChart('defaulter_dist', e.target.checked)}
                        className="mt-0.5 h-3.5 w-3.5 rounded border-slate-300 text-blue-600 focus:ring-blue-500"
                      />
                      <span className="text-xs text-slate-700">Defaulter & Cohort Distribution</span>
                    </label>
                  </div>
                )}
              </div>

              {/* Active Filter Preview Box */}
              <div className="rounded-lg border border-slate-200 bg-slate-50 p-3 text-xs space-y-1">
                <div className="font-semibold text-slate-700 flex items-center justify-between">
                  <span>Export Scope Summary:</span>
                  <span className="font-mono text-slate-500 font-normal">
                    {exportScope === 'institutional' ? 'Full Institution' : 'Active Filters Applied'}
                  </span>
                </div>
                {exportScope === 'current_view' ? (
                  <div className="text-[11px] text-slate-600 space-y-0.5 pt-1">
                    <div>Department: <span className="font-medium text-slate-900">{analyticsData?.filters_available?.departments?.find(d => String(d.id) === selectedDept)?.name || 'All Departments'}</span></div>
                    <div>Academic Year: <span className="font-medium text-slate-900">{analyticsData?.filters_available?.academic_years?.find(y => String(y.id) === selectedYear)?.name || 'All Years'}</span></div>
                    <div>Statutory Threshold: <span className="font-medium text-slate-900 font-mono">{threshold}%</span></div>
                  </div>
                ) : (
                  <p className="text-[11px] text-slate-500 pt-0.5">
                    Will compile all 7 academic departments, current active students, and timetable sessions with institutional signoff blocks.
                  </p>
                )}
              </div>
            </div>

            {/* Modal Actions */}
            <div className="flex items-center justify-end gap-3 px-6 py-4 border-t border-slate-100 bg-slate-50">
              <Button
                variant="secondary"
                onClick={() => setIsExportModalOpen(false)}
                disabled={isExporting}
                className="text-xs"
              >
                Cancel
              </Button>
              <Button
                variant="primary"
                onClick={handleExportDownload}
                disabled={isExporting}
                className="flex items-center gap-2 text-xs font-semibold"
              >
                {isExporting ? (
                  <>
                    <RefreshCw className="h-3.5 w-3.5 animate-spin" />
                    Generating Document...
                  </>
                ) : (
                  <>
                    <Download className="h-3.5 w-3.5" />
                    Download {exportFormat.toUpperCase()}
                  </>
                )}
              </Button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
