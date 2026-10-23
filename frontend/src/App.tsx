import { lazy, Suspense, type ReactNode } from 'react';
import { HashRouter, Navigate, Route, Routes } from 'react-router-dom';
import type { Role } from './types';
import { AppProvider, useApp } from './store/AppStore';
import { ToastProvider } from './components/Toast';
import { AppLayout, ROLE_HOME } from './components/Shell';

// Route-level code splitting (PERF-FE-01) for optimized bundle loading and role isolation
const Login = lazy(() => import('./pages/auth/Login'));
const Today = lazy(() => import('./pages/faculty/Today'));
const FacultyTimetable = lazy(() => import('./pages/faculty/Timetable'));
const History = lazy(() => import('./pages/faculty/History'));
const Corrections = lazy(() => import('./pages/faculty/Corrections'));
const MarkAttendance = lazy(() => import('./pages/faculty/MarkAttendance'));
const Dashboard = lazy(() => import('./pages/hod/Dashboard'));
const Approvals = lazy(() => import('./pages/hod/Approvals'));
const Reports = lazy(() => import('./pages/shared/Reports'));
const Students = lazy(() => import('./pages/admin/Students'));
const TimetableSetup = lazy(() => import('./pages/admin/TimetableSetup'));
const AuditLog = lazy(() => import('./pages/admin/AuditLog'));

function RouteLoadingFallback() {
  return (
    <div className="min-h-[40vh] flex items-center justify-center p-8">
      <div className="flex flex-col items-center gap-3">
        <div className="h-8 w-8 animate-spin rounded-full border-4 border-emerald-600 border-t-transparent" />
        <span className="text-xs font-medium text-slate-500">Loading view...</span>
      </div>
    </div>
  );
}

/** Signed-out users go to /login; a signed-in user on another role's URL goes to their own home. */
function RequireRole({ role, children }: { role: Role; children: ReactNode }) {
  const { role: current } = useApp();
  if (!current) return <Navigate to="/login" replace />;
  if (current !== role) return <Navigate to={ROLE_HOME[current]} replace />;
  return <>{children}</>;
}

function Home() {
  const { role } = useApp();
  return <Navigate to={role ? ROLE_HOME[role] : '/login'} replace />;
}

export default function App() {
  return (
    // Hash routing works on any static host (Apache/PHP shared hosting) with no rewrite rules.
    <HashRouter>
      <AppProvider>
        <ToastProvider>
          <Suspense fallback={<RouteLoadingFallback />}>
            <Routes>
              <Route path="/login" element={<Login />} />
              <Route path="/faculty" element={<RequireRole role="faculty"><AppLayout key="faculty" role="faculty" /></RequireRole>}>
                <Route index element={<Today />} />
                <Route path="timetable" element={<FacultyTimetable />} />
                <Route path="history" element={<History />} />
                <Route path="corrections" element={<Corrections />} />
                <Route path="session/:id" element={<MarkAttendance />} />
              </Route>
              <Route path="/hod" element={<RequireRole role="hod"><AppLayout key="hod" role="hod" /></RequireRole>}>
                <Route index element={<Dashboard />} />
                <Route path="approvals" element={<Approvals />} />
                <Route path="reports" element={<Reports />} />
              </Route>
              <Route path="/admin" element={<RequireRole role="admin"><AppLayout key="admin" role="admin" /></RequireRole>}>
                <Route index element={<Students />} />
                <Route path="timetable" element={<TimetableSetup />} />
                <Route path="reports" element={<Reports />} />
                <Route path="audit" element={<AuditLog />} />
              </Route>
              <Route path="*" element={<Home />} />
            </Routes>
          </Suspense>
        </ToastProvider>
      </AppProvider>
    </HashRouter>
  );
}
