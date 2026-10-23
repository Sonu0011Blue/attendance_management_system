import { useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { ArrowRight, CheckCircle2, Clock, Plus, XCircle } from 'lucide-react';
import type { Correction, CorrectionStatus, Mark } from '../../types';
import { CLASSES, NOW, PERIODS, ROLE_USER } from '../../data/catalog';
import { rosterFor } from '../../data/sessions';
import { subjectName, useApp } from '../../store/AppStore';
import { correctionsApi } from '../../lib/api';
import { MobileHero, Page } from '../../components/Shell';
import { Banner, Button, Card, CorrectionPill, Dialog, Empty, Field, MarkPill, PageHeader, Select, Textarea } from '../../components/ui';
import { useToast } from '../../components/Toast';
import { cn, fmtDayShort, fmtDayTime, hoursBetween, parseDate, prn4, sessionStart } from '../../lib/format';
import { useDocumentTitle } from '../../lib/useDocumentTitle';

type Filter = 'all' | CorrectionStatus;
const FILTERS: { value: Filter; label: string }[] = [
  { value: 'all', label: 'All' },
  { value: 'auto', label: 'Auto-applied' },
  { value: 'pending', label: 'Pending HOD' },
  { value: 'approved', label: 'Approved' },
  { value: 'rejected', label: 'Rejected' },
];

export default function Corrections() {
  useDocumentTitle('Corrections');
  const { corrections, sessions } = useApp();
  const [params, setParams] = useSearchParams();
  const [filter, setFilter] = useState<Filter>('all');
  const newFor = params.get('new');
  const [open, setOpen] = useState(!!newFor);

  const [serverCorrections, setServerCorrections] = useState<Correction[] | null>(null);
  const [, setLoadingServerCorrections] = useState(false);

  useEffect(() => {
    setLoadingServerCorrections(true);
    correctionsApi.getRequests({ page_size: '200' })
      .then((res) => {
        if (res.ok && res.data) {
          const mapped: Correction[] = (res.data.results || []).map((r: any) => ({
            id: String(r.id),
            prn: r.student_display,
            sessionId: '',
            facultyId: ROLE_USER.faculty.id,
            from: (r.old_status?.toLowerCase() || 'unmarked') as Mark,
            to: (r.new_status?.toLowerCase() || 'present') as Mark,
            reason: r.reason,
            status: (r.status === 'AUTO_APPLIED' ? 'auto' : r.status === 'PENDING' ? 'pending' : r.status === 'APPROVED' ? 'approved' : 'rejected') as CorrectionStatus,
            requestedAt: r.created_at,
          }));
          setServerCorrections(mapped);
        }
      })
      .catch(() => {})
      .finally(() => setLoadingServerCorrections(false));
  }, []);

  const mine = (serverCorrections !== null ? serverCorrections : corrections)
    .filter((c) => c.facultyId === ROLE_USER.faculty.id)
    .sort((a, b) => b.requestedAt.localeCompare(a.requestedAt));
  const list = mine.filter((c) => filter === 'all' || c.status === filter);

  const closeDialog = () => {
    setOpen(false);
    if (newFor) setParams({}, { replace: true });
  };

  const tabs = (dark: boolean) => (
    <div className="no-scrollbar -mx-4 overflow-x-auto px-4 md:mx-0 md:px-0">
      <div className="flex w-max gap-1.5" role="tablist">
        {FILTERS.map((f) => {
          const n = f.value === 'all' ? mine.length : mine.filter((c) => c.status === f.value).length;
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
        title="My Corrections"
        subtitle="Self-correction & HOD approval requests"
        action={
          <Button
            size="sm"
            className="!border-white/40 !bg-transparent !text-white hover:!bg-white/10"
            onClick={() => setOpen(true)}
          >
            New Request
          </Button>
        }
      >
        {tabs(true)}
      </MobileHero>

      <Page className="!pt-4 md:!pt-8">
        <PageHeader
          className="hidden md:flex"
          title="Attendance Corrections"
          subtitle="Statutory 24-hour self-correction window (RULE-CORR-001). Corrections within 24 hours of lecture apply immediately with immutable audit trails. Older or finalized sessions require Head of Department approval."
          actions={
            <Button variant="primary" onClick={() => setOpen(true)} className="font-bold shadow-sm">
              <Plus className="h-4 w-4" />
              New Correction Request
            </Button>
          }
        />

        <div className="mb-5 hidden md:block">{tabs(false)}</div>

        <div className="mb-3.5 flex items-center justify-between text-xs text-ink-500 font-semibold">
          <span>{list.length} correction record{list.length === 1 ? '' : 's'}</span>
          {filter !== 'all' && (
            <button type="button" onClick={() => setFilter('all')} className="text-accent hover:underline font-bold">
              Show all
            </button>
          )}
        </div>

        <div className="grid gap-3.5 lg:grid-cols-2">
          {list.map((c) => (
            <CorrectionCard key={c.id} c={c} sessions={sessions} />
          ))}
        </div>

        {list.length === 0 && (
          <Card className="p-12 text-center">
            <Empty title="No Corrections Found">
              No correction requests match the selected status filter.
            </Empty>
          </Card>
        )}
      </Page>

      <NewCorrection open={open} onClose={closeDialog} initialSession={newFor} />
    </>
  );
}

function CorrectionCard({ c, sessions }: { c: Correction; sessions: ReturnType<typeof useApp>['sessions'] }) {
  const { students } = useApp();
  const s = sessions.find((x) => x.id === c.sessionId);
  const st = students.find((x) => x.prn === c.prn);
  const afterHours = s ? Math.round(hoursBetween(sessionStart(s.date, s.period), parseDate(c.requestedAt))) : 0;

  return (
    <Card className="p-5 flex flex-col justify-between shadow-xs transition-shadow" hoverable>
      <div>
        <div className="flex items-start justify-between gap-2 mb-2">
          <div>
            <div className="text-base font-bold text-ink-900">
              <span className="font-mono text-xs font-semibold px-2 py-0.5 rounded bg-surface-subtle text-ink-700 border border-line mr-2">
                ••••{prn4(c.prn)}
              </span>
              {st?.name || 'Student'}
            </div>
          </div>
          <CorrectionPill status={c.status} />
        </div>

        {s && (
          <div className="text-xs text-ink-600 font-medium flex items-center gap-1.5 flex-wrap">
            <span className="font-bold text-ink-800">{subjectName(s.subject)}</span>
            <span>•</span>
            <span>{fmtDayShort(s.date)}, {PERIODS[s.period].start}</span>
            <span>•</span>
            <span>{CLASSES[s.classKey].label}{s.batch && ` · ${s.batch}`}</span>
          </div>
        )}

        {/* Change comparison display */}
        <div className="mt-3.5 flex items-center gap-3 p-2.5 rounded-lg bg-surface-subtle border border-line">
          <span className="text-xs text-ink-500 font-semibold">Change:</span>
          <div className="flex items-center gap-2">
            <MarkPill mark={c.from} size="sm" />
            <ArrowRight className="h-4 w-4 text-ink-400" />
            <MarkPill mark={c.to} size="sm" />
          </div>
        </div>

        <div className="mt-3 text-xs leading-relaxed text-ink-700">
          <span className="font-bold text-ink-900">Justification:</span> {c.reason}
        </div>
      </div>

      <div className="mt-4 pt-3 border-t border-line text-[11px] text-ink-500 font-medium">
        {c.status === 'auto' && (
          <span className="text-ok-text flex items-center gap-1 font-semibold">
            <CheckCircle2 className="h-3.5 w-3.5" />
            Applied automatically within 24h window ({fmtDayTime(c.requestedAt)}) · Logged to audit
          </span>
        )}
        {c.status === 'pending' && (
          <span className="text-warn-text flex items-center gap-1 font-semibold">
            <Clock className="h-3.5 w-3.5" />
            Submitted {afterHours}h post-lecture ({fmtDayTime(c.requestedAt)}) · Awaiting HOD review
          </span>
        )}
        {c.status === 'approved' && (
          <span className="text-ok-text flex items-center gap-1 font-semibold">
            <CheckCircle2 className="h-3.5 w-3.5" />
            Approved by HOD ({fmtDayTime(c.decidedAt!)}){c.decisionNote ? ` · Note: ${c.decisionNote}` : ''}
          </span>
        )}
        {c.status === 'rejected' && (
          <span className="text-bad-text flex items-center gap-1 font-semibold">
            <XCircle className="h-3.5 w-3.5" />
            Rejected by HOD ({fmtDayTime(c.decidedAt!)}){c.decisionNote ? ` · Note: ${c.decisionNote}` : ''}
          </span>
        )}
      </div>
    </Card>
  );
}

function NewCorrection({
  open, onClose, initialSession,
}: { open: boolean; onClose: () => void; initialSession: string | null }) {
  const { sessions, students, requestCorrection } = useApp();
  const toast = useToast();
  const eligible = sessions
    .filter((s) => s.facultyId === ROLE_USER.faculty.id && s.record && s.record !== 'draft')
    .sort((a, b) => b.date.localeCompare(a.date) || b.period - a.period);

  const [sessionId, setSessionId] = useState(
    initialSession && eligible.some((s) => s.id === initialSession) ? initialSession : eligible[0]?.id ?? '',
  );
  const session = eligible.find((s) => s.id === sessionId);
  const roster = useMemo(() => (session ? rosterFor(students, session.classKey, session.batch) : []), [session, students]);
  const [prn, setPrn] = useState('');
  const [to, setTo] = useState<Mark>('present');
  const [reason, setReason] = useState('');
  const [errors, setErrors] = useState<Record<string, string>>({});

  const current: Mark = session && prn ? session.marks[prn] ?? 'unmarked' : 'unmarked';
  const hours = session ? hoursBetween(sessionStart(session.date, session.period), NOW) : 0;
  const instant = session && hours <= 24 && session.record !== 'finalized';

  const submit = () => {
    const e: Record<string, string> = {};
    if (!prn) e.prn = 'Choose a student from the session roster.';
    else if (current === to) e.to = `The student is already marked ${to === 'present' ? 'Present' : 'Absent'}.`;
    if (reason.trim().length < 10) e.reason = 'Enter a complete statutory reason (at least 10 characters) for audit compliance.';
    setErrors(e);
    if (Object.keys(e).length || !session) return;
    const cor = requestCorrection({ sessionId: session.id, prn, to, reason: reason.trim() });
    toast(cor.status === 'auto' ? 'Correction applied immediately and logged to audit.' : 'Correction sent to the Head of Department for review.');
    setPrn('');
    setReason('');
    setErrors({});
    onClose();
  };

  return (
    <Dialog
      open={open}
      onClose={onClose}
      title="Request Attendance Correction"
      footer={
        <div className="flex gap-2.5">
          <Button variant="ghost" onClick={onClose}>Cancel</Button>
          <Button variant="primary" onClick={submit} className="font-bold">
            {instant ? 'Apply Correction Immediately' : 'Submit to HOD for Approval'}
          </Button>
        </div>
      }
    >
      <div className="space-y-4">
        <Field label="Select Lecture Session" required>
          {(id) => (
            <Select id={id} value={sessionId} onChange={(e) => { setSessionId(e.target.value); setPrn(''); }}>
              {eligible.map((s) => (
                <option key={s.id} value={s.id}>
                  {fmtDayShort(s.date)} {PERIODS[s.period].start} · {subjectName(s.subject)} · {CLASSES[s.classKey].short}{s.batch ? ` ${s.batch}` : ''}
                </option>
              ))}
            </Select>
          )}
        </Field>

        <Field label="Select Student" required error={errors.prn}>
          {(id) => (
            <Select
              id={id}
              value={prn}
              onChange={(e) => {
                setPrn(e.target.value);
                const m = session?.marks[e.target.value] ?? 'unmarked';
                setTo(m === 'present' ? 'absent' : 'present');
                setErrors({});
              }}
            >
              <option value="">Choose a student from this lecture…</option>
              {roster.map((s) => {
                const m = session?.marks[s.prn] ?? 'unmarked';
                return (
                  <option key={s.prn} value={s.prn}>
                    ••••{prn4(s.prn)} — {s.name} (Currently: {m === 'present' ? 'Present' : m === 'absent' ? 'Absent' : 'Unmarked'})
                  </option>
                );
              })}
            </Select>
          )}
        </Field>

        <div>
          <label className="mb-1.5 block text-xs font-bold uppercase tracking-wider text-ink-500">
            Correction Direction
          </label>
          <div className="flex items-center gap-3 p-3 rounded-lg border border-line bg-surface-subtle">
            <div className="flex items-center gap-1.5 text-xs font-medium text-ink-600">
              <span>Current mark:</span>
              <MarkPill mark={current} size="sm" />
            </div>
            <ArrowRight className="h-4 w-4 text-ink-400" />
            <div className="flex items-center gap-1.5">
              <span className="text-xs font-medium text-ink-600">Correct to:</span>
              <div className="flex gap-1">
                {(['present', 'absent'] as Mark[]).map((m) => (
                  <button
                    key={m}
                    type="button"
                    onClick={() => setTo(m)}
                    className={cn(
                      'px-3 py-1 rounded-md text-xs font-bold transition-all shadow-xs',
                      to === m
                        ? m === 'present'
                          ? 'bg-ok-fill text-ok-text ring-1 ring-ok-ring font-extrabold'
                          : 'bg-bad-fill text-bad-text ring-1 ring-bad-ring font-extrabold'
                        : 'bg-white text-ink-600 border border-line hover:bg-surface',
                    )}
                  >
                    {m === 'present' ? 'Present' : 'Absent'}
                  </button>
                ))}
              </div>
            </div>
          </div>
          {errors.to && <p className="mt-1.5 text-xs font-semibold text-bad-text">{errors.to}</p>}
        </div>

        <Field label="Statutory Reason / Justification" required error={errors.reason} hint="Minimum 10 characters. Recorded in the immutable audit trail.">
          {(id) => (
            <Textarea
              id={id}
              value={reason}
              invalid={!!errors.reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder="e.g. Student was on authorized NSS camp duty with prior approval."
            />
          )}
        </Field>

        {session && (
          <Banner tone={instant ? 'green' : 'amber'}>
            {instant ? (
              <span className="font-medium">
                <strong>Instant Self-Correction:</strong> This lecture was held within the last 24 hours ({Math.round(hours)}h ago). The correction will apply immediately and generate an audit trail record.
              </span>
            ) : session.record === 'finalized' ? (
              <span className="font-medium">
                <strong>HOD Approval Required:</strong> This session has been locked as finalized. The change requires explicit review by the Head of Department.
              </span>
            ) : (
              <span className="font-medium">
                <strong>HOD Approval Required:</strong> Lecture was held {Math.round(hours)} hours ago (exceeds the 24-hour self-correction window). Routed to HOD queue.
              </span>
            )}
          </Banner>
        )}
      </div>
    </Dialog>
  );
}
