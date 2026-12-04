import { useEffect, useMemo, useState, useRef } from 'react';
import { useSearchParams } from 'react-router-dom';
import type { Correction, CorrectionAttachment, CorrectionStatus, Mark } from '../../types';
import { NOW, DEFAULT_PERIODS as PERIODS, formatClassLabel } from '../../lib/constants';
import { getCurrentUser } from '../../lib/api';
import { rosterFor } from '../../data/sessions';
import { subjectName, useApp } from '../../store/AppStore';
import { correctionsApi, type ApiCorrectionItem } from '../../lib/api';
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
  { value: 'info_requested', label: 'Info Requested' },
  { value: 'approved', label: 'Approved' },
  { value: 'rejected', label: 'Rejected' },
];

const MAX_FILE_SIZE = 10 * 1024 * 1024; // 10MB
const ALLOWED_EXTS = ['.pdf', '.jpg', '.jpeg', '.png', '.webp'];

interface UploadedFileItem {
  file: File;
  id: string;
  description: string;
}

export default function Corrections() {
  useDocumentTitle('Corrections');
  const { corrections, sessions } = useApp();
  const [params, setParams] = useSearchParams();
  const [filter, setFilter] = useState<Filter>('all');
  const newFor = params.get('new');
  const [open, setOpen] = useState(!!newFor);

  const [serverCorrections, setServerCorrections] = useState<Correction[] | null>(null);
  const [, setLoadingServerCorrections] = useState(false);
  const [respondingCorrection, setRespondingCorrection] = useState<Correction | null>(null);

  const fetchCorrections = () => {
    setLoadingServerCorrections(true);
    correctionsApi.getRequests({ page_size: '200' })
      .then((res) => {
        if (res.ok && res.data) {
          const mapped: (Correction & { studentName?: string; sessionInfo?: string })[] = (res.data.results || []).map((r: ApiCorrectionItem) => ({
            id: String(r.id),
            prn: r.student_prn || (r.student_display && typeof r.student_display === 'string' ? r.student_display.split(' ')[0] : '') || '',
            sessionId: String(r.session_id || ''),
            facultyId: getCurrentUser() ? `f-${getCurrentUser()!.id}` : 'faculty',
            from: ((r.old_status || 'unmarked').toLowerCase()) as Mark,
            to: ((r.new_status || 'present').toLowerCase()) as Mark,
            reason: r.reason || '',
            status: (
              r.status === 'AUTO_APPLIED' ? 'auto' :
              r.status === 'PENDING' ? 'pending' :
              r.status === 'INFO_REQUESTED' ? 'info_requested' :
              r.status === 'APPROVED' ? 'approved' :
              r.status === 'REJECTED' ? 'rejected' :
              'pending'
            ) as CorrectionStatus,
            requestedAt: r.created_at || new Date().toISOString(),
            decidedAt: (r as any).reviewed_at || undefined,
            decisionNote: r.review_remarks || undefined,
            attachments: (r.attachments as CorrectionAttachment[]) || [],
            attachmentsCount: r.attachments_count ?? (r.attachments ? r.attachments.length : 0),
            infoRequestNote: r.info_request_note || undefined,
            infoRequestedAt: r.info_requested_at || undefined,
            facultyResponseNote: r.faculty_response_note || undefined,
            facultyRespondedAt: r.faculty_responded_at || undefined,
            studentName: r.student_display || '',
            sessionInfo: (r as any).session_info || r.subject_name || '',
          }));
          setServerCorrections(mapped);
        }
      })
      .catch(() => {})
      .finally(() => setLoadingServerCorrections(false));
  };

  useEffect(() => {
    fetchCorrections();
  }, []);

  const mine = (serverCorrections !== null ? serverCorrections : corrections)
    .filter((c) => c.facultyId === (getCurrentUser() ? `f-${getCurrentUser()!.id}` : 'faculty') || !c.facultyId)
    .sort((a, b) => b.requestedAt.localeCompare(a.requestedAt));
  const list = mine.filter((c) => filter === 'all' || c.status === filter);

  const pendingCount = mine.filter((c) => c.status === 'pending').length;
  const infoRequestedCount = mine.filter((c) => c.status === 'info_requested').length;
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
                'h-9 shrink-0 rounded-lg border px-3 text-xs font-bold transition-all shadow-xs flex items-center gap-1.5',
                dark
                  ? on
                    ? 'border-white bg-white text-navy shadow-sm'
                    : 'border-white/20 text-white/90 hover:bg-white/10 hover:text-white'
                  : on
                    ? 'border-primary-container bg-primary-container text-on-primary shadow-sm'
                    : 'border-outline-variant bg-surface-container-lowest text-on-surface-variant hover:bg-surface-container hover:text-on-surface',
              )}
            >
              <span>{f.label}</span>
              <span className={cn(
                'font-normal tabular-nums px-1.5 py-0.2 rounded-full text-[11px]',
                f.value === 'info_requested' && n > 0
                  ? 'bg-amber-500 text-white font-bold'
                  : 'opacity-75'
              )}>
                ({n})
              </span>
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
                Attendance Corrections &amp; Supporting Evidence
              </h1>
              <p className="font-body-sm text-body-sm text-on-surface-variant max-w-3xl">
                Statutory 24-hour self-correction window (RULE-CORR-001). Corrections within 24 hours of lecture apply immediately. Older or finalized sessions require Head of Department approval with supporting evidence (medical certificate, duty slip, lab sign-off).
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
              {infoRequestedCount > 0 && (
                <span className="text-amber-800 bg-amber-100 px-2.5 py-0.5 rounded-full font-bold flex items-center gap-1">
                  <span className="material-symbols-outlined text-[14px]">priority_high</span>
                  <span>Awaiting Your Clarification: {infoRequestedCount}</span>
                </span>
              )}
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
            <CorrectionCard
              key={c.id}
              c={c}
              sessions={sessions}
              onRespond={() => setRespondingCorrection(c)}
            />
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

      <NewCorrection
        open={open}
        onClose={closeDialog}
        initialSession={newFor}
        onSuccess={fetchCorrections}
      />

      {respondingCorrection && (
        <RespondDialog
          correction={respondingCorrection}
          onClose={() => setRespondingCorrection(null)}
          onSuccess={() => {
            setRespondingCorrection(null);
            fetchCorrections();
          }}
        />
      )}
    </>
  );
}

