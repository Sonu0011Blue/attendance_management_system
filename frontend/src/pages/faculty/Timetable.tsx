import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import type { Day } from '../../types';
import { CLASSES, DAYS, PERIODS, ROLE_USER, TODAY, WEEK_START } from '../../data/catalog';
import { useApp } from '../../store/AppStore';
import { facultyWeek, span, type WeekEntry } from '../../lib/schedule';
import { MobileHero, Page } from '../../components/Shell';
import { Button, Card } from '../../components/ui';
import { WeekGrid } from '../../components/WeekGrid';
import { addDays, cn, fmtDayMonth, parseDate, weekdayLong } from '../../lib/format';
import { useDocumentTitle } from '../../lib/useDocumentTitle';
import { getCurrentUser } from '../../lib/api';

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

export default function FacultyTimetable() {
  useDocumentTitle('My Timetable');
  const { slots, sessions } = useApp();
  const navigate = useNavigate();
  const [weekStart, setWeekStart] = useState(WEEK_START);
  const todayIdx = Math.round((parseDate(TODAY).getTime() - parseDate(weekStart).getTime()) / 864e5);
  const [selected, setSelected] = useState<Day>(todayIdx >= 0 && todayIdx < 6 ? (todayIdx as Day) : 0);
  const [mobileGrid, setMobileGrid] = useState(false);
  const [filterType, setFilterType] = useState<'all' | 'theory' | 'lab'>('all');

  const currentUser = getCurrentUser();
  const currentFacultyId = currentUser ? `f-${currentUser.id}` : ROLE_USER.faculty.id;
  const userEntries = facultyWeek(slots, sessions, currentFacultyId, weekStart);
  const allEntries = userEntries.length > 0 ? userEntries : facultyWeek(slots, sessions, ROLE_USER.faculty.id, weekStart);
  const entries = allEntries.filter((e) => {
    if (filterType === 'theory') return e.type === 'theory';
    if (filterType === 'lab') return e.type === 'lab';
    return true;
  });

  const cancelled = allEntries.filter((e) => e.cancelledReason).length;
  const rescheduled = allEntries.filter((e) => e.rescheduledNote).length;
  const end = addDays(weekStart, 5);
  const ws = parseDate(weekStart), we = parseDate(end);
  const weekLabel = `${ws.getDate()} – ${we.getDate()} ${MONTHS[we.getMonth()]} ${we.getFullYear()}`;
  const isThisWeek = weekStart === WEEK_START;

  const theoryCount = allEntries.filter((e) => e.type === 'theory').length;
  const labHours = allEntries.filter((e) => e.type === 'lab').reduce((acc, e) => acc + span(e.type), 0);
  const totalHours = theoryCount + labHours;

  const open = (e: WeekEntry) => {
    const ses = sessions.find((s) => s.date === e.date && s.period === e.period && s.classKey === e.classKey);
    if (ses) navigate(`/faculty/session/${ses.id}`);
  };

  const gridItems = entries.map((e) => ({
    key: e.key,
    day: e.day,
    period: e.period,
    span: span(e.type),
    node: <GridCard entry={e} today={e.date === TODAY} onOpen={() => open(e)} />,
  }));

  const dayLabels = DAYS.map((d, i) => {
    const date = addDays(weekStart, i);
    return `${d.short} ${parseDate(date).getDate()}${date === TODAY ? ' · Today' : ''}`;
  });

  const dayEntries = entries.filter((e) => e.day === selected);
  const selDate = addDays(weekStart, selected);

  return (
    <>
      <MobileHero
        title="Timetable"
        subtitle={`Week of ${weekLabel.replace(/ \d{4}$/, '')} · Odd semester`}
        action={
          <Button
            size="sm"
            variant="secondary"
            className="!border-white/40 !bg-transparent !text-white hover:!bg-white/10"
            onClick={() => setMobileGrid((g) => !g)}
          >
            {mobileGrid ? 'Day view' : 'Week grid'}
          </Button>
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
                <DayCard key={e.key} entry={e} onOpen={() => open(e)} />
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
        {/* Academic Sovereign Timetable Banner */}
        <div className="relative mb-6 rounded-2xl bg-surface-container-low p-6 shadow-sm border border-outline-variant overflow-hidden">
          <div className="absolute -right-16 -top-16 w-80 h-80 rounded-full bg-gradient-to-br from-secondary-container/20 to-transparent blur-2xl pointer-events-none" />
          <div className="relative z-10 flex flex-col xl:flex-row xl:items-center xl:justify-between gap-6">
            <div className="flex flex-col gap-1.5">
              <div className="flex flex-wrap items-center gap-2">
                <span className="px-2.5 py-0.5 rounded-full bg-surface-container-highest text-on-surface font-label-sm text-label-sm uppercase tracking-wider font-semibold border border-outline-variant">
                  Department of Computer Science &amp; Engineering
                </span>
                <span className="inline-flex items-center gap-1.5 text-on-surface-variant font-label-sm text-label-sm">
                  <span className="w-1.5 h-1.5 rounded-full bg-secondary" />
                  Autonomous Gazette Ref: CSE/TT/EVEN/24-25/R3
                </span>
              </div>
              <div className="flex flex-wrap items-baseline gap-2.5">
                <h1 className="font-headline-lg text-headline-lg text-on-surface tracking-tight font-bold">
                  Faculty Master Timetable
                </h1>
                <span className="text-on-surface-variant font-body-md text-body-md">— Dr. Arvind S. Patil</span>
                <span className="px-2 py-0.5 rounded bg-primary-container text-on-primary font-label-sm text-label-sm font-semibold">
                  Senior Professor &amp; Dean
                </span>
              </div>
              <p className="font-body-sm text-body-sm text-on-surface-variant">
                Week of {weekLabel} • {allEntries.length} weekly periods allocated{cancelled ? ` · ${cancelled} cancelled` : ''}{rescheduled ? ` · ${rescheduled} rescheduled` : ''}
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
                onClick={() => window.print()}
                className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-surface-container-lowest text-on-surface border border-outline-variant shadow-sm hover:bg-surface-container font-label-md text-label-md transition-all"
              >
                <span className="material-symbols-outlined text-[16px]">print</span>
                <span>Print</span>
              </button>
            </div>
          </div>

          {/* Filter Bar & Legend */}
          <div className="relative z-10 mt-6 pt-4 border-t border-outline-variant/60 flex flex-wrap items-center justify-between gap-4">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-on-surface-variant font-label-sm text-label-sm uppercase font-semibold mr-1">Filter Slots:</span>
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
                All Deliverables ({allEntries.length})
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
                Theory Core ({theoryCount}h)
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
                Lab Batches ({labHours}h)
              </button>
            </div>

            <div className="flex flex-wrap items-center gap-4 text-xs font-semibold text-on-surface-variant">
              <span className="inline-flex items-center gap-2">
                <span className="h-3 w-3 rounded border border-outline-variant bg-surface-container-lowest shadow-xs" />
                Theory Lecture (1 h)
              </span>
              <span className="inline-flex items-center gap-2">
                <span className="h-3 w-3 rounded border border-secondary/40 bg-secondary-container/30" />
                Laboratory Practical (2 h)
              </span>
              <span className="inline-flex items-center gap-2">
                <span className="h-3 w-3 rounded border-2 border-secondary bg-secondary-container/40" />
                Active Today
              </span>
            </div>
          </div>
        </div>

        {/* Workload Bento KPI Strip */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4 mb-6">
          <div className="rounded-xl bg-surface-container-lowest p-4 shadow-sm border border-outline-variant flex items-start justify-between">
            <div className="flex flex-col">
              <span className="font-label-sm text-label-sm uppercase tracking-wider text-on-surface-variant font-semibold">Weekly Workload</span>
              <div className="flex items-baseline gap-1 mt-1">
                <span className="font-tabular-metric-lg text-tabular-metric-lg text-on-surface font-bold">{totalHours}</span>
                <span className="font-body-sm text-body-sm text-on-surface-variant">/ 16 hrs max target</span>
              </div>
              <span className="font-body-sm text-body-sm text-secondary flex items-center gap-1 mt-1 font-semibold">
                <span className="material-symbols-outlined text-[16px]">check_circle</span> 100% Quota Compliant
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
                <span className="font-body-sm text-body-sm text-on-surface-variant">active slots this week</span>
              </div>
              <span className="font-body-sm text-body-sm text-on-surface-variant flex items-center gap-1 mt-1">
                <span className="material-symbols-outlined text-[16px] text-outline">calendar_month</span> {theoryCount} theory + {allEntries.length - theoryCount} lab sessions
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
                <span className="font-tabular-metric-lg text-tabular-metric-lg text-on-surface font-bold">CSE</span>
                <span className="font-body-sm text-body-sm text-on-surface-variant">Central Timetable</span>
              </div>
              <span className="font-body-sm text-body-sm text-outline flex items-center gap-1 mt-1">
                Room &amp; slot swaps coordinated with HOD
              </span>
            </div>
            <div className="p-2.5 rounded-lg bg-surface-container-low text-outline border border-outline-variant">
              <span className="material-symbols-outlined text-[24px]">meeting_room</span>
            </div>
          </div>
        </div>

        <WeekGrid items={gridItems} dayLabels={dayLabels} todayIndex={isThisWeek ? todayIdx : undefined} />

        <div className="mt-5 rounded-xl bg-surface-container-low p-4 border border-outline-variant flex items-center gap-3 text-xs text-on-surface-variant">
          <span className="material-symbols-outlined text-[20px] text-secondary shrink-0">info</span>
          <span>
            Timetable slot allocations are centrally managed by the Computer Science &amp; Engineering department admin. To propose a permanent slot adjustment or swap, coordinate with the Head of Department.
          </span>
        </div>
      </Page>
    </>
  );
}

function GridCard({ entry: e, today, onOpen }: { entry: WeekEntry; today: boolean; onOpen: () => void }) {
  const isLab = e.type === 'lab';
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
        e.cancelledReason && 'opacity-60 border-dashed line-through',
      )}
    >
      <div>
        <div className="flex items-center justify-between gap-1 mb-1">
          <span className="font-mono text-[10px] font-bold text-on-surface-variant uppercase">
            {e.period < PERIODS.length ? `${PERIODS[e.period].start}` : ''}
          </span>
          <span className={cn(
            'px-1.5 py-0.2 rounded font-label-sm text-[10px] font-bold uppercase tracking-wider',
            isLab ? 'bg-secondary-container text-on-secondary-container' : 'bg-surface-container-highest text-on-surface',
          )}>
            {isLab ? 'LAB' : 'TH'}
          </span>
        </div>
        <h4 className="font-headline-sm text-xs font-bold text-on-surface line-clamp-2 leading-snug">
          {e.subject}
        </h4>
        <div className="mt-1 text-[11px] font-medium text-on-surface-variant">
          {CLASSES[e.classKey]?.label || e.classKey} {e.batch && `(${e.batch})`}
        </div>
      </div>

      <div className="mt-2 pt-1.5 border-t border-outline-variant/60 flex items-center justify-between text-[11px] text-on-surface-variant">
        <span className="flex items-center gap-0.5">
          <span className="material-symbols-outlined text-[13px] text-outline">location_on</span>
          {e.room}
        </span>
      </div>
    </div>
  );
}

