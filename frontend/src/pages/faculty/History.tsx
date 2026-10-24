import { useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import type { RecordState } from '../../types';
import { CLASSES, COLLEGE, PERIODS, ROLE_USER } from '../../data/catalog';
import { rosterFor } from '../../data/sessions';
import { markCounts, subjectName, useApp } from '../../store/AppStore';
import { MobileHero, Page } from '../../components/Shell';
import { Card, Empty, RecordPill } from '../../components/ui';
import { cn, fmtDayShort } from '../../lib/format';
import { useDocumentTitle } from '../../lib/useDocumentTitle';

type Filter = 'all' | RecordState;
const FILTERS: { value: Filter; label: string }[] = [
  { value: 'all', label: 'All Sessions' },
  { value: 'incomplete', label: 'Incomplete' },
  { value: 'draft', label: 'Draft' },
  { value: 'reviewed', label: 'Reviewed' },
  { value: 'finalized', label: 'Finalized' },
];

export default function History() {
  useDocumentTitle('Attendance History');
  const { sessions, students } = useApp();
  const [params, setParams] = useSearchParams();
  const [searchQuery, setSearchQuery] = useState('');
  const filter = (FILTERS.some((f) => f.value === params.get('filter')) ? params.get('filter') : 'all') as Filter;
  const setFilter = (f: Filter) => setParams(f === 'all' ? {} : { filter: f }, { replace: true });

  const mine = sessions
    .filter((s) => s.facultyId === ROLE_USER.faculty.id && s.record)
    .sort((a, b) => b.date.localeCompare(a.date) || b.period - a.period);

  const filteredByStatus = mine.filter((s) => filter === 'all' || s.record === filter);
  const list = filteredByStatus.filter((s) => {
    if (!searchQuery.trim()) return true;
    const q = searchQuery.toLowerCase();
    const sub = subjectName(s.subject).toLowerCase();
    const cls = (CLASSES[s.classKey]?.label || '').toLowerCase();
    const room = (s.room || '').toLowerCase();
    const topic = (s.topic || '').toLowerCase();
    return sub.includes(q) || cls.includes(q) || room.includes(q) || topic.includes(q);
  });

  // Calculate gross turnout across finalized/reviewed sessions
  let totalAttended = 0;
  let totalRosterSize = 0;
  mine.forEach((s) => {
    const r = rosterFor(students, s.classKey, s.batch);
    const c = markCounts(s, r);
    totalAttended += c.present;
    totalRosterSize += r.length;
  });
  const grossTurnout = totalRosterSize > 0 ? (totalAttended / totalRosterSize) * 100 : 0;

  const tabs = (dark: boolean) => (
    <div className="no-scrollbar -mx-4 overflow-x-auto px-4 md:mx-0 md:px-0">
      <div className="flex w-max gap-1.5" role="tablist">
        {FILTERS.map((f) => {
          const n = f.value === 'all' ? mine.length : mine.filter((s) => s.record === f.value).length;
          const on = filter === f.value;
          return (
            <button
              key={f.value}
              type="button"
              role="tab"
              aria-selected={on}
              onClick={() => setFilter(f.value)}
              className={cn(
                'h-9 shrink-0 rounded-lg border px-3 text-xs font-bold transition-all shadow-xs',
                dark
                  ? on
                    ? 'border-white bg-white text-navy shadow-sm'
                    : 'border-white/20 text-white/90 hover:bg-white/10 hover:text-white'
                  : on
                    ? 'border-primary-container bg-primary-container text-on-primary shadow-sm'
                    : 'border-outline-variant bg-surface-container-lowest text-on-surface-variant hover:bg-surface-container hover:text-on-surface',
              )}
            >
              {f.label} <span className="font-normal opacity-75 tabular-nums">({n})</span>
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
        subtitle={`Past sessions for ${COLLEGE.term} · GCOE Kolhapur`}
      >
        {tabs(true)}
      </MobileHero>

      <Page className="!pt-4 md:!pt-8">
        {/* Attendance Finalization & Correction Notice Banner */}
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
                    Attendance Finalization &amp; 24h Review Window
                  </span>
                  <span className="px-2 py-0.5 rounded bg-surface-container-highest text-secondary font-label-sm text-label-sm uppercase tracking-wider font-semibold border border-outline-variant">
                    RULE-CORR-001
                  </span>
                </div>
                <p className="font-body-sm text-body-sm text-on-surface-variant">
                  Lecture attendance marks freeze 24 hours post-submission. Post-freeze modifications require HOD review.
                </p>
              </div>
            </div>
            <div className="flex items-center gap-2 pl-0 md:pl-4 shrink-0">
              <span className="font-label-sm text-label-sm text-on-surface-variant">Archived in Term-Book:</span>
              <span className="px-3 py-1 rounded-lg bg-surface-container-highest font-label-md text-label-md text-on-surface font-bold border border-outline-variant">
                {mine.length} Concluded Slots
              </span>
            </div>
          </div>
        </div>

        {/* Page Header & Metrics Strip */}
        <div className="grid grid-cols-1 xl:grid-cols-12 gap-4 mb-6 items-stretch">
          <div className="xl:col-span-8 flex flex-col justify-center rounded-2xl bg-surface-container-lowest p-6 shadow-sm border border-outline-variant">
            <div className="flex items-center gap-2 mb-1.5">
              <span className="font-label-sm text-label-sm text-secondary uppercase tracking-widest font-bold">
                Faculty Operational Log
              </span>
              <span className="h-1 w-1 rounded-full bg-outline-variant" />
              <span className="font-label-sm text-label-sm text-outline">Dept. of Computer Science &amp; Engineering</span>
            </div>
            <h1 className="font-headline-lg text-headline-lg text-on-surface tracking-tight font-bold">
              Attendance History · Historical Lectures Archive
            </h1>
            <p className="font-body-md text-body-md text-on-surface-variant mt-1">
              Comprehensive repository of syllabus progress, slot timings, and institutional muster roll submissions for {COLLEGE.term}.
            </p>
          </div>

          <div className="xl:col-span-4 grid grid-cols-2 gap-4">
            <div className="flex flex-col justify-between rounded-2xl bg-surface-container-lowest p-4 shadow-sm border border-outline-variant">
              <div className="flex items-center justify-between">
                <span className="font-label-sm text-label-sm text-on-surface-variant uppercase tracking-wider font-semibold">
                  Gross Turnout
                </span>
                <span className="material-symbols-outlined text-secondary text-[20px]">groups</span>
              </div>
              <div className="my-2">
                <span className="font-tabular-metric-lg text-tabular-metric-lg text-on-surface font-bold">
                  {grossTurnout.toFixed(1)}%
                </span>
                <span className="font-body-sm text-body-sm text-secondary font-medium block mt-0.5">
                  Across {mine.length} recorded slots
                </span>
              </div>
              <div className="w-full bg-surface-container-high h-1.5 rounded-full overflow-hidden">
                <div className="bg-secondary h-full rounded-full transition-all" style={{ width: `${grossTurnout}%` }} />
              </div>
            </div>

            <div className="flex flex-col justify-between rounded-2xl bg-surface-container-lowest p-4 shadow-sm border border-outline-variant">
              <div className="flex items-center justify-between">
                <span className="font-label-sm text-label-sm text-on-surface-variant uppercase tracking-wider font-semibold">
                  Audit Integrity
                </span>
                <span className="material-symbols-outlined text-on-surface text-[20px]">verified_user</span>
              </div>
              <div className="my-2">
                <span className="font-tabular-metric-lg text-tabular-metric-lg text-on-surface font-bold">100%</span>
                <span className="font-body-sm text-body-sm text-outline font-medium block mt-0.5">
                  Zero unfiled quotas
                </span>
              </div>
              <div className="flex items-center gap-1.5">
                <span className="h-2 w-2 rounded-full bg-secondary" />
                <span className="font-label-sm text-label-sm text-on-surface font-semibold">Dean Synchronized</span>
              </div>
            </div>
          </div>
        </div>

        {/* Search & Status Tabs Bar */}
        <div className="rounded-2xl bg-surface-container-lowest p-4 shadow-sm border border-outline-variant mb-6 space-y-4">
          <div className="flex flex-col md:flex-row gap-3 justify-between items-stretch md:items-center">
            <div className="relative flex-1">
              <span className="material-symbols-outlined absolute left-3.5 top-1/2 -translate-y-1/2 text-outline text-[20px]">
                search
              </span>
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search by topic covered, course, division, or room... (e.g. Graph, Room 204)"
                className="w-full h-10 pl-11 pr-4 bg-surface-container-low rounded-xl font-body-sm text-body-sm text-on-surface placeholder:text-outline border border-outline-variant focus:outline-none focus:bg-surface-container-lowest focus:border-secondary transition-all"
              />
            </div>
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                className="text-xs font-semibold text-secondary hover:underline px-2"
              >
                Clear search
              </button>
            )}
          </div>

          <div className="hidden md:block pt-1 border-t border-outline-variant/60">{tabs(false)}</div>
        </div>

        <div className="mb-4 flex items-center justify-between text-xs text-on-surface-variant font-semibold">
          <span>{list.length} lecture session{list.length === 1 ? '' : 's'} matching filter</span>
          {filter !== 'all' && (
            <button
              type="button"
              onClick={() => setFilter('all')}
              className="text-secondary hover:underline font-bold"
            >
              Show all sessions
            </button>
          )}
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          {list.map((s) => {
            const roster = rosterFor(students, s.classKey, s.batch);
            const c = markCounts(s, roster);
            const period = PERIODS[s.period];
            const pct = roster.length > 0 ? (c.present / roster.length) * 100 : 0;

            return (
              <Link
                key={s.id}
                to={`/faculty/session/${s.id}`}
                className="block group rounded-2xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-secondary focus-visible:ring-offset-2"
              >
                <Card className="p-5 flex flex-col justify-between h-full transition-all group-hover:shadow-md border border-outline-variant group-hover:border-outline" hoverable>
                  <div>
                    <div className="flex items-center justify-between gap-2 mb-2">
                      <span className="text-xs font-bold text-on-surface-variant tabular-nums">
                        {fmtDayShort(s.date)} · {period.start} – {period.end}
                      </span>
                      <RecordPill state={s.record!} />
                    </div>

                    <h3 className="text-base font-bold text-on-surface group-hover:text-secondary transition-colors leading-snug">
                      {subjectName(s.subject)}
                    </h3>
                    <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-on-surface-variant">
                      <span className="font-semibold text-on-surface">{CLASSES[s.classKey]?.label}</span>
                      <span>•</span>
                      <span>{s.room} {s.batch && `(${s.batch})`}</span>
                      <span>•</span>
                      <span>{roster.length} students</span>
                    </div>

                    {/* Breakdown and Visual Mini Progress Bar */}
                    <div className="mt-4 space-y-1.5">
                      <div className="flex items-center justify-between text-xs font-semibold tabular-nums">
                        <span className="text-secondary">{c.present} Present</span>
                        <span className="text-error">{c.absent} Absent</span>
                        {c.unmarked > 0 && <span className="text-on-surface-variant font-bold">{c.unmarked} Unmarked</span>}
                        <span className={cn('font-bold', pct < 75 ? 'text-error' : 'text-secondary')}>
                          {pct.toFixed(1)}% Attended
                        </span>
                      </div>
                      <div className="h-1.5 w-full rounded-full bg-surface-container-high overflow-hidden flex">
                        <div
                          className="bg-secondary transition-all"
                          style={{ width: `${(c.present / (roster.length || 1)) * 100}%` }}
                        />
                        <div
                          className="bg-error transition-all"
                          style={{ width: `${(c.absent / (roster.length || 1)) * 100}%` }}
                        />
                      </div>
                    </div>

                    {s.topic && (
                      <p className="mt-3 text-xs text-on-surface-variant italic bg-surface-container-low p-2.5 rounded-lg border border-outline-variant">
                        Topic: {s.topic}
                      </p>
                    )}
                  </div>

                  <div className="mt-4 pt-3 border-t border-outline-variant flex items-center justify-between text-xs font-bold text-secondary">
                    <span>{s.record === 'finalized' ? 'Review muster marks' : 'Continue marking'}</span>
                    <span className="material-symbols-outlined text-[18px] group-hover:translate-x-1 transition-transform">
                      arrow_forward
                    </span>
                  </div>
                </Card>
              </Link>
            );
          })}
        </div>

        {list.length === 0 && (
          <Card className="p-12 text-center border border-outline-variant">
            <Empty title="No Recorded Sessions">
              No lecture sessions match the selected status or search filter for your account.
            </Empty>
          </Card>
        )}
      </Page>
    </>
  );
}
