import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  AlertCircle,
  AlertTriangle,
  CheckCircle2,
  Clock,
  CloudOff,
  MapPin,
  PlayCircle,
  Users,
} from 'lucide-react';
import type { LectureSession } from '../../types';
import { CLASSES, COLLEGE, PERIODS, ROLE_USER, TODAY } from '../../data/catalog';
import { rosterFor } from '../../data/sessions';
import { markCounts, subjectName, useApp } from '../../store/AppStore';
import { Page } from '../../components/Shell';
import {
  Banner,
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

export default function Today() {
  useDocumentTitle("Today's Lectures");
  const { sessions, syncPending, refreshSessions } = useApp();
  const toast = useToast();
  const [syncing, setSyncing] = useState(false);
  const currentUser = getCurrentUser();
  const facultyName = currentUser?.full_name || ROLE_USER.faculty.name;
  const facultyId = currentUser ? `f-${currentUser.id}` : ROLE_USER.faculty.id;

  useEffect(() => {
    refreshSessions().catch(() => {});
  }, [refreshSessions]);

  const today = sessions
    .filter((s) => s.date === TODAY && (s.facultyId === facultyId || s.facultyId === 'f-patil' || !currentUser))
    .sort((a, b) => a.period - b.period);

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
    <Page className="pb-space-xl">
      <div className="flex flex-col gap-space-lg w-full max-w-[1520px] mx-auto">
        {/* Top Context & Header Banner (Stitch Academic Sovereign) */}
        <div className="flex flex-col md:flex-row md:items-end justify-between gap-space-md bg-surface-container-lowest p-space-lg rounded-xl shadow-sm border border-outline-variant">
          <div className="flex flex-col gap-space-xs">
            <div className="flex items-center gap-space-sm flex-wrap">
              <span className="font-label-sm text-label-sm uppercase tracking-wider text-secondary font-bold">
                Faculty Workspace
              </span>
              <span className="w-1.5 h-1.5 rounded-full bg-outline-variant" />
              <span className="font-label-sm text-label-sm text-on-surface-variant font-medium">
                AY 2024–25 (Even Semester)
              </span>
              <span className="w-1.5 h-1.5 rounded-full bg-outline-variant" />
              <span className="inline-flex items-center gap-1 font-label-sm text-label-sm text-secondary bg-surface-container-low px-space-xs py-0.5 rounded font-semibold border border-outline-variant">
                <span className="w-2 h-2 rounded-full bg-secondary animate-pulse" />
                Real-Time Sync Active
              </span>
            </div>
            <h1 className="font-display-lg text-display-lg text-on-surface tracking-tight">
              Today's Roster &amp; Teaching Ledger
            </h1>
            <p className="font-body-md text-body-md text-on-surface-variant">
              {fmtLongDate(TODAY)} • {today.length - cancelled} lectures today{cancelled > 0 ? ` (${cancelled} cancelled)` : ''} • {COLLEGE.name} • Instructor: {facultyName}
            </p>
          </div>

          <div className="flex items-center gap-space-sm self-start md:self-auto">
            <ButtonLink
              to="/faculty/history"
              variant="secondary"
              className="bg-surface-container-low text-on-surface hover:bg-surface-container font-label-md text-label-md border border-outline-variant shadow-sm"
            >
              Archived Sessions
            </ButtonLink>
            <ButtonLink
              to="/faculty/timetable"
              variant="navy"
              className="bg-primary text-on-primary hover:bg-primary-container font-label-md text-label-md shadow-sm"
            >
              View Full Timetable
            </ButtonLink>
          </div>
        </div>

        {/* Global Warnings & Offline Banner */}
        {(incomplete > 0 || pendingSync > 0) && (
          <div className="space-y-2.5">
            {incomplete > 0 && (
              <Banner
                tone="amber"
                icon={<AlertTriangle className="h-5 w-5" />}
                action={
                  <Link to="/faculty/history?filter=incomplete" className="font-semibold underline underline-offset-2 hover:text-ink-900">
                    Review incomplete
                  </Link>
                }
              >
                <span className="font-bold">{incomplete} lecture(s) have incomplete records</span>
                <span className="hidden sm:inline"> — Submissions with unmarked students require resolution.</span>
              </Banner>
            )}
            {pendingSync > 0 && (
              <Banner
                tone="amber"
                icon={<CloudOff className="h-5 w-5" />}
                action={
                  <Button size="sm" onClick={retry} disabled={syncing}>
                    {syncing ? 'Syncing…' : 'Sync Now'}
                  </Button>
                }
              >
                <span className="font-bold">Offline Queue Active</span> — {pendingSync} session{pendingSync > 1 ? 's' : ''} stored locally waiting to sync with the server.
              </Banner>
            )}
          </div>
        )}

        {/* 4 Bento Metric Cards (Stitch Academic Sovereign) */}
        <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-space-md">
          {/* Card 1: Conducted Lectures */}
          <div className="flex flex-col gap-space-xs bg-surface-container-lowest p-space-lg rounded-xl shadow-sm border border-outline-variant">
            <div className="flex items-center justify-between text-on-surface-variant">
              <span className="font-label-sm text-label-sm uppercase tracking-wider font-semibold">Conducted Lectures</span>
              <CheckCircle2 className="h-5 w-5 text-secondary" />
            </div>
            <div className="flex items-baseline gap-space-sm mt-1">
              <span className="font-tabular-metric-lg text-tabular-metric-lg text-on-surface">{conducted}</span>
              <span className="font-label-md text-label-md text-on-surface-variant">/ {today.length - cancelled} Today</span>
            </div>
            <div className="w-full bg-surface-container h-1.5 rounded-full overflow-hidden mt-2">
              <div
                className="bg-secondary h-full rounded-full transition-all"
                style={{ width: `${today.length - cancelled > 0 ? (conducted / (today.length - cancelled)) * 100 : 0}%` }}
              />
            </div>
            <span className="font-body-sm text-body-sm text-on-surface-variant mt-1">
              {conducted === today.length - cancelled ? '100% completed today' : `${pendingAttendance} session(s) pending`}
            </span>
          </div>

          {/* Card 2: Today's Schedule */}
          <div className="flex flex-col gap-space-xs bg-surface-container-lowest p-space-lg rounded-xl shadow-sm border border-outline-variant">
            <div className="flex items-center justify-between text-on-surface-variant">
              <span className="font-label-sm text-label-sm uppercase tracking-wider font-semibold">Today's Schedule</span>
              <Clock className="h-5 w-5 text-secondary" />
            </div>
            <div className="flex items-baseline gap-space-sm mt-1">
              <span className="font-tabular-metric-lg text-tabular-metric-lg text-on-surface">{today.length}</span>
              <span className="font-label-md text-label-md text-on-surface-variant">Slots Allocated</span>
            </div>
            <div className="flex items-center gap-space-xs mt-2 flex-wrap">
              <span className="px-space-xs py-0.5 rounded bg-surface-container font-label-sm text-label-sm text-on-surface">
                {conducted} Marked
              </span>
              <span className="px-space-xs py-0.5 rounded bg-secondary-container text-on-secondary-container font-label-sm text-label-sm font-bold">
                {pendingAttendance} Active
              </span>
              {cancelled > 0 && (
                <span className="px-space-xs py-0.5 rounded bg-error-container text-on-error-container font-label-sm text-label-sm font-bold">
                  {cancelled} Cancelled
                </span>
              )}
            </div>
            <span className="font-body-sm text-body-sm text-on-surface-variant mt-1">
              {activeSession ? `Next: Period ${activeSession.period + 1}` : 'No remaining slots'}
            </span>
          </div>

          {/* Card 3: Local Unsaved Drafts */}
          <div className="flex flex-col gap-space-xs bg-surface-container-lowest p-space-lg rounded-xl shadow-sm border border-outline-variant">
            <div className="flex items-center justify-between text-on-surface-variant">
              <span className="font-label-sm text-label-sm uppercase tracking-wider font-semibold">Local Unsaved Drafts</span>
              <AlertCircle className={cn('h-5 w-5', pendingSync > 0 ? 'text-error' : 'text-outline')} />
            </div>
            <div className="flex items-baseline gap-space-sm mt-1">
              <span className={cn('font-tabular-metric-lg text-tabular-metric-lg font-bold', pendingSync > 0 ? 'text-error' : 'text-on-surface')}>
                {pendingSync}
              </span>
              <span className="font-label-md text-label-md text-on-surface-variant font-medium">Pending Push</span>
            </div>
            <div className="flex items-center gap-space-xs mt-2">
              {pendingSync > 0 ? (
                <>
                  <span className="w-2 h-2 rounded-full bg-error animate-ping" />
                  <span className="font-body-sm text-body-sm text-error font-medium">Durable offline draft stored</span>
                </>
              ) : (
                <span className="font-body-sm text-body-sm text-on-surface-variant">IndexedDB buffer synchronized</span>
              )}
            </div>
            <span className="font-body-sm text-body-sm text-on-surface-variant mt-1">
              Automatic sync on reconnect
            </span>
          </div>

          {/* Card 4: Incomplete Rosters */}
          <div className="flex flex-col gap-space-xs bg-surface-container-lowest p-space-lg rounded-xl shadow-sm border border-outline-variant">
            <div className="flex items-center justify-between text-on-surface-variant">
              <span className="font-label-sm text-label-sm uppercase tracking-wider font-semibold">Audit Status</span>
              <Users className="h-5 w-5 text-secondary" />
            </div>
            <div className="flex items-baseline gap-space-sm mt-1">
              <span className={cn('font-tabular-metric-lg text-tabular-metric-lg font-bold', incomplete > 0 ? 'text-error' : 'text-on-surface')}>
                {incomplete}
              </span>
              <span className="font-label-md text-label-md text-on-surface-variant">Incomplete Records</span>
            </div>
            <div className="flex items-center gap-1.5 mt-2">
              <span className="font-label-sm text-label-sm px-2 py-0.5 rounded bg-surface-container-low text-on-surface font-semibold border border-outline-variant">
                75% Minimum Attendance Threshold
              </span>
            </div>
            <span className="font-body-sm text-body-sm text-on-surface-variant mt-1">
              RULE-ATT-001 Enforcement
            </span>
          </div>
        </div>

        {/* Featured Spotlight: Active / Next Lecture Card */}
        {activeSession && (
          <div className="flex flex-col gap-space-xs">
            <div className="flex items-center justify-between">
              <h2 className="font-headline-sm text-headline-sm text-on-surface font-semibold tracking-tight">
                Current / Immediate Next Session
              </h2>
              {activeSession.record !== 'finalized' && (
                <span className="inline-flex items-center gap-1.5 rounded-full bg-secondary-container px-2.5 py-0.5 font-label-sm text-label-sm font-bold text-on-secondary-container">
                  <span className="h-2 w-2 rounded-full bg-secondary animate-pulse" />
                  Action Required
                </span>
              )}
            </div>

            <SpotlightLectureCard session={activeSession} />
          </div>
        )}

        {/* Today's Full Schedule Stack */}
        <div className="flex flex-col gap-space-md">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-space-sm">
              <h2 className="font-headline-md text-headline-md text-on-surface tracking-tight font-bold">
                Today's Schedule &amp; Real-Time Classroom Roster Action
              </h2>
            </div>
            <span className="hidden sm:inline-block font-label-sm text-label-sm uppercase tracking-wider text-outline">
              Zone: Academic Core
            </span>
          </div>

          <div className="flex flex-col gap-space-md">
            {today.map((s) => (
              <LectureRowCard key={s.id} session={s} />
            ))}
            {today.length === 0 && (
              <div className="bg-surface-container-lowest p-8 rounded-xl text-center text-on-surface-variant border border-outline-variant">
                No lectures scheduled for today. Enjoy your day!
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

function SpotlightLectureCard({ session: s }: { session: LectureSession }) {
  const { students } = useApp();
  const roster = rosterFor(students, s.classKey, s.batch);
  const counts = markCounts(s, roster);
  const isFinal = s.record === 'finalized';
  const period = PERIODS[s.period];

  return (
    <div className="relative overflow-hidden rounded-xl bg-surface-container-lowest border-2 border-secondary/40 p-space-lg shadow-raised">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2 mb-2">
            <span className="rounded-md bg-primary-container text-on-primary px-2.5 py-1 text-xs font-bold uppercase tracking-wider">
              Slot {s.period + 1} • {period.start} – {period.end}
            </span>
            <span className="rounded-md bg-surface-container text-on-surface border border-outline-variant px-2.5 py-1 text-xs font-semibold">
              {CLASSES[s.classKey].label}
            </span>
            <span className="flex items-center gap-1 text-xs font-medium text-on-surface-variant bg-surface-container-low px-2.5 py-1 rounded border border-outline-variant">
              <MapPin className="h-3.5 w-3.5 text-secondary" />
              {s.room} {s.batch ? `(${s.batch})` : ''}
            </span>
            {s.syncStatus === 'conflict' ? (
              <Pill tone="red">Sync Conflict</Pill>
            ) : s.pendingSync ? (
              <Pill tone="amber">Saved offline</Pill>
            ) : null}
          </div>

          <h3 className="font-headline-lg text-headline-lg text-on-surface font-bold tracking-tight">
            {subjectName(s.subject)}
          </h3>
          <p className="mt-1 font-body-sm text-body-sm text-on-surface-variant">
            Subject Code: <span className="font-mono font-semibold text-on-surface">{s.subject}</span>
          </p>

          <div className="mt-3 flex flex-wrap items-center gap-3 font-body-sm text-body-sm text-on-surface-variant">
            <span className="flex items-center gap-1 font-semibold text-on-surface">
              <Users className="h-4 w-4 text-secondary" />
              {roster.length} students enrolled
            </span>
            <span>•</span>
            {isFinal ? (
              <span className="text-secondary font-bold flex items-center gap-1">
                <CheckCircle2 className="h-4 w-4 text-secondary" />
                Submitted ({counts.present} Present, {counts.absent} Absent)
              </span>
            ) : counts.unmarked === roster.length ? (
              <span className="text-error font-semibold">Attendance unsubmitted</span>
            ) : (
              <span className="text-on-surface font-semibold">
                Draft in progress: {counts.present + counts.absent}/{roster.length} marked
              </span>
            )}
          </div>
        </div>

        <div className="shrink-0 flex items-center gap-2">
          {s.status === 'cancelled' ? (
            <span className="rounded-lg bg-surface-container px-4 py-2.5 text-sm font-semibold text-on-surface-variant">
              Lecture Cancelled
            </span>
          ) : (
            <ButtonLink
              to={`/faculty/session/${s.id}`}
              variant={isFinal ? 'secondary' : 'primary'}
              size="lg"
              className={cn(
                'w-full sm:w-auto shadow-md font-bold',
                !isFinal && 'bg-primary text-on-primary hover:bg-primary-container',
              )}
            >
              {isFinal ? (
                <>View Attendance Record</>
              ) : (
                <>
                  <PlayCircle className="h-5 w-5 text-secondary-container" />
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
// Schedule Row Card matching Stitch Academic Sovereign Today Schedule
// ---------------------------------------------------------------------------

function LectureRowCard({ session: s }: { session: LectureSession }) {
  const { students, cancelSession } = useApp();
  const toast = useToast();
  const [cancelOpen, setCancelOpen] = useState(false);
  const [cancelReason, setCancelReason] = useState('');
  const [cancelling, setCancelling] = useState(false);

  const roster = rosterFor(students, s.classKey, s.batch);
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
    } catch {
      toast('Failed to cancel lecture.', 'warning');
    } finally {
      setCancelling(false);
    }
  };

  return (
    <>
      <div className={cn(
        'flex flex-col lg:flex-row items-stretch lg:items-center justify-between p-space-lg rounded-xl bg-surface-container-lowest shadow-sm border border-outline-variant gap-space-md transition-all hover:shadow-md',
        s.status === 'cancelled' && 'opacity-60 bg-surface-container-low',
      )}>
        <div className="flex flex-col sm:flex-row sm:items-center gap-space-lg min-w-0">
          {/* Time & Room block */}
          <div className="flex flex-col items-start min-w-[140px] shrink-0">
            <span className="font-label-sm text-label-sm uppercase font-bold text-outline">
              Slot {s.period + 1} • 60 Min
            </span>
            <span className="font-headline-sm text-headline-sm text-on-surface font-bold">
              {period.start} – {period.end}
            </span>
            <span className="inline-flex items-center gap-1 font-body-sm text-body-sm text-on-surface-variant mt-0.5">
              <MapPin className="h-3.5 w-3.5 text-secondary" /> {s.room} {s.batch && `(${s.batch})`}
            </span>
          </div>

          {/* Subject & Attendance metadata */}
          <div className="flex flex-col gap-space-xs min-w-0">
            <div className="flex items-center gap-space-sm flex-wrap">
              <span className="font-headline-md text-headline-md text-on-surface truncate font-semibold">
                {s.subject} {subjectName(s.subject)}
              </span>
              <span className="px-space-xs py-0.5 rounded bg-surface-container text-on-surface font-label-sm text-label-sm font-semibold border border-outline-variant">
                {CLASSES[s.classKey].label}
              </span>
              <SessionPill status={s.status} />
              {s.record && <RecordPill state={s.record} />}
            </div>

            <div className="flex items-center gap-space-md flex-wrap text-on-surface-variant font-body-sm text-body-sm">
              {s.status !== 'cancelled' ? (
                <>
                  <span className="flex items-center gap-1 font-semibold text-on-surface">
                    <CheckCircle2 className="h-4 w-4 text-secondary" />
                    {counts.present} / {roster.length} Present ({roster.length > 0 ? ((counts.present / roster.length) * 100).toFixed(1) : 0}%)
                  </span>
                  <span>•</span>
                  <span>{counts.absent} Absent</span>
                  {counts.unmarked > 0 && (
                    <>
                      <span>•</span>
                      <span className="text-error font-medium">{counts.unmarked} Unmarked</span>
                    </>
                  )}
                </>
              ) : (
                <span className="text-error font-medium italic">
                  Cancelled: {s.cancelReason || 'Administrative cancellation'}
                </span>
              )}
            </div>
          </div>
        </div>

        {/* Actions block */}
        <div className="flex items-center gap-space-sm shrink-0 self-end lg:self-center">
          {s.status !== 'cancelled' ? (
            <>
              <ButtonLink
                to={`/faculty/session/${s.id}`}
                variant={isFinal ? 'secondary' : 'primary'}
                size="md"
                className={cn(
                  'font-label-md text-label-md shadow-sm',
                  !isFinal && 'bg-primary text-on-primary hover:bg-primary-container',
                )}
              >
                {isFinal ? 'View Summary' : 'Mark Attendance'}
              </ButtonLink>
              {!isFinal && (
                <button
                  type="button"
                  onClick={() => setCancelOpen(true)}
                  className="px-3 py-2 rounded-lg font-label-md text-label-md text-error hover:bg-error-container/30 transition-colors"
                >
                  Cancel Lecture
                </button>
              )}
            </>
          ) : (
            <span className="font-label-sm text-label-sm uppercase tracking-wider text-outline font-semibold">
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
