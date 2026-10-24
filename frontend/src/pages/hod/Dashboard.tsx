import { useEffect, useRef, useState, type ReactNode } from 'react';
import { useNavigate } from 'react-router-dom';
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
  PctPill,
  Pill,
  SearchInput,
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
      {/* Executive Governance Header Strip (Stitch hod_executive_dashboard) */}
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
              Statutory Audit Window: Wk 11
            </span>
          </div>
          <h1 className="font-headline-lg text-headline-lg text-on-surface font-bold tracking-tight">
            Department Dashboard · Department of Computer Science &amp; Engineering
          </h1>
          <p className="font-body-md text-body-md text-on-surface-variant">
            {COLLEGE.term} • Official Dean-Approved Attendance Registry &amp; Detainment Control (RULE-ATT-001)
          </p>
        </div>

        {/* Action Tray */}
        <div className="flex items-center gap-2.5 flex-wrap shrink-0">
          <button
            type="button"
            onClick={() => window.print()}
            className="flex items-center gap-2 px-4 py-2 rounded-xl bg-surface-container text-on-surface hover:bg-surface-container-high transition-colors font-label-md text-label-md border border-outline-variant shadow-xs"
          >
            <span className="material-symbols-outlined text-[18px]">print</span>
            <span>Print Summary</span>
          </button>
          <Button
            variant="primary"
            onClick={() => navigate('/hod/reports?type=defaulter')}
            className="font-bold shadow-sm flex items-center gap-2"
          >
            <span className="material-symbols-outlined text-[18px] text-secondary-container">shield_with_heart</span>
            <span>Export Attendance Dossier</span>
          </Button>
        </div>
      </section>

      {/* Interactive Institutional Filter Control Strip */}
      <section className="bg-surface-container-lowest rounded-2xl p-4 shadow-sm border border-outline-variant flex flex-wrap items-center justify-between gap-4 mb-6">
        <div className="flex flex-wrap items-center gap-3">
          {/* Program Pill */}
          <div className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-surface-container-low text-on-surface font-label-md text-label-md border border-outline-variant">
            <span className="material-symbols-outlined text-outline text-[16px]">account_tree</span>
            <span className="text-on-surface-variant font-normal">Program:</span>
            <span className="font-semibold text-on-surface">B.Tech CSE</span>
          </div>

          {/* Academic Year Selector */}
          <div aria-label="Year Filter" className="flex items-center bg-surface-container-low p-1 rounded-xl gap-0.5 border border-outline-variant" role="radiogroup">
            {(['all', 'SY', 'TY', 'BT'] as Year[]).map((y) => (
              <button
                key={y}
                type="button"
                onClick={() => { setYear(y); setClassFilter(null); }}
                className={cn(
                  'px-3 py-1 rounded-lg font-label-sm text-label-sm font-semibold transition-all',
                  year === y
                    ? 'bg-primary-container text-on-primary shadow-xs'
                    : 'text-on-surface-variant hover:text-on-surface',
                )}
              >
                {y === 'all' ? 'All Semesters' : y === 'SY' ? 'SE Sem-IV' : y === 'TY' ? 'TE Sem-VI' : 'BE Sem-VIII'}
              </button>
            ))}
          </div>

          {/* Division Selector if classFilter is active */}
          {classFilter && (
            <button
              type="button"
              onClick={() => setClassFilter(null)}
              className="text-xs font-semibold text-secondary hover:underline px-2"
            >
              Reset Class Filter ({CLASSES[classFilter].short})
            </button>
          )}
        </div>

        {/* Audit Status Badge */}
        <div className="flex items-center gap-2 px-3 py-1.5 rounded-lg bg-surface-container text-on-surface-variant font-label-sm text-label-sm ml-auto border border-outline-variant">
          <span className={`material-symbols-outlined text-[16px] ${defaulters.length === 0 ? 'text-secondary' : 'text-error'}`}>
            {defaulters.length === 0 ? 'verified' : 'warning'}
          </span>
          <span>
            Cohort Threshold Status:{' '}
            <strong className={defaulters.length === 0 ? 'text-secondary font-bold' : 'text-error font-bold'}>
              {defaulters.length === 0 ? 'All Compliant (≥75%)' : `${defaulters.length} Below 75% Threshold`}
            </strong>
          </span>
        </div>
      </section>

      {summaryError && (
        <div className="mb-4">
          <Banner tone="amber">
            Authoritative calculation notice: {summaryError} (Displaying cached baseline).
          </Banner>
        </div>
      )}

      {serverSummary && classFilter && (
        <div className="mb-4">
          <Banner tone="info">
            Authoritative <strong>{CLASSES[classFilter].label}</strong> compliance: {serverSummary.deficient_students_count} students strictly below 75.0% threshold out of {serverSummary.total_students} registered.
          </Banner>
        </div>
      )}

      {loadingSummary && (
        <div className="mb-3 text-xs font-semibold text-secondary animate-pulse flex items-center gap-1.5">
          <span className="material-symbols-outlined text-[16px]">schedule</span>
          Synchronizing authoritative departmental compliance metrics from server…
        </div>
      )}

      {/* KPI Cards Grid (Academic Sovereign Bento Style with Sparklines) */}
      <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-4 mb-6">
        {/* KPI 1: Dept Cumulative Avg */}
        <div className="bg-surface-container-lowest rounded-2xl p-5 shadow-sm border border-outline-variant flex flex-col justify-between relative overflow-hidden group hover:shadow-md transition-shadow">
          <div>
            <div className="flex items-center justify-between mb-2">
              <span className="font-label-sm text-label-sm text-on-surface-variant font-bold uppercase tracking-wider">
                Dept Cumulative Avg
              </span>
              <span className="flex items-center gap-1 font-label-sm text-label-sm text-secondary bg-surface-container px-2 py-0.5 rounded-full font-bold">
                <span className="material-symbols-outlined text-[14px]">trending_up</span>+2.1% MoM
              </span>
            </div>
            <div className="flex items-baseline gap-2">
              <span className="font-tabular-metric-lg text-tabular-metric-lg text-on-surface tracking-tight font-bold">
                {deptPct.toFixed(1)}%
              </span>
              <span className="font-label-sm text-label-sm text-on-surface-variant font-medium">/ 100%</span>
            </div>
            <p className="font-body-sm text-body-sm text-on-surface-variant mt-1">
              Statutory Target: <strong className="text-on-surface">75.0%</strong> ({deptPct >= 75 ? `+${(deptPct - 75).toFixed(1)}% safe` : 'Deficit'})
            </p>
          </div>
          {/* Sparkline Canvas Visual */}
          <div className="mt-4 pt-3 flex items-end justify-between gap-1 h-9">
            <div className="w-full bg-surface-container-high h-4 rounded-sm" title="Wk 6: 79%" />
            <div className="w-full bg-surface-container-high h-5 rounded-sm" title="Wk 7: 81%" />
            <div className="w-full bg-surface-container-high h-6 rounded-sm" title="Wk 8: 82.4%" />
            <div className="w-full bg-surface-container-high h-7 rounded-sm" title="Wk 9: 83.1%" />
            <div className="w-full bg-surface-container-high h-6 rounded-sm" title="Wk 10: 82.9%" />
            <div className="w-full bg-secondary h-8 rounded-sm" title="Wk 11: Current" />
          </div>
        </div>

        {/* KPI 2: Critical Defaulters */}
        <div className="bg-surface-container-lowest rounded-2xl p-5 shadow-sm border border-outline-variant flex flex-col justify-between relative overflow-hidden group hover:shadow-md transition-shadow">
          <div>
            <div className="flex items-center justify-between mb-2">
              <span className="font-label-sm text-label-sm text-on-surface-variant font-bold uppercase tracking-wider">
                Critical Defaulters
              </span>
              <span className="flex items-center gap-1 font-label-sm text-label-sm text-error bg-error-container px-2 py-0.5 rounded-full font-bold">
                <span className="material-symbols-outlined text-[14px]">warning</span>&lt;75% Attendance
              </span>
            </div>
            <div className="flex items-baseline gap-2">
              <span className="font-tabular-metric-lg text-tabular-metric-lg text-error tracking-tight font-bold">
                {defaulters.length}
              </span>
              <span className="font-label-sm text-label-sm text-on-surface-variant font-medium">of {active.length} enrolled</span>
            </div>
            <p className="font-body-sm text-body-sm text-on-surface-variant mt-1">
              Below 75% attendance threshold (RULE-ATT-001)
            </p>
          </div>
          <div className="mt-4 pt-3">
            <div className="w-full bg-surface-container-high h-2 rounded-full overflow-hidden">
              <div
                className="bg-error h-full rounded-full transition-all"
                style={{ width: `${active.length > 0 ? (defaulters.length / active.length) * 100 : 0}%` }}
              />
            </div>
          </div>
        </div>

        {/* KPI 3: Incomplete Lectures */}
        <div className="bg-surface-container-lowest rounded-2xl p-5 shadow-sm border border-outline-variant flex flex-col justify-between relative overflow-hidden group hover:shadow-md transition-shadow">
          <div>
            <div className="flex items-center justify-between mb-2">
              <span className="font-label-sm text-label-sm text-on-surface-variant font-bold uppercase tracking-wider">
                Incomplete Logs
              </span>
              <span className={cn(
                'flex items-center gap-1 font-label-sm text-label-sm px-2 py-0.5 rounded-full font-bold',
                incompleteTotal > 0 ? 'bg-error-container text-on-error-container' : 'bg-surface-container text-secondary',
              )}>
                {incompleteTotal > 0 ? 'Pending Filing' : 'All Clear'}
              </span>
            </div>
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
          <div className="mt-4 pt-3 flex items-center justify-between">
            <span className="font-label-sm text-label-sm text-on-surface-variant">SLA Deadline: 24h</span>
            <button
              type="button"
              onClick={sendReminder}
              disabled={reminded || incompleteTotal === 0}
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
            <div className="flex items-baseline gap-2">
              <span className="font-tabular-metric-lg text-tabular-metric-lg text-on-surface tracking-tight font-bold">
                {pending.length}
              </span>
              <span className="font-label-sm text-label-sm text-on-surface-variant font-medium">pending requests</span>
            </div>
            <p className="font-body-sm text-body-sm text-on-surface-variant mt-1">
              {pending.length > 0 ? `Oldest request submitted ${oldestDays}d ago` : 'All requests processed'}
            </p>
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

      {/* Main Grid: Visual Attendance Chart & Action Items */}
      <div className="grid gap-6 lg:grid-cols-[minmax(0,1.75fr)_minmax(0,1.2fr)]">
        <Card className="p-5 shadow-sm border border-outline-variant">
          <div className="mb-4 flex flex-wrap items-baseline justify-between gap-2 border-b border-outline-variant pb-3">
            <div>
              <h2 className="text-base font-bold text-on-surface">Attendance by Class &amp; Division</h2>
              <p className="text-xs text-on-surface-variant mt-0.5">Click any bar to filter students strictly below 75%</p>
            </div>
            {classFilter && (
              <button
                type="button"
                className="text-xs font-bold text-secondary hover:underline"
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

        <Card className="shadow-sm border border-outline-variant flex flex-col justify-between">
          <div>
            <div className="border-b border-outline-variant px-5 py-3.5 bg-surface-container-low flex items-center justify-between rounded-t-xl">
              <h2 className="text-sm font-bold uppercase tracking-wider text-on-surface">
                Statutory Action Items
              </h2>
              <span className="text-xs text-on-surface-variant font-semibold">Priority Queue</span>
            </div>
            <ul className="divide-y divide-outline-variant">
              {pending.length > 0 && (
                <Attention
                  dot="amber"
                  title={`${pending.length} correction requests awaiting approval`}
                  detail={`Oldest from ${PEOPLE[pending[0].facultyId]?.name || 'Faculty'}, submitted ${oldestDays} days ago`}
                  action={<Button size="sm" variant="secondary" onClick={() => navigate('/hod/approvals')}>Review Queue</Button>}
                />
              )}
              {worst && worst.pct < THRESHOLD && (
                <Attention
                  dot="red"
                  title={`${CLASSES[worst.key as ClassKey]?.label} is strictly below 75%`}
                  detail={`${worst.pct.toFixed(1)}% division average · ${worst.below} students deficient`}
                  action={<Button size="sm" variant="secondary" onClick={() => viewClass(worst.key as ClassKey)}>View Defaulters</Button>}
                />
              )}
              {incompleteTotal > 0 && (
                <Attention
                  dot="amber"
                  title={`${incompleteTotal} lecture sessions have Incomplete Records`}
                  detail={incompleteBy.map((x) => `${PEOPLE[x.facultyId]?.name || 'Faculty'} (${x.count})`).join(' · ')}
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
        <Card className="shadow-sm border border-outline-variant overflow-hidden">
          <div className="flex flex-col gap-3 border-b border-outline-variant px-5 py-4 sm:flex-row sm:items-center sm:justify-between bg-surface-container-low">
            <div>
              <h2 className="text-base font-bold text-on-surface">
                Defaulter Registry (Strictly Below 75.0% Threshold)
                {classFilter && <span className="font-semibold text-secondary"> · {CLASSES[classFilter].label}</span>}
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

          {/* Desktop Table View */}
          <div className="hidden overflow-x-auto md:block">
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
                    <td className="px-4 py-3.5 text-on-surface font-medium">{CLASSES[s.classKey]?.label}</td>
                    <td className="px-4 py-3.5"><SubjectPills prn={s.prn} /></td>
                    <td className="px-5 py-3.5 text-right"><PctPill pct={stats[s.prn].pct} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {/* Phone Card Alternatives */}
          <ul className="divide-y divide-outline-variant md:hidden">
            {shown.map((s) => (
              <li key={s.prn} className="p-4 hover:bg-surface-container-low transition-colors">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="font-bold text-sm text-on-surface">{s.name}</div>
                    <div className="text-xs text-on-surface-variant font-mono mt-0.5">{s.prn} · {CLASSES[s.classKey]?.short}</div>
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
            <li className="flex items-start justify-between gap-3 p-3 rounded-lg border border-outline-variant bg-surface-container-low">
              <div>
                <span className="font-bold text-on-surface">Tue 20 Oct, 14:15</span>
                <div className="text-xs text-on-surface-variant mt-0.5">Official duty — DBATU University syllabus committee meeting</div>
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
                <span className="font-bold text-on-surface">Fri 23 Oct, 11:30 · Room 302</span>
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
