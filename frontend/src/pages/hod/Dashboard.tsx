import { useEffect, useRef, useState, type ReactNode } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  AlertTriangle,
  BarChart3,
  Clock,
  FileText,
  Layers,
  Users,
} from 'lucide-react';
import type { ClassKey } from '../../types';
import { CLASSES, CLASS_KEYS, COLLEGE, NOW, PEOPLE, THRESHOLD } from '../../data/catalog';
import { useApp } from '../../store/AppStore';
import { Page } from '../../components/Shell';
import {
  Banner,
  Button,
  Card,
  Dialog,
  Empty,
  KpiCard,
  PageHeader,
  PctPill,
  Pill,
  SearchInput,
  Select,
} from '../../components/ui';
import { AttendanceChart } from '../../components/AttendanceChart';
import { useToast } from '../../components/Toast';
import { cn, hoursBetween, parseDate } from '../../lib/format';
import { attendanceApi, academicsApi } from '../../lib/api';
import { useDocumentTitle } from '../../lib/useDocumentTitle';

type Year = 'all' | 'SY' | 'TY' | 'BT';

const OTHER_INCOMPLETE = [{ facultyId: 'f-jadhav', count: 3 }];

export default function Dashboard() {
  useDocumentTitle('Department Dashboard');
  const { students, stats, corrections, sessions, log } = useApp();
  const navigate = useNavigate();
  const toast = useToast();
  const [year, setYear] = useState<Year>('all');
  const [classFilter, setClassFilter] = useState<ClassKey | null>(null);
  const [query, setQuery] = useState('');
  const [showAll, setShowAll] = useState(false);
  const [reminded, setReminded] = useState(false);
  const [ttOpen, setTtOpen] = useState(false);
  const [serverSummary, setServerSummary] = useState<any>(null);
  const [loadingSummary, setLoadingSummary] = useState(false);
  const [summaryError, setSummaryError] = useState<string | null>(null);
  const [divisionMap, setDivisionMap] = useState<Record<string, number>>({
    'SY-A': 1, 'SY-B': 2, 'TY-A': 3, 'TY-B': 4, 'BT-A': 5, 'BT-B': 6,
  });
  const tableRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    academicsApi.getDivisions().then((res) => {
      if (res.ok && res.data?.results) {
        const map: Record<string, number> = {};
        for (const div of res.data.results) {
          const key = (div.code || div.name).toUpperCase();
          if (key.includes('TY') && key.includes('B')) map['TY-B'] = div.id;
          else if (key.includes('TY')) map['TY-A'] = div.id;
          else if (key.includes('SY') && key.includes('B')) map['SY-B'] = div.id;
          else if (key.includes('SY')) map['SY-A'] = div.id;
          else if (key.includes('BT') && key.includes('B')) map['BT-B'] = div.id;
          else if (key.includes('BT')) map['BT-A'] = div.id;
          map[div.name] = div.id;
        }
        setDivisionMap((prev) => ({ ...prev, ...map }));
      }
    }).catch(() => {});
  }, []);

  useEffect(() => {
    let isCurrent = true;
    const targetKey = classFilter || 'TY-A';
    const divId = divisionMap[targetKey] || 1;

    setLoadingSummary(true);
    setSummaryError(null);

    attendanceApi.getDivisionSummary(divId)
      .then((res) => {
        if (!isCurrent) return;
        if (res.ok && res.data && res.data.students) {
          setServerSummary(res.data);
        } else if (!res.ok) {
          setSummaryError(res.error?.message || 'Failed to load authoritative division summary.');
        }
      })
      .catch((err) => {
        if (!isCurrent) return;
        setSummaryError(err instanceof Error ? err.message : 'Network error loading division summary.');
      })
      .finally(() => {
        if (isCurrent) setLoadingSummary(false);
      });

    return () => { isCurrent = false; };
  }, [classFilter, divisionMap]);

  const active = students.filter((s) => s.status === 'Active' && stats[s.prn]);
  const sum = (list: typeof active) => {
    const a = list.reduce((x, s) => x + stats[s.prn].attended, 0);
    const c = list.reduce((x, s) => x + stats[s.prn].conducted, 0);
    return c ? (a / c) * 100 : 0;
  };

  const deptPct = sum(active);
  const defaulters = active.filter((s) => stats[s.prn].pct < THRESHOLD);

  const classBars = CLASS_KEYS
    .filter((k) => year === 'all' || CLASSES[k].year === year)
    .map((k) => {
      const list = active.filter((s) => s.classKey === k);
      const below = list.filter((s) => stats[s.prn].pct < THRESHOLD).length;
      return { key: k, label: CLASSES[k].short, pct: sum(list), detail: `${list.length} students · ${below} below 75%`, below };
    });

  const pending = corrections.filter((c) => c.status === 'pending').sort((a, b) => a.requestedAt.localeCompare(b.requestedAt));
  const oldestDays = pending.length ? Math.floor(hoursBetween(parseDate(pending[0].requestedAt), NOW) / 24) : 0;

  const patilIncomplete = sessions.filter((s) => s.record === 'incomplete').length;
  const incompleteBy = [...OTHER_INCOMPLETE, ...(patilIncomplete ? [{ facultyId: 'f-patil', count: patilIncomplete }] : [])];
  const incompleteTotal = incompleteBy.reduce((a, b) => a + b.count, 0);

  const worst = [...classBars].sort((a, b) => a.pct - b.pct)[0];

  const q = query.trim().toLowerCase();
  const tableRows = defaulters
    .filter((s) => (year === 'all' || CLASSES[s.classKey].year === year) && (!classFilter || s.classKey === classFilter))
    .filter((s) => !q || s.name.toLowerCase().includes(q) || s.prn.toLowerCase().includes(q))
    .sort((a, b) => stats[a.prn].pct - stats[b.prn].pct);
  const shown = showAll ? tableRows : tableRows.slice(0, 12);

  const viewClass = (k: ClassKey) => {
    setClassFilter(k);
    setShowAll(true);
    setTimeout(() => tableRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 0);
  };

  const sendReminder = () => {
    log('Reminder sent', 'Incomplete Records', '—', incompleteBy.map((x) => `${PEOPLE[x.facultyId].name} (${x.count})`).join(' · '));
    setReminded(true);
    toast('Reminder emailed to faculty with incomplete sessions.');
  };

  return (
    <Page>
      <PageHeader
        title="Department Dashboard"
        subtitle={`${COLLEGE.department} · ${COLLEGE.term} · Statutory Attendance Monitoring & Defaulter Registry`}
        actions={
          <div className="flex items-center gap-2.5">
            <Select
              aria-label="Year"
              value={year}
              onChange={(e) => { setYear(e.target.value as Year); setClassFilter(null); }}
              className="w-36 text-xs font-semibold"
            >
              <option value="all">All Academic Years</option>
              <option value="SY">Second Year (SY)</option>
              <option value="TY">Third Year (TY)</option>
              <option value="BT">Final Year (B.Tech)</option>
            </Select>
            <Button
              variant="primary"
              onClick={() => navigate('/hod/reports?type=defaulter')}
              className="font-bold shadow-sm"
            >
              <FileText className="h-4 w-4" />
              Generate Statutory Report
            </Button>
          </div>
        }
      />

      {summaryError && (
        <div className="mb-4">
          <Banner tone="amber" icon={<AlertTriangle className="h-5 w-5" />}>
            Authoritative calculation notice: {summaryError} (Displaying cached baseline).
          </Banner>
        </div>
      )}

      {serverSummary && classFilter && (
        <div className="mb-4">
          <Banner tone="info" icon={<Layers className="h-5 w-5" />}>
            Authoritative <strong>{CLASSES[classFilter].label}</strong> compliance: {serverSummary.deficient_students_count} students strictly below 75.0% threshold out of {serverSummary.total_students} registered.
          </Banner>
        </div>
      )}

      {loadingSummary && (
        <div className="mb-3 text-xs font-semibold text-accent animate-pulse flex items-center gap-1.5">
          <Clock className="h-3.5 w-3.5" />
          Synchronizing authoritative departmental compliance metrics from server…
        </div>
      )}

      {/* KPI Cards Grid */}
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4 mb-7">
        <KpiCard
          label="Department Aggregate"
          value={`${deptPct.toFixed(1)}%`}
          valueTone={deptPct < THRESHOLD ? 'red' : 'green'}
          icon={<BarChart3 className="h-5 w-5" />}
        >
          <Pill tone={deptPct < THRESHOLD ? 'red' : 'green'} className="text-[11px]">
            {deptPct < THRESHOLD ? 'Statutory Deficit (< 75%)' : 'Compliant (≥ 75%)'}
          </Pill>
        </KpiCard>

        <KpiCard
          label="Students Below 75%"
          value={defaulters.length}
          valueTone="red"
          suffix={`of ${active.length}`}
          icon={<Users className="h-5 w-5" />}
        >
          <button
            type="button"
            className="text-left text-xs font-semibold text-accent hover:underline flex items-center gap-1 mt-1"
            onClick={() => { setClassFilter(null); setShowAll(true); tableRef.current?.scrollIntoView({ behavior: 'smooth' }); }}
          >
            Inspect Defaulter Roster ↓
          </button>
        </KpiCard>

        <KpiCard
          label="Incomplete Lectures"
          value={incompleteTotal}
          valueTone={incompleteTotal > 0 ? 'amber' : 'green'}
          icon={<AlertTriangle className="h-5 w-5" />}
        >
          <Pill tone={incompleteTotal > 0 ? 'amber' : 'green'} className="text-[11px]">
            {incompleteTotal > 0 ? `${incompleteBy.length} faculty pending completion` : 'All finalized'}
          </Pill>
        </KpiCard>

        <KpiCard
          label="Correction Approvals"
          value={pending.length}
          valueTone={pending.length > 0 ? 'amber' : 'green'}
          icon={<Clock className="h-5 w-5" />}
        >
          {pending.length > 0 ? (
            <Pill tone="amber" className="text-[11px]">
              {pending.length} awaiting review · oldest {oldestDays}d
            </Pill>
          ) : (
            <Pill tone="green" className="text-[11px]">Queue clear</Pill>
          )}
        </KpiCard>
      </div>

      {/* Main Grid: Visual Attendance Chart & Action Items */}
      <div className="grid gap-6 lg:grid-cols-[minmax(0,1.75fr)_minmax(0,1.2fr)]">
        <Card className="p-5 shadow-xs">
          <div className="mb-4 flex flex-wrap items-baseline justify-between gap-2 border-b border-line pb-3">
            <div>
              <h2 className="text-base font-bold text-ink-900">Attendance by Class &amp; Division</h2>
              <p className="text-xs text-ink-500 mt-0.5">Click any bar to filter students strictly below 75%</p>
            </div>
            {classFilter && (
              <button
                type="button"
                className="text-xs font-bold text-accent hover:underline"
                onClick={() => setClassFilter(null)}
              >
                Reset Filter: {CLASSES[classFilter].short}
              </button>
            )}
          </div>
          <AttendanceChart
            bars={classBars}
            selected={classFilter}
            onSelect={(k) => (classFilter === k ? setClassFilter(null) : viewClass(k as ClassKey))}
          />
        </Card>

        <Card className="shadow-xs flex flex-col justify-between">
          <div>
            <div className="border-b border-line px-5 py-3.5 bg-surface-subtle/50 flex items-center justify-between">
              <h2 className="text-sm font-bold uppercase tracking-wider text-ink-900">
                Statutory Action Items
              </h2>
              <span className="text-xs text-ink-500 font-semibold">Priority Queue</span>
            </div>
            <ul className="divide-y divide-line">
              {pending.length > 0 && (
                <Attention
                  dot="amber"
                  title={`${pending.length} correction requests awaiting approval`}
                  detail={`Oldest from ${PEOPLE[pending[0].facultyId].name}, submitted ${oldestDays} days ago`}
                  action={<Button size="sm" variant="secondary" onClick={() => navigate('/hod/approvals')}>Review Queue</Button>}
                />
              )}
              {worst && worst.pct < THRESHOLD && (
                <Attention
                  dot="red"
                  title={`${CLASSES[worst.key as ClassKey].label} is strictly below 75%`}
                  detail={`${worst.pct.toFixed(1)}% division average · ${worst.below} students deficient`}
                  action={<Button size="sm" variant="secondary" onClick={() => viewClass(worst.key as ClassKey)}>View Defaulters</Button>}
                />
              )}
              {incompleteTotal > 0 && (
                <Attention
                  dot="amber"
                  title={`${incompleteTotal} lecture sessions have Incomplete Records`}
                  detail={incompleteBy.map((x) => `${PEOPLE[x.facultyId].name} (${x.count})`).join(' · ')}
                  action={
                    <Button size="sm" variant="secondary" onClick={sendReminder} disabled={reminded}>
                      {reminded ? 'Reminder Sent' : 'Email Faculty'}
                    </Button>
                  }
                />
              )}
              <Attention
                dot="gray"
                title="Cloud Computing cancelled twice this month"
                detail="BTech CSE — Div A · 1 make-up lecture scheduled"
                action={<Button size="sm" variant="secondary" onClick={() => setTtOpen(true)}>Inspect Schedule</Button>}
              />
              <Attention
                dot="navy"
                title="Monthly institutional defaulter list due"
                detail="Statutory report submission to Principal's office"
                action={<Button size="sm" variant="primary" onClick={() => navigate('/hod/reports?type=defaulter')}>Export Formats</Button>}
              />
            </ul>
          </div>
        </Card>
      </div>

      {/* Defaulters Roster Section */}
      <div ref={tableRef} className="scroll-mt-20 mt-8">
        <Card className="shadow-xs overflow-hidden">
          <div className="flex flex-col gap-3 border-b border-line px-5 py-4 sm:flex-row sm:items-center sm:justify-between bg-surface-subtle/40">
            <div>
              <h2 className="text-base font-bold text-ink-900">
                Defaulter Registry (Strictly Below 75.0% Threshold)
                {classFilter && <span className="font-semibold text-accent"> · {CLASSES[classFilter].label}</span>}
              </h2>
              <p className="text-xs text-ink-500 mt-0.5">
                Statutory requirement under Maharashtra Public Universities Act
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
                className="shrink-0 text-xs font-bold text-accent hover:underline"
              >
                {showAll || tableRows.length <= 12 ? `All ${tableRows.length}` : `Lowest 12 of ${tableRows.length}`}
              </button>
            </div>
          </div>

          {/* Desktop Table View */}
          <div className="hidden overflow-x-auto md:block">
            <table className="w-full text-left text-sm">
              <thead className="bg-surface text-xs font-bold uppercase tracking-wider text-ink-500 border-b border-line">
                <tr>
                  <th scope="col" className="px-5 py-3">Student Name</th>
                  <th scope="col" className="px-4 py-3">Permanent Reg. No (PRN)</th>
                  <th scope="col" className="px-4 py-3">Class &amp; Division</th>
                  <th scope="col" className="px-4 py-3">Subject Breakdown</th>
                  <th scope="col" className="px-5 py-3 text-right">Aggregate Attendance</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {shown.map((s) => (
                  <tr key={s.prn} className="hover:bg-surface/60 transition-colors">
                    <td className="px-5 py-3.5 font-bold text-ink-900">{s.name}</td>
                    <td className="px-4 py-3.5 tabular-nums font-mono text-xs text-ink-600">{s.prn}</td>
                    <td className="px-4 py-3.5 text-ink-700 font-medium">{CLASSES[s.classKey].label}</td>
                    <td className="px-4 py-3.5"><SubjectPills prn={s.prn} /></td>
                    <td className="px-5 py-3.5 text-right"><PctPill pct={stats[s.prn].pct} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {/* Phone Card Alternatives */}
          <ul className="divide-y divide-line md:hidden">
            {shown.map((s) => (
              <li key={s.prn} className="p-4 hover:bg-surface transition-colors">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="font-bold text-sm text-ink-900">{s.name}</div>
                    <div className="text-xs text-ink-500 font-mono mt-0.5">{s.prn} · {CLASSES[s.classKey].short}</div>
                  </div>
                  <PctPill pct={stats[s.prn].pct} />
                </div>
                <div className="mt-2.5"><SubjectPills prn={s.prn} /></div>
              </li>
            ))}
          </ul>

          {shown.length === 0 && (
            <div className="py-12">
              <Empty title="No Defaulters Found">
                <p>No students match the current deficiency filters or search query.</p>
                {(query || classFilter || year !== 'all') && (
                  <div className="mt-4">
                    <Button
                      size="sm"
                      variant="secondary"
                      onClick={() => { setQuery(''); setClassFilter(null); setYear('all'); }}
                    >
                      Reset All Filters
                    </Button>
                  </div>
                )}
              </Empty>
            </div>
          )}
        </Card>
      </div>

      {/* Cloud Computing Schedule Modal */}
      {ttOpen && (
        <Dialog open={ttOpen} onClose={() => setTtOpen(false)} title="Timetable Schedule Log · Cloud Computing">
          <ul className="space-y-3 text-sm">
            <li className="flex items-start justify-between gap-3 p-3 rounded-lg border border-line bg-surface-subtle">
              <div>
                <span className="font-bold text-ink-900">Tue 20 Oct, 14:15</span>
                <div className="text-xs text-ink-600 mt-0.5">Official duty — DBATU University syllabus committee meeting</div>
              </div>
              <Pill tone="gray">Cancelled</Pill>
            </li>
            <li className="flex items-start justify-between gap-3 p-3 rounded-lg border border-line bg-surface-subtle">
              <div>
                <span className="font-bold text-ink-900">Thu 8 Oct, 14:15</span>
                <div className="text-xs text-ink-600 mt-0.5">Faculty on sanctioned medical leave</div>
              </div>
              <Pill tone="gray">Cancelled</Pill>
            </li>
            <li className="flex items-start justify-between gap-3 p-3 rounded-lg border border-line bg-surface-subtle">
              <div>
                <span className="font-bold text-ink-900">Fri 23 Oct, 11:30 · Room 302</span>
                <div className="text-xs text-ink-600 mt-0.5">Make-up session arranged for Tue 20 Oct lecture</div>
              </div>
              <Pill tone="amber" dot={false}>Rescheduled</Pill>
            </li>
          </ul>
          <p className="mt-4 text-xs text-ink-500 leading-relaxed">
            Statutory Rule: Formally cancelled lectures are excluded from student attendance percentage denominators.
          </p>
        </Dialog>
      )}
    </Page>
  );
}

function Attention({
  dot, title, detail, action,
}: { dot: 'amber' | 'red' | 'gray' | 'navy'; title: string; detail: string; action: ReactNode }) {
  return (
    <li className="flex items-center gap-3.5 px-5 py-3.5 hover:bg-surface/50 transition-colors">
      <span
        className={cn(
          'h-2.5 w-2.5 shrink-0 rounded-full shadow-xs',
          { amber: 'bg-warn-dot', red: 'bg-bad-dot', gray: 'bg-mute-dot', navy: 'bg-navy' }[dot],
        )}
      />
      <div className="min-w-0 flex-1">
        <div className="text-sm font-bold text-ink-900 leading-snug">{title}</div>
        <div className="text-xs text-ink-500 leading-normal mt-0.5">{detail}</div>
      </div>
      <div className="shrink-0">{action}</div>
    </li>
  );
}

function SubjectPills({ prn }: { prn: string }) {
  const { stats } = useApp();
  return (
    <div className="flex flex-wrap gap-1.5">
      {stats[prn].subjects.map((s) => (
        <Pill
          key={s.code}
          tone={s.pct < THRESHOLD ? 'red' : 'green'}
          dot={false}
          className="rounded-md tabular-nums text-xs"
        >
          {s.code} · {Math.round(s.pct)}%
        </Pill>
      ))}
    </div>
  );
}
