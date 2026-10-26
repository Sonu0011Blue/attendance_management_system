import { lazy, Suspense, type ReactNode } from 'react';
import { HashRouter, Navigate, Route, Routes } from 'react-router-dom';
import type { Role } from './types';
import { AppProvider, useApp } from './store/AppStore';
import { ToastProvider } from './components/Toast';
import { AppLayout } from './components/Shell';
import { ErrorBoundary } from './components/ErrorBoundary';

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
const PrincipalDashboard = lazy(() => import('./pages/principal/PrincipalDashboard'));
const DepartmentAnalytics = lazy(() => import('./pages/principal/DepartmentAnalytics'));
const DefaulterMonitoring = lazy(() => import('./pages/principal/DefaulterMonitoring'));
const OfficeDashboard = lazy(() => import('./pages/office/OfficeDashboard'));
const StudentDirectory = lazy(() => import('./pages/office/StudentDirectory'));
const SpaceAllocation = lazy(() => import('./pages/office/SpaceAllocation'));
const IncompleteFollowup = lazy(() => import('./pages/office/IncompleteFollowup'));
const AttendanceRegister = lazy(() => import('./pages/office/AttendanceRegister'));
const CorrectionsTracker = lazy(() => import('./pages/office/CorrectionsTracker'));
const NotFound = lazy(() => import('./pages/shared/NotFound'));
const AccessDenied = lazy(() => import('./pages/shared/AccessDenied'));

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

/** Signed-out users go to /login; a signed-in user on another role's URL gets explicit Access Denied feedback. */
function RequireRole({ role, children }: { role: Role; children: ReactNode }) {
  const { role: current } = useApp();
  if (!current) return <Navigate to="/login" replace />;
  if (current !== role) return <Navigate to="/access-denied" replace />;
  return <>{children}</>;
}

export default function App() {
  return (
    <ErrorBoundary>
      {/* Hash routing works on any static host (Apache/PHP shared hosting) with no rewrite rules. */}
      <HashRouter>
        <AppProvider>
          <ToastProvider>
            <Suspense fallback={<RouteLoadingFallback />}>
              <Routes>
                <Route path="/login" element={<Login />} />
                <Route path="/access-denied" element={<AccessDenied />} />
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
                <Route path="/principal" element={<RequireRole role="principal"><AppLayout key="principal" role="principal" /></RequireRole>}>
                  <Route index element={<PrincipalDashboard />} />
                  <Route path="overview" element={<DepartmentAnalytics />} />
                  <Route path="defaulters" element={<DefaulterMonitoring />} />
                  <Route path="reports" element={<Reports />} />
                  <Route path="audit" element={<AuditLog />} />
                </Route>
                <Route path="/office" element={<RequireRole role="office"><AppLayout key="office" role="office" /></RequireRole>}>
                  <Route index element={<OfficeDashboard />} />
                  <Route path="students" element={<StudentDirectory />} />
                  <Route path="space" element={<SpaceAllocation />} />
                  <Route path="register" element={<AttendanceRegister />} />
                  <Route path="incomplete" element={<IncompleteFollowup />} />
                  <Route path="corrections" element={<CorrectionsTracker />} />
                  <Route path="reports" element={<Reports />} />
                </Route>
                <Route path="/" element={<Navigate to="/login" replace />} />
                <Route path="*" element={<NotFound />} />
              </Routes>
            </Suspense>
          </ToastProvider>
        </AppProvider>
      </HashRouter>
    </ErrorBoundary>
  );
}
