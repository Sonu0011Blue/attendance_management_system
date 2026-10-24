import { useCallback, useEffect, useState } from 'react';
import type { Correction } from '../../types';
import { CLASSES, PEOPLE, PERIODS } from '../../data/catalog';
import { subjectName, useApp } from '../../store/AppStore';
import { correctionsApi } from '../../lib/api';
import { Page } from '../../components/Shell';
import { Button, Card, Dialog, Empty, Field, MarkPill, Textarea } from '../../components/ui';
import { useToast } from '../../components/Toast';
import { cn, fmtDayShort, fmtDayTime, hoursBetween, parseDate, sessionStart } from '../../lib/format';
import { useDocumentTitle } from '../../lib/useDocumentTitle';

type Tab = 'pending' | 'approved' | 'rejected';

/** Shape of a correction fetched from the server, normalised to the display format. */
interface ServerCorrection extends Correction {
  _isServer: true;
  facultyName: string;
  studentDisplay: string;
}

/** Map a raw server result to our normalised ServerCorrection shape. */
function mapServerCorrection(r: {
  id: number;
  old_status: string;
  new_status: string;
  reason: string;
  status: 'AUTO_APPLIED' | 'PENDING' | 'APPROVED' | 'REJECTED';
  requested_by_name: string;
  reviewed_by_name?: string;
  student_display: string;
  created_at: string;
  [key: string]: unknown;
}): ServerCorrection | null {
  const statusMap: Record<string, Tab | undefined> = {
    PENDING: 'pending',
    APPROVED: 'approved',
    REJECTED: 'rejected',
  };
  const mappedStatus = statusMap[r.status];
  if (!mappedStatus) return null; // skip AUTO_APPLIED — not reviewed by HOD
  return {
    _isServer: true,
    id: String(r.id),
    facultyId: r.requested_by_name,
    facultyName: r.requested_by_name,
    prn: (r as any).student_prn || r.student_display,
    studentDisplay: r.student_display,
    sessionId: (r as any).session_id ? String((r as any).session_id) : '',
    from: (r.old_status?.toLowerCase() || 'unmarked') as any,
    to: (r.new_status?.toLowerCase() || 'present') as any,
    reason: r.reason,
    status: mappedStatus,
    requestedAt: r.created_at,
    decidedAt: (r.reviewed_at as string | undefined),
    decisionNote: (r.reviewer_remarks as string | undefined),
  };
}

function useSessionInfo() {
  const { sessions, externalSessions } = useApp();
  return (c: Correction) => sessions.find((s) => s.id === c.sessionId) ?? externalSessions.find((s) => s.id === c.sessionId);
}

