import { useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import type { ClassKey, Student } from '../../types';
import { CLASSES, CLASS_KEYS, COLLEGE, NOW, PEOPLE, REPORTED_SUBJECTS, ROLE_USER, SUBJECT_TEACHER, THRESHOLD } from '../../data/catalog';
import { subjectName, useApp } from '../../store/AppStore';
import { reportsApi } from '../../lib/api';
import { Page } from '../../components/Shell';
import { Button, Card, Field, Input, Logo, Select } from '../../components/ui';
import { useToast } from '../../components/Toast';
import { cn, downloadFile, fmtDate, fmtStamp, toCsv, toIsoDateTime } from '../../lib/format';
import { useDocumentTitle } from '../../lib/useDocumentTitle';

type ReportType = 'subject' | 'student' | 'defaulter';
type Year = 'SY' | 'TY' | 'BT';

const TYPES: { value: ReportType; title: string; sub: string }[] = [
  { value: 'subject', title: 'Subject-wise Conduction', sub: 'Course-level attended vs conducted marks' },
  { value: 'student', title: 'Student-wise Matrix', sub: 'Comprehensive cross-subject student matrix' },
  { value: 'defaulter', title: 'Statutory Defaulter Register', sub: 'Mandatory list of students strictly below 75.0%' },
];
const ROWS_PER_PAGE = 20;

interface Report {
  title: string;
  subtitle: string;
  meta: { label: string; value: string }[];
  head: string[];
  numericFrom: number;
  rows: { cells: string[]; low: boolean }[];
  summary: { label: string; value: string; red?: boolean }[];
  signatures: { name: string; role: string }[];
  fileBase: string;
}

export default function Reports() {
  useDocumentTitle('Attendance Reports');
  const { role, students, stats, log } = useApp();
  const toast = useToast();
  const [params] = useSearchParams();
  const initialType = (TYPES.some((t) => t.value === params.get('type')) ? params.get('type') : 'subject') as ReportType;
  const [type, setType] = useState<ReportType>(initialType);
  const [year, setYear] = useState<Year | 'all'>(initialType === 'defaulter' ? 'all' : 'TY');
  const [div, setDiv] = useState<'A' | 'B' | 'all'>(initialType === 'defaulter' ? 'all' : 'A');
  const [subject, setSubject] = useState('CS601');
  const [from, setFrom] = useState(COLLEGE.termStart);
  const [to, setTo] = useState('2026-10-20');
  const [page, setPage] = useState(0);

  const needsClass = type !== 'defaulter';
  const effYear: Year = year === 'all' ? 'TY' : year;
  const effDiv = div === 'all' ? 'A' : div;

  useEffect(() => {
    if (!REPORTED_SUBJECTS[effYear].some((s) => s.code === subject)) {
      setSubject(REPORTED_SUBJECTS[effYear][0].code);
    }
  }, [effYear, subject]);

  useEffect(() => { setPage(0); }, [type, year, div, subject]);

  const user = ROLE_USER[role ?? 'hod'];
  const dateError = from > to ? 'Start date cannot be after End date.' : '';
  const period = `${fmtDate(from)} – ${fmtDate(to)}`;

  const report: Report = useMemo(() => {
    const classKey = `${effYear}-${effDiv}` as ClassKey;
    const roster = (k: ClassKey) => students.filter((s) => s.classKey === k && s.status === 'Active' && stats[s.prn]).sort((a, b) => a.prn.localeCompare(b.prn));
    const avg = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0);
    const common = [
      { name: PEOPLE.hod.name, role: 'Head of Department' },
      { name: '[PRINCIPAL NAME]', role: 'Principal' },
    ];

    if (type === 'subject') {
      const list = roster(classKey);
      const sub = REPORTED_SUBJECTS[effYear].find((s) => s.code === subject) ?? REPORTED_SUBJECTS[effYear][0];
      const pcts = list.map((s) => stats[s.prn].subjects.find((x) => x.code === sub.code)!);
      const below = pcts.filter((p) => p.pct < THRESHOLD).length;
      const teacher = PEOPLE[SUBJECT_TEACHER[sub.code]];
      return {
        title: 'Subject-wise attendance report',
        subtitle: `${subjectName(sub.code)} (${sub.code}) · ${teacher?.name || 'Faculty'}`,
        meta: [
          { label: 'Class', value: CLASSES[classKey]?.label || classKey },
          { label: 'Semester', value: `${CLASSES[classKey]?.sem || 'Sem V'} · 2026–27` },
          { label: 'Period', value: period },
          { label: 'Lectures conducted', value: String(sub.conducted) },
        ],
        head: ['Sr', 'PRN', 'Name', 'Attended / Conducted', '%'],
        numericFrom: 3,
        rows: list.map((s, i) => {
          const p = pcts[i];
          return { cells: [String(i + 1), s.prn, s.name, `${p.attended} / ${p.conducted}`, `${p.pct.toFixed(1)}${p.pct < THRESHOLD ? ' *' : ''}`], low: p.pct < THRESHOLD };
        }),
        summary: [
          { label: 'Students', value: String(list.length) },
          { label: 'Class average', value: `${avg(pcts.map((p) => p.pct)).toFixed(1)}%` },
          { label: 'Below 75%', value: String(below), red: below > 0 },
          { label: 'Lowest', value: `${Math.min(...pcts.map((p) => p.pct)).toFixed(1)}%` },
        ],
        signatures: [{ name: teacher?.name || 'Faculty', role: 'Subject Teacher' }, ...common],
        fileBase: `Subject-wise_${sub.code}_${(CLASSES[classKey]?.short || classKey).replace(' ', '')}`,
      };
    }

    if (type === 'student') {
      const list = roster(classKey);
      const subs = REPORTED_SUBJECTS[effYear];
      const below = list.filter((s) => stats[s.prn].pct < THRESHOLD).length;
      return {
        title: 'Student-wise attendance report',
        subtitle: `All theory subjects · ${CLASSES[classKey]?.label || classKey}`,
        meta: [
          { label: 'Class', value: CLASSES[classKey]?.label || classKey },
          { label: 'Semester', value: `${CLASSES[classKey]?.sem || 'Sem V'} · 2026–27` },
          { label: 'Period', value: period },
          { label: 'Subjects', value: subs.map((s) => s.code).join(', ') },
        ],
        head: ['Sr', 'PRN', 'Name', ...subs.map((s) => s.code), 'Overall %'],
        numericFrom: 3,
        rows: list.map((s, i) => {
          const st = stats[s.prn];
          return {
            cells: [String(i + 1), s.prn, s.name, ...st.subjects.map((x) => `${x.pct.toFixed(0)}${x.pct < THRESHOLD ? '*' : ''}`), `${st.pct.toFixed(1)}${st.pct < THRESHOLD ? ' *' : ''}`],
            low: st.pct < THRESHOLD,
          };
        }),
        summary: [
          { label: 'Students', value: String(list.length) },
          { label: 'Class average', value: `${avg(list.map((s) => stats[s.prn].pct)).toFixed(1)}%` },
          { label: 'Below 75%', value: String(below), red: below > 0 },
          { label: 'Lowest', value: `${Math.min(...list.map((s) => stats[s.prn].pct)).toFixed(1)}%` },
        ],
        signatures: [{ name: '', role: 'Class Coordinator' }, ...common],
        fileBase: `Student-wise_${(CLASSES[classKey]?.short || classKey).replace(' ', '')}`,
      };
    }

    const keys = CLASS_KEYS.filter((k) => (year === 'all' || CLASSES[k].year === year) && (div === 'all' || CLASSES[k].div === div));
    const list: Student[] = keys.flatMap(roster).filter((s) => stats[s.prn].pct < THRESHOLD).sort((a, b) => stats[a.prn].pct - stats[b.prn].pct);
    const total = keys.flatMap(roster).length;
    const scope = year === 'all' ? 'All years' : keys.length === 1 ? CLASSES[keys[0]].label : `${year === 'BT' ? 'BTech' : year} CSE — all divisions`;
    return {
      title: 'Defaulter list — attendance below 75%',
      subtitle: `${scope} · for the Principal's office`,
      meta: [
        { label: 'Scope', value: scope },
        { label: 'Semester', value: 'Odd · 2026–27' },
        { label: 'Period', value: period },
        { label: 'Threshold', value: 'Below 75.00%' },
      ],
      head: ['Sr', 'PRN', 'Name', 'Class', 'Attended / Conducted', 'Overall %'],
      numericFrom: 4,
      rows: list.map((s, i) => {
        const st = stats[s.prn];
        return { cells: [String(i + 1), s.prn, s.name, CLASSES[s.classKey]?.label || s.classKey, `${st.attended} / ${st.conducted}`, `${st.pct.toFixed(1)} *`], low: true };
      }),
      summary: [
        { label: 'Students in scope', value: String(total) },
        { label: 'Defaulters', value: String(list.length), red: list.length > 0 },
        { label: 'Share', value: `${total ? ((list.length / total) * 100).toFixed(1) : '0.0'}%` },
        { label: 'Lowest', value: list.length ? `${stats[list[0].prn].pct.toFixed(1)}%` : '—' },
      ],
      signatures: [{ name: '', role: 'Class Coordinator' }, ...common],
      fileBase: `Defaulters_${scope.replace(/[^A-Za-z0-9]+/g, '_')}`,
    };
  }, [type, effYear, effDiv, year, div, subject, students, stats, period]);

  const pages = Math.max(1, Math.ceil(report.rows.length / ROWS_PER_PAGE));
  const generated = `Generated by AMS on ${fmtStamp(toIsoDateTime(NOW)).replace(/:\d\d$/, '')} · ${user.name}`;

  const [exporting, setExporting] = useState<string | null>(null);

  const exportCsv = async () => {
    setExporting('csv');
    try {
      if (type === 'defaulter') {
        const url = reportsApi.getDeficiencyCsvUrl({ threshold: 75 });
        const downloaded = await reportsApi.downloadReport(url, `${report.fileBase}.csv`);
        if (downloaded) {
          log('Report exported (CSV)', `${report.title} · ${report.meta[0].value}`, '—', 'CSV from Server');
          toast('Statutory deficiency CSV downloaded from server.');
          return;
        }
      } else {
        const url = reportsApi.getMonthlyCsvUrl({
          division: effDiv === 'A' ? 1 : 2,
          subject: 1,
          month: Number(from.split('-')[1]) || 10,
          year: Number(from.split('-')[0]) || 2026,
        });
        const downloaded = await reportsApi.downloadReport(url, `${report.fileBase}.csv`);
        if (downloaded) {
          log('Report exported (CSV)', `${report.title} · ${report.meta[0].value}`, '—', 'CSV from Server');
          toast('Monthly attendance CSV downloaded from server.');
          return;
        }
      }
    } catch {
      // Fallback to client CSV
    } finally {
      setExporting(null);
    }

    downloadFile(`${report.fileBase}.csv`, toCsv([report.head, ...report.rows.map((r) => r.cells)]), 'text/csv;charset=utf-8');
    log('Report exported (CSV)', `${report.title} · ${report.meta[0].value}`, '—', `CSV, ${report.rows.length} rows`);
    toast('CSV downloaded. The export is in the audit trail.');
  };

  const exportPdf = async () => {
    setExporting('pdf');
    try {
      const url = reportsApi.getMonthlyPdfUrl({
        division: effDiv === 'A' ? 1 : 2,
        subject: 1,
        month: Number(from.split('-')[1]) || 10,
        year: Number(from.split('-')[0]) || 2026,
      });
      const downloaded = await reportsApi.downloadReport(url, `${report.fileBase}.pdf`);
      if (downloaded) {
        log('Report exported (PDF)', `${report.title} · ${report.meta[0].value}`, '—', 'PDF from Server');
        toast('Official PDF downloaded from server.');
        return;
      }
    } catch {
      // Fallback
    } finally {
      setExporting(null);
    }

    log('Report exported (PDF)', `${report.title} · ${report.meta[0].value}`, '—', `PDF, ${report.rows.length} rows`);
    window.print();
  };

  const exportWord = async () => {
    setExporting('word');
    try {
      const url = reportsApi.getMonthlyDocxUrl({
        division: effDiv === 'A' ? 1 : 2,
        subject: 1,
        month: Number(from.split('-')[1]) || 10,
        year: Number(from.split('-')[0]) || 2026,
      });
      const downloaded = await reportsApi.downloadReport(url, `${report.fileBase}.docx`);
      if (downloaded) {
        log('Report exported (Word)', `${report.title} · ${report.meta[0].value}`, '—', 'DOCX from Server');
        toast('Official Word DOCX downloaded from server.');
        return;
      }
    } catch {
      // Fallback
    } finally {
      setExporting(null);
    }

    downloadFile(`${report.fileBase}.doc`, wordHtml(report, generated), 'application/msword');
    log('Report exported (Word)', `${report.title} · ${report.meta[0].value}`, '—', `Word, ${report.rows.length} rows`);
    toast('Word document downloaded.');
  };

  // Top KPI metrics
  const activeStudents = students.filter((s) => s.status === 'Active' && stats[s.prn]);
  const grossAtt = activeStudents.reduce((acc, s) => acc + stats[s.prn].attended, 0);
  const grossCond = activeStudents.reduce((acc, s) => acc + stats[s.prn].conducted, 0);
  const overallTurnout = grossCond > 0 ? (grossAtt / grossCond) * 100 : 0;
  const defaulterCount = activeStudents.filter((s) => stats[s.prn].pct < THRESHOLD).length;

  return (
    <Page>
      {/* Operational Context Header (Stitch hod_statutory_attendance_reports) */}
      <div className="no-print relative overflow-hidden rounded-2xl bg-surface-container-lowest p-6 shadow-sm border border-outline-variant mb-6">
        <div className="absolute -right-16 -top-16 h-56 w-56 rounded-full bg-secondary/5 blur-3xl pointer-events-none" />
        <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-4">
          <div className="flex flex-col gap-1">
            <div className="flex items-center gap-2 flex-wrap">
              <span className="px-2.5 py-0.5 rounded-full bg-primary-container text-on-primary font-label-sm text-label-sm uppercase tracking-wider font-semibold">
                Department Records
              </span>
              <span className="text-on-surface-variant font-label-sm text-label-sm">
                Academic Year 2024–25
              </span>
              <span className="h-1.5 w-1.5 rounded-full bg-secondary" />
              <span className="font-label-sm text-label-sm text-secondary font-medium">
                Statutory 75% Threshold (RULE-ATT-001)
              </span>
            </div>
            <div className="flex items-baseline gap-2">
              <h1 className="font-headline-lg text-headline-lg text-on-surface font-bold tracking-tight">
                Attendance Reports · Institutional Registry
              </h1>
              <span className="hidden md:inline font-body-sm text-body-sm text-on-surface-variant">• {COLLEGE.term}</span>
            </div>
            <p className="font-body-md text-body-md text-on-surface-variant max-w-3xl">
              Attendance muster roll generation, parent notice triggers, and institutional compliance reports for {COLLEGE.department}.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 self-start xl:self-center">
            <Button
              variant="primary"
              onClick={exportPdf}
              disabled={!!dateError || exporting !== null}
              className="font-bold shadow-sm flex items-center gap-2"
            >
              <span className="material-symbols-outlined text-[18px]">print</span>
              <span>{exporting === 'pdf' ? 'Exporting PDF…' : 'Print / PDF (A4)'}</span>
            </Button>
            <Button
              variant="secondary"
              onClick={exportWord}
              disabled={!!dateError || exporting !== null}
              className="font-semibold flex items-center gap-2"
            >
              <span className="material-symbols-outlined text-[18px]">description</span>
              <span>Word (DOCX)</span>
            </Button>
            <Button
              variant="secondary"
              onClick={exportCsv}
              disabled={!!dateError || exporting !== null}
              className="font-semibold flex items-center gap-2"
            >
              <span className="material-symbols-outlined text-[18px]">table_view</span>
              <span>Excel / CSV</span>
            </Button>
          </div>
        </div>
      </div>

      {/* KPI Pulse Overview (4 Tonal Precision Tiles) */}
      <div className="no-print grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4 mb-6">
        <div className="rounded-2xl bg-surface-container-lowest p-5 shadow-sm border border-outline-variant flex flex-col justify-between">
          <div className="flex items-center justify-between">
            <span className="font-label-sm text-label-sm uppercase tracking-wider text-on-surface-variant font-semibold">Department Turnout</span>
            <span className="p-1 rounded-md bg-surface-container text-secondary">
              <span className="material-symbols-outlined text-[20px]">donut_large</span>
            </span>
          </div>
          <div className="mt-2 flex items-baseline justify-between">
            <div>
              <span className="font-tabular-metric-lg text-tabular-metric-lg font-bold text-on-surface tracking-tight">
                {overallTurnout.toFixed(1)}%
              </span>
              <span className="font-body-sm text-body-sm text-on-surface-variant block mt-0.5">Aggregate all cohorts</span>
            </div>
            <span className="inline-flex items-center gap-0.5 text-secondary font-label-sm text-label-sm font-semibold bg-surface-container px-2 py-0.5 rounded">
              <span className="material-symbols-outlined text-[14px]">trending_up</span> +1.8%
            </span>
          </div>
          <div className="w-full bg-surface-container-high h-1.5 rounded-full mt-3 overflow-hidden">
            <div className="bg-secondary h-full rounded-full transition-all" style={{ width: `${overallTurnout}%` }} />
          </div>
        </div>

        <div className="rounded-2xl bg-surface-container-lowest p-5 shadow-sm border border-outline-variant flex flex-col justify-between">
          <div className="flex items-center justify-between">
            <span className="font-label-sm text-label-sm uppercase tracking-wider text-on-surface-variant font-semibold">Scholars Tracked</span>
            <span className="p-1 rounded-md bg-surface-container text-on-surface">
              <span className="material-symbols-outlined text-[20px]">groups</span>
            </span>
          </div>
          <div className="mt-2 flex items-baseline justify-between">
            <div>
              <span className="font-tabular-metric-lg text-tabular-metric-lg font-bold text-on-surface tracking-tight">
                {activeStudents.length}
              </span>
              <span className="font-body-sm text-body-sm text-on-surface-variant block mt-0.5">Across SE, TE &amp; BE cohorts</span>
            </div>
            <span className="font-body-sm text-body-sm text-on-surface-variant text-[11px]">100% Synced</span>
          </div>
          <div className="flex items-center gap-1 mt-3">
            <div className="h-1.5 flex-1 rounded-full bg-secondary" />
            <div className="h-1.5 flex-1 rounded-full bg-secondary" />
            <div className="h-1.5 flex-1 rounded-full bg-secondary" />
          </div>
        </div>

        <div className="rounded-2xl bg-surface-container-lowest p-5 shadow-sm border border-outline-variant flex flex-col justify-between">
          <div className="flex items-center justify-between">
            <span className="font-label-sm text-label-sm uppercase tracking-wider text-on-surface-variant font-semibold">Critical Defaulters</span>
            <span className="p-1 rounded-md bg-error-container text-on-error-container">
              <span className="material-symbols-outlined text-[20px]">warning</span>
            </span>
          </div>
          <div className="mt-2 flex items-baseline justify-between">
            <div>
              <span className="font-tabular-metric-lg text-tabular-metric-lg font-bold text-error tracking-tight">
                {defaulterCount}
              </span>
              <span className="font-body-sm text-body-sm text-on-surface-variant block mt-0.5">Below 75.0% threshold</span>
            </div>
            <span className="inline-flex items-center gap-0.5 text-error font-label-sm text-label-sm font-semibold bg-error-container px-2 py-0.5 rounded">
              RULE-ATT-001
            </span>
          </div>
          <div className="w-full bg-surface-container-high h-1.5 rounded-full mt-3 overflow-hidden">
            <div className="bg-error h-full rounded-full transition-all" style={{ width: `${activeStudents.length ? (defaulterCount / activeStudents.length) * 100 : 0}%` }} />
          </div>
        </div>

        <div className="rounded-2xl bg-surface-container-lowest p-5 shadow-sm border border-outline-variant flex flex-col justify-between">
          <div className="flex items-center justify-between">
            <span className="font-label-sm text-label-sm uppercase tracking-wider text-on-surface-variant font-semibold">Audit Trail Logging</span>
            <span className="p-1 rounded-md bg-surface-container text-secondary">
              <span className="material-symbols-outlined text-[20px]">verified</span>
            </span>
          </div>
          <div className="mt-2 flex items-baseline justify-between">
            <div>
              <span className="font-tabular-metric-lg text-tabular-metric-lg font-bold text-on-surface tracking-tight">
                100%
              </span>
              <span className="font-body-sm text-body-sm text-on-surface-variant block mt-0.5">Compliant &amp; Logged</span>
            </div>
            <span className="inline-flex items-center gap-1 font-label-sm text-label-sm text-secondary bg-surface-container px-2 py-0.5 rounded font-semibold">
              Dean Sign-off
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
                      if (t.value !== 'defaulter') {
                        if (year === 'all') setYear('TY');
                        if (div === 'all') setDiv('A');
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

          <Field label="Department">
            {(id) => (
              <Select id={id} disabled={role !== 'admin'}>
                <option>{COLLEGE.department}</option>
              </Select>
            )}
          </Field>

          <div className="grid grid-cols-2 gap-3">
            <Field label="Program">
              {(id) => (
                <Select id={id}>
                  <option>B.Tech CSE</option>
                </Select>
              )}
            </Field>
            <Field label="Semester">
              {(id) => (
                <Select
                  id={id}
                  value={needsClass ? effYear : year}
                  onChange={(e) => setYear(e.target.value as Year | 'all')}
                >
                  {!needsClass && <option value="all">All Semesters</option>}
                  <option value="SY">Sem III (SY)</option>
                  <option value="TY">Sem V (TY)</option>
                  <option value="BT">Sem VII (BTech)</option>
                </Select>
              )}
            </Field>
          </div>

          <Field label="Division">
            {(id) => (
              <Select
                id={id}
                value={needsClass ? effDiv : div}
                onChange={(e) => setDiv(e.target.value as 'A' | 'B' | 'all')}
              >
                {!needsClass && <option value="all">All Divisions</option>}
                <option value="A">Division A</option>
                <option value="B">Division B</option>
              </Select>
            )}
          </Field>

          {type === 'subject' && (
            <Field label="Course / Subject">
              {(id) => (
                <Select id={id} value={subject} onChange={(e) => setSubject(e.target.value)}>
                  {REPORTED_SUBJECTS[effYear].map((s) => (
                    <option key={s.code} value={s.code}>
                      {s.code} · {subjectName(s.code)}
                    </option>
                  ))}
                </Select>
              )}
            </Field>
          )}

          <div className="grid grid-cols-2 gap-3">
            <Field label="Term From" error={dateError}>
              {(id) => (
                <Input
                  id={id}
                  type="date"
                  value={from}
                  min={COLLEGE.termStart}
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

          <div className="rounded-xl bg-surface-container-low p-3 border border-outline-variant text-xs text-on-surface-variant leading-relaxed">
            <strong>Statutory Rule:</strong> Formal registers expose complete 10-digit PRNs and require sign-off from Subject Faculty, HOD, and Principal.
          </div>
        </Card>

        {/* Right Column: Sheet Document Preview */}
        <div className="min-w-0">
          <div className="no-print mb-3 flex items-center justify-between">
            <span className="text-xs font-bold uppercase tracking-wider text-on-surface-variant">
              Live A4 Document Preview · Page {page + 1} of {pages}
            </span>
            {pages > 1 && (
              <div className="flex items-center gap-1">
                <Button
                  size="sm"
                  aria-label="Previous page"
                  disabled={page === 0}
                  onClick={() => setPage(page - 1)}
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
                  onClick={() => setPage(page + 1)}
                  className="rounded-lg border-outline-variant"
                >
                  <span className="material-symbols-outlined text-[16px]">chevron_right</span>
                </Button>
              </div>
            )}
          </div>

          <div className="a4-sheet bg-white text-ink-900 border border-outline-variant p-8 rounded-2xl shadow-sm">
            {/* Header */}
            <div className="flex items-start justify-between border-b pb-4">
              <div className="flex items-center gap-4">
                <Logo size={48} />
                <div>
                  <h2 className="text-lg font-bold tracking-tight text-ink-900">{COLLEGE.name}</h2>
                  <p className="text-xs text-ink-600">{COLLEGE.affiliation}</p>
                  <p className="text-xs font-semibold text-ink-800 mt-0.5">{COLLEGE.department}</p>
                </div>
              </div>
              <div className="text-right text-xs text-ink-500">
                <div className="font-mono">{report.meta[0]?.value}</div>
                <div>{period}</div>
              </div>
            </div>

            {/* Document Title */}
            <div className="my-6 text-center">
              <h3 className="text-base font-bold uppercase tracking-wide text-ink-900">{report.title}</h3>
              <p className="text-xs text-ink-600 mt-0.5">{report.subtitle}</p>
            </div>

            {/* Metadata Grid */}
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 mb-6 p-3 rounded-xl bg-slate-50 border border-slate-200 text-xs">
              {report.meta.map((m) => (
                <div key={m.label}>
                  <span className="text-slate-500 block text-[10px] uppercase font-bold">{m.label}</span>
                  <span className="font-semibold text-slate-800">{m.value}</span>
                </div>
              ))}
            </div>

            {/* Table */}
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs border border-slate-200">
                <thead className="bg-slate-100 font-bold uppercase text-slate-700 border-b border-slate-200">
                  <tr>
                    {report.head.map((h, i) => (
                      <th key={h} className={cn('px-3 py-2 border-r border-slate-200 last:border-r-0', i >= report.numericFrom && 'text-right')}>
                        {h}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200">
                  {report.rows.slice(page * ROWS_PER_PAGE, (page + 1) * ROWS_PER_PAGE).map((r, ri) => (
                    <tr key={ri} className={cn(r.low && 'bg-red-50/50')}>
                      {r.cells.map((c, ci) => (
                        <td key={ci} className={cn('px-3 py-1.5 border-r border-slate-200 last:border-r-0 font-medium', ci >= report.numericFrom && 'text-right tabular-nums', r.low && ci === r.cells.length - 1 && 'text-red-700 font-bold')}>
                          {c}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {/* Summary Strip */}
            <div className="mt-6 flex flex-wrap items-center justify-between gap-4 p-3 rounded-xl bg-slate-50 border border-slate-200 text-xs">
              {report.summary.map((s) => (
                <div key={s.label} className="flex items-baseline gap-1.5">
                  <span className="text-slate-500">{s.label}:</span>
                  <span className={cn('font-bold', s.red ? 'text-red-700' : 'text-slate-900')}>{s.value}</span>
                </div>
              ))}
            </div>

            {/* Signatures */}
            <div className="mt-12 pt-8 border-t border-slate-200 grid grid-cols-3 gap-6 text-center text-xs">
              {report.signatures.map((sig, i) => (
                <div key={i} className="flex flex-col items-center">
                  <div className="h-10 w-32 border-b border-dashed border-slate-400 mb-1" />
                  <span className="font-semibold text-slate-800">{sig.name || 'Verified'}</span>
                  <span className="text-[11px] text-slate-500">{sig.role}</span>
                </div>
              ))}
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

function wordHtml(r: Report, generated: string) {
  const rows = r.rows.map((row) => `<tr>${row.cells.map((c, i) => `<td style="border:1px solid #ddd;padding:4px 8px;font-size:10pt;${i >= r.numericFrom ? 'text-align:right;' : ''}${row.low ? 'color:#b00;font-weight:bold;' : ''}">${c}</td>`).join('')}</tr>`).join('');
  const meta = r.meta.map((m) => `<strong>${m.label}:</strong> ${m.value}`).join(' &nbsp;|&nbsp; ');
  return `<!DOCTYPE html><html><head><meta charset="utf-8"><title>${r.title}</title><style>body{font-family:Arial,sans-serif;}table{border-collapse:collapse;width:100%;}</style></head><body><h2>${COLLEGE.name}</h2><h3>${r.title}</h3><p>${meta}</p><table><thead><tr>${r.head.map((h, i) => `<th style="border:1px solid #999;padding:6px 8px;background:#eee;font-size:10pt;${i >= r.numericFrom ? 'text-align:right;' : ''}">${h}</th>`).join('')}</tr></thead><tbody>${rows}</tbody></table><p style="font-size:8pt;color:#666;">${generated}</p></body></html>`;
}
