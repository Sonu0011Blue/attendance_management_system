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
  Users,
  X,
} from 'lucide-react';
import type { Role } from '../types';
import { COLLEGE, ROLE_USER } from '../data/catalog';
import { ALLOW_DEMO_SEED, useApp } from '../store/AppStore';
import { getAllPendingOperations } from '../lib/offlineStorage';
import { getCurrentUser } from '../lib/api';
import { cn, fmtDayMonth } from '../lib/format';
import { Avatar, Banner, Button, Dialog, Logo } from './ui';

interface NavItem {
  to: string;
  label: string;
  icon: ComponentType<{ className?: string }>;
  end?: boolean;
  badge?: number;
}

export const ROLE_HOME: Record<Role, string> = { faculty: '/faculty', hod: '/hod', admin: '/admin' };

function useNav(role: Role): NavItem[] {
  const { corrections } = useApp();
  const pending = corrections.filter((c) => c.status === 'pending').length;
  if (role === 'faculty') {
    return [
      { to: '/faculty', label: 'Today', icon: Home, end: true },
      { to: '/faculty/timetable', label: 'Timetable', icon: CalendarDays },
      { to: '/faculty/history', label: 'History', icon: Clock },
      { to: '/faculty/corrections', label: 'Corrections', icon: Pencil },
    ];
  }
  if (role === 'hod') {
    return [
      { to: '/hod', label: 'Dashboard', icon: LayoutGrid, end: true },
      { to: '/hod/approvals', label: 'Approvals', icon: CheckCircle2, badge: pending },
      { to: '/hod/reports', label: 'Reports', icon: FileText },
    ];
  }
  return [
    { to: '/admin', label: 'Students', icon: Users, end: true },
    { to: '/admin/timetable', label: 'Timetable Setup', icon: CalendarDays },
    { to: '/admin/reports', label: 'Reports', icon: FileText },
    { to: '/admin/audit', label: 'Audit Log', icon: Shield },
  ];
}

// ---------------------------------------------------------------------------
// Prototype role switcher (Development preview only)
// ---------------------------------------------------------------------------

