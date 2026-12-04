import { Link } from 'react-router-dom';
import { useApp } from '../../store/AppStore';
import { ROLE_HOME } from '../../components/Shell';
import { DEFAULT_INSTITUTION as COLLEGE } from '../../lib/constants';
import { Logo } from '../../components/ui';

/**
 * 404 Not Found Page (Academic Sovereign Design System).
 * Institutional screen rendered when a requested route or deep link does not exist.
 */
export default function NotFound() {
  const { role } = useApp();
  const homePath = role ? ROLE_HOME[role] : '/login';

  return (
    <div className="min-h-screen bg-surface flex flex-col items-center justify-center p-4 sm:p-6">
      <div className="w-full max-w-2xl rounded-2xl border border-outline-variant bg-surface-container-low p-8 text-center shadow-sm relative overflow-hidden">
        {/* Subtle Architectural Ambient Accent */}
        <div className="absolute -right-20 -top-20 w-80 h-80 rounded-full bg-secondary-container/20 blur-3xl pointer-events-none" />
        <div className="absolute -left-20 -bottom-20 w-64 h-64 rounded-full bg-primary-container/10 blur-2xl pointer-events-none" />

        <div className="relative z-10 flex flex-col items-center">
          <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-primary-container text-on-primary shadow-xs font-label-sm text-label-sm uppercase tracking-widest font-bold">
            <span className="material-symbols-outlined text-[16px]">error</span>
            <span>404 · NOT FOUND</span>
          </div>

          <h1 className="mt-4 font-display-lg text-2xl sm:text-3xl font-bold tracking-tight text-on-surface">
            Page Not Found
          </h1>

          <p className="mt-3 text-sm text-on-surface-variant leading-relaxed max-w-lg">
            The requested page or resource does not exist in the Attendance Management System. Please verify the URL or return to your institutional dashboard.
          </p>

          <div className="mt-6 pt-5 border-t border-outline-variant/60 w-full flex flex-col sm:flex-row items-center justify-center gap-3">
            <Link
              to={homePath}
              className="w-full sm:w-auto inline-flex items-center justify-center gap-2 rounded-xl bg-primary-container px-6 py-3 text-sm font-bold text-on-primary hover:bg-primary active:scale-95 transition-all shadow-sm focus:outline-none focus:ring-2 focus:ring-secondary focus:ring-offset-2"
            >
              <span className="material-symbols-outlined text-[18px]">home</span>
              <span>{role ? 'Return to dashboard' : 'Return to sign in'}</span>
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
