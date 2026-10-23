import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { ChevronLeft, ChevronRight, Info, MapPin } from 'lucide-react';
import type { Day } from '../../types';
import { CLASSES, DAYS, PERIODS, ROLE_USER, TODAY, WEEK_START } from '../../data/catalog';
import { subjectName, useApp } from '../../store/AppStore';
import { facultyWeek, span, type WeekEntry } from '../../lib/schedule';
import { MobileHero, Page } from '../../components/Shell';
import { Button, Card, PageHeader, Pill } from '../../components/ui';
import { WeekGrid } from '../../components/WeekGrid';
import { addDays, cn, fmtDayMonth, parseDate, weekdayLong } from '../../lib/format';
import { useDocumentTitle } from '../../lib/useDocumentTitle';

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

const endTime = (e: Pick<WeekEntry, 'period' | 'type'>) => PERIODS[e.period + span(e.type) - 1].end;

export default function FacultyTimetable() {
  useDocumentTitle('My Timetable');
  const { slots, sessions } = useApp();
  const navigate = useNavigate();
  const [weekStart, setWeekStart] = useState(WEEK_START);
  const todayIdx = Math.round((parseDate(TODAY).getTime() - parseDate(weekStart).getTime()) / 864e5);
  const [selected, setSelected] = useState<Day>(todayIdx >= 0 && todayIdx < 6 ? (todayIdx as Day) : 0);
  const [mobileGrid, setMobileGrid] = useState(false);

  const entries = facultyWeek(slots, sessions, ROLE_USER.faculty.id, weekStart);
  const cancelled = entries.filter((e) => e.cancelledReason).length;
  const rescheduled = entries.filter((e) => e.rescheduledNote).length;
  const end = addDays(weekStart, 5);
  const ws = parseDate(weekStart), we = parseDate(end);
  const weekLabel = `${ws.getDate()} – ${we.getDate()} ${MONTHS[we.getMonth()]} ${we.getFullYear()}`;
  const isThisWeek = weekStart === WEEK_START;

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
                <h2 className="text-base font-bold text-ink-900">
                  {weekdayLong(selDate)}, {fmtDayMonth(selDate)}
                </h2>
                {selDate === TODAY && (
                  <span className="inline-block mt-0.5 text-xs font-bold text-accent">
                    • Scheduled for Today
                  </span>
                )}
              </div>
              <span className="text-xs font-semibold text-ink-500">
                {dayEntries.filter((e) => !e.cancelledReason).length} lecture(s)
              </span>
            </div>
            <div className="space-y-3">
              {dayEntries.map((e) => (
                <DayCard key={e.key} entry={e} onOpen={() => open(e)} />
              ))}
              {dayEntries.length === 0 && (
                <Card className="px-4 py-12 text-center text-sm text-ink-500">
                  No lectures scheduled on this day.
                </Card>
              )}
            </div>
          </>
        )}
      </div>

      {/* Desktop: Full Week Grid */}
      <Page className="hidden md:block">
        <PageHeader
          title="My Timetable"
          subtitle={`Week of ${weekLabel} · ${entries.length} weekly periods allocated${cancelled ? ` · ${cancelled} cancelled` : ''}${rescheduled ? ` · ${rescheduled} rescheduled` : ''}`}
          actions={
            <div className="flex items-center gap-1.5">
              <Button
                variant="secondary"
                size="sm"
                aria-label="Previous week"
                onClick={() => setWeekStart(addDays(weekStart, -7))}
              >
                <ChevronLeft className="h-4 w-4" />
              </Button>
              <Button
                variant="secondary"
                size="sm"
                onClick={() => setWeekStart(WEEK_START)}
                disabled={isThisWeek}
                className="font-semibold"
              >
                Current Week
              </Button>
              <Button
                variant="secondary"
                size="sm"
                aria-label="Next week"
                onClick={() => setWeekStart(addDays(weekStart, 7))}
              >
                <ChevronRight className="h-4 w-4" />
              </Button>
            </div>
          }
        />

        {/* Legend Indicators */}
        <div className="mb-5 flex flex-wrap items-center gap-x-6 gap-y-2 text-xs font-semibold text-ink-700 bg-surface-subtle/70 p-3 rounded-xl border border-line">
          <span className="text-ink-500 uppercase tracking-wider text-[11px] font-bold">Legend:</span>
          <span className="inline-flex items-center gap-2">
            <span className="h-3.5 w-3.5 rounded border border-line-strong bg-white shadow-xs" />
            Theory Lecture (1 h)
          </span>
          <span className="inline-flex items-center gap-2">
            <span className="h-3.5 w-3.5 rounded border border-info-border bg-info-fill" />
            Laboratory Practical (2 h)
          </span>
          <span className="inline-flex items-center gap-2 text-ink-500 line-through">
            <span className="h-3.5 w-3.5 rounded border border-dashed border-ink-400 bg-white" />
            Cancelled Session
          </span>
          <Pill tone="amber" dot={false}>Rescheduled</Pill>
          <span className="inline-flex items-center gap-2 text-accent font-bold">
            <span className="h-3.5 w-3.5 rounded border-2 border-accent bg-accent-soft" />
            Active Today
          </span>
        </div>

        <WeekGrid items={gridItems} dayLabels={dayLabels} todayIndex={isThisWeek ? todayIdx : undefined} />

        <div className="mt-5 rounded-lg bg-surface-subtle p-3 border border-line flex items-center gap-2 text-xs text-ink-500">
          <Info className="h-4 w-4 text-ink-400 shrink-0" />
          <span>
            Timetable slot allocations are centrally managed by the Computer Science & Engineering department admin. To propose a permanent slot adjustment or swap, coordinate with the Head of Department.
          </span>
        </div>
      </Page>
    </>
  );
}

