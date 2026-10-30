import { useLocation, useNavigate } from 'react-router-dom';
import { useApp } from '../store/AppStore';

export interface NavigationState {
  from?: string;
  fromTitle?: string;
  scrollY?: number;
  [key: string]: unknown;
}

/**
 * Validates that a navigation target is a safe internal relative route.
 * Disallows external URLs, protocol-relative attacks (//), javascript: schemes, etc.
 */
export function isValidInternalRoute(path?: unknown): path is string {
  if (!path || typeof path !== 'string') return false;
  const trimmed = path.trim();
  // Must start with '/' and not '//' or '/\'
  if (!trimmed.startsWith('/') || trimmed.startsWith('//') || trimmed.startsWith('/\\')) {
    return false;
  }
  // Disallow scheme indicators anywhere in the route
  if (
    trimmed.includes('://') ||
    trimmed.toLowerCase().startsWith('javascript:') ||
    trimmed.toLowerCase().startsWith('data:')
  ) {
    return false;
  }
  return true;
}

/**
 * Helper to generate a typed state payload when linking to another route.
 */
export function getNavigationState(
  location: { pathname: string; search?: string },
  title?: string
): NavigationState {
  return {
    from: `${location.pathname}${location.search || ''}`,
    fromTitle: title,
    scrollY: typeof window !== 'undefined' ? window.scrollY : 0,
  };
}

/**
 * Resolves a role-appropriate default fallback destination.
 */
export function getRoleFallback(role?: string | null): string {
  switch (role) {
    case 'hod':
      return '/hod';
    case 'admin':
      return '/admin';
    case 'principal':
      return '/principal';
    case 'office':
      return '/office';
    case 'platform':
      return '/platform';
    case 'faculty':
    default:
      return '/faculty';
  }
}

/**
 * Derives a human-readable title from a route path.
 */
export function getTitleFromRoute(path: string): string {
  if (path.startsWith('/faculty/history')) return 'Lectures Archive';
  if (path.startsWith('/faculty/timetable')) return 'Weekly Timetable';
  if (path.startsWith('/faculty/corrections')) return 'Corrections';
  if (path === '/faculty' || path.startsWith('/faculty?')) return "Today's Schedule";
  if (path.startsWith('/hod/approvals')) return 'Approval Queue';
  if (path.startsWith('/hod/reports')) return 'Attendance Reports';
  if (path.startsWith('/hod/timetable-requests')) return 'Timetable Requests';
  if (path === '/hod' || path.startsWith('/hod?')) return 'HOD Dashboard';
  if (path.startsWith('/admin')) return 'Admin Console';
  if (path.startsWith('/office')) return 'Office Workspace';
  if (path.startsWith('/principal')) return 'Executive Dashboard';
  return 'Previous Page';
}

/**
 * Primary contextual back-navigation hook.
 * Inspects router state and search params to navigate back to the originating page
 * while preserving active filters, selected dates, and tabs.
 */
export function useContextualBack(defaultFallback?: string) {
  const location = useLocation();
  const navigate = useNavigate();
  const { role } = useApp();

  const state = (location.state as NavigationState | null) || null;
  const fromState = state?.from;

  // Also check if `?from=` or `?returnTo=` was passed as query param
  const searchParams = new URLSearchParams(location.search);
  const fromQuery = searchParams.get('from') || searchParams.get('returnTo');

  const rawCandidate = fromState || fromQuery;
  const hasValidOrigin = isValidInternalRoute(rawCandidate);

  // Fallback destination
  const fallback =
    defaultFallback && isValidInternalRoute(defaultFallback)
      ? defaultFallback
      : getRoleFallback(role);

  const backTarget = hasValidOrigin ? (rawCandidate as string) : fallback;

  // Derives title for tooltips and aria-labels
  const fromTitle = state?.fromTitle || getTitleFromRoute(backTarget);

  const goBack = (opts?: { replace?: boolean } | unknown) => {
    const isReplace = Boolean(opts && typeof opts === 'object' && 'replace' in opts && (opts as { replace?: boolean }).replace);
    navigate(backTarget, {
      replace: isReplace,
      state: state?.scrollY ? { restoreScrollY: state.scrollY } : undefined,
    });
  };

  return {
    backTarget,
    fromTitle,
    hasValidOrigin,
    goBack,
    state,
  };
}
