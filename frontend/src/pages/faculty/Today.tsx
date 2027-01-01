import { useEffect, useRef, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  CloudOff,
  MapPin,
  PlayCircle,
  Users,
} from 'lucide-react';
import type { LectureSession, Student } from '../../types';
import { DEFAULT_PERIODS as PERIODS, TODAY, PROTOTYPE_DATE, formatClassLabel } from '../../lib/constants';
import { markCounts, subjectName, useApp } from '../../store/AppStore';
import { Page } from '../../components/Shell';
import {
  Button,
  ButtonLink,
  Dialog,
  Field,
  Pill,
  RecordPill,
  SessionPill,
  Textarea,
} from '../../components/ui';
import { useToast } from '../../components/Toast';
import { cn, fmtLongDate } from '../../lib/format';
import { getCurrentUser } from '../../lib/api';
import { useDocumentTitle } from '../../lib/useDocumentTitle';
import { useInstitution } from '../../context/InstitutionContext';

export default function Today() {
  useDocumentTitle("Today's Lectures");
  const { statutoryAttendanceThreshold } = useInstitution();
  const { sessions, syncPending, refreshSessions, loadSessionRoster } = useApp();
  const toast = useToast();
  // Per-session rosters come from the server (the global student list is not loaded for faculty).
  const [rosters, setRosters] = useState<Record<string, Student[]>>({});
  const requestedRosters = useRef<Set<string>>(new Set());
  const [syncing, setSyncing] = useState(false);
  const currentUser = getCurrentUser();
  const facultyName = currentUser?.full_name || 'Faculty Member';
  const facultyId = currentUser ? `f-${currentUser.id}` : 'faculty';

  useEffect(() => {
    refreshSessions().catch(() => {});
  }, [refreshSessions]);

  const effectiveDate = sessions.some((s) => s.date === TODAY)
    ? TODAY
    : (sessions.some((s) => s.date === PROTOTYPE_DATE) ? PROTOTYPE_DATE : TODAY);

  const today = sessions
    .filter((s) => s.date === effectiveDate && (s.facultyId === facultyId || s.facultyId === 'f-patil' || !currentUser))
    .sort((a, b) => a.period - b.period);

  useEffect(() => {
    today.forEach((s) => {
      if (s.status === 'cancelled' || requestedRosters.current.has(s.id)) return;
      requestedRosters.current.add(s.id);
      loadSessionRoster(s.id)
        .then((list) => setRosters((prev) => ({ ...prev, [s.id]: list })))
        .catch(() => requestedRosters.current.delete(s.id));
    });
  }, [today, loadSessionRoster]);

  const cancelled = today.filter((s) => s.status === 'cancelled').length;
  const conducted = today.filter((s) => s.status === 'conducted' && s.record === 'finalized').length;
  const pendingAttendance = today.filter((s) => s.status !== 'cancelled' && s.record !== 'finalized').length;

  const incomplete = sessions.filter(
    (s) => (s.facultyId === facultyId || s.facultyId === 'f-patil' || !currentUser) && s.record === 'incomplete',
  ).length;

  const pendingSync = sessions.filter((s) => s.pendingSync).length;

  // Find the first unsubmitted or current active lecture for the spotlight card
  const activeSession = today.find((s) => s.status !== 'cancelled' && s.record !== 'finalized') || today[0];

  const retry = async () => {
    setSyncing(true);
    try {
      const n = await syncPending();
      setSyncing(false);
      toast(n > 0 ? `${n} session${n === 1 ? '' : 's'} synced to the server.` : 'No pending offline sessions to sync or sync already in progress.');
    } catch {
      setSyncing(false);
      toast('Failed to sync offline sessions. Network issue.', 'warning');
    }
  };

  return (
    <Page className="pb-12">
      <div className="flex flex-col gap-6 w-full max-w-[1520px] mx-auto">
        {/* Top Context & Clean Institutional Header */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-slate-200/80 pb-5">
          <div className="flex flex-col gap-1 min-w-0">
            <h1 className="text-2xl sm:text-3xl font-bold text-slate-900 tracking-tight">
              Today's Schedule &amp; Attendance
            </h1>
            <p className="text-sm text-slate-500 font-medium">
              {fmtLongDate(effectiveDate)} • {today.length - cancelled} lectures today{cancelled > 0 ? ` (${cancelled} cancelled)` : ''} • Instructor: {facultyName}
            </p>
          </div>

          <div className="flex items-center gap-2.5 shrink-0 self-start sm:self-auto">
            <ButtonLink
              to="/faculty/history"
              variant="secondary"
              className="bg-white text-slate-700 hover:bg-slate-50 border border-slate-200 shadow-xs text-sm font-medium px-3.5 py-2 rounded-lg"
            >
              Archived Sessions
            </ButtonLink>
            <ButtonLink
              to="/faculty/timetable"
              variant="navy"
              className="bg-slate-900 text-white hover:bg-slate-800 shadow-xs text-sm font-semibold px-4 py-2 rounded-lg"
            >
              View Full Timetable
            </ButtonLink>
          </div>
        </div>

        {/* Actionable Alerts & Offline Banner */}
        {(incomplete > 0 || pendingSync > 0) && (
          <div className="space-y-3">
            {incomplete > 0 && (
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-3.5 sm:px-4 rounded-xl border border-amber-300 bg-amber-50/90 text-amber-900 text-sm shadow-xs">
                <div className="flex items-center gap-2.5">
                  <AlertTriangle className="h-4 w-4 text-amber-600 shrink-0" />
                  <span>
                    <strong className="font-semibold">{incomplete} lecture(s) require completion:</strong> Submissions with unmarked student records must be finalized.
                  </span>
                </div>
                <Link
                  to="/faculty/history?filter=incomplete"
                  className="font-semibold text-amber-800 hover:text-amber-950 underline underline-offset-2 shrink-0 self-end sm:self-auto text-xs sm:text-sm"
                >
                  Review Incomplete ({incomplete})
                </Link>
              </div>
            )}
            {pendingSync > 0 && (
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-3.5 sm:px-4 rounded-xl border border-blue-200 bg-blue-50/90 text-blue-900 text-sm shadow-xs">
                <div className="flex items-center gap-2.5">
                  <CloudOff className="h-4 w-4 text-blue-600 shrink-0" />
                  <span>
                    <strong className="font-semibold">Offline Queue Active:</strong> {pendingSync} session draft{pendingSync > 1 ? 's are' : ' is'} stored locally on this device.
                  </span>
                </div>
                <Button size="sm" onClick={retry} disabled={syncing} variant="secondary" className="shrink-0 self-end sm:self-auto bg-white border border-blue-200 text-blue-800 hover:bg-blue-100">
                  {syncing ? 'Syncing…' : 'Sync Now'}
                </Button>
              </div>
            )}
          </div>
        )}

        {/* 4 Summary Metric Cards (Calm & Balanced) */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          {/* Card 1: Conducted Lectures */}
          <div className="bg-white p-4 sm:p-5 rounded-xl border border-slate-200/90 shadow-xs flex flex-col justify-between">
            <div className="flex items-center justify-between text-slate-500">
              <span className="text-[11px] font-bold uppercase tracking-wider text-slate-400">Conducted Today</span>
              <CheckCircle2 className="h-4 w-4 text-emerald-600" />
            </div>
            <div className="mt-2 flex items-baseline gap-1.5">
              <span className="text-2xl font-bold text-slate-900 tabular-nums">{conducted}</span>
              <span className="text-xs text-slate-400 font-medium">/ {today.length - cancelled} scheduled</span>
            </div>
            <div className="mt-3 flex items-center justify-between text-xs text-slate-500">
              <span>{conducted === today.length - cancelled && today.length > 0 ? '100% completed' : `${pendingAttendance} pending marking`}</span>
            </div>
          </div>

          {/* Card 2: Today's Schedule */}
          <div className="bg-white p-4 sm:p-5 rounded-xl border border-slate-200/90 shadow-xs flex flex-col justify-between">
            <div className="flex items-center justify-between text-slate-500">
              <span className="text-[11px] font-bold uppercase tracking-wider text-slate-400">Allocated Slots</span>
              <Clock className="h-4 w-4 text-slate-400" />
            </div>
            <div className="mt-2 flex items-baseline gap-1.5">
              <span className="text-2xl font-bold text-slate-900 tabular-nums">{today.length}</span>
              <span className="text-xs text-slate-400 font-medium">slots total</span>
            </div>
            <div className="mt-3 flex items-center justify-between text-xs text-slate-500">
              <span>{activeSession ? `Next: Period ${activeSession.period + 1}` : 'No upcoming slots'}</span>
              {cancelled > 0 && <span className="text-rose-600 font-medium">{cancelled} cancelled</span>}
            </div>
          </div>

          {/* Card 3: Local Unsaved Drafts */}
          <div className="bg-white p-4 sm:p-5 rounded-xl border border-slate-200/90 shadow-xs flex flex-col justify-between">
            <div className="flex items-center justify-between text-slate-500">
              <span className="text-[11px] font-bold uppercase tracking-wider text-slate-400">Offline Queue</span>
              <CloudOff className={cn('h-4 w-4', pendingSync > 0 ? 'text-amber-500' : 'text-slate-400')} />
            </div>
            <div className="mt-2 flex items-baseline gap-1.5">
              <span className={cn('text-2xl font-bold tabular-nums', pendingSync > 0 ? 'text-amber-700' : 'text-slate-900')}>
                {pendingSync}
              </span>
              <span className="text-xs text-slate-400 font-medium">unsaved draft{pendingSync === 1 ? '' : 's'}</span>
            </div>
            <div className="mt-3 flex items-center justify-between text-xs text-slate-500">
              <span>{pendingSync > 0 ? 'Stored locally in IndexedDB' : 'Synchronized with server'}</span>
            </div>
          </div>

          {/* Card 4: Compliance Status */}
          <div className="bg-white p-4 sm:p-5 rounded-xl border border-slate-200/90 shadow-xs flex flex-col justify-between">
            <div className="flex items-center justify-between text-slate-500">
              <span className="text-[11px] font-bold uppercase tracking-wider text-slate-400">Compliance Audit</span>
              <Users className="h-4 w-4 text-slate-400" />
            </div>
            <div className="mt-2 flex items-baseline gap-1.5">
              <span className={cn('text-2xl font-bold tabular-nums', incomplete > 0 ? 'text-rose-600' : 'text-slate-900')}>
                {incomplete}
              </span>
              <span className="text-xs text-slate-400 font-medium">incomplete record{incomplete === 1 ? '' : 's'}</span>
            </div>
            <div className="mt-3 flex items-center justify-between text-xs text-slate-500">
              <span>{statutoryAttendanceThreshold.toFixed(1)}% Statutory Threshold</span>
            </div>
          </div>
        </div>

        {/* Featured Spotlight: Immediate Next Lecture Card */}
        {activeSession && (
          <div className="flex flex-col gap-2.5">
            <div className="flex items-center justify-between">
              <h2 className="text-base font-bold text-slate-900 tracking-tight">
                Current &amp; Immediate Next Lecture
              </h2>
              {activeSession.record !== 'finalized' && (
                <span className="inline-flex items-center gap-1.5 rounded-full bg-blue-50 border border-blue-200 px-2.5 py-0.5 text-xs font-semibold text-blue-700">
                  <span className="h-1.5 w-1.5 rounded-full bg-blue-600 animate-pulse" />
                  Action Required
                </span>
              )}
            </div>

            <SpotlightLectureCard session={activeSession} roster={rosters[activeSession.id] ?? []} />
          </div>
        )}

        {/* Today's Full Schedule Stack */}
        <div className="flex flex-col gap-3">
          <div className="flex items-center justify-between">
            <h2 className="text-base font-bold text-slate-900 tracking-tight">
              Scheduled Lectures for Today ({today.length})
            </h2>
          </div>

          <div className="flex flex-col gap-3">
            {today.map((s) => (
              <LectureRowCard key={s.id} session={s} roster={rosters[s.id] ?? []} />
            ))}
            {today.length === 0 && (
              <div className="bg-white p-8 rounded-xl text-center text-slate-500 border border-slate-200 shadow-xs">
                No lectures scheduled for today.
              </div>
            )}
          </div>
        </div>
      </div>
    </Page>
  );
}

// ---------------------------------------------------------------------------
// Spotlight Card for the Current/Next Lecture
// ---------------------------------------------------------------------------

function SpotlightLectureCard({ session: s, roster }: { session: LectureSession; roster: Student[] }) {
  const location = useLocation();
  const counts = markCounts(s, roster);
  const isFinal = s.record === 'finalized';
  const period = PERIODS[s.period];

  return (
    <div className="relative overflow-hidden rounded-xl bg-white border border-slate-200/90 shadow-sm p-5 sm:p-6 transition-all hover:border-slate-300">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2 mb-2">
            <span className="rounded-md bg-slate-900 text-white px-2.5 py-1 text-xs font-bold uppercase tracking-wider">
              Slot {s.period + 1} • {s.startTime || period.start} – {s.endTime || period.end}
            </span>
            <span className="rounded-md bg-slate-100 text-slate-700 border border-slate-200 px-2.5 py-1 text-xs font-semibold">
              {formatClassLabel(s.classKey)}
            </span>
            <span className="flex items-center gap-1 text-xs font-medium text-slate-600 bg-slate-50 px-2.5 py-1 rounded border border-slate-200/80">
              <MapPin className="h-3.5 w-3.5 text-slate-500" />
              {s.room} {s.batch ? `(${s.batch})` : ''}
            </span>
            {s.syncStatus === 'conflict' ? (
              <Pill tone="red">Sync Conflict</Pill>
            ) : s.pendingSync ? (
              <Pill tone="amber">Saved offline</Pill>
            ) : null}
          </div>

          <h3 className="text-xl sm:text-2xl font-bold text-slate-900 tracking-tight">
            {subjectName(s.subject)}
          </h3>
          <p className="mt-1 text-xs text-slate-500 font-medium">
            Subject Code: <span className="font-mono font-semibold text-slate-700">{s.subject}</span>
          </p>

          <div className="mt-3 flex flex-wrap items-center gap-3 text-xs text-slate-600 font-medium">
            <span className="flex items-center gap-1.5 font-semibold text-slate-900">
              <Users className="h-3.5 w-3.5 text-slate-500" />
              {roster.length} students enrolled
            </span>
            <span>•</span>
            {isFinal ? (
              <span className="text-emerald-700 font-bold flex items-center gap-1">
                <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" />
                Submitted ({counts.present} Present, {counts.absent} Absent)
              </span>
            ) : counts.unmarked === roster.length ? (
              <span className="text-rose-600 font-semibold">Attendance unsubmitted</span>
            ) : (
              <span className="text-slate-800 font-semibold">
                Draft in progress: {counts.present + counts.absent}/{roster.length} marked
              </span>
            )}
          </div>
        </div>

        <div className="shrink-0 flex items-center gap-2">
          {s.status === 'cancelled' ? (
            <span className="rounded-lg bg-slate-100 px-4 py-2 text-sm font-semibold text-slate-500 border border-slate-200">
              Lecture Cancelled
            </span>
          ) : (
            <ButtonLink
              to={`/faculty/session/${s.id}`}
              state={{ from: `${location.pathname}${location.search}`, fromTitle: "Today's Schedule" }}
              variant={isFinal ? 'secondary' : 'primary'}
              size="lg"
              className={cn(
                'w-full sm:w-auto font-semibold shadow-sm text-sm px-5 py-2.5 rounded-lg flex items-center justify-center gap-2',
                !isFinal ? 'bg-slate-900 text-white hover:bg-slate-800' : 'bg-white border border-slate-200 text-slate-800 hover:bg-slate-50',
              )}
            >
              {isFinal ? (
                <>View Attendance Record</>
              ) : (
                <>
                  <PlayCircle className="h-4 w-4" />
                  Mark Attendance
                </>
              )}
            </ButtonLink>
          )}
        </div>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Schedule Row Card
// ---------------------------------------------------------------------------

function LectureRowCard({ session: s, roster }: { session: LectureSession; roster: Student[] }) {
  const location = useLocation();
  const { cancelSession } = useApp();
  const toast = useToast();
  const [cancelOpen, setCancelOpen] = useState(false);
  const [cancelReason, setCancelReason] = useState('');
  const [cancelling, setCancelling] = useState(false);

  const counts = markCounts(s, roster);
  const period = PERIODS[s.period];
  const isFinal = s.record === 'finalized';

  const handleCancel = async () => {
    if (!cancelReason.trim()) return;
    setCancelling(true);
    try {
      await cancelSession(s.id, cancelReason.trim());
      setCancelOpen(false);
      setCancelReason('');
      toast('Lecture cancelled. Logged with reason.', 'warning');
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Failed to cancel lecture.', 'warning');
    } finally {
      setCancelling(false);
    }
  };

  return (
    <>
      <div className={cn(
        'flex flex-col lg:flex-row items-stretch lg:items-center justify-between p-4 sm:p-5 rounded-xl bg-white shadow-xs border border-slate-200/90 gap-4 transition-all hover:border-slate-300',
        s.status === 'cancelled' && 'opacity-60 bg-slate-50',
      )}>
        <div className="flex flex-col sm:flex-row sm:items-center gap-4 sm:gap-6 min-w-0">
          {/* Time & Room block */}
          <div className="flex flex-col items-start min-w-[130px] shrink-0">
            <span className="text-[11px] uppercase font-bold text-slate-400">
              Slot {s.period + 1}
            </span>
            <span className="text-sm font-bold text-slate-900">
              {s.startTime || period.start} – {s.endTime || period.end}
            </span>
            <span className="inline-flex items-center gap-1 text-xs text-slate-500 mt-0.5 font-medium">
              <MapPin className="h-3.5 w-3.5 text-slate-400" /> {s.room} {s.batch && `(${s.batch})`}
            </span>
          </div>

          {/* Subject & Attendance metadata */}
          <div className="flex flex-col gap-1 min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <span className="text-sm sm:text-base font-semibold text-slate-900 truncate">
                {s.subject} {subjectName(s.subject)}
              </span>
              <span className="px-2 py-0.5 rounded bg-slate-100 text-slate-700 text-xs font-semibold border border-slate-200">
                {formatClassLabel(s.classKey)}
              </span>
              <SessionPill status={s.status} />
              {s.record && <RecordPill state={s.record} />}
            </div>

            <div className="flex items-center gap-2.5 flex-wrap text-xs text-slate-500 font-medium">
              {s.status !== 'cancelled' ? (
                <>
                  <span className="flex items-center gap-1 font-semibold text-slate-800">
                    <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" />
                    {counts.present} / {roster.length} Present ({roster.length > 0 ? ((counts.present / roster.length) * 100).toFixed(1) : 0}%)
                  </span>
                  <span>•</span>
                  <span>{counts.absent} Absent</span>
                  {counts.unmarked > 0 && (
                    <>
                      <span>•</span>
                      <span className="text-rose-600 font-medium">{counts.unmarked} Unmarked</span>
                    </>
                  )}
                </>
              ) : (
                <span className="text-rose-600 font-medium italic">
                  Cancelled: {s.cancelReason || 'Administrative cancellation'}
                </span>
              )}
            </div>
          </div>
        </div>

        {/* Actions block */}
        <div className="flex items-center gap-2 shrink-0 self-end lg:self-center">
          {s.status !== 'cancelled' ? (
            <>
              <ButtonLink
                to={`/faculty/session/${s.id}`}
                state={{ from: `${location.pathname}${location.search}`, fromTitle: "Today's Schedule" }}
                variant={isFinal ? 'secondary' : 'primary'}
                size="md"
                className={cn(
                  'text-xs sm:text-sm font-semibold px-4 py-2 rounded-lg shadow-xs',
                  !isFinal ? 'bg-slate-900 text-white hover:bg-slate-800' : 'bg-white border border-slate-200 text-slate-800 hover:bg-slate-50',
                )}
              >
                {isFinal ? 'View Summary' : 'Mark Attendance'}
              </ButtonLink>
              {!isFinal && (
                <button
                  type="button"
                  onClick={() => setCancelOpen(true)}
                  className="px-3 py-2 rounded-lg text-xs font-medium text-rose-600 hover:bg-rose-50 transition-colors"
                >
                  Cancel Lecture
                </button>
              )}
            </>
          ) : (
            <span className="text-xs uppercase tracking-wider text-slate-400 font-semibold px-2 py-1">
              Concluded
            </span>
          )}
        </div>
      </div>

      {/* Cancel Lecture Modal */}
      {cancelOpen && (
        <Dialog
          open={cancelOpen}
          onClose={() => setCancelOpen(false)}
          title="Cancel Scheduled Lecture"
          footer={
            <div className="flex gap-2">
              <Button variant="ghost" onClick={() => setCancelOpen(false)}>Back</Button>
              <Button variant="danger" onClick={handleCancel} disabled={cancelling || !cancelReason.trim()}>
                {cancelling ? 'Cancelling…' : 'Confirm Cancellation'}
              </Button>
            </div>
          }
        >
          <div className="space-y-3">
            <p className="text-sm text-ink-700">
              Cancelling this lecture will log an institutional cancellation entry. Please provide a statutory reason (e.g., official holiday, faculty leave, symposium).
            </p>
            <Field label="Reason for cancellation" required>
              {(id) => (
                <Textarea
                  id={id}
                  value={cancelReason}
                  onChange={(e) => setCancelReason(e.target.value)}
                  placeholder="e.g. Conduct of University Practical Exams"
                />
              )}
            </Field>
          </div>
        </Dialog>
      )}
    </>
  );
}