function GridCard({
  entry: e, today, onOpen,
}: { entry: WeekEntry; today: boolean; onOpen: () => void }) {
  const cls = CLASSES[e.classKey];
  const canOpen = today && !e.cancelledReason;

  return (
    <button
      type="button"
      onClick={onOpen}
      disabled={!canOpen}
      className={cn(
        'flex h-full w-full flex-col justify-between rounded-lg border p-3 text-left text-xs leading-snug transition-all shadow-xs',
        e.cancelledReason
          ? 'border-dashed border-ink-400 bg-white/70 text-ink-500'
          : e.type === 'lab'
            ? 'border-info-border bg-info-fill hover:bg-info-fill/80'
            : 'border-line-strong bg-white hover:bg-surface',
        today && !e.cancelledReason && 'ring-2 ring-accent border-accent',
        canOpen ? 'cursor-pointer hover:shadow-card' : 'cursor-default',
      )}
    >
      <div>
        <div className={cn('text-xs font-bold text-ink-900', e.cancelledReason && 'text-ink-500 line-through')}>
          {subjectName(e.subject)}
        </div>
        <div className="mt-0.5 text-[11px] text-ink-600 font-medium">
          {e.subject} · {cls.short}{e.batch && ` · ${e.batch}`}
        </div>
        <div className="mt-0.5 text-[11px] text-ink-500 flex items-center gap-1">
          <MapPin className="h-3 w-3 text-ink-400" />
          <span>{e.room}</span>
          <span>•</span>
          <span className="tabular-nums font-semibold">{PERIODS[e.period].start}–{endTime(e)}</span>
        </div>
      </div>

      <div className="mt-2 flex flex-wrap gap-1">
        {e.type === 'lab' && (
          <span className="rounded bg-navy px-1.5 py-0.5 text-[10px] font-bold text-white tracking-wider">
            LAB
          </span>
        )}
        {e.cancelledReason && <Pill tone="gray">Cancelled</Pill>}
        {e.rescheduledNote && <Pill tone="amber" dot={false}>Rescheduled</Pill>}
      </div>
    </button>
  );
}

function DayCard({ entry: e, onOpen }: { entry: WeekEntry; onOpen: () => void }) {
  const today = e.date === TODAY;

  return (
    <Card
      className={cn(
        'flex gap-4 p-4 transition-all shadow-xs',
        e.cancelledReason && 'border-dashed bg-white/60',
        e.type === 'lab' && !e.cancelledReason && 'border-info-border bg-info-fill',
      )}
    >
      <div className="w-14 shrink-0 tabular-nums text-center border-r border-line pr-3">
        <div className="text-sm font-bold text-ink-900">{PERIODS[e.period].start}</div>
        <div className="text-xs text-ink-500">{endTime(e)}</div>
      </div>
      <div className="min-w-0 flex-1">
        <div className={cn('text-sm font-bold text-ink-900 leading-snug', e.cancelledReason && 'text-ink-500 line-through')}>
          {subjectName(e.subject)} <span className="font-normal text-xs text-ink-500">({e.subject})</span>
        </div>
        <div className="mt-0.5 text-xs text-ink-600">
          {CLASSES[e.classKey].label}{e.batch && ` · Batch ${e.batch}`} · {e.room}
        </div>
        <div className="mt-2 flex flex-wrap items-center gap-1.5">
          <span
            className={cn(
              'rounded border px-2 py-0.5 text-xs font-semibold shadow-xs',
              e.type === 'lab' ? 'border-navy bg-navy text-white' : 'border-line-strong bg-white text-ink-700',
            )}
          >
            {e.type === 'lab' ? 'Practical Lab (2 h)' : 'Theory Lecture'}
          </span>
          {e.cancelledReason && <Pill tone="gray">Cancelled</Pill>}
          {e.rescheduledNote && <Pill tone="amber" dot={false}>Rescheduled</Pill>}
        </div>
        {e.cancelledReason && <p className="mt-2 text-xs text-bad-text italic">Reason: {e.cancelledReason}</p>}
        {e.rescheduledNote && <p className="mt-2 text-xs text-warn-text font-medium">{e.rescheduledNote}</p>}
        {today && !e.cancelledReason && (
          <Button variant="link" className="mt-2 text-xs font-bold text-accent" onClick={onOpen}>
            Open Roll Call →
          </Button>
        )}
      </div>
    </Card>
  );
}
