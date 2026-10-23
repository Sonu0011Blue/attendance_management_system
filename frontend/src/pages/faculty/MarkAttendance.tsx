import { useEffect, useMemo, useRef, useState } from 'react';
import { useVirtualizer } from '@tanstack/react-virtual';
import { useNavigate, useParams } from 'react-router-dom';
import {
  AlertCircle,
  AlertTriangle,
  ArrowLeft,
  Check,
  CheckCircle2,
  CloudOff,
  HelpCircle,
  Loader,
  Lock,
  Save,
  Send,
  X,
} from 'lucide-react';
import type { Mark, MarkMode } from '../../types';
import { CLASSES, PERIODS } from '../../data/catalog';
import { rosterFor } from '../../data/sessions';
import { subjectName, useApp } from '../../store/AppStore';
import {
  Banner,
  Button,
  ButtonLink,
  Card,
  Chips,
  Dialog,
  Empty,
  RecordPill,
  SearchInput,
} from '../../components/ui';
import { useToast } from '../../components/Toast';
import { cn, fmtDayShort, prn4 } from '../../lib/format';
import { useDocumentTitle } from '../../lib/useDocumentTitle';

type Filter = 'all' | 'unmarked' | 'absent' | 'present';

export default function MarkAttendance() {
  useDocumentTitle('Mark Attendance');
  const { id } = useParams();
  const {
    sessions,
    students,
    saveDraft,
    submitSession,
    loadSessionRoster,
    setHasUnsavedMarks,
  } = useApp();

  const session = sessions.find((s) => s.id === id);
  const navigate = useNavigate();
  const toast = useToast();

  const [loadingRoster, setLoadingRoster] = useState(false);
  const [rosterError, setRosterError] = useState<string | null>(null);
  const [leaveConfirmOpen, setLeaveConfirmOpen] = useState(false);

  useEffect(() => {
    if (!id) return;
    if (/^\d+$/.test(id)) {
      setLoadingRoster(true);
      setRosterError(null);
      loadSessionRoster(id)
        .then(() => {
          setLoadingRoster(false);
        })
        .catch((err) => {
          setLoadingRoster(false);
          setRosterError(err?.message || 'Failed to load session roster from backend.');
        });
    }
  }, [id, loadSessionRoster]);

  const roster = useMemo(() => (session ? rosterFor(students, session.classKey, session.batch) : []), [session, students]);
  const [marks, setMarks] = useState<Record<string, Mark>>(() => ({ ...(session?.marks ?? {}) }));
  const [undo, setUndo] = useState<Record<string, Mark>>({});
  const [mode, setMode] = useState<MarkMode>(session?.mode ?? 'mode1');
  const [topic, setTopic] = useState(session?.topic ?? '');
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<Filter>('all');
  const [confirmOpen, setConfirmOpen] = useState(false);

  const [isSavingDraft, setIsSavingDraft] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [draftSaveError, setDraftSaveError] = useState<string | null>(null);

  // Virtual scroll container ref — useVirtualizer measures this element
  const rosterContainerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (session) {
      if (Object.keys(marks).length === 0 && Object.keys(session.marks).length > 0) {
        setMarks(session.marks);
      }
      if (session.topic && !topic) {
        setTopic(session.topic);
      }
      if (session.mode && session.mode !== mode) {
        setMode(session.mode);
      }
    }
  }, [session]);

  const readOnly = session?.record === 'reviewed' || session?.record === 'finalized' || session?.status === 'cancelled';

  const isDirty = useMemo(() => {
    if (!session || readOnly) return false;
    // Check mode or topic dirty
    if (mode !== (session.mode ?? 'mode1')) return true;
    if (topic !== (session.topic ?? '')) return true;

    const initial = session.marks || {};
    const prns = Object.keys(marks);
    if (prns.length === 0 && Object.keys(initial).length === 0) return false;
    for (const prn of prns) {
      if ((marks[prn] ?? 'unmarked') !== (initial[prn] ?? 'unmarked')) return true;
    }
    // Also check any prn that might have been in initial but removed from marks
    for (const prn of Object.keys(initial)) {
      if ((marks[prn] ?? 'unmarked') !== (initial[prn] ?? 'unmarked')) return true;
    }
    return false;
  }, [marks, mode, topic, session, readOnly]);

  useEffect(() => {
    setHasUnsavedMarks(isDirty);
    return () => setHasUnsavedMarks(false);
  }, [isDirty, setHasUnsavedMarks]);

  useEffect(() => {
    if (readOnly || !isDirty) return;
    const handleBeforeUnload = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = '';
    };
    window.addEventListener('beforeunload', handleBeforeUnload);
    return () => window.removeEventListener('beforeunload', handleBeforeUnload);
  }, [readOnly, isDirty]);

  // Intercept browser back / forward navigation when marks are unsaved
  useEffect(() => {
    if (readOnly || !isDirty) return;
    const handlePopState = () => {
      window.history.pushState(null, '', window.location.href);
      setLeaveConfirmOpen(true);
    };
    window.history.pushState(null, '', window.location.href);
    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
  }, [readOnly, isDirty]);

  const markOf = (prn: string): Mark => marks[prn] ?? 'unmarked';
  const counts = roster.reduce(
    (acc, s) => {
      acc[markOf(s.prn)]++;
      return acc;
    },
    { present: 0, absent: 0, unmarked: 0 } as Record<Mark, number>,
  );

  const target: Mark = mode === 'mode1' ? 'absent' : 'present';
  const baseline: Mark = mode === 'mode1' ? 'present' : 'absent';

  const tap = (prn: string) => {
    if (readOnly) return;
    const cur = markOf(prn);
    if (cur === target) {
      const prev = undo[prn] ?? baseline;
      setMarks((m) => ({ ...m, [prn]: prev }));
      setUndo((u) => {
        const n = { ...u };
        delete n[prn];
        return n;
      });
    } else {
      setUndo((u) => ({ ...u, [prn]: cur }));
      setMarks((m) => ({ ...m, [prn]: target }));
    }
  };

  const markRemaining = () => {
    setMarks((m) => {
      const next = { ...m };
      roster.forEach((s) => {
        if ((next[s.prn] ?? 'unmarked') === 'unmarked') next[s.prn] = baseline;
      });
      return next;
    });
  };

  const filteredRoster = useMemo(() => {
    const q = query.trim().toLowerCase();
    return roster.filter((s) => {
      if (filter !== 'all' && markOf(s.prn) !== filter) return false;
      if (!q) return true;
      return s.name.toLowerCase().includes(q) || s.prn.toLowerCase().includes(q) || (s.rollNumber && s.rollNumber.toLowerCase().includes(q));
    });
  }, [roster, marks, query, filter]);

  // Virtual list implementation using TanStack Virtual
  const virtualizer = useVirtualizer({
    count: filteredRoster.length,
    getScrollElement: () => rosterContainerRef.current,
    estimateSize: () => 72,
    overscan: 8,
  });

  const handleBackClick = () => {
    if (isDirty) {
      setLeaveConfirmOpen(true);
    } else {
      navigate('/faculty');
    }
  };

  const handleSaveDraft = async (opts?: { andLeave?: boolean }) => {
    if (!session) return;
    setIsSavingDraft(true);
    setDraftSaveError(null);
    try {
      await saveDraft(session.id, { marks, mode, topic });
      setIsSavingDraft(false);
      toast('Draft saved locally.', 'info');
      if (opts?.andLeave) {
        setHasUnsavedMarks(false);
        setLeaveConfirmOpen(false);
        navigate('/faculty');
      }
    } catch (err: any) {
      setIsSavingDraft(false);
      setDraftSaveError(err?.message || 'Could not save draft. Storage quota or write failure.');
      toast('Failed to save draft.', 'warning');
    }
  };

  const handleFinalSubmit = async () => {
    if (!session) return;
    setIsSubmitting(true);
    try {
      await submitSession(session.id, { marks, mode, topic });
      setIsSubmitting(false);
      setConfirmOpen(false);
      setHasUnsavedMarks(false);
      toast('Attendance submitted successfully.', 'info');
      navigate('/faculty');
    } catch (err: any) {
      setIsSubmitting(false);
      toast(err?.message || 'Failed to submit attendance.', 'warning');
    }
  };

  if (!session) {
    return (
      <div className="min-h-screen bg-surface p-6">
        <Card className="max-w-lg mx-auto p-8 text-center">
          <Empty title="Session Not Found">
            The requested attendance session does not exist or has been removed.
          </Empty>
          <div className="mt-4">
            <ButtonLink to="/faculty" variant="primary">
              Return to Today's Lectures
            </ButtonLink>
          </div>
        </Card>
      </div>
    );
  }

  const period = PERIODS[session.period];

  return (
    <div className="min-h-screen bg-surface flex flex-col">
      {/* Top Cockpit App Bar */}
      <header className="sticky top-0 z-30 border-b border-line bg-white/95 backdrop-blur-md px-4 py-3 shadow-xs">
        <div className="max-w-[1240px] mx-auto flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={handleBackClick}
              aria-label="Back to today"
              className="rounded-lg p-2 text-ink-600 hover:bg-surface-subtle hover:text-ink-900 transition-colors"
            >
              <ArrowLeft className="h-5 w-5" />
            </button>
            <div className="min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <h1 className="text-base sm:text-lg font-bold text-ink-900 truncate">
                  {subjectName(session.subject)}
                </h1>
                <span className="font-mono text-xs font-semibold px-2 py-0.5 rounded bg-surface-subtle text-ink-700 border border-line">
                  {session.subject}
                </span>
                {session.record && <RecordPill state={session.record} />}
              </div>
              <div className="text-xs text-ink-500 font-medium flex items-center gap-2 mt-0.5">
                <span>{CLASSES[session.classKey].label}</span>
                <span>•</span>
                <span>{fmtDayShort(session.date)}, {period.start} – {period.end}</span>
                <span>•</span>
                <span>{session.room} {session.batch ? `(${session.batch})` : ''}</span>
              </div>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {session.pendingSync && (
              <span className="hidden sm:inline-flex items-center gap-1.5 rounded-full bg-warn-fill px-2.5 py-1 text-xs font-semibold text-warn-text">
                <CloudOff className="h-3.5 w-3.5" />
                Unsynced
              </span>
            )}
            {!readOnly && (
              <Button
                variant="secondary"
                size="sm"
                onClick={() => handleSaveDraft()}
                disabled={isSavingDraft}
                className="hidden sm:inline-flex"
              >
                <Save className="h-4 w-4" />
                {isSavingDraft ? 'Saving…' : 'Save Draft'}
              </Button>
            )}
          </div>
        </div>
      </header>

      {/* Main Content Area */}
      <main className="flex-1 max-w-[1240px] w-full mx-auto px-4 py-4 sm:px-6 sm:py-6 flex flex-col gap-4">
        {/* Roster loading or error states */}
        {loadingRoster && (
          <Banner tone="info" icon={<Loader className="h-5 w-5 animate-spin" />}>
            Loading authoritative student roster from server…
          </Banner>
        )}
        {rosterError && (
          <Banner tone="red" icon={<AlertCircle className="h-5 w-5" />}>
            {rosterError}
          </Banner>
        )}
        {draftSaveError && (
          <Banner tone="red" icon={<AlertCircle className="h-5 w-5" />}>
            {draftSaveError}
          </Banner>
        )}

        {/* Read-Only Notice if Finalized or Cancelled */}
        {readOnly && (
          <Banner tone="info" icon={<Lock className="h-5 w-5" />}>
            {session.status === 'cancelled'
              ? 'This lecture was cancelled. Attendance cannot be recorded.'
              : 'Attendance for this lecture is finalized. To request alterations, please submit a correction request.'}
          </Banner>
        )}

        {/* Configuration Card: Mode Selection & Topic Input */}
        <Card className="p-4 sm:p-5">
          <div className="grid gap-4 sm:grid-cols-2">
            {/* Mode selection radio controls */}
            <div>
              <span className="block text-xs font-bold uppercase tracking-wider text-ink-500 mb-2">
                Marking Mode
              </span>
              <div className="grid grid-cols-2 gap-2" role="radiogroup" aria-label="Marking mode">
                <label
                  className={cn(
                    'flex flex-col p-3 rounded-lg border cursor-pointer transition-all select-none',
                    mode === 'mode1'
                      ? 'border-accent bg-accent-soft/40 shadow-xs'
                      : 'border-line bg-white hover:bg-surface',
                    readOnly && 'pointer-events-none opacity-60',
                  )}
                >
                  <div className="flex items-center justify-between">
                    <span className="text-sm font-bold text-ink-900">Mode 1</span>
                    <input
                      type="radio"
                      name="markMode"
                      value="mode1"
                      aria-label="Mode 1: All Present (tap marks absent)"
                      checked={mode === 'mode1'}
                      onChange={() => setMode('mode1')}
                      disabled={readOnly}
                      className="accent-accent"
                    />
                  </div>
                  <span className="mt-1 text-xs text-ink-600 font-medium">
                    All Present (Tap = Absent)
                  </span>
                </label>

                <label
                  className={cn(
                    'flex flex-col p-3 rounded-lg border cursor-pointer transition-all select-none',
                    mode === 'mode2'
                      ? 'border-accent bg-accent-soft/40 shadow-xs'
                      : 'border-line bg-white hover:bg-surface',
                    readOnly && 'pointer-events-none opacity-60',
                  )}
                >
                  <div className="flex items-center justify-between">
                    <span className="text-sm font-bold text-ink-900">Mode 2</span>
                    <input
                      type="radio"
                      name="markMode"
                      value="mode2"
                      aria-label="Mode 2: All Absent (tap marks present)"
                      checked={mode === 'mode2'}
                      onChange={() => setMode('mode2')}
                      disabled={readOnly}
                      className="accent-accent"
                    />
                  </div>
                  <span className="mt-1 text-xs text-ink-600 font-medium">
                    All Absent (Tap = Present)
                  </span>
                </label>
              </div>
            </div>

            {/* Topic Covered Field */}
            <div>
              <label htmlFor="session-topic" className="block text-xs font-bold uppercase tracking-wider text-ink-500 mb-2">
                Topic Covered (Statutory Conduction Log)
              </label>
              <input
                id="session-topic"
                type="text"
                value={topic}
                onChange={(e) => setTopic(e.target.value)}
                disabled={readOnly}
                placeholder="Optional — e.g. SVM kernels and classification algorithms"
                className="w-full h-11 rounded-lg border border-line-strong bg-white px-3.5 text-sm text-ink-900 placeholder:text-ink-400 focus:border-accent focus:ring-2 focus:ring-accent/20 disabled:bg-surface transition-colors"
              />
              <p className="mt-1 text-[11px] text-ink-500">
                Logged in the monthly departmental conduction register.
              </p>
            </div>
          </div>
        </Card>

        {/* Action Controls & Filters Bar */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center gap-2 flex-wrap flex-1">
            <SearchInput
              value={query}
              onChange={setQuery}
              placeholder="Search by student name, roll number, or PRN…"
              className="w-full sm:w-80"
            />
            <Chips<Filter>
              value={filter}
              onChange={setFilter}
              options={[
                { value: 'all', label: `All (${roster.length})` },
                { value: 'unmarked', label: `Unmarked (${counts.unmarked})` },
                { value: 'present', label: `Present (${counts.present})` },
                { value: 'absent', label: `Absent (${counts.absent})` },
              ]}
            />
          </div>

          {!readOnly && counts.unmarked > 0 && (
            <Button
              variant="secondary"
              size="sm"
              onClick={markRemaining}
              className="shrink-0 self-start sm:self-auto text-accent border-accent/40 hover:bg-accent-soft font-semibold"
            >
              <CheckCircle2 className="h-4 w-4" />
              Mark the {counts.unmarked} unmarked as {baseline}
            </Button>
          )}
        </div>

        {/* Student Roster Card with Virtualized List */}
        <Card className="flex-1 overflow-hidden flex flex-col min-h-[380px]">
          <div className="border-b border-line bg-surface-subtle/60 px-4 py-2.5 flex items-center justify-between text-xs font-bold uppercase tracking-wider text-ink-500">
            <span>Student Roster ({filteredRoster.length} listed)</span>
            <span>Tap student to toggle mark</span>
          </div>

          <div
            ref={rosterContainerRef}
            role="list"
            className="flex-1 overflow-y-auto divide-y divide-line"
            style={{ maxHeight: 'calc(100vh - 360px)', minHeight: '340px' }}
          >
            {filteredRoster.length === 0 ? (
              <div className="py-16 text-center text-ink-500 text-sm">
                No students match your filter or search query.
              </div>
            ) : (
              <div
                style={{
                  height: `${virtualizer.getTotalSize()}px`,
                  width: '100%',
                  position: 'relative',
                }}
              >
                {virtualizer.getVirtualItems().map((virtualRow) => {
                  const s = filteredRoster[virtualRow.index];
                  const m = markOf(s.prn);
                  return (
                    <div
                      key={s.prn}
                      role="listitem"
                      style={{
                        position: 'absolute',
                        top: 0,
                        left: 0,
                        width: '100%',
                        height: `${virtualRow.size}px`,
                        transform: `translateY(${virtualRow.start}px)`,
                      }}
                      className="px-4 py-2 flex items-center justify-between gap-3 hover:bg-surface transition-colors"
                    >
                      <div className="min-w-0 flex items-center gap-3">
                        <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-surface-subtle font-mono text-xs font-bold text-ink-700 border border-line">
                          {s.rollNumber || prn4(s.prn)}
                        </span>
                        <div className="min-w-0">
                          <div className="text-sm font-bold text-ink-900 truncate">
                            {s.name}
                          </div>
                          <div className="text-xs text-ink-500 font-mono">
                            PRN: <span className="font-semibold text-ink-700">••••{prn4(s.prn)}</span>
                          </div>
                        </div>
                      </div>

                      {/* Tap Action Control */}
                      <button
                        type="button"
                        onClick={() => tap(s.prn)}
                        disabled={readOnly}
                        aria-label={`Mark ${s.name}: currently ${m}`}
                        className={cn(
                          'flex items-center gap-2 rounded-lg px-4 py-2 text-xs font-bold transition-all shadow-xs select-none',
                          m === 'present' && 'bg-ok-fill text-ok-text ring-1 ring-inset ring-ok-ring hover:bg-emerald-100',
                          m === 'absent' && 'bg-bad-fill text-bad-text ring-1 ring-inset ring-bad-ring hover:bg-red-100',
                          m === 'unmarked' && 'border border-dashed border-mute-dot bg-white text-mute-text hover:bg-surface',
                          readOnly && 'pointer-events-none cursor-default',
                        )}
                      >
                        {m === 'present' ? (
                          <>
                            <Check className="h-4 w-4" />
                            <span>Present</span>
                          </>
                        ) : m === 'absent' ? (
                          <>
                            <X className="h-4 w-4" />
                            <span>Absent</span>
                          </>
                        ) : (
                          <>
                            <HelpCircle className="h-4 w-4 text-ink-400" />
                            <span>Unmarked</span>
                          </>
                        )}
                      </button>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </Card>
      </main>

      {/* Sticky Bottom Action Tray */}
      <footer className="sticky bottom-0 z-20 border-t border-line bg-white/95 backdrop-blur-md px-4 py-3 shadow-[0_-4px_16px_rgba(0,0,0,0.06)]">
        <div className="max-w-[1240px] mx-auto flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <div className="flex items-center gap-3 text-sm">
            <span className="font-bold text-ink-900">Roster Summary:</span>
            <span className="rounded-md bg-ok-fill px-2 py-0.5 text-xs font-bold text-ok-text">
              {counts.present} Present
            </span>
            <span className="rounded-md bg-bad-fill px-2 py-0.5 text-xs font-bold text-bad-text">
              {counts.absent} Absent
            </span>
            {counts.unmarked > 0 ? (
              <span className="rounded-md bg-warn-fill px-2 py-0.5 text-xs font-bold text-warn-text flex items-center gap-1">
                <AlertTriangle className="h-3 w-3" />
                {counts.unmarked} Unmarked
              </span>
            ) : (
              <span className="rounded-md bg-info-fill px-2 py-0.5 text-xs font-bold text-info-text flex items-center gap-1">
                <CheckCircle2 className="h-3 w-3" />
                100% Accounted
              </span>
            )}
          </div>

          <div className="flex items-center gap-2 justify-end">
            {!readOnly && (
              <>
                <Button
                  variant="secondary"
                  size="md"
                  onClick={() => handleSaveDraft()}
                  disabled={isSavingDraft}
                  className="sm:hidden"
                >
                  <Save className="h-4 w-4" />
                  {isSavingDraft ? 'Saving…' : 'Save Draft'}
                </Button>

                <Button
                  variant="primary"
                  size="md"
                  onClick={() => {
                    if (counts.unmarked > 0) {
                      setConfirmOpen(true);
                    } else {
                      handleFinalSubmit();
                    }
                  }}
                  disabled={isSubmitting}
                  className="font-bold px-6 shadow-sm"
                >
                  <Send className="h-4 w-4" />
                  {isSubmitting ? 'Submitting…' : 'Submit'}
                </Button>
              </>
            )}
          </div>
        </div>
      </footer>

      {/* Submission Confirmation Dialog (Conservative Attendance Invariant) */}
      {confirmOpen && (
        <Dialog
          open={confirmOpen}
          onClose={() => setConfirmOpen(false)}
          title="Submit Attendance with Unmarked Students"
          footer={
            <div className="flex gap-2">
              <Button variant="ghost" onClick={() => setConfirmOpen(false)}>
                Back to Roster
              </Button>
              <Button variant="primary" onClick={handleFinalSubmit} disabled={isSubmitting}>
                {isSubmitting ? 'Submitting…' : 'Confirm & Submit'}
              </Button>
            </div>
          }
        >
          <div className="space-y-3">
            <Banner tone="amber">
              <strong>Incomplete Records Invariant:</strong> You have {counts.unmarked} unmarked student(s).
            </Banner>
            <p className="text-sm text-ink-700 leading-normal">
              Statutory attendance policies state that unrecorded students cannot be defaulted to Present or Absent. Submitting now will mark this lecture as <strong className="font-semibold text-ink-900">Incomplete Records</strong> until all marks are resolved.
            </p>
            <div className="rounded-lg bg-surface-subtle p-3 text-xs text-ink-700 flex justify-around">
              <div>Present: <strong className="text-ok-text">{counts.present}</strong></div>
              <div>Absent: <strong className="text-bad-text">{counts.absent}</strong></div>
              <div>Unmarked: <strong className="text-warn-text">{counts.unmarked}</strong></div>
            </div>
          </div>
        </Dialog>
      )}

      {/* Leave Confirmation Dialog (Matches Unit Tests) */}
      {leaveConfirmOpen && (
        <Dialog
          open={leaveConfirmOpen}
          onClose={() => setLeaveConfirmOpen(false)}
          title="Unsaved Attendance Marks"
          footer={
            <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
              <Button variant="ghost" onClick={() => setLeaveConfirmOpen(false)}>
                Stay & Keep Marking
              </Button>
              <Button
                variant="danger"
                onClick={() => {
                  setHasUnsavedMarks(false);
                  setLeaveConfirmOpen(false);
                  navigate('/faculty');
                }}
              >
                Discard & Leave
              </Button>
              <Button
                variant="primary"
                onClick={() => handleSaveDraft({ andLeave: true })}
                disabled={isSavingDraft}
              >
                {isSavingDraft ? 'Saving…' : 'Save Draft & Leave'}
              </Button>
            </div>
          }
        >
          <div className="space-y-2">
            <Banner tone="amber">
              <strong>Unsaved Changes:</strong> You have uncommitted marks on this attendance roster.
            </Banner>
            <p className="text-sm text-ink-700 leading-normal">
              Would you like to save these marks as a local draft before leaving, or discard them?
            </p>
          </div>
        </Dialog>
      )}
    </div>
  );
}
