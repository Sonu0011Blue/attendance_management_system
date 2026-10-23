import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  AlertCircle,
  AlertTriangle,
  Calendar,
  CheckCircle2,
  Clock,
  CloudOff,
  MapPin,
  PlayCircle,
  Users,
} from 'lucide-react';
import type { LectureSession } from '../../types';
import { CLASSES, COLLEGE, NOW, PERIODS, ROLE_USER, TODAY } from '../../data/catalog';
import { rosterFor } from '../../data/sessions';
import { markCounts, subjectName, useApp } from '../../store/AppStore';
import { AccountMenu, NotificationBell, Page } from '../../components/Shell';
import {
  AmsMark,
  Banner,
  Button,
  ButtonLink,
  Card,
  Dialog,
  Field,
  KpiCard,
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
  const hour = NOW.getHours();
  const greeting = hour < 12 ? 'Good morning' : hour < 17 ? 'Good afternoon' : 'Good evening';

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
    <>
      {/* Mobile Faculty App Bar */}
      <div className="flex items-center gap-3 bg-navy px-4 py-3 text-white md:hidden shadow-xs">
        <AmsMark />
        <div className="min-w-0 flex-1">
          <div className="text-[15px] font-bold leading-tight">{COLLEGE.short}</div>
          <div className="truncate text-xs text-white/80">Faculty · {COLLEGE.departmentShort}</div>
        </div>
        <NotificationBell role="faculty" dark />
        <AccountMenu role="faculty" compact dark />
      </div>

      <Page className="!max-w-[1180px] !px-4 !pt-5 sm:!px-8">
        {/* Page Header */}
        <div className="mb-6">
          <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-ink-500">
            <Calendar className="h-3.5 w-3.5 text-accent" />
            <span>{fmtLongDate(TODAY)} · Academic Term 2026–27</span>
          </div>
          <h1 className="mt-1.5 text-2xl font-bold tracking-tight text-ink-900 sm:text-[32px]">
            {greeting}, {facultyName}
          </h1>
          <p className="mt-1 text-[15px] text-ink-600">
            {today.length - cancelled} lectures today{cancelled > 0 ? ` · ${cancelled} cancelled` : ''} · Government College of Engineering, Kolhapur
          </p>
        </div>

        {/* Global Warnings & Offline Banner */}
        <div className="mb-6 space-y-2.5">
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

        {/* KPI Overview Grid */}
        <div className="grid grid-cols-2 gap-3.5 sm:grid-cols-4 mb-7">
          <KpiCard
            label="Today's Lectures"
            value={today.length - cancelled}
            suffix={`of ${today.length}`}
            icon={<Clock className="h-5 w-5" />}
          >
            {cancelled > 0 ? (
              <span className="text-bad-text font-semibold">{cancelled} cancelled</span>
            ) : (
              <span className="text-ok-text font-semibold">All scheduled</span>
            )}
          </KpiCard>

          <KpiCard
            label="Pending Attendance"
            value={pendingAttendance}
            valueTone={pendingAttendance > 0 ? 'amber' : 'green'}
            icon={<AlertCircle className="h-5 w-5" />}
          >
            <span>{pendingAttendance === 0 ? 'All submitted' : 'Requires marking'}</span>
          </KpiCard>

          <KpiCard
            label="Finalized & Synced"
            value={conducted}
            valueTone="green"
            icon={<CheckCircle2 className="h-5 w-5" />}
          >
            <span>Conducted lectures</span>
          </KpiCard>

          <KpiCard
            label="Incomplete Roster"
            value={incomplete}
            valueTone={incomplete > 0 ? 'red' : undefined}
            icon={<Users className="h-5 w-5" />}
          >
            <span>{incomplete === 0 ? 'Zero unrecorded' : 'Need student marks'}</span>
          </KpiCard>
        </div>

        {/* Featured Spotlight: Active / Next Lecture Card */}
        {activeSession && (
          <div className="mb-8">
            <div className="mb-2.5 flex items-center justify-between">
              <h2 className="text-sm font-bold uppercase tracking-wider text-ink-500">
                Current / Next Lecture
              </h2>
              {activeSession.record !== 'finalized' && (
                <span className="inline-flex items-center gap-1.5 rounded-full bg-accent-soft px-2.5 py-0.5 text-xs font-bold text-accent">
                  <span className="h-2 w-2 rounded-full bg-accent animate-pulse" />
                  Action Required
                </span>
              )}
            </div>

            <SpotlightLectureCard session={activeSession} />
          </div>
        )}

        {/* Today's Full Schedule */}
        <div className="mb-4 flex items-center justify-between">
          <h2 className="text-lg font-bold text-ink-900">Today's Lecture Schedule</h2>
          <span className="text-xs text-ink-500 font-medium">
            {today.length} period{today.length === 1 ? '' : 's'} allocated
          </span>
        </div>

        <div className="grid gap-3.5 sm:grid-cols-2">
          {today.map((s) => (
            <LectureCard key={s.id} session={s} />
          ))}
          {today.length === 0 && (
            <div className="col-span-2">
              <Card className="p-8 text-center text-ink-500">
                No lectures scheduled for today. Enjoy your day!
              </Card>
            </div>
          )}
        </div>
      </Page>
    </>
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
    <Card className="border-2 border-accent/30 bg-gradient-to-r from-white via-white to-accent-soft/30 p-5 sm:p-6 shadow-raised">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2 mb-1.5">
            <span className="rounded-md bg-navy px-2 py-0.5 text-xs font-bold text-white uppercase tracking-wider">
              Period {s.period + 1} · {period.start} – {period.end}
            </span>
            <span className="rounded-md bg-surface-subtle border border-line px-2 py-0.5 text-xs font-semibold text-ink-700">
              {CLASSES[s.classKey].label}
            </span>
            <span className="flex items-center gap-1 text-xs font-medium text-ink-600">
              <MapPin className="h-3.5 w-3.5 text-ink-400" />
              {s.room} {s.batch ? `(${s.batch})` : ''}
            </span>
            {s.syncStatus === 'conflict' ? (
              <Pill tone="red">Sync Conflict</Pill>
            ) : s.pendingSync ? (
              <Pill tone="amber">Saved offline</Pill>
            ) : null}
          </div>

          <h3 className="text-xl font-bold text-ink-900 sm:text-2xl leading-tight">
            {subjectName(s.subject)}
          </h3>
          <p className="mt-1 text-xs font-medium text-ink-500">
            Subject Code: <span className="font-mono font-semibold text-ink-700">{s.subject}</span>
          </p>

          <div className="mt-3 flex flex-wrap items-center gap-3 text-xs text-ink-600">
            <span className="flex items-center gap-1 font-semibold text-ink-800">
              <Users className="h-4 w-4 text-ink-400" />
              {roster.length} students enrolled
            </span>
            <span>•</span>
            {isFinal ? (
              <span className="text-ok-text font-bold flex items-center gap-1">
                <CheckCircle2 className="h-3.5 w-3.5" />
                Submitted ({counts.present} Present, {counts.absent} Absent)
              </span>
            ) : counts.unmarked === roster.length ? (
              <span className="text-warn-text font-semibold">Attendance not yet submitted</span>
            ) : (
              <span className="text-ink-700 font-semibold">
                Draft in progress: {counts.present + counts.absent}/{roster.length} marked
              </span>
            )}
          </div>
        </div>

        <div className="shrink-0 flex items-center gap-2">
          {s.status === 'cancelled' ? (
            <span className="rounded-lg bg-surface-subtle px-4 py-2.5 text-sm font-semibold text-ink-500">
              Lecture Cancelled
            </span>
          ) : (
            <ButtonLink
              to={`/faculty/session/${s.id}`}
              variant={isFinal ? 'secondary' : 'primary'}
              size="lg"
              className="w-full sm:w-auto shadow-sm"
            >
              {isFinal ? (
                <>View Attendance Record</>
              ) : (
                <>
                  <PlayCircle className="h-5 w-5" />
                  Mark Attendance
                </>
              )}
            </ButtonLink>
          )}
        </div>
      </div>
    </Card>
  );
}

