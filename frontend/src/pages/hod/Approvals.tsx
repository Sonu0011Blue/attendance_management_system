import { useCallback, useEffect, useState } from 'react';
import { ArrowRight, CheckCircle2, Loader2, XCircle } from 'lucide-react';
import type { Correction } from '../../types';
import { CLASSES, PEOPLE, PERIODS } from '../../data/catalog';
import { subjectName, useApp } from '../../store/AppStore';
import { correctionsApi } from '../../lib/api';
import { Page } from '../../components/Shell';
import { Button, Card, Dialog, Empty, Field, MarkPill, PageHeader, Tabs, Textarea } from '../../components/ui';
import { useToast } from '../../components/Toast';
import { fmtDayShort, fmtDayTime, hoursBetween, parseDate, sessionStart } from '../../lib/format';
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

  // ── Server-fetch state ──────────────────────────────────────────────────────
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

  // ── Derive display list ─────────────────────────────────────────────────────
  // Use server data when available; fall back to local mock data.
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
      <PageHeader
        title="Correction Approvals"
        subtitle="Review attendance correction requests submitted beyond the 24-hour self-correction window or for finalized lectures (RULE-CORR-001). Every approved or rejected decision updates the immutable audit trail."
      />

      {/* Server-fetch status banners */}
      {loadingCorrections && (
        <div className="mb-4 flex items-center gap-2 rounded-lg border border-line bg-surface px-4 py-3 text-xs text-ink-600 font-medium shadow-xs">
          <Loader2 className="h-3.5 w-3.5 animate-spin text-accent" />
          Loading corrections from server…
        </div>
      )}
      {correctionError && (
        <div className="mb-4 rounded-lg border border-bad-ring bg-bad-fill px-4 py-3 text-xs text-bad-text font-semibold">
          ⚠ {correctionError} — showing local data as fallback.
        </div>
      )}

      <Card className="shadow-xs overflow-hidden">
        <Tabs<Tab>
          value={tab}
          onChange={setTab}
          options={[
            { value: 'pending', label: 'Pending Review', count: count('pending'), tone: 'amber' },
            { value: 'approved', label: 'Approved Changes', count: count('approved'), tone: 'green' },
            { value: 'rejected', label: 'Rejected Requests', count: count('rejected'), tone: 'red' },
          ]}
        />

        {/* Desktop Table View */}
        <div className="hidden overflow-x-auto lg:block">
          <table className="w-full text-left text-sm">
            <thead className="bg-surface text-xs font-bold uppercase tracking-wider text-ink-500 border-b border-line">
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
            <tbody className="divide-y divide-line">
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
                  <tr key={rowKey} className="hover:bg-surface/60 transition-colors">
                    <td className="px-5 py-4 text-ink-900 font-semibold">{facultyDisplay}</td>
                    <td className="px-5 py-4">
                      <div className="font-bold text-ink-900">{studentDisplay}</div>
                      {studentPrn && <div className="text-xs font-mono text-ink-500 mt-0.5">{studentPrn}</div>}
                    </td>
                    <td className="px-5 py-4">
                      {s ? (
                        <>
                          <div className="font-semibold text-ink-900">{subjectName(s.subject)}</div>
                          <div className="text-xs text-ink-500 mt-0.5">
                            {s.subject} · {fmtDayShort(s.date)}, {PERIODS[s.period].start}
                          </div>
                        </>
                      ) : (
                        <span className="text-ink-400">—</span>
                      )}
                    </td>
                    <td className="px-5 py-4">
                      <div className="flex items-center gap-1.5">
                        <MarkPill mark={fromMark as 'present' | 'absent' | 'unmarked'} size="sm" />
                        <ArrowRight className="h-3.5 w-3.5 text-ink-400" />
                        <MarkPill mark={toMark as 'present' | 'absent' | 'unmarked'} size="sm" />
                      </div>
                    </td>
                    <td className="max-w-[260px] px-5 py-4 text-xs text-ink-700 leading-normal">
                      <p className="line-clamp-2">{c.reason}</p>
                    </td>
                    <td className="whitespace-nowrap px-5 py-4 text-xs font-medium text-ink-600">
                      {tab === 'pending' ? (
                        fmtDayTime(c.requestedAt)
                      ) : (
                        <>
                          <div>{c.decidedAt ? fmtDayTime(c.decidedAt) : '—'}</div>
                          {c.decisionNote && (
                            <div className="max-w-[200px] truncate text-[11px] text-ink-500 italic mt-0.5">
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
        <ul className="divide-y divide-line lg:hidden">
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
              <li key={rowKey} className="p-4 space-y-2 hover:bg-surface/50 transition-colors">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="font-bold text-sm text-ink-900">{studentDisplay}</div>
                    <div className="text-xs text-ink-500 font-mono">Faculty: {facultyDisplay}</div>
                  </div>
                  {tab === 'pending' && (
                    <Button size="sm" variant="primary" onClick={() => setReviewing(c as Correction | ServerCorrection)} className="font-bold shadow-xs">
                      Review
                    </Button>
                  )}
                </div>

                {s && (
                  <div className="text-xs text-ink-700 font-medium">
                    {subjectName(s.subject)} ({s.subject}) · {fmtDayShort(s.date)}, {PERIODS[s.period].start}
                  </div>
                )}

                <div className="flex items-center gap-2 py-1">
                  <MarkPill mark={fromMark as 'present' | 'absent' | 'unmarked'} size="sm" />
                  <ArrowRight className="h-3.5 w-3.5 text-ink-400" />
                  <MarkPill mark={toMark as 'present' | 'absent' | 'unmarked'} size="sm" />
                </div>

                <div className="text-xs text-ink-700 bg-surface-subtle p-2 rounded-lg border border-line">
                  <strong className="text-ink-900">Reason:</strong> {c.reason}
                </div>

                <div className="text-[11px] text-ink-500 font-medium pt-1">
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
          <Button variant="danger" onClick={() => decide(false)} className="font-bold">
            <XCircle className="h-4 w-4" /> Reject Request
          </Button>
          <Button variant="primary" onClick={() => decide(true)} className="font-bold shadow-sm">
            <CheckCircle2 className="h-4 w-4" /> Approve & Update Mark
          </Button>
        </div>
      }
    >
      <div className="space-y-4">
        <dl className="grid grid-cols-[120px_1fr] gap-x-4 gap-y-2.5 text-xs rounded-xl border border-line bg-surface-subtle p-4">
          <dt className="font-bold text-ink-500">Student</dt>
          <dd className="font-bold text-ink-900">{st?.name} <span className="font-mono text-ink-600 font-normal">({c.prn})</span></dd>

          <dt className="font-bold text-ink-500">Lecture Session</dt>
          <dd className="text-ink-900 font-medium">
            {s ? `${subjectName(s.subject)} (${s.subject}) · ${CLASSES[s.classKey].label} · ${fmtDayShort(s.date)}, ${PERIODS[s.period].start}` : '—'}
          </dd>

          <dt className="font-bold text-ink-500">Faculty Member</dt>
          <dd className="text-ink-900 font-medium">{PEOPLE[c.facultyId]?.name || c.facultyId}</dd>

          <dt className="font-bold text-ink-500">Requested Change</dt>
          <dd className="flex items-center gap-2">
            <MarkPill mark={c.from} size="sm" />
            <ArrowRight className="h-3.5 w-3.5 text-ink-400" />
            <MarkPill mark={c.to} size="sm" />
          </dd>

          <dt className="font-bold text-ink-500">Submission Time</dt>
          <dd className="text-ink-900">
            {fmtDayTime(c.requestedAt)}
            {lateBy !== null && <span className="text-warn-text font-semibold"> ({lateBy}h after lecture conduction)</span>}
          </dd>

          <dt className="font-bold text-ink-500">Faculty Reason</dt>
          <dd className="text-ink-900 font-medium leading-relaxed">{c.reason}</dd>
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
