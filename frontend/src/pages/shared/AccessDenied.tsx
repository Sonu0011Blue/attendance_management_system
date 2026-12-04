import { Link } from 'react-router-dom';
import { useApp } from '../../store/AppStore';
import { ROLE_HOME } from '../../components/Shell';
import { DEFAULT_INSTITUTION as COLLEGE } from '../../lib/constants';
import { Logo } from '../../components/ui';

/**
 * 403 Access Denied Page (Academic Sovereign Design System).
 * Rendered when an authenticated user attempts to access an administrative or
 * departmental module outside their assigned institutional role.
 */
export default function AccessDenied() {
  const { role } = useApp();
  const homePath = role ? ROLE_HOME[role] : '/login';

  return (
    <div className="min-h-screen bg-surface flex flex-col items-center justify-center p-4 sm:p-6">
      <div className="w-full max-w-2xl rounded-2xl border border-outline-variant bg-surface-container-low p-8 shadow-sm relative overflow-hidden">
        {/* Architectural Background Accent */}
        <div className="absolute -right-20 -top-20 w-80 h-80 rounded-full bg-secondary-container/20 blur-3xl pointer-events-none" />
        <div className="absolute -left-20 -bottom-20 w-64 h-64 rounded-full bg-error-container/20 blur-2xl pointer-events-none" />

        <div className="relative z-10 flex flex-col items-center text-center">
          {/* Institutional Clearance Badge */}
          <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-error-container text-on-error-container shadow-xs font-label-sm text-label-sm uppercase tracking-widest font-bold">
            <span className="material-symbols-outlined text-[16px]">lock_person</span>
            <span>403 · ACCESS RESTRICTED</span>
          </div>

          <h1 className="mt-4 font-display-lg text-2xl sm:text-3xl font-bold tracking-tight text-on-surface">
            Access Restricted
          </h1>

          <p className="mt-3 text-sm text-on-surface-variant leading-relaxed max-w-lg">
            Your current account role does not have authorization to view this section of the system.
            Permissions are strictly enforced based on your institutional role (Faculty, HOD, or Admin) under Role-Based Access Control (RULE-AUTH-002).
          </p>

          {/* Active Session Identity Slate */}
          <div className="w-full mt-6 p-4 rounded-xl bg-surface-container-lowest border border-outline-variant text-left flex items-center justify-between gap-4">
            <div className="flex items-center gap-3 min-w-0">
              <div className="w-10 h-10 rounded-xl bg-surface-container flex items-center justify-center text-secondary shrink-0">
                <span className="material-symbols-outlined text-[20px]">badge</span>
              </div>
              <div className="min-w-0">
                <div className="font-bold text-sm text-on-surface truncate">Institutional Staff Member</div>
                <div className="text-xs text-on-surface-variant font-mono">
                  Role: <span className="font-semibold text-secondary uppercase">{role || 'Unassigned'}</span>
                </div>
              </div>
            </div>
            <span className="px-2.5 py-1 rounded-md bg-surface-container text-on-surface font-label-sm text-xs font-semibold shrink-0">
              Role-Based Access Control
            </span>
          </div>

          {/* Safe Exit & Recovery */}
          <div className="w-full mt-6 pt-5 border-t border-outline-variant/60 flex flex-col sm:flex-row items-center gap-3">
            <Link
              to={homePath}
              className="w-full sm:flex-1 inline-flex items-center justify-center gap-2 rounded-xl bg-primary-container px-4 py-3 text-sm font-bold text-on-primary hover:bg-primary active:scale-95 transition-all shadow-sm focus:outline-none focus:ring-2 focus:ring-secondary focus:ring-offset-2"
            >
              <span className="material-symbols-outlined text-[18px]">arrow_back</span>
              <span>{role ? 'Return to my authorized area' : 'Sign in with an authorized account'}</span>
            </Link>
          </div>

          <div className="mt-6 flex items-center justify-center gap-2 text-xs text-on-surface-variant font-medium">
            <Logo size={20} />
            <span>{COLLEGE.name} · {COLLEGE.department}</span>
          </div>
        </div>
      </div>
    </div>
  );
}
