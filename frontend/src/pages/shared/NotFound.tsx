import { Link } from 'react-router-dom';
import { FileQuestion, Home } from 'lucide-react';
import { useApp } from '../../store/AppStore';
import { ROLE_HOME } from '../../components/Shell';
import { COLLEGE } from '../../data/catalog';
import { Logo } from '../../components/ui';

/**
 * 404 Not Found Page (Institutional Modern SaaS).
 * Institutional screen rendered when a requested route or deep link does not exist.
 */
export default function NotFound() {
  const { role } = useApp();
  const homePath = role ? ROLE_HOME[role] : '/login';

  return (
    <div className="min-h-screen bg-surface flex flex-col items-center justify-center p-4 sm:p-6">
      <div className="w-full max-w-md rounded-2xl border border-line bg-white p-7 text-center shadow-card sm:p-9">
        <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-2xl bg-surface-subtle text-ink-500 ring-8 ring-surface-subtle/50">
          <FileQuestion className="h-8 w-8" />
        </div>

        <span className="mt-5 inline-block rounded-full bg-navy px-3 py-1 text-xs font-bold uppercase tracking-wider text-white shadow-xs">
          404 · NOT FOUND
        </span>

        <h1 className="mt-3 text-2xl font-bold tracking-tight text-ink-900 sm:text-3xl">
          Page Not Found
        </h1>

        <p className="mt-2.5 text-sm text-ink-600 leading-relaxed">
          The requested page or resource does not exist in the Attendance Management System. Please verify the URL or return to your institutional dashboard.
        </p>

        <div className="mt-6 pt-5 border-t border-line">
          <Link
            to={homePath}
            className="inline-flex w-full items-center justify-center gap-2 rounded-lg bg-accent px-4 py-3 text-sm font-bold text-white hover:bg-accent-hover active:bg-accent-active transition-colors shadow-sm focus:outline-none focus:ring-2 focus:ring-accent focus:ring-offset-2"
          >
            <Home className="h-4 w-4" />
            {role ? 'Return to dashboard' : 'Return to sign in'}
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