function CorrectionCard({
  c, sessions, onRespond,
}: {
  c: Correction & { studentName?: string; sessionInfo?: string };
  sessions: ReturnType<typeof useApp>['sessions'];
  onRespond?: () => void;
}) {
  const { students } = useApp();
  const s = sessions.find((x) => String(x.id) === String(c.sessionId));
  const st = students.find((x) => x.prn === c.prn);
  const afterHours = s && c.requestedAt ? Math.round(hoursBetween(sessionStart(s.date, s.period), parseDate(c.requestedAt))) : 0;
  const studentDisplayName = c.studentName || st?.name || (c.prn ? `PRN: ${c.prn}` : 'Student');
  const prnDisplay = c.prn ? prn4(c.prn) : '••••';
  const attachmentsCount = c.attachments?.length || c.attachmentsCount || 0;

  return (
    <Card className="p-5 flex flex-col justify-between shadow-xs transition-shadow border border-outline-variant" hoverable>
      <div>
        <div className="flex items-start justify-between gap-2 mb-2">
          <div>
            <div className="text-base font-bold text-on-surface">
              <span className="font-mono text-xs font-semibold px-2 py-0.5 rounded bg-surface-container-high text-on-surface border border-outline-variant mr-2">
                ••••{prnDisplay}
              </span>
              {studentDisplayName}
            </div>
          </div>
          <CorrectionPill status={c.status} />
        </div>

        {s ? (
          <div className="text-xs text-on-surface-variant font-medium flex items-center gap-1.5 flex-wrap">
            <span className="font-bold text-on-surface">{subjectName(s.subject)}</span>
            <span>•</span>
            <span>{fmtDayShort(s.date)}, {PERIODS[s.period]?.start}</span>
            <span>•</span>
            <span>{formatClassLabel(s.classKey)}{s.batch && ` · ${s.batch}`}</span>
          </div>
        ) : c.sessionInfo ? (
          <div className="text-xs text-on-surface-variant font-medium flex items-center gap-1.5 flex-wrap">
            <span className="font-bold text-on-surface">{c.sessionInfo}</span>
          </div>
        ) : null}

        {/* Change comparison display */}
        <div className="mt-3.5 flex items-center justify-between p-3 rounded-xl bg-surface-container-low border border-outline-variant flex-wrap gap-2">
          <div className="flex items-center gap-2">
            <span className="text-xs text-on-surface-variant font-semibold">Change:</span>
            <MarkPill mark={c.from} size="sm" />
            <span className="material-symbols-outlined text-[16px] text-outline">arrow_forward</span>
            <MarkPill mark={c.to} size="sm" />
          </div>

          {attachmentsCount > 0 && (
            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-secondary/10 text-secondary text-[11px] font-bold">
              <span className="material-symbols-outlined text-[14px]">attach_file</span>
              <span>{attachmentsCount} {attachmentsCount === 1 ? 'evidence file' : 'evidence files'}</span>
            </span>
          )}
        </div>

        <div className="mt-3 text-xs leading-relaxed text-on-surface-variant">
          <span className="font-bold text-on-surface">Justification:</span> {c.reason}
        </div>

        {/* Info Requested Alert & Action */}
        {c.status === 'info_requested' && (
          <div className="mt-3 p-3.5 rounded-xl border border-amber-300 bg-amber-50/90 text-xs text-amber-950 space-y-2">
            <div className="flex items-center gap-1.5 font-bold text-amber-900">
              <span className="material-symbols-outlined text-[16px]">priority_high</span>
              <span>HOD Clarification Required</span>
            </div>
            {c.infoRequestNote && (
              <p className="leading-relaxed italic bg-white/70 p-2 rounded border border-amber-200">
                "{c.infoRequestNote}"
              </p>
            )}
            <div className="pt-1">
              <Button
                variant="primary"
                size="sm"
                onClick={onRespond}
                className="font-bold shadow-xs flex items-center gap-1.5 bg-amber-700 hover:bg-amber-800 text-white"
              >
                <span className="material-symbols-outlined text-[16px]">upload_file</span>
                <span>Respond &amp; Provide Evidence</span>
              </Button>
            </div>
          </div>
        )}

        {c.facultyResponseNote && (
          <div className="mt-3 p-2.5 rounded-lg border border-emerald-200 bg-emerald-50 text-[11px] text-emerald-900">
            <strong>Your response:</strong> "{c.facultyResponseNote}"
          </div>
        )}
      </div>

      <div className="mt-4 pt-3 border-t border-outline-variant text-[11px] text-on-surface-variant font-medium">
        {c.status === 'auto' && (
          <span className="text-secondary flex items-center gap-1.5 font-semibold">
            <span className="material-symbols-outlined text-[16px]">check_circle</span>
            Applied automatically within 24h window ({c.requestedAt ? fmtDayTime(c.requestedAt) : 'Recent'}) · Logged to audit
          </span>
        )}
        {c.status === 'pending' && (
          <span className="text-on-surface-variant flex items-center gap-1.5 font-semibold">
            <span className="material-symbols-outlined text-[16px] text-outline">schedule</span>
            Submitted {afterHours}h post-lecture ({c.requestedAt ? fmtDayTime(c.requestedAt) : 'Recent'}) · Awaiting HOD review
          </span>
        )}
        {c.status === 'info_requested' && (
          <span className="text-amber-800 flex items-center gap-1.5 font-semibold">
            <span className="material-symbols-outlined text-[16px]">help</span>
            Information requested by HOD{c.infoRequestedAt ? ` (${fmtDayTime(c.infoRequestedAt)})` : ''}
          </span>
        )}
        {c.status === 'approved' && (
          <span className="text-secondary flex items-center gap-1.5 font-semibold">
            <span className="material-symbols-outlined text-[16px]">check_circle</span>
            Approved by HOD{c.decidedAt ? ` (${fmtDayTime(c.decidedAt)})` : ''}{c.decisionNote ? ` · Note: ${c.decisionNote}` : ''}
          </span>
        )}
        {c.status === 'rejected' && (
          <span className="text-error flex items-center gap-1.5 font-semibold">
            <span className="material-symbols-outlined text-[16px]">cancel</span>
            Rejected by HOD{c.decidedAt ? ` (${fmtDayTime(c.decidedAt)})` : ''}{c.decisionNote ? ` · Note: ${c.decisionNote}` : ''}
          </span>
        )}
      </div>
    </Card>
  );
}

