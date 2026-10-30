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
  User,
  Users,
  X,
  BarChart3,
  AlertTriangle,
  ShieldAlert,
  LayoutDashboard,
  UploadCloud,
  FileSpreadsheet,
  Activity,
  Database,
  HardDrive,
  Building2,
  UserCheck,
  Palette,
  AlertCircle,
  CheckCheck,
  Check,
  BellOff,
  Info,
  ExternalLink,
  Loader2,
} from 'lucide-react';
import type { Role } from '../types';
import { ROLE_USER } from '../data/catalog';
import { useApp } from '../store/AppStore';
import { useInstitution } from '../context/InstitutionContext';
import { getAllPendingOperations } from '../lib/offlineStorage';
import { getCurrentUser, notificationsApi, type AppNotificationItem } from '../lib/api';
import { cn } from '../lib/format';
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
  platform: '/platform',
};

function useNav(role: Role): NavItem[] {
  const { corrections } = useApp();
  const pending = corrections.filter((c) => c.status === 'pending').length;
  if (role === 'platform') {
    return [
      { to: '/platform', label: 'Platform Overview', icon: LayoutDashboard, end: true, section: 'Platform Governance' },
      { to: '/admin', label: 'College Admin View', icon: Building2, section: 'Active College Context' },
      { to: '/admin/settings', label: 'Institution & Branding', icon: Palette, section: 'Active College Context' },
      { to: '/admin/upload', label: 'Data Upload Centre', icon: UploadCloud, section: 'Active College Context' },
      { to: '/admin/academic-config', label: 'Academic Structure', icon: Building2, section: 'Active College Context' },
      { to: '/admin/users', label: 'User Directory', icon: UserCheck, section: 'Active College Context' },
      { to: '/admin/audit', label: 'Compliance Audit', icon: Shield, section: 'Global Compliance' },
    ];
  }
  if (role === 'faculty') {
    return [
      { to: '/faculty', label: 'Today Schedule', icon: Home, end: true, section: 'Core Workspace' },
      { to: '/faculty/timetable', label: 'Weekly Timetable', icon: CalendarDays, section: 'Core Workspace' },
      { to: '/faculty/history', label: 'Lectures Archive', icon: Clock, section: 'Core Workspace' },
      { to: '/faculty/corrections', label: 'Correction Requests', icon: Pencil, section: 'Governance & Compliance' },
      { to: '/faculty/escalations', label: 'Student Escalations', icon: ShieldAlert, section: 'Governance & Compliance' },
    ];
  }
  if (role === 'hod') {
    return [
      { to: '/hod', label: 'Executive Dashboard', icon: LayoutGrid, end: true, section: 'Core Workspace' },
      { to: '/hod/planner', label: 'Timetable Planner', icon: CalendarDays, section: 'Core Workspace' },
      { to: '/hod/approvals', label: 'Approvals & Leaves', icon: CheckCircle2, badge: pending, section: 'Governance & Compliance' },
      { to: '/hod/timetable-requests', label: 'Timetable Requests', icon: CalendarDays, section: 'Governance & Compliance' },
      { to: '/hod/escalations', label: 'Academic Escalations', icon: ShieldAlert, section: 'Governance & Compliance' },
      { to: '/hod/reports', label: 'Statutory Reports', icon: FileText, section: 'Governance & Compliance' },
    ];
  }
  if (role === 'principal') {
    return [
      { to: '/principal', label: 'Executive Dashboard', icon: LayoutGrid, end: true, section: 'Institutional Oversight' },
      { to: '/principal/overview', label: 'Department Analytics', icon: BarChart3, section: 'Institutional Oversight' },
      { to: '/principal/defaulters', label: 'At-Risk Monitoring', icon: AlertTriangle, section: 'Institutional Oversight' },
      { to: '/principal/escalations', label: 'Academic Escalations', icon: ShieldAlert, section: 'Institutional Oversight' },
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
    { to: '/admin', label: 'Admin Overview', icon: LayoutDashboard, end: true, section: 'Operations & Ingestion' },
    { to: '/admin/upload', label: 'Data Upload Centre', icon: UploadCloud, section: 'Operations & Ingestion' },
    { to: '/admin/extraction', label: 'Extraction Workbench', icon: FileSpreadsheet, section: 'Operations & Ingestion' },
    { to: '/admin/jobs', label: 'Import Job Ledger', icon: Database, section: 'Operations & Ingestion' },
    { to: '/admin/data-quality', label: 'Data Quality Audit', icon: Activity, section: 'Governance & Safeguards' },
    { to: '/admin/settings', label: 'Institution & Branding', icon: Palette, section: 'Governance & Safeguards' },
    { to: '/admin/users', label: 'Users & RBAC Roles', icon: UserCheck, section: 'Governance & Safeguards' },
    { to: '/admin/academic-config', label: 'Academic Structure', icon: Building2, section: 'Governance & Safeguards' },
    { to: '/admin/backups', label: 'Safe Backups', icon: HardDrive, section: 'Governance & Safeguards' },
    { to: '/admin/students', label: 'Student Directory', icon: Users, section: 'Institutional Ledgers' },
    { to: '/admin/timetable', label: 'Master Timetable', icon: CalendarDays, section: 'Institutional Ledgers' },
    { to: '/admin/timetable-requests', label: 'Timetable Requests', icon: CalendarDays, section: 'Institutional Ledgers' },
    { to: '/admin/reports', label: 'Reports Hub', icon: FileText, section: 'Institutional Ledgers' },
    { to: '/admin/audit', label: 'Compliance Audit', icon: Shield, section: 'Governance & Safeguards' },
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

export function NotificationBell({ role }: { role: Role }) {
  const [open, setOpen] = useState(false);
  const [activeTab, setActiveTab] = useState<'all' | 'unread'>('all');
  const [notifications, setNotifications] = useState<AppNotificationItem[]>([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [totalCount, setTotalCount] = useState(0);
  const [loading, setLoading] = useState(false);
  const [markingAll, setMarkingAll] = useState(false);
  const [offlineDraftsCount, setOfflineDraftsCount] = useState(0);
  const navigate = useNavigate();
  const ref = useClickOutside<HTMLDivElement>(() => setOpen(false));

  const roleLabel =
    role === 'faculty' ? 'Faculty' :
    role === 'hod' ? 'HOD' :
    role === 'admin' ? 'Admin' :
    role === 'principal' ? 'Principal' : 'Office';

  const fetchNotifications = async (showLoading = false) => {
    if (showLoading) setLoading(true);
    try {
      try {
        const ops = await getAllPendingOperations();
        setOfflineDraftsCount(ops.length);
      } catch {
        // ignore offline queue read error
      }

      const res = await notificationsApi.list();
      if (res.ok && res.data) {
        setNotifications(res.data.notifications || []);
        setUnreadCount(res.data.unread_count || 0);
        setTotalCount(res.data.total_count || 0);
      }
    } finally {
      if (showLoading) setLoading(false);
    }
  };

  useEffect(() => {
    fetchNotifications();
    const timer = setInterval(() => {
      fetchNotifications();
    }, 20000);
    return () => clearInterval(timer);
  }, [role]);

  // Close on Escape key
  useEffect(() => {
    if (!open) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [open]);

  const handleOpenToggle = () => {
    const next = !open;
    setOpen(next);
    if (next) {
      fetchNotifications(notifications.length === 0);
    }
  };

  const handleMarkOneRead = async (e: React.MouseEvent, id: number) => {
    e.stopPropagation();
    setNotifications((prev) =>
      prev.map((n) => (n.id === id ? { ...n, is_read: true, read_at: new Date().toISOString() } : n))
    );
    setUnreadCount((c) => Math.max(0, c - 1));
    await notificationsApi.markRead(id);
  };

  const handleMarkAllRead = async () => {
    if (unreadCount === 0 || markingAll) return;
    setMarkingAll(true);
    setNotifications((prev) =>
      prev.map((n) => ({ ...n, is_read: true, read_at: new Date().toISOString() }))
    );
    setUnreadCount(0);
    try {
      await notificationsApi.markAllRead();
    } finally {
      setMarkingAll(false);
    }
  };

  const handleNotificationAction = async (notif: AppNotificationItem) => {
    if (!notif.is_read) {
      setNotifications((prev) =>
        prev.map((n) => (n.id === notif.id ? { ...n, is_read: true, read_at: new Date().toISOString() } : n))
      );
      setUnreadCount((c) => Math.max(0, c - 1));
      notificationsApi.markRead(notif.id);
    }
    setOpen(false);
    if (notif.action_url) {
      const target = notif.action_url.replace(/^#/, '');
      navigate(target);
    }
  };

  const displayedNotifications = activeTab === 'unread'
    ? notifications.filter((n) => !n.is_read)
    : notifications;

  return (
    <div className="relative" ref={ref}>
      <button
        type="button"
        onClick={handleOpenToggle}
        className={cn(
          'relative rounded-lg p-2 transition-colors',
          open ? 'bg-slate-100 text-slate-900' : 'text-slate-500 hover:bg-slate-100 hover:text-slate-800'
        )}
        aria-label={`Notifications${unreadCount ? ` (${unreadCount} unread)` : ''}`}
        aria-expanded={open}
      >
        <Bell className="h-5 w-5" />
        {unreadCount > 0 && (
          <span className="absolute right-1 top-1 flex h-4 min-w-[16px] items-center justify-center rounded-full bg-rose-500 px-1 text-[10px] font-bold text-white shadow-xs animate-in zoom-in-75">
            {unreadCount > 99 ? '99+' : unreadCount}
          </span>
        )}
      </button>

      {open && (
        <div
          role="region"
          aria-label="Notification Centre"
          className="absolute right-0 z-50 mt-2 w-96 sm:w-[420px] max-w-[calc(100vw-24px)] overflow-hidden rounded-2xl border border-slate-200 bg-white text-left shadow-2xl animate-in fade-in zoom-in-95 duration-100 divide-y divide-slate-100"
        >
          {/* Panel Header */}
          <div className="flex items-center justify-between border-b border-slate-100 px-4 py-3 bg-slate-50/90">
            <div>
              <h2 className="text-sm font-bold text-slate-900">Notifications</h2>
              <p className="text-[11px] font-medium text-slate-500 mt-0.5">
                {unreadCount > 0 ? (
                  <span className="text-blue-700 font-semibold">{unreadCount} unread</span>
                ) : (
                  <span>All caught up</span>
                )}
                {' · '}
                <span>{roleLabel} workspace</span>
              </p>
            </div>
            <button
              type="button"
              onClick={handleMarkAllRead}
              disabled={unreadCount === 0 || markingAll}
              className={cn(
                'inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-xs font-semibold transition-colors',
                unreadCount > 0
                  ? 'text-blue-700 hover:bg-blue-100/60 active:bg-blue-200/50'
                  : 'text-slate-400 cursor-not-allowed opacity-60'
              )}
            >
              {markingAll ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <CheckCheck className="h-3.5 w-3.5" />
              )}
              <span>Mark all read</span>
            </button>
          </div>

          {/* Filter Tabs */}
          <div className="flex items-center gap-1 px-3 py-1.5 bg-white border-b border-slate-100 text-xs">
            <button
              type="button"
              onClick={() => setActiveTab('all')}
              className={cn(
                'flex items-center gap-1.5 px-3 py-1.5 rounded-lg font-bold transition-all',
                activeTab === 'all'
                  ? 'bg-slate-100 text-slate-900 shadow-2xs'
                  : 'text-slate-500 hover:text-slate-800 hover:bg-slate-50'
              )}
            >
              <span>All</span>
              <span className="rounded-full bg-slate-200/70 px-1.5 py-0.2 text-[10px] font-semibold text-slate-700">
                {totalCount}
              </span>
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('unread')}
              className={cn(
                'flex items-center gap-1.5 px-3 py-1.5 rounded-lg font-bold transition-all',
                activeTab === 'unread'
                  ? 'bg-blue-50 text-blue-800 shadow-2xs'
                  : 'text-slate-500 hover:text-slate-800 hover:bg-slate-50'
              )}
            >
              <span>Unread</span>
              {unreadCount > 0 && (
                <span className="rounded-full bg-blue-200 text-blue-900 px-1.5 py-0.2 text-[10px] font-bold">
                  {unreadCount}
                </span>
              )}
            </button>
          </div>

          {/* Scrollable Notifications List */}
          <div className="max-h-[60vh] sm:max-h-[420px] overflow-y-auto divide-y divide-slate-100 focus:outline-none">
            {loading ? (
              <div className="flex items-center justify-center py-12 gap-2 text-slate-400 text-xs font-semibold">
                <Loader2 className="h-4 w-4 animate-spin text-blue-600" />
                <span>Refreshing notifications…</span>
              </div>
            ) : displayedNotifications.length === 0 ? (
              <div className="py-12 px-6 text-center">
                <div className="mx-auto flex h-10 w-10 items-center justify-center rounded-full bg-slate-100 text-slate-400 mb-2.5">
                  <BellOff className="h-5 w-5" />
                </div>
                <div className="text-sm font-bold text-slate-800">
                  {activeTab === 'unread' ? 'No unread notifications' : 'No notifications'}
                </div>
                <div className="text-xs text-slate-500 mt-1 max-w-xs mx-auto leading-relaxed">
                  {activeTab === 'unread'
                    ? 'You have reviewed all pending notifications in this workspace.'
                    : 'You are completely caught up on your academic duties.'}
                </div>
              </div>
            ) : (
              displayedNotifications.map((notif) => {
                const isCritical = notif.severity === 'CRITICAL';
                const isWarning = notif.severity === 'WARNING';
                const isActionRequired = notif.category === 'ACTION_REQUIRED' || isCritical;

                return (
                  <div
                    key={notif.id}
                    className={cn(
                      'p-4 transition-colors relative group',
                      notif.is_read ? 'bg-white hover:bg-slate-50/70' : 'bg-blue-50/30 hover:bg-blue-50/50'
                    )}
                  >
                    <div className="flex items-start gap-3">
                      {/* Severity Icon Indicator */}
                      <div
                        className={cn(
                          'mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-lg shadow-2xs',
                          isCritical
                            ? 'bg-rose-100 text-rose-700'
                            : isWarning
                            ? 'bg-amber-100 text-amber-700'
                            : 'bg-blue-100 text-blue-700'
                        )}
                      >
                        {isCritical ? (
                          <AlertCircle className="h-4 w-4" />
                        ) : isWarning ? (
                          <AlertTriangle className="h-4 w-4" />
                        ) : (
                          <Info className="h-4 w-4" />
                        )}
                      </div>

                      {/* Content Area */}
                      <div className="flex-1 min-w-0 pr-6">
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <span
                            className={cn(
                              'text-[10px] font-bold uppercase tracking-wider px-1.5 py-0.2 rounded',
                              isCritical
                                ? 'bg-rose-100 text-rose-800 border border-rose-200'
                                : isWarning
                                ? 'bg-amber-100 text-amber-800 border border-amber-200'
                                : 'bg-slate-100 text-slate-700 border border-slate-200'
                            )}
                          >
                            {isActionRequired ? 'Action required' : notif.category.replace('_', ' ')}
                          </span>

                          {notif.context_label && (
                            <span className="text-xs font-bold text-slate-800 truncate">
                              {notif.context_label}
                            </span>
                          )}
                        </div>

                        <h3 className="mt-1 text-sm font-bold text-slate-900 leading-tight">
                          {notif.title}
                        </h3>

                        <p className="mt-1 text-xs text-slate-600 leading-relaxed break-words">
                          {notif.description}
                        </p>

                        <div className="mt-2.5 flex items-center justify-between gap-2 flex-wrap">
                          {notif.action_url ? (
                            <button
                              type="button"
                              onClick={() => handleNotificationAction(notif)}
                              className="inline-flex items-center gap-1.5 rounded-lg bg-blue-50 px-3 py-1.5 text-xs font-bold text-blue-700 hover:bg-blue-100 transition-colors border border-blue-200 shadow-2xs"
                            >
                              <span>{notif.action_label || 'Review details'}</span>
                              <ExternalLink className="h-3 w-3" />
                            </button>
                          ) : (
                            <span />
                          )}

                          <span className="text-[11px] text-slate-400 font-medium">
                            {notif.created_at_formatted || 'Recently'}
                          </span>
                        </div>
                      </div>

                      {/* Unread mark / Quick action button */}
                      <div className="absolute right-3 top-3">
                        {!notif.is_read ? (
                          <button
                            type="button"
                            onClick={(e) => handleMarkOneRead(e, notif.id)}
                            title="Mark as read"
                            aria-label="Mark as read"
                            className="h-6 w-6 rounded-md flex items-center justify-center text-slate-400 hover:bg-slate-200/70 hover:text-slate-700 transition-colors"
                          >
                            <span className="h-2 w-2 rounded-full bg-blue-600 block group-hover:hidden" />
                            <Check className="h-3.5 w-3.5 hidden group-hover:block" />
                          </button>
                        ) : (
                          <span className="text-[10px] text-slate-300 font-bold uppercase tracking-wider">
                            Read
                          </span>
                        )}
                      </div>
                    </div>
                  </div>
                );
              })
            )}
          </div>

          {/* Sync Status Footer */}
          <div className="p-3 bg-slate-50/90 flex items-center justify-between text-[11px] text-slate-500 font-medium">
            <div className="flex items-center gap-2">
              <span
                className={cn(
                  'h-2 w-2 rounded-full shrink-0',
                  offlineDraftsCount > 0 ? 'bg-amber-500 animate-pulse' : 'bg-emerald-500'
                )}
              />
              <span>
                {offlineDraftsCount > 0
                  ? `${offlineDraftsCount} offline draft(s) stored locally on this device`
                  : 'Synchronization status: All local drafts are synchronized'}
              </span>
            </div>
            <button
              type="button"
              onClick={() => {
                setOpen(false);
                navigate('/profile');
              }}
              className="text-xs font-semibold text-blue-700 hover:underline"
            >
              Settings
            </button>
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
  const fallbackPerson = (role && ROLE_USER[role]) || {
    id: role || 'user',
    name: role ? role.toUpperCase() : 'User',
    initials: role ? role.slice(0, 2).toUpperCase() : 'US',
    email: 'user@gcoek.ac.in',
    role: role || 'faculty',
  };
  const user = currentUser
    ? {
        id: currentUser.id,
        name: currentUser.full_name || currentUser.email || fallbackPerson.name,
        email: currentUser.email || fallbackPerson.email,
        initials: (currentUser.full_name || currentUser.email || fallbackPerson.name)
          .split(' ')
          .map((n: string) => n[0])
          .join('')
          .slice(0, 2)
          .toUpperCase(),
      }
    : fallbackPerson;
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
                navigate('/profile');
              }}
              className="flex w-full items-center justify-between rounded-lg px-3 py-2 text-sm font-semibold text-slate-800 hover:bg-slate-100 transition-colors"
            >
              <span className="flex items-center gap-2">
                <User className="h-4 w-4 text-indigo-600" />
                <span>Profile & Security</span>
              </span>
              <span className="text-[10px] font-bold uppercase tracking-wider text-indigo-700 px-1.5 py-0.5 rounded bg-indigo-50 border border-indigo-200">
                Account
              </span>
            </button>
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
  const {
    institution,
    isPlatformAdmin,
    activeContextCode,
    availableInstitutions,
    switchInstitution,
    institutionName,
    shortName,
    department,
    footerText,
    logoUrl,
  } = useInstitution();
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

          <Logo size={36} src={logoUrl} shortName={shortName} />

          <div className="min-w-0 flex flex-col justify-center">
            <div className="flex items-center gap-2">
              <span className="text-[17px] font-bold text-slate-900 tracking-tight truncate">
                {institution?.app_display_name || (shortName ? `${shortName} AMS` : 'GCOEK AMS')}
              </span>
              <span className="px-1.5 py-0.5 rounded bg-slate-100 text-slate-600 text-[10px] uppercase tracking-wider font-semibold border border-slate-200 shrink-0">
                {institution?.status_badge || 'AUTONOMOUS'}
              </span>
            </div>
            <span className="text-xs text-slate-500 font-medium hidden md:inline truncate">
              {institutionName}
            </span>
          </div>

          {/* Platform Admin Institutional Context Switcher */}
          {isPlatformAdmin && (
            <div className="hidden lg:flex items-center gap-2 ml-2 pl-3 border-l border-slate-200 shrink-0">
              <span className="text-xs text-slate-400 font-bold uppercase tracking-wider">Tenant Scope:</span>
              <select
                value={activeContextCode || ''}
                onChange={(e) => switchInstitution(e.target.value || null)}
                className="text-xs bg-slate-50 border border-slate-300 rounded-lg px-2.5 py-1 font-semibold text-slate-700 outline-none focus:ring-2 focus:ring-blue-500"
              >
                <option value="">Global Platform (All Colleges)</option>
                {availableInstitutions.map((inst) => (
                  <option key={inst.code} value={inst.code}>
                    {inst.code} - {inst.name}
                  </option>
                ))}
              </select>
            </div>
          )}

          <div className="hidden xl:flex items-center gap-2 ml-2 pl-3 border-l border-slate-200 shrink-0">
            <span className="px-3 py-1 rounded-full bg-slate-50 text-slate-700 text-xs border border-slate-200/90 font-medium">
              Statutory Threshold: {Number(institution?.statutory_attendance_threshold ?? 75).toFixed(2)}%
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
                <span className="font-semibold text-slate-800">{institution?.app_display_name || `${shortName} AMS`}</span>
                <span className="text-[11px] text-slate-400">Institutional Edition</span>
              </div>
              <span className="px-1.5 py-0.5 rounded bg-slate-200/70 font-mono text-[10px] text-slate-700 font-semibold">{shortName}</span>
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
                    <Logo size={34} src={logoUrl} shortName={shortName} />
                    <div>
                      <div className="text-sm font-bold text-slate-900">{shortName}</div>
                      <div className="text-[11px] text-slate-500">{department}</div>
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
                <div className="font-semibold text-slate-800">{institutionName}</div>
                <div>{footerText || `${shortName} • Academic Portal`}</div>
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