// ---------------------------------------------------------------------------
// Standard Lecture Card for the Schedule Grid
// ---------------------------------------------------------------------------

function LectureCard({ session: s }: { session: LectureSession }) {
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
      <Card className={cn('p-5 flex flex-col justify-between transition-all', s.status === 'cancelled' && 'opacity-70 bg-surface/80')} hoverable>
        <div>
          {/* Header row: Period Time & Status Pill */}
          <div className="flex items-start justify-between gap-2 mb-2">
            <div>
              <span className="text-xs font-bold uppercase tracking-wider text-navy">
                Period {s.period + 1}
              </span>
              <div className="text-sm font-semibold tabular-nums text-ink-900">
                {period.start} – {period.end}
              </div>
            </div>
            <div className="flex items-center gap-1.5 flex-wrap">
              <SessionPill status={s.status} />
              {s.record && <RecordPill state={s.record} />}
              {s.syncStatus === 'conflict' ? (
                <Pill tone="red">Sync Conflict</Pill>
              ) : s.pendingSync ? (
                <Pill tone="amber">Saved offline</Pill>
              ) : null}
            </div>
          </div>

          {/* Subject title & Class */}
          <h4 className="text-base font-bold text-ink-900 leading-snug">
            {subjectName(s.subject)}
          </h4>
          <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-ink-600">
            <span className="font-semibold text-ink-800">{CLASSES[s.classKey].label}</span>
            <span>•</span>
            <span className="flex items-center gap-1">
              <MapPin className="h-3 w-3 text-ink-400" />
              {s.room} {s.batch && `(${s.batch})`}
            </span>
            <span>•</span>
            <span>{roster.length} students</span>
          </div>

          {/* Attendance metrics pill summary */}
          {s.status !== 'cancelled' && (
            <div className="mt-3.5 flex items-center gap-2 text-xs">
              <span className="rounded bg-ok-fill px-2 py-0.5 font-bold text-ok-text ring-1 ring-inset ring-ok-ring">
                {counts.present} Present
              </span>
              <span className="rounded bg-bad-fill px-2 py-0.5 font-bold text-bad-text ring-1 ring-inset ring-bad-ring">
                {counts.absent} Absent
              </span>
              {counts.unmarked > 0 && (
                <span className="rounded bg-warn-fill px-2 py-0.5 font-bold text-warn-text ring-1 ring-inset ring-warn-ring">
                  {counts.unmarked} Unmarked
                </span>
              )}
            </div>
          )}

          {s.cancelReason && (
            <div className="mt-2 text-xs text-bad-text italic">
              Reason: {s.cancelReason}
            </div>
          )}
        </div>

        {/* Action row */}
        <div className="mt-4 pt-3 border-t border-line flex items-center justify-between gap-2">
          {s.status === 'cancelled' ? (
            <span className="text-xs font-semibold text-ink-400">Cancelled lecture</span>
          ) : (
            <>
              <ButtonLink
                to={`/faculty/session/${s.id}`}
                variant={isFinal ? 'secondary' : 'primary'}
                size="sm"
              >
                {isFinal ? 'Review Attendance' : 'Mark Attendance'}
              </ButtonLink>
              {!isFinal && (
                <button
                  type="button"
                  onClick={() => setCancelOpen(true)}
                  className="text-xs font-semibold text-bad-text hover:underline"
                >
                  Cancel Lecture
                </button>
              )}
            </>
          )}
        </div>
      </Card>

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
