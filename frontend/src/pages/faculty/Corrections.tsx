import { useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import type { Correction, CorrectionStatus, Mark } from '../../types';
import { CLASSES, NOW, PERIODS, ROLE_USER } from '../../data/catalog';
import { rosterFor } from '../../data/sessions';
import { subjectName, useApp } from '../../store/AppStore';
import { correctionsApi } from '../../lib/api';
import { MobileHero, Page } from '../../components/Shell';
import { Banner, Button, Card, CorrectionPill, Dialog, Empty, Field, MarkPill, Select, Textarea } from '../../components/ui';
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

  const pendingCount = mine.filter((c) => c.status === 'pending').length;
  const approvedCount = mine.filter((c) => c.status === 'approved' || c.status === 'auto').length;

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
        {/* Statutory Context Banner */}
        <div className="relative overflow-hidden rounded-2xl bg-surface-container-low p-6 shadow-sm border border-outline-variant mb-6">
          <div className="absolute -right-16 -top-16 w-80 h-80 rounded-full bg-secondary/5 blur-3xl pointer-events-none" />
          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 relative z-10">
            <div className="flex flex-col gap-1.5">
              <div className="flex items-center gap-2 flex-wrap">
                <span className="px-2.5 py-0.5 rounded-full bg-secondary-container text-on-secondary-container font-label-sm text-label-sm uppercase tracking-wider font-bold">
                  Correction Workflow
                </span>
                <span className="font-label-sm text-label-sm text-outline font-medium tracking-wide">
                  RULE-CORR-001 / RULE-CORR-002
                </span>
                <span className="inline-flex items-center gap-1 font-label-sm text-label-sm text-secondary font-semibold">
                  <span className="material-symbols-outlined text-[16px]">verified_user</span> Audit Trail Logging Active
                </span>
              </div>
              <h1 className="font-headline-lg text-headline-lg text-on-surface font-bold tracking-tight">
                Attendance Corrections &amp; Duty Approvals
              </h1>
              <p className="font-body-sm text-body-sm text-on-surface-variant max-w-3xl">
                Statutory 24-hour self-correction window (RULE-CORR-001). Corrections within 24 hours of lecture apply immediately with immutable audit trails. Older or finalized sessions require Head of Department approval.
              </p>
            </div>

            <div className="flex items-center gap-2 self-start lg:self-center shrink-0">
              <Button
                variant="primary"
                onClick={() => setOpen(true)}
                className="font-bold shadow-sm flex items-center gap-1.5"
              >
                <span className="material-symbols-outlined text-[18px]">add</span>
                <span>New Correction Request</span>
              </Button>
            </div>
          </div>

          {/* Quick Metrics Ribbon */}
          <div className="mt-5 pt-4 border-t border-outline-variant/60 flex items-center justify-between flex-wrap gap-4">
            <div className="flex items-center gap-4 text-xs font-semibold">
              <span className="text-on-surface-variant">
                Pending HOD Review: <strong className="text-secondary">{pendingCount}</strong>
              </span>
              <span className="text-on-surface-variant">
                Approved / Applied: <strong className="text-on-surface">{approvedCount}</strong>
              </span>
            </div>
            <div className="flex items-center gap-2 text-xs text-on-surface-variant">
              <span className="material-symbols-outlined text-[16px] text-secondary">schedule</span>
              <span>Avg SLA Turnaround: &lt; 24 hours</span>
            </div>
          </div>
        </div>

        <div className="mb-6 hidden md:block">{tabs(false)}</div>

        <div className="mb-4 flex items-center justify-between text-xs text-on-surface-variant font-semibold">
          <span>{list.length} correction record{list.length === 1 ? '' : 's'}</span>
          {filter !== 'all' && (
            <button type="button" onClick={() => setFilter('all')} className="text-secondary hover:underline font-bold">
              Show all
            </button>
          )}
        </div>

        <div className="grid gap-4 lg:grid-cols-2">
          {list.map((c) => (
            <CorrectionCard key={c.id} c={c} sessions={sessions} />
          ))}
        </div>

        {list.length === 0 && (
          <Card className="p-12 text-center border border-outline-variant">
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
    <Card className="p-5 flex flex-col justify-between shadow-xs transition-shadow border border-outline-variant" hoverable>
      <div>
        <div className="flex items-start justify-between gap-2 mb-2">
          <div>
            <div className="text-base font-bold text-on-surface">
              <span className="font-mono text-xs font-semibold px-2 py-0.5 rounded bg-surface-container-high text-on-surface border border-outline-variant mr-2">
                ••••{prn4(c.prn)}
              </span>
              {st?.name || 'Student'}
            </div>
          </div>
          <CorrectionPill status={c.status} />
        </div>

        {s && (
          <div className="text-xs text-on-surface-variant font-medium flex items-center gap-1.5 flex-wrap">
            <span className="font-bold text-on-surface">{subjectName(s.subject)}</span>
            <span>•</span>
            <span>{fmtDayShort(s.date)}, {PERIODS[s.period]?.start}</span>
            <span>•</span>
            <span>{CLASSES[s.classKey]?.label}{s.batch && ` · ${s.batch}`}</span>
          </div>
        )}

        {/* Change comparison display */}
        <div className="mt-3.5 flex items-center gap-3 p-3 rounded-xl bg-surface-container-low border border-outline-variant">
          <span className="text-xs text-on-surface-variant font-semibold">Change:</span>
          <div className="flex items-center gap-2">
            <MarkPill mark={c.from} size="sm" />
            <span className="material-symbols-outlined text-[16px] text-outline">arrow_forward</span>
            <MarkPill mark={c.to} size="sm" />
          </div>
        </div>

        <div className="mt-3 text-xs leading-relaxed text-on-surface-variant">
          <span className="font-bold text-on-surface">Justification:</span> {c.reason}
        </div>
      </div>

      <div className="mt-4 pt-3 border-t border-outline-variant text-[11px] text-on-surface-variant font-medium">
        {c.status === 'auto' && (
          <span className="text-secondary flex items-center gap-1.5 font-semibold">
            <span className="material-symbols-outlined text-[16px]">check_circle</span>
            Applied automatically within 24h window ({fmtDayTime(c.requestedAt)}) · Logged to audit
          </span>
        )}
        {c.status === 'pending' && (
          <span className="text-on-surface-variant flex items-center gap-1.5 font-semibold">
            <span className="material-symbols-outlined text-[16px] text-outline">schedule</span>
            Submitted {afterHours}h post-lecture ({fmtDayTime(c.requestedAt)}) · Awaiting HOD review
          </span>
        )}
        {c.status === 'approved' && (
          <span className="text-secondary flex items-center gap-1.5 font-semibold">
            <span className="material-symbols-outlined text-[16px]">check_circle</span>
            Approved by HOD ({fmtDayTime(c.decidedAt!)}){c.decisionNote ? ` · Note: ${c.decisionNote}` : ''}
          </span>
        )}
        {c.status === 'rejected' && (
          <span className="text-error flex items-center gap-1.5 font-semibold">
            <span className="material-symbols-outlined text-[16px]">cancel</span>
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
                  {fmtDayShort(s.date)} {PERIODS[s.period]?.start} · {subjectName(s.subject)} · {CLASSES[s.classKey]?.short}{s.batch ? ` ${s.batch}` : ''}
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
          <label className="mb-1.5 block text-xs font-bold uppercase tracking-wider text-on-surface-variant">
            Correction Direction
          </label>
          <div className="flex items-center gap-3 p-3 rounded-xl border border-outline-variant bg-surface-container-low">
            <div className="flex items-center gap-1.5 text-xs font-medium text-on-surface-variant">
              <span>Current mark:</span>
              <MarkPill mark={current} size="sm" />
            </div>
            <span className="material-symbols-outlined text-[16px] text-outline">arrow_forward</span>
            <div className="flex items-center gap-1.5">
              <span className="text-xs font-medium text-on-surface-variant">Correct to:</span>
              <div className="flex gap-1">
                {(['present', 'absent'] as Mark[]).map((m) => (
                  <button
                    key={m}
                    type="button"
                    onClick={() => setTo(m)}
                    className={cn(
                      'px-3 py-1 rounded-lg text-xs font-bold transition-all shadow-xs',
                      to === m
                        ? m === 'present'
                          ? 'bg-secondary text-on-secondary font-extrabold shadow-sm'
                          : 'bg-error text-on-error font-extrabold shadow-sm'
                        : 'bg-surface-container-lowest text-on-surface-variant border border-outline-variant hover:bg-surface-container',
                    )}
                  >
                    {m === 'present' ? 'Present' : 'Absent'}
                  </button>
                ))}
              </div>
            </div>
          </div>
          {errors.to && <p className="mt-1.5 text-xs font-semibold text-error">{errors.to}</p>}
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
