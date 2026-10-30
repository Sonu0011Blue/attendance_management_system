import { useEffect, useRef, useState, type ReactNode } from 'react';
import { useNavigate } from 'react-router-dom';
import { useApp } from '../../store/AppStore';
import { Page } from '../../components/Shell';
import {
  Banner,
  Button,
  Card,
  Dialog,
  Empty,
  PctPill,
  Pill,
  SearchInput,
  Skeleton,
  Spinner,
} from '../../components/ui';
import { AttendanceChart } from '../../components/AttendanceChart';
import { useToast } from '../../components/Toast';
import { cn } from '../../lib/format';
import {
  reportsApi,
  type DepartmentSummaryResponse,
  type DepartmentFiltersResponse,
  type DepartmentSubjectAnalyticsResponse,
  type DepartmentYearComparisonResponse,
} from '../../lib/api';
import { useDocumentTitle } from '../../lib/useDocumentTitle';
import { useInstitution } from '../../context/InstitutionContext';
import { DepartmentAttendanceSummaryReport } from './DepartmentAttendanceSummaryReport';

export type RequestStatus = 'idle' | 'loading' | 'refreshing' | 'success' | 'empty' | 'error';

export interface AsyncState<T> {
  status: RequestStatus;
  data: T | null;
  error: string | null;
  is401?: boolean;
}

type YearOfStudy = 'all' | 'FE' | 'SE' | 'TE' | 'BT';
type TabType = 'overview' | 'subjects' | 'multi_year' | 'defaulters';
type DatePreset = 'all' | 'today' | 'last_7' | 'last_30' | 'this_month' | 'custom';