function NewCorrection({
  open, onClose, initialSession, onSuccess,
}: {
  open: boolean;
  onClose: () => void;
  initialSession: string | null;
  onSuccess?: () => void;
}) {
  const { sessions, students, requestCorrection } = useApp();
  const toast = useToast();
  const fileInputRef = useRef<HTMLInputElement>(null);

  const eligible = sessions
    .filter((s) => s.record && s.record !== 'draft')
    .sort((a, b) => b.date.localeCompare(a.date) || b.period - a.period);

  const [sessionId, setSessionId] = useState(
    initialSession && eligible.some((s) => s.id === initialSession) ? initialSession : eligible[0]?.id ?? '',
  );
  const session = eligible.find((s) => s.id === sessionId);
  const roster = useMemo(() => (session ? rosterFor(students, session.classKey, session.batch) : []), [session, students]);
  const [prn, setPrn] = useState('');
  const [to, setTo] = useState<Mark>('present');
  const [reason, setReason] = useState('');
  const [files, setFiles] = useState<UploadedFileItem[]>([]);
  const [fileError, setFileError] = useState('');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [isSubmitting, setIsSubmitting] = useState(false);

  const current: Mark = session && prn ? session.marks[prn] ?? 'unmarked' : 'unmarked';
  const hours = session ? hoursBetween(sessionStart(session.date, session.period), NOW) : 0;
  const instant = session && hours <= 24 && session.record !== 'finalized';

  const handleFileChange = (newFiles: FileList | null) => {
    if (!newFiles) return;
    setFileError('');
    const added: UploadedFileItem[] = [];

    for (let i = 0; i < newFiles.length; i++) {
      const f = newFiles[i];
      if (files.length + added.length >= 5) {
        setFileError('Maximum of 5 supporting files allowed per submission.');
        break;
      }
      if (f.size > MAX_FILE_SIZE) {
        setFileError(`File "${f.name}" exceeds the 10MB limit.`);
        continue;
      }
      const ext = '.' + f.name.split('.').pop()?.toLowerCase();
      if (!ALLOWED_EXTS.includes(ext)) {
        setFileError(`Unsupported format "${ext}". Allowed: PDF, JPG, PNG, WEBP.`);
        continue;
      }
      added.push({
        file: f,
        id: `${f.name}-${Date.now()}-${Math.random()}`,
        description: '',
      });
    }

    setFiles((prev) => [...prev, ...added]);
    if (fileInputRef.current) fileInputRef.current.value = '';
  };

  const removeFile = (id: string) => {
    setFiles((prev) => prev.filter((f) => f.id !== id));
  };

  const updateDescription = (id: string, desc: string) => {
    setFiles((prev) => prev.map((f) => f.id === id ? { ...f, description: desc } : f));
  };

  const submit = async () => {
    const e: Record<string, string> = {};
    if (!prn) e.prn = 'Choose a student from the session roster.';
    else if (current === to) e.to = `The student is already marked ${to === 'present' ? 'Present' : 'Absent'}.`;
    if (reason.trim().length < 10) e.reason = 'Enter a complete statutory reason (at least 10 characters) for audit compliance.';
    setErrors(e);
    if (Object.keys(e).length || !session) return;

    setIsSubmitting(true);

    try {
      // Find database student id if available
      const foundStudent = students.find((s) => s.prn === prn);
      const studentId = foundStudent?.id;

      // Submit via DRF API using multipart/form-data
      const formData = new FormData();
      if (session.id && /^\d+$/.test(session.id)) {
        formData.append('session_id', session.id);
      }
      if (studentId) {
        formData.append('student_id', String(studentId));
      }
      formData.append('new_status', to.toUpperCase());
      formData.append('reason', reason.trim());

      const descriptions: Record<string, string> = {};
      files.forEach((item) => {
        formData.append('files', item.file);
        if (item.description.trim()) {
          descriptions[item.file.name] = item.description.trim();
        }
      });
      if (Object.keys(descriptions).length > 0) {
        formData.append('descriptions', JSON.stringify(descriptions));
      }

      const res = await correctionsApi.requestCorrection(formData);
      if (res.ok) {
        toast(
          res.data?.correction.status === 'AUTO_APPLIED'
            ? 'Correction applied immediately and logged to immutable audit.'
            : 'Correction request with supporting evidence submitted to HOD.'
        );
        onSuccess?.();
        setPrn('');
        setReason('');
        setFiles([]);
        setErrors({});
        onClose();
        return;
      } else {
        // If server rejected or returned validation error
        if (res.error?.message) {
          setErrors({ form: res.error.message });
          return;
        }
      }
    } catch {
      // Fallback to local store
    } finally {
      setIsSubmitting(false);
    }

    // Local fallback
    const cor = requestCorrection({ sessionId: session.id, prn, to, reason: reason.trim() });
    toast(cor.status === 'auto' ? 'Correction applied immediately and logged to audit.' : 'Correction sent to the Head of Department for review.');
    setPrn('');
    setReason('');
    setFiles([]);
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
          <Button variant="ghost" onClick={onClose} disabled={isSubmitting}>Cancel</Button>
          <Button variant="primary" onClick={submit} disabled={isSubmitting} className="font-bold flex items-center gap-1.5">
            {isSubmitting && <span className="material-symbols-outlined text-[16px] animate-spin">refresh</span>}
            <span>{instant ? 'Apply Correction Immediately' : 'Submit to HOD for Approval'}</span>
          </Button>
        </div>
      }
    >
      <div className="space-y-4 max-h-[75vh] overflow-y-auto pr-1">
        {errors.form && (
          <div className="p-3 rounded-xl bg-error-container text-on-error-container text-xs font-semibold">
            {errors.form}
          </div>
        )}

        <Field label="Select Lecture Session" required>
          {(id) => (
            <Select id={id} value={sessionId} onChange={(e) => { setSessionId(e.target.value); setPrn(''); }}>
              {eligible.map((s) => (
                <option key={s.id} value={s.id}>
                  {fmtDayShort(s.date)} {PERIODS[s.period]?.start} · {subjectName(s.subject)} · {formatClassLabel(s.classKey)}{s.batch ? ` ${s.batch}` : ''}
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

        {/* Supporting Evidence File Upload Section */}
        <div className="space-y-2 pt-1 border-t border-outline-variant/60">
          <div className="flex items-center justify-between">
            <label className="text-xs font-bold uppercase tracking-wider text-on-surface-variant flex items-center gap-1.5">
              <span className="material-symbols-outlined text-[16px] text-secondary">attachment</span>
              <span>Supporting Evidence (Optional)</span>
            </label>
            <span className="text-[11px] text-on-surface-variant">
              PDF, JPG, PNG, WEBP (Max 10MB/file, up to 5 files)
            </span>
          </div>

          <p className="text-xs text-on-surface-variant">
            Attach official proof (e.g. signed medical certificate, OD approval slip, practical log verification) to assist HOD review.
          </p>

          <input
            ref={fileInputRef}
            type="file"
            multiple
            accept=".pdf,.jpg,.jpeg,.png,.webp"
            className="hidden"
            onChange={(e) => handleFileChange(e.target.files)}
          />

          <div
            onDragOver={(e) => { e.preventDefault(); e.stopPropagation(); }}
            onDrop={(e) => {
              e.preventDefault();
              e.stopPropagation();
              handleFileChange(e.dataTransfer.files);
            }}
            onClick={() => fileInputRef.current?.click()}
            className="border-2 border-dashed border-outline-variant hover:border-secondary hover:bg-surface-container-high/40 rounded-xl p-5 text-center cursor-pointer transition-colors bg-surface-container-low"
          >
            <span className="material-symbols-outlined text-[28px] text-secondary mb-1">cloud_upload</span>
            <p className="text-xs font-semibold text-on-surface">
              Click to browse or drag and drop evidence files here
            </p>
            <p className="text-[11px] text-on-surface-variant mt-0.5">
              Medical certificates, OD forms, batch swap permissions
            </p>
          </div>

          {fileError && (
            <p className="text-xs text-error font-semibold flex items-center gap-1">
              <span className="material-symbols-outlined text-[15px]">error</span>
              <span>{fileError}</span>
            </p>
          )}

          {/* Staged Files List */}
          {files.length > 0 && (
            <div className="space-y-2 mt-2">
              {files.map((item) => (
                <div
                  key={item.id}
                  className="flex flex-col gap-1.5 p-2.5 rounded-xl border border-outline-variant bg-surface-container-low text-xs"
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2 truncate">
                      <span className="material-symbols-outlined text-[18px] text-secondary shrink-0">
                        {item.file.type.includes('pdf') ? 'picture_as_pdf' : 'image'}
                      </span>
                      <span className="font-semibold text-on-surface truncate">{item.file.name}</span>
                      <span className="text-[11px] text-on-surface-variant shrink-0">
                        ({Math.round(item.file.size / 1024)} KB)
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() => removeFile(item.id)}
                      className="p-1 text-on-surface-variant hover:text-error rounded transition-colors"
                      title="Remove file"
                    >
                      <span className="material-symbols-outlined text-[18px]">close</span>
                    </button>
                  </div>
                  <input
                    type="text"
                    value={item.description}
                    onChange={(e) => updateDescription(item.id, e.target.value)}
                    placeholder="Short description (e.g. Medical slip issued on 24th Oct)"
                    className="w-full text-xs px-2.5 py-1 rounded-lg bg-surface-container-lowest border border-outline-variant focus:outline-none focus:border-secondary"
                  />
                </div>
              ))}
            </div>
          )}
        </div>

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

function RespondDialog({
  correction: c, onClose, onSuccess,
}: {
  correction: Correction;
  onClose: () => void;
  onSuccess?: () => void;
}) {
  const toast = useToast();
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [responseNote, setResponseNote] = useState('');
  const [files, setFiles] = useState<UploadedFileItem[]>([]);
  const [fileError, setFileError] = useState('');
  const [error, setError] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);

  const handleFileChange = (newFiles: FileList | null) => {
    if (!newFiles) return;
    setFileError('');
    const added: UploadedFileItem[] = [];

    for (let i = 0; i < newFiles.length; i++) {
      const f = newFiles[i];
      if (files.length + added.length >= 5) {
        setFileError('Maximum of 5 supplementary files allowed.');
        break;
      }
      if (f.size > MAX_FILE_SIZE) {
        setFileError(`File "${f.name}" exceeds 10MB limit.`);
        continue;
      }
      const ext = '.' + f.name.split('.').pop()?.toLowerCase();
      if (!ALLOWED_EXTS.includes(ext)) {
        setFileError(`Unsupported format "${ext}". Allowed: PDF, JPG, PNG, WEBP.`);
        continue;
      }
      added.push({
        file: f,
        id: `${f.name}-${Date.now()}-${Math.random()}`,
        description: '',
      });
    }

    setFiles((prev) => [...prev, ...added]);
    if (fileInputRef.current) fileInputRef.current.value = '';
  };

  const submitResponse = async () => {
    if (responseNote.trim().length < 5) {
      setError('Please provide a complete explanation (at least 5 characters) addressing the inquiry.');
      return;
    }

    setIsSubmitting(true);
    setError('');

    try {
      const formData = new FormData();
      formData.append('response_note', responseNote.trim());

      const descriptions: Record<string, string> = {};
      files.forEach((item) => {
        formData.append('files', item.file);
        if (item.description.trim()) {
          descriptions[item.file.name] = item.description.trim();
        }
      });
      if (Object.keys(descriptions).length > 0) {
        formData.append('descriptions', JSON.stringify(descriptions));
      }

      const res = await correctionsApi.respondToInquiry(c.id, formData);
      if (res.ok) {
        toast('Clarification and supplementary documents sent to HOD. Status returned to Pending.');
        onSuccess?.();
        return;
      } else {
        setError(res.error?.message || 'Failed to submit response to HOD.');
      }
    } catch (err: any) {
      setError(err?.message || 'Network error submitting response.');
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <Dialog
      open
      onClose={onClose}
      title="Respond to HOD Clarification Request"
      footer={
        <div className="flex gap-2.5">
          <Button variant="ghost" onClick={onClose} disabled={isSubmitting}>
            Cancel
          </Button>
          <Button
            variant="primary"
            disabled={isSubmitting}
            onClick={submitResponse}
            className="font-bold flex items-center gap-1.5 shadow-sm"
          >
            {isSubmitting && <span className="material-symbols-outlined text-[16px] animate-spin">refresh</span>}
            <span>Submit Clarification &amp; Evidence</span>
          </Button>
        </div>
      }
    >
      <div className="space-y-4 max-h-[75vh] overflow-y-auto pr-1">
        {/* HOD Inquiry Callout */}
        <div className="rounded-xl border border-amber-300 bg-amber-50/90 p-4 text-xs text-amber-950 space-y-1.5">
          <div className="flex items-center gap-1.5 font-bold text-amber-900">
            <span className="material-symbols-outlined text-[18px]">help_outline</span>
            <span>HOD Inquiry / Instructions:</span>
          </div>
          <p className="leading-relaxed font-medium bg-white/80 p-2.5 rounded-lg border border-amber-200">
            {c.infoRequestNote || 'Additional documentation or clarification is required to process this correction.'}
          </p>
        </div>

        <Field
          label="Your Clarification Note"
          required
          hint="Explain how the inquiry has been resolved or describe the attached proof."
          error={error}
        >
          {(id) => (
            <Textarea
              id={id}
              value={responseNote}
              invalid={!!error}
              onChange={(e) => { setResponseNote(e.target.value); setError(''); }}
              rows={3}
              placeholder="e.g. Attached the lab instructor signature and updated roster sheet."
            />
          )}
        </Field>

        {/* Supplementary Evidence Upload */}
        <div className="space-y-2 pt-2 border-t border-outline-variant/60">
          <div className="flex items-center justify-between">
            <label className="text-xs font-bold uppercase tracking-wider text-on-surface-variant flex items-center gap-1.5">
              <span className="material-symbols-outlined text-[16px] text-secondary">attachment</span>
              <span>Upload Supplementary Proof</span>
            </label>
            <span className="text-[11px] text-on-surface-variant">PDF, JPG, PNG, WEBP</span>
          </div>

          <input
            ref={fileInputRef}
            type="file"
            multiple
            accept=".pdf,.jpg,.jpeg,.png,.webp"
            className="hidden"
            onChange={(e) => handleFileChange(e.target.files)}
          />

          <div
            onClick={() => fileInputRef.current?.click()}
            className="border-2 border-dashed border-outline-variant hover:border-secondary hover:bg-surface-container-high/40 rounded-xl p-4 text-center cursor-pointer transition-colors bg-surface-container-low"
          >
            <span className="material-symbols-outlined text-[24px] text-secondary mb-1">upload_file</span>
            <p className="text-xs font-semibold text-on-surface">Click to add supplementary evidence files</p>
          </div>

          {fileError && <p className="text-xs text-error font-semibold">{fileError}</p>}

          {files.length > 0 && (
            <div className="space-y-2 mt-2">
              {files.map((item) => (
                <div key={item.id} className="flex flex-col gap-1 p-2 rounded-lg border border-outline-variant bg-surface-container-low text-xs">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold text-on-surface truncate">{item.file.name}</span>
                    <button
                      type="button"
                      onClick={() => setFiles((prev) => prev.filter((f) => f.id !== item.id))}
                      className="text-on-surface-variant hover:text-error"
                    >
                      <span className="material-symbols-outlined text-[16px]">close</span>
                    </button>
                  </div>
                  <input
                    type="text"
                    value={item.description}
                    onChange={(e) => {
                      const v = e.target.value;
                      setFiles((prev) => prev.map((f) => f.id === item.id ? { ...f, description: v } : f));
                    }}
                    placeholder="Short description of this file"
                    className="w-full text-xs px-2 py-0.5 rounded bg-surface-container-lowest border border-outline-variant"
                  />
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </Dialog>
  );
}