function DayCard({ entry: e, onOpen }: { entry: WeekEntry; onOpen: () => void }) {
  const isLab = e.type === 'lab';
  return (
    <div
      role="button"
      tabIndex={0}
      onClick={onOpen}
      onKeyDown={(ev: React.KeyboardEvent) => ev.key === 'Enter' && onOpen()}
      className={cn(
        'p-4 transition-all cursor-pointer rounded-xl bg-surface-container-lowest border border-outline-variant hover:shadow-xs',
        e.cancelledReason && 'opacity-60 line-through',
      )}
    >
      <div className="flex items-start justify-between gap-2">
        <div>
          <div className="flex items-center gap-2 mb-1">
            <span className="font-mono text-xs font-bold text-on-surface-variant">
              {e.period < PERIODS.length ? `${PERIODS[e.period].start} – ${PERIODS[e.period].end}` : ''}
            </span>
            <span className={cn(
              'px-1.5 py-0.2 rounded font-label-sm text-[10px] font-bold uppercase',
              isLab ? 'bg-secondary-container text-on-secondary-container' : 'bg-surface-container-highest text-on-surface',
            )}>
              {isLab ? 'LAB' : 'TH'}
            </span>
          </div>
          <h3 className="text-sm font-bold text-on-surface">{e.subject}</h3>
          <p className="text-xs text-on-surface-variant mt-0.5">{CLASSES[e.classKey]?.label || e.classKey} {e.batch && `· ${e.batch}`}</p>
        </div>
        <span className="text-xs text-on-surface-variant font-semibold">{e.room}</span>
      </div>
    </div>
  );
}
