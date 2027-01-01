import { useEffect, useState } from 'react';
import { useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import type { Day } from '../../types';
import { DEFAULT_INSTITUTION as COLLEGE, DAYS, DEFAULT_PERIODS as PERIODS, TODAY, WEEK_START, formatClassLabel } from '../../lib/constants';
import { subjectName } from '../../store/AppStore';
import { useApp } from '../../store/AppStore';
import { facultyWeek, span, type WeekEntry } from '../../lib/schedule';
import { MobileHero, Page } from '../../components/Shell';
import { Button, Card, Dialog, Banner } from '../../components/ui';
import { useToast } from '../../components/Toast';
import { WeekGrid } from '../../components/WeekGrid';
import { addDays, cn, fmtDayMonth, parseDate, weekdayLong } from '../../lib/format';
import { useDocumentTitle } from '../../lib/useDocumentTitle';
import {
  getCurrentUser,
  timetableApi,
  FacultySchedulingPreference,
  DepartmentTimetableProposalItem,
  ProposedSlotItem,
} from '../../lib/api';
import TimetableChangeModal from './TimetableChangeModal';

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

export function getEntryDept(e: WeekEntry): { code: string; name: string } {
  if (e.departmentCode) {
    return {
      code: e.departmentCode,
      name: e.departmentName || (e.departmentCode === 'AIDS' ? 'Artificial Intelligence & Data Science' : e.departmentCode === 'FE' ? 'First Year Engineering' : 'Computer Science & Engineering'),
    };
  }
  const s = e.subject?.toUpperCase() || '';
  if (s.startsWith('AI')) return { code: 'AIDS', name: 'Artificial Intelligence & Data Science' };
  if (s.startsWith('MA') || s.startsWith('FE')) return { code: 'FE', name: 'First Year Engineering' };
  if (s.startsWith('ME')) return { code: 'MECH', name: 'Mechanical Engineering' };
  if (s.startsWith('CE')) return { code: 'CIVIL', name: 'Civil Engineering' };
  if (s.startsWith('ET')) return { code: 'ENTC', name: 'Electronics & Telecommunication' };
  return { code: 'CSE', name: 'Computer Science & Engineering' };
}

export function getEntryYearLevel(e: WeekEntry): string {
  if (e.academicYearLevel) return e.academicYearLevel;
  if (e.semesterNumber) {
    if (e.semesterNumber <= 2) return 'FY';
    if (e.semesterNumber <= 4) return 'SY';
    if (e.semesterNumber <= 6) return 'TY';
    return 'BT';
  }
  const ck = (e.classKey || '').toUpperCase();
  if (ck.includes('FE') || ck.includes('FY')) return 'FY';
  if (ck.includes('SY')) return 'SY';
  if (ck.includes('TY')) return 'TY';
  if (ck.includes('BT')) return 'BT';
  const sub = (e.subject || '').toUpperCase();
  if (sub.startsWith('MA1') || sub.startsWith('FE1')) return 'FY';
  if (sub.includes('30') || sub.includes('40')) return 'SY';
  if (sub.includes('50') || sub.includes('60')) return 'TY';
  if (sub.includes('70') || sub.includes('80')) return 'BT';
  return 'TY';
}

export function getDeptBadgeStyle(deptCode: string) {
  switch (deptCode) {
    case 'AIDS':
      return {
        badge: 'bg-emerald-50 text-emerald-800 border-emerald-300 dark:bg-emerald-950/40 dark:text-emerald-300 dark:border-emerald-700',
        dot: 'bg-emerald-500',
        text: 'text-emerald-700 dark:text-emerald-400',
      };
    case 'FE':
      return {
        badge: 'bg-amber-50 text-amber-900 border-amber-300 dark:bg-amber-950/40 dark:text-amber-300 dark:border-amber-700',
        dot: 'bg-amber-500',
        text: 'text-amber-700 dark:text-amber-400',
      };
    case 'MECH':
      return {
        badge: 'bg-cyan-50 text-cyan-800 border-cyan-300 dark:bg-cyan-950/40 dark:text-cyan-300 dark:border-cyan-700',
        dot: 'bg-cyan-500',
        text: 'text-cyan-700 dark:text-cyan-400',
      };
    case 'CIVIL':
      return {
        badge: 'bg-stone-100 text-stone-800 border-stone-300 dark:bg-stone-900/60 dark:text-stone-300 dark:border-stone-700',
        dot: 'bg-stone-500',
        text: 'text-stone-700 dark:text-stone-400',
      };
    case 'ENTC':
      return {
        badge: 'bg-purple-50 text-purple-800 border-purple-300 dark:bg-purple-950/40 dark:text-purple-300 dark:border-purple-700',
        dot: 'bg-purple-500',
        text: 'text-purple-700 dark:text-purple-400',
      };
    case 'CSE':
    default:
      return {
        badge: 'bg-indigo-50 text-indigo-800 border-indigo-300 dark:bg-indigo-950/40 dark:text-indigo-300 dark:border-indigo-700',
        dot: 'bg-indigo-500',
        text: 'text-indigo-700 dark:text-indigo-400',
      };
  }
}

export default function FacultyTimetable() {
  useDocumentTitle('My Timetable');
  const { slots, sessions } = useApp();
  const navigate = useNavigate();
  const location = useLocation();
  const [params, setParams] = useSearchParams();

  const weekParam = params.get('week');
  const [weekStart, setWeekStartState] = useState(weekParam || WEEK_START);
  const setWeekStart = (w: string) => {
    setWeekStartState(w);
    const next = new URLSearchParams(params);
    if (w === WEEK_START) next.delete('week');
    else next.set('week', w);
    setParams(next, { replace: true });
  };

  useEffect(() => {
    if (weekParam && weekParam !== weekStart) {
      setWeekStartState(weekParam);
    }
  }, [weekParam]);

  useEffect(() => {
    const st = location.state as { restoreScrollY?: number } | null;
    if (st?.restoreScrollY) {
      window.scrollTo({ top: st.restoreScrollY, behavior: 'instant' });
    }
  }, [location]);

  const todayIdx = Math.round((parseDate(TODAY).getTime() - parseDate(weekStart).getTime()) / 864e5);
  const [selected, setSelected] = useState<Day>(todayIdx >= 0 && todayIdx < 6 ? (todayIdx as Day) : 0);
  const [mobileGrid, setMobileGrid] = useState(false);

  // Multi-department / cross-branch filter states
  const [selectedDept, setSelectedDept] = useState<string>('ALL');
  const [selectedYear, setSelectedYear] = useState<string>('ALL');
  const [selectedDivision, setSelectedDivision] = useState<string>('ALL');
  const [selectedSubject, setSelectedSubject] = useState<string>('ALL');
  const [filterType, setFilterType] = useState<'all' | 'theory' | 'lab'>('all');
  const [selectedTerm, setSelectedTerm] = useState<string>('ALL');

  const currentUser = getCurrentUser();
  const currentFacultyId = currentUser ? `f-${currentUser.id}` : 'faculty';
  const userEntries = facultyWeek(slots, sessions, currentFacultyId, weekStart);
  const allEntries = userEntries.length > 0 ? userEntries : facultyWeek(slots, sessions, 'faculty', weekStart);

  // Extract unique departments, year levels, divisions, subjects from all teaching assignments
  const deptOptions = Array.from(
    new Set(allEntries.map((e) => getEntryDept(e).code))
  ).sort();

  const yearOptions = Array.from(
    new Set(allEntries.map((e) => getEntryYearLevel(e)))
  ).sort();

  const divisionOptions = Array.from(
    new Set(allEntries.map((e) => e.classKey))
  ).sort();

  const subjectOptions = Array.from(
    new Set(allEntries.map((e) => e.subject))
  ).sort();

  const isAnyFilterActive =
    selectedDept !== 'ALL' ||
    selectedYear !== 'ALL' ||
    selectedDivision !== 'ALL' ||
    selectedSubject !== 'ALL' ||
    filterType !== 'all' ||
    selectedTerm !== 'ALL';

  const clearAllFilters = () => {
    setSelectedDept('ALL');
    setSelectedYear('ALL');
    setSelectedDivision('ALL');
    setSelectedSubject('ALL');
    setFilterType('all');
    setSelectedTerm('ALL');
  };

  // Clash & Collision Detection across all faculty slots
  const clashKeySet = new Set<string>();
  for (let i = 0; i < allEntries.length; i++) {
    for (let j = i + 1; j < allEntries.length; j++) {
      const a = allEntries[i], b = allEntries[j];
      if (a.day === b.day) {
        const aPeriods = a.type === 'lab' ? [a.period, a.period + 1] : [a.period];
        const bPeriods = b.type === 'lab' ? [b.period, b.period + 1] : [b.period];
        if (aPeriods.some((p) => bPeriods.includes(p))) {
          clashKeySet.add(a.key);
          clashKeySet.add(b.key);
        }
      }
    }
  }

  // Filter entries according to active multi-department criteria
  const entries = allEntries.filter((e) => {
    const dept = getEntryDept(e);
    const year = getEntryYearLevel(e);
    if (selectedDept !== 'ALL' && dept.code !== selectedDept) return false;
    if (selectedYear !== 'ALL' && year !== selectedYear) return false;
    if (selectedDivision !== 'ALL' && e.classKey !== selectedDivision) return false;
    if (selectedSubject !== 'ALL' && e.subject !== selectedSubject) return false;
    if (filterType === 'theory' && e.type !== 'theory') return false;
    if (filterType === 'lab' && e.type !== 'lab') return false;
    if (selectedTerm !== 'ALL' && e.academicTerm && e.academicTerm.toUpperCase() !== selectedTerm) return false;
    return true;
  });

  const cancelled = allEntries.filter((e) => e.cancelledReason).length;
  const rescheduled = allEntries.filter((e) => e.rescheduledNote).length;
  const end = addDays(weekStart, 5);
  const ws = parseDate(weekStart), we = parseDate(end);
  const weekLabel = `${ws.getDate()} – ${we.getDate()} ${MONTHS[we.getMonth()]} ${we.getFullYear()}`;
  const isThisWeek = weekStart === WEEK_START;

  // Workload computations
  const displayedTheory = entries.filter((e) => e.type === 'theory').length;
  const displayedLabHours = entries.filter((e) => e.type === 'lab').reduce((acc, e) => acc + span(e.type), 0);
  const displayedHours = displayedTheory + displayedLabHours;

  const totalTheoryCount = allEntries.filter((e) => e.type === 'theory').length;
  const totalLabHours = allEntries.filter((e) => e.type === 'lab').reduce((acc, e) => acc + span(e.type), 0);
  const totalHours = totalTheoryCount + totalLabHours;

  const facultyDisplayName = currentUser?.full_name || 'Dr. Arvind S. Patil';
  const facultyDesignation = currentUser?.role === 'FACULTY' ? 'Senior Professor & Dean' : (currentUser?.role || 'Senior Professor & Dean');
  const institutionName = currentUser?.institution_name || COLLEGE.name;

  const [changeModalOpen, setChangeModalOpen] = useState(false);
  const [changeModalEntry, setChangeModalEntry] = useState<WeekEntry | null>(null);

  // Collaborative Timetable Planning States
  const [prefModalOpen, setPrefModalOpen] = useState(false);
  const [_preferences, setPreferences] = useState<FacultySchedulingPreference | null>(null);
  const [prefDays, setPrefDays] = useState<number[]>([0, 1, 2, 3, 4]);
  const [prefMaxDailyHours, setPrefMaxDailyHours] = useState<number>(4);
  const [prefNotes, setPrefNotes] = useState<string>('');
  const [prefUnavailable, setPrefUnavailable] = useState<
    Array<{ day_of_week: number; start_time: string; end_time: string; reason: string }>
  >([]);
  const [newUnavailDay, setNewUnavailDay] = useState<number>(0);
  const [newUnavailStart, setNewUnavailStart] = useState<string>('09:00');
  const [newUnavailEnd, setNewUnavailEnd] = useState<string>('11:00');
  const [newUnavailReason, setNewUnavailReason] = useState<string>('');
  const [savingPref, setSavingPref] = useState(false);
  const toast = useToast();
  const [prefSuccess, setPrefSuccess] = useState<string | null>(null);

  // Proposal Coordination Feedback States
  const [coordinationProposals, setCoordinationProposals] = useState<DepartmentTimetableProposalItem[]>([]);
  const [feedbackSlot, setFeedbackSlot] = useState<{ proposalId: number; slot: ProposedSlotItem } | null>(null);
  const [feedbackStatus, setFeedbackStatus] = useState<'ACCEPTED' | 'PREFER_ALTERNATIVE' | 'CONFLICT_REPORTED'>('ACCEPTED');
  const [feedbackComment, setFeedbackComment] = useState('');
  const [feedbackPreferredSlots, setFeedbackPreferredSlots] = useState('');
  const [feedbackSubmitting, setFeedbackSubmitting] = useState(false);

  const loadFacultyCoordination = async () => {
    try {
      const [prefRes, propRes] = await Promise.all([
        timetableApi.getMyPreferences(),
        timetableApi.getProposals({ status: 'FACULTY_COORDINATION' }),
      ]);
      if (prefRes.ok && prefRes.data?.data) {
        const d = prefRes.data.data;
        setPreferences(d);
        if (d.preferred_days) setPrefDays(d.preferred_days);
        if (d.max_hours_per_day) setPrefMaxDailyHours(d.max_hours_per_day);
        if (d.notes) setPrefNotes(d.notes);
        if (d.unavailable_slots) setPrefUnavailable(d.unavailable_slots);
      }
      if (propRes.ok && propRes.data?.results) {
        setCoordinationProposals(propRes.data.results);
      }
    } catch (e) {
      console.warn('Could not load faculty scheduling preferences', e);
    }
  };

  useEffect(() => {
    loadFacultyCoordination();
  }, []);

  const handleSavePreferences = async () => {
    setSavingPref(true);
    setPrefSuccess(null);
    try {
      const res = await timetableApi.saveMyPreferences({
        preferred_days: prefDays,
        max_hours_per_day: prefMaxDailyHours,
        notes: prefNotes,
        unavailable_slots: prefUnavailable,
      });
      if (res.ok) {
        setPrefSuccess('Scheduling preferences saved successfully!');
        setTimeout(() => setPrefModalOpen(false), 1200);
      } else {
        toast(res.error?.message || 'Preferences were not saved.', 'warning');
      }
    } catch (err: any) {
      console.error('Save preferences failed', err);
    } finally {
      setSavingPref(false);
    }
  };

  const handleAddUnavailableSlot = () => {
    if (!newUnavailReason.trim()) return;
    setPrefUnavailable((prev) => [
      ...prev,
      {
        day_of_week: newUnavailDay,
        start_time: newUnavailStart,
        end_time: newUnavailEnd,
        reason: newUnavailReason,
      },
    ]);
    setNewUnavailReason('');
  };

  const handleRemoveUnavailableSlot = (idx: number) => {
    setPrefUnavailable((prev) => prev.filter((_, i) => i !== idx));
  };

  const handleSubmitFeedback = async () => {
    if (!feedbackSlot) return;
    setFeedbackSubmitting(true);
    try {
      const prefSlotsArr = feedbackPreferredSlots
        ? feedbackPreferredSlots.split(',').map((s) => s.trim()).filter(Boolean)
        : [];
      const res = await timetableApi.facultyRespondProposal(feedbackSlot.proposalId, {
        slot_id: feedbackSlot.slot.id,
        status: feedbackStatus,
        comment: feedbackComment,
        preferred_slots: prefSlotsArr,
      });
      if (res.ok) {
        setFeedbackSlot(null);
        setFeedbackComment('');
        setFeedbackPreferredSlots('');
        loadFacultyCoordination();
      } else {
        toast(res.error?.message || 'Your response was not saved.', 'warning');
      }
    } catch (err) {
      console.error('Submit feedback error', err);
    } finally {
      setFeedbackSubmitting(false);
    }
  };

  const handleOpenChangeRequest = (entry?: WeekEntry | null) => {
    setChangeModalEntry(entry || null);
    setChangeModalOpen(true);
  };

  const open = (e: WeekEntry) => {
    const ses = sessions.find((s) => s.date === e.date && s.period === e.period && s.classKey === e.classKey);
    if (ses) {
      navigate(`/faculty/session/${ses.id}`, {
        state: {
          from: `${location.pathname}${location.search}`,
          fromTitle: 'Weekly Timetable',
          scrollY: typeof window !== 'undefined' ? window.scrollY : 0,
        },
      });
    }
  };

  const gridItems = entries.map((e) => ({
    key: e.key,
    day: e.day,
    period: e.period,
    span: span(e.type),
    node: (
      <GridCard
        entry={e}
        today={e.date === TODAY}
        clash={clashKeySet.has(e.key)}
        onOpen={() => open(e)}
        onRequestChange={() => handleOpenChangeRequest(e)}
      />
    ),
  }));

  const dayLabels = DAYS.map((d, i) => {
    const date = addDays(weekStart, i);
    return `${d.short} ${parseDate(date).getDate()}${date === TODAY ? ' · Today' : ''}`;
  });

  const dayEntries = entries.filter((e) => e.day === selected);
  const selDate = addDays(weekStart, selected);

  return (
    <>
      {/* Print-specific CSS injected directly to guarantee Landscape orientation and zero-clip pagination */}
      <style>{`
        @media print {
          @page {
            size: A4 landscape;
            margin: 6mm 8mm 6mm 8mm;
          }
          html, body {
            background: #ffffff !important;
            color: #0f172a !important;
            margin: 0 !important;
            padding: 0 !important;
            width: 100% !important;
            height: auto !important;
            overflow: visible !important;
            -webkit-print-color-adjust: exact !important;
            print-color-adjust: exact !important;
          }
          header,
          aside,
          nav,
          footer,
          .no-print,
          .timetable-screen-view,
          [data-preview-bar] {
            display: none !important;
          }
          .timetable-print-sheet {
            display: block !important;
            width: 100% !important;
            max-width: 100% !important;
            margin: 0 !important;
            padding: 0 !important;
            background: #ffffff !important;
            color: #0f172a !important;
            overflow: visible !important;
          }
          .timetable-print-sheet table {
            width: 100% !important;
            border-collapse: collapse !important;
            table-layout: fixed !important;
            page-break-inside: auto !important;
          }
          .timetable-print-sheet thead {
            display: table-header-group !important;
          }
          .timetable-print-sheet tr {
            page-break-inside: avoid !important;
            break-inside: avoid !important;
          }
          .timetable-print-signatures {
            page-break-inside: avoid !important;
            break-inside: avoid !important;
          }
          .timetable-print-sheet td,
          .timetable-print-sheet th {
            word-wrap: break-word !important;
            overflow-wrap: break-word !important;
          }
        }
      `}</style>

      {/* Screen View (Interactive Timetable - Hidden in Print) */}
      <div className="timetable-screen-view print:hidden">
        <MobileHero
          title="Timetable"
          subtitle={`Week of ${weekLabel.replace(/ \d{4}$/, '')} · Odd semester`}
          action={
            <div className="flex items-center gap-1.5">
              <Button
                size="sm"
                variant="secondary"
                className="!border-white/40 !bg-transparent !text-white hover:!bg-white/10"
                onClick={() => handleOpenChangeRequest(null)}
                title="Request timetable change"
                aria-label="Request timetable change"
              >
                <span className="material-symbols-outlined text-[16px]">edit_calendar</span>
                <span className="hidden xs:inline ml-1">Request</span>
              </Button>
              <Button
                size="sm"
                variant="secondary"
                className="!border-white/40 !bg-transparent !text-white hover:!bg-white/10"
                onClick={() => window.print()}
                title="Print weekly timetable"
                aria-label="Print weekly timetable"
              >
                <span className="material-symbols-outlined text-[16px]">print</span>
                <span className="hidden xs:inline ml-1">Print</span>
              </Button>
              <Button
                size="sm"
                variant="secondary"
                className="!border-white/40 !bg-transparent !text-white hover:!bg-white/10"
                onClick={() => setMobileGrid((g) => !g)}
              >
                {mobileGrid ? 'Day view' : 'Week grid'}
              </Button>
            </div>
          }
        >
          <div className="grid grid-cols-6 gap-1.5">
            {DAYS.map((d, i) => {
              const date = addDays(weekStart, i);
              return (
                <button
                  key={d.day}
                  type="button"
                  onClick={() => { setSelected(d.day); setMobileGrid(false); }}
                  className={cn(
                    'flex h-14 flex-col items-center justify-center rounded-lg border text-white transition-all',
                    selected === d.day && !mobileGrid
                      ? 'border-white bg-white text-navy font-bold shadow-xs'
                      : 'border-white/20 hover:bg-white/10',
                  )}
                >
                  <span className="text-[10px] font-bold uppercase tracking-wider">{d.short}</span>
                  <span className="text-base font-bold leading-none mt-0.5">{parseDate(date).getDate()}</span>
                </button>
              );
            })}
          </div>
        </MobileHero>

        {/* Phone: Single Day List View */}
        <div className="px-4 py-4 md:hidden">
          {mobileGrid ? (
            <WeekGrid items={gridItems} dayLabels={dayLabels} todayIndex={isThisWeek ? todayIdx : undefined} compactTimes minWidth={760} />
          ) : (
            <>
              <div className="mb-3.5 flex items-baseline justify-between">
                <div>
                  <h2 className="text-base font-bold text-on-surface">
                    {weekdayLong(selDate)}, {fmtDayMonth(selDate)}
                  </h2>
                  {selDate === TODAY && (
                    <span className="inline-block mt-0.5 text-xs font-bold text-secondary">
                      • Scheduled for Today
                    </span>
                  )}
                </div>
                <span className="text-xs font-semibold text-on-surface-variant">
                  {dayEntries.filter((e) => !e.cancelledReason).length} lecture(s)
                </span>
              </div>
              <div className="space-y-3">
                {dayEntries.map((e) => (
                  <DayCard
                    key={e.key}
                    entry={e}
                    clash={clashKeySet.has(e.key)}
                    onOpen={() => open(e)}
                    onRequestChange={() => handleOpenChangeRequest(e)}
                  />
                ))}
                {dayEntries.length === 0 && (
                  <Card className="px-4 py-12 text-center text-sm text-on-surface-variant">
                    No lectures scheduled on this day.
                  </Card>
                )}
              </div>
            </>
          )}
        </div>

        {/* Desktop View */}
        <Page className="hidden md:block">
          {/* Dynamic Multi-Department Faculty Timetable Banner */}
          <div className="relative mb-6 rounded-2xl bg-surface-container-low p-6 shadow-sm border border-outline-variant overflow-hidden">
            <div className="absolute -right-16 -top-16 w-80 h-80 rounded-full bg-gradient-to-br from-secondary-container/20 to-transparent blur-2xl pointer-events-none" />
            <div className="relative z-10 flex flex-col xl:flex-row xl:items-center xl:justify-between gap-6">
              <div className="flex flex-col gap-1.5">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="px-2.5 py-0.5 rounded-full bg-surface-container-highest text-on-surface font-label-sm text-label-sm uppercase tracking-wider font-semibold border border-outline-variant">
                    {institutionName}
                  </span>
                  <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-secondary-container/50 text-on-secondary-container font-label-sm text-label-sm font-semibold border border-secondary/20">
                    <span className="w-1.5 h-1.5 rounded-full bg-secondary animate-pulse" />
                    Cross-Department Teaching: {deptOptions.length > 0 ? deptOptions.join(' • ') : 'CSE'}
                  </span>
                  <span className="inline-flex items-center gap-1.5 text-on-surface-variant font-label-sm text-label-sm">
                    Gazette Ref: AY 2026-27 / Consolidated Schedule
                  </span>
                </div>
                <div className="flex flex-wrap items-baseline gap-2.5">
                  <h1 className="font-headline-lg text-headline-lg text-on-surface tracking-tight font-bold">
                    Faculty Master Timetable
                  </h1>
                  <span className="text-on-surface-variant font-body-md text-body-md">— {facultyDisplayName}</span>
                  <span className="px-2 py-0.5 rounded bg-primary-container text-on-primary font-label-sm text-label-sm font-semibold">
                    {facultyDesignation}
                  </span>
                </div>
                <p className="font-body-sm text-body-sm text-on-surface-variant">
                  Week of {weekLabel} • {allEntries.length} weekly periods allocated across {deptOptions.length} department(s){cancelled ? ` · ${cancelled} cancelled` : ''}{rescheduled ? ` · ${rescheduled} rescheduled` : ''}
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <div className="flex items-center gap-1.5">
                  <Button
                    variant="secondary"
                    size="sm"
                    aria-label="Previous week"
                    onClick={() => setWeekStart(addDays(weekStart, -7))}
                    className="rounded-lg border-outline-variant"
                  >
                    <span className="material-symbols-outlined text-[18px]">chevron_left</span>
                  </Button>
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={() => setWeekStart(WEEK_START)}
                    disabled={isThisWeek}
                    className="font-semibold text-xs rounded-lg border-outline-variant"
                  >
                    Current Week
                  </Button>
                  <Button
                    variant="secondary"
                    size="sm"
                    aria-label="Next week"
                    onClick={() => setWeekStart(addDays(weekStart, 7))}
                    className="rounded-lg border-outline-variant"
                  >
                    <span className="material-symbols-outlined text-[18px]">chevron_right</span>
                  </Button>
                </div>

                <button
                  type="button"
                  onClick={() => handleOpenChangeRequest(null)}
                  aria-label="Request Timetable Change"
                  className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-primary text-on-primary shadow-xs hover:bg-primary/90 font-label-md text-label-md font-bold transition-all active:scale-95"
                >
                  <span className="material-symbols-outlined text-[16px]">edit_calendar</span>
                  <span>Request Timetable Change</span>
                </button>

                <button
                  type="button"
                  onClick={() => setPrefModalOpen(true)}
                  aria-label="My Scheduling Preferences"
                  className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-indigo-50 text-indigo-700 border border-indigo-200 hover:bg-indigo-100 font-label-md text-label-md font-bold transition-all active:scale-95"
                >
                  <span className="material-symbols-outlined text-[16px]">tune</span>
                  <span>My Scheduling Preferences</span>
                </button>

                <button
                  type="button"
                  onClick={() => window.print()}
                  aria-label="Print Weekly Timetable"
                  className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-surface-container-lowest text-on-surface border border-outline-variant shadow-sm hover:bg-surface-container font-label-md text-label-md transition-all active:scale-95"
                >
                  <span className="material-symbols-outlined text-[16px]">print</span>
                  <span>Print</span>
                </button>
              </div>
            </div>

            {/* Comprehensive Multi-Department Filter Toolbar */}
            <div className="relative z-10 mt-6 pt-4 border-t border-outline-variant/60 space-y-3">
              {/* Row 1: Primary Dropdown Selectors */}
              <div className="flex flex-wrap items-center gap-2.5 text-xs">
                {/* Department / Branch Filter */}
                <div className="flex items-center gap-1.5 bg-surface-container-lowest border border-outline-variant rounded-lg px-2.5 py-1.5 shadow-2xs">
                  <span className="material-symbols-outlined text-[15px] text-on-surface-variant">domain</span>
                  <label htmlFor="dept-filter" className="sr-only">Department</label>
                  <select
                    id="dept-filter"
                    aria-label="Filter by department"
                    value={selectedDept}
                    onChange={(e) => setSelectedDept(e.target.value)}
                    className="bg-transparent font-medium text-on-surface outline-hidden cursor-pointer"
                  >
                    <option value="ALL">All Departments ({deptOptions.length})</option>
                    {deptOptions.map((code) => {
                      const sample = allEntries.find((e) => getEntryDept(e).code === code);
                      const deptName = sample ? getEntryDept(sample).name : code;
                      return (
                        <option key={code} value={code}>
                          {code} — {deptName}
                        </option>
                      );
                    })}
                  </select>
                </div>

                {/* Academic Year Level Filter */}
                <div className="flex items-center gap-1.5 bg-surface-container-lowest border border-outline-variant rounded-lg px-2.5 py-1.5 shadow-2xs">
                  <span className="material-symbols-outlined text-[15px] text-on-surface-variant">school</span>
                  <label htmlFor="year-filter" className="sr-only">Year Level</label>
                  <select
                    id="year-filter"
                    aria-label="Filter by academic year level"
                    value={selectedYear}
                    onChange={(e) => setSelectedYear(e.target.value)}
                    className="bg-transparent font-medium text-on-surface outline-hidden cursor-pointer"
                  >
                    <option value="ALL">All Year Levels ({yearOptions.length})</option>
                    <option value="FY">First Year (FY)</option>
                    <option value="SY">Second Year (SY)</option>
                    <option value="TY">Third Year (TY)</option>
                    <option value="BT">Final Year / B.Tech (BT)</option>
                  </select>
                </div>

                {/* Class / Division Filter */}
                <div className="flex items-center gap-1.5 bg-surface-container-lowest border border-outline-variant rounded-lg px-2.5 py-1.5 shadow-2xs">
                  <span className="material-symbols-outlined text-[15px] text-on-surface-variant">groups</span>
                  <label htmlFor="division-filter" className="sr-only">Class Division</label>
                  <select
                    id="division-filter"
                    aria-label="Filter by class division"
                    value={selectedDivision}
                    onChange={(e) => setSelectedDivision(e.target.value)}
                    className="bg-transparent font-medium text-on-surface outline-hidden cursor-pointer"
                  >
                    <option value="ALL">All Divisions</option>
                    {divisionOptions.map((div) => (
                      <option key={div} value={div}>
                        {formatClassLabel(div)}
                      </option>
                    ))}
                  </select>
                </div>

                {/* Subject Filter */}
                <div className="flex items-center gap-1.5 bg-surface-container-lowest border border-outline-variant rounded-lg px-2.5 py-1.5 shadow-2xs">
                  <span className="material-symbols-outlined text-[15px] text-on-surface-variant">menu_book</span>
                  <label htmlFor="subject-filter" className="sr-only">Subject</label>
                  <select
                    id="subject-filter"
                    aria-label="Filter by subject"
                    value={selectedSubject}
                    onChange={(e) => setSelectedSubject(e.target.value)}
                    className="bg-transparent font-medium text-on-surface outline-hidden cursor-pointer max-w-[180px] truncate"
                  >
                    <option value="ALL">All Subjects ({subjectOptions.length})</option>
                    {subjectOptions.map((code) => (
                      <option key={code} value={code}>
                        {code} {subjectName(code) !== code ? `— ${subjectName(code)}` : ''}
                      </option>
                    ))}
                  </select>
                </div>

                {/* Term Filter */}
                <div className="flex items-center gap-1.5 bg-surface-container-lowest border border-outline-variant rounded-lg px-2.5 py-1.5 shadow-2xs">
                  <span className="material-symbols-outlined text-[15px] text-on-surface-variant">event_repeat</span>
                  <label htmlFor="term-filter" className="sr-only">Academic Term</label>
                  <select
                    id="term-filter"
                    aria-label="Filter by academic term"
                    value={selectedTerm}
                    onChange={(e) => setSelectedTerm(e.target.value)}
                    className="bg-transparent font-medium text-on-surface outline-hidden cursor-pointer"
                  >
                    <option value="ALL">All Academic Terms</option>
                    <option value="ODD">Odd Semester</option>
                    <option value="EVEN">Even Semester</option>
                  </select>
                </div>

                {/* Clear All Filters Button */}
                {isAnyFilterActive && (
                  <button
                    type="button"
                    onClick={clearAllFilters}
                    className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-rose-50 text-rose-700 hover:bg-rose-100 border border-rose-200 font-semibold transition-all shadow-2xs"
                    title="Reset all active filters"
                  >
                    <span className="material-symbols-outlined text-[14px]">filter_alt_off</span>
                    <span>Reset Filters</span>
                  </button>
                )}
              </div>

              {/* Row 2: Activity Type Pills & Legend */}
              <div className="flex flex-wrap items-center justify-between gap-4 pt-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-on-surface-variant font-label-sm text-label-sm uppercase font-semibold mr-1">Activity:</span>
                  <button
                    type="button"
                    onClick={() => setFilterType('all')}
                    className={cn(
                      'px-3 py-1 rounded-full font-label-sm text-label-sm font-semibold transition-all shadow-xs',
                      filterType === 'all'
                        ? 'bg-primary-container text-on-primary ring-1 ring-primary-container'
                        : 'bg-surface-container-highest text-on-surface-variant hover:text-on-surface border border-outline-variant',
                    )}
                  >
                    All Deliverables ({entries.length})
                  </button>
                  <button
                    type="button"
                    onClick={() => setFilterType('theory')}
                    className={cn(
                      'px-3 py-1 rounded-full font-label-sm text-label-sm font-semibold transition-all shadow-xs',
                      filterType === 'theory'
                        ? 'bg-primary-container text-on-primary ring-1 ring-primary-container'
                        : 'bg-surface-container-highest text-on-surface-variant hover:text-on-surface border border-outline-variant',
                    )}
                  >
                    Theory Core ({displayedTheory}h)
                  </button>
                  <button
                    type="button"
                    onClick={() => setFilterType('lab')}
                    className={cn(
                      'px-3 py-1 rounded-full font-label-sm text-label-sm font-semibold transition-all shadow-xs',
                      filterType === 'lab'
                        ? 'bg-primary-container text-on-primary ring-1 ring-primary-container'
                        : 'bg-surface-container-highest text-on-surface-variant hover:text-on-surface border border-outline-variant',
                    )}
                  >
                    Lab Batches ({displayedLabHours}h)
                  </button>
                </div>

                <div className="flex flex-wrap items-center gap-3 text-xs font-semibold text-on-surface-variant">
                  <span className="inline-flex items-center gap-1.5">
                    <span className="h-3 w-3 rounded border border-outline-variant bg-surface-container-lowest shadow-xs" />
                    Theory (1h)
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <span className="h-3 w-3 rounded border border-secondary/40 bg-secondary-container/30" />
                    Laboratory (2h)
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <span className="h-3 w-3 rounded border-2 border-secondary bg-secondary-container/40" />
                    Active Today
                  </span>
                  {clashKeySet.size > 0 && (
                    <span className="inline-flex items-center gap-1 text-rose-700 font-bold">
                      <span className="h-3 w-3 rounded border border-rose-300 bg-rose-100 flex items-center justify-center text-[8px]">!</span>
                      Collision Warning
                    </span>
                  )}
                </div>
              </div>
            </div>
          </div>

          {/* Active Coordination Proposals Banner for Faculty */}
          {coordinationProposals.length > 0 && (
            <div className="mb-6 rounded-2xl border border-indigo-200 bg-indigo-50/70 p-5 shadow-xs">
              <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 pb-3 border-b border-indigo-100">
                <div className="flex items-center gap-2">
                  <span className="material-symbols-outlined text-[20px] text-indigo-600">contact_mail</span>
                  <h2 className="text-base font-bold text-slate-900">
                    Timetable Proposals Awaiting Faculty Coordination
                  </h2>
                </div>
                <span className="text-xs font-semibold text-indigo-700 bg-indigo-100 px-2.5 py-0.5 rounded-full">
                  Action Required
                </span>
              </div>

              <div className="mt-3 space-y-3">
                {coordinationProposals.map((prop) => (
                  <div key={prop.id} className="p-3 rounded-xl bg-white border border-indigo-100 shadow-2xs space-y-2">
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-bold text-slate-900">
                        {prop.title} ({prop.department_code})
                      </span>
                      <span className="text-slate-500">
                        Semester {prop.semester_number} · Division {prop.division_name || 'All'}
                      </span>
                    </div>

                    {prop.proposed_slots && prop.proposed_slots.length > 0 ? (
                      <div className="overflow-x-auto">
                        <table className="w-full text-left text-xs">
                          <thead className="bg-slate-50 text-slate-500 font-semibold uppercase">
                            <tr>
                              <th className="px-3 py-1.5">Slot Timing</th>
                              <th className="px-3 py-1.5">Subject</th>
                              <th className="px-3 py-1.5">Room</th>
                              <th className="px-3 py-1.5">Type</th>
                              <th className="px-3 py-1.5 text-center">Your Response</th>
                              <th className="px-3 py-1.5 text-right">Action</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-100">
                            {prop.proposed_slots.map((s) => {
                              const resp = prop.faculty_responses?.[s.id];
                              const dayNames = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
                              return (
                                <tr key={s.id} className="hover:bg-slate-50/60">
                                  <td className="px-3 py-2 font-medium">
                                    {dayNames[s.day_of_week]} {s.start_time?.slice(0, 5)} - {s.end_time?.slice(0, 5)}
                                  </td>
                                  <td className="px-3 py-2 font-bold text-slate-900">
                                    {s.subject_code} <span className="text-slate-500 font-normal">{s.subject_name}</span>
                                  </td>
                                  <td className="px-3 py-2 font-semibold text-slate-800">{s.room_name}</td>
                                  <td className="px-3 py-2">
                                    <span className="px-1.5 py-0.5 rounded text-[10px] font-bold bg-slate-100 text-slate-700">
                                      {s.session_type}
                                    </span>
                                  </td>
                                  <td className="px-3 py-2 text-center">
                                    {resp ? (
                                      <span
                                        className={cn(
                                          "px-2 py-0.5 rounded text-[10px] font-bold",
                                          resp.status === 'ACCEPTED'
                                            ? "bg-green-100 text-green-800"
                                            : resp.status === 'PREFER_ALTERNATIVE'
                                            ? "bg-amber-100 text-amber-800"
                                            : "bg-red-100 text-red-800"
                                        )}
                                      >
                                        {resp.status}
                                      </span>
                                    ) : (
                                      <span className="text-slate-400 text-[11px]">Unanswered</span>
                                    )}
                                  </td>
                                  <td className="px-3 py-2 text-right">
                                    <Button
                                      size="sm"
                                      variant="secondary"
                                      onClick={() => {
                                        setFeedbackSlot({ proposalId: prop.id, slot: s });
                                        setFeedbackStatus(resp?.status || 'ACCEPTED');
                                        setFeedbackComment(resp?.comment || '');
                                      }}
                                      className="text-xs h-7 px-2"
                                    >
                                      Respond
                                    </Button>
                                  </td>
                                </tr>
                              );
                            })}
                          </tbody>
                        </table>
                      </div>
                    ) : (
                      <p className="text-xs text-slate-500">No proposed slots listed yet.</p>
                    )}
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Workload Bento KPI Strip */}
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4 mb-6">
            <div className="rounded-xl bg-surface-container-lowest p-4 shadow-sm border border-outline-variant flex items-start justify-between">
              <div className="flex flex-col">
                <span className="font-label-sm text-label-sm uppercase tracking-wider text-on-surface-variant font-semibold">Weekly Workload</span>
                <div className="flex items-baseline gap-1 mt-1">
                  <span className="font-tabular-metric-lg text-tabular-metric-lg text-on-surface font-bold">{displayedHours}</span>
                  <span className="font-body-sm text-body-sm text-on-surface-variant">/ {totalHours} hrs allocated</span>
                </div>
                <span className="font-body-sm text-body-sm text-secondary flex items-center gap-1 mt-1 font-semibold">
                  <span className="material-symbols-outlined text-[16px]">check_circle</span>
                  {displayedHours === totalHours ? '100% Workload Visible' : `${Math.round((displayedHours / (totalHours || 1)) * 100)}% Filtered Scope`}
                </span>
              </div>
              <div className="p-2.5 rounded-lg bg-surface-container-low text-secondary border border-outline-variant">
                <span className="material-symbols-outlined text-[24px]">timer</span>
              </div>
            </div>

            <div className="rounded-xl bg-surface-container-lowest p-4 shadow-sm border border-outline-variant flex items-start justify-between">
              <div className="flex flex-col">
                <span className="font-label-sm text-label-sm uppercase tracking-wider text-on-surface-variant font-semibold">Allocated Slots</span>
                <div className="flex items-baseline gap-1 mt-1">
                  <span className="font-tabular-metric-lg text-tabular-metric-lg text-on-surface font-bold">{entries.length}</span>
                  <span className="font-body-sm text-body-sm text-on-surface-variant">of {allEntries.length} total slots</span>
                </div>
                <span className="font-body-sm text-body-sm text-on-surface-variant flex items-center gap-1 mt-1">
                  <span className="material-symbols-outlined text-[16px] text-outline">calendar_month</span> {displayedTheory} theory + {entries.filter(e => e.type === 'lab').length} lab sessions
                </span>
              </div>
              <div className="p-2.5 rounded-lg bg-surface-container-low text-on-surface-variant border border-outline-variant">
                <span className="material-symbols-outlined text-[24px]">view_timeline</span>
              </div>
            </div>

            <div className="rounded-xl bg-surface-container-lowest p-4 shadow-sm border border-outline-variant flex items-start justify-between">
              <div className="flex flex-col">
                <span className="font-label-sm text-label-sm uppercase tracking-wider text-on-surface-variant font-semibold">Department Coordination</span>
                <div className="flex items-baseline gap-1 mt-1">
                  <span className="font-tabular-metric-lg text-tabular-metric-lg text-on-surface font-bold">
                    {deptOptions.length > 0 ? deptOptions.join(' · ') : 'CSE'}
                  </span>
                  <span className="font-body-sm text-body-sm text-on-surface-variant">({deptOptions.length} Branch{deptOptions.length > 1 ? 'es' : ''})</span>
                </div>
                <span className="font-body-sm text-body-sm text-outline flex items-center gap-1 mt-1">
                  Multi-Department Workload &amp; Cross-Branch Teaching
                </span>
              </div>
              <div className="p-2.5 rounded-lg bg-surface-container-low text-outline border border-outline-variant">
                <span className="material-symbols-outlined text-[24px]">domain</span>
              </div>
            </div>
          </div>

          <WeekGrid items={gridItems} dayLabels={dayLabels} todayIndex={isThisWeek ? todayIdx : undefined} />

          <div className="mt-5 rounded-xl bg-surface-container-low p-4 border border-outline-variant flex items-center gap-3 text-xs text-on-surface-variant">
            <span className="material-symbols-outlined text-[20px] text-secondary shrink-0">info</span>
            <span>
              Timetable slot allocations are coordinated across respective offering departments ({deptOptions.join(', ')}). Change requests are routed directly to the Head of Department offering each respective course.
            </span>
          </div>
        </Page>

        {/* Timetable Change & Alternative Slots Modal */}
        <TimetableChangeModal
          isOpen={changeModalOpen}
          onClose={() => setChangeModalOpen(false)}
          selectedEntry={changeModalEntry}
          allEntries={allEntries}
          weekStart={weekStart}
          onSuccess={() => {
            // Success handler
          }}
        />

        {/* My Scheduling Preferences Modal */}
        {prefModalOpen && (
          <Dialog
            open={prefModalOpen}
            onClose={() => setPrefModalOpen(false)}
            title="My Scheduling Preferences &amp; Workload Constraints"
            wide={true}
          >
            <div className="space-y-5 text-xs">
              <p className="text-slate-500">
                Communicate your teaching availability, preferred slots, and hard constraints to HODs during timetable planning:
              </p>

              {prefSuccess && <Banner tone="green">{prefSuccess}</Banner>}

              {/* Preferred Days Checkboxes */}
              <div>
                <label className="block font-bold text-slate-800 uppercase tracking-wider mb-2">
                  Preferred Teaching Days
                </label>
                <div className="flex flex-wrap gap-2">
                  {['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'].map((day, idx) => {
                    const isChecked = prefDays.includes(idx);
                    return (
                      <button
                        key={day}
                        type="button"
                        onClick={() => {
                          setPrefDays((prev) =>
                            isChecked ? prev.filter((d) => d !== idx) : [...prev, idx]
                          );
                        }}
                        className={cn(
                          "px-3 py-1.5 rounded-lg border font-semibold transition-all",
                          isChecked
                            ? "bg-indigo-600 text-white border-indigo-600 shadow-2xs"
                            : "bg-white text-slate-700 border-slate-300 hover:bg-slate-50"
                        )}
                      >
                        {day}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Max Hours Per Day */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block font-bold text-slate-800 uppercase tracking-wider mb-1">
                    Maximum Daily Teaching Hours
                  </label>
                  <input
                    type="number"
                    min={1}
                    max={8}
                    value={prefMaxDailyHours}
                    onChange={(e) => setPrefMaxDailyHours(Number(e.target.value))}
                    className="w-full rounded-lg border border-slate-300 p-2 text-slate-900 focus:outline-none focus:ring-2 focus:ring-indigo-500 font-semibold"
                  />
                  <p className="text-[11px] text-slate-500 mt-1">
                    System warns HOD when proposed schedule exceeds this limit
                  </p>
                </div>
              </div>

              {/* Hard Unavailable Slots */}
              <div className="pt-2 border-t border-slate-200">
                <label className="block font-bold text-slate-800 uppercase tracking-wider mb-2">
                  Hard Unavailable Slots &amp; Conflicts
                </label>
                {prefUnavailable.length > 0 && (
                  <div className="space-y-1.5 mb-3">
                    {prefUnavailable.map((u, i) => {
                      const dayNames = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
                      return (
                        <div
                          key={i}
                          className="flex items-center justify-between p-2 rounded-lg bg-rose-50 border border-rose-200 text-rose-900"
                        >
                          <div>
                            <strong>{dayNames[u.day_of_week]}:</strong> {u.start_time} - {u.end_time} ({u.reason})
                          </div>
                          <button
                            type="button"
                            onClick={() => handleRemoveUnavailableSlot(i)}
                            className="text-rose-700 hover:text-rose-900 font-bold ml-2"
                          >
                            Remove
                          </button>
                        </div>
                      );
                    })}
                  </div>
                )}

                <div className="p-3 rounded-lg bg-slate-50 border border-slate-200 space-y-2">
                  <span className="font-semibold text-slate-700">Add an Unavailable Block:</span>
                  <div className="grid grid-cols-1 sm:grid-cols-4 gap-2">
                    <select
                      value={newUnavailDay}
                      onChange={(e) => setNewUnavailDay(Number(e.target.value))}
                      className="rounded-lg border border-slate-300 p-1.5 bg-white text-slate-800"
                    >
                      {['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'].map((d, idx) => (
                        <option key={d} value={idx}>
                          {d}
                        </option>
                      ))}
                    </select>
                    <input
                      type="time"
                      value={newUnavailStart}
                      onChange={(e) => setNewUnavailStart(e.target.value)}
                      className="rounded-lg border border-slate-300 p-1.5 text-slate-800"
                    />
                    <input
                      type="time"
                      value={newUnavailEnd}
                      onChange={(e) => setNewUnavailEnd(e.target.value)}
                      className="rounded-lg border border-slate-300 p-1.5 text-slate-800"
                    />
                    <input
                      type="text"
                      placeholder="Reason (e.g. Committee Meeting)"
                      value={newUnavailReason}
                      onChange={(e) => setNewUnavailReason(e.target.value)}
                      className="rounded-lg border border-slate-300 p-1.5 text-slate-800"
                    />
                  </div>
                  <div className="flex justify-end pt-1">
                    <Button
                      size="sm"
                      variant="secondary"
                      onClick={handleAddUnavailableSlot}
                      disabled={!newUnavailReason.trim()}
                      className="text-xs"
                    >
                      + Add Block
                    </Button>
                  </div>
                </div>
              </div>

              {/* Additional Notes */}
              <div>
                <label className="block font-bold text-slate-800 uppercase tracking-wider mb-1">
                  General Coordination Notes
                </label>
                <textarea
                  rows={2}
                  value={prefNotes}
                  onChange={(e) => setPrefNotes(e.target.value)}
                  placeholder="e.g. Prefer morning slots on Tuesdays due to lab guidance in the afternoon."
                  className="w-full rounded-lg border border-slate-300 p-2 text-slate-900 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                />
              </div>

              <div className="flex items-center justify-end gap-2 pt-4 border-t border-slate-200">
                <Button variant="secondary" onClick={() => setPrefModalOpen(false)}>
                  Close
                </Button>
                <Button variant="primary" onClick={handleSavePreferences} disabled={savingPref}>
                  {savingPref ? 'Saving...' : 'Save Scheduling Preferences'}
                </Button>
              </div>
            </div>
          </Dialog>
        )}

        {/* Faculty Feedback on Proposed Slot Modal */}
        {feedbackSlot && (
          <Dialog
            open={feedbackSlot !== null}
            onClose={() => setFeedbackSlot(null)}
            title="Feedback on Proposed Timetable Slot"
          >
            <div className="space-y-4 text-xs">
              <div className="p-3 rounded-lg bg-slate-50 border border-slate-200 space-y-1">
                <div className="font-bold text-slate-900">
                  {feedbackSlot.slot.subject_code} - {feedbackSlot.slot.subject_name}
                </div>
                <div className="text-slate-600">
                  {['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'][feedbackSlot.slot.day_of_week]} ·{' '}
                  {feedbackSlot.slot.start_time?.slice(0, 5)} - {feedbackSlot.slot.end_time?.slice(0, 5)} · Room:{' '}
                  {feedbackSlot.slot.room_name}
                </div>
              </div>

              <div>
                <label className="block font-bold text-slate-800 uppercase tracking-wider mb-2">Your Response</label>
                <div className="grid grid-cols-3 gap-2">
                  <button
                    type="button"
                    onClick={() => setFeedbackStatus('ACCEPTED')}
                    className={cn(
                      "p-2.5 rounded-lg border font-bold text-center transition-all",
                      feedbackStatus === 'ACCEPTED'
                        ? "bg-green-600 text-white border-green-600 shadow-xs"
                        : "bg-white text-slate-700 border-slate-300 hover:bg-slate-50"
                    )}
                  >
                    Accept Slot
                  </button>
                  <button
                    type="button"
                    onClick={() => setFeedbackStatus('PREFER_ALTERNATIVE')}
                    className={cn(
                      "p-2.5 rounded-lg border font-bold text-center transition-all",
                      feedbackStatus === 'PREFER_ALTERNATIVE'
                        ? "bg-amber-600 text-white border-amber-600 shadow-xs"
                        : "bg-white text-slate-700 border-slate-300 hover:bg-slate-50"
                    )}
                  >
                    Suggest Alt
                  </button>
                  <button
                    type="button"
                    onClick={() => setFeedbackStatus('CONFLICT_REPORTED')}
                    className={cn(
                      "p-2.5 rounded-lg border font-bold text-center transition-all",
                      feedbackStatus === 'CONFLICT_REPORTED'
                        ? "bg-rose-600 text-white border-rose-600 shadow-xs"
                        : "bg-white text-slate-700 border-slate-300 hover:bg-slate-50"
                    )}
                  >
                    Report Conflict
                  </button>
                </div>
              </div>

              {feedbackStatus === 'PREFER_ALTERNATIVE' && (
                <div>
                  <label className="block font-bold text-slate-800 uppercase tracking-wider mb-1">
                    Preferred Alternative Slot(s)
                  </label>
                  <input
                    type="text"
                    value={feedbackPreferredSlots}
                    onChange={(e) => setFeedbackPreferredSlots(e.target.value)}
                    placeholder="e.g. Wednesday 11:15-12:15, Friday 09:00-10:00"
                    className="w-full rounded-lg border border-slate-300 p-2 text-slate-900 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                  />
                </div>
              )}

              <div>
                <label className="block font-bold text-slate-800 uppercase tracking-wider mb-1">Comments / Reason</label>
                <textarea
                  rows={3}
                  value={feedbackComment}
                  onChange={(e) => setFeedbackComment(e.target.value)}
                  placeholder="Explain why this slot works or conflicts..."
                  className="w-full rounded-lg border border-slate-300 p-2 text-slate-900 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                />
              </div>

              <div className="flex items-center justify-end gap-2 pt-3 border-t border-slate-200">
                <Button variant="secondary" onClick={() => setFeedbackSlot(null)}>
                  Cancel
                </Button>
                <Button variant="primary" onClick={handleSubmitFeedback} disabled={feedbackSubmitting}>
                  {feedbackSubmitting ? 'Submitting...' : 'Submit Feedback'}
                </Button>
              </div>
            </div>
          </Dialog>
        )}
      </div>

      {/* Dedicated Print View: Complete Weekly Timetable across all Periods and Days */}
      <FacultyTimetablePrintSheet
        weekStart={weekStart}
        weekLabel={weekLabel}
        allEntries={allEntries}
        theoryCount={totalTheoryCount}
        totalHours={totalHours}
        facultyDisplayName={facultyDisplayName}
        facultyDesignation={facultyDesignation}
        institutionName={institutionName}
        deptCodes={deptOptions}
      />
    </>
  );
}

/**
 * Dedicated, Print-Ready Weekly Timetable Component
 * Formats a clean, high-contrast, multi-page-capable landscape timetable grid
 * containing all 6 days (Mon-Sat), all periods (0-5), short breaks, lunch recess,
 * subject names, room allocations, class/batch tags, and institutional signatures.
 */
function FacultyTimetablePrintSheet({
  weekStart,
  weekLabel,
  allEntries,
  theoryCount,
  totalHours,
  facultyDisplayName,
  facultyDesignation,
  institutionName,
  deptCodes,
}: {
  weekStart: string;
  weekLabel: string;
  allEntries: WeekEntry[];
  theoryCount: number;
  totalHours: number;
  facultyDisplayName: string;
  facultyDesignation: string;
  institutionName: string;
  deptCodes: string[];
}) {
  const printDays = DAYS.map((d, i) => {
    const date = addDays(weekStart, i);
    const dateObj = parseDate(date);
    return {
      day: d.day,
      short: d.short,
      long: d.long,
      dateFormatted: `${dateObj.getDate()} ${MONTHS[dateObj.getMonth()].slice(0, 3)}`,
    };
  });

  const isCoveredByLab = (day: Day, period: number) => {
    if (period === 1 || period === 3 || period === 5) {
      return allEntries.some((e) => e.day === day && e.period === period - 1 && e.type === 'lab');
    }
    return false;
  };

  const getEntriesForCell = (day: Day, period: number) => {
    return allEntries.filter((e) => e.day === day && e.period === period);
  };

  return (
    <div className="timetable-print-sheet hidden print:block text-slate-900 bg-white">
      {/* 1. Institutional Header */}
      <div className="border-b-2 border-slate-900 pb-1 mb-1">
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-2">
            <div className="w-8 h-8 rounded border border-slate-400 bg-slate-900 text-white flex items-center justify-center font-bold text-xs tracking-wider shrink-0">
              GCOEK
            </div>
            <div>
              <h1 className="text-xs sm:text-sm font-extrabold uppercase tracking-tight text-slate-900 leading-tight">
                {institutionName}
              </h1>
              <p className="text-[9px] text-slate-600 font-medium leading-none mt-0.5">
                (An Autonomous Institute of Government of Maharashtra) • Affiliated to DBATU Lonere
              </p>
              <p className="text-[9.5px] font-bold text-slate-800 uppercase tracking-wide mt-0.5">
                Teaching Allocation: {deptCodes && deptCodes.length > 0 ? deptCodes.join(' • ') : 'CSE'} (Consolidated Multi-Branch Schedule)
              </p>
            </div>
          </div>

          <div className="text-right shrink-0">
            <span className="inline-block px-1.5 py-0.5 rounded bg-slate-100 border border-slate-300 text-[9px] font-bold text-slate-800 uppercase tracking-wider">
              Official Master Schedule
            </span>
            <p className="text-[9px] font-mono font-medium text-slate-600 mt-0.5">
              Gazette Ref: AY 2026-27 / Cross-Dept Schedule
            </p>
            <p className="text-[8.5px] text-slate-500 font-medium">
              Academic Term: {COLLEGE.term}
            </p>
          </div>
        </div>

        {/* Faculty & Session Metadata Strip */}
        <div className="mt-1 pt-1 border-t border-slate-200 grid grid-cols-4 gap-2 text-[9.5px]">
          <div>
            <span className="text-[8.5px] uppercase font-bold text-slate-500 block leading-tight">Faculty Name</span>
            <span className="font-bold text-slate-900 text-[11px] leading-tight">{facultyDisplayName}</span>
          </div>
          <div>
            <span className="text-[8.5px] uppercase font-bold text-slate-500 block leading-tight">Designation</span>
            <span className="font-semibold text-slate-800 text-[10px] leading-tight">{facultyDesignation}</span>
          </div>
          <div>
            <span className="text-[8.5px] uppercase font-bold text-slate-500 block leading-tight">Teaching Week</span>
            <span className="font-bold text-slate-900 text-[10px] leading-tight">{weekLabel}</span>
          </div>
          <div className="text-right sm:text-left">
            <span className="text-[8.5px] uppercase font-bold text-slate-500 block leading-tight">Allocated Workload</span>
            <span className="font-bold text-slate-900 text-[10px] leading-tight">
              {allEntries.length} Periods ({theoryCount} Th + {allEntries.length - theoryCount} Lab · {totalHours} hrs)
            </span>
          </div>
        </div>
      </div>

      {/* 2. Complete Weekly Timetable Table */}
      <table className="w-full border-collapse border border-slate-400 table-fixed text-[9.5px]">
        <thead>
          <tr className="bg-slate-100 text-slate-900 border-b border-slate-400">
            <th className="w-[11%] py-1 px-1 text-center font-bold uppercase tracking-wider text-[9px] border-r border-slate-400">
              Time &amp; Period
            </th>
            {printDays.map((d) => (
              <th key={d.day} className="w-[14.83%] py-1 px-1 text-center border-r border-slate-400 last:border-r-0">
                <div className="font-bold uppercase tracking-wider text-[9px]">{d.long}</div>
                <div className="text-[8.5px] font-normal text-slate-600 mt-0.5">{d.dateFormatted}</div>
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {/* Period 0: 09:15 - 10:15 */}
          <tr className="border-b border-slate-300">
            <td className="py-0.5 px-1 text-center bg-slate-50 border-r border-slate-400 font-mono">
              <div className="font-bold text-[9.5px] text-slate-900 leading-tight">09:15 – 10:15</div>
              <div className="text-[7.5px] uppercase tracking-wider text-slate-500 font-sans font-semibold">Period 1</div>
            </td>
            {printDays.map((d) => {
              if (isCoveredByLab(d.day, 0)) return null;
              const matching = getEntriesForCell(d.day, 0);
              const isLab = matching.some((e) => e.type === 'lab');
              return (
                <PrintTableCell
                  key={d.day}
                  entries={matching}
                  rowSpan={isLab ? 2 : 1}
                  periodTime="09:15 – 10:15"
                />
              );
            })}
          </tr>

          {/* Period 1: 10:15 - 11:15 */}
          <tr className="border-b border-slate-300">
            <td className="py-0.5 px-1 text-center bg-slate-50 border-r border-slate-400 font-mono">
              <div className="font-bold text-[9.5px] text-slate-900 leading-tight">10:15 – 11:15</div>
              <div className="text-[7.5px] uppercase tracking-wider text-slate-500 font-sans font-semibold">Period 2</div>
            </td>
            {printDays.map((d) => {
              if (isCoveredByLab(d.day, 1)) return null;
              const matching = getEntriesForCell(d.day, 1);
              return (
                <PrintTableCell
                  key={d.day}
                  entries={matching}
                  rowSpan={1}
                  periodTime="10:15 – 11:15"
                />
              );
            })}
          </tr>

          {/* Short Break: 11:15 - 11:30 */}
          <tr className="bg-slate-100 text-slate-800 font-bold border-b border-slate-400">
            <td className="py-0.5 px-1 text-center font-mono text-[8px] border-r border-slate-400 bg-slate-200">
              11:15 – 11:30
            </td>
            <td colSpan={6} className="py-0.5 px-1 text-center uppercase tracking-wider text-[8px] font-bold text-slate-700">
              Short Break • Institutional Tea &amp; Refreshment Recess (15 mins)
            </td>
          </tr>

          {/* Period 2: 11:30 - 12:30 */}
          <tr className="border-b border-slate-300">
            <td className="py-0.5 px-1 text-center bg-slate-50 border-r border-slate-400 font-mono">
              <div className="font-bold text-[9.5px] text-slate-900 leading-tight">11:30 – 12:30</div>
              <div className="text-[7.5px] uppercase tracking-wider text-slate-500 font-sans font-semibold">Period 3</div>
            </td>
            {printDays.map((d) => {
              if (isCoveredByLab(d.day, 2)) return null;
              const matching = getEntriesForCell(d.day, 2);
              const isLab = matching.some((e) => e.type === 'lab');
              return (
                <PrintTableCell
                  key={d.day}
                  entries={matching}
                  rowSpan={isLab ? 2 : 1}
                  periodTime="11:30 – 12:30"
                />
              );
            })}
          </tr>

          {/* Period 3: 12:30 - 13:30 */}
          <tr className="border-b border-slate-300">
            <td className="py-0.5 px-1 text-center bg-slate-50 border-r border-slate-400 font-mono">
              <div className="font-bold text-[9.5px] text-slate-900 leading-tight">12:30 – 13:30</div>
              <div className="text-[7.5px] uppercase tracking-wider text-slate-500 font-sans font-semibold">Period 4</div>
            </td>
            {printDays.map((d) => {
              if (isCoveredByLab(d.day, 3)) return null;
              const matching = getEntriesForCell(d.day, 3);
              return (
                <PrintTableCell
                  key={d.day}
                  entries={matching}
                  rowSpan={1}
                  periodTime="12:30 – 13:30"
                />
              );
            })}
          </tr>

          {/* Lunch Recess: 13:30 - 14:15 */}
          <tr className="bg-slate-100 text-slate-800 font-bold border-b border-slate-400">
            <td className="py-0.5 px-1 text-center font-mono text-[8px] border-r border-slate-400 bg-slate-200">
              13:30 – 14:15
            </td>
            <td colSpan={6} className="py-0.5 px-1 text-center uppercase tracking-wider text-[8px] font-bold text-slate-700">
              Mid-Day Recess • Institutional Lunch Break (45 mins)
            </td>
          </tr>

          {/* Period 4: 14:15 - 15:15 */}
          <tr className="border-b border-slate-300">
            <td className="py-0.5 px-1 text-center bg-slate-50 border-r border-slate-400 font-mono">
              <div className="font-bold text-[9.5px] text-slate-900 leading-tight">14:15 – 15:15</div>
              <div className="text-[7.5px] uppercase tracking-wider text-slate-500 font-sans font-semibold">Period 5</div>
            </td>
            {printDays.map((d) => {
              if (isCoveredByLab(d.day, 4)) return null;
              const matching = getEntriesForCell(d.day, 4);
              const isLab = matching.some((e) => e.type === 'lab');
              return (
                <PrintTableCell
                  key={d.day}
                  entries={matching}
                  rowSpan={isLab ? 2 : 1}
                  periodTime="14:15 – 15:15"
                />
              );
            })}
          </tr>

          {/* Period 5: 15:15 - 16:15 */}
          <tr className="border-b border-slate-400">
            <td className="py-0.5 px-1 text-center bg-slate-50 border-r border-slate-400 font-mono">
              <div className="font-bold text-[9.5px] text-slate-900 leading-tight">15:15 – 16:15</div>
              <div className="text-[7.5px] uppercase tracking-wider text-slate-500 font-sans font-semibold">Period 6</div>
            </td>
            {printDays.map((d) => {
              if (isCoveredByLab(d.day, 5)) return null;
              const matching = getEntriesForCell(d.day, 5);
              return (
                <PrintTableCell
                  key={d.day}
                  entries={matching}
                  rowSpan={1}
                  periodTime="15:15 – 16:15"
                />
              );
            })}
          </tr>
        </tbody>
      </table>

      {/* 3. Institutional Signatures & Verification Footer */}
      <div className="timetable-print-signatures mt-1 pt-1 border-t-2 border-slate-800 break-inside-avoid">
        <div className="grid grid-cols-4 gap-3 text-center text-[8.5px]">
          <div>
            <div className="h-4 border-b border-dashed border-slate-400 mb-0.5" />
            <div className="font-bold text-slate-900 leading-tight">{facultyDisplayName}</div>
            <div className="text-[7.5px] text-slate-500">Faculty In-Charge</div>
          </div>
          <div>
            <div className="h-4 border-b border-dashed border-slate-400 mb-0.5" />
            <div className="font-bold text-slate-900 leading-tight">Prof. Timetable In-Charge</div>
            <div className="text-[7.5px] text-slate-500">Department Time Table Committee</div>
          </div>
          <div>
            <div className="h-4 border-b border-dashed border-slate-400 mb-0.5" />
            <div className="font-bold text-slate-900 leading-tight">Dr. A. Kulkarni</div>
            <div className="text-[7.5px] text-slate-500">Head of Department (CSE)</div>
          </div>
          <div>
            <div className="h-4 border-b border-dashed border-slate-400 mb-0.5" />
            <div className="font-bold text-slate-900 leading-tight">Dr. D. S. More</div>
            <div className="text-[7.5px] text-slate-500">Dean (Academics) / Principal</div>
          </div>
        </div>
        <div className="mt-0.5 text-center text-[7.5px] text-slate-500 uppercase tracking-wider font-medium">
          Official Institutional Document • {COLLEGE.name} (Autonomous) • Attendance &amp; Timetable Management System
        </div>
      </div>
    </div>
  );
}

/**
 * Individual Table Cell for the Dedicated Print Timetable Sheet
 */
function PrintTableCell({
  entries,
  rowSpan,
  periodTime,
}: {
  entries: WeekEntry[];
  rowSpan: number;
  periodTime: string;
}) {
  if (entries.length === 0) {
    return (
      <td
        rowSpan={rowSpan}
        className="py-0.5 px-1 border-r border-slate-300 last:border-r-0 bg-white text-center align-middle"
      >
        <span className="text-slate-300 font-mono text-xs select-none">—</span>
      </td>
    );
  }

  const isLab = entries.some((e) => e.type === 'lab');

  return (
    <td
      rowSpan={rowSpan}
      className={cn(
        'py-0.5 px-1 border-r border-slate-300 last:border-r-0 align-top transition-colors',
        isLab ? 'bg-blue-50/40' : 'bg-white'
      )}
    >
      <div className="flex flex-col h-full justify-between gap-0.5 text-left">
        {entries.map((e, idx) => {
          const subName = subjectName(e.subject) !== e.subject ? subjectName(e.subject) : undefined;
          const dept = getEntryDept(e);
          return (
            <div key={idx} className={cn(idx > 0 && 'pt-1 mt-1 border-t border-slate-200')}>
              {/* Type Badge & Department & Time */}
              <div className="flex items-center justify-between gap-1">
                <div className="flex items-center gap-1">
                  <span className="px-1 py-0.2 rounded text-[7.5px] font-extrabold uppercase border border-slate-400 bg-slate-100 text-slate-800">
                    {dept.code}
                  </span>
                  <span className={cn(
                    'px-1 py-0.2 rounded text-[7.5px] font-extrabold uppercase tracking-wider',
                    e.type === 'lab'
                      ? 'bg-blue-600 text-white'
                      : 'bg-slate-700 text-white'
                  )}>
                    {e.type === 'lab' ? 'LAB · 2h' : 'TH · 1h'}
                  </span>
                </div>
                <span className="font-mono text-[8px] font-semibold text-slate-600">
                  {periodTime} • {e.room}
                </span>
              </div>

              {/* Subject Code & Full Name */}
              <div className="font-extrabold text-[9.5px] text-slate-900 mt-0.5 leading-tight">
                <span className="font-mono">{e.subject}</span>
                {subName && <span className="font-sans font-bold"> — {subName}</span>}
              </div>

              {/* Class & Division & Batch */}
              <div className="text-[8.5px] font-semibold text-slate-700 mt-0.5">
                {formatClassLabel(e.classKey)}
                {e.batch && <span className="font-bold text-blue-800 ml-1">({e.batch})</span>}
              </div>

              {/* Cancelled or Rescheduled Notice */}
              {e.cancelledReason && (
                <div className="mt-1 text-[8.5px] font-bold text-rose-800 bg-rose-100/80 px-1 py-0.5 rounded border border-rose-300">
                  ⚠️ Cancelled: {e.cancelledReason}
                </div>
              )}
              {e.rescheduledNote && (
                <div className="mt-1 text-[8.5px] font-bold text-amber-900 bg-amber-100/80 px-1 py-0.5 rounded border border-amber-300">
                  🔄 {e.rescheduledNote}
                </div>
              )}
            </div>
          );
        })}
      </div>
    </td>
  );
}

function GridCard({
  entry: e,
  today,
  clash,
  onOpen,
  onRequestChange,
}: {
  entry: WeekEntry;
  today: boolean;
  clash?: boolean;
  onOpen: () => void;
  onRequestChange: () => void;
}) {
  const isLab = e.type === 'lab';
  const dept = getEntryDept(e);
  const deptStyle = getDeptBadgeStyle(dept.code);
  const yearLevel = getEntryYearLevel(e);

  return (
    <div
      role="button"
      tabIndex={0}
      onClick={onOpen}
      onKeyDown={(ev) => ev.key === 'Enter' && onOpen()}
      className={cn(
        'group h-full w-full rounded-xl p-2.5 text-left transition-all border cursor-pointer flex flex-col justify-between shadow-xs',
        today
          ? 'border-secondary/60 bg-secondary-container/10 hover:bg-secondary-container/20 ring-1 ring-secondary/30'
          : isLab
            ? 'border-secondary/30 bg-surface-container-low hover:bg-surface-container'
            : 'border-outline-variant bg-surface-container-lowest hover:bg-surface-container-low',
        clash && 'ring-2 ring-rose-500/80 border-rose-400',
        e.cancelledReason && 'opacity-60 border-dashed line-through',
      )}
    >
      <div>
        <div className="flex items-center justify-between gap-1 mb-1">
          <span className="font-mono text-[10px] font-bold text-on-surface-variant uppercase">
            {e.period < PERIODS.length ? `${PERIODS[e.period].start}` : ''}
          </span>
          <div className="flex items-center gap-1">
            <span className={cn('px-1.5 py-0.2 rounded font-label-sm text-[9px] font-extrabold uppercase border', deptStyle.badge)}>
              {dept.code}
            </span>
            <span className={cn(
              'px-1.5 py-0.2 rounded font-label-sm text-[9.5px] font-bold uppercase tracking-wider',
              isLab ? 'bg-secondary-container text-on-secondary-container' : 'bg-surface-container-highest text-on-surface',
            )}>
              {isLab ? 'LAB' : 'TH'}
            </span>
          </div>
        </div>

        {clash && (
          <div className="mb-1 px-1.5 py-0.5 rounded text-[9.5px] font-bold bg-rose-50 text-rose-800 border border-rose-300 dark:bg-rose-950/40 dark:text-rose-300 dark:border-rose-800 flex items-center gap-1">
            <span className="material-symbols-outlined text-[12px] text-rose-600">warning</span>
            <span>Collision Warning</span>
          </div>
        )}

        <h4 className="font-headline-sm text-xs font-bold text-on-surface line-clamp-2 leading-snug">
          {e.subject} {subjectName(e.subject) !== e.subject ? `— ${subjectName(e.subject)}` : ''}
        </h4>
        <div className="mt-1 flex items-center gap-1 text-[11px] font-medium text-on-surface-variant">
          <span className="px-1 py-0.2 rounded bg-surface-container-highest text-[10px] font-semibold text-on-surface">
            {yearLevel}
          </span>
          <span className="truncate">{formatClassLabel(e.classKey)}</span>
          {e.batch && <span className="font-bold text-primary">({e.batch})</span>}
        </div>
      </div>

      <div className="mt-2 pt-1.5 border-t border-outline-variant/60 flex items-center justify-between text-[11px] text-on-surface-variant">
        <span className="flex items-center gap-0.5 font-medium">
          <span className="material-symbols-outlined text-[13px] text-outline">location_on</span>
          {e.room}
        </span>
        <button
          type="button"
          onClick={(ev) => {
            ev.stopPropagation();
            onRequestChange();
          }}
          title="Request change to this slot"
          aria-label={`Request change to ${e.subject}`}
          className="opacity-80 group-hover:opacity-100 flex items-center gap-0.5 px-1.5 py-0.5 rounded text-[10.5px] font-bold bg-surface-container-highest text-primary hover:bg-primary hover:text-white transition-all shadow-xs"
        >
          <span className="material-symbols-outlined text-[13px]">edit_calendar</span>
          <span>Change</span>
        </button>
      </div>
    </div>
  );
}

function DayCard({
  entry: e,
  clash,
  onOpen,
  onRequestChange,
}: {
  entry: WeekEntry;
  clash?: boolean;
  onOpen: () => void;
  onRequestChange: () => void;
}) {
  const isLab = e.type === 'lab';
  const dept = getEntryDept(e);
  const deptStyle = getDeptBadgeStyle(dept.code);
  const yearLevel = getEntryYearLevel(e);

  return (
    <div
      role="button"
      tabIndex={0}
      onClick={onOpen}
      onKeyDown={(ev: React.KeyboardEvent) => ev.key === 'Enter' && onOpen()}
      className={cn(
        'p-4 transition-all cursor-pointer rounded-xl bg-surface-container-lowest border border-outline-variant hover:shadow-xs',
        clash && 'ring-2 ring-rose-500/80 border-rose-400',
        e.cancelledReason && 'opacity-60 line-through',
      )}
    >
      <div className="flex items-start justify-between gap-2">
        <div>
          <div className="flex flex-wrap items-center gap-1.5 mb-1">
            <span className={cn('px-1.5 py-0.2 rounded font-label-sm text-[9.5px] font-extrabold uppercase border', deptStyle.badge)}>
              {dept.code}
            </span>
            <span className="font-mono text-xs font-bold text-on-surface-variant">
              {e.period < PERIODS.length ? `${PERIODS[e.period].start} – ${PERIODS[e.period].end}` : ''}
            </span>
            <span className={cn(
              'px-1.5 py-0.2 rounded font-label-sm text-[10px] font-bold uppercase',
              isLab ? 'bg-secondary-container text-on-secondary-container' : 'bg-surface-container-highest text-on-surface',
            )}>
              {isLab ? 'LAB' : 'TH'}
            </span>
            <span className="px-1 py-0.2 rounded bg-surface-container-highest text-[10px] font-semibold text-on-surface">
              {yearLevel}
            </span>
            {clash && (
              <span className="px-1.5 py-0.2 rounded text-[9.5px] font-bold bg-rose-100 text-rose-800 border border-rose-300">
                ⚠️ Clash
              </span>
            )}
          </div>
          <h3 className="text-sm font-bold text-on-surface">
            {e.subject} {subjectName(e.subject) !== e.subject ? `— ${subjectName(e.subject)}` : ''}
          </h3>
          <p className="text-xs text-on-surface-variant mt-0.5">
            {formatClassLabel(e.classKey)} {e.batch && `· ${e.batch}`}
          </p>
        </div>
        <div className="flex flex-col items-end gap-2">
          <span className="text-xs text-on-surface-variant font-semibold">{e.room}</span>
          <button
            type="button"
            onClick={(ev) => {
              ev.stopPropagation();
              onRequestChange();
            }}
            title="Request change to this slot"
            className="flex items-center gap-1 px-2 py-1 rounded-md text-xs font-bold bg-surface-container-highest text-primary hover:bg-primary hover:text-white transition-all shadow-xs"
          >
            <span className="material-symbols-outlined text-[14px]">edit_calendar</span>
            <span>Request Change</span>
          </button>
        </div>
      </div>
    </div>
  );
}