import { useEffect, useRef, useState, type ComponentType, type ReactNode } from 'react';
import { NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import {
  Bell,
  CalendarDays,
  CheckCircle2,
  Clock,
  CloudOff,
  FileText,
  Home,
  LayoutGrid,
  LogOut,
  Menu,
  Pencil,
  Shield,
  ShieldCheck,
  Users,
  X,
  BarChart3,
  AlertTriangle,
} from 'lucide-react';
import type { Role } from '../types';
import { COLLEGE, ROLE_USER } from '../data/catalog';
import { useApp } from '../store/AppStore';
import { getAllPendingOperations } from '../lib/offlineStorage';
import { getCurrentUser } from '../lib/api';
import { cn, fmtDayMonth } from '../lib/format';
import { Avatar, Banner, Button, Dialog, Logo } from './ui';
import { MfaSettingsModal } from './MfaSettingsModal';

interface NavItem {
  to: string;
  label: string;
  icon: ComponentType<{ className?: string }>;
  end?: boolean;
  badge?: number;
  section?: string;
}

export const ROLE_HOME: Record<Role, string> = {
  faculty: '/faculty',
  hod: '/hod',
  admin: '/admin',
  principal: '/principal',
  office: '/office',
};

function useNav(role: Role): NavItem[] {
  const { corrections } = useApp();
  const pending = corrections.filter((c) => c.status === 'pending').length;
  if (role === 'faculty') {
    return [
      { to: '/faculty', label: 'Today Schedule', icon: Home, end: true, section: 'Core Workspace' },
      { to: '/faculty/timetable', label: 'Weekly Timetable', icon: CalendarDays, section: 'Core Workspace' },
      { to: '/faculty/history', label: 'Lectures Archive', icon: Clock, section: 'Core Workspace' },
      { to: '/faculty/corrections', label: 'Correction Requests', icon: Pencil, section: 'Governance & Compliance' },
    ];
  }
  if (role === 'hod') {
    return [
      { to: '/hod', label: 'Executive Dashboard', icon: LayoutGrid, end: true, section: 'Core Workspace' },
      { to: '/hod/approvals', label: 'Approvals & Leaves', icon: CheckCircle2, badge: pending, section: 'Governance & Compliance' },
      { to: '/hod/reports', label: 'Statutory Reports', icon: FileText, section: 'Governance & Compliance' },
    ];
  }
  if (role === 'principal') {
    return [
      { to: '/principal', label: 'Executive Dashboard', icon: LayoutGrid, end: true, section: 'Institutional Oversight' },
      { to: '/principal/overview', label: 'Department Analytics', icon: BarChart3, section: 'Institutional Oversight' },
      { to: '/principal/defaulters', label: 'At-Risk Monitoring', icon: AlertTriangle, section: 'Institutional Oversight' },
      { to: '/principal/reports', label: 'Statutory Reports', icon: FileText, section: 'Compliance & Audit' },
      { to: '/principal/audit', label: 'Activity & Audit Ledger', icon: Shield, section: 'Compliance & Audit' },
    ];
  }
  if (role === 'office') {
    return [
      { to: '/office', label: 'Operations Dashboard', icon: LayoutGrid, end: true, section: 'Academic Operations' },
      { to: '/office/students', label: 'Student Directory', icon: Users, section: 'Academic Operations' },
      { to: '/office/space', label: 'Space & Timetable', icon: CalendarDays, section: 'Academic Operations' },
      { to: '/office/register', label: 'Attendance Register', icon: FileText, section: 'Registry & Follow-up' },
      { to: '/office/incomplete', label: 'Incomplete Follow-Up', icon: Clock, section: 'Registry & Follow-up' },
      { to: '/office/corrections', label: 'Corrections Tracker', icon: CheckCircle2, section: 'Registry & Follow-up' },
    ];
  }
  return [
    { to: '/admin', label: 'Student Directory', icon: Users, end: true, section: 'System Administration' },
    { to: '/admin/timetable', label: 'Master Timetable', icon: CalendarDays, section: 'System Administration' },
    { to: '/admin/reports', label: 'Reports Hub', icon: FileText, section: 'Governance & Compliance' },
    { to: '/admin/audit', label: 'Compliance Audit', icon: Shield, section: 'System Administration' },
  ];
}

// ---------------------------------------------------------------------------
// Prototype role switcher (Development preview only - gated by explicit flag)
// ---------------------------------------------------------------------------

export function PreviewBar() {
  const isExplicitDevToolbar =
    !import.meta.env.PROD &&
    typeof window !== 'undefined' &&
    localStorage.getItem('ams.dev_preview_toolbar') === 'true';

  if (!isExplicitDevToolbar) {
    return null;
  }
  const { role, signIn } = useApp();
  const navigate = useNavigate();
  return (
    <div data-preview-bar className="flex h-9 items-center justify-between gap-3 bg-slate-900 px-3 text-[12px] font-medium text-slate-300 border-b border-slate-800 sm:justify-end sm:px-6">
      <div className="flex items-center gap-2">
        <span className="inline-block h-2 w-2 rounded-full bg-amber-400 animate-pulse" />
        <span className="text-slate-300 text-xs">Developer Preview Toolbar</span>
      </div>
      <div className="flex items-center gap-1.5">
        <span className="text-slate-400 mr-1 hidden sm:inline text-xs">Simulate Role:</span>
        {(['faculty', 'hod', 'admin', 'principal', 'office'] as Role[]).map((r) => (
          <button
            key={r}
            type="button"
            onClick={() => { signIn(r); navigate(ROLE_HOME[r]); }}
            className={cn(
              'h-6 rounded px-2.5 text-xs font-semibold transition-all',
              role === r ? 'bg-blue-600 text-white shadow-xs font-bold' : 'text-slate-400 hover:bg-white/10 hover:text-white',
            )}
          >
            {r === 'faculty' ? 'Faculty' : r === 'hod' ? 'HOD' : r === 'admin' ? 'Admin' : r === 'principal' ? 'Principal' : 'Office'}
          </button>
        ))}
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Notifications
// ---------------------------------------------------------------------------

interface Note { id: string; title: string; detail: string; to?: string }

function useNotes(role: Role): Note[] {
  const { corrections, sessions } = useApp();
  if (role === 'hod') {
    const pending = corrections.filter((c) => c.status === 'pending');
    return [
      ...pending.slice(0, 4).map((c) => ({
        id: c.id,
        title: `Correction awaiting approval · PRN ${c.prn.slice(-4)}`,
        detail: `Requested ${fmtDayMonth(c.requestedAt)}`,
        to: '/hod/approvals',
      })),
      { id: 'due', title: 'Monthly statutory defaulter list due', detail: "To Principal's office by month-end", to: '/hod/reports?type=defaulter' },
    ];
  }
  if (role === 'faculty') {
    const decided = corrections.filter((c) => c.facultyId === 'f-patil' && (c.status === 'approved' || c.status === 'rejected'));
    const incomplete = sessions.filter((s) => s.record === 'incomplete').length;
    return [
      ...(incomplete ? [{ id: 'inc', title: `${incomplete} lecture(s) have incomplete records`, detail: 'Mark remaining students to finalize', to: '/faculty/history?filter=incomplete' }] : []),
      ...decided.map((c) => ({ id: c.id, title: `HOD ${c.status} correction · ${c.prn.slice(-4)}`, detail: c.decisionNote ?? '', to: '/faculty/corrections' })),
    ];
  }
  if (role === 'principal') {
    return [
      { id: 'defaulters', title: 'Institutional Defaulter Monitoring', detail: 'Review students below 75% threshold', to: '/principal/defaulters' },
      { id: 'audits', title: 'Statutory compliance ledger updated', detail: 'View recent system activity and approvals', to: '/principal/audit' },
    ];
  }
  if (role === 'office') {
    return [
      { id: 'incomplete', title: 'Pending lecture filings follow-up', detail: 'Check and notify faculty for overdue attendance', to: '/office/incomplete' },
      { id: 'register', title: 'Attendance Register Ready', detail: 'Generate statutory division register', to: '/office/register' },
    ];
  }
  return [
    { id: 'imp', title: 'Import finished · TY_CSE_DivB_2026-27.xlsx', detail: '212 rows processed · 0 errors', to: '/admin/audit' },
    { id: 'clash', title: 'Timetable room clash resolved', detail: 'CS604 · TY CSE — Div B · Thu 14:15', to: '/admin/timetable' },
  ];
}

export function NotificationBell({ role }: { role: Role }) {
  const notes = useNotes(role);
  const [open, setOpen] = useState(false);
  const [seen, setSeen] = useState(role === 'admin');
  const navigate = useNavigate();
  const ref = useClickOutside<HTMLDivElement>(() => setOpen(false));
  const count = seen ? 0 : notes.length;

  return (
    <div className="relative" ref={ref}>
      <button
        type="button"
        onClick={() => { setOpen((o) => !o); setSeen(true); }}
        className="relative rounded-lg p-2 text-slate-500 hover:bg-slate-100 hover:text-slate-800 transition-colors"
        aria-label={`Notifications${count ? ` (${count} unread)` : ''}`}
      >
        <Bell className="h-5 w-5" />
        {count > 0 && (
          <span className="absolute right-1 top-1 flex h-4 min-w-[16px] items-center justify-center rounded-full bg-rose-500 text-[10px] font-bold text-white shadow-xs">
            {count}
          </span>
        )}
      </button>
      {open && (
        <div className="absolute right-0 z-40 mt-2 w-84 max-w-[calc(100vw-24px)] overflow-hidden rounded-xl border border-slate-200 bg-white text-left shadow-xl animate-in fade-in zoom-in-95 duration-100">
          <div className="flex items-center justify-between border-b border-slate-100 px-4 py-3 bg-slate-50/80">
            <span className="text-sm font-bold text-slate-900">Institutional Alerts</span>
            <span className="text-xs text-slate-500 font-medium">{notes.length} total</span>
          </div>
          <div className="max-h-80 overflow-y-auto divide-y divide-slate-100">
            {notes.length === 0 ? (
              <div className="px-4 py-8 text-center text-sm text-slate-500">You are all caught up. No pending notifications.</div>
            ) : (
              notes.map((n) => (
                <button
                  key={n.id}
                  type="button"
                  onClick={() => { setOpen(false); if (n.to) navigate(n.to); }}
                  className="block w-full px-4 py-3 text-left hover:bg-slate-50 transition-colors"
                >
                  <div className="text-sm font-semibold text-slate-800 leading-snug">{n.title}</div>
                  {n.detail && <div className="mt-0.5 text-xs text-slate-500 leading-normal">{n.detail}</div>}
                </button>
              ))
            )}
          </div>
        </div>
      )}
    </div>
  );
}

function useClickOutside<T extends HTMLElement>(onOutside: () => void) {
  const ref = useRef<T>(null);
  useEffect(() => {
    const h = (e: MouseEvent) => ref.current && !ref.current.contains(e.target as Node) && onOutside();
    document.addEventListener('mousedown', h);
    return () => document.removeEventListener('mousedown', h);
  }, [onOutside]);
  return ref;
}

const roleBadge = (role: Role) => {
  switch (role) {
    case 'principal':
      return 'PRINCIPAL';
    case 'office':
      return 'INSTITUTE OFFICE';
    case 'hod':
      return 'HOD · CSE';
    case 'admin':
      return 'ADMIN';
    default:
      return 'FACULTY';
  }
};

export function AccountMenu({ role, compact }: { role: Role; compact?: boolean }) {
  const currentUser = getCurrentUser();
  const user = currentUser
    ? {
        id: currentUser.id,
        name: currentUser.full_name || currentUser.email || ROLE_USER[role].name,
        email: currentUser.email || ROLE_USER[role].email,
        initials: (currentUser.full_name || currentUser.email || ROLE_USER[role].name)
          .split(' ')
          .map((n: string) => n[0])
          .join('')
          .slice(0, 2)
          .toUpperCase(),
      }
    : ROLE_USER[role];
  const { signOut, syncPending } = useApp();
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [confirmDiscardStep, setConfirmDiscardStep] = useState(false);
  const [pendingCount, setPendingCount] = useState(0);
  const [isLoggingOut, setIsLoggingOut] = useState(false);
  const [syncError, setSyncError] = useState<string | null>(null);

  const handleSignOutClick = async () => {
    setOpen(false);
    setSyncError(null);
    setConfirmDiscardStep(false);
    try {
      const ops = await getAllPendingOperations(user.email);
      if (ops && ops.length > 0) {
        setPendingCount(ops.length);
        setConfirmOpen(true);
        return;
      }
    } catch (err) {
      console.warn('Could not check offline operations:', err);
    }
    await signOut({ discardUnsynced: true });
    navigate('/login');
  };

  const handleSyncAndSignOut = async () => {
    setIsLoggingOut(true);
    setSyncError(null);
    try {
      await syncPending();
      const remaining = await getAllPendingOperations(user.email);
      if (remaining && remaining.length > 0) {
        setIsLoggingOut(false);
        setPendingCount(remaining.length);
        setSyncError(`Could not sync all records (${remaining.length} remaining). Check connection or discard.`);
        return;
      }
      await signOut({ discardUnsynced: true });
      setIsLoggingOut(false);
      setConfirmOpen(false);
      navigate('/login');
    } catch (err: any) {
      setIsLoggingOut(false);
      setSyncError(err?.message || 'Sync failed. Please check network connection.');
    }
  };

  const handleDiscardAndSignOut = async () => {
    if (!confirmDiscardStep) {
      setConfirmDiscardStep(true);
      return;
    }
    setIsLoggingOut(true);
    await signOut({ discardUnsynced: true });
    setIsLoggingOut(false);
    setConfirmOpen(false);
    navigate('/login');
  };
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const [mfaModalOpen, setMfaModalOpen] = useState(false);
  const ref = useClickOutside<HTMLDivElement>(() => setOpen(false));

  return (
    <div className="relative" ref={ref}>
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        className="flex items-center gap-2.5 rounded-lg p-1.5 text-left hover:bg-slate-100 transition-colors"
        aria-label="Account menu"
      >
        <Avatar initials={user.initials} className="bg-slate-900 text-white font-bold text-xs shadow-xs" />
        {!compact && (
          <span className="hidden sm:block text-left">
            <span className="block text-sm font-semibold leading-tight text-slate-900">{user.name}</span>
            <span className="mt-0.5 inline-block rounded bg-slate-100 px-1.5 py-0.2 text-[10px] font-semibold uppercase tracking-wider text-slate-600 border border-slate-200/60">
              {roleBadge(role)}
            </span>
          </span>
        )}
      </button>
      {open && (
        <div className="absolute right-0 z-40 mt-2 w-64 overflow-hidden rounded-xl border border-slate-200 bg-white shadow-xl animate-in fade-in zoom-in-95 duration-100">
          <div className="border-b border-slate-100 px-4 py-3 bg-slate-50/80">
            <div className="text-sm font-bold text-slate-900">{user.name}</div>
            <div className="text-xs text-slate-500 font-mono mt-0.5 truncate">{user.email}</div>
            <div className="mt-2 inline-block rounded bg-white text-slate-700 px-2 py-0.5 text-[11px] font-semibold border border-slate-200">
              {roleBadge(role)} · GCOE Kolhapur
            </div>
          </div>
          <div className="p-1 space-y-0.5">
            <button
              type="button"
              onClick={() => {
                setOpen(false);
                setMfaModalOpen(true);
              }}
              className="flex w-full items-center justify-between rounded-lg px-3 py-2 text-sm font-semibold text-slate-800 hover:bg-slate-100 transition-colors"
            >
              <span className="flex items-center gap-2">
                <ShieldCheck className="h-4 w-4 text-emerald-600" />
                <span>Two-Factor Auth (MFA)</span>
              </span>
              <span className="text-[10px] font-bold uppercase tracking-wider text-blue-700 px-1.5 py-0.5 rounded bg-blue-50 border border-blue-200">
                Security
              </span>
            </button>
            <button
              type="button"
              onClick={handleSignOutClick}
              className="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-sm font-semibold text-rose-600 hover:bg-rose-50 transition-colors"
            >
              <LogOut className="h-4 w-4 text-rose-500" /> Sign out
            </button>
          </div>
        </div>
      )}

      {mfaModalOpen && (
        <MfaSettingsModal open={mfaModalOpen} onClose={() => setMfaModalOpen(false)} />
      )}

      {confirmOpen && (
        <Dialog
          open={confirmOpen}
          onClose={() => !isLoggingOut && setConfirmOpen(false)}
          title={confirmDiscardStep ? 'Confirm Permanent Discard' : 'Unsynchronized Offline Records'}
          footer={
            <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
              <Button
                variant="ghost"
                onClick={() => {
                  if (confirmDiscardStep) setConfirmDiscardStep(false);
                  else setConfirmOpen(false);
                }}
                disabled={isLoggingOut}
              >
                {confirmDiscardStep ? 'Back' : 'Cancel'}
              </Button>
              <Button
                variant={confirmDiscardStep ? 'danger' : 'secondary'}
                onClick={handleDiscardAndSignOut}
                disabled={isLoggingOut}
              >
                {confirmDiscardStep ? 'Permanently Discard & Sign Out' : 'Discard & Sign Out'}
              </Button>
              {!confirmDiscardStep && (
                <Button
                  variant="primary"
                  onClick={handleSyncAndSignOut}
                  disabled={isLoggingOut}
                >
                  {isLoggingOut ? 'Syncing...' : 'Sync Now & Sign Out'}
                </Button>
              )}
            </div>
          }
        >
          <div className="space-y-3">
            {confirmDiscardStep ? (
              <>
                <Banner tone="red">
                  <strong>Permanent Data Loss:</strong> You are about to permanently discard {pendingCount} offline attendance record(s). These marks cannot be recovered.
                </Banner>
                <p className="text-sm text-ink-700">
                  Are you certain you want to delete these unsynchronized records from this browser and sign out?
                </p>
              </>
            ) : (
              <>
                <p className="text-sm text-ink-700">
                  You have <strong className="font-semibold text-ink-900">{pendingCount} attendance record{pendingCount > 1 ? 's' : ''}</strong> saved locally on this browser that have not synchronized with the college server.
                </p>
                <p className="text-sm text-ink-700">
                  If you sign out without syncing, unsynchronized attendance marks may be lost or exposed to other users on this shared computer.
                </p>
                {syncError && (
                  <Banner tone="red">{syncError}</Banner>
                )}
              </>
            )}
          </div>
        </Dialog>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Navigation Sidebars and Trays
// ---------------------------------------------------------------------------

function SideNav({
  items, onNavigate, onBeforeNavigate,
}: { items: NavItem[]; onNavigate?: () => void; onBeforeNavigate?: (to: string) => boolean }) {
  // Group items by section
  const sections = Array.from(new Set(items.map((i) => i.section || 'Navigation')));

  return (
    <nav className="flex flex-col gap-5 px-3 py-4" aria-label="Main navigation">
      {sections.map((sec) => (
        <div key={sec} className="flex flex-col gap-1">
          <div className="px-3 py-1 text-[11px] font-bold uppercase tracking-wider text-slate-400">
            {sec}
          </div>
          {items.filter((i) => (i.section || 'Navigation') === sec).map(({ to, label, icon: Icon, end, badge }) => (
            <NavLink
              key={to}
              to={to}
              end={end}
              onClick={(e) => {
                if (onBeforeNavigate && !onBeforeNavigate(to)) {
                  e.preventDefault();
                  return;
                }
                onNavigate?.();
              }}
              className={({ isActive }) => cn(
                'flex min-h-[40px] items-center gap-3 rounded-lg px-3 py-2 text-[13px] transition-colors select-none',
                isActive
                  ? 'bg-slate-900 text-white font-semibold shadow-xs'
                  : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900 font-medium',
              )}
            >
              <Icon className="h-4 w-4 shrink-0 text-current" />
              <span className="flex-1 truncate">{label}</span>
              {!!badge && (
                <span className="flex h-5 min-w-[20px] items-center justify-center rounded-full bg-rose-500 text-white px-1.5 text-xs font-bold shadow-xs">
                  {badge}
                </span>
              )}
            </NavLink>
          ))}
        </div>
      ))}
    </nav>
  );
}

function BottomNav({
  items, onBeforeNavigate,
}: { items: NavItem[]; onBeforeNavigate?: (to: string) => boolean }) {
  return (
    <nav
      className="fixed inset-x-0 bottom-0 z-30 grid grid-cols-4 border-t border-outline-variant bg-surface-container-lowest/95 backdrop-blur-md pb-[env(safe-area-inset-bottom)] shadow-[0_-4px_12px_rgba(0,0,0,0.05)] md:hidden"
      aria-label="Mobile navigation"
    >
      {items.map(({ to, label, icon: Icon, end, badge }) => (
        <NavLink
          key={to}
          to={to}
          end={end}
          onClick={(e) => {
            if (onBeforeNavigate && !onBeforeNavigate(to)) {
              e.preventDefault();
            }
          }}
          className={({ isActive }) => cn(
            'relative flex h-16 flex-col items-center justify-center gap-1 text-[11px] font-semibold transition-colors select-none',
            isActive ? 'text-secondary font-bold' : 'text-on-surface-variant hover:text-on-surface',
          )}
        >
          <div className="relative">
            <Icon className="h-5 w-5" />
            {!!badge && (
              <span className="absolute -top-1 -right-2 flex h-4 min-w-[16px] items-center justify-center rounded-full bg-error text-on-error px-1 text-[10px] font-bold">
                {badge}
              </span>
            )}
          </div>
          <span className="truncate max-w-[70px]">{label}</span>
        </NavLink>
      ))}
    </nav>
  );
}

// ---------------------------------------------------------------------------
// Main App Layout Shell
// ---------------------------------------------------------------------------

export function AppLayout({ role }: { role: Role }) {
  const items = useNav(role);
  const { hasUnsavedMarks, setHasUnsavedMarks, sessions } = useApp();
  const [unsavedNavTarget, setUnsavedNavTarget] = useState<string | null>(null);
  const navigate = useNavigate();

  const handleBeforeNavigate = (to: string): boolean => {
    if (hasUnsavedMarks) {
      setUnsavedNavTarget(to);
      return false;
    }
    return true;
  };
  const [collapsed, setCollapsed] = useState(false);
  const [drawer, setDrawer] = useState(false);
  const { pathname } = useLocation();
  const isFaculty = role === 'faculty';
  const isRollCall = pathname.startsWith('/faculty/session/');
  const pendingSync = sessions.filter((s) => s.pendingSync).length;

  useEffect(() => { setDrawer(false); }, [pathname]);
  useEffect(() => { window.scrollTo(0, 0); }, [pathname]);

  return (
    <div className="min-h-screen bg-surface flex flex-col font-body-md text-body-md text-on-surface">
      {/* WCAG 2.2 AA Skip Link */}
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-50 focus:rounded-lg focus:bg-surface-container-lowest focus:px-4 focus:py-2.5 focus:text-on-surface focus:shadow-overlay focus:ring-2 focus:ring-secondary"
      >
        Skip to main content
      </a>

      <PreviewBar />

      {/* Institutional Desktop & Mobile Header */}
      <header className="sticky top-0 z-30 flex h-16 items-center justify-between gap-3 border-b border-slate-200/80 bg-white/95 backdrop-blur-md px-4 sm:px-6 shadow-xs">
        <div className="flex items-center gap-3 sm:gap-4 min-w-0">
          <button
            type="button"
            onClick={() => (window.matchMedia('(min-width: 768px)').matches ? setCollapsed((c) => !c) : setDrawer(true))}
            className="rounded-lg p-2 text-slate-500 hover:bg-slate-100 hover:text-slate-800 transition-colors shrink-0"
            aria-label="Toggle navigation menu"
          >
            <Menu className="h-5 w-5" />
          </button>

          <Logo size={36} />

          <div className="min-w-0 flex flex-col justify-center">
            <div className="flex items-center gap-2">
              <span className="text-[17px] font-bold text-slate-900 tracking-tight truncate">
                GCOEK AMS
              </span>
              <span className="px-1.5 py-0.5 rounded bg-slate-100 text-slate-600 text-[10px] uppercase tracking-wider font-semibold border border-slate-200 shrink-0">
                Autonomous
              </span>
            </div>
            <span className="text-xs text-slate-500 font-medium hidden md:inline truncate">
              {COLLEGE.name}
            </span>
          </div>

          <div className="hidden lg:flex items-center gap-2 ml-2 pl-3 border-l border-slate-200 shrink-0">
            <span className="px-3 py-1 rounded-full bg-slate-50 text-slate-700 text-xs border border-slate-200/90 font-medium">
              AY 2024–25 • Even Semester (IV/VI/VIII)
            </span>
          </div>
        </div>

        {/* Right Action Tray */}
        <div className="flex items-center gap-2.5 sm:gap-3 shrink-0">
          {/* Cloud Synced / Offline buffer status */}
          <div className="hidden sm:flex items-center">
            {pendingSync > 0 ? (
              <span className="flex items-center gap-1.5 px-3 py-1 rounded-full bg-amber-50 border border-amber-200 text-amber-800 text-xs font-semibold">
                <CloudOff className="h-3.5 w-3.5 text-amber-600 animate-pulse" />
                <span>{pendingSync} unsynced draft{pendingSync > 1 ? 's' : ''}</span>
              </span>
            ) : (
              <span className="flex items-center gap-1.5 px-3 py-1 rounded-full bg-slate-50 border border-slate-200/80 text-slate-600 text-xs font-medium">
                <span className="w-2 h-2 rounded-full bg-emerald-500" />
                <span>Cloud Synced</span>
              </span>
            )}
          </div>

          <NotificationBell role={role} />
          <AccountMenu role={role} />
        </div>
      </header>

      <div className="flex flex-1">
        {/* Desktop Sidebar Navigation Rail */}
        <aside
          className={cn(
            'sticky top-16 hidden h-[calc(100vh-4rem)] shrink-0 flex-col justify-between overflow-y-auto bg-white border-r border-slate-200/80 transition-[width] md:flex',
            collapsed ? 'w-0 overflow-hidden border-0' : 'w-64',
          )}
        >
          <div className="flex-1 py-1">
            <SideNav items={items} onBeforeNavigate={handleBeforeNavigate} />
          </div>
          <div className="p-4 border-t border-slate-200/80 bg-slate-50/60 text-xs text-slate-500">
            <div className="flex items-center justify-between">
              <div className="flex flex-col">
                <span className="font-semibold text-slate-800">GCOEK AMS v2.4</span>
                <span className="text-[11px] text-slate-400">Institutional Edition</span>
              </div>
              <span className="px-1.5 py-0.5 rounded bg-slate-200/70 font-mono text-[10px] text-slate-700 font-semibold">GCOEK</span>
            </div>
          </div>
        </aside>

        {/* Mobile Navigation Drawer */}
        {drawer && (
          <div className="fixed inset-0 z-50 md:hidden animate-in fade-in duration-150">
            <div className="absolute inset-0 bg-slate-950/60 backdrop-blur-xs" onClick={() => setDrawer(false)} />
            <aside className="absolute inset-y-0 left-0 w-72 bg-white border-r border-slate-200 shadow-xl flex flex-col justify-between">
              <div>
                <div className="flex items-center justify-between px-5 py-4 border-b border-slate-200 bg-slate-50/70">
                  <div className="flex items-center gap-3">
                    <Logo size={34} />
                    <div>
                      <div className="text-sm font-bold text-slate-900">{COLLEGE.short}</div>
                      <div className="text-[11px] text-slate-500">{COLLEGE.departmentShort}</div>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => setDrawer(false)}
                    className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
                    aria-label="Close navigation"
                  >
                    <X className="h-5 w-5" />
                  </button>
                </div>
                <div className="py-2">
                  <SideNav items={items} onNavigate={() => setDrawer(false)} onBeforeNavigate={handleBeforeNavigate} />
                </div>
              </div>
              <div className="p-4 border-t border-slate-200 bg-slate-50/70 text-xs text-slate-500">
                <div className="font-semibold text-slate-800">Government College of Engineering</div>
                <div>Kolhapur, Maharashtra</div>
              </div>
            </aside>
          </div>
        )}

        <main id="main-content" tabIndex={-1} className={cn('min-w-0 flex-1 outline-none bg-surface', isFaculty && !isRollCall && 'pb-20 md:pb-0')}>
          <Outlet />
        </main>
      </div>

      {isFaculty && !isRollCall && <BottomNav items={items} onBeforeNavigate={handleBeforeNavigate} />}

      {/* Navigation Guard Confirmation Dialog */}
      {unsavedNavTarget && (
        <Dialog
          open={!!unsavedNavTarget}
          onClose={() => setUnsavedNavTarget(null)}
          title="Unsaved Attendance Marks"
          footer={
            <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
              <Button variant="ghost" onClick={() => setUnsavedNavTarget(null)}>
                Stay & Keep Marking
              </Button>
              <Button
                variant="danger"
                onClick={() => {
                  setHasUnsavedMarks(false);
                  const target = unsavedNavTarget;
                  setUnsavedNavTarget(null);
                  navigate(target);
                }}
              >
                Discard & Leave
              </Button>
            </div>
          }
        >
          <div className="space-y-2">
            <Banner tone="amber">
              <strong>Unsaved Changes:</strong> You have unsubmitted marks.
            </Banner>
            <p className="text-sm text-ink-700 leading-normal">
              You have unsaved changes on the attendance roster. Leaving this page will discard these marks.
            </p>
          </div>
        </Dialog>
      )}
    </div>
  );
}

/** Page container with responsive widths matching Stitch grid specifications. */
export function Page({ children, className }: { children: ReactNode; className?: string }) {
  return <div className={cn('w-full max-w-[1600px] mx-auto px-margin-desktop py-space-lg', className)}>{children}</div>;
}

/** Mobile hero header used by faculty mobile views. */
export function MobileHero({
  title, subtitle, action, children,
}: { title: ReactNode; subtitle?: ReactNode; action?: ReactNode; children?: ReactNode }) {
  return (
    <div className="bg-primary-container px-4 pb-4 pt-3.5 text-on-primary shadow-xs md:hidden border-b border-primary/20">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h1 className="text-xl font-bold leading-tight text-on-primary">{title}</h1>
          {subtitle && <p className="mt-1 text-xs text-on-primary-container leading-normal">{subtitle}</p>}
        </div>
        {action}
      </div>
      {children && <div className="mt-3.5">{children}</div>}
    </div>
  );
}
