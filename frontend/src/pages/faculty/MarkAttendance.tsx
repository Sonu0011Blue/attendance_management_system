import { useEffect, useMemo, useRef, useState } from 'react';
import { useVirtualizer } from '@tanstack/react-virtual';
import { useNavigate, useParams } from 'react-router-dom';
import {
  AlertCircle,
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
  RotateCcw,
  ArrowLeftRight,
  ShieldCheck,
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
  Dialog,
  Empty,
  RecordPill,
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

  const markAllPresent = () => {
    if (readOnly) return;
    setMarks((m) => {
      const next = { ...m };
      roster.forEach((s) => {
        next[s.prn] = 'present';
      });
      return next;
    });
  };

  const invertSelection = () => {
    if (readOnly) return;
    setMarks((m) => {
      const next = { ...m };
      roster.forEach((s) => {
        const cur = next[s.prn] ?? 'unmarked';
        if (cur === 'present') next[s.prn] = 'absent';
        else if (cur === 'absent') next[s.prn] = 'present';
      });
      return next;
    });
  };

  const resetToDefault = () => {
    if (readOnly) return;
    setMarks({ ...(session?.marks ?? {}) });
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
      <div className="min-h-screen bg-surface p-6 font-body-md text-on-surface">
        <Card className="max-w-lg mx-auto p-8 text-center bg-surface-container-lowest border-outline-variant">
          <Empty title="Session Not Found">
            The requested attendance session does not exist or has been removed.
          </Empty>
          <div className="mt-4">
            <ButtonLink to="/faculty" variant="primary" className="bg-primary text-on-primary">
              Return to Today's Lectures
            </ButtonLink>
          </div>
        </Card>
      </div>
    );
  }

  const period = PERIODS[session.period];
  const presentPct = roster.length > 0 ? ((counts.present / roster.length) * 100).toFixed(1) : '0.0';
  const absentPct = roster.length > 0 ? ((counts.absent / roster.length) * 100).toFixed(1) : '0.0';

  return (
    <div className="min-h-screen bg-surface flex flex-col font-body-md text-body-md text-on-surface">
      {/* Top Cockpit App Bar (Stitch Academic Sovereign) */}
      <header className="sticky top-0 z-30 border-b border-outline-variant bg-surface-container-lowest/95 backdrop-blur-md px-4 py-3 shadow-xs">
        <div className="max-w-[1520px] mx-auto flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={handleBackClick}
              aria-label="Back to today"
              className="rounded-lg p-2 text-on-surface-variant hover:bg-surface-container hover:text-on-surface transition-colors shrink-0"
            >
              <ArrowLeft className="h-5 w-5" />
            </button>
            <div className="min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <span className="font-mono text-xs font-bold px-2 py-0.5 rounded bg-primary-container text-on-primary">
                  Slot {session.period + 1}
                </span>
                <span className="font-mono text-xs font-semibold px-2 py-0.5 rounded bg-surface-container text-on-surface border border-outline-variant">
                  {session.subject}
                </span>
                {session.record && <RecordPill state={session.record} />}
                {isDirty && !readOnly && (
                  <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded bg-error-container text-on-error-container font-label-sm text-label-sm font-semibold">
                    <span className="w-1.5 h-1.5 rounded-full bg-error animate-ping" />
                    Draft Unsubmitted
                  </span>
                )}
              </div>
              <div className="text-xs text-on-surface-variant font-medium flex items-center gap-2 mt-0.5 truncate">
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
              <span className="hidden sm:inline-flex items-center gap-1.5 rounded-full bg-surface-container px-2.5 py-1 text-xs font-semibold text-error border border-outline-variant">
                <CloudOff className="h-3.5 w-3.5" />
                Unsynced Draft
              </span>
            )}
            {!readOnly && (
              <Button
                variant="secondary"
                size="sm"
                onClick={() => handleSaveDraft()}
                disabled={isSavingDraft}
                className="hidden sm:inline-flex border-outline-variant bg-surface-container-low hover:bg-surface-container"
              >
                <Save className="h-4 w-4 text-secondary" />
                {isSavingDraft ? 'Saving…' : 'Save Draft'}
              </Button>
            )}
          </div>
        </div>
      </header>

      {/* Main Content Area */}
      <main className="flex-1 max-w-[1520px] w-full mx-auto px-4 py-4 sm:px-6 sm:py-6 flex flex-col gap-space-md">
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

        {/* Session Top Navigation / Metadata Header (Stitch Rapid Attendance Marking) */}
        <div className="relative overflow-hidden rounded-xl bg-surface-container-lowest p-space-lg shadow-sm border border-outline-variant">
          <div className="absolute -right-12 -top-12 w-64 h-64 rounded-full bg-secondary-container/10 blur-3xl pointer-events-none" />
          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-space-md relative z-10">
            <div className="flex flex-col gap-space-xs">
              <div className="flex flex-wrap items-center gap-space-sm">
                <span className="px-2.5 py-1 rounded-md bg-primary-container text-on-primary font-label-sm text-label-sm uppercase tracking-wider font-bold">
                  {session.subject} Slot {session.period + 1}
                </span>
                <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-surface-container text-on-surface font-label-sm text-label-sm font-semibold border border-outline-variant">
                  {CLASSES[session.classKey].label}
                </span>
                <span className="inline-flex items-center gap-1 text-on-surface-variant font-body-sm text-body-sm">
                  <ShieldCheck className="h-3.5 w-3.5 text-secondary" />
                  Real-time Ledger Sync Active
                </span>
              </div>
              <h1 className="font-headline-lg text-headline-lg text-on-surface font-bold tracking-tight">
                {subjectName(session.subject)}
              </h1>
              {/* Metadata Bar */}
              <div className="flex flex-wrap items-center gap-y-2 gap-x-4 pt-1 text-on-surface-variant font-body-md text-body-md">
                <div className="flex items-center gap-1.5">
                  <span className="font-semibold text-on-surface">Class:</span>
                  <span>{CLASSES[session.classKey].label}</span>
                </div>
                <span className="text-outline-variant">•</span>
                <div className="flex items-center gap-1.5">
                  <span className="font-semibold text-on-surface">Hall:</span>
                  <span>{session.room}</span>
                </div>
                <span className="text-outline-variant">•</span>
                <div className="flex items-center gap-1.5">
                  <span className="font-semibold text-on-surface">Scheduled:</span>
                  <span className="text-on-surface font-medium">{period.start} – {period.end} ({fmtDayShort(session.date)})</span>
                </div>
                <span className="text-outline-variant">•</span>
                <div className="flex items-center gap-1.5">
                  <span className="font-semibold text-on-surface">Batch:</span>
                  <span>{session.batch ? `Batch ${session.batch}` : 'All Enrolled Students'}</span>
                </div>
              </div>
            </div>

            {/* Quick Session Indicator Stats */}
            <div className="flex items-center gap-3 shrink-0 self-start lg:self-center">
              <div className="px-4 py-3 rounded-lg bg-surface-container flex flex-col items-center min-w-[100px] border border-outline-variant">
                <span className="font-label-sm text-label-sm text-on-surface-variant uppercase font-semibold">Total Roster</span>
                <span className="font-tabular-metric-lg text-tabular-metric-lg text-on-surface font-bold">{roster.length}</span>
              </div>
              <div className="px-4 py-3 rounded-lg bg-surface-container-low flex flex-col items-center min-w-[100px] border border-outline-variant">
                <span className="font-label-sm text-label-sm text-secondary font-semibold uppercase">Present Ratio</span>
                <span className="font-tabular-metric-lg text-tabular-metric-lg text-secondary font-bold">{presentPct}%</span>
              </div>
            </div>
          </div>
        </div>

        {/* Syllabus Coverage & Curricular Log Card (Topic Covered) */}
        <div className="bg-surface-container-lowest rounded-xl p-space-md shadow-sm border border-outline-variant flex flex-col md:flex-row items-stretch md:items-center gap-space-md">
          <div className="flex items-center gap-2 px-3 py-1.5 rounded-lg bg-secondary-fixed text-on-secondary-fixed shrink-0">
            <span className="font-label-md text-label-md font-bold uppercase tracking-wide">Course Conduction</span>
          </div>
          <div className="relative flex-1">
            <input
              id="session-topic"
              type="text"
              value={topic}
              onChange={(e) => setTopic(e.target.value)}
              disabled={readOnly}
              placeholder="Optional — e.g. SVM kernels and classification algorithms"
              className="w-full pl-4 pr-4 py-2 bg-surface-container-low rounded-lg font-body-md text-body-md text-on-surface placeholder:text-outline border border-outline-variant focus:outline-none focus:bg-surface-container-lowest focus:ring-2 focus:ring-secondary/30 transition-all"
            />
          </div>
          <div className="flex items-center gap-2 text-on-surface-variant font-label-md text-label-md shrink-0">
            <CheckCircle2 className="h-4 w-4 text-secondary" />
            <span>Statutory Ledger Entry</span>
          </div>
        </div>

        {/* High-Velocity Attendance Command Bar (Bulk Actions & Filters) */}
        <div className="bg-surface-container-lowest rounded-xl p-space-md shadow-sm border border-outline-variant flex flex-col gap-space-md">
          {/* Row 1: Bulk Actions & Summary Counters */}
          <div className="flex flex-wrap items-center justify-between gap-space-md">
            {/* Rapid Bulk Action Buttons */}
            <div className="flex items-center flex-wrap gap-2">
              <button
                type="button"
                onClick={markAllPresent}
                disabled={readOnly}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-primary-container text-on-primary hover:bg-primary transition-all shadow-sm font-label-md text-label-md font-bold disabled:opacity-50"
              >
                <CheckCircle2 className="h-4 w-4 text-secondary-container" />
                <span>Mark All Present</span>
              </button>

              <button
                type="button"
                onClick={invertSelection}
                disabled={readOnly}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-surface-container text-on-surface hover:bg-surface-container-high transition-colors font-label-md text-label-md font-semibold border border-outline-variant disabled:opacity-50"
              >
                <ArrowLeftRight className="h-4 w-4 text-on-surface-variant" />
                <span>Invert Selection</span>
              </button>

              <button
                type="button"
                onClick={resetToDefault}
                disabled={readOnly}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-surface-container text-on-surface hover:bg-surface-container-high transition-colors font-label-md text-label-md font-semibold border border-outline-variant disabled:opacity-50"
              >
                <RotateCcw className="h-4 w-4 text-on-surface-variant" />
                <span>Reset to Default</span>
              </button>

              {counts.unmarked > 0 && (
                <button
                  type="button"
                  onClick={markRemaining}
                  disabled={readOnly}
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-surface-container text-on-surface hover:bg-surface-container-high transition-colors font-label-md text-label-md font-semibold border border-outline-variant disabled:opacity-50"
                >
                  <CheckCircle2 className="h-4 w-4 text-secondary" />
                  <span>Mark the {counts.unmarked} unmarked as present</span>
                </button>
              )}

              {/* Mode Selector */}
              <div className="flex items-center bg-surface-container-low p-1 rounded-lg border border-outline-variant ml-2">
                <label className={cn('px-2.5 py-1 rounded text-xs font-semibold cursor-pointer select-none transition-all', mode === 'mode1' ? 'bg-primary-container text-on-primary' : 'text-on-surface-variant')}>
                  <input
                    type="radio"
                    name="markMode"
                    value="mode1"
                    checked={mode === 'mode1'}
                    onChange={() => setMode('mode1')}
                    disabled={readOnly}
                    className="sr-only"
                    aria-label="Mode 1: All Present"
                  />
                  Mode 1 (All Present)
                </label>
                <label className={cn('px-2.5 py-1 rounded text-xs font-semibold cursor-pointer select-none transition-all', mode === 'mode2' ? 'bg-primary-container text-on-primary' : 'text-on-surface-variant')}>
                  <input
                    type="radio"
                    name="markMode"
                    value="mode2"
                    checked={mode === 'mode2'}
                    onChange={() => setMode('mode2')}
                    disabled={readOnly}
                    className="sr-only"
                    aria-label="Mode 2: All Absent"
                  />
                  Mode 2 (All Absent)
                </label>
              </div>
            </div>

            {/* Real-time Summary Badges */}
            <div className="flex items-center flex-wrap gap-2">
              <div className="flex items-center gap-2 px-3 py-1.5 rounded-lg bg-surface-container-low border border-outline-variant">
                <span className="font-label-sm text-label-sm text-on-surface-variant uppercase font-medium">Enrolled</span>
                <span className="font-tabular-data-md text-tabular-data-md text-on-surface font-bold">{roster.length}</span>
              </div>
              <div className="flex items-center gap-2 px-3 py-1.5 rounded-lg bg-secondary-fixed text-on-secondary-fixed">
                <span className="w-2 h-2 rounded-full bg-secondary" />
                <span className="font-label-sm text-label-sm font-semibold uppercase">Present</span>
                <span className="font-tabular-data-md text-tabular-data-md font-bold">{counts.present}</span>
                <span className="font-body-sm text-body-sm font-medium opacity-80">({presentPct}%)</span>
              </div>
              <div className="flex items-center gap-2 px-3 py-1.5 rounded-lg bg-error-container text-on-error-container">
                <span className="w-2 h-2 rounded-full bg-error" />
                <span className="font-label-sm text-label-sm font-semibold uppercase">Absent</span>
                <span className="font-tabular-data-md text-tabular-data-md font-bold">{counts.absent}</span>
                <span className="font-body-sm text-body-sm font-medium opacity-80">({absentPct}%)</span>
              </div>
              {counts.unmarked > 0 && (
                <div className="flex items-center gap-2 px-3 py-1.5 rounded-lg bg-surface-container-high text-on-surface border border-outline-variant">
                  <span className="w-2 h-2 rounded-full bg-outline" />
                  <span className="font-label-sm text-label-sm font-semibold uppercase">Unmarked</span>
                  <span className="font-tabular-data-md text-tabular-data-md font-bold text-error">{counts.unmarked}</span>
                </div>
              )}
            </div>
          </div>

          {/* Row 2: Search & Filter Tabs */}
          <div className="flex flex-col md:flex-row items-center justify-between gap-space-sm pt-2 border-t border-outline-variant">
            {/* Search Input */}
            <div className="relative w-full md:w-96">
              <input
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Filter by Roll, PRN, or Student Name..."
                className="w-full h-10 pl-4 pr-4 bg-surface-container-low rounded-lg font-body-md text-body-md text-on-surface placeholder:text-outline border border-outline-variant focus:outline-none focus:bg-surface-container-lowest focus:ring-2 focus:ring-secondary/30 transition-all"
              />
            </div>

            {/* Segmented Filter Chips */}
            <div className="flex items-center gap-2 w-full md:w-auto overflow-x-auto pb-1 md:pb-0">
              <button
                type="button"
                onClick={() => setFilter('all')}
                className={cn(
                  'px-3 py-1.5 rounded-lg font-label-md text-label-md font-semibold shrink-0 transition-colors',
                  filter === 'all'
                    ? 'bg-primary-container text-on-primary'
                    : 'bg-surface-container-low text-on-surface-variant hover:text-on-surface border border-outline-variant',
                )}
              >
                All Students ({roster.length})
              </button>
              <button
                type="button"
                onClick={() => setFilter('present')}
                className={cn(
                  'px-3 py-1.5 rounded-lg font-label-md text-label-md font-semibold shrink-0 transition-colors',
                  filter === 'present'
                    ? 'bg-primary-container text-on-primary'
                    : 'bg-surface-container-low text-on-surface-variant hover:text-on-surface border border-outline-variant',
                )}
              >
                Present ({counts.present})
              </button>
              <button
                type="button"
                onClick={() => setFilter('absent')}
                className={cn(
                  'px-3 py-1.5 rounded-lg font-label-md text-label-md font-semibold shrink-0 transition-colors',
                  filter === 'absent'
                    ? 'bg-primary-container text-on-primary'
                    : 'bg-surface-container-low text-on-surface-variant hover:text-on-surface border border-outline-variant',
                )}
              >
                Absent ({counts.absent})
              </button>
              <button
                type="button"
                onClick={() => setFilter('unmarked')}
                className={cn(
                  'px-3 py-1.5 rounded-lg font-label-md text-label-md font-semibold shrink-0 transition-colors',
                  filter === 'unmarked'
                    ? 'bg-primary-container text-on-primary'
                    : 'bg-surface-container-low text-on-surface-variant hover:text-on-surface border border-outline-variant',
                )}
              >
                Unmarked ({counts.unmarked})
              </button>
            </div>
          </div>
        </div>

        {/* Student Roster Card with Virtualized List */}
        <div className="bg-surface-container-lowest rounded-xl border border-outline-variant shadow-sm overflow-hidden flex flex-col min-h-[380px]">
          <div className="border-b border-outline-variant bg-surface-container-low px-4 py-3 flex items-center justify-between text-xs font-bold uppercase tracking-wider text-outline">
            <span>Student Roster ({filteredRoster.length} listed)</span>
            <span>Tap student to toggle mark</span>
          </div>

          <div
            ref={rosterContainerRef}
            role="list"
            className="flex-1 overflow-y-auto divide-y divide-outline-variant"
            style={{ maxHeight: 'calc(100vh - 420px)', minHeight: '340px' }}
          >
            {filteredRoster.length === 0 ? (
              <div className="py-16 text-center text-on-surface-variant text-sm">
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
                      className={cn(
                        'px-4 py-2 flex items-center justify-between gap-3 hover:bg-surface-container-low/60 transition-colors',
                        m === 'absent' && 'bg-error-container/10',
                      )}
                    >
                      <div className="min-w-0 flex items-center gap-3">
                        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-surface-container font-mono text-xs font-bold text-on-surface border border-outline-variant">
                          {s.rollNumber || prn4(s.prn)}
                        </span>
                        <div className="min-w-0">
                          <div className="text-sm font-bold text-on-surface truncate">
                            {s.name}
                          </div>
                          <div className="text-xs text-on-surface-variant font-mono">
                            PRN: <span className="font-semibold text-on-surface">••••{prn4(s.prn)}</span>
                            {s.classKey && <span className="ml-2 font-sans text-outline">{CLASSES[s.classKey]?.short}</span>}
                          </div>
                        </div>
                      </div>

                      {/* Unified Responsive Attendance Action Control */}
                      <button
                        type="button"
                        onClick={() => tap(s.prn)}
                        disabled={readOnly}
                        aria-label={`Mark ${s.name}: currently ${m}`}
                        className={cn(
                          'inline-flex items-center gap-2 px-3 py-1.5 rounded-lg font-label-md text-label-md font-bold transition-all shadow-xs select-none min-h-[36px]',
                          m === 'present' && 'bg-secondary-fixed text-on-secondary-fixed ring-1 ring-inset ring-secondary/40 shadow-sm',
                          m === 'absent' && 'bg-error text-on-error ring-1 ring-inset ring-error-container shadow-sm',
                          m === 'unmarked' && 'border border-dashed border-outline-variant bg-surface-container-low text-on-surface-variant hover:bg-surface-container hover:text-on-surface',
                        )}
                      >
                        {m === 'present' ? (
                          <>
                            <Check className="h-4 w-4 text-secondary shrink-0" />
                            <span>Present</span>
                          </>
                        ) : m === 'absent' ? (
                          <>
                            <X className="h-4 w-4 text-on-error shrink-0" />
                            <span>Absent</span>
                          </>
                        ) : (
                          <>
                            <HelpCircle className="h-4 w-4 text-outline shrink-0" />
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
        </div>
      </main>

      {/* Sticky Bottom Action Dock / Compliance Submission Bar (Stitch Academic Sovereign) */}
      <footer className="sticky bottom-0 z-40 border-t border-outline-variant bg-surface-container-lowest/95 backdrop-blur-md px-margin-desktop py-3 shadow-lg">
        <div className="max-w-[1520px] mx-auto flex flex-col md:flex-row items-center justify-between gap-space-md">
          {/* Ledger Status Context */}
          <div className="flex items-center gap-space-md">
            <div className="flex items-center gap-2.5">
              <div className="w-8 h-8 rounded-full bg-secondary-fixed text-on-secondary-fixed flex items-center justify-center font-bold">
                <CheckCircle2 className="h-4 w-4 text-secondary" />
              </div>
              <div className="flex flex-col">
                <span className="font-label-md text-label-md font-bold text-on-surface">
                  Total Marked: {counts.present + counts.absent} of {roster.length} students ({roster.length > 0 ? (((counts.present + counts.absent) / roster.length) * 100).toFixed(0) : 0}% Accounted)
                </span>
                <div className="flex items-center gap-2 text-on-surface-variant font-body-sm text-body-sm">
                  <span>Present: <strong className="text-secondary">{counts.present}</strong></span>
                  <span>•</span>
                  <span>Absent: <strong className="text-error">{counts.absent}</strong></span>
                  {counts.unmarked > 0 && (
                    <>
                      <span>•</span>
                      <span>Unmarked: <strong className="text-outline">{counts.unmarked}</strong></span>
                    </>
                  )}
                </div>
              </div>
            </div>
          </div>

          {/* Primary Action Controls */}
          <div className="flex items-center gap-space-sm w-full md:w-auto justify-end">
            {!readOnly && (
              <>
                <button
                  type="button"
                  onClick={() => handleSaveDraft()}
                  disabled={isSavingDraft}
                  className="px-4 py-2 rounded-lg bg-surface-container text-on-surface hover:bg-surface-container-high font-label-md text-label-md font-semibold flex items-center gap-1.5 transition-colors border border-outline-variant"
                >
                  <Save className="h-4 w-4 text-secondary" />
                  <span>{isSavingDraft ? 'Saving…' : 'Save Draft'}</span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    if (counts.unmarked > 0) {
                      setConfirmOpen(true);
                    } else {
                      handleFinalSubmit();
                    }
                  }}
                  disabled={isSubmitting}
                  aria-label="Submit"
                  className="px-5 py-2.5 rounded-lg bg-primary-container text-on-primary hover:bg-primary active:scale-95 font-label-md text-label-md font-bold flex items-center gap-2 transition-all shadow-md"
                >
                  <Send className="h-4 w-4 text-secondary-container" />
                  <span>{isSubmitting ? 'Submitting to Dean…' : 'Submit'}</span>
                </button>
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
                {isSubmitting ? 'Submitting…' : 'Submit anyway'}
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
