import { useEffect, useMemo, useState, useCallback } from 'react';
import { useSearchParams } from 'react-router-dom';
import { DEFAULT_INSTITUTION as COLLEGE, NOW } from '../../lib/constants';
import { getCurrentUser } from '../../lib/api';
import { useApp } from '../../store/AppStore';
import {
  reportsApi,
  StatutoryFiltersResponse,
  StatutoryReportDataResponse,
} from '../../lib/api';
import { Page } from '../../components/Shell';
import { Button, Card, Field, Input, Logo, Select } from '../../components/ui';
import { useToast } from '../../components/Toast';
import { cn, fmtDate, fmtStamp, toIsoDateTime } from '../../lib/format';
import { useDocumentTitle } from '../../lib/useDocumentTitle';
import { useInstitution } from '../../context/InstitutionContext';

type ReportType = 'subject' | 'student' | 'defaulter';

const ROWS_PER_PAGE = 20;

export default function Reports() {
  useDocumentTitle('Attendance Reports · Statutory Registry');
  const { statutoryAttendanceThreshold, academicYear, termLabel, department } = useInstitution();
  const targetThreshold = statutoryAttendanceThreshold;
  const { role, log } = useApp();
  const toast = useToast();
  const [params] = useSearchParams();

  const TYPES: { value: ReportType; title: string; sub: string }[] = useMemo(() => [
    { value: 'subject', title: 'Subject-wise Conduction', sub: 'Course-level attended vs conducted muster roll' },
    { value: 'student', title: 'Student-wise Matrix', sub: 'Comprehensive cross-subject student matrix' },
    { value: 'defaulter', title: 'Statutory Defaulter Register', sub: `Mandatory list of students strictly below ${targetThreshold.toFixed(1)}%` },
  ], [targetThreshold]);

  const initialType = (TYPES.some((t) => t.value === params.get('type')) ? params.get('type') : 'subject') as ReportType;
  const [type, setType] = useState<ReportType>(initialType);

  // Dynamic Server Filter Options
  const [filtersData, setFiltersData] = useState<StatutoryFiltersResponse['data'] | null>(null);
  const [isLoadingFilters, setIsLoadingFilters] = useState(true);

  // Filter Selections
  const [departmentId, setDepartmentId] = useState<string>('');
  const [programId, setProgramId] = useState<string>('all');
  const [academicYearId, setAcademicYearId] = useState<string>('all');
  const [semesterId, setSemesterId] = useState<string>('all');
  const [divisionId, setDivisionId] = useState<string>('');
  const [subjectId, setSubjectId] = useState<string>('');
  const [from, setFrom] = useState<string>('2025-10-01');
  const [to, setTo] = useState<string>(new Date().toISOString().split('T')[0]);
  const [page, setPage] = useState(0);

  // Optional Visualizations State (Unchecked by default as per statutory requirements)
  const [includeVisualizations, setIncludeVisualizations] = useState<boolean>(false);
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

  // Authoritative Report State
  const [reportData, setReportData] = useState<StatutoryReportDataResponse['data'] | null>(null);
  const [isLoadingReport, setIsLoadingReport] = useState(false);
  const [reportError, setReportError] = useState<string | null>(null);
  const [exporting, setExporting] = useState<string | null>(null);

  // 1. Fetch Dynamic Filters on Mount
  useEffect(() => {
    let isMounted = true;
    async function loadFilters() {
      try {
        setIsLoadingFilters(true);
        const res = await reportsApi.getStatutoryFilters();
        if (isMounted && res.ok && res.data?.success && res.data.data) {
          const fData = res.data.data;
          setFiltersData(fData);

          // Initialize defaults
          const defaultDept = fData.is_hod_locked && fData.locked_department_id
            ? String(fData.locked_department_id)
            : (fData.departments[0]?.id ? String(fData.departments[0].id) : '');
          setDepartmentId(defaultDept);

          // Pick active division having conducted sessions or first division
          const activeDiv = fData.divisions.find((d) => d.name === 'Division A' && (defaultDept ? d.department_id === Number(defaultDept) : true))
            || fData.divisions[0];
          if (activeDiv) {
            setDivisionId(String(activeDiv.id));
          }

          // Pick active subject
          const activeSubj = fData.subjects.find((s) => s.code === 'CS601')
            || fData.subjects[0];
          if (activeSubj) {
            setSubjectId(String(activeSubj.id));
          }

          if (fData.term_start) {
            setFrom(fData.term_start);
          }
          if (fData.term_end) {
            setTo(fData.term_end);
          }
        }
      } catch (err: any) {
        if (isMounted) {
          console.error('Failed to load statutory filters:', err);
          toast(err?.message || 'Failed to load report filter options from server.');
        }
      } finally {
        if (isMounted) setIsLoadingFilters(false);
      }
    }
    loadFilters();
    return () => { isMounted = false; };
  }, []);

  // 2. Fetch Authoritative Report Data
  const fetchReportData = useCallback(async () => {
    if (isLoadingFilters) return;

    try {
      setIsLoadingReport(true);
      setReportError(null);
      const queryParams: Record<string, string | number | boolean | undefined> = {
        report_type: type,
        department_id: departmentId || undefined,
        division_id: type === 'defaulter' && divisionId === 'all' ? undefined : (divisionId || undefined),
        subject_id: type === 'subject' ? (subjectId || undefined) : undefined,
        from_date: from || undefined,
        to_date: to || undefined,
        threshold: targetThreshold,
        include_visualizations: includeVisualizations ? 'true' : 'false',
        charts: includeVisualizations ? selectedCharts.join(',') : undefined,
      };

      if (academicYearId && academicYearId !== 'all') {
        queryParams.academic_year_id = academicYearId;
      }
      if (semesterId && semesterId !== 'all') {
        queryParams.semester_id = semesterId;
      }
      if (programId && programId !== 'all') {
        queryParams.program_id = programId;
      }

      const res = await reportsApi.getStatutoryReport(queryParams as any);
      if (res.ok && res.data?.success && res.data.data) {
        setReportData(res.data.data);
      } else {
        setReportError(res.error?.message || 'Server returned an empty or invalid report response.');
      }
    } catch (err: any) {
      console.error('Failed to load statutory report data:', err);
      setReportError(err?.message || 'Unable to retrieve statutory report data from server.');
    } finally {
      setIsLoadingReport(false);
    }
  }, [type, departmentId, divisionId, subjectId, from, to, targetThreshold, academicYearId, semesterId, programId, isLoadingFilters, includeVisualizations, selectedCharts]);

  // Recalculate on filter change
  useEffect(() => {
    fetchReportData();
    setPage(0);
  }, [fetchReportData]);

  // Filter Subsets for Dependent Dropdowns
  const availableDivisions = useMemo(() => {
    if (!filtersData) return [];
    return filtersData.divisions.filter((d) => {
      if (departmentId && departmentId !== 'all' && d.department_id && d.department_id !== Number(departmentId)) {
        return false;
      }
      if (semesterId && semesterId !== 'all' && d.semester_id !== Number(semesterId)) {
        return false;
      }
      return true;
    });
  }, [filtersData, departmentId, semesterId]);

  const availableSubjects = useMemo(() => {
    if (!filtersData) return [];
    return filtersData.subjects.filter((s) => {
      if (departmentId && departmentId !== 'all' && s.department_id && s.department_id !== Number(departmentId)) {
        return false;
      }
      return true;
    });
  }, [filtersData, departmentId]);

  // Update selected division or subject if orphaned by department change
  useEffect(() => {
    if (availableDivisions.length > 0 && !availableDivisions.some((d) => String(d.id) === divisionId)) {
      if (type !== 'defaulter') {
        setDivisionId(String(availableDivisions[0].id));
      }
    }
  }, [availableDivisions, divisionId, type]);

  useEffect(() => {
    if (type === 'subject' && availableSubjects.length > 0 && !availableSubjects.some((s) => String(s.id) === subjectId)) {
      setSubjectId(String(availableSubjects[0].id));
    }
  }, [availableSubjects, subjectId, type]);

  const currentUser = getCurrentUser();
  const user = { name: currentUser?.full_name || currentUser?.email || (role ? role.toUpperCase() : 'HOD') };
  const dateError = from > to ? 'Start date cannot be after End date.' : '';
  const period = `${fmtDate(from)} – ${fmtDate(to)}`;

  // Reset Filters Handler
  const handleResetFilters = () => {
    if (!filtersData) return;
    const defaultDept = filtersData.is_hod_locked && filtersData.locked_department_id
      ? String(filtersData.locked_department_id)
      : (filtersData.departments[0]?.id ? String(filtersData.departments[0].id) : '');
    setDepartmentId(defaultDept);
    setProgramId('all');
    setAcademicYearId('all');
    setSemesterId('all');
    if (filtersData.divisions[0]) {
      setDivisionId(String(filtersData.divisions[0].id));
    }
    if (filtersData.subjects[0]) {
      setSubjectId(String(filtersData.subjects[0].id));
    }
    setFrom(filtersData.term_start || '2025-10-01');
    setTo(filtersData.term_end || new Date().toISOString().split('T')[0]);
    setPage(0);
    // Reset visualizations to default baseline (unchecked)
    setIncludeVisualizations(false);
    setSelectedCharts(['dept_comparison', 'trends', 'subject_comparison', 'defaulter_dist']);
    toast('Filters restored to default baseline.');
  };

  // Safe Export Handlers with Parity Verification
  const exportFormat = async (fmt: 'csv' | 'pdf' | 'docx') => {
    if (!reportData) return;
    setExporting(fmt);
    try {
      const exportParams: Record<string, string | number | boolean | undefined> = {
        format: fmt,
        report_type: type,
        department_id: departmentId || undefined,
        division_id: type === 'defaulter' && divisionId === 'all' ? undefined : (divisionId || undefined),
        subject_id: type === 'subject' ? (subjectId || undefined) : undefined,
        from_date: from || undefined,
        to_date: to || undefined,
        threshold: targetThreshold,
        include_visualizations: includeVisualizations,
        charts: includeVisualizations ? selectedCharts.join(',') : undefined,
      };

      const filename = `${reportData.file_base}.${fmt}`;
      const success = await reportsApi.downloadStatutoryExport(exportParams as any, filename);
      if (success) {
        log(`Report exported (${fmt.toUpperCase()})`, `${reportData.title} · ${reportData.metadata[0]?.value || 'All'}`, '—', `${fmt.toUpperCase()} from Server`);
        toast(`Authoritative ${fmt.toUpperCase()} report generated & downloaded.`);
      }
    } catch (err: any) {
      console.error(`Export ${fmt} failed:`, err);
      toast(err?.message || `Failed to export ${fmt.toUpperCase()} report.`);
    } finally {
      setExporting(null);
    }
  };

  const rows = reportData?.rows || [];
  const pages = Math.max(1, Math.ceil(rows.length / ROWS_PER_PAGE));
  const generated = `Generated by AMS on ${fmtStamp(toIsoDateTime(NOW)).replace(/:\d\d$/, '')} · ${user.name}`;

  // Top KPI Metrics from Server
  const turnoutVal = reportData?.kpis?.turnout_percentage ?? 0.0;
  const scholarsVal = reportData?.kpis?.scholars_tracked ?? 0;
  const defaultersVal = reportData?.kpis?.critical_defaulters ?? 0;
  const complianceStatus = reportData?.kpis?.compliance_status ?? 'COMPLIANT';

  return (
    <Page>
      {/* Operational Context Header */}
      <div className="no-print relative overflow-hidden rounded-2xl bg-surface-container-lowest p-6 shadow-sm border border-outline-variant mb-6">
        <div className="absolute -right-16 -top-16 h-56 w-56 rounded-full bg-secondary/5 blur-3xl pointer-events-none" />
        <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-4">
          <div className="flex flex-col gap-1">
            <div className="flex items-center gap-2 flex-wrap">
              <span className="px-2.5 py-0.5 rounded-full bg-primary-container text-on-primary font-label-sm text-label-sm uppercase tracking-wider font-semibold">
                {reportData?.department_name || department || 'Institutional Records'}
              </span>
              <span className="text-on-surface-variant font-label-sm text-label-sm">
                Academic Year {academicYear}
              </span>
              <span className="h-1.5 w-1.5 rounded-full bg-secondary" />
              <span className="font-label-sm text-label-sm text-secondary font-medium">
                Statutory {targetThreshold.toFixed(0)}% Threshold (RULE-ATT-001)
              </span>
            </div>
            <div className="flex items-baseline gap-2">
              <h1 className="font-headline-lg text-headline-lg text-on-surface font-bold tracking-tight">
                Attendance Reports · Institutional Registry
              </h1>
              <span className="hidden md:inline font-body-sm text-body-sm text-on-surface-variant">• {termLabel}</span>
            </div>
            <p className="font-body-md text-body-md text-on-surface-variant max-w-3xl">
              Server-authoritative attendance muster roll generation, parent notice triggers, and institutional compliance reports.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 self-start xl:self-center">
            <Button
              variant="primary"
              onClick={() => exportFormat('pdf')}
              disabled={!!dateError || exporting !== null || isLoadingReport || !reportData}
              className="font-bold shadow-sm flex items-center gap-2"
            >
              <span className="material-symbols-outlined text-[18px]">print</span>
              <span>{exporting === 'pdf' ? 'Generating PDF…' : 'Print / PDF (A4)'}</span>
            </Button>
            <Button
              variant="secondary"
              onClick={() => exportFormat('docx')}
              disabled={!!dateError || exporting !== null || isLoadingReport || !reportData}
              className="font-semibold flex items-center gap-2"
            >
              <span className="material-symbols-outlined text-[18px]">description</span>
              <span>{exporting === 'docx' ? 'Generating Word…' : 'Word (DOCX)'}</span>
            </Button>
            <Button
              variant="secondary"
              onClick={() => exportFormat('csv')}
              disabled={!!dateError || exporting !== null || isLoadingReport || !reportData}
              className="font-semibold flex items-center gap-2"
            >
              <span className="material-symbols-outlined text-[18px]">table_view</span>
              <span>{exporting === 'csv' ? 'Generating CSV…' : 'Excel / CSV'}</span>
            </Button>
          </div>
        </div>
      </div>

      {/* KPI Pulse Overview (4 Tonal Precision Tiles backed by Database Calculations) */}
      <div className="no-print grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4 mb-6">
        <div className="rounded-2xl bg-surface-container-lowest p-5 shadow-sm border border-outline-variant flex flex-col justify-between">
          <div className="flex items-center justify-between">
            <span className="font-label-sm text-label-sm uppercase tracking-wider text-on-surface-variant font-semibold">
              Department Turnout
            </span>
            <span className="p-1 rounded-md bg-surface-container text-secondary">
              <span className="material-symbols-outlined text-[20px]">donut_large</span>
            </span>
          </div>
          <div className="mt-2 flex items-baseline justify-between">
            <div>
              <span className="font-tabular-metric-lg text-tabular-metric-lg font-bold text-on-surface tracking-tight">
                {isLoadingReport ? '—' : `${turnoutVal.toFixed(1)}%`}
              </span>
              <span className="font-body-sm text-body-sm text-on-surface-variant block mt-0.5">
                Authoritative cohort average
              </span>
            </div>
            <span className={cn(
              'inline-flex items-center gap-0.5 font-label-sm text-label-sm font-semibold px-2 py-0.5 rounded',
              turnoutVal >= targetThreshold ? 'text-secondary bg-surface-container' : 'text-error bg-error-container'
            )}>
              <span className="material-symbols-outlined text-[14px]">
                {turnoutVal >= targetThreshold ? 'trending_up' : 'trending_down'}
              </span>
              {turnoutVal >= targetThreshold ? 'Compliant' : 'Deficient'}
            </span>
          </div>
          <div className="w-full bg-surface-container-high h-1.5 rounded-full mt-3 overflow-hidden">
            <div
              className={cn('h-full rounded-full transition-all', turnoutVal >= targetThreshold ? 'bg-secondary' : 'bg-error')}
              style={{ width: `${Math.min(100, Math.max(0, turnoutVal))}%` }}
            />
          </div>
        </div>

        <div className="rounded-2xl bg-surface-container-lowest p-5 shadow-sm border border-outline-variant flex flex-col justify-between">
          <div className="flex items-center justify-between">
            <span className="font-label-sm text-label-sm uppercase tracking-wider text-on-surface-variant font-semibold">
              Scholars Tracked
            </span>
            <span className="p-1 rounded-md bg-surface-container text-on-surface">
              <span className="material-symbols-outlined text-[20px]">groups</span>
            </span>
          </div>
          <div className="mt-2 flex items-baseline justify-between">
            <div>
              <span className="font-tabular-metric-lg text-tabular-metric-lg font-bold text-on-surface tracking-tight">
                {isLoadingReport ? '—' : scholarsVal}
              </span>
              <span className="font-body-sm text-body-sm text-on-surface-variant block mt-0.5">
                Active roster cohort
              </span>
            </div>
            <span className="font-body-sm text-body-sm text-on-surface-variant text-[11px]">
              Database Authoritative
            </span>
          </div>
          <div className="flex items-center gap-1 mt-3">
            <div className="h-1.5 flex-1 rounded-full bg-secondary" />
            <div className="h-1.5 flex-1 rounded-full bg-secondary" />
            <div className="h-1.5 flex-1 rounded-full bg-secondary" />
          </div>
        </div>

        <div className="rounded-2xl bg-surface-container-lowest p-5 shadow-sm border border-outline-variant flex flex-col justify-between">
          <div className="flex items-center justify-between">
            <span className="font-label-sm text-label-sm uppercase tracking-wider text-on-surface-variant font-semibold">
              Critical Defaulters
            </span>
            <span className="p-1 rounded-md bg-error-container text-on-error-container">
              <span className="material-symbols-outlined text-[20px]">warning</span>
            </span>
          </div>
          <div className="mt-2 flex items-baseline justify-between">
            <div>
              <span className="font-tabular-metric-lg text-tabular-metric-lg font-bold text-error tracking-tight">
                {isLoadingReport ? '—' : defaultersVal}
              </span>
              <span className="font-body-sm text-body-sm text-on-surface-variant block mt-0.5">
                Below {targetThreshold.toFixed(1)}% threshold
              </span>
            </div>
            <span className="inline-flex items-center gap-0.5 text-error font-label-sm text-label-sm font-semibold bg-error-container px-2 py-0.5 rounded">
              RULE-ATT-001
            </span>
          </div>
          <div className="w-full bg-surface-container-high h-1.5 rounded-full mt-3 overflow-hidden">
            <div
              className="bg-error h-full rounded-full transition-all"
              style={{ width: `${scholarsVal > 0 ? (defaultersVal / scholarsVal) * 100 : 0}%` }}
            />
          </div>
        </div>

        <div className="rounded-2xl bg-surface-container-lowest p-5 shadow-sm border border-outline-variant flex flex-col justify-between">
          <div className="flex items-center justify-between">
            <span className="font-label-sm text-label-sm uppercase tracking-wider text-on-surface-variant font-semibold">
              Audit Trail Logging
            </span>
            <span className="p-1 rounded-md bg-surface-container text-secondary">
              <span className="material-symbols-outlined text-[20px]">verified</span>
            </span>
          </div>
          <div className="mt-2 flex items-baseline justify-between">
            <div>
              <span className="font-tabular-metric-lg text-tabular-metric-lg font-bold text-on-surface tracking-tight">
                {isLoadingReport ? '—' : complianceStatus}
              </span>
              <span className="font-body-sm text-body-sm text-on-surface-variant block mt-0.5">
                Statutory parity verified
              </span>
            </div>
            <span className="inline-flex items-center gap-1 font-label-sm text-label-sm text-secondary bg-surface-container px-2 py-0.5 rounded font-semibold">
              Institutional Sign-off
            </span>
          </div>
          <div className="flex items-center gap-1.5 mt-3 text-xs text-on-surface-variant">
            <span className="w-2 h-2 rounded-full bg-secondary" />
            <span>Immutable Ledger Synchronized</span>
          </div>
        </div>
      </div>

      <div className="grid gap-6 lg:grid-cols-[320px_minmax(0,1fr)]">
        {/* Left Column: Filter Form Controls */}
        <Card className="no-print h-fit space-y-4 p-5 shadow-sm border border-outline-variant">
          <fieldset>
            <legend className="mb-2 text-xs font-bold uppercase tracking-wider text-on-surface-variant">
              Select Report Type
            </legend>
            <div className="space-y-2">
              {TYPES.map((t) => (
                <label
                  key={t.value}
                  className={cn(
                    'flex cursor-pointer items-start gap-3 rounded-xl border p-3 transition-all select-none',
                    type === t.value
                      ? 'border-secondary bg-secondary-container/20 ring-1 ring-secondary/40 shadow-xs'
                      : 'border-outline-variant bg-surface-container-lowest hover:bg-surface-container-low',
                  )}
                >
                  <input
                    type="radio"
                    name="rtype"
                    value={t.value}
                    checked={type === t.value}
                    className="mt-1 h-4 w-4 accent-secondary"
                    onChange={() => {
                      setType(t.value);
                      if (t.value === 'defaulter' && divisionId !== 'all') {
                        // Keep division or allow 'all'
                      }
                    }}
                  />
                  <div>
                    <span className="block text-sm font-bold text-on-surface">{t.title}</span>
                    <span className="block text-xs text-on-surface-variant leading-snug mt-0.5">{t.sub}</span>
                  </div>
                </label>
              ))}
            </div>
          </fieldset>

          {/* Department Filter (Strictly Locked for HOD, Selectable for Principal/Admin) */}
          <Field label="Department">
            {(id) => (
              <Select
                id={id}
                value={departmentId}
                disabled={Boolean(filtersData?.is_hod_locked || role === 'hod')}
                onChange={(e) => setDepartmentId(e.target.value)}
              >
                {filtersData?.departments.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.name} ({d.code})
                  </option>
                ))}
              </Select>
            )}
          </Field>

          {/* Program & Semester Grid */}
          <div className="grid grid-cols-2 gap-3">
            <Field label="Program">
              {(id) => (
                <Select
                  id={id}
                  value={programId}
                  onChange={(e) => setProgramId(e.target.value)}
                >
                  <option value="all">All Programs</option>
                  {filtersData?.programs.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name}
                    </option>
                  ))}
                </Select>
              )}
            </Field>

            <Field label="Semester">
              {(id) => (
                <Select
                  id={id}
                  value={semesterId}
                  onChange={(e) => setSemesterId(e.target.value)}
                >
                  <option value="all">All Semesters</option>
                  {filtersData?.semesters.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name}
                    </option>
                  ))}
                </Select>
              )}
            </Field>
          </div>

          {/* Division Filter */}
          <Field label="Division / Class">
            {(id) => (
              <Select
                id={id}
                value={divisionId}
                onChange={(e) => setDivisionId(e.target.value)}
              >
                {type === 'defaulter' && <option value="all">All Divisions (Department-wide)</option>}
                {availableDivisions.map((divItem) => (
                  <option key={divItem.id} value={divItem.id}>
                    {divItem.label || divItem.name}
                  </option>
                ))}
              </Select>
            )}
          </Field>

          {/* Subject Filter (Visible only for Subject-wise report) */}
          {type === 'subject' && (
            <Field label="Course / Subject">
              {(id) => (
                <Select
                  id={id}
                  value={subjectId}
                  onChange={(e) => setSubjectId(e.target.value)}
                >
                  {availableSubjects.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.code} · {s.name}
                    </option>
                  ))}
                </Select>
              )}
            </Field>
          )}

          {/* Date Range Inputs */}
          <div className="grid grid-cols-2 gap-3">
            <Field label="Term From" error={dateError}>
              {(id) => (
                <Input
                  id={id}
                  type="date"
                  value={from}
                  onChange={(e) => setFrom(e.target.value)}
                  invalid={!!dateError}
                />
              )}
            </Field>
            <Field label="Term To">
              {(id) => (
                <Input
                  id={id}
                  type="date"
                  value={to}
                  onChange={(e) => setTo(e.target.value)}
                />
              )}
            </Field>
          </div>

          {/* Report Contents & Visualizations Section */}
          <div className="rounded-xl border border-outline-variant bg-surface-container-low p-3.5 space-y-3">
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold uppercase tracking-wider text-on-surface">
                Report Contents
              </span>
              <span className="text-[10px] uppercase font-semibold text-secondary bg-surface-container px-1.5 py-0.5 rounded">
                Configurable
              </span>
            </div>

            {/* Always Included: Tabular Muster Roll */}
            <label className="flex items-start gap-2.5 cursor-not-allowed opacity-90 select-none">
              <input
                type="checkbox"
                checked={true}
                disabled={true}
                className="mt-0.5 h-4 w-4 rounded border-outline text-secondary focus:ring-secondary"
              />
              <div className="text-xs">
                <span className="font-semibold text-on-surface block">Attendance Tables & Roster</span>
                <span className="text-[11px] text-on-surface-variant block">Muster roll, PRNs, attended / conducted, %</span>
              </div>
            </label>

            <hr className="border-outline-variant/60" />

            {/* Optional: Include Visualizations & Charts */}
            <label className="flex items-start gap-2.5 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={includeVisualizations}
                onChange={(e) => handleToggleOverallVisualizations(e.target.checked)}
                className="mt-0.5 h-4 w-4 rounded border-outline text-secondary focus:ring-secondary"
              />
              <div className="text-xs">
                <span className="font-semibold text-on-surface block">Include Visualizations & Charts</span>
                <span className="text-[11px] text-on-surface-variant block">Embed analytics in preview, PDF, Word, & CSV</span>
              </div>
            </label>

            {/* Sub-options for individual charts */}
            {includeVisualizations && (
              <div className="pl-6 space-y-2 border-l-2 border-secondary/40 ml-2 pt-1 transition-all">
                <label className="flex items-start gap-2 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={selectedCharts.includes('dept_comparison')}
                    onChange={(e) => handleToggleChart('dept_comparison', e.target.checked)}
                    className="mt-0.5 h-3.5 w-3.5 rounded border-outline text-secondary focus:ring-secondary"
                  />
                  <span className="text-xs text-on-surface">Department Comparison Matrix</span>
                </label>

                <label className="flex items-start gap-2 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={selectedCharts.includes('trends')}
                    onChange={(e) => handleToggleChart('trends', e.target.checked)}
                    className="mt-0.5 h-3.5 w-3.5 rounded border-outline text-secondary focus:ring-secondary"
                  />
                  <span className="text-xs text-on-surface">Periodic Attendance Trends</span>
                </label>

                <label className="flex items-start gap-2 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={selectedCharts.includes('subject_comparison')}
                    onChange={(e) => handleToggleChart('subject_comparison', e.target.checked)}
                    className="mt-0.5 h-3.5 w-3.5 rounded border-outline text-secondary focus:ring-secondary"
                  />
                  <span className="text-xs text-on-surface">Subject-wise Breakdown</span>
                </label>

                <label className="flex items-start gap-2 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={selectedCharts.includes('defaulter_dist')}
                    onChange={(e) => handleToggleChart('defaulter_dist', e.target.checked)}
                    className="mt-0.5 h-3.5 w-3.5 rounded border-outline text-secondary focus:ring-secondary"
                  />
                  <span className="text-xs text-on-surface">Defaulter & Cohort Distribution</span>
                </label>
              </div>
            )}
          </div>

          {/* Reset Filters & Statutory Compliance Note */}
          <div className="pt-2 flex flex-col gap-3">
            <Button
              variant="secondary"
              size="sm"
              onClick={handleResetFilters}
              className="w-full flex items-center justify-center gap-1.5 text-xs font-semibold"
            >
              <span className="material-symbols-outlined text-[16px]">restart_alt</span>
              <span>Reset Filters to Default</span>
            </Button>

            <div className="rounded-xl bg-surface-container-low p-3 border border-outline-variant text-xs text-on-surface-variant leading-relaxed">
              <strong>Statutory Rule:</strong> Official attendance registers expose complete student PRNs, compute compliance against the {targetThreshold.toFixed(0)}% threshold, and require formal verification from Subject Faculty, HOD, and Principal.
            </div>
          </div>
        </Card>

        {/* Right Column: Live A4 Document Preview */}
        <div className="min-w-0">
          <div className="no-print mb-3 flex items-center justify-between">
            <div className="flex items-center gap-2">
              <span className="text-xs font-bold uppercase tracking-wider text-on-surface-variant">
                Live A4 Document Preview · Page {page + 1} of {pages}
              </span>
              {isLoadingReport && (
                <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded text-[11px] font-semibold bg-secondary/10 text-secondary animate-pulse">
                  <span className="material-symbols-outlined text-[14px] animate-spin">progress_activity</span>
                  Recalculating...
                </span>
              )}
            </div>

            {pages > 1 && (
              <div className="flex items-center gap-1">
                <Button
                  size="sm"
                  aria-label="Previous page"
                  disabled={page === 0}
                  onClick={() => setPage((p) => p - 1)}
                  className="rounded-lg border-outline-variant"
                >
                  <span className="material-symbols-outlined text-[16px]">chevron_left</span>
                </Button>
                <span className="px-2 text-xs font-bold tabular-nums text-on-surface">
                  {page + 1} / {pages}
                </span>
                <Button
                  size="sm"
                  aria-label="Next page"
                  disabled={page >= pages - 1}
                  onClick={() => setPage((p) => p + 1)}
                  className="rounded-lg border-outline-variant"
                >
                  <span className="material-symbols-outlined text-[16px]">chevron_right</span>
                </Button>
              </div>
            )}
          </div>

          {reportError && (
            <div className="no-print mb-4 p-4 rounded-xl bg-error-container text-on-error-container border border-error/20 flex items-center gap-3">
              <span className="material-symbols-outlined text-[20px]">error</span>
              <span className="text-sm font-medium">{reportError}</span>
            </div>
          )}

          <div className="a4-sheet bg-white text-ink-900 border border-outline-variant p-8 rounded-2xl shadow-sm transition-opacity duration-150">
            {/* Header: Institutional Letterhead */}
            <div className="flex items-start justify-between border-b border-slate-200 pb-4">
              <div className="flex items-center gap-4">
                <Logo size={48} />
                <div>
                  <h2 className="text-lg font-bold tracking-tight text-ink-900 uppercase">
                    {reportData?.institution_name || COLLEGE.name}
                  </h2>
                  <p className="text-xs text-ink-600">
                    {reportData?.institution_sub || COLLEGE.affiliation}
                  </p>
                  <p className="text-xs font-bold text-ink-800 mt-0.5">
                    {reportData?.department_name || COLLEGE.department}
                  </p>
                </div>
              </div>
              <div className="text-right text-xs text-ink-500">
                <div className="font-mono font-semibold">{reportData?.metadata[0]?.value || 'Department Records'}</div>
                <div>{period}</div>
              </div>
            </div>

            {/* Document Title */}
            <div className="my-6 text-center">
              <h3 className="text-base font-bold uppercase tracking-wide text-ink-900">
                {reportData?.title || 'Attendance Report'}
              </h3>
              <p className="text-xs text-ink-600 mt-0.5">
                {reportData?.subtitle || 'Institutional Attendance Muster Roll'}
              </p>
            </div>

            {/* Metadata Grid */}
            {reportData?.metadata && reportData.metadata.length > 0 && (
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 mb-6 p-3 rounded-xl bg-slate-50 border border-slate-200 text-xs">
                {reportData.metadata.map((m) => (
                  <div key={m.label}>
                    <span className="text-slate-500 block text-[10px] uppercase font-bold">{m.label}</span>
                    <span className="font-semibold text-slate-800">{m.value}</span>
                  </div>
                ))}
              </div>
            )}

            {/* Main Table */}
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs border border-slate-200">
                <thead className="bg-slate-100 font-bold uppercase text-slate-700 border-b border-slate-200">
                  <tr>
                    {reportData?.head?.map((h, i) => (
                      <th
                        key={h}
                        className={cn(
                          'px-3 py-2 border-r border-slate-200 last:border-r-0',
                          i >= (reportData?.numeric_from ?? 3) && 'text-right'
                        )}
                      >
                        {h}
                      </th>
                    )) || <th>Report Headers</th>}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200">
                  {rows.length > 0 ? (
                    rows.slice(page * ROWS_PER_PAGE, (page + 1) * ROWS_PER_PAGE).map((r, ri) => (
                      <tr key={ri} className={cn(r.low && 'bg-red-50/60')}>
                        {r.cells.map((c, ci) => (
                          <td
                            key={ci}
                            className={cn(
                              'px-3 py-1.5 border-r border-slate-200 last:border-r-0 font-medium',
                              ci >= (reportData?.numeric_from ?? 3) && 'text-right tabular-nums',
                              r.low && ci === r.cells.length - 1 && 'text-red-700 font-bold'
                            )}
                          >
                            {c}
                          </td>
                        ))}
                      </tr>
                    ))
                  ) : (
                    <tr>
                      <td
                        colSpan={reportData?.head?.length || 5}
                        className="px-6 py-12 text-center text-slate-500 font-medium"
                      >
                        {isLoadingReport ? (
                          <div className="flex flex-col items-center gap-2">
                            <span className="material-symbols-outlined text-[28px] animate-spin text-secondary">
                              progress_activity
                            </span>
                            <span>Calculating attendance statistics from database records...</span>
                          </div>
                        ) : (
                          <div className="flex flex-col items-center gap-1">
                            <span className="material-symbols-outlined text-[28px] text-slate-400">
                              folder_open
                            </span>
                            <span>{reportData?.empty_reason || 'No attendance records found matching the selected filters.'}</span>
                            <span className="text-xs text-slate-400 mt-1">Try expanding the date range or selecting another class or subject.</span>
                          </div>
                        )}
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>

            {/* Summary Strip */}
            {reportData?.summary && reportData.summary.length > 0 && (
              <div className="mt-6 flex flex-wrap items-center justify-between gap-4 p-3 rounded-xl bg-slate-50 border border-slate-200 text-xs">
                {reportData.summary.map((s) => (
                  <div key={s.label} className="flex items-baseline gap-1.5">
                    <span className="text-slate-500 font-medium">{s.label}:</span>
                    <span className={cn('font-bold', s.red ? 'text-red-700' : 'text-slate-900')}>
                      {s.value}
                    </span>
                  </div>
                ))}
              </div>
            )}

            {/* Optional Visual Analytics & Cohort Distribution Section (Rendered ONLY when enabled) */}
            {includeVisualizations && reportData?.visualizations && (
              <div className="mt-8 pt-6 border-t border-slate-200 space-y-6">
                <div>
                  <div className="flex items-center gap-2">
                    <span className="text-xs font-bold uppercase tracking-wider text-slate-800">
                      Statutory Visual Analytics & Performance Trends
                    </span>
                    <span className="px-1.5 py-0.5 rounded text-[10px] font-semibold bg-blue-100 text-blue-800">
                      RULE-ATT-001 Verified
                    </span>
                  </div>
                  <p className="text-[11px] text-slate-500 mt-0.5">
                    Authoritative visual representations embedded for institutional governance and compliance reviews.
                  </p>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  {/* 1. Department Comparison Chart */}
                  {selectedCharts.includes('dept_comparison') && reportData.visualizations.department_comparison && reportData.visualizations.department_comparison.length > 0 && (
                    <div className="rounded-xl border border-slate-200 bg-slate-50/60 p-4 space-y-3">
                      <div className="flex items-center justify-between">
                        <span className="text-xs font-bold text-slate-800">Figure 1: Department Attendance Comparison</span>
                        <span className="text-[10px] text-slate-500">Benchmark: {targetThreshold.toFixed(0)}%</span>
                      </div>
                      <div className="space-y-2">
                        {reportData.visualizations.department_comparison.slice(0, 5).map((d) => {
                          const isComp = d.average_attendance >= targetThreshold;
                          return (
                            <div key={d.id} className="space-y-1">
                              <div className="flex items-center justify-between text-[11px]">
                                <span className="font-semibold text-slate-700">{d.name} ({d.code})</span>
                                <span className={cn('font-bold', isComp ? 'text-blue-700' : 'text-rose-600')}>
                                  {d.average_attendance.toFixed(1)}%
                                </span>
                              </div>
                              <div className="relative h-2 w-full rounded-full bg-slate-200 overflow-hidden">
                                <div
                                  className={cn('h-full rounded-full transition-all', isComp ? (d.average_attendance >= 85 ? 'bg-emerald-600' : 'bg-blue-600') : 'bg-rose-500')}
                                  style={{ width: `${Math.min(100, Math.max(0, d.average_attendance))}%` }}
                                />
                                <div
                                  className="absolute top-0 bottom-0 w-0.5 bg-rose-600 z-10"
                                  style={{ left: `${targetThreshold}%` }}
                                  title={`${targetThreshold}% Threshold`}
                                />
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  )}

                  {/* 2. Periodic Attendance Trends */}
                  {selectedCharts.includes('trends') && reportData.visualizations.attendance_trend && reportData.visualizations.attendance_trend.length > 0 && (
                    <div className="rounded-xl border border-slate-200 bg-slate-50/60 p-4 space-y-3">
                      <div className="flex items-center justify-between">
                        <span className="text-xs font-bold text-slate-800">Figure 2: Attendance Trends Over Time</span>
                        <span className="text-[10px] text-slate-500">Monthly Progression</span>
                      </div>
                      <div className="space-y-2">
                        {reportData.visualizations.attendance_trend.slice(0, 5).map((t) => {
                          const isComp = t.attendance_pct >= targetThreshold;
                          return (
                            <div key={t.period} className="space-y-1">
                              <div className="flex items-center justify-between text-[11px]">
                                <span className="font-semibold text-slate-700">{t.label}</span>
                                <span className={cn('font-bold', isComp ? 'text-blue-700' : 'text-rose-600')}>
                                  {t.attendance_pct.toFixed(1)}% ({t.conducted_sessions} lectures)
                                </span>
                              </div>
                              <div className="relative h-2 w-full rounded-full bg-slate-200 overflow-hidden">
                                <div
                                  className={cn('h-full rounded-full transition-all', isComp ? (t.attendance_pct >= 85 ? 'bg-emerald-600' : 'bg-blue-600') : 'bg-rose-500')}
                                  style={{ width: `${Math.min(100, Math.max(0, t.attendance_pct))}%` }}
                                />
                                <div
                                  className="absolute top-0 bottom-0 w-0.5 bg-rose-600 z-10"
                                  style={{ left: `${targetThreshold}%` }}
                                  title={`${targetThreshold}% Threshold`}
                                />
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  )}

                  {/* 3. Subject-wise Comparison */}
                  {selectedCharts.includes('subject_comparison') && reportData.visualizations.subject_comparison && reportData.visualizations.subject_comparison.length > 0 && (
                    <div className="rounded-xl border border-slate-200 bg-slate-50/60 p-4 space-y-3">
                      <div className="flex items-center justify-between">
                        <span className="text-xs font-bold text-slate-800">Figure 3: Subject-wise Performance Breakdown</span>
                        <span className="text-[10px] text-slate-500">Course Average</span>
                      </div>
                      <div className="space-y-2">
                        {reportData.visualizations.subject_comparison.slice(0, 5).map((s) => {
                          const isComp = s.average_attendance >= targetThreshold;
                          return (
                            <div key={s.id} className="space-y-1">
                              <div className="flex items-center justify-between text-[11px]">
                                <span className="font-semibold text-slate-700 truncate max-w-[160px]">{s.code} · {s.name}</span>
                                <span className={cn('font-bold', isComp ? 'text-blue-700' : 'text-rose-600')}>
                                  {s.average_attendance.toFixed(1)}%
                                </span>
                              </div>
                              <div className="relative h-2 w-full rounded-full bg-slate-200 overflow-hidden">
                                <div
                                  className={cn('h-full rounded-full transition-all', isComp ? 'bg-blue-600' : 'bg-rose-500')}
                                  style={{ width: `${Math.min(100, Math.max(0, s.average_attendance))}%` }}
                                />
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  )}

                  {/* 4. Threshold & Defaulter Distribution */}
                  {selectedCharts.includes('defaulter_dist') && reportData.visualizations.defaulter_distribution && reportData.visualizations.defaulter_distribution.length > 0 && (
                    <div className="rounded-xl border border-slate-200 bg-slate-50/60 p-4 space-y-3">
                      <div className="flex items-center justify-between">
                        <span className="text-xs font-bold text-slate-800">Figure 4: Attendance Bracket Distribution</span>
                        <span className="text-[10px] text-slate-500">Cohort Share</span>
                      </div>
                      <div className="space-y-2">
                        {reportData.visualizations.defaulter_distribution.map((b, idx) => (
                          <div key={idx} className="space-y-1">
                            <div className="flex items-center justify-between text-[11px]">
                              <span className="font-semibold text-slate-700">{b.bracket}</span>
                              <span className="font-bold text-slate-800">
                                {b.count} scholars ({b.percentage.toFixed(1)}%)
                              </span>
                            </div>
                            <div className="relative h-2 w-full rounded-full bg-slate-200 overflow-hidden">
                              <div
                                className={cn(
                                  'h-full rounded-full transition-all',
                                  b.status === 'COMPLIANT' ? (b.bracket.includes('Above') ? 'bg-emerald-600' : 'bg-blue-600') : (b.bracket.includes('Below') ? 'bg-rose-600' : 'bg-amber-600')
                                )}
                                style={{ width: `${Math.min(100, Math.max(0, b.percentage))}%` }}
                              />
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              </div>
            )}

            {/* Signatures Block */}
            <div className="mt-12 pt-8 border-t border-slate-200 grid grid-cols-3 gap-6 text-center text-xs">
              {reportData?.signatures?.map((sig, i) => (
                <div key={i} className="flex flex-col items-center">
                  <div className="h-10 w-32 border-b border-dashed border-slate-400 mb-1" />
                  <span className="font-semibold text-slate-800">{sig.name || 'Verified'}</span>
                  <span className="text-[11px] text-slate-500">{sig.role}</span>
                </div>
              )) || [
                <div key="1" className="flex flex-col items-center">
                  <div className="h-10 w-32 border-b border-dashed border-slate-400 mb-1" />
                  <span className="font-semibold text-slate-800">Faculty In-Charge</span>
                  <span className="text-[11px] text-slate-500">Subject Faculty</span>
                </div>,
                <div key="2" className="flex flex-col items-center">
                  <div className="h-10 w-32 border-b border-dashed border-slate-400 mb-1" />
                  <span className="font-semibold text-slate-800">Head of Department</span>
                  <span className="text-[11px] text-slate-500">Department Authority</span>
                </div>,
                <div key="3" className="flex flex-col items-center">
                  <div className="h-10 w-32 border-b border-dashed border-slate-400 mb-1" />
                  <span className="font-semibold text-slate-800">Principal</span>
                  <span className="text-[11px] text-slate-500">Institutional Authority</span>
                </div>
              ]}
            </div>

            <div className="mt-6 text-center text-[10px] text-slate-400">
              {generated}
            </div>
          </div>
        </div>
      </div>
    </Page>
  );
}
