import { useCallback, useEffect, useState } from 'react';
import type { Correction, CorrectionAttachment } from '../../types';
import { CLASSES, PEOPLE, PERIODS } from '../../data/catalog';
import { subjectName, useApp } from '../../store/AppStore';
import { correctionsApi, type ApiCorrectionItem } from '../../lib/api';
import { Page } from '../../components/Shell';
import { Button, Card, Dialog, Empty, Field, MarkPill, Textarea } from '../../components/ui';
import { useToast } from '../../components/Toast';
import { cn, fmtDayShort, fmtDayTime, hoursBetween, parseDate, sessionStart } from '../../lib/format';
import { useDocumentTitle } from '../../lib/useDocumentTitle';

type Tab = 'pending' | 'info_requested' | 'approved' | 'rejected';

/** Shape of a correction fetched from the server, normalised to the display format. */
interface ServerCorrection extends Correction {
  _isServer: true;
  facultyName: string;
  studentDisplay: string;
  departmentName?: string;
  subjectName?: string;
}

/** Map a raw server result to our normalised ServerCorrection shape. */
function mapServerCorrection(r: ApiCorrectionItem | Record<string, any>): ServerCorrection | null {
  const statusMap: Record<string, Tab | undefined> = {
    PENDING: 'pending',
    INFO_REQUESTED: 'info_requested',
    APPROVED: 'approved',
    REJECTED: 'rejected',
  };
  const rawStatus = (r.status as string) || '';
  const mappedStatus = statusMap[rawStatus];
  if (!mappedStatus) return null; // skip AUTO_APPLIED — not reviewed by HOD

  return {
    _isServer: true,
    id: String(r.id),
    facultyId: r.requested_by_name || 'Faculty',
    facultyName: r.requested_by_name || 'Faculty',
    prn: r.student_prn || r.student_display || 'PRN',
    studentDisplay: r.student_display || 'Student',
    sessionId: r.session_id ? String(r.session_id) : '',
    from: (r.old_status?.toLowerCase() || 'unmarked') as any,
    to: (r.new_status?.toLowerCase() || 'present') as any,
    reason: r.reason || '',
    status: mappedStatus,
    requestedAt: r.created_at || new Date().toISOString(),
    decidedAt: (r as any).reviewed_at || undefined,
    decisionNote: r.review_remarks || undefined,
    attachments: (r.attachments as CorrectionAttachment[]) || [],
    attachmentsCount: r.attachments_count ?? (r.attachments ? r.attachments.length : 0),
    infoRequestNote: r.info_request_note || undefined,
    infoRequestedAt: r.info_requested_at || undefined,
    facultyResponseNote: r.faculty_response_note || undefined,
    facultyRespondedAt: r.faculty_responded_at || undefined,
    departmentName: r.department_name || undefined,
    subjectName: r.subject_name || undefined,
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
      tab === 'pending' || tab === 'info_requested'
        ? b.requestedAt.localeCompare(a.requestedAt)
        : ((b.decidedAt ?? '').localeCompare(a.decidedAt ?? ''))
    ));

  const count = (t: Tab) => allCorrections.filter((c) => c.status === t).length;
  const student = (prn: string) => students.find((s) => s.prn === prn);

  return (
    <Page>
      {/* Top Context & Header Banner */}
      <div className="relative overflow-hidden rounded-2xl bg-surface-container-low p-6 shadow-sm border border-outline-variant mb-6">
        <div className="absolute -right-16 -top-16 w-80 h-80 rounded-full bg-secondary/5 blur-3xl pointer-events-none" />
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 relative z-10">
          <div className="flex flex-col gap-1.5">
            <div className="flex items-center gap-2 flex-wrap">
              <span className="px-2.5 py-0.5 rounded-full bg-secondary-container text-on-secondary-container font-label-sm text-label-sm uppercase tracking-wider font-bold">
                Review Queue
              </span>
              <span className="font-label-sm text-label-sm text-outline font-medium tracking-wide">
                HOD Approval &amp; Evidence Audit Workflow
              </span>
              <span className="inline-flex items-center gap-1 font-label-sm text-label-sm text-secondary font-semibold">
                <span className="material-symbols-outlined text-[16px]">verified_user</span> RULE-CORR-001 / RULE-CORR-002
              </span>
            </div>
            <h1 className="font-headline-lg text-headline-lg text-on-surface font-bold tracking-tight">
              Correction Approvals · Evidence Inspection &amp; Statutory Decisions
            </h1>
            <p className="font-body-sm text-body-sm text-on-surface-variant max-w-3xl">
              Inspect faculty-submitted attendance alterations, review attached medical/duty proof, request additional documentation, or render authoritative decisions.
            </p>
          </div>

          <div className="flex items-center gap-2 self-start lg:self-center shrink-0">
            <button
              type="button"
              className="flex items-center gap-1.5 px-3 py-2 rounded-xl bg-surface-container text-on-surface font-label-md text-label-md hover:bg-surface-container-high transition-colors shadow-xs border border-outline-variant"
            >
              <span className="material-symbols-outlined text-[18px] text-secondary">verified</span>
              <span>Evidence Audit Enforced</span>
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
              onClick={() => setTab('info_requested')}
              className={cn(
                'flex items-center gap-2 px-3 py-1.5 rounded-lg font-label-md text-label-md transition-all',
                tab === 'info_requested'
                  ? 'bg-primary-container text-on-primary shadow-xs font-semibold'
                  : 'text-on-surface-variant hover:text-on-surface',
              )}
            >
              <span className="material-symbols-outlined text-[18px]">help_outline</span>
              <span>Info Requested</span>
              <span className="px-1.5 py-0.2 rounded-full bg-amber-600 text-white font-label-sm text-[11px] font-semibold">
                {count('info_requested')}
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
          Loading corrections and supporting evidence from server…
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
                <th scope="col" className="px-5 py-3.5">Justification &amp; Evidence</th>
                <th scope="col" className="px-5 py-3.5">{tab === 'pending' || tab === 'info_requested' ? 'Requested' : 'Decided'}</th>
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
                const studentPrn = isServer ? (sc!.prn || '') : lc!.prn;
                const fromMark = c.from as string;
                const toMark = c.to as string;
                const attachmentsCount = c.attachments?.length || c.attachmentsCount || 0;

                return (
                  <tr key={rowKey} className="hover:bg-surface-container-low/60 transition-colors">
                    <td className="px-5 py-4 text-on-surface font-semibold">
                      {facultyDisplay}
                      {c.departmentName && (
                        <div className="text-[11px] text-on-surface-variant font-normal">{c.departmentName}</div>
                      )}
                    </td>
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
                      ) : c.subjectName ? (
                        <div className="font-semibold text-on-surface">{c.subjectName}</div>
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
                    <td className="max-w-[280px] px-5 py-4 text-xs text-on-surface-variant leading-normal space-y-1.5">
                      <p className="line-clamp-2 text-on-surface">{c.reason}</p>
                      
                      {/* Evidence Pill */}
                      <div className="flex items-center gap-2 flex-wrap">
                        {attachmentsCount > 0 ? (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-secondary/10 text-secondary text-[11px] font-bold border border-secondary/20">
                            <span className="material-symbols-outlined text-[13px]">attach_file</span>
                            <span>{attachmentsCount} {attachmentsCount === 1 ? 'file attached' : 'files attached'}</span>
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-surface-container-high text-outline text-[11px]">
                            <span className="material-symbols-outlined text-[13px]">attachment_off</span>
                            <span>No evidence</span>
                          </span>
                        )}
                        {c.status === 'info_requested' && (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-amber-100 text-amber-800 text-[11px] font-semibold border border-amber-300">
                            <span className="material-symbols-outlined text-[13px]">hourglass_top</span>
                            <span>Awaiting Faculty</span>
                          </span>
                        )}
                      </div>

                      {c.infoRequestNote && (
                        <div className="text-[11px] bg-amber-50 text-amber-900 border border-amber-200 rounded p-1.5 italic line-clamp-1">
                          Inquiry: "{c.infoRequestNote}"
                        </div>
                      )}
                      {c.facultyResponseNote && (
                        <div className="text-[11px] bg-emerald-50 text-emerald-900 border border-emerald-200 rounded p-1.5 line-clamp-1">
                          Clarification: "{c.facultyResponseNote}"
                        </div>
                      )}
                    </td>
                    <td className="whitespace-nowrap px-5 py-4 text-xs font-medium text-on-surface-variant">
                      {tab === 'pending' || tab === 'info_requested' ? (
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
                      {(tab === 'pending' || tab === 'info_requested') && (
                        <Button
                          variant="primary"
                          size="sm"
                          onClick={() => setReviewing(c as Correction | ServerCorrection)}
                          className="font-bold shadow-xs flex items-center gap-1.5 ml-auto"
                        >
                          <span className="material-symbols-outlined text-[16px]">policy</span>
                          <span>Review Request</span>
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
            const attachmentsCount = c.attachments?.length || c.attachmentsCount || 0;

            return (
              <li key={rowKey} className="p-4 space-y-2 hover:bg-surface-container-low transition-colors">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="font-bold text-sm text-on-surface">{studentDisplay}</div>
                    <div className="text-xs text-on-surface-variant font-mono">Faculty: {facultyDisplay}</div>
                  </div>
                  {(tab === 'pending' || tab === 'info_requested') && (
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
                  
                  {attachmentsCount > 0 && (
                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-secondary/10 text-secondary text-[11px] font-bold">
                      <span className="material-symbols-outlined text-[13px]">attach_file</span>
                      <span>{attachmentsCount} files</span>
                    </span>
                  )}
                </div>

                <div className="text-xs text-on-surface-variant bg-surface-container-low p-2.5 rounded-lg border border-outline-variant space-y-1">
                  <div><strong className="text-on-surface">Reason:</strong> {c.reason}</div>
                  {c.infoRequestNote && (
                    <div className="text-amber-800 italic">Inquiry: {c.infoRequestNote}</div>
                  )}
                  {c.facultyResponseNote && (
                    <div className="text-emerald-800">Faculty Response: {c.facultyResponseNote}</div>
                  )}
                </div>

                <div className="text-[11px] text-on-surface-variant font-medium pt-1">
                  {tab === 'pending' || tab === 'info_requested'
                    ? `Requested: ${fmtDayTime(c.requestedAt)}`
                    : `Decided: ${c.decidedAt ? fmtDayTime(c.decidedAt) : '—'}${c.decisionNote ? ` · Note: ${c.decisionNote}` : ''}`}
                </div>
              </li>
            );
          })}
        </ul>

        {list.length === 0 && (
          <div className="py-16 text-center">
            <Empty title={tab === 'pending' ? 'No Pending Approvals' : tab === 'info_requested' ? 'No Clarifications Awaiting Response' : `No ${tab} corrections`}>
              {tab === 'pending'
                ? 'All historical correction requests have been reviewed and decided. Outstanding queue is clear.'
                : tab === 'info_requested'
                ? 'No correction requests are currently awaiting faculty responses or supplemental documentation.'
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
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [activePreview, setActivePreview] = useState<CorrectionAttachment | null>(null);

  const lateBy = s ? Math.round(hoursBetween(sessionStart(s.date, s.period), parseDate(c.requestedAt))) : null;
  const attachments = c.attachments || [];

  const handleDecision = async (action: 'APPROVE' | 'REJECT' | 'REQUEST_INFO') => {
    if (action === 'REJECT' && note.trim().length < 5) {
      setError('A statutory justification is mandatory to reject — recorded in the immutable audit trail.');
      return;
    }
    if (action === 'REQUEST_INFO' && note.trim().length < 5) {
      setError('Please provide specific instructions to the faculty explaining what evidence or clarification is needed.');
      return;
    }

    setIsSubmitting(true);
    setError('');

    if (/^\d+$/.test(c.id)) {
      try {
        const res = await correctionsApi.reviewCorrection(Number(c.id), {
          action,
          approved: action === 'APPROVE',
          remarks: note.trim()
        });
        if (res.ok) {
          if (action === 'APPROVE') {
            toast('Correction approved and attendance roster updated on server.');
          } else if (action === 'REJECT') {
            toast('Correction rejected. Audit record logged.');
          } else {
            toast('Information requested. Notification dispatched to requesting faculty.');
          }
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
      } finally {
        setIsSubmitting(false);
      }
    }

    // Local state fallback
    if (action === 'APPROVE' || action === 'REJECT') {
      decideCorrection(c.id, action === 'APPROVE', note.trim());
      toast(
        action === 'APPROVE'
          ? `Approved: ${st?.name || c.prn} mark updated to ${c.to === 'present' ? 'Present' : 'Absent'}.`
          : 'Correction rejected. Original mark retained in roster.',
      );
    } else {
      toast('Clarification requested from faculty.');
    }
    setIsSubmitting(false);
    onClose();
  };

  return (
    <>
      <Dialog
        open
        onClose={onClose}
        title="Statutory Review &amp; Evidence Inspection"
        footer={
          <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3 w-full">
            <Button variant="ghost" onClick={onClose} disabled={isSubmitting}>
              Cancel
            </Button>
            <div className="flex flex-wrap items-center gap-2 justify-end">
              <Button
                variant="secondary"
                disabled={isSubmitting}
                onClick={() => handleDecision('REQUEST_INFO')}
                className="font-bold flex items-center gap-1.5 border-amber-500 text-amber-700 hover:bg-amber-50"
              >
                <span className="material-symbols-outlined text-[18px]">help_outline</span>
                <span>Request More Info</span>
              </Button>
              <Button
                variant="danger"
                disabled={isSubmitting}
                onClick={() => handleDecision('REJECT')}
                className="font-bold flex items-center gap-1.5"
              >
                <span className="material-symbols-outlined text-[18px]">block</span>
                <span>Reject Request</span>
              </Button>
              <Button
                variant="primary"
                disabled={isSubmitting}
                onClick={() => handleDecision('APPROVE')}
                className="font-bold shadow-sm flex items-center gap-1.5"
              >
                <span className="material-symbols-outlined text-[18px]">check_circle</span>
                <span>Approve Correction</span>
              </Button>
            </div>
          </div>
        }
      >
        <div className="space-y-5 max-h-[75vh] overflow-y-auto pr-1">
          {/* Metadata Grid */}
          <dl className="grid grid-cols-[130px_1fr] gap-x-4 gap-y-2.5 text-xs rounded-xl border border-outline-variant bg-surface-container-low p-4">
            <dt className="font-bold text-on-surface-variant">Student</dt>
            <dd className="font-bold text-on-surface">{st?.name || (c as any).studentDisplay || 'Student'} <span className="font-mono text-on-surface-variant font-normal">({c.prn})</span></dd>

            <dt className="font-bold text-on-surface-variant">Lecture Session</dt>
            <dd className="text-on-surface font-medium">
              {s ? `${subjectName(s.subject)} (${s.subject}) · ${CLASSES[s.classKey]?.label || ''} · ${fmtDayShort(s.date)}, ${PERIODS[s.period]?.start}` : (c as any).subjectName || 'Scheduled Lecture'}
            </dd>

            <dt className="font-bold text-on-surface-variant">Faculty Member</dt>
            <dd className="text-on-surface font-medium">{(c as any).facultyName || PEOPLE[c.facultyId]?.name || c.facultyId}</dd>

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
            <dd className="text-on-surface font-medium leading-relaxed bg-surface-container/60 p-2 rounded-lg border border-outline-variant/60">
              {c.reason}
            </dd>
          </dl>

          {/* Previous Inquiries / Responses */}
          {c.infoRequestNote && (
            <div className="rounded-xl border border-amber-300 bg-amber-50/90 p-3.5 text-xs text-amber-950 space-y-1">
              <div className="flex items-center gap-1.5 font-bold text-amber-900">
                <span className="material-symbols-outlined text-[16px]">info</span>
                <span>Prior HOD Inquiry {c.infoRequestedAt ? `(${fmtDayTime(c.infoRequestedAt)})` : ''}</span>
              </div>
              <p className="leading-relaxed">{c.infoRequestNote}</p>
            </div>
          )}

          {c.facultyResponseNote && (
            <div className="rounded-xl border border-emerald-300 bg-emerald-50/90 p-3.5 text-xs text-emerald-950 space-y-1">
              <div className="flex items-center gap-1.5 font-bold text-emerald-900">
                <span className="material-symbols-outlined text-[16px]">mark_chat_read</span>
                <span>Faculty Clarification {c.facultyRespondedAt ? `(${fmtDayTime(c.facultyRespondedAt)})` : ''}</span>
              </div>
              <p className="leading-relaxed">{c.facultyResponseNote}</p>
            </div>
          )}

          {/* Supporting Evidence Gallery */}
          <div className="space-y-2.5">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-1.5">
                <span className="material-symbols-outlined text-[18px] text-secondary">attachment</span>
                <span className="font-bold text-sm text-on-surface">Supporting Evidence Documents</span>
              </div>
              <span className="text-xs text-on-surface-variant font-medium">
                {attachments.length} {attachments.length === 1 ? 'attachment' : 'attachments'}
              </span>
            </div>

            {attachments.length > 0 ? (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {attachments.map((att) => {
                  const isPdf = att.content_type?.toLowerCase().includes('pdf') || att.original_filename?.toLowerCase().endsWith('.pdf');
                  const isImage = att.content_type?.toLowerCase().startsWith('image/') || /\.(jpg|jpeg|png|webp)$/i.test(att.original_filename);
                  const previewUrl = att.preview_url || correctionsApi.getAttachmentPreviewUrl(att.id);
                  const downloadUrl = att.download_url || correctionsApi.getAttachmentDownloadUrl(att.id);
                  const sizeKb = Math.round(att.file_size / 1024) || 1;

                  return (
                    <div
                      key={att.id}
                      className="flex flex-col justify-between p-3 rounded-xl border border-outline-variant bg-surface-container-low hover:bg-surface-container transition-colors shadow-xs"
                    >
                      <div className="flex items-start gap-2.5">
                        <div className={cn(
                          'p-2 rounded-lg shrink-0 flex items-center justify-center',
                          isPdf ? 'bg-red-50 text-red-600 border border-red-200' : 'bg-blue-50 text-blue-600 border border-blue-200'
                        )}>
                          <span className="material-symbols-outlined text-[20px]">
                            {isPdf ? 'picture_as_pdf' : isImage ? 'image' : 'description'}
                          </span>
                        </div>
                        <div className="min-w-0 flex-1">
                          <div className="font-semibold text-xs text-on-surface truncate" title={att.original_filename}>
                            {att.original_filename}
                          </div>
                          <div className="flex items-center gap-2 text-[11px] text-on-surface-variant mt-0.5">
                            <span>{sizeKb} KB</span>
                            <span>•</span>
                            <span className="uppercase">{att.content_type?.split('/')[1] || 'FILE'}</span>
                          </div>
                          {att.is_supplementary && (
                            <span className="inline-block mt-1 px-1.5 py-0.2 rounded bg-amber-100 text-amber-800 text-[10px] font-bold">
                              Supplementary
                            </span>
                          )}
                          {att.description && (
                            <p className="text-[11px] text-on-surface-variant italic mt-1 line-clamp-2">
                              "{att.description}"
                            </p>
                          )}
                        </div>
                      </div>

                      <div className="flex items-center gap-2 mt-3 pt-2 border-t border-outline-variant/60">
                        <button
                          type="button"
                          onClick={() => setActivePreview({ ...att, preview_url: previewUrl, download_url: downloadUrl })}
                          className="flex-1 flex items-center justify-center gap-1 py-1 px-2 rounded-lg bg-surface-container-high hover:bg-primary-container hover:text-on-primary text-xs font-semibold text-on-surface transition-colors"
                        >
                          <span className="material-symbols-outlined text-[15px]">visibility</span>
                          <span>Preview</span>
                        </button>
                        <a
                          href={downloadUrl}
                          download={att.original_filename}
                          target="_blank"
                          rel="noreferrer"
                          className="flex items-center justify-center gap-1 py-1 px-2.5 rounded-lg border border-outline-variant hover:bg-surface-container-high text-xs font-semibold text-on-surface transition-colors"
                        >
                          <span className="material-symbols-outlined text-[15px]">download</span>
                        </a>
                      </div>
                    </div>
                  );
                })}
              </div>
            ) : (
              <div className="rounded-xl border border-dashed border-outline-variant p-4 text-center text-xs text-on-surface-variant bg-surface-container-low">
                <span className="material-symbols-outlined text-[24px] text-outline mb-1 block">attachment_off</span>
                <p className="font-medium text-on-surface">No supporting evidence attached</p>
                <p className="text-[11px] mt-0.5">Faculty relied solely on the written justification statement.</p>
              </div>
            )}
          </div>

          {/* Decision Remarks */}
          <Field
            label="HOD Review Remarks &amp; Statutory Notes"
            hint="Optional when approving. Strictly mandatory (minimum 5 characters) when rejecting or requesting additional documentation."
            error={error}
          >
            {(id) => (
              <Textarea
                id={id}
                value={note}
                invalid={!!error}
                onChange={(e) => { setNote(e.target.value); setError(''); }}
                rows={3}
                placeholder="e.g. Hospital medical slip verified and matched against student OPD records; approved."
              />
            )}
          </Field>
        </div>
      </Dialog>

      {/* Attachment Preview Modal */}
      {activePreview && (
        <Dialog
          open
          onClose={() => setActivePreview(null)}
          title={`Preview: ${activePreview.original_filename}`}
          footer={
            <div className="flex items-center justify-between w-full">
              <a
                href={activePreview.download_url}
                download={activePreview.original_filename}
                target="_blank"
                rel="noreferrer"
                className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-surface-container-high hover:bg-surface-container-highest text-xs font-bold text-on-surface transition-colors"
              >
                <span className="material-symbols-outlined text-[16px]">download</span>
                <span>Download Original</span>
              </a>
              <Button variant="ghost" onClick={() => setActivePreview(null)}>
                Close Preview
              </Button>
            </div>
          }
        >
          <div className="flex flex-col items-center justify-center min-h-[350px] max-h-[70vh] bg-surface-container-lowest rounded-xl overflow-hidden border border-outline-variant">
            {activePreview.content_type?.toLowerCase().startsWith('image/') || /\.(png|jpg|jpeg|webp)$/i.test(activePreview.original_filename) ? (
              <img
                src={activePreview.preview_url}
                alt={activePreview.original_filename}
                className="max-h-[65vh] max-w-full object-contain rounded-lg p-2"
              />
            ) : (
              <iframe
                src={activePreview.preview_url}
                title={activePreview.original_filename}
                className="w-full h-[65vh] border-0 rounded-lg"
              />
            )}
          </div>
        </Dialog>
      )}
    </>
  );
}