export default function Approvals() {
  useDocumentTitle('Correction Approvals');
  const { corrections, students } = useApp();
  const [tab, setTab] = useState<Tab>('pending');
  const [reviewing, setReviewing] = useState<Correction | ServerCorrection | null>(null);
  const info = useSessionInfo();

  // Server-fetch state
  const [serverCorrections, setServerCorrections] = useState<ServerCorrection[] | null>(null);
  const [loadingCorrections, setLoadingCorrections] = useState(false);
  const [correctionError, setCorrectionError] = useState<string | null>(null);

  const fetchCorrections = useCallback(async () => {
    setLoadingCorrections(true);
    setCorrectionError(null);
    try {
      const res = await correctionsApi.getRequests({ page_size: '200' });
      if (res.ok && res.data) {
        const mapped = (res.data.results ?? [])
          .map(mapServerCorrection)
          .filter((x): x is ServerCorrection => x !== null);
        setServerCorrections(mapped);
      } else {
        setCorrectionError(res.error?.message || 'Failed to load corrections from server.');
      }
    } catch (err: unknown) {
      setCorrectionError((err as Error)?.message || 'Network error loading corrections.');
    } finally {
      setLoadingCorrections(false);
    }
  }, []);

  useEffect(() => { fetchCorrections(); }, [fetchCorrections]);

  // Derive display list
  const allCorrections = serverCorrections !== null
    ? serverCorrections
    : (corrections as unknown as ServerCorrection[]);

  const list = allCorrections
    .filter((c) => c.status === tab)
    .sort((a, b) => (
      tab === 'pending'
        ? b.requestedAt.localeCompare(a.requestedAt)
        : ((b.decidedAt ?? '').localeCompare(a.decidedAt ?? ''))
    ));

  const count = (t: Tab) => allCorrections.filter((c) => c.status === t).length;
  const student = (prn: string) => students.find((s) => s.prn === prn);

  return (
    <Page>
      {/* Top Context & Header Banner (Stitch attendance_corrections_approvals) */}
      <div className="relative overflow-hidden rounded-2xl bg-surface-container-low p-6 shadow-sm border border-outline-variant mb-6">
        <div className="absolute -right-16 -top-16 w-80 h-80 rounded-full bg-secondary/5 blur-3xl pointer-events-none" />
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 relative z-10">
          <div className="flex flex-col gap-1.5">
            <div className="flex items-center gap-2 flex-wrap">
              <span className="px-2.5 py-0.5 rounded-full bg-secondary-container text-on-secondary-container font-label-sm text-label-sm uppercase tracking-wider font-bold">
                Review Queue
              </span>
              <span className="font-label-sm text-label-sm text-outline font-medium tracking-wide">
                HOD Approval Workflow
              </span>
              <span className="inline-flex items-center gap-1 font-label-sm text-label-sm text-secondary font-semibold">
                <span className="material-symbols-outlined text-[16px]">verified_user</span> RULE-CORR-001 / RULE-CORR-002
              </span>
            </div>
            <h1 className="font-headline-lg text-headline-lg text-on-surface font-bold tracking-tight">
              Correction Approvals · Attendance Alterations &amp; Duty Requests
            </h1>
            <p className="font-body-sm text-body-sm text-on-surface-variant max-w-3xl">
              Academic Year 2024–25 | Department attendance correction and review workflow (RULE-CORR-001, RULE-CORR-002).
            </p>
          </div>

          <div className="flex items-center gap-2 self-start lg:self-center shrink-0">
            <button
              type="button"
              className="flex items-center gap-1.5 px-3 py-2 rounded-xl bg-surface-container text-on-surface font-label-md text-label-md hover:bg-surface-container-high transition-colors shadow-xs border border-outline-variant"
            >
              <span className="material-symbols-outlined text-[18px] text-secondary">verified</span>
              <span>Digital Token Active</span>
            </button>
          </div>
        </div>

        {/* Quick Navigation Status Tabs */}
        <div className="mt-6 pt-3 flex items-center justify-between flex-wrap gap-4 border-t border-outline-variant/60">
          <div className="flex items-center gap-2 p-1 bg-surface-container rounded-xl overflow-x-auto max-w-full border border-outline-variant">
            <button
              type="button"
              onClick={() => setTab('pending')}
              className={cn(
                'flex items-center gap-2 px-3 py-1.5 rounded-lg font-label-md text-label-md transition-all',
                tab === 'pending'
                  ? 'bg-primary-container text-on-primary shadow-xs font-semibold'
                  : 'text-on-surface-variant hover:text-on-surface',
              )}
            >
              <span className="material-symbols-outlined text-[18px]">pending_actions</span>
              <span>Pending Review</span>
              <span className="px-1.5 py-0.2 rounded-full bg-error text-on-error font-label-sm text-[11px] font-bold">
                {count('pending')}
              </span>
            </button>

            <button
              type="button"
              onClick={() => setTab('approved')}
              className={cn(
                'flex items-center gap-2 px-3 py-1.5 rounded-lg font-label-md text-label-md transition-all',
                tab === 'approved'
                  ? 'bg-primary-container text-on-primary shadow-xs font-semibold'
                  : 'text-on-surface-variant hover:text-on-surface',
              )}
            >
              <span className="material-symbols-outlined text-[18px]">check_circle</span>
              <span>Approved</span>
              <span className="px-1.5 py-0.2 rounded-full bg-surface-container-high text-on-surface-variant font-label-sm text-[11px] font-semibold">
                {count('approved')}
              </span>
            </button>

            <button
              type="button"
              onClick={() => setTab('rejected')}
              className={cn(
                'flex items-center gap-2 px-3 py-1.5 rounded-lg font-label-md text-label-md transition-all',
                tab === 'rejected'
                  ? 'bg-primary-container text-on-primary shadow-xs font-semibold'
                  : 'text-on-surface-variant hover:text-on-surface',
              )}
            >
              <span className="material-symbols-outlined text-[18px]" aria-hidden="true">block</span>
              <span>Rejected</span>
              <span className="px-1.5 py-0.2 rounded-full bg-surface-container-high text-on-surface-variant font-label-sm text-[11px] font-semibold">
                {count('rejected')}
              </span>
            </button>
          </div>

          <div className="flex items-center gap-4 font-label-sm text-label-sm text-on-surface-variant">
            <div className="flex items-center gap-1.5">
              <span className="w-2 h-2 rounded-full bg-error animate-pulse" />
              <span>SLA Target: &lt;24h turn-around</span>
            </div>
          </div>
        </div>
      </div>

      {/* Server-fetch status banners */}
      {loadingCorrections && (
        <div className="mb-4 flex items-center gap-2 rounded-xl border border-outline-variant bg-surface-container-low px-4 py-3 text-xs text-on-surface-variant font-medium shadow-xs">
          <span className="material-symbols-outlined text-[18px] animate-spin text-secondary">refresh</span>
          Loading corrections from server…
        </div>
      )}
      {correctionError && (
        <div className="mb-4 rounded-xl border border-outline-variant bg-error-container text-on-error-container px-4 py-3 text-xs font-semibold">
          ⚠ {correctionError} — showing local data as fallback.
        </div>
      )}

      <Card className="shadow-sm border border-outline-variant overflow-hidden">
        {/* Desktop Table View */}
        <div className="hidden overflow-x-auto lg:block">
          <table className="w-full text-left text-sm">
            <thead className="bg-surface-container-low text-xs font-bold uppercase tracking-wider text-on-surface-variant border-b border-outline-variant">
              <tr>
                <th scope="col" className="px-5 py-3.5">Faculty Member</th>
                <th scope="col" className="px-5 py-3.5">Student</th>
                <th scope="col" className="px-5 py-3.5">Lecture Session</th>
                <th scope="col" className="px-5 py-3.5">Mark Change</th>
                <th scope="col" className="px-5 py-3.5">Justification Reason</th>
                <th scope="col" className="px-5 py-3.5">{tab === 'pending' ? 'Requested' : 'Decided'}</th>
                <th scope="col" className="px-5 py-3.5 text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-outline-variant">
              {list.map((c) => {
                const isServer = '_isServer' in c && (c as ServerCorrection)._isServer;
                const sc = isServer ? (c as ServerCorrection) : null;
                const lc = isServer ? null : (c as unknown as Correction);
                const s = lc ? info(lc) : null;
                const st = lc ? student(lc.prn) : null;
                const rowKey = isServer ? `srv-${sc!.id}` : String((c as unknown as Correction).id);
                const facultyDisplay = isServer ? sc!.facultyName : (PEOPLE[(lc!).facultyId]?.name || lc!.facultyId);
                const studentDisplay = isServer ? sc!.studentDisplay : (st?.name || 'Student');
                const studentPrn = isServer ? '' : lc!.prn;
                const fromMark = c.from as string;
                const toMark = c.to as string;
                return (
                  <tr key={rowKey} className="hover:bg-surface-container-low/60 transition-colors">
                    <td className="px-5 py-4 text-on-surface font-semibold">{facultyDisplay}</td>
                    <td className="px-5 py-4">
                      <div className="font-bold text-on-surface">{studentDisplay}</div>
                      {studentPrn && <div className="text-xs font-mono text-on-surface-variant mt-0.5">{studentPrn}</div>}
                    </td>
                    <td className="px-5 py-4">
                      {s ? (
                        <>
                          <div className="font-semibold text-on-surface">{subjectName(s.subject)}</div>
                          <div className="text-xs text-on-surface-variant mt-0.5">
                            {s.subject} · {fmtDayShort(s.date)}, {PERIODS[s.period]?.start}
                          </div>
                        </>
                      ) : (
                        <span className="text-outline">—</span>
                      )}
                    </td>
                    <td className="px-5 py-4">
                      <div className="flex items-center gap-1.5">
                        <MarkPill mark={fromMark as 'present' | 'absent' | 'unmarked'} size="sm" />
                        <span className="material-symbols-outlined text-[16px] text-outline">arrow_forward</span>
                        <MarkPill mark={toMark as 'present' | 'absent' | 'unmarked'} size="sm" />
                      </div>
                    </td>
                    <td className="max-w-[260px] px-5 py-4 text-xs text-on-surface-variant leading-normal">
                      <p className="line-clamp-2">{c.reason}</p>
                    </td>
                    <td className="whitespace-nowrap px-5 py-4 text-xs font-medium text-on-surface-variant">
                      {tab === 'pending' ? (
                        fmtDayTime(c.requestedAt)
                      ) : (
                        <>
                          <div>{c.decidedAt ? fmtDayTime(c.decidedAt) : '—'}</div>
                          {c.decisionNote && (
                            <div className="max-w-[200px] truncate text-[11px] text-outline italic mt-0.5">
                              Note: {c.decisionNote}
                            </div>
                          )}
                        </>
                      )}
                    </td>
                    <td className="px-5 py-4 text-right">
                      {tab === 'pending' && (
                        <Button
                          variant="primary"
                          size="sm"
                          onClick={() => setReviewing(c as Correction | ServerCorrection)}
                          className="font-bold shadow-xs"
                        >
                          Review Request
                        </Button>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>

        {/* Tablet / Phone Cards */}
        <ul className="divide-y divide-outline-variant lg:hidden">
          {list.map((c) => {
            const isServer = '_isServer' in c && (c as ServerCorrection)._isServer;
            const sc = isServer ? (c as ServerCorrection) : null;
            const lc = isServer ? null : (c as unknown as Correction);
            const s = lc ? info(lc) : null;
            const rowKey = isServer ? `srv-${sc!.id}` : String((c as unknown as Correction).id);
            const facultyDisplay = isServer ? sc!.facultyName : (PEOPLE[(lc!).facultyId]?.name || lc!.facultyId);
            const studentDisplay = isServer ? sc!.studentDisplay : (student(lc!.prn)?.name ?? lc!.prn);
            const fromMark = c.from as string;
            const toMark = c.to as string;
            return (
              <li key={rowKey} className="p-4 space-y-2 hover:bg-surface-container-low transition-colors">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="font-bold text-sm text-on-surface">{studentDisplay}</div>
                    <div className="text-xs text-on-surface-variant font-mono">Faculty: {facultyDisplay}</div>
                  </div>
                  {tab === 'pending' && (
                    <Button size="sm" variant="primary" onClick={() => setReviewing(c as Correction | ServerCorrection)} className="font-bold shadow-xs">
                      Review
                    </Button>
                  )}
                </div>

                {s && (
                  <div className="text-xs text-on-surface font-medium">
                    {subjectName(s.subject)} ({s.subject}) · {fmtDayShort(s.date)}, {PERIODS[s.period]?.start}
                  </div>
                )}

                <div className="flex items-center gap-2 py-1">
                  <MarkPill mark={fromMark as 'present' | 'absent' | 'unmarked'} size="sm" />
                  <span className="material-symbols-outlined text-[16px] text-outline">arrow_forward</span>
                  <MarkPill mark={toMark as 'present' | 'absent' | 'unmarked'} size="sm" />
                </div>

                <div className="text-xs text-on-surface-variant bg-surface-container-low p-2.5 rounded-lg border border-outline-variant">
                  <strong className="text-on-surface">Reason:</strong> {c.reason}
                </div>

                <div className="text-[11px] text-on-surface-variant font-medium pt-1">
                  {tab === 'pending'
                    ? `Requested: ${fmtDayTime(c.requestedAt)}`
                    : `Decided: ${c.decidedAt ? fmtDayTime(c.decidedAt) : '—'}${c.decisionNote ? ` · Note: ${c.decisionNote}` : ''}`}
                </div>
              </li>
            );
          })}
        </ul>

        {list.length === 0 && (
          <div className="py-16 text-center">
            <Empty title={tab === 'pending' ? 'No Pending Approvals' : `No ${tab} corrections`}>
              {tab === 'pending'
                ? 'All historical correction requests have been reviewed and decided. Outstanding queue is clear.'
                : `There are currently no corrections under the ${tab} category.`}
            </Empty>
          </div>
        )}
      </Card>

      {reviewing && <ReviewDialog correction={reviewing} onClose={() => setReviewing(null)} onReviewed={fetchCorrections} />}
    </Page>
  );
}

function ReviewDialog({
  correction: c, onClose, onReviewed,
}: { correction: Correction; onClose: () => void; onReviewed?: () => void }) {
  const { students, decideCorrection } = useApp();
  const toast = useToast();
  const info = useSessionInfo();
  const s = info(c);
  const st = students.find((x) => x.prn === c.prn);
  const [note, setNote] = useState('');
  const [error, setError] = useState('');
  const lateBy = s ? Math.round(hoursBetween(sessionStart(s.date, s.period), parseDate(c.requestedAt))) : null;

  const decide = async (approve: boolean) => {
    if (!approve && note.trim().length < 5) {
      setError('A statutory justification is required to reject — it is recorded in the audit trail.');
      return;
    }
    if (/^\d+$/.test(c.id)) {
      try {
        const res = await correctionsApi.reviewCorrection(Number(c.id), { approved: approve, remarks: note.trim() });
        if (res.ok) {
          toast(approve ? 'Correction approved and updated on server.' : 'Correction rejected on server.');
          onReviewed?.();
          onClose();
          return;
        } else {
          setError(res.error?.message || 'Server error reviewing correction.');
          return;
        }
      } catch (err: any) {
        setError(err?.message || 'Network error reviewing correction.');
        return;
      }
    }
    decideCorrection(c.id, approve, note.trim());
    toast(
      approve
        ? `Approved: ${st?.name} mark updated to ${c.to === 'present' ? 'Present' : 'Absent'}.`
        : 'Correction rejected. Original mark retained in roster.',
    );
    onClose();
  };

  return (
    <Dialog
      open
      onClose={onClose}
      title="Statutory Review of Attendance Correction"
      footer={
        <div className="flex gap-2.5">
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button variant="danger" onClick={() => decide(false)} className="font-bold flex items-center gap-1.5">
            <span className="material-symbols-outlined text-[18px]">block</span>
            <span>Reject Request</span>
          </Button>
          <Button variant="primary" onClick={() => decide(true)} className="font-bold shadow-sm flex items-center gap-1.5">
            <span className="material-symbols-outlined text-[18px]">check_circle</span>
            <span>Approve &amp; Update Mark</span>
          </Button>
        </div>
      }
    >
      <div className="space-y-4">
        <dl className="grid grid-cols-[120px_1fr] gap-x-4 gap-y-2.5 text-xs rounded-xl border border-outline-variant bg-surface-container-low p-4">
          <dt className="font-bold text-on-surface-variant">Student</dt>
          <dd className="font-bold text-on-surface">{st?.name} <span className="font-mono text-on-surface-variant font-normal">({c.prn})</span></dd>

          <dt className="font-bold text-on-surface-variant">Lecture Session</dt>
          <dd className="text-on-surface font-medium">
            {s ? `${subjectName(s.subject)} (${s.subject}) · ${CLASSES[s.classKey]?.label} · ${fmtDayShort(s.date)}, ${PERIODS[s.period]?.start}` : '—'}
          </dd>

          <dt className="font-bold text-on-surface-variant">Faculty Member</dt>
          <dd className="text-on-surface font-medium">{PEOPLE[c.facultyId]?.name || c.facultyId}</dd>

          <dt className="font-bold text-on-surface-variant">Requested Change</dt>
          <dd className="flex items-center gap-2">
            <MarkPill mark={c.from} size="sm" />
            <span className="material-symbols-outlined text-[16px] text-outline">arrow_forward</span>
            <MarkPill mark={c.to} size="sm" />
          </dd>

          <dt className="font-bold text-on-surface-variant">Submission Time</dt>
          <dd className="text-on-surface">
            {fmtDayTime(c.requestedAt)}
            {lateBy !== null && <span className="text-error font-semibold"> ({lateBy}h after lecture conduction)</span>}
          </dd>

          <dt className="font-bold text-on-surface-variant">Faculty Reason</dt>
          <dd className="text-on-surface font-medium leading-relaxed">{c.reason}</dd>
        </dl>

        <Field
          label="HOD Decision Remarks"
          hint="Optional when approving. Strictly mandatory when rejecting a correction request."
          error={error}
        >
          {(id) => (
            <Textarea
              id={id}
              value={note}
              invalid={!!error}
              onChange={(e) => { setNote(e.target.value); setError(''); }}
              placeholder="e.g. Official OD duty letter verified and kept on departmental file."
            />
          )}
        </Field>
      </div>
    </Dialog>
  );
}
