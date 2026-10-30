import { useState, useEffect, useCallback, useTransition, useMemo } from 'react';
import { Link, useLocation, useSearchParams } from 'react-router-dom';
import {
  attendanceApi,
  getCurrentUser,
  type AttendanceHistoryResponse,
  type AttendanceHistoryItem,
  type AvailableFilters,
} from '../../lib/api';
import { MobileHero, Page } from '../../components/Shell';
import { Card, Empty, RecordPill } from '../../components/ui';
import { cn, fmtDayShort } from '../../lib/format';
import { useDocumentTitle } from '../../lib/useDocumentTitle';
import { useInstitution } from '../../context/InstitutionContext';

type StatusFilter = 'all' | 'incomplete' | 'draft' | 'reviewed' | 'finalized';

const STATUS_FILTERS: { value: StatusFilter; label: string }[] = [
  { value: 'all', label: 'All Sessions' },
  { value: 'incomplete', label: 'Incomplete' },
  { value: 'draft', label: 'Draft' },
  { value: 'reviewed', label: 'Reviewed' },
  { value: 'finalized', label: 'Finalized' },
];

export default function History() {
  useDocumentTitle('Attendance History');
  const user = getCurrentUser();
  const { statutoryAttendanceThreshold } = useInstitution();
  const location = useLocation();
  const [params, setParams] = useSearchParams();

  // Scroll restoration when returning to History
  useEffect(() => {
    const st = location.state as { restoreScrollY?: number } | null;
    if (st?.restoreScrollY) {
      window.scrollTo({ top: st.restoreScrollY, behavior: 'instant' });
    }
  }, [location]);

  // Status Tab Filter
  const statusFilter = (
    STATUS_FILTERS.some((f) => f.value === params.get('filter'))
      ? params.get('filter')
      : 'all'
  ) as StatusFilter;

  const setStatusFilter = (f: StatusFilter) => {
    const next = new URLSearchParams(params);
    if (f === 'all') next.delete('filter');
    else next.set('filter', f);
    next.set('page', '1');
    setParams(next, { replace: true });
  };

  // Search State
  const initialSearch = params.get('search') || '';
  const [searchQuery, setSearchQuery] = useState(initialSearch);
  const [debouncedSearch, setDebouncedSearch] = useState(initialSearch);
  const [, startTransition] = useTransition();

  // Filter Toolbar States from URL
  const datePreset = params.get('date_preset') || 'all';
  const dateFrom = params.get('date_from') || '';
  const dateTo = params.get('date_to') || '';
  const selectedSubject = params.get('subject') || '';
  const selectedDivision = params.get('division') || '';
  const selectedYear = params.get('academic_year') || '';
  const selectedSemester = params.get('semester') || '';
  const selectedCompletion = params.get('completion') || 'all';
  const selectedSort = params.get('sort_by') || 'newest';

  // Collapsible "More filters" panel
  const [showMoreFilters, setShowMoreFilters] = useState(false);

  // Pagination
  const page = parseInt(params.get('page') || '1', 10);
  const setPage = (p: number) => {
    const next = new URLSearchParams(params);
    if (p <= 1) next.delete('page');
    else next.set('page', String(p));
    setParams(next, { replace: true });
  };

  const [historyData, setHistoryData] = useState<AttendanceHistoryResponse | null>(null);
  const [availableFilters, setAvailableFilters] = useState<AvailableFilters | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [apiError, setApiError] = useState<string | null>(null);

  // Sync external search param changes
  useEffect(() => {
    setSearchQuery(params.get('search') || '');
  }, [params]);

  // Debounce search query
  useEffect(() => {
    const timer = setTimeout(() => {
      startTransition(() => {
        const trimmed = searchQuery.trim();
        setDebouncedSearch(trimmed);
        const next = new URLSearchParams(params);
        if (trimmed) {
          if (next.get('search') !== trimmed) {
            next.set('search', trimmed);
            next.set('page', '1');
            setParams(next, { replace: true });
          }
        } else {
          if (next.has('search')) {
            next.delete('search');
            next.set('page', '1');
            setParams(next, { replace: true });
          }
        }
      });
    }, 300);
    return () => clearTimeout(timer);
  }, [searchQuery]);

  // Helper to update individual URL query params
  const updateParam = (key: string, value: string) => {
    const next = new URLSearchParams(params);
    if (!value || value === 'all' || (key === 'sort_by' && value === 'newest')) {
      next.delete(key);
    } else {
      next.set(key, value);
    }
    next.set('page', '1');
    setParams(next, { replace: true });
  };

  // Load history data from server
  const loadHistory = useCallback(async () => {
    setIsLoading(true);
    setApiError(null);
    try {
      const queryParams: Record<string, string | number> = {
        status: statusFilter,
        page,
        page_size: 20,
      };

      if (debouncedSearch) queryParams.search = debouncedSearch;
      if (datePreset && datePreset !== 'all') queryParams.date_preset = datePreset;
      if (dateFrom) queryParams.date_from = dateFrom;
      if (dateTo) queryParams.date_to = dateTo;
      if (selectedSubject) queryParams.subject = selectedSubject;
      if (selectedDivision) queryParams.division = selectedDivision;
      if (selectedYear) queryParams.academic_year = selectedYear;
      if (selectedSemester) queryParams.semester = selectedSemester;
      if (selectedCompletion && selectedCompletion !== 'all') queryParams.completion = selectedCompletion;
      if (selectedSort && selectedSort !== 'newest') queryParams.sort_by = selectedSort;

      const res = await attendanceApi.getHistory(queryParams);
      if (res.ok && res.data && res.data.success) {
        setHistoryData(res.data);
        if (res.data.available_filters) {
          setAvailableFilters(res.data.available_filters);
        }
      } else {
        setApiError(res.error?.message || 'Failed to fetch attendance history records from server.');
      }
    } catch (err: any) {
      setApiError(err?.message || 'Network error occurred while fetching attendance history.');
    } finally {
      setIsLoading(false);
    }
  }, [
    statusFilter,
    debouncedSearch,
    datePreset,
    dateFrom,
    dateTo,
    selectedSubject,
    selectedDivision,
    selectedYear,
    selectedSemester,
    selectedCompletion,
    selectedSort,
    page,
  ]);

  useEffect(() => {
    loadHistory();
  }, [loadHistory]);

  const stats = historyData?.stats;
  const sessions = historyData?.results || [];
  const pagination = historyData?.pagination;

  // Active filter count calculations
  const activeSecondaryCount = useMemo(() => {
    let count = 0;
    if (selectedYear) count++;
    if (selectedSemester) count++;
    if (selectedCompletion && selectedCompletion !== 'all') count++;
    if (selectedSort && selectedSort !== 'newest') count++;
    return count;
  }, [selectedYear, selectedSemester, selectedCompletion, selectedSort]);

  const totalActiveFiltersCount = useMemo(() => {
    let count = 0;
    if (debouncedSearch) count++;
    if (datePreset !== 'all' || dateFrom || dateTo) count++;
    if (selectedSubject) count++;
    if (selectedDivision) count++;
    if (statusFilter !== 'all') count++;
    return count + activeSecondaryCount;
  }, [
    debouncedSearch,
    datePreset,
    dateFrom,
    dateTo,
    selectedSubject,
    selectedDivision,
    statusFilter,
    activeSecondaryCount,
  ]);

  // Reset all filters to default
  const handleResetAllFilters = () => {
    setSearchQuery('');
    setDebouncedSearch('');
    setParams({}, { replace: true });
  };

  // Status count resolution from authoritative backend stats
  const getFilterCount = (val: StatusFilter) => {
    if (!stats) return 0;
    switch (val) {
      case 'all': return stats.all_count;
      case 'incomplete': return stats.incomplete_count;
      case 'draft': return stats.draft_count;
      case 'reviewed': return stats.reviewed_count;
      case 'finalized': return stats.finalized_count;
      default: return 0;
    }
  };

  // Subject label resolver
  const getSubjectLabel = (id: string) => {
    const s = availableFilters?.subjects.find((sub) => String(sub.id) === id);
    return s ? `${s.code}` : `Subject #${id}`;
  };

  // Division label resolver
  const getDivisionLabel = (id: string) => {
    const d = availableFilters?.divisions.find((div) => String(div.id) === id);
    return d ? d.name : `Div #${id}`;
  };

  // Date preset label resolver
  const getDatePresetLabel = (preset: string) => {
    switch (preset) {
      case 'today': return 'Today';
      case 'last_7_days': return 'Last 7 Days';
      case 'last_30_days': return 'Last 30 Days';
      case 'this_month': return 'This Month';
      case 'custom': return dateFrom && dateTo ? `${dateFrom} to ${dateTo}` : 'Custom Date Range';
      default: return 'All Dates';
    }
  };

  const tabs = (dark: boolean) => (
    <div className="no-scrollbar -mx-4 overflow-x-auto px-4 md:mx-0 md:px-0">
      <div className="flex w-max gap-1.5" role="tablist">
        {STATUS_FILTERS.map((f) => {
          const n = getFilterCount(f.value);
          const on = statusFilter === f.value;
          return (
            <button
              key={f.value}
              type="button"
              role="tab"
              aria-selected={on}
              onClick={() => setStatusFilter(f.value)}
              className={cn(
                'h-9 shrink-0 rounded-lg border px-3 text-xs font-bold transition-all shadow-xs flex items-center gap-1.5',
                dark
                  ? on
                    ? 'border-white bg-white text-navy shadow-sm'
                    : 'border-white/20 text-white/90 hover:bg-white/10 hover:text-white'
                  : on
                    ? 'border-primary-container bg-primary-container text-on-primary shadow-sm'
                    : 'border-outline-variant bg-surface-container-lowest text-on-surface-variant hover:bg-surface-container hover:text-on-surface'
              )}
            >
              <span>{f.label}</span>
              <span
                className={cn(
                  'px-1.5 py-0.2 rounded-full text-[10px] font-bold tabular-nums',
                  on
                    ? 'bg-primary/20 text-primary-container'
                    : 'bg-surface-container-high text-on-surface-variant'
                )}
              >
                {n}
              </span>
            </button>
          );
        })}
      </div>
    </div>
  );

  return (
    <>
      <MobileHero
        title="Attendance History"
        subtitle={`Past sessions for ${stats?.academic_term || 'Current Academic Term'} · ${stats?.institution_name || 'GCOEK AMS'}`}
      >
        {tabs(true)}
      </MobileHero>

      <Page className="!pt-4 md:!pt-8">
        {/* Attendance Finalization & 24h Review Window Notice Banner */}
        <div className="relative overflow-hidden rounded-2xl bg-surface-container-low p-5 shadow-sm border border-outline-variant mb-6">
          <div className="absolute -right-10 -bottom-10 w-48 h-48 rounded-full bg-secondary/5 blur-2xl pointer-events-none" />
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 relative z-10">
            <div className="flex items-start md:items-center gap-4">
              <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-secondary text-on-secondary shadow-sm">
                <span className="material-symbols-outlined text-[24px]">policy</span>
              </div>
              <div className="flex flex-col">
                <div className="flex items-center gap-2">
                  <span className="font-headline-sm text-headline-sm text-on-surface font-bold">
                    Attendance Finalization &amp; {stats?.review_window_hours ?? 24}h Review Window
                  </span>
                  <span className="px-2 py-0.5 rounded bg-surface-container-highest text-secondary font-label-sm text-label-sm uppercase tracking-wider font-semibold border border-outline-variant">
                    RULE-CORR-001
                  </span>
                </div>
                <p className="font-body-sm text-body-sm text-on-surface-variant">
                  Lecture attendance marks freeze {stats?.review_window_hours ?? 24} hours post-submission. Post-freeze modifications require HOD review.
                </p>
              </div>
            </div>
            <div className="flex items-center gap-2 pl-0 md:pl-4 shrink-0">
              <span className="font-label-sm text-label-sm text-on-surface-variant">Archived in Term-Book:</span>
              <span className="px-3 py-1 rounded-lg bg-surface-container-highest font-label-md text-label-md text-on-surface font-bold border border-outline-variant">
                {stats?.concluded_sessions ?? 0} Concluded Slots
              </span>
            </div>
          </div>
        </div>

        {/* Page Header & Authoritative Metrics Strip */}
        <div className="grid grid-cols-1 xl:grid-cols-12 gap-4 mb-6 items-stretch">
          <div className="xl:col-span-8 flex flex-col justify-center rounded-2xl bg-surface-container-lowest p-6 shadow-sm border border-outline-variant">
            <div className="flex flex-wrap items-center gap-2 mb-1.5">
              <span className="font-label-sm text-label-sm text-secondary uppercase tracking-widest font-bold">
                Faculty Operational Log
              </span>
              <span className="h-1 w-1 rounded-full bg-outline-variant" />
              <span className="font-label-sm text-label-sm text-outline font-semibold">
                {stats?.department_name || user?.institution_name || 'Department of Computer Science & Engineering'}
              </span>
              {stats?.faculty_name && (
                <>
                  <span className="h-1 w-1 rounded-full bg-outline-variant" />
                  <span className="font-label-sm text-label-sm text-on-surface-variant font-medium">
                    {stats.faculty_name}
                  </span>
                </>
              )}
            </div>
            <h1 className="font-headline-lg text-headline-lg text-on-surface tracking-tight font-bold">
              Attendance History · Historical Lectures Archive
            </h1>
            <p className="font-body-md text-body-md text-on-surface-variant mt-1">
              Comprehensive repository of syllabus progress, slot timings, and institutional muster roll submissions for{' '}
              {stats?.academic_term || 'Current Term'}.
            </p>
          </div>

          <div className="xl:col-span-4 grid grid-cols-2 gap-4">
            {/* Dynamic Gross Turnout Metric */}
            <div className="flex flex-col justify-between rounded-2xl bg-surface-container-lowest p-4 shadow-sm border border-outline-variant">
              <div className="flex items-center justify-between">
                <span className="font-label-sm text-label-sm text-on-surface-variant uppercase tracking-wider font-semibold">
                  Gross Turnout
                </span>
                <span className="material-symbols-outlined text-secondary text-[20px]">groups</span>
              </div>
              <div className="my-2">
                <span className="font-tabular-metric-lg text-tabular-metric-lg text-on-surface font-bold">
                  {(stats?.gross_turnout_percentage ?? 0).toFixed(1)}%
                </span>
                <span className="font-body-sm text-body-sm text-secondary font-medium block mt-0.5">
                  Across {stats?.recorded_sessions_count ?? 0} recorded slots
                </span>
                <span className="font-label-sm text-[11px] text-outline tabular-nums block">
                  {stats?.total_present_marks ?? 0} / {stats?.total_recorded_marks ?? 0} attendances
                </span>
              </div>
              <div className="w-full bg-surface-container-high h-1.5 rounded-full overflow-hidden">
                <div
                  className="bg-secondary h-full rounded-full transition-all"
                  style={{ width: `${Math.min(100, Math.max(0, stats?.gross_turnout_percentage ?? 0))}%` }}
                />
              </div>
            </div>

            {/* Authoritative Submission Compliance / Finalization Rate */}
            <div className="flex flex-col justify-between rounded-2xl bg-surface-container-lowest p-4 shadow-sm border border-outline-variant">
              <div className="flex items-center justify-between">
                <span className="font-label-sm text-label-sm text-on-surface-variant uppercase tracking-wider font-semibold">
                  Submission Compliance
                </span>
                <span className="material-symbols-outlined text-primary text-[20px]">verified_user</span>
              </div>
              <div className="my-2">
                <span className="font-tabular-metric-lg text-tabular-metric-lg text-on-surface font-bold">
                  {(stats?.finalization_rate ?? 0).toFixed(1)}%
                </span>
                <span className="font-body-sm text-body-sm text-outline font-medium block mt-0.5">
                  {stats?.finalized_count ?? 0} of {stats?.concluded_sessions ?? 0} slots finalized
                </span>
                <span className="font-label-sm text-[11px] text-outline tabular-nums block">
                  Threshold: {stats?.statutory_threshold ?? statutoryAttendanceThreshold}%
                </span>
              </div>
              <div className="flex items-center gap-1.5">
                <span
                  className={cn(
                    'h-2 w-2 rounded-full',
                    (stats?.finalization_rate ?? 0) >= 100
                      ? 'bg-secondary'
                      : (stats?.finalization_rate ?? 0) >= 80
                        ? 'bg-primary'
                        : 'bg-amber-500'
                  )}
                />
                <span className="font-label-sm text-label-sm text-on-surface font-semibold">
                  {(stats?.finalization_rate ?? 0) >= 100
                    ? 'Fully Compliant'
                    : (stats?.finalization_rate ?? 0) >= 80
                      ? 'Compliant'
                      : 'Pending Finalization'}
                </span>
              </div>
            </div>
          </div>
        </div>

        {/* ------------------------------------------------------------------ */}
        {/* COMPREHENSIVE FILTER & SEARCH SYSTEM                                */}
        {/* ------------------------------------------------------------------ */}
        <div className="rounded-2xl bg-surface-container-lowest p-5 shadow-sm border border-outline-variant mb-6 space-y-4">
          {/* Top Row: Search Input */}
          <div className="relative">
            <span className="material-symbols-outlined absolute left-3.5 top-1/2 -translate-y-1/2 text-outline text-[20px]">
              search
            </span>
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search by topic covered, course, division, or room... (e.g. Graph, Room 204)"
              className="w-full h-11 pl-11 pr-10 bg-surface-container-low rounded-xl font-body-sm text-body-sm text-on-surface placeholder:text-outline border border-outline-variant focus:outline-none focus:bg-surface-container-lowest focus:border-secondary focus:ring-1 focus:ring-secondary transition-all"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                className="absolute right-3 top-1/2 -translate-y-1/2 p-1 text-outline hover:text-on-surface"
                title="Clear search"
              >
                <span className="material-symbols-outlined text-[18px]">close</span>
              </button>
            )}
          </div>

          {/* Primary Filter Toolbar */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            {/* 1. Date Range Preset */}
            <div className="flex flex-col gap-1">
              <label htmlFor="date-range-select" className="text-[11px] font-bold text-on-surface-variant uppercase tracking-wider">
                Date Range
              </label>
              <div className="relative">
                <select
                  id="date-range-select"
                  value={datePreset}
                  onChange={(e) => {
                    const val = e.target.value;
                    const next = new URLSearchParams(params);
                    if (val === 'all') {
                      next.delete('date_preset');
                      next.delete('date_from');
                      next.delete('date_to');
                    } else if (val === 'custom') {
                      next.set('date_preset', 'custom');
                    } else {
                      next.set('date_preset', val);
                      next.delete('date_from');
                      next.delete('date_to');
                    }
                    next.set('page', '1');
                    setParams(next, { replace: true });
                  }}
                  className="w-full h-10 px-3 bg-surface-container-low rounded-xl text-xs font-semibold text-on-surface border border-outline-variant focus:outline-none focus:border-secondary focus:bg-surface-container-lowest appearance-none pr-8 cursor-pointer"
                >
                  <option value="all">All Dates</option>
                  <option value="today">Today</option>
                  <option value="last_7_days">Last 7 Days</option>
                  <option value="last_30_days">Last 30 Days</option>
                  <option value="this_month">This Month</option>
                  <option value="custom">Custom Date Range...</option>
                </select>
                <span className="material-symbols-outlined absolute right-2.5 top-1/2 -translate-y-1/2 text-outline pointer-events-none text-[18px]">
                  calendar_today
                </span>
              </div>
            </div>

            {/* 2. Course / Subject */}
            <div className="flex flex-col gap-1">
              <label htmlFor="subject-select" className="text-[11px] font-bold text-on-surface-variant uppercase tracking-wider">
                Course / Subject
              </label>
              <div className="relative">
                <select
                  id="subject-select"
                  value={selectedSubject}
                  onChange={(e) => updateParam('subject', e.target.value)}
                  className="w-full h-10 px-3 bg-surface-container-low rounded-xl text-xs font-semibold text-on-surface border border-outline-variant focus:outline-none focus:border-secondary focus:bg-surface-container-lowest appearance-none pr-8 cursor-pointer"
                >
                  <option value="">All Subjects</option>
                  {availableFilters?.subjects.map((sub) => (
                    <option key={sub.id} value={sub.id}>
                      {sub.code} · {sub.name}
                    </option>
                  ))}
                </select>
                <span className="material-symbols-outlined absolute right-2.5 top-1/2 -translate-y-1/2 text-outline pointer-events-none text-[18px]">
                  arrow_drop_down
                </span>
              </div>
            </div>

            {/* 3. Division / Class */}
            <div className="flex flex-col gap-1">
              <label htmlFor="division-select" className="text-[11px] font-bold text-on-surface-variant uppercase tracking-wider">
                Division / Class
              </label>
              <div className="relative">
                <select
                  id="division-select"
                  value={selectedDivision}
                  onChange={(e) => updateParam('division', e.target.value)}
                  className="w-full h-10 px-3 bg-surface-container-low rounded-xl text-xs font-semibold text-on-surface border border-outline-variant focus:outline-none focus:border-secondary focus:bg-surface-container-lowest appearance-none pr-8 cursor-pointer"
                >
                  <option value="">All Divisions</option>
                  {availableFilters?.divisions.map((div) => (
                    <option key={div.id} value={div.id}>
                      {div.name}
                    </option>
                  ))}
                </select>
                <span className="material-symbols-outlined absolute right-2.5 top-1/2 -translate-y-1/2 text-outline pointer-events-none text-[18px]">
                  arrow_drop_down
                </span>
              </div>
            </div>

            {/* 4. Controls: More Filters & Clear */}
            <div className="flex flex-col gap-1">
              <span className="text-[11px] font-bold text-on-surface-variant uppercase tracking-wider">
                Options
              </span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setShowMoreFilters(!showMoreFilters)}
                  className={cn(
                    'flex-1 h-10 px-3 rounded-xl border text-xs font-bold transition-all flex items-center justify-center gap-1.5',
                    showMoreFilters || activeSecondaryCount > 0
                      ? 'border-secondary bg-secondary/10 text-secondary'
                      : 'border-outline-variant bg-surface-container-low text-on-surface hover:bg-surface-container'
                  )}
                >
                  <span className="material-symbols-outlined text-[18px]">tune</span>
                  <span>More filters</span>
                  {activeSecondaryCount > 0 && (
                    <span className="px-1.5 py-0.2 rounded-full bg-secondary text-on-secondary text-[10px] font-bold">
                      {activeSecondaryCount}
                    </span>
                  )}
                </button>

                {totalActiveFiltersCount > 0 && (
                  <button
                    type="button"
                    onClick={handleResetAllFilters}
                    className="h-10 px-3 rounded-xl border border-outline-variant bg-surface-container-low text-xs font-bold text-error hover:bg-error/10 transition-colors flex items-center gap-1 shrink-0"
                    title="Clear all active filters"
                  >
                    <span className="material-symbols-outlined text-[16px]">restart_alt</span>
                    <span>Reset</span>
                  </button>
                )}
              </div>
            </div>
          </div>

          {/* Custom Date Range Picker Row (shown when 'custom' is selected) */}
          {datePreset === 'custom' && (
            <div className="p-3 rounded-xl bg-surface-container-low border border-outline-variant flex flex-wrap items-center gap-3">
              <span className="text-xs font-bold text-on-surface flex items-center gap-1.5">
                <span className="material-symbols-outlined text-secondary text-[18px]">date_range</span>
                Custom Date Range:
              </span>
              <div className="flex items-center gap-2">
                <label htmlFor="date-from-input" className="text-[11px] font-semibold text-on-surface-variant">From:</label>
                <input
                  id="date-from-input"
                  type="date"
                  value={dateFrom}
                  onChange={(e) => updateParam('date_from', e.target.value)}
                  className="h-9 px-2.5 bg-surface-container-lowest rounded-lg text-xs font-semibold text-on-surface border border-outline-variant focus:outline-none focus:border-secondary"
                />
              </div>
              <div className="flex items-center gap-2">
                <label htmlFor="date-to-input" className="text-[11px] font-semibold text-on-surface-variant">To:</label>
                <input
                  id="date-to-input"
                  type="date"
                  value={dateTo}
                  onChange={(e) => updateParam('date_to', e.target.value)}
                  className="h-9 px-2.5 bg-surface-container-lowest rounded-lg text-xs font-semibold text-on-surface border border-outline-variant focus:outline-none focus:border-secondary"
                />
              </div>
            </div>
          )}

          {/* Secondary "More Filters" Collapsible Row */}
          {showMoreFilters && (
            <div className="pt-3 border-t border-outline-variant/60 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 animate-in fade-in duration-200">
              {/* Academic Year */}
              <div className="flex flex-col gap-1">
                <label htmlFor="academic-year-select" className="text-[11px] font-bold text-on-surface-variant uppercase tracking-wider">
                  Academic Year
                </label>
                <div className="relative">
                  <select
                    id="academic-year-select"
                    value={selectedYear}
                    onChange={(e) => updateParam('academic_year', e.target.value)}
                    className="w-full h-10 px-3 bg-surface-container-low rounded-xl text-xs font-semibold text-on-surface border border-outline-variant focus:outline-none focus:border-secondary focus:bg-surface-container-lowest appearance-none pr-8 cursor-pointer"
                  >
                    <option value="">All Academic Years</option>
                    {availableFilters?.academic_years.map((ay) => (
                      <option key={ay.id} value={ay.id}>
                        {ay.name} {ay.is_current ? '(Current)' : ''}
                      </option>
                    ))}
                  </select>
                  <span className="material-symbols-outlined absolute right-2.5 top-1/2 -translate-y-1/2 text-outline pointer-events-none text-[18px]">
                    arrow_drop_down
                  </span>
                </div>
              </div>

              {/* Semester / Term */}
              <div className="flex flex-col gap-1">
                <label htmlFor="semester-select" className="text-[11px] font-bold text-on-surface-variant uppercase tracking-wider">
                  Semester / Term
                </label>
                <div className="relative">
                  <select
                    id="semester-select"
                    value={selectedSemester}
                    onChange={(e) => updateParam('semester', e.target.value)}
                    className="w-full h-10 px-3 bg-surface-container-low rounded-xl text-xs font-semibold text-on-surface border border-outline-variant focus:outline-none focus:border-secondary focus:bg-surface-container-lowest appearance-none pr-8 cursor-pointer"
                  >
                    <option value="">All Semesters</option>
                    {availableFilters?.semesters.map((sem) => (
                      <option key={sem.id} value={sem.id}>
                        {sem.name}
                      </option>
                    ))}
                  </select>
                  <span className="material-symbols-outlined absolute right-2.5 top-1/2 -translate-y-1/2 text-outline pointer-events-none text-[18px]">
                    arrow_drop_down
                  </span>
                </div>
              </div>

              {/* Attendance Completion */}
              <div className="flex flex-col gap-1">
                <label htmlFor="completion-select" className="text-[11px] font-bold text-on-surface-variant uppercase tracking-wider">
                  Completion Level
                </label>
                <div className="relative">
                  <select
                    id="completion-select"
                    value={selectedCompletion}
                    onChange={(e) => updateParam('completion', e.target.value)}
                    className="w-full h-10 px-3 bg-surface-container-low rounded-xl text-xs font-semibold text-on-surface border border-outline-variant focus:outline-none focus:border-secondary focus:bg-surface-container-lowest appearance-none pr-8 cursor-pointer"
                  >
                    <option value="all">All Completion Levels</option>
                    <option value="complete">Complete (0 unmarked)</option>
                    <option value="partial">Partially Marked</option>
                    <option value="unmarked">Unmarked (0 marks)</option>
                  </select>
                  <span className="material-symbols-outlined absolute right-2.5 top-1/2 -translate-y-1/2 text-outline pointer-events-none text-[18px]">
                    arrow_drop_down
                  </span>
                </div>
              </div>

              {/* Sort By */}
              <div className="flex flex-col gap-1">
                <label htmlFor="sort-by-select" className="text-[11px] font-bold text-on-surface-variant uppercase tracking-wider">
                  Sort By
                </label>
                <div className="relative">
                  <select
                    id="sort-by-select"
                    value={selectedSort}
                    onChange={(e) => updateParam('sort_by', e.target.value)}
                    className="w-full h-10 px-3 bg-surface-container-low rounded-xl text-xs font-semibold text-on-surface border border-outline-variant focus:outline-none focus:border-secondary focus:bg-surface-container-lowest appearance-none pr-8 cursor-pointer"
                  >
                    <option value="newest">Newest First</option>
                    <option value="oldest">Oldest First</option>
                    <option value="subject_asc">Subject Code (A–Z)</option>
                    <option value="subject_desc">Subject Code (Z–A)</option>
                    <option value="turnout_desc">Turnout % (High to Low)</option>
                    <option value="turnout_asc">Turnout % (Low to High)</option>
                  </select>
                  <span className="material-symbols-outlined absolute right-2.5 top-1/2 -translate-y-1/2 text-outline pointer-events-none text-[18px]">
                    arrow_drop_down
                  </span>
                </div>
              </div>
            </div>
          )}

          {/* Active Filter Removable Chips */}
          {totalActiveFiltersCount > 0 && (
            <div className="pt-2 border-t border-outline-variant/60 flex flex-wrap items-center gap-2">
              <span className="text-[11px] font-bold text-on-surface-variant uppercase tracking-wider mr-1">
                Active Filters ({totalActiveFiltersCount}):
              </span>

              {debouncedSearch && (
                <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-surface-container text-xs font-semibold text-on-surface border border-outline-variant">
                  <span>Search: &ldquo;{debouncedSearch}&rdquo;</span>
                  <button
                    type="button"
                    onClick={() => {
                      setSearchQuery('');
                      setDebouncedSearch('');
                      updateParam('search', '');
                    }}
                    className="p-0.5 hover:text-error"
                    title="Remove search"
                  >
                    <span className="material-symbols-outlined text-[14px]">close</span>
                  </button>
                </span>
              )}

              {(datePreset !== 'all' || dateFrom || dateTo) && (
                <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-surface-container text-xs font-semibold text-on-surface border border-outline-variant">
                  <span>Date: {getDatePresetLabel(datePreset)}</span>
                  <button
                    type="button"
                    onClick={() => {
                      const next = new URLSearchParams(params);
                      next.delete('date_preset');
                      next.delete('date_from');
                      next.delete('date_to');
                      next.set('page', '1');
                      setParams(next, { replace: true });
                    }}
                    className="p-0.5 hover:text-error"
                    title="Remove date filter"
                  >
                    <span className="material-symbols-outlined text-[14px]">close</span>
                  </button>
                </span>
              )}

              {selectedSubject && (
                <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-surface-container text-xs font-semibold text-on-surface border border-outline-variant">
                  <span>Subject: {getSubjectLabel(selectedSubject)}</span>
                  <button
                    type="button"
                    onClick={() => updateParam('subject', '')}
                    className="p-0.5 hover:text-error"
                    title="Remove subject filter"
                  >
                    <span className="material-symbols-outlined text-[14px]">close</span>
                  </button>
                </span>
              )}

              {selectedDivision && (
                <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-surface-container text-xs font-semibold text-on-surface border border-outline-variant">
                  <span>Division: {getDivisionLabel(selectedDivision)}</span>
                  <button
                    type="button"
                    onClick={() => updateParam('division', '')}
                    className="p-0.5 hover:text-error"
                    title="Remove division filter"
                  >
                    <span className="material-symbols-outlined text-[14px]">close</span>
                  </button>
                </span>
              )}

              {selectedYear && (
                <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-surface-container text-xs font-semibold text-on-surface border border-outline-variant">
                  <span>AY: {availableFilters?.academic_years.find((y) => String(y.id) === selectedYear)?.name || selectedYear}</span>
                  <button
                    type="button"
                    onClick={() => updateParam('academic_year', '')}
                    className="p-0.5 hover:text-error"
                    title="Remove academic year filter"
                  >
                    <span className="material-symbols-outlined text-[14px]">close</span>
                  </button>
                </span>
              )}

              {selectedSemester && (
                <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-surface-container text-xs font-semibold text-on-surface border border-outline-variant">
                  <span>{availableFilters?.semesters.find((s) => String(s.id) === selectedSemester)?.name || `Sem ${selectedSemester}`}</span>
                  <button
                    type="button"
                    onClick={() => updateParam('semester', '')}
                    className="p-0.5 hover:text-error"
                    title="Remove semester filter"
                  >
                    <span className="material-symbols-outlined text-[14px]">close</span>
                  </button>
                </span>
              )}

              {selectedCompletion && selectedCompletion !== 'all' && (
                <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-surface-container text-xs font-semibold text-on-surface border border-outline-variant">
                  <span className="capitalize">Completion: {selectedCompletion}</span>
                  <button
                    type="button"
                    onClick={() => updateParam('completion', 'all')}
                    className="p-0.5 hover:text-error"
                    title="Remove completion filter"
                  >
                    <span className="material-symbols-outlined text-[14px]">close</span>
                  </button>
                </span>
              )}

              {selectedSort && selectedSort !== 'newest' && (
                <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-surface-container text-xs font-semibold text-on-surface border border-outline-variant">
                  <span>Sort: {selectedSort}</span>
                  <button
                    type="button"
                    onClick={() => updateParam('sort_by', 'newest')}
                    className="p-0.5 hover:text-error"
                    title="Reset sort"
                  >
                    <span className="material-symbols-outlined text-[14px]">close</span>
                  </button>
                </span>
              )}

              {statusFilter !== 'all' && (
                <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-surface-container text-xs font-semibold text-on-surface border border-outline-variant">
                  <span className="capitalize">Status: {statusFilter}</span>
                  <button
                    type="button"
                    onClick={() => setStatusFilter('all')}
                    className="p-0.5 hover:text-error"
                    title="Remove status filter"
                  >
                    <span className="material-symbols-outlined text-[14px]">close</span>
                  </button>
                </span>
              )}

              <button
                type="button"
                onClick={handleResetAllFilters}
                className="text-xs font-bold text-secondary hover:underline ml-2"
              >
                Clear all
              </button>
            </div>
          )}

          {/* Desktop Status Tabs (Sub-filter for lifecycle status) */}
          <div className="hidden md:block pt-3 border-t border-outline-variant/60">{tabs(false)}</div>
        </div>

        {/* API Error Notification */}
        {apiError && (
          <div className="rounded-2xl bg-error/10 border border-error/30 p-4 mb-6 flex items-start gap-3">
            <span className="material-symbols-outlined text-error text-[22px] shrink-0">error</span>
            <div className="flex-1">
              <h4 className="text-sm font-bold text-error">Unable to load attendance records</h4>
              <p className="text-xs text-on-surface-variant mt-0.5">{apiError}</p>
            </div>
            <button
              type="button"
              onClick={loadHistory}
              className="px-3 py-1.5 rounded-lg bg-surface-container-lowest border border-outline-variant text-xs font-bold text-on-surface hover:bg-surface-container transition-colors shrink-0"
            >
              Retry
            </button>
          </div>
        )}

        {/* Results Counter and Filter Reset */}
        <div className="mb-4 flex items-center justify-between text-xs text-on-surface-variant font-semibold">
          <span>
            {pagination?.count ?? sessions.length} lecture session
            {(pagination?.count ?? sessions.length) === 1 ? '' : 's'} matching filter criteria
          </span>
          {totalActiveFiltersCount > 0 && (
            <button
              type="button"
              onClick={handleResetAllFilters}
              className="text-secondary hover:underline font-bold"
            >
              Reset all filters
            </button>
          )}
        </div>

        {/* Loading Skeleton */}
        {isLoading && (
          <div className="grid gap-4 sm:grid-cols-2">
            {[1, 2, 3, 4].map((i) => (
              <div
                key={i}
                className="h-56 rounded-2xl border border-outline-variant bg-surface-container-lowest p-5 animate-pulse flex flex-col justify-between"
              >
                <div className="space-y-3">
                  <div className="flex justify-between">
                    <div className="h-4 bg-surface-container-high rounded w-32" />
                    <div className="h-5 bg-surface-container-high rounded w-20" />
                  </div>
                  <div className="h-6 bg-surface-container-high rounded w-3/4" />
                  <div className="h-4 bg-surface-container-high rounded w-1/2" />
                </div>
                <div className="h-8 bg-surface-container-high rounded w-full" />
              </div>
            ))}
          </div>
        )}

        {/* Session Cards Grid */}
        {!isLoading && sessions.length > 0 && (
          <div className="grid gap-4 sm:grid-cols-2">
            {sessions.map((s: AttendanceHistoryItem) => {
              const c = s.attendance;
              const threshold = stats?.statutory_threshold ?? statutoryAttendanceThreshold;
              const isBelowThreshold = c.attendance_percentage < threshold;

              return (
                <Link
                  key={s.id}
                  to={`/faculty/session/${s.id}`}
                  state={{
                    from: `${location.pathname}${location.search}`,
                    fromTitle: 'Lectures Archive',
                    scrollY: typeof window !== 'undefined' ? window.scrollY : 0,
                  }}
                  className="block group rounded-2xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-secondary focus-visible:ring-offset-2"
                >
                  <Card
                    className="p-5 flex flex-col justify-between h-full transition-all group-hover:shadow-md border border-outline-variant group-hover:border-outline"
                    hoverable
                  >
                    <div>
                      <div className="flex items-center justify-between gap-2 mb-2">
                        <span className="text-xs font-bold text-on-surface-variant tabular-nums">
                          {fmtDayShort(s.session_date)} · {s.start_time} – {s.end_time}
                        </span>
                        <div className="flex items-center gap-1.5">
                          {s.completion_status && (
                            <span
                              className={cn(
                                'px-2 py-0.5 rounded text-[10px] font-bold border uppercase tracking-wider',
                                s.completion_status === 'complete'
                                  ? 'bg-secondary/10 text-secondary border-secondary/20'
                                  : s.completion_status === 'partial'
                                    ? 'bg-amber-500/10 text-amber-700 dark:text-amber-400 border-amber-500/20'
                                    : 'bg-surface-container-high text-on-surface-variant border-outline-variant'
                              )}
                            >
                              {s.completion_status === 'complete'
                                ? 'Complete'
                                : s.completion_status === 'partial'
                                  ? 'Partially Marked'
                                  : 'Unmarked'}
                            </span>
                          )}
                          <RecordPill state={s.lifecycle_state} />
                        </div>
                      </div>

                      <h3 className="text-base font-bold text-on-surface group-hover:text-secondary transition-colors leading-snug">
                        {s.subject_code} · {s.subject_name}
                      </h3>
                      <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-on-surface-variant">
                        <span className="font-semibold text-on-surface">{s.division_name}</span>
                        <span>•</span>
                        <span>
                          {s.room_name} {s.batch && `(Batch ${s.batch})`}
                        </span>
                        <span>•</span>
                        <span>{c.total_enrolled} students</span>
                      </div>

                      {/* Breakdown and Visual Mini Progress Bar */}
                      <div className="mt-4 space-y-1.5">
                        <div className="flex items-center justify-between text-xs font-semibold tabular-nums">
                          <span className="text-secondary">{c.present_count} Present</span>
                          <span className="text-error">{c.absent_count} Absent</span>
                          {c.unmarked_count > 0 && (
                            <span className="text-on-surface-variant font-bold">
                              {c.unmarked_count} Unmarked
                            </span>
                          )}
                          <span className={cn('font-bold', isBelowThreshold ? 'text-error' : 'text-secondary')}>
                            {c.attendance_percentage.toFixed(1)}% Attended
                          </span>
                        </div>
                        <div className="h-1.5 w-full rounded-full bg-surface-container-high overflow-hidden flex">
                          <div
                            className="bg-secondary transition-all"
                            style={{
                              width: `${(c.present_count / (c.total_enrolled || 1)) * 100}%`,
                            }}
                          />
                          <div
                            className="bg-error transition-all"
                            style={{
                              width: `${(c.absent_count / (c.total_enrolled || 1)) * 100}%`,
                            }}
                          />
                        </div>
                      </div>

                      {s.topic?.structured_topic && (
                        <div className="mt-3 text-xs text-on-surface-variant bg-surface-container-low p-2.5 rounded-lg border border-outline-variant space-y-0.5">
                          <p className="font-semibold text-on-surface">
                            Topic: {s.topic.structured_topic}
                          </p>
                          {s.topic.free_text_notes && (
                            <p className="text-[11px] text-outline line-clamp-1 italic">
                              {s.topic.free_text_notes}
                            </p>
                          )}
                        </div>
                      )}
                    </div>

                    <div className="mt-4 pt-3 border-t border-outline-variant flex items-center justify-between text-xs font-bold text-secondary">
                      <span>
                        {s.lifecycle_state === 'finalized'
                          ? 'Review muster marks'
                          : s.lifecycle_state === 'reviewed'
                            ? 'Review & finalize'
                            : 'Continue marking'}
                      </span>
                      <span className="material-symbols-outlined text-[18px] group-hover:translate-x-1 transition-transform">
                        arrow_forward
                      </span>
                    </div>
                  </Card>
                </Link>
              );
            })}
          </div>
        )}

        {/* Pagination Navigation */}
        {!isLoading && pagination && pagination.total_pages > 1 && (
          <div className="mt-6 flex items-center justify-between border-t border-outline-variant pt-4">
            <span className="text-xs text-on-surface-variant">
              Page <span className="font-bold text-on-surface">{pagination.page}</span> of{' '}
              <span className="font-bold text-on-surface">{pagination.total_pages}</span> ({pagination.count} records)
            </span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={pagination.page <= 1}
                onClick={() => setPage(pagination.page - 1)}
                className="px-3 py-1.5 rounded-lg border border-outline-variant text-xs font-bold text-on-surface disabled:opacity-40 disabled:cursor-not-allowed hover:bg-surface-container transition-colors"
              >
                Previous
              </button>
              <button
                type="button"
                disabled={pagination.page >= pagination.total_pages}
                onClick={() => setPage(pagination.page + 1)}
                className="px-3 py-1.5 rounded-lg border border-outline-variant text-xs font-bold text-on-surface disabled:opacity-40 disabled:cursor-not-allowed hover:bg-surface-container transition-colors"
              >
                Next
              </button>
            </div>
          </div>
        )}

        {/* Genuine Empty State */}
        {!isLoading && sessions.length === 0 && !apiError && (
          <Card className="p-12 text-center border border-outline-variant">
            <Empty title="No Matching Lecture Sessions">
              No lecture sessions match the selected filter criteria or search query.
              {totalActiveFiltersCount > 0 && (
                <div className="mt-4">
                  <button
                    type="button"
                    onClick={handleResetAllFilters}
                    className="px-4 py-2 rounded-xl bg-secondary text-on-secondary text-xs font-bold shadow-xs hover:bg-secondary/90 transition-all inline-flex items-center gap-1.5"
                  >
                    <span className="material-symbols-outlined text-[16px]">restart_alt</span>
                    <span>Clear all filters</span>
                  </button>
                </div>
              )}
            </Empty>
          </Card>
        )}
      </Page>
    </>
  );
}
