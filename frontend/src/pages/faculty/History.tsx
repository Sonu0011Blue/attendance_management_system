import { Link, useSearchParams } from 'react-router-dom';
import { ArrowRight } from 'lucide-react';
import type { RecordState } from '../../types';
import { CLASSES, COLLEGE, PERIODS, ROLE_USER } from '../../data/catalog';
import { rosterFor } from '../../data/sessions';
import { markCounts, subjectName, useApp } from '../../store/AppStore';
import { MobileHero, Page } from '../../components/Shell';
import { Card, Empty, PageHeader, RecordPill } from '../../components/ui';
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
  const filter = (FILTERS.some((f) => f.value === params.get('filter')) ? params.get('filter') : 'all') as Filter;
  const setFilter = (f: Filter) => setParams(f === 'all' ? {} : { filter: f }, { replace: true });

  const mine = sessions
    .filter((s) => s.facultyId === ROLE_USER.faculty.id && s.record)
    .sort((a, b) => b.date.localeCompare(a.date) || b.period - a.period);
  const list = mine.filter((s) => filter === 'all' || s.record === filter);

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
                    ? 'border-navy bg-navy text-white shadow-sm'
                    : 'border-line-strong bg-white text-ink-700 hover:bg-surface hover:text-ink-900',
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
        <PageHeader
          className="hidden md:flex"
          title="Attendance History"
          subtitle={`Your conducted and draft lecture sessions for ${COLLEGE.term}. Select any session to review student records, complete unmarked rosters, or request corrections.`}
        />

        <div className="mb-5 hidden md:block">{tabs(false)}</div>

        <div className="mb-3.5 flex items-center justify-between text-xs text-ink-500 font-semibold">
          <span>{list.length} session{list.length === 1 ? '' : 's'} recorded</span>
          {filter !== 'all' && (
            <button
              type="button"
              onClick={() => setFilter('all')}
              className="text-accent hover:underline font-bold"
            >
              Clear filter
            </button>
          )}
        </div>

        <div className="grid gap-3.5 sm:grid-cols-2">
          {list.map((s) => {
            const roster = rosterFor(students, s.classKey, s.batch);
            const c = markCounts(s, roster);
            const period = PERIODS[s.period];
            const pct = roster.length > 0 ? (c.present / roster.length) * 100 : 0;

            return (
              <Link
                key={s.id}
                to={`/faculty/session/${s.id}`}
                className="block group rounded-xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-2"
              >
                <Card className="p-5 flex flex-col justify-between h-full transition-all group-hover:shadow-card-hover group-hover:border-line-strong" hoverable>
                  <div>
                    <div className="flex items-center justify-between gap-2 mb-2">
                      <span className="text-xs font-bold text-ink-700 tabular-nums">
                        {fmtDayShort(s.date)} · {period.start} – {period.end}
                      </span>
                      <RecordPill state={s.record!} />
                    </div>

                    <h3 className="text-base font-bold text-ink-900 group-hover:text-accent transition-colors leading-snug">
                      {subjectName(s.subject)}
                    </h3>
                    <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-ink-600">
                      <span className="font-semibold text-ink-800">{CLASSES[s.classKey].label}</span>
                      <span>•</span>
                      <span>{s.room} {s.batch && `(${s.batch})`}</span>
                      <span>•</span>
                      <span>{roster.length} students</span>
                    </div>

                    {/* Breakdown and Visual Mini Progress Bar */}
                    <div className="mt-3.5 space-y-1.5">
                      <div className="flex items-center justify-between text-xs font-semibold tabular-nums">
                        <span className="text-ok-text">{c.present} Present</span>
                        <span className="text-bad-text">{c.absent} Absent</span>
                        {c.unmarked > 0 && <span className="text-warn-text font-bold">{c.unmarked} Unmarked</span>}
                        <span className={cn('font-bold', pct < 75 ? 'text-bad-text' : 'text-ok-text')}>
                          {pct.toFixed(1)}% Attended
                        </span>
                      </div>
                      <div className="h-1.5 w-full rounded-full bg-line overflow-hidden flex">
                        <div
                          className="bg-ok-dot transition-all"
                          style={{ width: `${(c.present / (roster.length || 1)) * 100}%` }}
                        />
                        <div
                          className="bg-bad-dot transition-all"
                          style={{ width: `${(c.absent / (roster.length || 1)) * 100}%` }}
                        />
                      </div>
                    </div>

                    {s.topic && (
                      <p className="mt-3 text-xs text-ink-600 italic bg-surface-subtle p-2 rounded-lg border border-line">
                        Topic: {s.topic}
                      </p>
                    )}
                  </div>

                  <div className="mt-4 pt-3 border-t border-line flex items-center justify-between text-xs font-bold text-accent">
                    <span>{s.record === 'finalized' ? 'Review marks' : 'Continue marking'}</span>
                    <ArrowRight className="h-4 w-4 group-hover:translate-x-1 transition-transform" />
                  </div>
                </Card>
              </Link>
            );
          })}
        </div>

        {list.length === 0 && (
          <Card className="p-12 text-center">
            <Empty title="No Recorded Sessions">
              No lecture sessions match the selected status filter for your account.
            </Empty>
          </Card>
        )}
      </Page>
    </>
  );
}