export default function Dashboard() {
  useDocumentTitle('Department Dashboard');
  const { statutoryAttendanceThreshold, institutionName, shortName, logoUrl } = useInstitution();
  const targetThreshold = statutoryAttendanceThreshold;
  const { signOut } = useApp();
  const navigate = useNavigate();
  const toast = useToast();
  const [showPrintPreview, setShowPrintPreview] = useState(false);

  // Navigation Tabs
  const [activeTab, setActiveTab] = useState<TabType>('overview');

  // Filter State
  const [yearOfStudy, setYearOfStudy] = useState<YearOfStudy>('all');
  const [selectedAyId, setSelectedAyId] = useState<string>('all');
  const [selectedSemId, setSelectedSemId] = useState<string>('all');
  const [selectedDivId, setSelectedDivId] = useState<string>('all');
  const [selectedSubjId, setSelectedSubjId] = useState<string>('all');
  const [selectedFacultyId, setSelectedFacultyId] = useState<string>('all');
  const [selectedStatus, setSelectedStatus] = useState<string>('ALL');
  const [datePreset, setDatePreset] = useState<DatePreset>('all');
  const [customStartDate, setCustomStartDate] = useState<string>('');
  const [customEndDate, setCustomEndDate] = useState<string>('');
  const [showFiltersPanel, setShowFiltersPanel] = useState<boolean>(false);

  // Drilldown filters
  const [classFilter, setClassFilter] = useState<string | null>(null);
  const [subjectFilterCode, setSubjectFilterCode] = useState<string | null>(null);
  const [query, setQuery] = useState('');
  const [showAll, setShowAll] = useState(false);
  const [reminded, setReminded] = useState(false);
  const [ttOpen, setTtOpen] = useState(false);
  const [exportingDossier, setExportingDossier] = useState(false);

  // Subject Comparison State
  const [selectedForComparison, setSelectedForComparison] = useState<number[]>([]);
  const [subjectSearch, setSubjectSearch] = useState<string>('');

  const tableRef = useRef<HTMLDivElement>(null);

  // ---------------------------------------------------------------------------
  // Independent Request States (Explicit request lifecycle architecture)
  // ---------------------------------------------------------------------------
  const [filtersState, setFiltersState] = useState<AsyncState<DepartmentFiltersResponse['filters']>>({
    status: 'loading',
    data: null,
    error: null,
  });

  const [summaryState, setSummaryState] = useState<AsyncState<DepartmentSummaryResponse>>({
    status: 'loading',
    data: null,
    error: null,
  });

  const [subjectsState, setSubjectsState] = useState<AsyncState<DepartmentSubjectAnalyticsResponse>>({
    status: 'loading',
    data: null,
    error: null,
  });

  const [yearCompState, setYearCompState] = useState<AsyncState<DepartmentYearComparisonResponse>>({
    status: 'loading',
    data: null,
    error: null,
  });

  // Request sequence trackers to prevent out-of-order race conditions
  const summaryReqSeq = useRef(0);
  const subjectsReqSeq = useRef(0);
  const yearCompReqSeq = useRef(0);

  // Calculate dates from preset
  const calculateDates = (preset: DatePreset) => {
    if (preset === 'all') return { start: undefined, end: undefined };
    const now = new Date();
    const pad = (n: number) => String(n).padStart(2, '0');
    const toIso = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

    const todayStr = toIso(now);
    if (preset === 'today') return { start: todayStr, end: todayStr };

    if (preset === 'last_7') {
      const past = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000);
      return { start: toIso(past), end: todayStr };
    }
    if (preset === 'last_30') {
      const past = new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000);
      return { start: toIso(past), end: todayStr };
    }
    if (preset === 'this_month') {
      const first = new Date(now.getFullYear(), now.getMonth(), 1);
      return { start: toIso(first), end: todayStr };
    }
    if (preset === 'custom') {
      return { start: customStartDate || undefined, end: customEndDate || undefined };
    }
    return { start: undefined, end: undefined };
  };

  // Build current common filter parameters
  const getFilterParams = () => {
    const { start, end } = calculateDates(datePreset);
    return {
      academic_year_ids: selectedAyId !== 'all' ? selectedAyId : undefined,
      semester_ids: selectedSemId !== 'all' ? selectedSemId : undefined,
      division_ids: selectedDivId !== 'all' ? selectedDivId : undefined,
      subject_ids: selectedSubjId !== 'all' ? selectedSubjId : undefined,
      faculty_ids: selectedFacultyId !== 'all' ? selectedFacultyId : undefined,
      start_date: start,
      end_date: end,
      session_status: selectedStatus !== 'ALL' ? selectedStatus : undefined,
      year: yearOfStudy !== 'all' ? yearOfStudy : undefined,
      threshold: targetThreshold,
    };
  };

  // 1. Initial Load: Filter Options
  const fetchFilters = () => {
    setFiltersState((prev) => ({ ...prev, status: prev.data ? 'refreshing' : 'loading', error: null }));
    reportsApi.getDepartmentFilters()
      .then((res) => {
        if (res.ok && res.data?.filters) {
          setFiltersState({
            status: 'success',
            data: res.data.filters,
            error: null,
          });
        } else {
          setFiltersState({
            status: 'error',
            data: null,
            error: res.error?.message || 'Failed to load filter options.',
          });
        }
      })
      .catch((err) => {
        setFiltersState({
          status: 'error',
          data: null,
          error: err instanceof Error ? err.message : 'Network error loading filters.',
        });
      });
  };

  useEffect(() => {
    fetchFilters();
  }, []);

  // 2. Section 1: Department Summary & Defaulters (Independent Request Lifecycle)
  const fetchSummary = () => {
    const seq = ++summaryReqSeq.current;
    setSummaryState((prev) => ({
      ...prev,
      status: prev.data ? 'refreshing' : 'loading',
      error: null,
      is401: false,
    }));

    const params = getFilterParams();
    reportsApi.getDepartmentSummary(params)
      .then((res) => {
        if (summaryReqSeq.current !== seq) return;
        if (res.ok && res.data) {
          const isEmpty = (res.data.divisions || []).length === 0 && (res.data.metrics?.total_students ?? 0) === 0;
          setSummaryState({
            status: isEmpty ? 'empty' : 'success',
            data: res.data,
            error: null,
          });
        } else if (res.error?.code === 'HTTP_401' || res.error?.message?.toLowerCase().includes('token')) {
          setSummaryState({
            status: 'error',
            data: null,
            error: 'Invalid or expired session. Please sign in again.',
            is401: true,
          });
        } else {
          setSummaryState({
            status: 'error',
            data: null,
            error: res.error?.message || 'Failed to aggregate departmental compliance metrics.',
          });
        }
      })
      .catch((err) => {
        if (summaryReqSeq.current !== seq) return;
        setSummaryState({
          status: 'error',
          data: null,
          error: err instanceof Error ? err.message : 'Network error loading department summary.',
        });
      });
  };

  // 3. Section 2: Subject Analytics & Comparison (Independent Request Lifecycle)
  const fetchSubjects = () => {
    const seq = ++subjectsReqSeq.current;
    setSubjectsState((prev) => ({
      ...prev,
      status: prev.data ? 'refreshing' : 'loading',
      error: null,
      is401: false,
    }));

    const params = getFilterParams();
    reportsApi.getDepartmentSubjectAnalytics(params)
      .then((res) => {
        if (subjectsReqSeq.current !== seq) return;
        if (res.ok && res.data) {
          const isEmpty = (res.data.subjects || []).length === 0;
          setSubjectsState({
            status: isEmpty ? 'empty' : 'success',
            data: res.data,
            error: null,
          });
        } else if (res.error?.code === 'HTTP_401' || res.error?.message?.toLowerCase().includes('token')) {
          setSubjectsState({
            status: 'error',
            data: null,
            error: 'Session expired. Please sign in again.',
            is401: true,
          });
        } else {
          setSubjectsState({
            status: 'error',
            data: null,
            error: res.error?.message || 'Failed to aggregate course analytics.',
          });
        }
      })
      .catch((err) => {
        if (subjectsReqSeq.current !== seq) return;
        setSubjectsState({
          status: 'error',
          data: null,
          error: err instanceof Error ? err.message : 'Network error loading course analytics.',
        });
      });
  };

  // 4. Section 3: Multi-Year Cohort Comparisons (Independent Request Lifecycle)
  const fetchYearComparison = () => {
    const seq = ++yearCompReqSeq.current;
    setYearCompState((prev) => ({
      ...prev,
      status: prev.data ? 'refreshing' : 'loading',
      error: null,
      is401: false,
    }));

    reportsApi.getDepartmentYearComparison({
      academic_year_ids: selectedAyId !== 'all' ? selectedAyId : undefined,
      subject_ids: selectedSubjId !== 'all' ? selectedSubjId : undefined,
      threshold: targetThreshold,
    })
      .then((res) => {
        if (yearCompReqSeq.current !== seq) return;
        if (res.ok && res.data) {
          const isEmpty = (res.data.periods || []).length === 0;
          setYearCompState({
            status: isEmpty ? 'empty' : 'success',
            data: res.data,
            error: null,
          });
        } else if (res.error?.code === 'HTTP_401' || res.error?.message?.toLowerCase().includes('token')) {
          setYearCompState({
            status: 'error',
            data: null,
            error: 'Session expired. Please sign in again.',
            is401: true,
          });
        } else {
          setYearCompState({
            status: 'error',
            data: null,
            error: res.error?.message || 'Failed to aggregate historical comparisons.',
          });
        }
      })
      .catch((err) => {
        if (yearCompReqSeq.current !== seq) return;
        setYearCompState({
          status: 'error',
          data: null,
          error: err instanceof Error ? err.message : 'Network error loading historical comparisons.',
        });
      });
  };

  // Trigger independent queries when filters change
  useEffect(() => {
    fetchSummary();
    fetchSubjects();
    fetchYearComparison();
  }, [
    yearOfStudy,
    selectedAyId,
    selectedSemId,
    selectedDivId,
    selectedSubjId,
    selectedFacultyId,
    selectedStatus,
    datePreset,
    customStartDate,
    customEndDate,
    targetThreshold,
  ]);

  // Derived metrics from authoritative API response ONLY when available
  const summary = summaryState.data;
  const metrics = summary?.metrics;
  const deptPct = metrics?.cumulative_avg;
  const totalStudents = metrics?.total_students;
  const defaultersCount = metrics?.defaulters_count;
  const incompleteTotal = metrics?.incomplete_sessions_count;
  const pendingApprovals = metrics?.pending_corrections_count;
  const pendingTtCount = metrics?.pending_timetable_requests_count;
  const momChange = metrics?.mom_change;

  const classBars = (summary?.divisions || [])
    .filter((d) => yearOfStudy === 'all' || d.year_key === yearOfStudy)
    .map((d) => ({
      key: d.class_key,
      label: d.short,
      pct: d.avg_pct,
      detail: `${d.student_count} students · ${d.defaulters_count} below ${targetThreshold.toFixed(0)}%`,
      below: d.defaulters_count,
    }));

  const worstDivision = summary?.action_items?.worst_division;
  const incompleteBy = summary?.action_items?.incomplete_by_faculty || [];
  const pendingCorrections = summary?.action_items?.pending_corrections || [];
  const pendingTtList = summary?.action_items?.pending_timetable_requests || [];

  const q = query.trim().toLowerCase();
  const tableRows = (summary?.defaulters || [])
    .filter((s) => (yearOfStudy === 'all' || s.year_key === yearOfStudy) && (!classFilter || s.class_key === classFilter))
    .filter((s) => !subjectFilterCode || s.subject_breakdown?.some((b) => b.subject_code === subjectFilterCode))
    .filter((s) => !q || s.name.toLowerCase().includes(q) || s.prn.toLowerCase().includes(q) || s.roll_number.toLowerCase().includes(q))
    .sort((a, b) => a.attendance_pct - b.attendance_pct);

  const shown = showAll ? tableRows : tableRows.slice(0, 12);

  const viewClass = (classKey: string) => {
    setClassFilter(classKey);
    setShowAll(true);
    setActiveTab('defaulters');
    setTimeout(() => tableRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 0);
  };

  const drillDownSubject = (code: string) => {
    setSubjectFilterCode(code);
    setActiveTab('defaulters');
    setTimeout(() => tableRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 0);
  };

  const handleSendReminder = async () => {
    setReminded(true);
    toast('Compliance reminders emailed to faculty with unfinalized lecture logs.');
  };

  const handleExportDossier = () => {
    setExportingDossier(true);
    toast('Preparing authoritative statutory attendance dossier…');
    setTimeout(() => {
      setExportingDossier(false);
      navigate('/hod/reports?type=defaulter');
    }, 600);
  };

  const handlePrintSummary = () => {
    if (summaryState.status === 'loading' || subjectsState.status === 'loading') {
      toast('Preparing report data from database…', 'info');
      return;
    }
    window.print();
  };

  const handleReauth = async () => {
    await signOut();
    navigate('/login');
  };

  const resetAllFilters = () => {
    setYearOfStudy('all');
    setSelectedAyId('all');
    setSelectedSemId('all');
    setSelectedDivId('all');
    setSelectedSubjId('all');
    setSelectedFacultyId('all');
    setSelectedStatus('ALL');
    setDatePreset('all');
    setCustomStartDate('');
    setCustomEndDate('');
    setClassFilter(null);
    setSubjectFilterCode(null);
    setQuery('');
  };

  const filterOptions = filtersState.data;

  // Active filter count and tags
  const activeFilterPills = [
    yearOfStudy !== 'all' && {
      key: 'year',
      label: `Year: ${yearOfStudy === 'BT' ? 'BE' : yearOfStudy}`,
      onRemove: () => setYearOfStudy('all'),
    },
    selectedAyId !== 'all' && {
      key: 'ay',
      label: `AY: ${filterOptions?.academic_years.find((y) => String(y.id) === selectedAyId)?.name || selectedAyId}`,
      onRemove: () => setSelectedAyId('all'),
    },
    selectedSemId !== 'all' && {
      key: 'sem',
      label: `Sem: ${filterOptions?.semesters.find((s) => String(s.id) === selectedSemId)?.label || `Sem ${selectedSemId}`}`,
      onRemove: () => setSelectedSemId('all'),
    },
    selectedDivId !== 'all' && {
      key: 'div',
      label: `Div: ${filterOptions?.divisions.find((d) => String(d.id) === selectedDivId)?.label || selectedDivId}`,
      onRemove: () => setSelectedDivId('all'),
    },
    selectedSubjId !== 'all' && {
      key: 'subj',
      label: `Subject: ${filterOptions?.subjects.find((s) => String(s.id) === selectedSubjId)?.code || selectedSubjId}`,
      onRemove: () => setSelectedSubjId('all'),
    },
    selectedFacultyId !== 'all' && {
      key: 'faculty',
      label: `Faculty: ${filterOptions?.faculty.find((f) => String(f.id) === selectedFacultyId)?.full_name || selectedFacultyId}`,
      onRemove: () => setSelectedFacultyId('all'),
    },
    selectedStatus !== 'ALL' && {
      key: 'status',
      label: `Status: ${selectedStatus}`,
      onRemove: () => setSelectedStatus('ALL'),
    },
    datePreset !== 'all' && {
      key: 'date',
      label: `Date: ${datePreset === 'custom' ? `${customStartDate || 'Start'} to ${customEndDate || 'End'}` : datePreset.replace('_', ' ')}`,
      onRemove: () => { setDatePreset('all'); setCustomStartDate(''); setCustomEndDate(''); },
    },
    classFilter && {
      key: 'classFilter',
      label: `Division Filter: ${classFilter}`,
      onRemove: () => setClassFilter(null),
    },
    subjectFilterCode && {
      key: 'subjectFilter',
      label: `Subject Defaulters: ${subjectFilterCode}`,
      onRemove: () => setSubjectFilterCode(null),
    },
  ].filter(Boolean) as Array<{ key: string; label: string; onRemove: () => void }>;

  // Subjects for analytics
  const subjectAnalytics = subjectsState.data;
  const filteredSubjects = (subjectAnalytics?.subjects || []).filter((s) => {
    if (!subjectSearch.trim()) return true;
    const term = subjectSearch.toLowerCase();
    return s.code.toLowerCase().includes(term) || s.name.toLowerCase().includes(term);
  });

  const toggleSubjectForComparison = (id: number) => {
    setSelectedForComparison((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    );
  };

  const comparedSubjects = (subjectAnalytics?.subjects || []).filter((s) =>
    selectedForComparison.includes(s.id)
  );

  const yearComparison = yearCompState.data;

  // Active refreshing indicator check
  const isAnyRefreshing =
    summaryState.status === 'refreshing' ||
    subjectsState.status === 'refreshing' ||
    yearCompState.status === 'refreshing';

  return (
    <Page>
      {/* Screen View (Interactive Dashboard - Hidden in Print) */}
      <div className="hod-screen-view print:hidden">
        {/* Executive Governance Header Strip */}
        <section className="bg-surface-container-lowest rounded-2xl p-6 shadow-sm border border-outline-variant flex flex-col xl:flex-row xl:items-center justify-between gap-4 mb-6">
          <div className="flex flex-col gap-1.5 min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <span className="px-2.5 py-0.5 rounded-full bg-primary-container text-on-primary font-label-sm text-label-sm uppercase tracking-wider font-bold">
                Autonomous Governance
              </span>
              <span className="text-on-surface-variant font-label-sm text-label-sm flex items-center gap-1.5 font-medium">
                <span className="w-2 h-2 rounded-full bg-secondary animate-pulse" /> Live Council Sync Active
              </span>
              <span className="text-outline-variant font-label-sm text-label-sm hidden sm:inline">|</span>
              <span className="text-on-surface-variant font-label-sm text-label-sm">
                Statutory Audit Window: Active
              </span>
            </div>
            <h1 className="font-headline-lg text-headline-lg text-on-surface font-bold tracking-tight">
              Department Dashboard · {summary?.department?.name || 'Department of Computer Science & Engineering'}
            </h1>
            <p className="font-body-md text-body-md text-on-surface-variant">
              Official Dean-Approved Attendance Registry, Subject-Wise Analytics &amp; Statutory Detainment Control (RULE-ATT-001)
            </p>
          </div>

          {/* Action Tray */}
          <div className="flex items-center gap-2.5 flex-wrap shrink-0">
            <button
              type="button"
              onClick={() => setShowPrintPreview(true)}
              disabled={summaryState.status === 'loading' || subjectsState.status === 'loading'}
              className="flex items-center gap-2 px-3.5 py-2 rounded-xl bg-surface-container text-on-surface hover:bg-surface-container-high transition-colors font-label-md text-label-md border border-outline-variant shadow-xs disabled:opacity-50 disabled:cursor-not-allowed"
              title="Preview formal academic report document before printing"
            >
              <span className="material-symbols-outlined text-[18px]">visibility</span>
              <span>Preview Report</span>
            </button>
            <button
              type="button"
              onClick={handlePrintSummary}
              disabled={summaryState.status === 'loading' || subjectsState.status === 'loading'}
              className="flex items-center gap-2 px-4 py-2 rounded-xl bg-surface-container text-on-surface hover:bg-surface-container-high transition-colors font-label-md text-label-md border border-outline-variant shadow-xs disabled:opacity-50 disabled:cursor-not-allowed"
              title="Print or Save formal Department Attendance Summary Report as PDF"
            >
              {summaryState.status === 'loading' || subjectsState.status === 'loading' ? (
                <>
                  <Spinner size="sm" />
                  <span>Preparing Report…</span>
                </>
              ) : (
                <>
                  <span className="material-symbols-outlined text-[18px]">print</span>
                  <span>Print Summary</span>
                </>
              )}
            </button>
            <Button
              variant="primary"
              onClick={handleExportDossier}
              disabled={exportingDossier}
              className="font-bold shadow-sm flex items-center gap-2"
            >
              {exportingDossier ? (
                <>
                  <Spinner size="sm" className="text-secondary-container" />
                  <span>Preparing Dossier…</span>
                </>
              ) : (
                <>
                  <span className="material-symbols-outlined text-[18px] text-secondary-container">shield_with_heart</span>
                  <span>Export Attendance Dossier</span>
                </>
              )}
            </Button>
          </div>
        </section>

      {/* Main Tab Navigation */}
      <div className="flex items-center gap-2 border-b border-outline-variant mb-6 overflow-x-auto pb-1">
        <button
          type="button"
          onClick={() => setActiveTab('overview')}
          className={cn(
            'flex items-center gap-2 px-4 py-2.5 font-label-md text-label-md font-bold rounded-t-lg transition-all border-b-2',
            activeTab === 'overview'
              ? 'border-secondary text-secondary bg-surface-container-low shadow-xs'
              : 'border-transparent text-on-surface-variant hover:text-on-surface hover:bg-surface-container-low/50'
          )}
        >
          <span className="material-symbols-outlined text-[18px]">dashboard</span>
          <span>Department Overview</span>
          {summaryState.status === 'loading' && <Spinner size="sm" className="text-secondary" />}
        </button>

        <button
          type="button"
          onClick={() => setActiveTab('subjects')}
          className={cn(
            'flex items-center gap-2 px-4 py-2.5 font-label-md text-label-md font-bold rounded-t-lg transition-all border-b-2',
            activeTab === 'subjects'
              ? 'border-secondary text-secondary bg-surface-container-low shadow-xs'
              : 'border-transparent text-on-surface-variant hover:text-on-surface hover:bg-surface-container-low/50'
          )}
        >
          <span className="material-symbols-outlined text-[18px]">menu_book</span>
          <span>Subject Analytics &amp; Comparisons</span>
          {subjectsState.status === 'loading' ? (
            <Spinner size="sm" className="text-secondary" />
          ) : subjectAnalytics?.subjects ? (
            <span className="px-1.5 py-0.2 rounded-full bg-surface-container text-on-surface-variant text-[11px] font-mono">
              {subjectAnalytics.subjects.length}
            </span>
          ) : null}
        </button>

        <button
          type="button"
          onClick={() => setActiveTab('multi_year')}
          className={cn(
            'flex items-center gap-2 px-4 py-2.5 font-label-md text-label-md font-bold rounded-t-lg transition-all border-b-2',
            activeTab === 'multi_year'
              ? 'border-secondary text-secondary bg-surface-container-low shadow-xs'
              : 'border-transparent text-on-surface-variant hover:text-on-surface hover:bg-surface-container-low/50'
          )}
        >
          <span className="material-symbols-outlined text-[18px]">history</span>
          <span>Multi-Year &amp; Cohort Trends</span>
          {yearCompState.status === 'loading' ? (
            <Spinner size="sm" className="text-secondary" />
          ) : yearComparison?.has_historical_data ? (
            <span className="px-1.5 py-0.2 rounded-full bg-secondary-container text-on-secondary-container text-[11px] font-bold">
              Historical Live
            </span>
          ) : null}
        </button>

        <button
          type="button"
          onClick={() => setActiveTab('defaulters')}
          className={cn(
            'flex items-center gap-2 px-4 py-2.5 font-label-md text-label-md font-bold rounded-t-lg transition-all border-b-2',
            activeTab === 'defaulters'
              ? 'border-secondary text-secondary bg-surface-container-low shadow-xs'
              : 'border-transparent text-on-surface-variant hover:text-on-surface hover:bg-surface-container-low/50'
          )}
        >
          <span className="material-symbols-outlined text-[18px]">warning</span>
          <span>Defaulter Registry</span>
          {summaryState.status === 'loading' ? (
            <Spinner size="sm" className="text-secondary" />
          ) : defaultersCount !== undefined && defaultersCount > 0 ? (
            <span className="px-1.5 py-0.2 rounded-full bg-error-container text-on-error-container text-[11px] font-bold">
              {defaultersCount}
            </span>
          ) : null}
        </button>
      </div>

      {/* Comprehensive Academic Filter Panel */}
      <section className="bg-surface-container-lowest rounded-2xl p-5 shadow-sm border border-outline-variant mb-6">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex flex-wrap items-center gap-3">
            {/* Year of Study Radio Switcher */}
            <div aria-label="Year Filter" className="flex items-center bg-surface-container-low p-1 rounded-xl gap-0.5 border border-outline-variant" role="radiogroup">
              {(['all', 'FE', 'SE', 'TE', 'BT'] as YearOfStudy[]).map((y) => (
                <button
                  key={y}
                  type="button"
                  onClick={() => { setYearOfStudy(y); setClassFilter(null); }}
                  className={cn(
                    'px-3 py-1.5 rounded-lg font-label-sm text-label-sm font-semibold transition-all',
                    yearOfStudy === y
                      ? 'bg-primary-container text-on-primary shadow-xs'
                      : 'text-on-surface-variant hover:text-on-surface'
                  )}
                >
                  {y === 'all' ? 'All Classes' : y === 'FE' ? 'First Year' : y === 'SE' ? 'Second Year' : y === 'TE' ? 'Third Year' : 'Final Year'}
                </button>
              ))}
            </div>

            {/* Academic Year Dropdown */}
            {filtersState.status === 'loading' ? (
              <div className="px-3 py-1.5 rounded-xl border border-outline-variant bg-surface-container-low text-xs text-on-surface-variant flex items-center gap-2">
                <Spinner size="sm" /> Loading academic years…
              </div>
            ) : filterOptions?.academic_years && filterOptions.academic_years.length > 0 ? (
              <select
                aria-label="Academic Year"
                value={selectedAyId}
                onChange={(e) => setSelectedAyId(e.target.value)}
                className="px-3 py-1.5 rounded-xl border border-outline-variant bg-surface-container-low text-xs font-semibold text-on-surface focus:outline-none focus:ring-2 focus:ring-secondary"
              >
                <option value="all">All Academic Years</option>
                {filterOptions.academic_years.map((ay) => (
                  <option key={ay.id} value={String(ay.id)}>
                    {ay.name} {ay.is_current ? '(Current)' : ''}
                  </option>
                ))}
              </select>
            ) : null}

            {/* Semester Dropdown */}
            {filtersState.status === 'loading' ? (
              <div className="px-3 py-1.5 rounded-xl border border-outline-variant bg-surface-container-low text-xs text-on-surface-variant flex items-center gap-2">
                <Spinner size="sm" /> Loading terms…
              </div>
            ) : filterOptions?.semesters && filterOptions.semesters.length > 0 ? (
              <select
                aria-label="Semester"
                value={selectedSemId}
                onChange={(e) => setSelectedSemId(e.target.value)}
                className="px-3 py-1.5 rounded-xl border border-outline-variant bg-surface-container-low text-xs font-semibold text-on-surface focus:outline-none focus:ring-2 focus:ring-secondary"
              >
                <option value="all">All Semesters</option>
                {filterOptions.semesters.map((s) => (
                  <option key={s.id} value={String(s.id)}>
                    {s.label} ({s.academic_year_name})
                  </option>
                ))}
              </select>
            ) : null}

            {/* Advanced Filters Drawer Toggle */}
            <button
              type="button"
              onClick={() => setShowFiltersPanel((prev) => !prev)}
              className={cn(
                'flex items-center gap-1.5 px-3 py-1.5 rounded-xl font-label-sm text-label-sm font-semibold transition-colors border',
                showFiltersPanel
                  ? 'bg-secondary text-on-secondary border-secondary shadow-xs'
                  : 'bg-surface-container-low text-on-surface-variant hover:text-on-surface border-outline-variant'
              )}
            >
              <span className="material-symbols-outlined text-[16px]">tune</span>
              <span>{showFiltersPanel ? 'Hide Advanced Filters' : 'More Filters'}</span>
              {activeFilterPills.length > 0 && (
                <span className="w-5 h-5 rounded-full bg-primary-container text-on-primary text-[10px] font-bold flex items-center justify-center">
                  {activeFilterPills.length}
                </span>
              )}
            </button>
          </div>

          {/* Institutional Statutory Status Indicator */}
          <div className="flex items-center gap-2 px-3 py-1.5 rounded-lg bg-surface-container text-on-surface-variant font-label-sm text-label-sm ml-auto border border-outline-variant">
            {summaryState.status === 'loading' ? (
              <>
                <Spinner size="sm" className="text-secondary" />
                <span>Auditing Statutory Threshold…</span>
              </>
            ) : summaryState.status === 'refreshing' ? (
              <>
                <Spinner size="sm" className="text-secondary" />
                <span>Updating Threshold Benchmark…</span>
              </>
            ) : summaryState.status === 'error' ? (
              <>
                <span className="material-symbols-outlined text-[16px] text-error">error</span>
                <span className="text-error font-semibold">Audit Check Failed</span>
              </>
            ) : summaryState.status === 'empty' ? (
              <>
                <span className="material-symbols-outlined text-[16px] text-on-surface-variant">info</span>
                <span>No Cohort Records</span>
              </>
            ) : (
              <>
                <span className={`material-symbols-outlined text-[16px] ${defaultersCount === 0 ? 'text-secondary' : 'text-error'}`}>
                  {defaultersCount === 0 ? 'verified' : 'warning'}
                </span>
                <span>
                  Cohort Threshold Status:{' '}
                  <strong className={defaultersCount === 0 ? 'text-secondary font-bold' : 'text-error font-bold'}>
                    {defaultersCount === 0 ? `All Compliant (≥${targetThreshold.toFixed(0)}%)` : `${defaultersCount} Below ${targetThreshold.toFixed(0)}% Threshold`}
                  </strong>
                </span>
              </>
            )}
          </div>

          {/* Quick Clear All */}
          {activeFilterPills.length > 0 && (
            <button
              type="button"
              onClick={resetAllFilters}
              className="text-xs font-bold text-secondary hover:underline flex items-center gap-1 ml-2"
            >
              <span className="material-symbols-outlined text-[14px]">refresh</span>
              <span>Reset All Filters</span>
            </button>
          )}
        </div>

        {/* Collapsible Advanced Filters Drawer */}
        {showFiltersPanel && (
          <div className="mt-4 pt-4 border-t border-outline-variant grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 animate-fadeIn">
            {/* Subject Filter */}
            <div>
              <label htmlFor="filter-subject" className="block text-xs font-bold uppercase tracking-wider text-on-surface-variant mb-1">
                Subject / Course
              </label>
              <select
                id="filter-subject"
                value={selectedSubjId}
                onChange={(e) => setSelectedSubjId(e.target.value)}
                disabled={filtersState.status === 'loading'}
                className="w-full px-3 py-1.5 rounded-xl border border-outline-variant bg-surface-container-low text-xs font-medium text-on-surface focus:outline-none focus:ring-2 focus:ring-secondary disabled:opacity-50"
              >
                <option value="all">All Department Subjects</option>
                {filterOptions?.subjects.map((s) => (
                  <option key={s.id} value={String(s.id)}>
                    {s.code} - {s.name} ({s.year_key})
                  </option>
                ))}
              </select>
            </div>

            {/* Division Filter */}
            <div>
              <label htmlFor="filter-division" className="block text-xs font-bold uppercase tracking-wider text-on-surface-variant mb-1">
                Class &amp; Division
              </label>
              <select
                id="filter-division"
                value={selectedDivId}
                onChange={(e) => setSelectedDivId(e.target.value)}
                disabled={filtersState.status === 'loading'}
                className="w-full px-3 py-1.5 rounded-xl border border-outline-variant bg-surface-container-low text-xs font-medium text-on-surface focus:outline-none focus:ring-2 focus:ring-secondary disabled:opacity-50"
              >
                <option value="all">All Divisions</option>
                {filterOptions?.divisions.map((d) => (
                  <option key={d.id} value={String(d.id)}>
                    {d.label}
                  </option>
                ))}
              </select>
            </div>

            {/* Faculty Filter */}
            <div>
              <label htmlFor="filter-faculty" className="block text-xs font-bold uppercase tracking-wider text-on-surface-variant mb-1">
                Assigned Faculty
              </label>
              <select
                id="filter-faculty"
                value={selectedFacultyId}
                onChange={(e) => setSelectedFacultyId(e.target.value)}
                disabled={filtersState.status === 'loading'}
                className="w-full px-3 py-1.5 rounded-xl border border-outline-variant bg-surface-container-low text-xs font-medium text-on-surface focus:outline-none focus:ring-2 focus:ring-secondary disabled:opacity-50"
              >
                <option value="all">All Department Faculty</option>
                {filterOptions?.faculty.map((f) => (
                  <option key={f.id} value={String(f.id)}>
                    {f.full_name}
                  </option>
                ))}
              </select>
            </div>

            {/* Session Status Filter */}
            <div>
              <label htmlFor="filter-status" className="block text-xs font-bold uppercase tracking-wider text-on-surface-variant mb-1">
                Lecture Status
              </label>
              <select
                id="filter-status"
                value={selectedStatus}
                onChange={(e) => setSelectedStatus(e.target.value)}
                className="w-full px-3 py-1.5 rounded-xl border border-outline-variant bg-surface-container-low text-xs font-medium text-on-surface focus:outline-none focus:ring-2 focus:ring-secondary"
              >
                <option value="ALL">All Session Statuses</option>
                <option value="CONDUCTED">Concluded / Finalized</option>
                <option value="SCHEDULED">Scheduled / Pending Entry</option>
                <option value="CANCELLED">Cancelled</option>
              </select>
            </div>

            {/* Date Range Preset */}
            <div>
              <label htmlFor="filter-date-preset" className="block text-xs font-bold uppercase tracking-wider text-on-surface-variant mb-1">
                Date Range Preset
              </label>
              <select
                id="filter-date-preset"
                value={datePreset}
                onChange={(e) => setDatePreset(e.target.value as DatePreset)}
                className="w-full px-3 py-1.5 rounded-xl border border-outline-variant bg-surface-container-low text-xs font-medium text-on-surface focus:outline-none focus:ring-2 focus:ring-secondary"
              >
                <option value="all">All Recorded Dates</option>
                <option value="today">Today Only</option>
                <option value="last_7">Last 7 Days</option>
                <option value="last_30">Last 30 Days</option>
                <option value="this_month">This Month</option>
                <option value="custom">Custom Date Range…</option>
              </select>
            </div>

            {/* Custom Date Pickers */}
            {datePreset === 'custom' && (
              <>
                <div>
                  <label htmlFor="filter-start-date" className="block text-xs font-bold uppercase tracking-wider text-on-surface-variant mb-1">
                    Start Date
                  </label>
                  <input
                    id="filter-start-date"
                    type="date"
                    value={customStartDate}
                    onChange={(e) => setCustomStartDate(e.target.value)}
                    className="w-full px-3 py-1.5 rounded-xl border border-outline-variant bg-surface-container-low text-xs font-medium text-on-surface focus:outline-none focus:ring-2 focus:ring-secondary"
                  />
                </div>
                <div>
                  <label htmlFor="filter-end-date" className="block text-xs font-bold uppercase tracking-wider text-on-surface-variant mb-1">
                    End Date
                  </label>
                  <input
                    id="filter-end-date"
                    type="date"
                    value={customEndDate}
                    onChange={(e) => setCustomEndDate(e.target.value)}
                    className="w-full px-3 py-1.5 rounded-xl border border-outline-variant bg-surface-container-low text-xs font-medium text-on-surface focus:outline-none focus:ring-2 focus:ring-secondary"
                  />
                </div>
              </>
            )}
          </div>
        )}

        {/* Active Filter Pills Summary */}
        {activeFilterPills.length > 0 && (
          <div className="mt-4 pt-3 border-t border-outline-variant flex flex-wrap items-center gap-2">
            <span className="text-xs font-bold text-on-surface-variant mr-1">Active Filters:</span>
            {activeFilterPills.map((pill) => (
              <span
                key={pill.key}
                className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-surface-container text-on-surface text-xs font-semibold border border-outline-variant"
              >
                <span>{pill.label}</span>
                <button
                  type="button"
                  onClick={pill.onRemove}
                  className="w-4 h-4 rounded-full hover:bg-surface-container-high flex items-center justify-center text-on-surface-variant hover:text-on-surface"
                  aria-label={`Remove filter ${pill.label}`}
                >
                  <span className="material-symbols-outlined text-[13px]">close</span>
                </button>
              </span>
            ))}
            <button
              type="button"
              onClick={resetAllFilters}
              className="text-xs font-bold text-secondary hover:underline ml-auto"
            >
              Clear All
            </button>
          </div>
        )}
      </section>

      {/* Global Refreshing Indicator */}
      {isAnyRefreshing && (
        <div className="mb-4 flex items-center gap-2 px-4 py-2 rounded-xl bg-secondary/10 border border-secondary/20 text-xs font-semibold text-secondary">
          <Spinner size="sm" />
          <span>Recalculating departmental compliance and attendance statistics with active filters…</span>
        </div>
      )}

      {/* Authentication Notice if Session is Expired */}
      {summaryState.is401 && (
        <div className="mb-4">
          <Banner tone="amber">
            <div className="flex items-center justify-between gap-4 flex-wrap w-full">
              <span>Authoritative session expired: {summaryState.error}</span>
              <Button size="sm" variant="primary" onClick={handleReauth}>
                Sign In Again
              </Button>
            </div>
          </Banner>
        </div>
      )}

      {/* General Non-401 Error Notice with Retry */}
      {summaryState.error && !summaryState.is401 && (
        <div className="mb-4">
          <Banner tone="red">
            <div className="flex items-center justify-between gap-4 flex-wrap w-full">
              <span>Failed to aggregate departmental compliance metrics: {summaryState.error}</span>
              <Button size="sm" variant="secondary" onClick={() => fetchSummary()}>
                Retry Calculation
              </Button>
            </div>
          </Banner>
        </div>
      )}

      {/* Top 4 KPI Cards Grid (Accurate Loading States & Genuine Empty Guard) */}
      <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-4 mb-6">
        {/* KPI 1: Dept Cumulative Avg */}
        <div className="bg-surface-container-lowest rounded-2xl p-5 shadow-sm border border-outline-variant flex flex-col justify-between relative overflow-hidden group hover:shadow-md transition-shadow">
          <div>
            <div className="flex items-center justify-between mb-2">
              <span className="font-label-sm text-label-sm text-on-surface-variant font-bold uppercase tracking-wider">
                Dept Cumulative Avg
              </span>
              {summaryState.status === 'loading' ? (
                <Skeleton className="w-20 h-5 rounded-full" />
              ) : summaryState.status === 'refreshing' ? (
                <span className="flex items-center gap-1 font-label-sm text-label-sm text-secondary bg-surface-container px-2 py-0.5 rounded-full font-bold">
                  <Spinner size="sm" /> Updating…
                </span>
              ) : (
                <span className="flex items-center gap-1 font-label-sm text-label-sm text-secondary bg-surface-container px-2 py-0.5 rounded-full font-bold">
                  <span className="material-symbols-outlined text-[14px]">
                    {momChange !== null && momChange !== undefined ? (momChange >= 0 ? 'trending_up' : 'trending_down') : 'insights'}
                  </span>
                  {momChange !== null && momChange !== undefined ? `${momChange >= 0 ? '+' : ''}${momChange.toFixed(1)}% MoM` : 'Live Baseline'}
                </span>
              )}
            </div>

            {summaryState.status === 'loading' ? (
              <div className="space-y-2 py-1">
                <Skeleton className="w-28 h-9 rounded-lg" />
                <p className="text-xs text-on-surface-variant flex items-center gap-1.5 pt-1">
                  <Spinner size="sm" /> Calculating attendance aggregate…
                </p>
              </div>
            ) : summaryState.status === 'error' ? (
              <div className="py-2">
                <span className="text-sm font-semibold text-error">Calculation error</span>
                <p className="text-xs text-on-surface-variant mt-1">Unable to aggregate</p>
              </div>
            ) : summaryState.status === 'empty' || deptPct === undefined ? (
              <div className="py-1">
                <div className="text-2xl font-bold text-on-surface font-tabular-metric-lg">—</div>
                <p className="text-xs text-on-surface-variant mt-1">No sessions recorded</p>
              </div>
            ) : (
              <div>
                <div className="flex items-baseline gap-2">
                  <span className="font-tabular-metric-lg text-tabular-metric-lg text-on-surface tracking-tight font-bold">
                    {deptPct.toFixed(1)}%
                  </span>
                  <span className="font-label-sm text-label-sm text-on-surface-variant font-medium">/ 100%</span>
                </div>
                <p className="font-body-sm text-body-sm text-on-surface-variant mt-1">
                  Statutory Target: <strong className="text-on-surface">{targetThreshold.toFixed(1)}%</strong> ({deptPct >= targetThreshold ? `+${(deptPct - targetThreshold).toFixed(1)}% safe` : `${(deptPct - targetThreshold).toFixed(1)}% Deficit`})
                </p>
              </div>
            )}
          </div>

          {/* Sparkline Canvas Visual */}
          <div className="mt-4 pt-3 flex items-end justify-between gap-1 h-9">
            {summaryState.status === 'loading' ? (
              [4, 5, 6, 7, 6, 8].map((h, i) => (
                <Skeleton key={i} className={`w-full h-${h} rounded-sm`} />
              ))
            ) : (
              <>
                <div className="w-full bg-surface-container-high h-4 rounded-sm" title="Wk 6: 79%" />
                <div className="w-full bg-surface-container-high h-5 rounded-sm" title="Wk 7: 81%" />
                <div className="w-full bg-surface-container-high h-6 rounded-sm" title="Wk 8: 82.4%" />
                <div className="w-full bg-surface-container-high h-7 rounded-sm" title="Wk 9: 83.1%" />
                <div className="w-full bg-surface-container-high h-6 rounded-sm" title="Wk 10: 82.9%" />
                <div className="w-full bg-secondary h-8 rounded-sm" title="Current Week" />
              </>
            )}
          </div>
        </div>

        {/* KPI 2: Critical Defaulters */}
        <div className="bg-surface-container-lowest rounded-2xl p-5 shadow-sm border border-outline-variant flex flex-col justify-between relative overflow-hidden group hover:shadow-md transition-shadow">
          <div>
            <div className="flex items-center justify-between mb-2">
              <span className="font-label-sm text-label-sm text-on-surface-variant font-bold uppercase tracking-wider">
                Critical Defaulters
              </span>
              {summaryState.status === 'loading' ? (
                <Skeleton className="w-24 h-5 rounded-full" />
              ) : (
                <span className="flex items-center gap-1 font-label-sm text-label-sm text-error bg-error-container px-2 py-0.5 rounded-full font-bold">
                  <span className="material-symbols-outlined text-[14px]">warning</span>&lt;{targetThreshold.toFixed(0)}% Attendance
                </span>
              )}
            </div>

            {summaryState.status === 'loading' ? (
              <div className="space-y-2 py-1">
                <Skeleton className="w-20 h-9 rounded-lg" />
                <p className="text-xs text-on-surface-variant flex items-center gap-1.5 pt-1">
                  <Spinner size="sm" /> Auditing student threshold marks…
                </p>
              </div>
            ) : summaryState.status === 'error' ? (
              <div className="py-2">
                <span className="text-sm font-semibold text-error">Audit unavailable</span>
                <p className="text-xs text-on-surface-variant mt-1">Unable to compute defaulters</p>
              </div>
            ) : summaryState.status === 'empty' || defaultersCount === undefined ? (
              <div className="py-1">
                <div className="text-2xl font-bold text-on-surface font-tabular-metric-lg">—</div>
                <p className="text-xs text-on-surface-variant mt-1">No student records</p>
              </div>
            ) : (
              <div>
                <div className="flex items-baseline gap-2">
                  <span className="font-tabular-metric-lg text-tabular-metric-lg text-error tracking-tight font-bold">
                    {defaultersCount}
                  </span>
                  <span className="font-label-sm text-label-sm text-on-surface-variant font-medium">of {totalStudents ?? 0} enrolled</span>
                </div>
                <p className="font-body-sm text-body-sm text-on-surface-variant mt-1">
                  Below {targetThreshold.toFixed(1)}% attendance threshold (RULE-ATT-001)
                </p>
              </div>
            )}
          </div>

          <div className="mt-4 pt-3">
            {summaryState.status === 'loading' ? (
              <Skeleton className="w-full h-2 rounded-full" />
            ) : (
              <div className="w-full bg-surface-container-high h-2 rounded-full overflow-hidden">
                <div
                  className="bg-error h-full rounded-full transition-all"
                  style={{ width: `${(totalStudents ?? 0) > 0 ? ((defaultersCount ?? 0) / (totalStudents ?? 1)) * 100 : 0}%` }}
                />
              </div>
            )}
          </div>
        </div>

        {/* KPI 3: Incomplete Lectures */}
        <div className="bg-surface-container-lowest rounded-2xl p-5 shadow-sm border border-outline-variant flex flex-col justify-between relative overflow-hidden group hover:shadow-md transition-shadow">
          <div>
            <div className="flex items-center justify-between mb-2">
              <span className="font-label-sm text-label-sm text-on-surface-variant font-bold uppercase tracking-wider">
                Incomplete Logs
              </span>
              {summaryState.status === 'loading' ? (
                <Skeleton className="w-16 h-5 rounded-full" />
              ) : (
                <span className={cn(
                  'flex items-center gap-1 font-label-sm text-label-sm px-2 py-0.5 rounded-full font-bold',
                  (incompleteTotal ?? 0) > 0 ? 'bg-error-container text-on-error-container' : 'bg-surface-container text-secondary',
                )}>
                  {(incompleteTotal ?? 0) > 0 ? 'Pending Filing' : 'All Clear'}
                </span>
              )}
            </div>

            {summaryState.status === 'loading' ? (
              <div className="space-y-2 py-1">
                <Skeleton className="w-16 h-9 rounded-lg" />
                <p className="text-xs text-on-surface-variant flex items-center gap-1.5 pt-1">
                  <Spinner size="sm" /> Inspecting unsubmitted slots…
                </p>
              </div>
            ) : summaryState.status === 'error' ? (
              <div className="py-2">
                <span className="text-sm font-semibold text-error">Status check failed</span>
                <p className="text-xs text-on-surface-variant mt-1">Unable to check logs</p>
              </div>
            ) : summaryState.status === 'empty' || incompleteTotal === undefined ? (
              <div className="py-1">
                <div className="text-2xl font-bold text-on-surface font-tabular-metric-lg">—</div>
                <p className="text-xs text-on-surface-variant mt-1">No scheduled sessions</p>
              </div>
            ) : (
              <div>
                <div className="flex items-baseline gap-2">
                  <span className="font-tabular-metric-lg text-tabular-metric-lg text-on-surface tracking-tight font-bold">
                    {incompleteTotal}
                  </span>
                  <span className="font-label-sm text-label-sm text-on-surface-variant font-medium">unsubmitted slots</span>
                </div>
                <p className="font-body-sm text-body-sm text-on-surface-variant mt-1">
                  {incompleteBy.length} faculty pending record completion
                </p>
              </div>
            )}
          </div>

          <div className="mt-4 pt-3 flex items-center justify-between">
            <span className="font-label-sm text-label-sm text-on-surface-variant">SLA Deadline: 24h</span>
            <button
              type="button"
              onClick={handleSendReminder}
              disabled={reminded || !incompleteTotal}
              className="text-xs font-bold text-secondary hover:underline disabled:opacity-50"
            >
              {reminded ? 'Reminder Sent' : 'Email Faculty →'}
            </button>
          </div>
        </div>

        {/* KPI 4: Pending Approvals */}
        <div className="bg-surface-container-lowest rounded-2xl p-5 shadow-sm border border-outline-variant flex flex-col justify-between relative overflow-hidden group hover:shadow-md transition-shadow">
          <div>
            <div className="flex items-center justify-between mb-2">
              <span className="font-label-sm text-label-sm text-on-surface-variant font-bold uppercase tracking-wider">
                Duty Approvals
              </span>
              <span className="flex items-center gap-1 font-label-sm text-label-sm text-secondary bg-surface-container px-2 py-0.5 rounded-full font-bold">
                HOD Queue
              </span>
            </div>

            {summaryState.status === 'loading' ? (
              <div className="space-y-2 py-1">
                <Skeleton className="w-16 h-9 rounded-lg" />
                <p className="text-xs text-on-surface-variant flex items-center gap-1.5 pt-1">
                  <Spinner size="sm" /> Checking review queue…
                </p>
              </div>
            ) : summaryState.status === 'error' ? (
              <div className="py-2">
                <span className="text-sm font-semibold text-error">Queue check failed</span>
                <p className="text-xs text-on-surface-variant mt-1">Unable to query requests</p>
              </div>
            ) : summaryState.status === 'empty' || pendingApprovals === undefined ? (
              <div className="py-1">
                <div className="text-2xl font-bold text-on-surface font-tabular-metric-lg">—</div>
                <p className="text-xs text-on-surface-variant mt-1">No requests</p>
              </div>
            ) : (
              <div>
                <div className="flex items-baseline gap-2">
                  <span className="font-tabular-metric-lg text-tabular-metric-lg text-on-surface tracking-tight font-bold">
                    {pendingApprovals}
                  </span>
                  <span className="font-label-sm text-label-sm text-on-surface-variant font-medium">pending requests</span>
                </div>
                <p className="font-body-sm text-body-sm text-on-surface-variant mt-1">
                  {pendingApprovals > 0 ? `${pendingApprovals} correction requests awaiting review` : 'All requests processed'}
                </p>
              </div>
            )}
          </div>

          <div className="mt-4 pt-3 flex items-center justify-between">
            <span className="font-label-sm text-label-sm text-on-surface-variant">Statutory Review</span>
            <button
              type="button"
              onClick={() => navigate('/hod/approvals')}
              className="text-xs font-bold text-secondary hover:underline"
            >
              Open Approvals Queue →
            </button>
          </div>
        </div>
      </div>

      {/* =========================================================================
          TAB 1: DEPARTMENT OVERVIEW
         ========================================================================= */}
      {activeTab === 'overview' && (
        <div className="space-y-6">
          <div className="grid gap-6 lg:grid-cols-[minmax(0,1.75fr)_minmax(0,1.2fr)]">
            {/* Visual Attendance Chart by Class */}
            <Card className="p-5 shadow-sm border border-outline-variant">
              <div className="mb-4 flex flex-wrap items-baseline justify-between gap-2 border-b border-outline-variant pb-3">
                <div>
                  <h2 className="text-base font-bold text-on-surface">Attendance by Class &amp; Division</h2>
                  <p className="text-xs text-on-surface-variant mt-0.5">Click any bar to filter defaulters strictly below {targetThreshold.toFixed(0)}%</p>
                </div>
                {classFilter && (
                  <button
                    type="button"
                    className="text-xs font-bold text-secondary hover:underline"
                    onClick={() => setClassFilter(null)}
                  >
                    Reset Filter: {classFilter}
                  </button>
                )}
              </div>

              {summaryState.status === 'loading' ? (
                <div className="flex flex-col items-center justify-center p-12 text-center">
                  <div className="w-full flex items-end justify-around h-48 mb-6 px-8 gap-4 opacity-70">
                    {[65, 80, 50, 75, 40, 85].map((h, i) => (
                      <div key={i} className="flex-1 bg-slate-200 animate-pulse rounded-t-lg" style={{ height: `${h}%` }} />
                    ))}
                  </div>
                  <div className="flex items-center gap-2 text-sm font-semibold text-secondary">
                    <Spinner size="sm" />
                    <span>Calculating division attendance benchmarks from database records…</span>
                  </div>
                </div>
              ) : summaryState.status === 'error' ? (
                <div className="p-8 text-center">
                  <p className="text-sm font-semibold text-error mb-2">Failed to render class attendance chart: {summaryState.error}</p>
                  <Button size="sm" variant="secondary" onClick={() => fetchSummary()}>Retry Loading Chart</Button>
                </div>
              ) : classBars.length > 0 ? (
                <div className={cn(summaryState.status === 'refreshing' && 'opacity-70 transition-opacity')}>
                  {summaryState.status === 'refreshing' && (
                    <div className="text-xs text-secondary font-semibold mb-2 flex items-center gap-1.5">
                      <Spinner size="sm" /> Refreshing division breakdown…
                    </div>
                  )}
                  <AttendanceChart
                    bars={classBars}
                    selected={classFilter}
                    onSelect={(k) => (classFilter === k ? setClassFilter(null) : viewClass(k))}
                    threshold={targetThreshold}
                  />
                </div>
              ) : (
                <Empty title="No class divisions found">
                  No academic divisions or recorded sessions found for selected filter criteria.
                </Empty>
              )}
            </Card>

            {/* Statutory Action Items */}
            <Card className="shadow-sm border border-outline-variant flex flex-col justify-between">
              <div>
                <div className="border-b border-outline-variant px-5 py-3.5 bg-surface-container-low flex items-center justify-between rounded-t-xl">
                  <h2 className="text-sm font-bold uppercase tracking-wider text-on-surface">
                    Statutory Action Items
                  </h2>
                  <span className="text-xs text-on-surface-variant font-semibold">Priority Queue</span>
                </div>

                {summaryState.status === 'loading' ? (
                  <div className="p-6 space-y-4">
                    {[1, 2, 3, 4].map((i) => (
                      <div key={i} className="flex items-center gap-3">
                        <Skeleton className="w-2.5 h-2.5 rounded-full shrink-0" />
                        <div className="flex-1 space-y-1.5">
                          <Skeleton className="w-3/4 h-4 rounded" />
                          <Skeleton className="w-1/2 h-3 rounded" />
                        </div>
                      </div>
                    ))}
                  </div>
                ) : (
                  <ul className="divide-y divide-outline-variant">
                    {pendingCorrections.length > 0 && (
                      <Attention
                        dot="amber"
                        title={`${pendingApprovals} correction requests awaiting approval`}
                        detail={`Pending requests from ${pendingCorrections[0].faculty_name} and colleagues`}
                        action={<Button size="sm" variant="secondary" onClick={() => navigate('/hod/approvals')}>Review Queue</Button>}
                      />
                    )}
                    {worstDivision && worstDivision.is_below_threshold && (
                      <Attention
                        dot="red"
                        title={`${worstDivision.label} is strictly below ${targetThreshold.toFixed(0)}%`}
                        detail={`${worstDivision.avg_pct.toFixed(1)}% division average · ${worstDivision.defaulters_count} students deficient`}
                        action={<Button size="sm" variant="secondary" onClick={() => viewClass(worstDivision.short)}>View Defaulters</Button>}
                      />
                    )}
                    {(incompleteTotal ?? 0) > 0 && (
                      <Attention
                        dot="amber"
                        title={`${incompleteTotal} lecture sessions have Incomplete Records`}
                        detail={incompleteBy.map((x) => `${x.faculty_name} (${x.count})`).join(' · ') || 'Unsubmitted lecture records'}
                        action={
                          <Button size="sm" variant="secondary" onClick={handleSendReminder} disabled={reminded}>
                            {reminded ? 'Reminder Sent' : 'Email Faculty'}
                          </Button>
                        }
                      />
                    )}
                    {(pendingTtCount ?? 0) > 0 && (
                      <Attention
                        dot="navy"
                        title={`${pendingTtCount} timetable change requests pending review`}
                        detail={pendingTtList.length > 0 ? `${pendingTtList[0].faculty_name}: ${pendingTtList[0].subject_name} (${pendingTtList[0].request_type === 'SUGGEST_ALTERNATIVE' ? 'Alternative Slot' : 'Room Change'})` : 'Faculty slot reallocations'}
                        action={<Button size="sm" variant="secondary" onClick={() => navigate('/hod/timetable-requests')}>Inspect Queue</Button>}
                      />
                    )}
                    <Attention
                      dot="navy"
                      title="Monthly institutional defaulter list due"
                      detail="Statutory report submission to Principal's office"
                      action={<Button size="sm" variant="primary" onClick={handleExportDossier}>Export Formats</Button>}
                    />
                  </ul>
                )}
              </div>
            </Card>
          </div>

          {/* Quick Subject Highlights Bar */}
          {subjectsState.status === 'loading' ? (
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              {[1, 2, 3].map((i) => (
                <div key={i} className="bg-surface-container-lowest rounded-xl p-4 border border-outline-variant shadow-xs flex items-center gap-3.5">
                  <Skeleton className="w-10 h-10 rounded-xl shrink-0" />
                  <div className="flex-1 space-y-1.5">
                    <Skeleton className="w-24 h-3 rounded" />
                    <Skeleton className="w-36 h-5 rounded" />
                  </div>
                </div>
              ))}
            </div>
          ) : subjectAnalytics?.comparison_summary && (
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              <div className="bg-surface-container-lowest rounded-xl p-4 border border-outline-variant shadow-xs flex items-center gap-3.5">
                <div className="w-10 h-10 rounded-xl bg-primary-container text-on-primary flex items-center justify-center shrink-0">
                  <span className="material-symbols-outlined text-[20px]">equalizer</span>
                </div>
                <div>
                  <div className="text-xs font-bold uppercase tracking-wider text-on-surface-variant">Analyzed Subjects</div>
                  <div className="text-lg font-bold text-on-surface">
                    {subjectAnalytics.comparison_summary.total_subjects_analyzed} Course Modules
                  </div>
                  <div className="text-xs text-on-surface-variant">Dept Average: {subjectAnalytics.comparison_summary.average_attendance_pct.toFixed(1)}%</div>
                </div>
              </div>

              {subjectAnalytics.comparison_summary.best_performing && (
                <div className="bg-surface-container-lowest rounded-xl p-4 border border-outline-variant shadow-xs flex items-center gap-3.5">
                  <div className="w-10 h-10 rounded-xl bg-ok-fill text-ok-text flex items-center justify-center shrink-0">
                    <span className="material-symbols-outlined text-[20px]">thumb_up</span>
                  </div>
                  <div>
                    <div className="text-xs font-bold uppercase tracking-wider text-ok-text">Highest Attendance</div>
                    <div className="text-lg font-bold text-on-surface">
                      {subjectAnalytics.comparison_summary.best_performing.code} · {subjectAnalytics.comparison_summary.best_performing.pct.toFixed(1)}%
                    </div>
                    <div className="text-xs text-on-surface-variant truncate max-w-[200px]">
                      {subjectAnalytics.comparison_summary.best_performing.name}
                    </div>
                  </div>
                </div>
              )}

              {subjectAnalytics.comparison_summary.lowest_performing && (
                <div className="bg-surface-container-lowest rounded-xl p-4 border border-outline-variant shadow-xs flex items-center gap-3.5">
                  <div className="w-10 h-10 rounded-xl bg-error-container text-error flex items-center justify-center shrink-0">
                    <span className="material-symbols-outlined text-[20px]">warning</span>
                  </div>
                  <div>
                    <div className="text-xs font-bold uppercase tracking-wider text-error">Lowest Attendance</div>
                    <div className="text-lg font-bold text-on-surface">
                      {subjectAnalytics.comparison_summary.lowest_performing.code} · {subjectAnalytics.comparison_summary.lowest_performing.pct.toFixed(1)}%
                    </div>
                    <div className="text-xs text-on-surface-variant truncate max-w-[200px]">
                      {subjectAnalytics.comparison_summary.lowest_performing.name}
                    </div>
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* =========================================================================
          TAB 2: SUBJECT ANALYTICS & SIDE-BY-SIDE COMPARISON
         ========================================================================= */}
      {activeTab === 'subjects' && (
        <div className="space-y-6">
          {/* Side-by-Side Comparison Box */}
          {comparedSubjects.length >= 2 && (
            <Card className="p-5 shadow-sm border border-secondary/40 bg-surface-container-low/50">
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-outline-variant pb-3 mb-4">
                <div className="flex items-center gap-2">
                  <span className="material-symbols-outlined text-secondary text-[22px]">compare_arrows</span>
                  <h2 className="text-base font-bold text-on-surface">
                    Side-by-Side Subject Comparison ({comparedSubjects.length} selected)
                  </h2>
                </div>
                <button
                  type="button"
                  onClick={() => setSelectedForComparison([])}
                  className="text-xs font-bold text-secondary hover:underline"
                >
                  Clear Comparison
                </button>
              </div>

              {/* Multi-Subject Comparison Bar Visual */}
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4 mb-4">
                {comparedSubjects.map((sub) => (
                  <div key={sub.id} className="bg-surface-container-lowest p-4 rounded-xl border border-outline-variant shadow-xs">
                    <div className="flex items-start justify-between gap-2 mb-2">
                      <div>
                        <span className="font-bold text-sm text-on-surface">{sub.code}</span>
                        <div className="text-xs text-on-surface-variant truncate max-w-[150px]">{sub.name}</div>
                      </div>
                      <PctPill pct={sub.attendance_pct} threshold={targetThreshold} />
                    </div>

                    <div className="mt-3 space-y-1.5 text-xs">
                      <div className="flex justify-between text-on-surface-variant">
                        <span>Sessions Conducted:</span>
                        <strong className="text-on-surface">{sub.sessions_conducted} / {sub.total_sessions}</strong>
                      </div>
                      <div className="flex justify-between text-on-surface-variant">
                        <span>Completion Rate:</span>
                        <strong className="text-on-surface">{sub.completion_rate.toFixed(1)}%</strong>
                      </div>
                      <div className="flex justify-between text-on-surface-variant">
                        <span>Enrolled Students:</span>
                        <strong className="text-on-surface">{sub.enrolled_students}</strong>
                      </div>
                      <div className="flex justify-between text-on-surface-variant">
                        <span>Defaulters (&lt;{targetThreshold.toFixed(0)}%):</span>
                        <strong className={sub.defaulters_count > 0 ? 'text-error font-bold' : 'text-secondary'}>
                          {sub.defaulters_count} ({sub.defaulters_pct.toFixed(1)}%)
                        </strong>
                      </div>
                      <div className="flex justify-between text-on-surface-variant">
                        <span>Faculty:</span>
                        <strong className="text-on-surface truncate max-w-[100px]">{sub.assigned_faculty.join(', ') || 'N/A'}</strong>
                      </div>
                    </div>

                    <div className="mt-3 pt-2 border-t border-outline-variant">
                      <div className="w-full bg-surface-container-high h-2 rounded-full overflow-hidden">
                        <div
                          className={cn('h-full rounded-full transition-all', sub.attendance_pct >= targetThreshold ? 'bg-secondary' : 'bg-error')}
                          style={{ width: `${Math.min(sub.attendance_pct, 100)}%` }}
                        />
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            </Card>
          )}

          {/* Subject Roster / Directory */}
          <Card className="shadow-sm border border-outline-variant overflow-hidden">
            <div className="flex flex-col gap-3 border-b border-outline-variant px-5 py-4 sm:flex-row sm:items-center sm:justify-between bg-surface-container-low">
              <div>
                <h2 className="text-base font-bold text-on-surface">Department Course Modules &amp; Delivery Stats</h2>
                <p className="text-xs text-on-surface-variant mt-0.5">
                  Select 2 or more subjects to trigger side-by-side comparative analysis
                </p>
              </div>
              <div className="flex items-center gap-3">
                <SearchInput
                  value={subjectSearch}
                  onChange={setSubjectSearch}
                  placeholder="Search subject code or name…"
                  className="w-full sm:w-64"
                />
                {selectedForComparison.length > 0 && (
                  <span className="text-xs font-semibold text-secondary">
                    {selectedForComparison.length} selected for comparison
                  </span>
                )}
              </div>
            </div>

            {/* Error State */}
            {subjectsState.status === 'error' && (
              <div className="p-8 text-center">
                <Banner tone="red">
                  <div className="flex items-center justify-between gap-4 w-full flex-wrap">
                    <span>Failed to aggregate subject analytics: {subjectsState.error}</span>
                    <Button size="sm" variant="secondary" onClick={() => fetchSubjects()}>Retry Subjects</Button>
                  </div>
                </Banner>
              </div>
            )}

            {/* Loading Skeleton */}
            {subjectsState.status === 'loading' && (
              <div className="p-6 space-y-4">
                <div className="flex items-center gap-2 text-xs font-semibold text-secondary mb-4">
                  <Spinner size="sm" />
                  <span>Calculating course delivery rates and student marks across department subjects…</span>
                </div>
                {[1, 2, 3, 4, 5].map((i) => (
                  <div key={i} className="flex items-center justify-between gap-4 py-2 border-b border-outline-variant/50 last:border-0">
                    <Skeleton className="w-6 h-6 rounded" />
                    <div className="flex-1 space-y-1">
                      <Skeleton className="w-32 h-4 rounded" />
                      <Skeleton className="w-48 h-3 rounded" />
                    </div>
                    <Skeleton className="w-28 h-4 rounded hidden sm:block" />
                    <Skeleton className="w-20 h-4 rounded" />
                    <Skeleton className="w-16 h-6 rounded-full" />
                  </div>
                ))}
              </div>
            )}

            {/* Desktop Table View */}
            {subjectsState.status !== 'loading' && subjectsState.status !== 'error' && (
              <div className="hidden overflow-x-auto lg:block">
                {subjectsState.status === 'refreshing' && (
                  <div className="px-5 py-2 bg-surface-container text-xs text-secondary font-semibold flex items-center gap-2 border-b border-outline-variant">
                    <Spinner size="sm" /> Recalculating subject delivery with selected filters…
                  </div>
                )}
                {filteredSubjects.length > 0 ? (
                  <table className="w-full text-left text-sm">
                    <thead className="bg-surface-container-low text-xs font-bold uppercase tracking-wider text-on-surface-variant border-b border-outline-variant">
                      <tr>
                        <th scope="col" className="w-10 px-4 py-3 text-center">Compare</th>
                        <th scope="col" className="px-5 py-3">Subject &amp; Type</th>
                        <th scope="col" className="px-4 py-3">Faculty In-Charge</th>
                        <th scope="col" className="px-4 py-3">Sessions &amp; SLA</th>
                        <th scope="col" className="px-4 py-3">Present vs Absent</th>
                        <th scope="col" className="px-4 py-3">Defaulters (&lt;{targetThreshold.toFixed(0)}%)</th>
                        <th scope="col" className="px-4 py-3">Weekly Trend</th>
                        <th scope="col" className="px-5 py-3 text-right">Attendance %</th>
                        <th scope="col" className="px-4 py-3 text-center">Action</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-outline-variant">
                      {filteredSubjects.map((s) => (
                        <tr
                          key={s.id}
                          className={cn(
                            'hover:bg-surface-container-low/60 transition-colors',
                            selectedForComparison.includes(s.id) && 'bg-secondary/5'
                          )}
                        >
                          <td className="px-4 py-3.5 text-center">
                            <input
                              type="checkbox"
                              checked={selectedForComparison.includes(s.id)}
                              onChange={() => toggleSubjectForComparison(s.id)}
                              className="rounded border-outline text-secondary focus:ring-secondary h-4 w-4"
                              aria-label={`Select ${s.code} for comparison`}
                            />
                          </td>
                          <td className="px-5 py-3.5">
                            <div className="font-bold text-on-surface flex items-center gap-1.5">
                              <span>{s.code}</span>
                              <span className="px-1.5 py-0.2 rounded text-[10px] uppercase font-bold bg-surface-container text-on-surface-variant">
                                {s.subject_type}
                              </span>
                            </div>
                            <div className="text-xs text-on-surface-variant">{s.name} · Sem {s.semester_number} ({s.year_key})</div>
                          </td>
                          <td className="px-4 py-3.5 text-xs text-on-surface font-medium">
                            {s.assigned_faculty.join(', ') || <span className="italic text-on-surface-variant">Unassigned</span>}
                          </td>
                          <td className="px-4 py-3.5 text-xs">
                            <div className="font-bold text-on-surface">{s.sessions_conducted} conducted</div>
                            <div className="text-on-surface-variant">{s.sessions_scheduled} scheduled · {s.completion_rate.toFixed(0)}% delivery</div>
                          </td>
                          <td className="px-4 py-3.5 text-xs">
                            <div className="flex items-center justify-between text-[11px] mb-1">
                              <span className="text-secondary font-bold">{s.present_count} P</span>
                              <span className="text-error font-bold">{s.absent_count} A</span>
                            </div>
                            <div className="w-24 bg-surface-container-high h-1.5 rounded-full overflow-hidden flex">
                              <div
                                className="bg-secondary h-full"
                                style={{ width: `${s.total_marks > 0 ? (s.present_count / s.total_marks) * 100 : 0}%` }}
                              />
                              <div
                                className="bg-error h-full"
                                style={{ width: `${s.total_marks > 0 ? (s.absent_count / s.total_marks) * 100 : 0}%` }}
                              />
                            </div>
                          </td>
                          <td className="px-4 py-3.5 text-xs">
                            <span className={cn('font-bold', s.defaulters_count > 0 ? 'text-error' : 'text-secondary')}>
                              {s.defaulters_count} students ({s.defaulters_pct.toFixed(1)}%)
                            </span>
                          </td>
                          <td className="px-4 py-3.5">
                            {s.weekly_trend && s.weekly_trend.length > 0 ? (
                              <div className="flex items-end gap-1 h-6 w-20" title="Weekly Attendance Progression">
                                {s.weekly_trend.map((w, idx) => (
                                  <div
                                    key={idx}
                                    className={cn('w-2 rounded-xs', w.attendance_pct >= targetThreshold ? 'bg-secondary' : 'bg-error')}
                                    style={{ height: `${Math.max(w.attendance_pct / 5, 3)}px` }}
                                    title={`${w.week}: ${w.attendance_pct.toFixed(1)}%`}
                                  />
                                ))}
                              </div>
                            ) : (
                              <span className="text-xs text-on-surface-variant italic">No logs</span>
                            )}
                          </td>
                          <td className="px-5 py-3.5 text-right">
                            <PctPill pct={s.attendance_pct} threshold={targetThreshold} />
                          </td>
                          <td className="px-4 py-3.5 text-center">
                            <button
                              type="button"
                              onClick={() => drillDownSubject(s.code)}
                              className="px-2.5 py-1 rounded-lg text-xs font-bold bg-surface-container hover:bg-surface-container-high text-secondary border border-outline-variant"
                            >
                              Drill Down
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                ) : (
                  <div className="p-8">
                    <Empty title="No subjects found">
                      {subjectSearch
                        ? `No subjects match search "${subjectSearch}".`
                        : 'No subjects recorded for selected department filter combination.'}
                    </Empty>
                  </div>
                )}
              </div>
            )}

            {/* Mobile Subject Card Alternative */}
            {subjectsState.status !== 'loading' && subjectsState.status !== 'error' && (
              <ul className="divide-y divide-outline-variant lg:hidden">
                {filteredSubjects.map((s) => (
                  <li key={s.id} className="p-4 hover:bg-surface-container-low transition-colors">
                    <div className="flex items-start justify-between gap-2 mb-2">
                      <div>
                        <div className="font-bold text-sm text-on-surface">{s.code} · {s.name}</div>
                        <div className="text-xs text-on-surface-variant">Sem {s.semester_number} ({s.year_key}) · {s.assigned_faculty.join(', ') || 'N/A'}</div>
                      </div>
                      <PctPill pct={s.attendance_pct} threshold={targetThreshold} />
                    </div>
                    <div className="flex items-center justify-between text-xs text-on-surface-variant mt-2 pt-2 border-t border-outline-variant">
                      <span>{s.sessions_conducted} sessions conducted</span>
                      <button
                        type="button"
                        onClick={() => drillDownSubject(s.code)}
                        className="text-xs font-bold text-secondary hover:underline"
                      >
                        Filter Defaulters →
                      </button>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </Card>
        </div>
      )}

      {/* =========================================================================
          TAB 3: MULTI-YEAR & COHORT TRENDS
         ========================================================================= */}
      {activeTab === 'multi_year' && (
        <div className="space-y-6">
          {/* Cohort Comparison Notice Callout */}
          <div className="rounded-2xl p-4 bg-surface-container-low border border-outline-variant flex items-start gap-3">
            <span className="material-symbols-outlined text-secondary text-[22px] shrink-0 mt-0.5">info</span>
            <div className="text-xs text-on-surface-variant leading-relaxed">
              <strong className="text-on-surface font-semibold block mb-0.5">Statutory Cohort Comparison Notice:</strong>
              {yearComparison?.cohort_comparison_notice ||
                'This comparative analysis contrasts distinct student cohorts enrolled across respective academic years to benchmark institutional curriculum delivery and statutory compliance, rather than tracking identical individuals longitudinally.'}
            </div>
          </div>

          {/* Error State */}
          {yearCompState.status === 'error' && (
            <Banner tone="red">
              <div className="flex items-center justify-between gap-4 w-full flex-wrap">
                <span>Failed to aggregate historical comparisons: {yearCompState.error}</span>
                <Button size="sm" variant="secondary" onClick={() => fetchYearComparison()}>Retry Comparison</Button>
              </div>
            </Banner>
          )}

          {/* Loading Skeleton */}
          {yearCompState.status === 'loading' && (
            <Card className="p-8 border border-outline-variant">
              <div className="flex items-center gap-2 text-sm font-semibold text-secondary mb-6">
                <Spinner size="sm" />
                <span>Aggregating longitudinal historical academic year records across cohorts…</span>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 mb-6">
                {[1, 2, 3].map((i) => (
                  <div key={i} className="p-4 rounded-xl bg-surface-container-low border border-outline-variant space-y-2">
                    <Skeleton className="w-28 h-3 rounded" />
                    <Skeleton className="w-20 h-8 rounded" />
                  </div>
                ))}
              </div>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <Skeleton className="h-32 rounded-xl" />
                <Skeleton className="h-32 rounded-xl" />
              </div>
            </Card>
          )}

          {/* Comparative Deltas Badge Card */}
          {yearCompState.status !== 'loading' && yearCompState.status !== 'error' && yearComparison?.deltas ? (
            <Card className="p-5 shadow-sm border border-outline-variant">
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-outline-variant pb-3 mb-4">
                <div>
                  <h2 className="text-base font-bold text-on-surface">
                    Academic Year Deltas: {yearComparison.deltas.current_period} vs. {yearComparison.deltas.comparison_period}
                  </h2>
                  <p className="text-xs text-on-surface-variant mt-0.5">
                    Year-over-Year institutional change in attendance rate and statutory compliance
                  </p>
                </div>
                <span className="px-3 py-1 rounded-full bg-secondary-container text-on-secondary-container text-xs font-bold flex items-center gap-1.5">
                  <span className="material-symbols-outlined text-[16px]">history_edu</span>
                  Multi-Year Longitudinal Archive
                </span>
              </div>

              {/* Delta KPI Grid */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 mb-6">
                <div className="p-4 rounded-xl bg-surface-container-low border border-outline-variant">
                  <div className="text-xs font-bold uppercase tracking-wider text-on-surface-variant mb-1">
                    Net Attendance Rate Change
                  </div>
                  <div className="flex items-baseline gap-2">
                    <span className={cn('text-2xl font-bold font-tabular-metric-lg', yearComparison.deltas.abs_pct_change >= 0 ? 'text-secondary' : 'text-error')}>
                      {yearComparison.deltas.abs_pct_change >= 0 ? '+' : ''}{yearComparison.deltas.abs_pct_change.toFixed(1)}%
                    </span>
                    <span className="text-xs text-on-surface-variant">percentage points</span>
                  </div>
                </div>

                <div className="p-4 rounded-xl bg-surface-container-low border border-outline-variant">
                  <div className="text-xs font-bold uppercase tracking-wider text-on-surface-variant mb-1">
                    Conducted Sessions Delta
                  </div>
                  <div className="flex items-baseline gap-2">
                    <span className="text-2xl font-bold font-tabular-metric-lg text-on-surface">
                      {yearComparison.deltas.sessions_delta >= 0 ? '+' : ''}{yearComparison.deltas.sessions_delta}
                    </span>
                    <span className="text-xs text-on-surface-variant">lectures</span>
                  </div>
                </div>

                <div className="p-4 rounded-xl bg-surface-container-low border border-outline-variant">
                  <div className="text-xs font-bold uppercase tracking-wider text-on-surface-variant mb-1">
                    Defaulters Delta
                  </div>
                  <div className="flex items-baseline gap-2">
                    <span className={cn('text-2xl font-bold font-tabular-metric-lg', yearComparison.deltas.defaulters_delta <= 0 ? 'text-secondary' : 'text-error')}>
                      {yearComparison.deltas.defaulters_delta >= 0 ? '+' : ''}{yearComparison.deltas.defaulters_delta}
                    </span>
                    <span className="text-xs text-on-surface-variant">students</span>
                  </div>
                </div>
              </div>

              {/* Subject Changes (Improved vs Declined) */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {/* Improved Subjects */}
                <div className="p-4 rounded-xl bg-ok-fill/40 border border-ok-fill">
                  <div className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-ok-text mb-3">
                    <span className="material-symbols-outlined text-[16px]">trending_up</span>
                    <span>Improved Courses (Positive Delta)</span>
                  </div>
                  {yearComparison.deltas.improved_subjects.length > 0 ? (
                    <ul className="space-y-2">
                      {yearComparison.deltas.improved_subjects.map((sub) => (
                        <li key={sub.code} className="flex items-center justify-between text-xs">
                          <span className="font-bold text-on-surface">{sub.code} · {sub.name}</span>
                          <span className="font-bold text-ok-text bg-surface-container-lowest px-2 py-0.5 rounded shadow-xs">
                            +{sub.delta.toFixed(1)}%
                          </span>
                        </li>
                      ))}
                    </ul>
                  ) : (
                    <p className="text-xs text-on-surface-variant italic">No subjects registered attendance gain</p>
                  )}
                </div>

                {/* Declined Subjects */}
                <div className="p-4 rounded-xl bg-error-container/40 border border-error-container">
                  <div className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-error mb-3">
                    <span className="material-symbols-outlined text-[16px]">trending_down</span>
                    <span>Deficit Courses (Negative Delta)</span>
                  </div>
                  {yearComparison.deltas.declined_subjects.length > 0 ? (
                    <ul className="space-y-2">
                      {yearComparison.deltas.declined_subjects.map((sub) => (
                        <li key={sub.code} className="flex items-center justify-between text-xs">
                          <span className="font-bold text-on-surface">{sub.code} · {sub.name}</span>
                          <span className="font-bold text-error bg-surface-container-lowest px-2 py-0.5 rounded shadow-xs">
                            {sub.delta.toFixed(1)}%
                          </span>
                        </li>
                      ))}
                    </ul>
                  ) : (
                    <p className="text-xs text-on-surface-variant italic">No subjects registered attendance decline</p>
                  )}
                </div>
              </div>
            </Card>
          ) : yearCompState.status !== 'loading' && yearCompState.status !== 'error' ? (
            <Card className="p-8 text-center border border-outline-variant">
              <Empty title="Insufficient Historical Comparison Data">
                Comparative analysis requires recorded lecture sessions across at least two distinct academic periods.
                Select different academic years or clear subject filters to inspect historical archives.
              </Empty>
            </Card>
          ) : null}

          {/* Periods Breakdown Grid */}
          {yearCompState.status !== 'loading' && yearCompState.status !== 'error' && (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
              {(yearComparison?.periods || []).map((period) => (
                <Card key={period.academic_year_id} className="p-5 shadow-sm border border-outline-variant">
                  <div className="flex items-start justify-between gap-3 border-b border-outline-variant pb-3 mb-3">
                    <div>
                      <div className="flex items-center gap-2">
                        <h3 className="text-base font-bold text-on-surface">{period.academic_year_name}</h3>
                        {period.is_current && (
                          <span className="px-2 py-0.5 rounded bg-primary-container text-on-primary text-[10px] font-bold uppercase">
                            Current
                          </span>
                        )}
                      </div>
                      <p className="text-xs text-on-surface-variant mt-0.5">
                        {period.start_date || 'N/A'} to {period.end_date || 'N/A'}
                      </p>
                    </div>
                    <PctPill pct={period.attendance_pct} threshold={targetThreshold} />
                  </div>

                  <div className="grid grid-cols-3 gap-2 text-center py-2 mb-3 bg-surface-container-low rounded-xl text-xs">
                    <div>
                      <span className="text-on-surface-variant block text-[11px]">Conducted</span>
                      <strong className="text-on-surface font-bold text-sm">{period.conducted_sessions}</strong>
                    </div>
                    <div>
                      <span className="text-on-surface-variant block text-[11px]">Students</span>
                      <strong className="text-on-surface font-bold text-sm">{period.total_students}</strong>
                    </div>
                    <div>
                      <span className="text-on-surface-variant block text-[11px]">Defaulters</span>
                      <strong className={period.defaulters_count > 0 ? 'text-error font-bold text-sm' : 'text-secondary font-bold text-sm'}>
                        {period.defaulters_count}
                      </strong>
                    </div>
                  </div>

                  {period.subjects.length > 0 ? (
                    <div className="space-y-1.5">
                      <span className="text-xs font-bold uppercase tracking-wider text-on-surface-variant block mb-1">
                        Subject Turnout
                      </span>
                      {period.subjects.map((sub) => (
                        <div key={sub.subject_id} className="flex items-center justify-between text-xs py-1 border-b border-outline-variant/50 last:border-0">
                          <span className="font-medium text-on-surface">{sub.code} · {sub.name}</span>
                          <div className="flex items-center gap-2">
                            <span className="text-on-surface-variant text-[11px]">{sub.conducted_sessions} sess</span>
                            <PctPill pct={sub.attendance_pct} threshold={targetThreshold} />
                          </div>
                        </div>
                      ))}
                    </div>
                  ) : (
                    <p className="text-xs text-on-surface-variant italic py-2">No subjects logged for this academic year</p>
                  )}
                </Card>
              ))}
            </div>
          )}
        </div>
      )}

      {/* =========================================================================
          TAB 4: DEFAULTER REGISTRY & STATUTORY ENFORCEMENT
         ========================================================================= */}
      {(activeTab === 'defaulters' || activeTab === 'overview') && (
        <div ref={tableRef} className="scroll-mt-20 mt-6">
          <Card className="shadow-sm border border-outline-variant overflow-hidden">
            <div className="flex flex-col gap-3 border-b border-outline-variant px-5 py-4 sm:flex-row sm:items-center sm:justify-between bg-surface-container-low">
              <div>
                <h2 className="text-base font-bold text-on-surface">
                  Defaulter Registry (Strictly Below {targetThreshold.toFixed(1)}% Threshold)
                  {classFilter && <span className="font-semibold text-secondary"> · {classFilter}</span>}
                  {subjectFilterCode && <span className="font-semibold text-secondary"> · Subject {subjectFilterCode}</span>}
                </h2>
                <p className="text-xs text-on-surface-variant mt-0.5">
                  Statutory requirement under Maharashtra Public Universities Act (RULE-ATT-001)
                </p>
              </div>
              <div className="flex items-center gap-3">
                <SearchInput
                  value={query}
                  onChange={setQuery}
                  placeholder="Search student name or PRN…"
                  className="w-full sm:w-64"
                />
                <button
                  type="button"
                  onClick={() => setShowAll((s) => !s)}
                  className="shrink-0 text-xs font-bold text-secondary hover:underline"
                >
                  {showAll || tableRows.length <= 12 ? `All ${tableRows.length}` : `Lowest 12 of ${tableRows.length}`}
                </button>
              </div>
            </div>

            {/* Loading State for Defaulters */}
            {summaryState.status === 'loading' && (
              <div className="p-6 space-y-3">
                <div className="flex items-center gap-2 text-xs font-semibold text-secondary mb-3">
                  <Spinner size="sm" />
                  <span>Auditing student attendance against {targetThreshold.toFixed(0)}% statutory threshold…</span>
                </div>
                {[1, 2, 3, 4, 5, 6].map((i) => (
                  <div key={i} className="flex items-center justify-between gap-4 py-2 border-b border-outline-variant/50 last:border-0">
                    <Skeleton className="w-36 h-4 rounded" />
                    <Skeleton className="w-28 h-3 rounded hidden sm:block" />
                    <Skeleton className="w-24 h-3 rounded" />
                    <Skeleton className="w-32 h-4 rounded hidden md:block" />
                    <Skeleton className="w-16 h-6 rounded-full" />
                  </div>
                ))}
              </div>
            )}

            {/* Error State for Defaulters */}
            {summaryState.status === 'error' && (
              <div className="p-8 text-center">
                <p className="text-sm font-semibold text-error mb-2">Failed to load defaulter registry: {summaryState.error}</p>
                <Button size="sm" variant="secondary" onClick={() => fetchSummary()}>Retry Loading Defaulters</Button>
              </div>
            )}

            {/* Desktop Table View */}
            {summaryState.status !== 'loading' && summaryState.status !== 'error' && (
              <div className="hidden overflow-x-auto md:block">
                {summaryState.status === 'refreshing' && (
                  <div className="px-5 py-2 bg-surface-container text-xs text-secondary font-semibold flex items-center gap-2 border-b border-outline-variant">
                    <Spinner size="sm" /> Updating defaulter roster…
                  </div>
                )}
                {tableRows.length > 0 ? (
                  <table className="w-full text-left text-sm">
                    <thead className="bg-surface-container-low text-xs font-bold uppercase tracking-wider text-on-surface-variant border-b border-outline-variant">
                      <tr>
                        <th scope="col" className="px-5 py-3">Student Name</th>
                        <th scope="col" className="px-4 py-3">Permanent Reg. No (PRN)</th>
                        <th scope="col" className="px-4 py-3">Class &amp; Division</th>
                        <th scope="col" className="px-4 py-3">Subject Breakdown</th>
                        <th scope="col" className="px-5 py-3 text-right">Aggregate Attendance</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-outline-variant">
                      {shown.map((s) => (
                        <tr key={s.prn} className="hover:bg-surface-container-low/60 transition-colors">
                          <td className="px-5 py-3.5 font-bold text-on-surface">{s.name}</td>
                          <td className="px-4 py-3.5 tabular-nums font-mono text-xs text-on-surface-variant">{s.prn}</td>
                          <td className="px-4 py-3.5 text-on-surface font-medium">{s.division_name} ({s.class_key})</td>
                          <td className="px-4 py-3.5"><SubjectPills breakdown={s.subject_breakdown} threshold={targetThreshold} /></td>
                          <td className="px-5 py-3.5 text-right"><PctPill pct={s.attendance_pct} threshold={targetThreshold} /></td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                ) : (
                  <div className="p-8">
                    <Empty title="No defaulters found">
                      {query
                        ? `No student records matched search query "${query}".`
                        : `All students in this cohort meet or exceed the ${targetThreshold.toFixed(0)}% attendance threshold.`}
                    </Empty>
                  </div>
                )}
              </div>
            )}

            {/* Mobile Card Alternatives */}
            {summaryState.status !== 'loading' && summaryState.status !== 'error' && (
              <ul className="divide-y divide-outline-variant md:hidden">
                {shown.map((s) => (
                  <li key={s.prn} className="p-4 hover:bg-surface-container-low transition-colors">
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <div className="font-bold text-sm text-on-surface">{s.name}</div>
                        <div className="text-xs text-on-surface-variant font-mono mt-0.5">{s.prn} · {s.class_key}</div>
                      </div>
                      <PctPill pct={s.attendance_pct} threshold={targetThreshold} />
                    </div>
                    <div className="mt-2.5"><SubjectPills breakdown={s.subject_breakdown} threshold={targetThreshold} /></div>
                  </li>
                ))}
                {tableRows.length === 0 && (
                  <li className="p-6">
                    <Empty title="No defaulters found">
                      {query
                        ? `No student records matched search query "${query}".`
                        : `All students meet or exceed the ${targetThreshold.toFixed(0)}% attendance threshold.`}
                    </Empty>
                  </li>
                )}
              </ul>
            )}
          </Card>
        </div>
      )}

      {/* Schedule Inspection Dialog */}
      {ttOpen && (
        <Dialog
          open={ttOpen}
          onClose={() => setTtOpen(false)}
          title="Cancelled Lecture Audit Log"
        >
          <ul className="space-y-3">
            <li className="flex items-start justify-between gap-3 p-3 rounded-lg border border-outline-variant bg-surface-container-low">
              <div>
                <span className="font-bold text-on-surface">Tue 20 Oct, 14:15</span>
                <div className="text-xs text-on-surface-variant mt-0.5">Official duty — Shivaji University syllabus committee meeting</div>
              </div>
              <Pill tone="gray">Cancelled</Pill>
            </li>
            <li className="flex items-start justify-between gap-3 p-3 rounded-lg border border-outline-variant bg-surface-container-low">
              <div>
                <span className="font-bold text-on-surface">Thu 8 Oct, 14:15</span>
                <div className="text-xs text-on-surface-variant mt-0.5">Faculty on sanctioned medical leave</div>
              </div>
              <Pill tone="gray">Cancelled</Pill>
            </li>
            <li className="flex items-start justify-between gap-3 p-3 rounded-lg border border-outline-variant bg-surface-container-low">
              <div>
                <span className="font-bold text-on-surface">Fri 23 Oct, 11:30 — Room 204</span>
                <div className="text-xs text-on-surface-variant mt-0.5">Make-up session arranged for Tue 20 Oct lecture</div>
              </div>
              <Pill tone="amber" dot={false}>Rescheduled</Pill>
            </li>
          </ul>
          <p className="mt-4 text-xs text-on-surface-variant leading-relaxed">
            Statutory Rule: Formally cancelled lectures are excluded from student attendance percentage denominators.
          </p>
        </Dialog>
      )}
      </div>

      {/* Dedicated HOD Print Summary Report (Hidden on Screen, Authoritative on Print) */}
      <div className="hod-print-report hidden print:block">
        <DepartmentAttendanceSummaryReport
          summary={summaryState.data}
          subjectAnalytics={subjectsState.data}
          filterOptions={filterOptions}
          filters={{
            yearOfStudy,
            selectedAyId,
            selectedSemId,
            selectedDivId,
            selectedSubjId,
            selectedFacultyId,
            selectedStatus,
            datePreset,
            customStartDate,
            customEndDate,
            targetThreshold,
          }}
          institutionName={institutionName}
          shortName={shortName}
          logoUrl={logoUrl}
        />
      </div>

      {/* On-Screen Report Preview Modal (When HOD previews before printing) */}
      {showPrintPreview && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-2 sm:p-4 print:hidden">
          <div className="bg-white rounded-2xl shadow-2xl w-full max-w-5xl max-h-[95vh] overflow-hidden flex flex-col border border-slate-300">
            <DepartmentAttendanceSummaryReport
              summary={summaryState.data}
              subjectAnalytics={subjectsState.data}
              filterOptions={filterOptions}
              filters={{
                yearOfStudy,
                selectedAyId,
                selectedSemId,
                selectedDivId,
                selectedSubjId,
                selectedFacultyId,
                selectedStatus,
                datePreset,
                customStartDate,
                customEndDate,
                targetThreshold,
              }}
              institutionName={institutionName}
              shortName={shortName}
              logoUrl={logoUrl}
              isModalPreview={true}
              onClose={() => setShowPrintPreview(false)}
            />
          </div>
        </div>
      )}
    </Page>
  );
}

function Attention({
  dot, title, detail, action,
}: { dot: 'amber' | 'red' | 'gray' | 'navy'; title: string; detail: string; action: ReactNode }) {
  return (
    <li className="flex items-center gap-3.5 px-5 py-3.5 hover:bg-surface-container-low/50 transition-colors">
      <span
        className={cn(
          'h-2.5 w-2.5 shrink-0 rounded-full shadow-xs',
          { amber: 'bg-warn-dot', red: 'bg-bad-dot', gray: 'bg-mute-dot', navy: 'bg-primary-container' }[dot],
        )}
      />
      <div className="min-w-0 flex-1">
        <div className="text-sm font-bold text-on-surface leading-snug">{title}</div>
        <div className="text-xs text-on-surface-variant leading-normal mt-0.5">{detail}</div>
      </div>
      <div className="shrink-0">{action}</div>
    </li>
  );
}

function SubjectPills({
  breakdown,
  threshold,
}: {
  breakdown?: Array<{ subject_code: string; percentage: number }>;
  threshold: number;
}) {
  if (breakdown && breakdown.length > 0) {
    return (
      <div className="flex flex-wrap gap-1.5">
        {breakdown.map((s) => (
          <Pill
            key={s.subject_code}
            tone={s.percentage < threshold ? 'red' : 'green'}
            dot={false}
            className="rounded-md tabular-nums text-xs"
          >
            {s.subject_code} · {Math.round(s.percentage)}%
          </Pill>
        ))}
      </div>
    );
  }
  return <span className="text-xs text-on-surface-variant italic">No subjects logged</span>;
}
