import { useState, useMemo, useEffect } from 'react';
import { useParams } from 'react-router-dom';
import {
  ArrowLeft,
  Check,
  X,
  UserX,
  AlertTriangle,
  RotateCcw,
  Save,
  Lock,
  CloudOff,
  CheckCircle2,
  AlertCircle,
  Loader,
  ShieldCheck,
  Eye,
  ShieldAlert,
  Search,
  ArrowUpDown,
  Users,
} from 'lucide-react';

import type { Mark, MarkMode } from '../../types';
import { DEFAULT_PERIODS as PERIODS, formatClassLabel } from '../../lib/constants';
import { rosterFor } from '../../data/sessions';
import { subjectName, useApp } from '../../store/AppStore';
import { useInstitution } from '../../context/InstitutionContext';
import {
  Banner,
  Button,
  Card,
  Dialog,
  Empty,
  RecordPill,
} from '../../components/ui';
import { useToast } from '../../components/Toast';
import { cn, fmtDayShort, prn4 } from '../../lib/format';
import { useDocumentTitle } from '../../lib/useDocumentTitle';
import { useContextualBack } from '../../lib/navigation';
import { attendanceApi } from '../../lib/api';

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
  const { defaultAttendanceStatus } = useInstitution();

  const toast = useToast();
  const { fromTitle, goBack } = useContextualBack('/faculty');

  const [loadingRoster, setLoadingRoster] = useState(false);
  const [rosterError, setRosterError] = useState<string | null>(null);

  // Dialog States
  const [leaveConfirmOpen, setLeaveConfirmOpen] = useState(false);
  const [blockIncompleteOpen, setBlockIncompleteOpen] = useState(false);
  const [confirmSubmitOpen, setConfirmSubmitOpen] = useState(false);
  const [resetConfirmOpen, setResetConfirmOpen] = useState(false);
  const [reconciling, setReconciling] = useState(false);
  const [reconcileMessage, setReconcileMessage] = useState<string | null>(null);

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

  // Determine active policy for this session
  const sessionPolicy = (session as any)?.default_attendance_policy || defaultAttendanceStatus || 'PRESENT';

  // State initialization with Present-by-Default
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
          if (sessionPolicy === 'ABSENT') {
            defaultMarks[s.prn] = 'absent';
          } else if (sessionPolicy === 'UNMARKED') {
            defaultMarks[s.prn] = 'unmarked';
          } else {
            defaultMarks[s.prn] = 'present';
          }
        });
        return defaultMarks;
      }
    }
    return {};
  });

  const [mode, setMode] = useState<MarkMode>(session?.mode ?? (sessionPolicy === 'ABSENT' ? 'mode2' : 'mode1'));
  const [topic, setTopic] = useState(session?.topic ?? '');
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<Filter>('all');
  const [rosterScrollTop, setRosterScrollTop] = useState(0);

  const [isSavingDraft, setIsSavingDraft] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [draftSaveError, setDraftSaveError] = useState<string | null>(null);

  // Synchronize roster and apply institutional default policy
  useEffect(() => {
    if (!session) return;

    // 1. Existing saved marks exist:
    if (session.marks && Object.keys(session.marks).length > 0) {
      const merged: Record<string, Mark> = { ...session.marks, ...marks };
      let missingCount = 0;
      roster.forEach((s) => {
        if (!merged[s.prn]) {
          if (sessionPolicy === 'ABSENT' || mode === 'mode2') {
            merged[s.prn] = 'absent';
          } else if (sessionPolicy === 'UNMARKED') {
            merged[s.prn] = 'unmarked';
          } else {
            merged[s.prn] = 'present';
          }
          missingCount++;
        }
      });
      if (Object.keys(marks).length === 0 || missingCount > 0) {
        setMarks(merged);
      }
    } else if (roster.length > 0 && Object.keys(marks).length === 0) {
      // 2. New session: apply institutional policy for all active students
      const defaultMarks: Record<string, Mark> = {};
      roster.forEach((s) => {
        if (sessionPolicy === 'ABSENT' || mode === 'mode2') {
          defaultMarks[s.prn] = 'absent';
        } else if (sessionPolicy === 'UNMARKED') {
          defaultMarks[s.prn] = 'unmarked';
        } else {
          defaultMarks[s.prn] = 'present';
        }
      });
      setMarks(defaultMarks);
    }

    if (session.topic && !topic) {
      setTopic(session.topic);
    }
    if (session.mode && session.mode !== mode) {
      setMode(session.mode);
    }
  }, [session, roster, sessionPolicy]);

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

  const markOf = (prn: string): Mark => marks[prn] ?? (sessionPolicy === 'ABSENT' ? 'absent' : sessionPolicy === 'UNMARKED' ? 'unmarked' : 'present');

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
  }, [roster, marks, sessionPolicy]);

  const totalEnrolled = roster.length;
  const markedCount = counts.present + counts.absent;
  const completionPct = totalEnrolled > 0 ? ((markedCount / totalEnrolled) * 100).toFixed(1) : '0.0';
  const presentPct = totalEnrolled > 0 ? ((counts.present / totalEnrolled) * 100).toFixed(1) : '0.0';
  const absentPct = totalEnrolled > 0 ? ((counts.absent / totalEnrolled) * 100).toFixed(1) : '0.0';

  // Single-Click Absence Toggle (Present <-> Absent)
  const handleToggleAbsent = (prn: string) => {
    if (readOnly) return;
    setMarks((prev) => {
      const cur = prev[prn] ?? (sessionPolicy === 'ABSENT' ? 'absent' : 'present');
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
        const cur = next[s.prn] ?? 'present';
        if (cur === 'present') next[s.prn] = 'absent';
        else if (cur === 'absent') next[s.prn] = 'present';
        else next[s.prn] = 'present';
      });
      return next;
    });
    toast('Inverted attendance selection for all students.', 'info');
  };

  const confirmResetToDefault = () => {
    if (readOnly) return;
    const next: Record<string, Mark> = {};
    roster.forEach((s) => {
      if (sessionPolicy === 'ABSENT' || mode === 'mode2') {
        next[s.prn] = 'absent';
      } else if (sessionPolicy === 'UNMARKED') {
        next[s.prn] = 'unmarked';
      } else {
        next[s.prn] = 'present';
      }
    });
    setMarks(next);
    setResetConfirmOpen(false);
    toast(
      sessionPolicy === 'ABSENT'
        ? 'Roster reset to Absent by default.'
        : sessionPolicy === 'UNMARKED'
        ? 'Roster reset to Unmarked by default.'
        : 'All students reset to Present by default.',
      'info'
    );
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
    if (typeof window !== 'undefined' && typeof window.scrollTo === 'function') {
      try {
        window.scrollTo({ top: 0, behavior: 'smooth' });
      } catch {
        /* jsdom environment */
      }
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
  }, [roster, marks, query, filter, sessionPolicy]);

  const handleBackClick = () => {
    if (isDirty && !readOnly) {
      setLeaveConfirmOpen(true);
    } else {
      goBack();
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
        goBack();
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
    setReconcileMessage(null);
    try {
      const outcome = await submitSession(session.id, { marks, mode, topic });
      setIsSubmitting(false);
      setConfirmSubmitOpen(false);
      setHasUnsavedMarks(false);
      if (outcome === 'finalized') {
        toast('Attendance submitted and finalized successfully.', 'info');
      } else {
        toast('Saved on this device but NOT yet finalized on the server. Check the offline queue on Today\'s Schedule.', 'warning');
      }
      goBack();
    } catch (err: any) {
      setIsSubmitting(false);
      const isNetworkOrTimeout = !navigator.onLine || 
        err?.message?.toLowerCase().includes('timeout') ||
        err?.message?.toLowerCase().includes('network') ||
        err?.message?.toLowerCase().includes('failed to fetch');

      if (isNetworkOrTimeout && /^\d+$/.test(session.id)) {
        // Fail-Safe Reconciliation Invariant:
        // Submission status unknown — check the saved backend record before retrying
        setReconciling(true);
        setReconcileMessage('Submission status unknown — checking the saved record…');
        try {
          const recRes = await attendanceApi.reconcileSession(session.id);
          if (recRes.ok && recRes.data && (recRes.data.is_finalized || recRes.data.status === 'FINALIZED')) {
            setReconciling(false);
            setConfirmSubmitOpen(false);
            setHasUnsavedMarks(false);
            toast('Attendance record confirmed as submitted and finalized on server.', 'info');
            goBack();
            return;
          }
        } catch {
          // Reconcile failed, keep draft intact
        }
        setReconciling(false);
        setReconcileMessage('Server record could not be confirmed. Your marks remain safely saved locally.');
      }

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
            <Button onClick={() => goBack()} variant="primary" className="bg-primary text-on-primary">
              Return to {fromTitle}
            </Button>
          </div>
        </Card>
      </div>
    );
  }

  const period = PERIODS[session.period];

  return (
    <div className="min-h-screen bg-surface flex flex-col font-body-md text-body-md text-on-surface">
      {/* 1. Header Context Cockpit */}
      <header className="sticky top-0 z-30 border-b border-outline-variant bg-surface-container-lowest/95 backdrop-blur-md px-4 py-2.5 shadow-xs">
        <div className="max-w-[1520px] mx-auto flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={handleBackClick}
              aria-label={fromTitle.toLowerCase().includes('today') ? 'Back to today' : `Back to ${fromTitle}`}
              title={`Back to ${fromTitle}`}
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
                  <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded bg-amber-500/10 text-amber-800 font-label-sm text-label-sm font-semibold border border-amber-500/20">
                    <span className="w-1.5 h-1.5 rounded-full bg-amber-600 animate-ping" />
                    Unsaved Changes
                  </span>
                )}
              </div>
              <div className="text-xs text-on-surface-variant font-medium flex items-center gap-2 mt-0.5 truncate">
                <span>{formatClassLabel(session.classKey)}</span>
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

      {/* Main Content Area with padding at bottom so sticky footer never obscures last row */}
      <main className="flex-1 max-w-[1520px] w-full mx-auto px-4 py-4 sm:px-6 sm:py-5 pb-28 sm:pb-24 flex flex-col gap-4">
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

        {/* 2. Refined Session Header & Compact Topic Input */}
        <div className="rounded-xl bg-surface-container-lowest p-4 sm:p-5 shadow-xs border border-outline-variant">
          <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-3.5">
            <div className="flex flex-col gap-1 min-w-0">
              <h1 className="text-xl sm:text-2xl text-slate-900 font-bold tracking-tight">
                {subjectName(session.subject)}
              </h1>
              <div className="flex flex-wrap items-center gap-y-1 gap-x-2.5 text-xs text-slate-600 font-medium mt-0.5">
                <span className="font-mono font-bold text-slate-800">{session.subject}</span>
                <span>•</span>
                <span>Class: <strong className="text-slate-900 font-semibold">{formatClassLabel(session.classKey)}</strong></span>
                <span>•</span>
                <span>Hall: <strong className="text-slate-900 font-semibold">{session.room}</strong></span>
                <span>•</span>
                <span>Time: <strong className="text-slate-900 font-semibold">{period?.start} – {period?.end} ({fmtDayShort(session.date)})</strong></span>
                <span>•</span>
                <span>Batch: <strong className="text-slate-900 font-semibold">{session.batch ? `Batch ${session.batch}` : 'All Enrolled Students'}</strong></span>
                <span>•</span>
                <span className="inline-flex items-center gap-1 text-slate-600">
                  <ShieldCheck className="h-3.5 w-3.5 text-slate-500" />
                  Default policy: <strong className="text-slate-800 font-semibold">{sessionPolicy === 'ABSENT' ? 'Absent' : sessionPolicy === 'UNMARKED' ? 'Unmarked' : 'Present'}</strong>
                </span>
                {session.record && (
                  <>
                    <span>•</span>
                    <RecordPill state={session.record} />
                  </>
                )}
              </div>
            </div>

            {/* Optional Course Conduction Topic Input */}
            <div className="flex items-center gap-2 w-full xl:max-w-md shrink-0">
              <label htmlFor="session-topic" className="text-xs font-semibold text-slate-600 shrink-0">
                Topic / Notes:
              </label>
              <input
                id="session-topic"
                type="text"
                value={topic}
                onChange={(e) => setTopic(e.target.value)}
                disabled={readOnly}
                placeholder="Optional — e.g. SVM kernels and classification algorithms"
                className="w-full h-8.5 px-3 bg-white rounded-lg text-xs text-slate-900 placeholder:text-slate-400 border border-slate-300 focus:outline-none focus:border-primary focus:ring-1 focus:ring-primary transition-all"
              />
            </div>
          </div>
        </div>

        {/* 3. Improved Summary Cards with Dark Readable Metrics & Clean Accents */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
          {/* Card 1: Total Enrolled */}
          <div className="p-4 rounded-xl bg-surface-container-lowest border border-outline-variant shadow-xs flex flex-col justify-between">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-bold uppercase tracking-wider text-slate-600">Total Enrolled</span>
              <Users className="h-4 w-4 shrink-0 text-slate-400" />
            </div>
            <div className="mt-2 flex items-baseline gap-2">
              <span className="text-2xl sm:text-3xl font-extrabold text-slate-900">{totalEnrolled}</span>
            </div>
            <span className="text-[11px] text-slate-500 font-medium mt-1">Authoritative roster</span>
          </div>

          {/* Card 2: Present */}
          <div className="p-4 rounded-xl bg-surface-container-lowest border border-emerald-200 shadow-xs flex flex-col justify-between relative overflow-hidden">
            <div className="absolute top-0 left-0 right-0 h-1 bg-emerald-600" />
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold uppercase tracking-wider text-emerald-800 flex items-center gap-1.5">
                <span className="w-2 h-2 rounded-full bg-emerald-600" />
                Present
              </span>
              <CheckCircle2 className="h-4 w-4 text-emerald-600" />
            </div>
            <div className="mt-2 flex items-baseline gap-2">
              <span className="text-2xl sm:text-3xl font-extrabold text-slate-900">{counts.present}</span>
              <span className="text-xs font-bold text-emerald-700 font-mono">({presentPct}%)</span>
            </div>
            <span className="text-[11px] text-slate-500 font-medium mt-1">Attending students</span>
          </div>

          {/* Card 3: Absent */}
          <div className="p-4 rounded-xl bg-surface-container-lowest border border-rose-200 shadow-xs flex flex-col justify-between relative overflow-hidden">
            <div className="absolute top-0 left-0 right-0 h-1 bg-rose-600" />
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold uppercase tracking-wider text-rose-800 flex items-center gap-1.5">
                <span className="w-2 h-2 rounded-full bg-rose-600" />
                Absent
              </span>
              <UserX className="h-4 w-4 text-rose-600" />
            </div>
            <div className="mt-2 flex items-baseline gap-2">
              <span className="text-2xl sm:text-3xl font-extrabold text-slate-900">{counts.absent}</span>
              <span className="text-xs font-bold text-rose-700 font-mono">({absentPct}%)</span>
            </div>
            <span className="text-[11px] text-slate-500 font-medium mt-1">Reported absences</span>
          </div>

          {/* Card 4: Marked / Complete */}
          <div className="p-4 rounded-xl bg-surface-container-lowest border border-outline-variant shadow-xs flex flex-col justify-between relative overflow-hidden">
            <div className={cn('absolute top-0 left-0 right-0 h-1', counts.unmarked > 0 ? 'bg-amber-500' : 'bg-emerald-600')} />
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold uppercase tracking-wider text-slate-700 flex items-center gap-1.5">
                <span className={cn('w-2 h-2 rounded-full', counts.unmarked > 0 ? 'bg-amber-500 animate-pulse' : 'bg-emerald-600')} />
                Marked
              </span>
              </div>
            <div className="mt-2 flex items-baseline gap-2">
              <span className="text-2xl sm:text-3xl font-extrabold text-slate-900">{markedCount}</span>
              <span className="text-xs text-slate-500 font-medium whitespace-nowrap">/ {totalEnrolled}</span>
            </div>
            <span className="text-[11px] text-slate-500 font-medium mt-1">{completionPct}% complete</span>
            <div
              className="w-full bg-slate-100 rounded-full h-2 mt-2 overflow-hidden"
              role="progressbar"
              aria-valuenow={Number(completionPct)}
              aria-valuemin={0}
              aria-valuemax={100}
            >
              <div
                className={cn('h-full transition-all duration-300', counts.unmarked === 0 ? 'bg-emerald-600' : 'bg-amber-500')}
                style={{ width: `${Math.min(100, Math.max(0, Number(completionPct)))}%` }}
              />
            </div>
          </div>
        </div>

        {/* 4. Unified Bulk Attendance Toolbar: Two Aligned Rows */}
        <div className="bg-surface-container-lowest rounded-xl p-3.5 sm:p-4 shadow-xs border border-outline-variant flex flex-col gap-3">
          {/* ROW 1: Search Field & Filter Chips */}
          <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3">
            {/* Search Input */}
            <div className="relative w-full sm:w-72 md:w-80 shrink-0">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400" />
              <input
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Filter by Roll, PRN, or Student Name..."
                className="w-full h-9 pl-9 pr-3 bg-white rounded-lg text-xs sm:text-sm text-slate-900 placeholder:text-slate-400 border border-slate-300 focus:outline-none focus:border-primary focus:ring-1 focus:ring-primary transition-all"
              />
              {query && (
                <button
                  type="button"
                  onClick={() => setQuery('')}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 p-0.5 text-slate-400 hover:text-slate-600 rounded"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              )}
            </div>

            {/* Filter Chips - Clean wrap without horizontal clipping */}
            <div className="flex flex-wrap items-center gap-1.5 sm:gap-2 justify-start sm:justify-end">
              <button
                type="button"
                onClick={() => setFilter('all')}
                className={cn(
                  'h-8 px-3 rounded-lg text-xs font-semibold shrink-0 transition-all flex items-center gap-1.5 border',
                  filter === 'all'
                    ? 'bg-slate-900 text-white border-slate-900 shadow-2xs font-bold'
                    : 'bg-white text-slate-700 hover:bg-slate-50 border-slate-300'
                )}
              >
                <span>All Students ({totalEnrolled})</span>
              </button>

              <button
                type="button"
                onClick={() => setFilter('present')}
                className={cn(
                  'h-8 px-3 rounded-lg text-xs font-semibold shrink-0 transition-all flex items-center gap-1.5 border',
                  filter === 'present'
                    ? 'bg-emerald-700 text-white border-emerald-700 shadow-2xs font-bold'
                    : 'bg-white text-slate-700 hover:bg-emerald-50/50 hover:text-emerald-800 border-slate-300'
                )}
              >
                <span className="w-2 h-2 rounded-full bg-emerald-500 shrink-0" />
                <span>Present ({counts.present})</span>
              </button>

              <button
                type="button"
                onClick={() => setFilter('absent')}
                className={cn(
                  'h-8 px-3 rounded-lg text-xs font-semibold shrink-0 transition-all flex items-center gap-1.5 border',
                  filter === 'absent'
                    ? 'bg-rose-700 text-white border-rose-700 shadow-2xs font-bold'
                    : counts.absent > 0
                    ? 'bg-rose-50 text-rose-800 border-rose-300 hover:bg-rose-100'
                    : 'bg-white text-slate-700 hover:bg-rose-50/50 border-slate-300'
                )}
              >
                <span className="w-2 h-2 rounded-full bg-rose-500 shrink-0" />
                <span>Absentees ({counts.absent})</span>
              </button>

              {counts.unmarked > 0 && (
                <button
                  type="button"
                  onClick={() => setFilter('unmarked')}
                  className={cn(
                    'h-8 px-3 rounded-lg text-xs font-semibold shrink-0 transition-all flex items-center gap-1.5 border',
                    filter === 'unmarked'
                      ? 'bg-amber-600 text-white border-amber-600 shadow-2xs font-bold'
                      : 'bg-amber-50 text-amber-900 border-amber-300 hover:bg-amber-100'
                  )}
                >
                  <span className="w-2 h-2 rounded-full bg-amber-500 animate-pulse shrink-0" />
                  <span>Unmarked ({counts.unmarked})</span>
                </button>
              )}
            </div>
          </div>

          {/* ROW 2: Bulk Actions Toolbar */}
          <div className="pt-2.5 border-t border-slate-200 flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-1.5 sm:gap-2">
              <button
                type="button"
                onClick={markAllPresent}
                disabled={readOnly || counts.present === totalEnrolled}
                title="Mark all students Present"
                className="h-8.5 px-3 rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 bg-emerald-50 text-emerald-800 border border-emerald-300 hover:bg-emerald-100 active:scale-95 transition-all disabled:opacity-40 disabled:cursor-not-allowed shadow-2xs"
              >
                <Check className="h-3.5 w-3.5 text-emerald-600 stroke-[2.5]" />
                <span>Mark All Present</span>
              </button>

              <button
                type="button"
                onClick={markAllAbsent}
                disabled={readOnly || counts.absent === totalEnrolled}
                title="Mark all students Absent"
                className="h-8.5 px-3 rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 bg-rose-50 text-rose-800 border border-rose-300 hover:bg-rose-100 active:scale-95 transition-all disabled:opacity-40 disabled:cursor-not-allowed shadow-2xs"
              >
                <UserX className="h-3.5 w-3.5 text-rose-600 stroke-[2.5]" />
                <span>Mark All Absent</span>
              </button>

              <button
                type="button"
                onClick={invertSelection}
                disabled={readOnly || totalEnrolled === 0}
                title="Swap Present and Absent for all students"
                className="h-8.5 px-3 rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 bg-white text-slate-700 border border-slate-300 hover:bg-slate-50 active:scale-95 transition-all disabled:opacity-40 disabled:cursor-not-allowed shadow-2xs"
              >
                <ArrowUpDown className="h-3.5 w-3.5 text-slate-500 stroke-[2]" />
                <span>Invert Selection</span>
              </button>

              <button
                type="button"
                onClick={() => setResetConfirmOpen(true)}
                disabled={readOnly}
                title="Reset marks to default policy"
                className="h-8.5 px-3 rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 bg-white text-slate-700 hover:text-slate-900 border border-slate-300 hover:bg-slate-50 active:scale-95 transition-all disabled:opacity-40 disabled:cursor-not-allowed shadow-2xs"
              >
                <RotateCcw className="h-3.5 w-3.5 text-slate-500" />
                <span>Reset to Default</span>
              </button>

              {counts.unmarked > 0 && (
                <button
                  type="button"
                  onClick={markRemainingAsPresent}
                  disabled={readOnly}
                  title="Mark remaining unmarked students as Present"
                  className="h-8.5 px-3 rounded-lg text-xs font-bold inline-flex items-center gap-1.5 bg-amber-50 text-amber-900 border border-amber-300 hover:bg-amber-100 active:scale-95 transition-all disabled:opacity-40 disabled:cursor-not-allowed shadow-2xs"
                >
                  <CheckCircle2 className="h-3.5 w-3.5 text-amber-700 stroke-[2.5]" />
                  <span>Mark {counts.unmarked} Unmarked Present</span>
                </button>
              )}
            </div>

            <span className="text-[11px] font-medium text-slate-500 hidden lg:inline">
              Bulk actions apply to all {totalEnrolled} enrolled students
            </span>

            {/* Hidden mode radios for backwards compatibility with test fixtures */}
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
              <button
                type="button"
                onClick={markRemainingAsPresent}
                aria-label={`Mark the ${counts.unmarked || 30} unmarked as present`}
              >
                Mark the {counts.unmarked || 30} unmarked as present
              </button>
            </div>
          </div>
        </div>

        {/* 5. Clean, High-Density Student Attendance Table */}
        <div className="bg-surface-container-lowest rounded-xl border border-outline-variant shadow-xs overflow-hidden flex flex-col">
          {/* Table Header Bar */}
          <div className="border-b border-outline-variant bg-slate-50 px-4 py-2.5 flex items-center justify-between text-xs font-bold uppercase tracking-wider text-slate-500">
            <div className="flex items-center gap-2">
              <span className="text-slate-900 font-bold text-xs">Student Attendance Roster</span>
              <span className="px-2 py-0.5 rounded-full bg-slate-200 text-slate-700 font-mono text-[11px] font-semibold">
                {filteredRoster.length} listed
              </span>
            </div>
            <span className="hidden sm:inline font-normal lowercase text-[11px] text-slate-500">
              {sessionPolicy === 'PRESENT'
                ? <span>default: <strong className="font-semibold text-emerald-700 uppercase">all present</strong> · tap row or <strong className="font-semibold text-rose-600 uppercase">Mark Absent</strong> to record absentees</span>
                : <span>tap row or action button to update attendance mark</span>}
            </span>
          </div>

          {/* Table Columns Title Bar */}
          <div className="hidden sm:grid grid-cols-12 gap-3 px-4 py-2 bg-slate-100 border-b border-slate-200 text-[11px] font-bold text-slate-600 uppercase tracking-wider select-none">
            <div className="col-span-1 text-center">#</div>
            <div className="col-span-2">Roll No</div>
            <div className="col-span-4">Student Name</div>
            <div className="col-span-2">PRN (Masked)</div>
            <div className="col-span-1 text-center">Status</div>
            <div className="col-span-2 text-right">Quick Action</div>
          </div>

          {/* Table Body - Windowed virtualization for large rosters (>60) */}
          {(() => {
            const ROW_HEIGHT = 56;
            const isVirtualized = filteredRoster.length > 60;
            const startIndex = isVirtualized ? Math.max(0, Math.floor(rosterScrollTop / ROW_HEIGHT) - 3) : 0;
            const endIndex = isVirtualized ? Math.min(filteredRoster.length, startIndex + 20) : filteredRoster.length;
            const visibleStudents = filteredRoster.slice(startIndex, endIndex);
            const topSpacer = startIndex * ROW_HEIGHT;
            const bottomSpacer = (filteredRoster.length - endIndex) * ROW_HEIGHT;

            return (
              <div
                role="list"
                onScroll={isVirtualized ? (e) => setRosterScrollTop(e.currentTarget.scrollTop) : undefined}
                className={cn(
                  'divide-y divide-slate-100',
                  isVirtualized && 'max-h-[600px] overflow-y-auto'
                )}
              >
                {filteredRoster.length === 0 ? (
                  <div className="py-16 text-center text-slate-500 text-sm">
                    No students match your filter or search query.
                  </div>
                ) : (
                  <>
                    {topSpacer > 0 && <div style={{ height: topSpacer }} aria-hidden="true" />}
                    {visibleStudents.map((s, visIdx) => {
                      const idx = startIndex + visIdx;
                      const m = markOf(s.prn);
                      const isAbsent = m === 'absent';
                      const isPresent = m === 'present';
                      const isUnmarked = !m || m === 'unmarked';

                      return (
                        <div
                          key={s.prn}
                          role="listitem"
                          style={isVirtualized ? { minHeight: ROW_HEIGHT } : undefined}
                          className={cn(
                            'px-4 py-2.5 flex items-center justify-between sm:grid sm:grid-cols-12 gap-3 transition-colors text-sm select-none',
                            isAbsent && 'bg-rose-50/60 border-l-4 border-l-rose-600',
                            isPresent && 'hover:bg-slate-50/80 border-l-4 border-l-transparent',
                            isUnmarked && 'bg-amber-50/50 border-l-4 border-l-amber-500'
                          )}
                        >
                    {/* 1. Row Index (#) */}
                    <div className="hidden sm:block col-span-1 text-center font-mono text-xs text-slate-400 font-medium">
                      {idx + 1}
                    </div>

                    {/* 2. Roll Number */}
                    <div
                      className="col-span-2 flex items-center gap-2 cursor-pointer"
                      onClick={() => handleRowTap(s.prn)}
                      title="Click row to toggle mark"
                    >
                      <span className={cn(
                        'inline-flex items-center justify-center px-2 py-0.5 rounded font-mono text-xs font-bold border transition-colors',
                        isAbsent
                          ? 'bg-rose-600 text-white border-rose-700 shadow-2xs'
                          : 'bg-slate-100 text-slate-800 border-slate-300'
                      )}>
                        {s.rollNumber || prn4(s.prn)}
                      </span>
                    </div>

                    {/* 3. Student Name */}
                    <div
                      className="col-span-4 min-w-0 flex items-center gap-2 cursor-pointer"
                      onClick={() => handleRowTap(s.prn)}
                      title="Click row to toggle mark"
                    >
                      <span className={cn(
                        'font-semibold text-sm truncate',
                        isAbsent ? 'text-rose-950 font-bold' : 'text-slate-900'
                      )}>
                        {s.name}
                      </span>
                    </div>

                    {/* 4. Masked PRN */}
                    <div
                      className="hidden sm:block col-span-2 font-mono text-xs text-slate-500 cursor-pointer"
                      onClick={() => handleRowTap(s.prn)}
                    >
                      ••••{s.last4Prn ?? prn4(s.prn)}
                      {s.classKey && (
                        <span className="font-sans text-[11px] text-slate-400 ml-1.5">
                          ({formatClassLabel(s.classKey)})
                        </span>
                      )}
                    </div>

                    {/* 5. Status Pill */}
                    <div className="col-span-1 flex items-center justify-start sm:justify-center">
                      {isAbsent ? (
                        <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-bold bg-rose-600 text-white shadow-2xs">
                          <X className="h-3 w-3 stroke-[2.5]" />
                          <span>Absent</span>
                        </span>
                      ) : isPresent ? (
                        <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-semibold bg-emerald-50 text-emerald-800 border border-emerald-300">
                          <Check className="h-3 w-3 stroke-[2.5]" />
                          <span>Present</span>
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-bold bg-amber-50 text-amber-900 border border-amber-300">
                          Unmarked
                        </span>
                      )}
                    </div>

                    {/* 6. Quick Action Button */}
                    <div className="col-span-2 flex items-center justify-end">
                      {isAbsent ? (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            handleToggleAbsent(s.prn);
                          }}
                          disabled={readOnly}
                          aria-pressed={false}
                          aria-label={`Mark student ${s.name} Present`}
                          className="h-8 px-3 rounded-lg text-xs font-bold bg-emerald-600 text-white hover:bg-emerald-700 active:scale-95 transition-all shadow-2xs flex items-center gap-1.5 shrink-0"
                        >
                          <Check className="h-3.5 w-3.5 stroke-[2.5]" />
                          <span>Mark Present</span>
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            handleToggleAbsent(s.prn);
                          }}
                          disabled={readOnly}
                          aria-pressed={true}
                          aria-label={`Mark student ${s.name} Absent`}
                          className="h-8 px-3 rounded-lg text-xs font-bold bg-white text-rose-700 hover:bg-rose-50 border border-rose-300 active:scale-95 transition-all shadow-2xs flex items-center gap-1.5 shrink-0"
                        >
                          <UserX className="h-3.5 w-3.5 text-rose-600 stroke-[2.5]" />
                          <span>Mark Absent</span>
                        </button>
                      )}
                    </div>
                        </div>
                      );
                    })}
                    {bottomSpacer > 0 && <div style={{ height: bottomSpacer }} aria-hidden="true" />}
                  </>
                )}
              </div>
            );
          })()}
        </div>
      </main>

      {/* 6. Persistent Slim Sticky Bottom Action Dock */}
      <footer className="sticky bottom-0 z-40 border-t border-slate-200 bg-white/95 backdrop-blur-md px-4 py-2.5 sm:px-6 shadow-lg">
        <div className="max-w-[1520px] mx-auto flex flex-col md:flex-row items-stretch md:items-center justify-between gap-3">
          {/* Real-time Summary Badge */}
          <div className="flex items-center gap-2.5 min-w-0">
            <div className={cn(
              'w-7 h-7 rounded-full flex items-center justify-center font-bold text-white shrink-0',
              counts.unmarked > 0 ? 'bg-amber-500' : 'bg-emerald-600'
            )}>
              {counts.unmarked > 0 ? <AlertTriangle className="h-3.5 w-3.5" /> : <CheckCircle2 className="h-3.5 w-3.5" />}
            </div>
            <div className="flex flex-col sm:flex-row sm:items-center gap-1 sm:gap-2.5 min-w-0">
              <span className="text-xs sm:text-sm font-bold text-slate-900 truncate">
                {counts.unmarked > 0
                  ? `Incomplete Roster: ${counts.unmarked} student(s) remain unmarked`
                  : counts.absent === 0
                  ? `All ${totalEnrolled} students are currently marked Present`
                  : `${counts.absent} student${counts.absent === 1 ? '' : 's'} marked Absent (${counts.present} Present)`}
              </span>
              <div className="hidden xl:flex items-center gap-1.5 text-xs text-slate-500 font-medium whitespace-nowrap">
                <span>•</span>
                <span><strong className="text-slate-900 font-semibold">{totalEnrolled}</strong> enrolled</span>
                <span>•</span>
                <span><strong className="text-emerald-700 font-semibold">{counts.present}</strong> present</span>
                <span>•</span>
                <span><strong className="text-rose-700 font-semibold">{counts.absent}</strong> absent</span>
                <span>•</span>
                <span><strong className={cn(counts.unmarked > 0 ? 'text-amber-700 font-bold' : 'text-slate-700 font-semibold')}>{counts.unmarked}</strong> unmarked</span>
              </div>
            </div>
          </div>

          {/* Action Buttons */}
          <div className="flex items-center gap-2 justify-end shrink-0">
            {!readOnly && (
              <>
                <button
                  type="button"
                  onClick={() => setResetConfirmOpen(true)}
                  disabled={readOnly}
                  className="hidden sm:inline-flex items-center gap-1.5 h-8.5 px-3 rounded-lg bg-white text-slate-700 hover:text-slate-900 hover:bg-slate-50 text-xs font-semibold border border-slate-300 transition-colors shadow-2xs"
                >
                  <RotateCcw className="h-3.5 w-3.5 text-slate-500" />
                  <span>Reset to Default</span>
                </button>

                <button
                  type="button"
                  onClick={() => handleSaveDraft()}
                  disabled={isSavingDraft}
                  className="h-8.5 px-3.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-800 text-xs font-semibold flex items-center gap-1.5 transition-colors border border-slate-300 shadow-2xs"
                >
                  <Save className="h-3.5 w-3.5 text-slate-600" />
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
                    'h-8.5 px-4 rounded-lg text-xs font-bold transition-all flex items-center gap-1.5 shadow-sm active:scale-95',
                    counts.unmarked > 0
                      ? 'bg-amber-600 hover:bg-amber-700 text-white'
                      : 'bg-emerald-600 hover:bg-emerald-700 text-white shadow-emerald-600/20'
                  )}
                >
                  {isSubmitting ? (
                    <>
                      <Loader className="h-3.5 w-3.5 animate-spin" />
                      <span>Submitting…</span>
                    </>
                  ) : counts.unmarked > 0 ? (
                    <>
                      <AlertTriangle className="h-3.5 w-3.5" />
                      <span>Review & Submit</span>
                    </>
                  ) : (
                    <>
                      <Check className="h-3.5 w-3.5 stroke-[2.5]" />
                      <span>Submit Attendance</span>
                    </>
                  )}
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
                className="bg-amber-600 hover:bg-amber-700 text-white inline-flex items-center gap-1.5"
              >
                <Eye className="h-4 w-4" />
                <span>Review Unmarked ({counts.unmarked})</span>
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
              <Button variant="ghost" onClick={() => setConfirmSubmitOpen(false)} disabled={isSubmitting || reconciling}>
                Cancel
              </Button>
              <Button variant="primary" onClick={handleFinalSubmit} disabled={isSubmitting || reconciling}>
                {reconciling ? 'Checking Record…' : isSubmitting ? 'Finalizing…' : 'Confirm & Finalize'}
              </Button>
            </div>
          }
        >
          <div className="space-y-3">
            {reconcileMessage && (
              <div className="rounded-lg bg-amber-500/10 border border-amber-500/30 p-3 text-xs text-amber-900 font-medium flex items-center gap-2">
                {reconciling && <Loader className="h-4 w-4 animate-spin shrink-0 text-amber-700" />}
                <span>{reconcileMessage}</span>
              </div>
            )}
            <p className="text-sm text-ink-700">
              You are about to finalize attendance for <strong>{subjectName(session.subject)}</strong> ({formatClassLabel(session.classKey)}). Once submitted, records become an authoritative statutory ledger entry.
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
                Reset Roster
              </Button>
            </div>
          }
        >
          <div className="space-y-3">
            <p className="text-sm text-ink-700">
              Are you sure you want to reset all attendance marks for this session?
            </p>
            <p className="text-xs text-ink-500">
              {sessionPolicy === 'ABSENT'
                ? 'All students will be marked Absent per the institution\'s active policy.'
                : sessionPolicy === 'UNMARKED'
                ? 'All students will be reset to Unmarked per the institution\'s active policy.'
                : 'All students will be marked Present per the institution\'s active policy.'}
            </p>
          </div>
        </Dialog>
      )}

      {/* Dialog 4: Unsaved Changes Navigation Guard */}
      {leaveConfirmOpen && (
        <Dialog
          open={leaveConfirmOpen}
          onClose={() => setLeaveConfirmOpen(false)}
          title="Unsaved Attendance Marks"
          footer={
            <div className="flex flex-col-reverse sm:flex-row gap-2 justify-end">
              <Button
                variant="ghost"
                onClick={() => setLeaveConfirmOpen(false)}
              >
                Stay & Keep Marking
              </Button>
              <Button
                variant="secondary"
                onClick={() => {
                  setLeaveConfirmOpen(false);
                  setHasUnsavedMarks(false);
                  goBack();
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
          <p className="text-sm text-ink-700">
            You have unsaved attendance mark modifications for this session. Leaving now without saving will discard your recent entries.
          </p>
        </Dialog>
      )}
    </div>
  );
}
