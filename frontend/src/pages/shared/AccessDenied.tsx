import { Link } from 'react-router-dom';
import { ShieldAlert, ArrowLeft } from 'lucide-react';
import { useApp } from '../../store/AppStore';
import { ROLE_HOME } from '../../components/Shell';
import { COLLEGE } from '../../data/catalog';
import { Logo } from '../../components/ui';

/**
 * 403 Access Denied Page (Institutional Modern SaaS).
 * Rendered when an authenticated user attempts to access an administrative or
 * departmental module outside their assigned institutional role.
 */
export default function AccessDenied() {
  const { role } = useApp();
  const homePath = role ? ROLE_HOME[role] : '/login';

  return (
    <div className="min-h-screen bg-surface flex flex-col items-center justify-center p-4 sm:p-6">
      <div className="w-full max-w-md rounded-2xl border border-line bg-white p-7 text-center shadow-card sm:p-9">
        <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-2xl bg-bad-fill text-bad-text ring-8 ring-bad-fill/40">
          <ShieldAlert className="h-8 w-8" />
        </div>

        <span className="mt-5 inline-block rounded-full bg-bad-fill px-3 py-1 text-xs font-bold uppercase tracking-wider text-bad-text ring-1 ring-inset ring-bad-ring">
          403 · ACCESS RESTRICTED
        </span>

        <h1 className="mt-3 text-2xl font-bold tracking-tight text-ink-900 sm:text-3xl">
          Access Restricted
        </h1>

        <p className="mt-2.5 text-sm text-ink-600 leading-relaxed">
          Your current account role does not have authorization to view this section of the system.
          Permissions are enforced based on your institutional designation (Faculty, HOD, or Admin).
        </p>

        <div className="mt-6 pt-5 border-t border-line">
          <Link
            to={homePath}
            className="inline-flex w-full items-center justify-center gap-2 rounded-lg bg-navy px-4 py-3 text-sm font-bold text-white hover:bg-navy-800 active:bg-navy-900 transition-colors shadow-sm focus:outline-none focus:ring-2 focus:ring-accent focus:ring-offset-2"
          >
            <ArrowLeft className="h-4 w-4" />
            {role ? 'Return to my authorized area' : 'Sign in with an authorized account'}
          </Link>
        </div>

        <div className="mt-6 flex items-center justify-center gap-2 text-xs text-ink-400 font-medium">
          <Logo size={20} />
          <span>{COLLEGE.name} · {COLLEGE.department}</span>
        </div>
      </div>
    </div>
  );
}
