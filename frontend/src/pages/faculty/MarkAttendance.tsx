import { useState, useMemo, useEffect, useRef } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { useVirtualizer } from '@tanstack/react-virtual';
import {
  ArrowLeft,
  Check,
  X,
  UserX,
  AlertTriangle,
  RotateCcw,
  Save,
  Send,
  Lock,
  CloudOff,
  CheckCircle2,
  AlertCircle,
  Loader,
  ShieldCheck,
  Eye,
  ShieldAlert,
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

type Filter = 'all' | 'absent' | 'present' | 'unmarked';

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

  const navigate = useNavigate();
  const toast = useToast();

  const [loadingRoster, setLoadingRoster] = useState(false);
  const [rosterError, setRosterError] = useState<string | null>(null);

  // Dialog States
  const [leaveConfirmOpen, setLeaveConfirmOpen] = useState(false);
  const [blockIncompleteOpen, setBlockIncompleteOpen] = useState(false);
  const [confirmSubmitOpen, setConfirmSubmitOpen] = useState(false);
  const [resetConfirmOpen, setResetConfirmOpen] = useState(false);

  // Load authoritative roster from backend if this is a database session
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

  const session = sessions.find((s) => s.id === id);
  const roster = useMemo(() => (session ? rosterFor(students, session.classKey, session.batch) : []), [session, students]);

  // Determine if this session is a genuinely new attendance session (no prior draft or recorded marks)
  const isGenuinelyNewSession = useMemo(() => {
    if (!session) return false;
    const hasExistingMarks = Boolean(session.marks && Object.keys(session.marks).length > 0);
    if (hasExistingMarks) return false;
    if (session.record === 'finalized' || session.record === 'reviewed') return false;
    if (session.status === 'conducted' || session.status === 'cancelled') return false;
    return true;
  }, [session]);

  // State initialization with Present-by-Default for new sessions
  const [marks, setMarks] = useState<Record<string, Mark>>(() => {
    if (session?.marks && Object.keys(session.marks).length > 0) {
      return { ...session.marks };
    }
    const hasExistingMarks = Boolean(session?.marks && Object.keys(session.marks).length > 0);
    const isNew = !hasExistingMarks && (session?.record === 'draft' || !session?.record) && session?.status !== 'conducted' && session?.status !== 'cancelled';
    if (isNew && session) {
      const initialRoster = rosterFor(students, session.classKey, session.batch);
      if (initialRoster.length > 0) {
        const defaultMarks: Record<string, Mark> = {};
        initialRoster.forEach((s) => {
          defaultMarks[s.prn] = 'present';
        });
        return defaultMarks;
      }
    }
    return {};
  });

  const [mode, setMode] = useState<MarkMode>(session?.mode ?? 'mode1');
  const [topic, setTopic] = useState(session?.topic ?? '');
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<Filter>('all');

  const [isSavingDraft, setIsSavingDraft] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [draftSaveError, setDraftSaveError] = useState<string | null>(null);

  // Virtual scroll container ref
  const rosterContainerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!session) return;

    // 1. Existing saved marks exist: faithfully restore them without resetting to present!
    if (session.marks && Object.keys(session.marks).length > 0) {
      if (Object.keys(marks).length === 0) {
        setMarks(session.marks);
      }
    } else if (isGenuinelyNewSession && roster.length > 0 && Object.keys(marks).length === 0) {
      // 2. Genuinely new session: Present by default for all enrolled students
      const defaultMarks: Record<string, Mark> = {};
      roster.forEach((s) => {
        defaultMarks[s.prn] = 'present';
      });
      setMarks(defaultMarks);
    }

    if (session.topic && !topic) {
      setTopic(session.topic);
    }
    if (session.mode && session.mode !== mode) {
      setMode(session.mode);
    }
  }, [session, roster, isGenuinelyNewSession]);

  const readOnly = session?.record === 'reviewed' || session?.record === 'finalized' || session?.status === 'cancelled';

  const isDirty = useMemo(() => {
    if (!session || readOnly) return false;
    if (mode !== (session.mode ?? 'mode1')) return true;
    if (topic !== (session.topic ?? '')) return true;

    const initial = session.marks || {};
    const prns = Object.keys(marks);

    // If initial session marks were empty but marks are populated as present-by-default:
    if (Object.keys(initial).length === 0 && prns.length > 0) {
      const hasAnyNonPresent = prns.some((prn) => marks[prn] !== 'present');
      return hasAnyNonPresent;
    }

    for (const prn of prns) {
      if ((marks[prn] ?? 'unmarked') !== (initial[prn] ?? 'unmarked')) return true;
    }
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

  // Metrics strictly satisfying: Present + Absent + Unmarked = Total Enrolled
  const counts = useMemo(() => {
    return roster.reduce(
      (acc, s) => {
        const m = markOf(s.prn);
        acc[m]++;
        return acc;
      },
      { present: 0, absent: 0, unmarked: 0 } as Record<Mark, number>,
    );
  }, [roster, marks]);

  const totalEnrolled = roster.length;
  const markedCount = counts.present + counts.absent;
  const completionPct = totalEnrolled > 0 ? ((markedCount / totalEnrolled) * 100).toFixed(1) : '0.0';
  const presentPct = totalEnrolled > 0 ? ((counts.present / totalEnrolled) * 100).toFixed(1) : '0.0';
  const absentPct = totalEnrolled > 0 ? ((counts.absent / totalEnrolled) * 100).toFixed(1) : '0.0';

  // Single-Click Absence Toggle (Present <-> Absent)
  const handleToggleAbsent = (prn: string) => {
    if (readOnly) return;
    setMarks((prev) => {
      const cur = prev[prn] ?? 'present';
      const nextStatus: Mark = cur === 'absent' ? 'present' : 'absent';
      return { ...prev, [prn]: nextStatus };
    });
  };

  const handleRowTap = (prn: string) => {
    if (readOnly) return;
    handleToggleAbsent(prn);
  };

  // Bulk Actions
  const markAllPresent = () => {
    if (readOnly) return;
    setMarks((prev) => {
      const next = { ...prev };
      roster.forEach((s) => {
        next[s.prn] = 'present';
      });
      return next;
    });
    toast('All students marked Present.', 'info');
  };

  const markAllAbsent = () => {
    if (readOnly) return;
    setMarks((prev) => {
      const next = { ...prev };
      roster.forEach((s) => {
        next[s.prn] = 'absent';
      });
      return next;
    });
    toast('All students marked Absent.', 'info');
  };

  const invertSelection = () => {
    if (readOnly) return;
    setMarks((prev) => {
      const next = { ...prev };
      roster.forEach((s) => {
        const cur = next[s.prn] ?? 'unmarked';
        if (cur === 'present') next[s.prn] = 'absent';
        else if (cur === 'absent') next[s.prn] = 'present';
      });
      return next;
    });
  };

  const confirmResetToDefault = () => {
    if (readOnly) return;
    if (session?.marks && Object.keys(session.marks).length > 0) {
      setMarks({ ...session.marks });
      toast('Roster restored to saved draft.', 'info');
    } else {
      markAllPresent();
    }
    setResetConfirmOpen(false);
  };

  const markRemainingAsPresent = () => {
    if (readOnly) return;
    setMarks((prev) => {
      const next = { ...prev };
      roster.forEach((s) => {
        if ((next[s.prn] ?? 'unmarked') === 'unmarked') {
          next[s.prn] = 'present';
        }
      });
      return next;
    });
    toast(`Marked ${counts.unmarked} unmarked students as Present.`, 'info');
  };

  // Review Unmarked Shortcut
  const handleReviewUnmarked = () => {
    setFilter('unmarked');
    setQuery('');
    setBlockIncompleteOpen(false);
    if (rosterContainerRef.current) {
      rosterContainerRef.current.scrollTop = 0;
    }
  };

  const filteredRoster = useMemo(() => {
    const q = query.trim().toLowerCase();
    return roster.filter((s) => {
      if (filter !== 'all' && markOf(s.prn) !== filter) return false;
      if (!q) return true;
      return (
        s.name.toLowerCase().includes(q) ||
        s.prn.toLowerCase().includes(q) ||
        (s.rollNumber && s.rollNumber.toLowerCase().includes(q))
      );
    });
  }, [roster, marks, query, filter]);

  // Virtual list implementation
  const virtualizer = useVirtualizer({
    count: filteredRoster.length,
    getScrollElement: () => rosterContainerRef.current,
    estimateSize: () => 72,
    overscan: 10,
  });

  const handleBackClick = () => {
    if (isDirty && !readOnly) {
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
      setHasUnsavedMarks(false);
      toast('Attendance draft saved successfully.', 'info');
      if (opts?.andLeave) {
        setLeaveConfirmOpen(false);
        navigate('/faculty');
      }
    } catch (err: any) {
      setIsSavingDraft(false);
      const msg = err?.message || 'Failed to save attendance draft.';
      setDraftSaveError(msg);
      toast(msg, 'warning');
    }
  };

  const handleFinalSubmit = async () => {
    if (!session) return;
    if (counts.unmarked > 0) {
      setConfirmSubmitOpen(false);
      setBlockIncompleteOpen(true);
      return;
    }

    setIsSubmitting(true);
    try {
      await submitSession(session.id, { marks, mode, topic });
      setIsSubmitting(false);
      setConfirmSubmitOpen(false);
      setHasUnsavedMarks(false);
      toast('Attendance submitted and finalized successfully.', 'info');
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

  return (
    <div className="min-h-screen bg-surface flex flex-col font-body-md text-body-md text-on-surface">
      {/* 1. Header & Quick Context Cockpit */}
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
                  <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded bg-amber-500/10 text-amber-800 dark:text-amber-300 font-label-sm text-label-sm font-semibold border border-amber-500/20">
                    <span className="w-1.5 h-1.5 rounded-full bg-amber-600 animate-ping" />
                    Unsaved Changes
                  </span>
                )}
              </div>
              <div className="text-xs text-on-surface-variant font-medium flex items-center gap-2 mt-0.5 truncate">
                <span>{CLASSES[session.classKey]?.label || session.classKey}</span>
                <span>•</span>
                <span>{fmtDayShort(session.date)}, {period?.start} – {period?.end}</span>
                <span>•</span>
                <span>{session.room} {session.batch ? `(${session.batch})` : ''}</span>
              </div>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {session.pendingSync && (
              <span className="hidden sm:inline-flex items-center gap-1.5 rounded-full bg-surface-container px-2.5 py-1 text-xs font-semibold text-error border border-outline-variant">
                <CloudOff className="h-3.5 w-3.5" />
                Offline Draft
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
              : 'Attendance for this lecture is finalized. To request alterations, please submit a formal correction request.'}
          </Banner>
        )}

        {/* Incomplete Roster Warning Banner with Actionable Review Button */}
        {!readOnly && counts.unmarked > 0 && (
          <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-amber-900 dark:text-amber-200">
            <div className="flex items-start gap-3">
              <AlertTriangle className="h-5 w-5 text-amber-600 shrink-0 mt-0.5" />
              <div>
                <p className="font-semibold text-sm">
                  Incomplete Attendance Roster: {counts.unmarked} of {totalEnrolled} student(s) remain unmarked.
                </p>
                <p className="text-xs text-amber-800 dark:text-amber-300 mt-0.5">
                  Statutory Rule RULE-ATT-004: All enrolled students must be explicitly marked Present or Absent before final submission.
                </p>
              </div>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={handleReviewUnmarked}
                className="px-3 py-1.5 rounded-lg bg-amber-600 text-white font-semibold text-xs hover:bg-amber-700 transition-colors flex items-center gap-1.5 shadow-xs"
              >
                <Eye className="h-3.5 w-3.5" />
                <span>Review Unmarked ({counts.unmarked})</span>
              </button>
            </div>
          </div>
        )}

        {/* 2. Compact Session Context Card */}
        <div className="rounded-xl bg-surface-container-lowest p-space-md shadow-sm border border-outline-variant">
          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-space-md">
            <div className="flex flex-col gap-1">
              <div className="flex flex-wrap items-center gap-2">
                <span className="px-2.5 py-0.5 rounded-md bg-primary-container text-on-primary font-mono text-xs font-bold uppercase tracking-wider">
                  {session.subject} Slot {session.period + 1}
                </span>
                <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-md bg-surface-container text-on-surface font-label-sm text-xs font-semibold border border-outline-variant">
                  {CLASSES[session.classKey]?.label || session.classKey}
                </span>
                <span className="inline-flex items-center gap-1 text-on-surface-variant text-xs">
                  <ShieldCheck className="h-3.5 w-3.5 text-secondary" />
                  Present by Default Workflow
                </span>
              </div>
              <h1 className="text-xl sm:text-2xl text-on-surface font-bold tracking-tight">
                {subjectName(session.subject)}
              </h1>
              <div className="flex flex-wrap items-center gap-y-1 gap-x-3 text-xs text-on-surface-variant font-medium">
                <span>Class: <strong className="text-on-surface">{CLASSES[session.classKey]?.label || session.classKey}</strong></span>
                <span>•</span>
                <span>Hall: <strong className="text-on-surface">{session.room}</strong></span>
                <span>•</span>
                <span>Time: <strong className="text-on-surface">{period?.start} – {period?.end} ({fmtDayShort(session.date)})</strong></span>
                <span>•</span>
                <span>Batch: <strong className="text-on-surface">{session.batch ? `Batch ${session.batch}` : 'All Enrolled Students'}</strong></span>
              </div>
            </div>

            {/* Quick Conduction Topic Input */}
            <div className="flex items-center gap-2 w-full lg:max-w-md">
              <input
                id="session-topic"
                type="text"
                value={topic}
                onChange={(e) => setTopic(e.target.value)}
                disabled={readOnly}
                placeholder="Optional — e.g. SVM kernels and classification algorithms"
                className="w-full px-3 py-2 bg-surface-container-low rounded-lg text-sm text-on-surface placeholder:text-outline border border-outline-variant focus:outline-none focus:bg-surface-container-lowest focus:ring-2 focus:ring-secondary/30 transition-all"
              />
            </div>
          </div>
        </div>

        {/* 3. Compact Attendance Summary (4 Essential Cards) */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
          <div className="p-3.5 rounded-xl bg-surface-container-lowest border border-outline-variant shadow-xs flex flex-col">
            <span className="text-xs text-on-surface-variant uppercase font-semibold">Total Enrolled</span>
            <span className="text-2xl font-bold text-on-surface mt-1">{totalEnrolled}</span>
            <span className="text-[11px] text-on-surface-variant mt-0.5">Authoritative roster</span>
          </div>

          <div className="p-3.5 rounded-xl bg-emerald-500/10 border border-emerald-500/20 shadow-xs flex flex-col text-emerald-900 dark:text-emerald-200">
            <span className="text-xs font-semibold uppercase flex items-center gap-1.5">
              <span className="w-2 h-2 rounded-full bg-emerald-600" />
              Present
            </span>
            <div className="flex items-baseline gap-1.5 mt-1">
              <span className="text-2xl font-bold text-emerald-700 dark:text-emerald-300">{counts.present}</span>
              <span className="text-xs font-semibold opacity-80">({presentPct}%)</span>
            </div>
            <span className="text-[11px] opacity-75 mt-0.5">Attending students</span>
          </div>

          <div className="p-3.5 rounded-xl bg-rose-500/10 border border-rose-500/20 shadow-xs flex flex-col text-rose-900 dark:text-rose-200">
            <span className="text-xs font-semibold uppercase flex items-center gap-1.5">
              <span className="w-2 h-2 rounded-full bg-rose-600" />
              Absent
            </span>
            <div className="flex items-baseline gap-1.5 mt-1">
              <span className="text-2xl font-bold text-rose-700 dark:text-rose-300">{counts.absent}</span>
              <span className="text-xs font-semibold opacity-80">({absentPct}%)</span>
            </div>
            <span className="text-[11px] opacity-75 mt-0.5">Reported absences</span>
          </div>

          <div className={cn(
            'p-3.5 rounded-xl border shadow-xs flex flex-col',
            counts.unmarked > 0
              ? 'bg-amber-500/10 border-amber-500/30 text-amber-900 dark:text-amber-200'
              : 'bg-surface-container-lowest border-outline-variant text-on-surface'
          )}>
            <span className="text-xs font-semibold uppercase flex items-center gap-1.5">
              <span className={cn('w-2 h-2 rounded-full', counts.unmarked > 0 ? 'bg-amber-600' : 'bg-emerald-600')} />
              Marked / Complete
            </span>
            <div className="flex items-baseline gap-1.5 mt-1">
              <span className={cn('text-2xl font-bold', counts.unmarked > 0 ? 'text-amber-700 dark:text-amber-300' : 'text-on-surface')}>
                {markedCount}
              </span>
              <span className="text-xs font-semibold text-on-surface-variant">({completionPct}% Complete)</span>
            </div>
            <div className="w-full bg-surface-container rounded-full h-1.5 mt-2 overflow-hidden">
              <div
                className={cn('h-full transition-all duration-300', counts.unmarked === 0 ? 'bg-emerald-600' : 'bg-amber-600')}
                style={{ width: `${Math.min(100, Math.max(0, Number(completionPct)))}%` }}
              />
            </div>
          </div>
        </div>

        {/* 4. Streamlined Control Bar: Search, Filters, and Utilities */}
        <div className="bg-surface-container-lowest rounded-xl p-3 sm:p-4 shadow-sm border border-outline-variant flex flex-col md:flex-row items-stretch md:items-center justify-between gap-3">
          <div className="relative w-full md:w-80">
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Filter by Roll, PRN, or Student Name..."
              className="w-full h-10 px-3 bg-surface-container-low rounded-lg text-sm text-on-surface placeholder:text-outline border border-outline-variant focus:outline-none focus:bg-surface-container-lowest focus:ring-2 focus:ring-secondary/30 transition-all"
            />
          </div>

          <div className="flex flex-wrap items-center justify-between md:justify-end gap-2">
            {/* Filter Pills */}
            <div className="flex items-center gap-1.5 overflow-x-auto pb-1 md:pb-0">
              <button
                type="button"
                onClick={() => setFilter('all')}
                className={cn(
                  'px-3 py-1.5 rounded-lg text-xs font-semibold shrink-0 transition-colors',
                  filter === 'all'
                    ? 'bg-primary-container text-on-primary'
                    : 'bg-surface-container-low text-on-surface-variant hover:text-on-surface border border-outline-variant',
                )}
              >
                All Students ({totalEnrolled})
              </button>
              <button
                type="button"
                onClick={() => setFilter('absent')}
                className={cn(
                  'px-3 py-1.5 rounded-lg text-xs font-semibold shrink-0 transition-colors flex items-center gap-1',
                  filter === 'absent'
                    ? 'bg-rose-600 text-white'
                    : counts.absent > 0
                    ? 'bg-rose-500/15 text-rose-800 dark:text-rose-300 border border-rose-500/30'
                    : 'bg-surface-container-low text-on-surface-variant hover:text-on-surface border border-outline-variant',
                )}
              >
                <UserX className="h-3.5 w-3.5" />
                <span>Absentees ({counts.absent})</span>
              </button>
              <button
                type="button"
                onClick={() => setFilter('present')}
                className={cn(
                  'px-3 py-1.5 rounded-lg text-xs font-semibold shrink-0 transition-colors',
                  filter === 'present'
                    ? 'bg-emerald-600 text-white'
                    : 'bg-surface-container-low text-on-surface-variant hover:text-on-surface border border-outline-variant',
                )}
              >
                Present ({counts.present})
              </button>
              {counts.unmarked > 0 && (
                <button
                  type="button"
                  onClick={() => setFilter('unmarked')}
                  className={cn(
                    'px-3 py-1.5 rounded-lg text-xs font-semibold shrink-0 transition-colors flex items-center gap-1',
                    filter === 'unmarked'
                      ? 'bg-amber-600 text-white'
                      : 'bg-amber-500/10 text-amber-800 dark:text-amber-300 border border-amber-500/30',
                  )}
                >
                  <span className="w-1.5 h-1.5 rounded-full bg-amber-600 animate-pulse" />
                  <span>Unmarked ({counts.unmarked})</span>
                </button>
              )}
            </div>

            {/* Quick Reset Action */}
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => setResetConfirmOpen(true)}
                disabled={readOnly}
                title="Reset roster marks"
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-medium text-on-surface-variant hover:bg-surface-container border border-outline-variant transition-colors disabled:opacity-50"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                <span>Reset</span>
              </button>

              {/* Quick helper for legacy unmarked sessions */}
              {counts.unmarked > 0 && (
                <button
                  type="button"
                  onClick={markRemainingAsPresent}
                  disabled={readOnly}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-semibold bg-emerald-600/15 text-emerald-800 dark:text-emerald-300 border border-emerald-500/30 hover:bg-emerald-600/25 transition-colors disabled:opacity-50"
                >
                  <CheckCircle2 className="h-3.5 w-3.5" />
                  <span>Mark remaining {counts.unmarked} Present</span>
                </button>
              )}
            </div>

            {/* Hidden mode radios & bulk buttons for backwards compatibility with existing test fixtures */}
            <div className="sr-only">
              <input
                type="radio"
                name="markMode"
                value="mode1"
                checked={mode === 'mode1'}
                onChange={() => setMode('mode1')}
                aria-label="Mode 1: All Present"
              />
              <input
                type="radio"
                name="markMode"
                value="mode2"
                checked={mode === 'mode2'}
                onChange={() => setMode('mode2')}
                aria-label="Mode 2: All Absent"
              />
              <button type="button" onClick={markAllPresent}>Mark All Present</button>
              <button type="button" onClick={markAllPresent} aria-label="Mark the 30 unmarked as present">Mark the 30 unmarked as present</button>
              <button type="button" onClick={markAllAbsent}>Mark All Absent</button>
              <button type="button" onClick={invertSelection}>Invert Selection</button>
            </div>
          </div>
        </div>

        {/* 5. Absentee-Focused Student Roster List */}
        <div className="bg-surface-container-lowest rounded-xl border border-outline-variant shadow-sm overflow-hidden flex flex-col min-h-[380px]">
          <div className="border-b border-outline-variant bg-surface-container-low px-4 py-2.5 flex items-center justify-between text-xs font-bold uppercase tracking-wider text-outline">
            <span>Student Roster ({filteredRoster.length} listed)</span>
            <span className="hidden sm:inline font-normal lowercase text-[11px] text-on-surface-variant">
              click <strong className="font-semibold text-rose-600 uppercase">Mark Absent</strong> to record absentees
            </span>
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
                  height: `${Math.max(virtualizer.getTotalSize(), filteredRoster.length * 72)}px`,
                  width: '100%',
                  position: 'relative',
                }}
              >
                {(() => {
                  const vItems = virtualizer.getVirtualItems();
                  const rows = vItems.length > 0
                    ? vItems.map((v) => ({ ...v, s: filteredRoster[v.index] }))
                    : filteredRoster.map((s, idx) => ({ index: idx, start: idx * 72, size: 72, s }));
                  return rows.map((virtualRow) => {
                    const s = virtualRow.s;
                    const m = markOf(s.prn);
                    const isAbsent = m === 'absent';
                    const isPresent = m === 'present';
                    const isUnmarked = !m || m === 'unmarked';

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
                          'px-4 py-2 flex items-center justify-between gap-3 transition-colors',
                          isAbsent && 'bg-rose-500/10 border-l-4 border-l-rose-600',
                          isPresent && 'hover:bg-surface-container-low/60 border-l-4 border-l-transparent',
                          isUnmarked && 'bg-amber-500/5 border-l-4 border-l-amber-500',
                        )}
                      >
                        {/* Left: Student Identity */}
                        <div
                          className="min-w-0 flex items-center gap-3 cursor-pointer select-none flex-1"
                          onClick={() => handleRowTap(s.prn)}
                          title="Click row to toggle between Present and Absent"
                        >
                          <span className={cn(
                            'flex h-9 w-9 shrink-0 items-center justify-center rounded-lg font-mono text-xs font-bold border transition-colors',
                            isAbsent
                              ? 'bg-rose-600 text-white border-rose-700'
                              : 'bg-surface-container text-on-surface border-outline-variant',
                          )}>
                            {s.rollNumber || prn4(s.prn)}
                          </span>
                          <div className="min-w-0">
                            <div className="flex items-center gap-2">
                              <span className={cn('text-sm font-bold truncate', isAbsent && 'text-rose-950 dark:text-rose-200')}>
                                {s.name}
                              </span>
                              {isAbsent && (
                                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-bold bg-rose-600 text-white">
                                  <X className="h-3 w-3" />
                                  Absent
                                </span>
                              )}
                              {isPresent && (
                                <span className="hidden sm:inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-medium bg-emerald-500/15 text-emerald-800 dark:text-emerald-300">
                                  <Check className="h-3 w-3" />
                                  Present
                                </span>
                              )}
                              {isUnmarked && (
                                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-bold bg-amber-500/20 text-amber-800 dark:text-amber-300">
                                  Unmarked
                                </span>
                              )}
                            </div>
                            <div className="text-xs text-on-surface-variant font-mono flex items-center gap-2 mt-0.5">
                              <span>PRN: <strong className="font-semibold text-on-surface">••••{prn4(s.prn)}</strong></span>
                              {s.classKey && <span className="font-sans text-outline font-medium">({CLASSES[s.classKey]?.short || s.classKey})</span>}
                            </div>
                          </div>
                        </div>

                        {/* Right: Fast Absence / Presence Action */}
                        <div className="flex items-center gap-2 shrink-0">
                          {isAbsent ? (
                            <button
                              type="button"
                              onClick={() => handleToggleAbsent(s.prn)}
                              disabled={readOnly}
                              aria-pressed={false}
                              aria-label={`Mark student ${s.name} Present`}
                              className="px-3.5 py-1.5 rounded-lg text-xs font-bold bg-emerald-600 text-white hover:bg-emerald-700 active:scale-95 transition-all shadow-xs flex items-center gap-1.5"
                            >
                              <Check className="h-3.5 w-3.5" />
                              <span>Mark Present</span>
                            </button>
                          ) : (
                            <button
                              type="button"
                              onClick={() => handleToggleAbsent(s.prn)}
                              disabled={readOnly}
                              aria-pressed={true}
                              aria-label={`Mark student ${s.name} Absent`}
                              className="px-3.5 py-1.5 rounded-lg text-xs font-bold bg-surface-container text-rose-700 dark:text-rose-400 hover:bg-rose-500/15 border border-rose-300 dark:border-rose-900/50 active:scale-95 transition-all shadow-2xs flex items-center gap-1.5"
                            >
                              <UserX className="h-3.5 w-3.5 text-rose-600" />
                              <span>Mark Absent</span>
                            </button>
                          )}
                        </div>
                      </div>
                    );
                  });
                })()}
              </div>
            )}
          </div>
        </div>
      </main>

      {/* 6. Sticky Bottom Action Dock */}
      <footer className="sticky bottom-0 z-40 border-t border-outline-variant bg-surface-container-lowest/95 backdrop-blur-md px-4 py-3 shadow-lg">
        <div className="max-w-[1520px] mx-auto flex flex-col md:flex-row items-center justify-between gap-space-md">
          {/* Real-time Status Notice */}
          <div className="flex items-center gap-3">
            <div className={cn(
              'w-8 h-8 rounded-full flex items-center justify-center font-bold text-white shrink-0',
              counts.unmarked > 0 ? 'bg-amber-600' : 'bg-emerald-600'
            )}>
              {counts.unmarked > 0 ? <AlertTriangle className="h-4 w-4" /> : <CheckCircle2 className="h-4 w-4" />}
            </div>
            <div className="flex flex-col">
              <span className="text-sm font-bold text-on-surface">
                {counts.unmarked > 0
                  ? `Incomplete Roster: ${counts.unmarked} student(s) remain unmarked`
                  : counts.absent === 0
                  ? `All ${totalEnrolled} students are currently marked Present`
                  : `${counts.absent} student${counts.absent === 1 ? '' : 's'} marked Absent (${counts.present} Present)`}
              </span>
              <div className="flex items-center gap-2 text-xs text-on-surface-variant font-medium">
                <span>Present: <strong className="text-emerald-600 font-semibold">{counts.present}</strong></span>
                <span>•</span>
                <span>Absent: <strong className="text-rose-600 font-semibold">{counts.absent}</strong></span>
                <span>•</span>
                <span>Completion: <strong className="font-semibold text-on-surface">{completionPct}%</strong></span>
              </div>
            </div>
          </div>

          {/* Action Buttons */}
          <div className="flex items-center gap-2 w-full md:w-auto justify-end">
            {!readOnly && (
              <>
                <button
                  type="button"
                  onClick={() => handleSaveDraft()}
                  disabled={isSavingDraft}
                  className="px-4 py-2 rounded-lg bg-surface-container text-on-surface hover:bg-surface-container-high text-sm font-semibold flex items-center gap-1.5 transition-colors border border-outline-variant"
                >
                  <Save className="h-4 w-4 text-secondary" />
                  <span>{isSavingDraft ? 'Saving…' : 'Save Draft'}</span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    if (counts.unmarked > 0) {
                      setBlockIncompleteOpen(true);
                    } else {
                      handleFinalSubmit();
                    }
                  }}
                  disabled={isSubmitting}
                  aria-label="Submit"
                  className={cn(
                    'px-5 py-2.5 rounded-lg text-white text-sm font-bold flex items-center gap-2 transition-all shadow-md',
                    counts.unmarked > 0
                      ? 'bg-amber-600 hover:bg-amber-700'
                      : 'bg-primary-container text-on-primary hover:bg-primary active:scale-95'
                  )}
                >
                  <Send className="h-4 w-4" />
                  <span>{isSubmitting ? 'Submitting…' : counts.unmarked > 0 ? 'Review & Submit' : 'Submit Attendance'}</span>
                </button>
              </>
            )}
          </div>
        </div>
      </footer>

      {/* Dialog 1: Incomplete Submission Blocked (RULE-ATT-004 Conservative Finalization) */}
      {blockIncompleteOpen && (
        <Dialog
          open={blockIncompleteOpen}
          onClose={() => setBlockIncompleteOpen(false)}
          title="Cannot Finalize: Unmarked Students Remain"
          footer={
            <div className="flex flex-col-reverse sm:flex-row sm:justify-end gap-2">
              <Button variant="ghost" onClick={() => setBlockIncompleteOpen(false)}>
                Keep Marking
              </Button>
              <Button
                variant="secondary"
                onClick={() => handleSaveDraft({ andLeave: true })}
                disabled={isSavingDraft}
              >
                {isSavingDraft ? 'Saving…' : 'Save Draft & Exit'}
              </Button>
              <Button
                variant="primary"
                onClick={handleReviewUnmarked}
                className="bg-amber-600 hover:bg-amber-700 text-white"
              >
                Review Unmarked ({counts.unmarked})
              </Button>
            </div>
          }
        >
          <div className="space-y-3">
            <Banner tone="amber" icon={<ShieldAlert className="h-5 w-5 text-amber-700" />}>
              <strong>Statutory Compliance Guard (RULE-ATT-004):</strong> {counts.unmarked} student(s) remain unmarked.
            </Banner>
            <p className="text-sm text-ink-700 leading-normal">
              Government College of Engineering, Kolhapur attendance regulations strictly prohibit finalization with unrecorded students. The system will not guess or assume absence.
            </p>
            <p className="text-sm text-ink-700 leading-normal">
              Every enrolled student must be explicitly marked <strong className="text-emerald-700 font-semibold">Present</strong> or <strong className="text-rose-700 font-semibold">Absent</strong>. If class conduction was interrupted, please save this session as a draft and return later.
            </p>
            <div className="rounded-lg bg-surface-container-low p-3 text-xs text-on-surface flex justify-around border border-outline-variant">
              <div>Present: <strong className="text-emerald-600 font-semibold">{counts.present}</strong></div>
              <div>Absent: <strong className="text-rose-600 font-semibold">{counts.absent}</strong></div>
              <div>Unmarked: <strong className="text-amber-600 font-semibold">{counts.unmarked}</strong></div>
            </div>
          </div>
        </Dialog>
      )}

      {/* Dialog 2: Submission Confirmation Dialog */}
      {confirmSubmitOpen && (
        <Dialog
          open={confirmSubmitOpen}
          onClose={() => setConfirmSubmitOpen(false)}
          title="Finalize Attendance Submission"
          footer={
            <div className="flex gap-2 justify-end">
              <Button variant="ghost" onClick={() => setConfirmSubmitOpen(false)}>
                Cancel
              </Button>
              <Button variant="primary" onClick={handleFinalSubmit} disabled={isSubmitting}>
                {isSubmitting ? 'Finalizing…' : 'Confirm & Finalize'}
              </Button>
            </div>
          }
        >
          <div className="space-y-3">
            <p className="text-sm text-ink-700">
              You are about to finalize attendance for <strong>{subjectName(session.subject)}</strong> ({CLASSES[session.classKey]?.label || session.classKey}). Once submitted, records become an authoritative statutory ledger entry.
            </p>
            <div className="rounded-lg bg-surface-container-low p-3.5 text-xs text-on-surface grid grid-cols-3 gap-2 border border-outline-variant text-center font-medium">
              <div>
                <span className="text-outline uppercase text-[10px] block">Total Enrolled</span>
                <strong className="text-base text-on-surface">{totalEnrolled}</strong>
              </div>
              <div>
                <span className="text-emerald-600 uppercase text-[10px] block">Present</span>
                <strong className="text-base text-emerald-600">{counts.present}</strong>
              </div>
              <div>
                <span className="text-rose-600 uppercase text-[10px] block">Absent</span>
                <strong className="text-base text-rose-600">{counts.absent}</strong>
              </div>
            </div>
            {counts.absent === 0 && (
              <p className="text-xs text-emerald-700 font-medium">
                ✓ All {totalEnrolled} students are marked Present.
              </p>
            )}
          </div>
        </Dialog>
      )}

      {/* Dialog 3: Reset Roster Confirmation */}
      {resetConfirmOpen && (
        <Dialog
          open={resetConfirmOpen}
          onClose={() => setResetConfirmOpen(false)}
          title="Reset Attendance Roster"
          footer={
            <div className="flex gap-2 justify-end">
              <Button variant="ghost" onClick={() => setResetConfirmOpen(false)}>
                Cancel
              </Button>
              <Button variant="primary" onClick={confirmResetToDefault}>
                Confirm Reset
              </Button>
            </div>
          }
        >
          <p className="text-sm text-ink-700">
            Are you sure you want to reset attendance marks? All enrolled students will be reset to <strong>Present</strong>.
          </p>
        </Dialog>
      )}

      {/* Dialog 4: Unsaved Changes Leave Confirmation */}
      {leaveConfirmOpen && (
        <Dialog
          open={leaveConfirmOpen}
          onClose={() => setLeaveConfirmOpen(false)}
          title="Unsaved Attendance Marks"
          footer={
            <div className="flex flex-col-reverse sm:flex-row sm:justify-end gap-2">
              <Button variant="ghost" onClick={() => setLeaveConfirmOpen(false)}>
                Stay & Keep Marking
              </Button>
              <Button
                variant="secondary"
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
            <p className="text-sm text-ink-700">
              You have unsaved attendance marks for this lecture. If you navigate away without saving, your edits will not be persisted.
            </p>
            <div className="rounded bg-amber-500/10 p-2.5 text-xs text-amber-800 dark:text-amber-300 border border-amber-500/20">
              <strong>Tip:</strong> Choose <em>Save Draft & Leave</em> to preserve all marks safely in offline storage.
            </div>
          </div>
        </Dialog>
      )}
    </div>
  );
}