export function PreviewBar() {
  if (import.meta.env.PROD || !ALLOW_DEMO_SEED) {
    return null;
  }
  const { role, signIn } = useApp();
  const navigate = useNavigate();
  return (
    <div data-preview-bar className="flex h-9 items-center justify-between gap-3 bg-navy-950 px-3 text-[12px] font-medium text-slate-300 border-b border-navy-800 sm:justify-end sm:px-6">
      <div className="flex items-center gap-2">
        <span className="inline-block h-2 w-2 rounded-full bg-emerald-400" />
        <span>Prototype preview mode</span>
      </div>
      <div className="flex items-center gap-1.5">
        <span className="text-slate-400 mr-1 hidden sm:inline">Role:</span>
        {(['faculty', 'hod', 'admin'] as Role[]).map((r) => (
          <button
            key={r}
            type="button"
            onClick={() => { signIn(r); navigate(ROLE_HOME[r]); }}
            className={cn(
              'h-6 rounded px-2.5 text-xs font-semibold transition-all',
              role === r ? 'bg-accent text-white shadow-xs' : 'text-slate-300 hover:bg-white/10 hover:text-white',
            )}
          >
            {r === 'faculty' ? 'Faculty' : r === 'hod' ? 'HOD' : 'Admin'}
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
  return [
    { id: 'imp', title: 'Import finished · TY_CSE_DivB_2026-27.xlsx', detail: '212 rows processed · 0 errors', to: '/admin/audit' },
    { id: 'clash', title: 'Timetable room clash resolved', detail: 'CS604 · TY CSE — Div B · Thu 14:15', to: '/admin/timetable' },
  ];
}

export function NotificationBell({ role, dark }: { role: Role; dark?: boolean }) {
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
        className={cn(
          'relative rounded-lg p-2 transition-colors',
          dark ? 'text-slate-300 hover:bg-white/10 hover:text-white' : 'text-ink-600 hover:bg-surface-subtle hover:text-ink-900',
        )}
        aria-label={`Notifications${count ? ` (${count} unread)` : ''}`}
      >
        <Bell className="h-5 w-5" />
        {count > 0 && (
          <span className="absolute right-1 top-1 flex h-4 min-w-[16px] items-center justify-center rounded-full bg-bad-dot px-1 text-[10px] font-bold text-white shadow-xs">
            {count}
          </span>
        )}
      </button>
      {open && (
        <div className="absolute right-0 z-40 mt-2 w-84 max-w-[calc(100vw-24px)] overflow-hidden rounded-xl border border-line bg-white text-left shadow-dropdown animate-in fade-in zoom-in-95 duration-100">
          <div className="flex items-center justify-between border-b border-line px-4 py-3 bg-surface-subtle/50">
            <span className="text-sm font-bold text-ink-900">Institutional Alerts</span>
            <span className="text-xs text-ink-500 font-medium">{notes.length} total</span>
          </div>
          <div className="max-h-80 overflow-y-auto divide-y divide-line">
            {notes.length === 0 ? (
              <div className="px-4 py-8 text-center text-sm text-ink-500">You are all caught up. No pending notifications.</div>
            ) : (
              notes.map((n) => (
                <button
                  key={n.id}
                  type="button"
                  onClick={() => { setOpen(false); if (n.to) navigate(n.to); }}
                  className="block w-full px-4 py-3 text-left hover:bg-surface transition-colors"
                >
                  <div className="text-sm font-semibold text-ink-900 leading-snug">{n.title}</div>
                  {n.detail && <div className="mt-0.5 text-xs text-ink-500 leading-normal">{n.detail}</div>}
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

const roleBadge = (role: Role) =>
  role === 'hod' ? 'HOD · CSE' : role === 'admin' ? 'ADMIN' : 'FACULTY';

export function AccountMenu({ role, compact, dark }: { role: Role; compact?: boolean; dark?: boolean }) {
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
  const ref = useClickOutside<HTMLDivElement>(() => setOpen(false));

  return (
    <div className="relative" ref={ref}>
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        className={cn(
          'flex items-center gap-2.5 rounded-lg p-1.5 text-left transition-colors',
          dark ? 'hover:bg-white/10' : 'hover:bg-surface-subtle',
        )}
        aria-label="Account menu"
      >
        <Avatar initials={user.initials} className={dark ? 'bg-white text-navy font-bold shadow-xs' : undefined} />
        {!compact && (
          <span className="hidden sm:block">
            <span className="block text-sm font-bold leading-tight text-ink-900">{user.name}</span>
            <span className={cn(
              'mt-0.5 inline-block rounded px-1.5 text-[10px] font-bold uppercase tracking-wider',
              role === 'faculty' ? 'border border-[#C7D3E3] bg-info-fill text-navy' : 'bg-navy text-white',
            )}>
              {roleBadge(role)}
            </span>
          </span>
        )}
      </button>
      {open && (
        <div className="absolute right-0 z-40 mt-2 w-64 overflow-hidden rounded-xl border border-line bg-white shadow-dropdown animate-in fade-in zoom-in-95 duration-100">
          <div className="border-b border-line px-4 py-3 bg-surface-subtle/40">
            <div className="text-sm font-bold text-ink-900">{user.name}</div>
            <div className="text-xs text-ink-500 font-mono mt-0.5 truncate">{user.email}</div>
            <div className="mt-2 inline-block rounded bg-navy-50 text-navy-800 px-2 py-0.5 text-[11px] font-semibold">
              {roleBadge(role)} · GCOE Kolhapur
            </div>
          </div>
          <div className="p-1">
            <button
              type="button"
              onClick={handleSignOutClick}
              className="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-sm font-semibold text-bad-text hover:bg-bad-fill transition-colors"
            >
              <LogOut className="h-4 w-4" /> Sign out
            </button>
          </div>
        </div>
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
  return (
    <nav className="flex flex-col gap-1.5 p-3" aria-label="Main navigation">
      <div className="px-3 py-2 text-[11px] font-bold uppercase tracking-wider text-slate-400">
        Navigation
      </div>
      {items.map(({ to, label, icon: Icon, end, badge }) => (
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
            'flex min-h-[44px] items-center gap-3 rounded-lg px-3.5 py-2.5 text-sm font-semibold transition-all select-none',
            isActive
              ? 'bg-accent text-white shadow-sm font-bold'
              : 'text-slate-300 hover:bg-white/10 hover:text-white',
          )}
        >
          <Icon className="h-5 w-5 shrink-0" />
          <span className="flex-1">{label}</span>
          {!!badge && (
            <span className="flex h-5 min-w-[20px] items-center justify-center rounded-full bg-warn-dot px-1.5 text-xs font-bold text-white shadow-xs">
              {badge}
            </span>
          )}
        </NavLink>
      ))}
    </nav>
  );
}

function BottomNav({
  items, onBeforeNavigate,
}: { items: NavItem[]; onBeforeNavigate?: (to: string) => boolean }) {
  return (
    <nav
      className="fixed inset-x-0 bottom-0 z-30 grid grid-cols-4 border-t border-line bg-white/95 backdrop-blur-md pb-[env(safe-area-inset-bottom)] shadow-[0_-4px_12px_rgba(0,0,0,0.05)] md:hidden"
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
            isActive ? 'text-accent font-bold' : 'text-ink-500 hover:text-ink-900',
          )}
        >
          <div className="relative">
            <Icon className="h-5 w-5" />
            {!!badge && (
              <span className="absolute -top-1 -right-2 flex h-4 min-w-[16px] items-center justify-center rounded-full bg-warn-dot px-1 text-[10px] font-bold text-white">
                {badge}
              </span>
            )}
          </div>
          <span>{label}</span>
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

  const subtitle = `Attendance Management · ${role === 'admin' ? 'Administration' : COLLEGE.department}`;

  return (
    <div className="min-h-screen bg-surface flex flex-col">
      {/* WCAG 2.2 AA Skip Link */}
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-50 focus:rounded-lg focus:bg-white focus:px-4 focus:py-2.5 focus:text-ink-900 focus:shadow-overlay focus:ring-2 focus:ring-accent"
      >
        Skip to main content
      </a>

      <PreviewBar />

      {/* Institutional Desktop Header */}
      <header className={cn(
        'sticky top-0 z-30 flex h-16 items-center gap-3 border-b border-line bg-white/95 backdrop-blur-md px-4 sm:px-6 shadow-xs',
        isFaculty && 'hidden md:flex',
      )}>
        <button
          type="button"
          onClick={() => (window.matchMedia('(min-width: 768px)').matches ? setCollapsed((c) => !c) : setDrawer(true))}
          className="rounded-lg p-2 text-ink-600 hover:bg-surface-subtle hover:text-ink-900 transition-colors"
          aria-label="Toggle navigation menu"
        >
          <Menu className="h-5 w-5" />
        </button>

        <Logo size={38} />

        <div className="min-w-0 flex-1">
          <div className="truncate text-[15px] font-bold text-ink-900 sm:text-base leading-tight">
            <span className="sm:hidden">{COLLEGE.short}</span>
            <span className="hidden sm:inline">{COLLEGE.name}</span>
          </div>
          <div className="hidden truncate text-xs font-medium text-ink-500 sm:block leading-tight">
            {subtitle}
          </div>
        </div>

        {/* Global Institutional Connection / Sync Status Indicator */}
        <div className="hidden sm:flex items-center gap-2 px-3 py-1 rounded-full border border-line bg-surface-subtle text-xs font-semibold text-ink-600">
          {pendingSync > 0 ? (
            <span className="flex items-center gap-1.5 text-warn-text">
              <CloudOff className="h-3.5 w-3.5 text-warn-dot animate-pulse" />
              <span>{pendingSync} unsynced</span>
            </span>
          ) : (
            <span className="flex items-center gap-1.5 text-ok-text">
              <span className="h-2 w-2 rounded-full bg-ok-dot" />
              <span>Connected</span>
            </span>
          )}
        </div>

        <NotificationBell role={role} />
        <AccountMenu role={role} />
      </header>

      <div className="flex flex-1">
        {/* Desktop Sidebar Navigation (M3 Scaffolding) */}
        <aside
          className={cn(
            'sticky top-16 hidden h-[calc(100vh-4rem)] shrink-0 flex-col justify-between overflow-y-auto bg-surface-sidebar border-r border-navy-800 transition-[width] md:flex',
            collapsed ? 'w-0 overflow-hidden border-0' : 'w-64',
          )}
        >
          <div className="flex-1 py-2">
            <SideNav items={items} onBeforeNavigate={handleBeforeNavigate} />
          </div>
          <div className="p-4 border-t border-navy-800 text-[11px] text-slate-400">
            <div className="font-semibold text-slate-300">GCOE Kolhapur AMS</div>
            <div className="mt-0.5">Odd Semester 2026–27</div>
          </div>
        </aside>

        {/* Phone Drawer (for HOD / Admin) */}
        {drawer && (
          <div className="fixed inset-0 z-50 md:hidden animate-in fade-in duration-150">
            <div className="absolute inset-0 bg-ink-950/60 backdrop-blur-xs" onClick={() => setDrawer(false)} />
            <aside className="absolute inset-y-0 left-0 w-72 bg-surface-sidebar shadow-overlay flex flex-col justify-between">
              <div>
                <div className="flex items-center justify-between px-5 py-4 border-b border-navy-800">
                  <div className="flex items-center gap-3 text-white">
                    <Logo size={34} light />
                    <div>
                      <div className="text-sm font-bold">{COLLEGE.short}</div>
                      <div className="text-[11px] text-slate-400">{COLLEGE.departmentShort}</div>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => setDrawer(false)}
                    className="rounded-lg p-1.5 text-slate-400 hover:bg-white/10 hover:text-white"
                    aria-label="Close navigation"
                  >
                    <X className="h-5 w-5" />
                  </button>
                </div>
                <div className="py-2">
                  <SideNav items={items} onNavigate={() => setDrawer(false)} onBeforeNavigate={handleBeforeNavigate} />
                </div>
              </div>
              <div className="p-4 border-t border-navy-800 text-xs text-slate-400">
                <div className="font-semibold text-slate-300">Government College of Engineering</div>
                <div>Kolhapur, Maharashtra</div>
              </div>
            </aside>
          </div>
        )}

        <main id="main-content" tabIndex={-1} className={cn('min-w-0 flex-1 outline-none', isFaculty && !isRollCall && 'pb-20 md:pb-0')}>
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

/** Page container with responsive widths. */
export function Page({ children, className }: { children: ReactNode; className?: string }) {
  return <div className={cn('w-full max-w-[1440px] mx-auto px-4 py-6 sm:px-8 sm:py-8', className)}>{children}</div>;
}

/** Navy mobile hero header used by faculty mobile views. */
export function MobileHero({
  title, subtitle, action, children,
}: { title: ReactNode; subtitle?: ReactNode; action?: ReactNode; children?: ReactNode }) {
  return (
    <div className="bg-navy px-4 pb-4 pt-3.5 text-white shadow-xs md:hidden">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h1 className="text-xl font-bold leading-tight">{title}</h1>
          {subtitle && <p className="mt-1 text-xs text-white/80 leading-normal">{subtitle}</p>}
        </div>
        {action}
      </div>
      {children && <div className="mt-3.5">{children}</div>}
    </div>
  );
}
