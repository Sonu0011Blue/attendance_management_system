import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Activity,
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  Database,
  Download,
  FileSpreadsheet,
  HardDrive,
  RefreshCw,
  Shield,
  ShieldCheck,
  TrendingUp,
  UploadCloud,
  UserCheck,
  Users,
} from 'lucide-react';
import { Card, PageHeader } from '../../components/ui';
import { operationsApi, type AdminOverviewData } from '../../lib/api';

export default function AdminDashboard() {
  const [loading, setLoading] = useState(true);
  const [data, setData] = useState<AdminOverviewData | null>(null);
  const [error, setError] = useState<string | null>(null);

  const fetchOverview = async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await operationsApi.getOverview();
      if (res.ok && res.data?.data) {
        setData(res.data.data);
      } else {
        setError(res.error?.message || 'Failed to load system overview metrics.');
      }
    } catch {
      setError('Network communication failure with the backend API.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchOverview();
  }, []);

  const counts = data?.counts;
  const jobs = data?.jobs;

  return (
    <div className="space-y-6 max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-6">
      <PageHeader
        title="Administration & Data Operations Portal"
        subtitle="Executive administrative control centre for institutional academic ledgers, automated batch extraction, database hygiene, and system safeguards."
        actions={
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={fetchOverview}
              disabled={loading}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700 shadow-xs hover:bg-slate-50 disabled:opacity-50"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
              Refresh Metrics
            </button>
            <Link
              to="/admin/upload"
              className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-3.5 py-2 text-xs font-semibold text-white shadow-xs hover:bg-blue-700"
            >
              <UploadCloud className="h-4 w-4" />
              Upload Data File
            </Link>
          </div>
        }
      />

      {error && (
        <div className="rounded-lg border border-red-200 bg-red-50 p-4 text-sm text-red-800">
          <div className="flex items-center gap-2 font-semibold">
            <AlertTriangle className="h-4 w-4 text-red-600" />
            Backend Connection Warning
          </div>
          <p className="mt-1 text-red-700">{error}</p>
        </div>
      )}

      {/* System Integrity & Safeguard Banner */}
      <Card className="border-blue-200 bg-gradient-to-r from-blue-900 to-indigo-950 p-5 text-white shadow-md">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-start gap-3.5">
            <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-blue-500/20 text-blue-300 ring-1 ring-white/20">
              <ShieldCheck className="h-6 w-6" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <span className="text-base font-bold text-white">Institutional Ledger Safeguard Active</span>
                {!data?.baseline_verified ? (
                  <span className="inline-flex items-center gap-1 rounded-full bg-amber-500/20 px-2 py-0.5 text-[11px] font-semibold text-amber-300 ring-1 ring-amber-500/30">
                    <span className="h-1.5 w-1.5 rounded-full bg-amber-400" />
                    {data?.baseline_verified === false ? 'Baseline Mismatch' : 'Baseline Not Present'}
                  </span>
                ) : (
                  <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/20 px-2 py-0.5 text-[11px] font-semibold text-emerald-300 ring-1 ring-emerald-500/30">
                    <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" />
                    Baseline Invariant Verified
                  </span>
                )}
              </div>
              <p className="mt-1 text-xs text-blue-200 leading-relaxed max-w-2xl">
                Active Runtime Database: <code className="rounded bg-black/30 px-1.5 py-0.5 text-blue-100 font-mono text-[11px]">{data?.active_database || 'unknown'}</code>.{' '}
                Protected production baseline <code className="rounded bg-black/30 px-1.5 py-0.5 text-blue-100 font-mono text-[11px]">db.sqlite3</code> is cryptographically locked with SHA-256 integrity verification.
              </p>
            </div>
          </div>
          <div className="flex shrink-0 items-center gap-2">
            <Link
              to="/admin/data-quality"
              className="inline-flex items-center gap-1.5 rounded-lg bg-white/10 px-3 py-2 text-xs font-medium text-white hover:bg-white/20 transition-colors"
            >
              <Activity className="h-3.5 w-3.5" />
              Live Diagnostics
            </Link>
            <Link
              to="/admin/backups"
              className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3 py-2 text-xs font-semibold text-white hover:bg-emerald-700 transition-colors shadow-xs"
            >
              <HardDrive className="h-3.5 w-3.5" />
              Safe Backups
            </Link>
          </div>
        </div>
      </Card>

      {/* KPI Stats Grid */}
      <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-6">
        <Card className="p-4">
          <div className="flex items-center justify-between text-slate-500 text-xs font-medium">
            <span>Total Students</span>
            <Users className="h-4 w-4 text-blue-600" />
          </div>
          <div className="mt-2 text-2xl font-bold tracking-tight text-slate-900">
            {loading ? '...' : counts?.students_total ?? 0}
          </div>
          <div className="mt-1 text-[11px] text-emerald-600 font-medium">
            {counts?.students_active ?? 0} Active Enrolled
          </div>
        </Card>

        <Card className="p-4">
          <div className="flex items-center justify-between text-slate-500 text-xs font-medium">
            <span>Faculty Members</span>
            <UserCheck className="h-4 w-4 text-indigo-600" />
          </div>
          <div className="mt-2 text-2xl font-bold tracking-tight text-slate-900">
            {loading ? '...' : counts?.faculty_count ?? 0}
          </div>
          <div className="mt-1 text-[11px] text-slate-500">
            Teaching Staff
          </div>
        </Card>

        <Card className="p-4">
          <div className="flex items-center justify-between text-slate-500 text-xs font-medium">
            <span>Departments</span>
            <TrendingUp className="h-4 w-4 text-amber-600" />
          </div>
          <div className="mt-2 text-2xl font-bold tracking-tight text-slate-900">
            {loading ? '...' : counts?.departments ?? 0}
          </div>
          <div className="mt-1 text-[11px] text-slate-500">
            {counts?.divisions ?? 0} Divisions Active
          </div>
        </Card>

        <Card className="p-4">
          <div className="flex items-center justify-between text-slate-500 text-xs font-medium">
            <span>Curriculum Subjects</span>
            <FileSpreadsheet className="h-4 w-4 text-violet-600" />
          </div>
          <div className="mt-2 text-2xl font-bold tracking-tight text-slate-900">
            {loading ? '...' : counts?.subjects ?? 0}
          </div>
          <div className="mt-1 text-[11px] text-slate-500">
            Theory & Lab Courses
          </div>
        </Card>

        <Card className="p-4">
          <div className="flex items-center justify-between text-slate-500 text-xs font-medium">
            <span>Lectures Conducted</span>
            <CheckCircle2 className="h-4 w-4 text-emerald-600" />
          </div>
          <div className="mt-2 text-2xl font-bold tracking-tight text-slate-900">
            {loading ? '...' : counts?.sessions_conducted ?? 0}
          </div>
          <div className="mt-1 text-[11px] text-slate-500">
            {counts?.attendance_records ?? 0} Student Marks
          </div>
        </Card>

        <Card className="p-4">
          <div className="flex items-center justify-between text-slate-500 text-xs font-medium">
            <span>Import Jobs</span>
            <Database className="h-4 w-4 text-teal-600" />
          </div>
          <div className="mt-2 text-2xl font-bold tracking-tight text-slate-900">
            {loading ? '...' : jobs?.total_imports ?? 0}
          </div>
          <div className="mt-1 text-[11px] text-slate-500">
            {jobs?.failed_jobs ?? 0} Failed / Needs Review
          </div>
        </Card>
      </div>

      {/* Quick Operations Actions Grid */}
      <div>
        <h2 className="text-sm font-bold uppercase tracking-wider text-slate-500 mb-3">
          Core Operational Workflows
        </h2>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <Link
            to="/admin/upload"
            className="group block rounded-xl border border-slate-200 bg-white p-5 shadow-xs transition hover:border-blue-300 hover:shadow-md"
          >
            <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-blue-50 text-blue-600 group-hover:bg-blue-600 group-hover:text-white transition-colors">
              <UploadCloud className="h-5 w-5" />
            </div>
            <h3 className="mt-3.5 text-sm font-bold text-slate-900">Data Upload Centre</h3>
            <p className="mt-1 text-xs text-slate-500 leading-relaxed">
              Upload institutional Excel, CSV, or PDF rosters with automatic schema detection and column normalization.
            </p>
            <div className="mt-3 flex items-center gap-1 text-xs font-semibold text-blue-600 group-hover:gap-1.5 transition-all">
              <span>Start Upload</span>
              <ArrowRight className="h-3.5 w-3.5" />
            </div>
          </Link>

          <Link
            to="/admin/extraction"
            className="group block rounded-xl border border-slate-200 bg-white p-5 shadow-xs transition hover:border-indigo-300 hover:shadow-md"
          >
            <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-indigo-50 text-indigo-600 group-hover:bg-indigo-600 group-hover:text-white transition-colors">
              <FileSpreadsheet className="h-5 w-5" />
            </div>
            <h3 className="mt-3.5 text-sm font-bold text-slate-900">Extraction Workbench</h3>
            <p className="mt-1 text-xs text-slate-500 leading-relaxed">
              8-step extraction review pipeline: edit cells, fix missing fields, inspect validation errors, and preview diffs.
            </p>
            <div className="mt-3 flex items-center gap-1 text-xs font-semibold text-indigo-600 group-hover:gap-1.5 transition-all">
              <span>Open Workbench</span>
              <ArrowRight className="h-3.5 w-3.5" />
            </div>
          </Link>

          <Link
            to="/admin/data-quality"
            className="group block rounded-xl border border-slate-200 bg-white p-5 shadow-xs transition hover:border-emerald-300 hover:shadow-md"
          >
            <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-emerald-50 text-emerald-600 group-hover:bg-emerald-600 group-hover:text-white transition-colors">
              <Activity className="h-5 w-5" />
            </div>
            <h3 className="mt-3.5 text-sm font-bold text-slate-900">Database & Data Quality</h3>
            <p className="mt-1 text-xs text-slate-500 leading-relaxed">
              Real-time non-destructive anomaly audit: orphaned enrollments, PRN collisions, and timetable room clashes.
            </p>
            <div className="mt-3 flex items-center gap-1 text-xs font-semibold text-emerald-600 group-hover:gap-1.5 transition-all">
              <span>Run Audit Scan</span>
              <ArrowRight className="h-3.5 w-3.5" />
            </div>
          </Link>

          <Link
            to="/admin/users"
            className="group block rounded-xl border border-slate-200 bg-white p-5 shadow-xs transition hover:border-purple-300 hover:shadow-md"
          >
            <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-purple-50 text-purple-600 group-hover:bg-purple-600 group-hover:text-white transition-colors">
              <Shield className="h-5 w-5" />
            </div>
            <h3 className="mt-3.5 text-sm font-bold text-slate-900">User & Role Administration</h3>
            <p className="mt-1 text-xs text-slate-500 leading-relaxed">
              Role assignment across Faculty, HOD, Admin, Principal, and Office with audited reasons and MFA controls.
            </p>
            <div className="mt-3 flex items-center gap-1 text-xs font-semibold text-purple-600 group-hover:gap-1.5 transition-all">
              <span>Manage Accounts</span>
              <ArrowRight className="h-3.5 w-3.5" />
            </div>
          </Link>
        </div>
      </div>

      {/* Two Column Layout: Recent Import Jobs & System Alerts */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        {/* Recent Import Jobs (2 cols) */}
        <div className="lg:col-span-2 space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-bold uppercase tracking-wider text-slate-500">
              Recent Ingestion & Extraction Jobs
            </h2>
            <Link to="/admin/jobs" className="text-xs font-semibold text-blue-600 hover:underline">
              View All Jobs →
            </Link>
          </div>

          <Card className="divide-y divide-slate-100 overflow-hidden">
            {!jobs?.recent_jobs || jobs.recent_jobs.length === 0 ? (
              <div className="p-8 text-center text-slate-500 text-sm">
                <Database className="mx-auto h-8 w-8 text-slate-300 mb-2" />
                No data import jobs executed yet.
                <div className="mt-2">
                  <Link to="/admin/upload" className="text-xs font-semibold text-blue-600 hover:underline">
                    Upload your first CSV/Excel roster →
                  </Link>
                </div>
              </div>
            ) : (
              jobs.recent_jobs.map((job) => (
                <div key={job.id} className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 hover:bg-slate-50/70 transition-colors">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <span className="font-semibold text-sm text-slate-900 truncate">
                        {job.source_filename}
                      </span>
                      <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-bold text-slate-600">
                        {job.dataset_type}
                      </span>
                    </div>
                    <div className="mt-1 flex items-center gap-3 text-xs text-slate-500">
                      <span>{job.total_rows} total rows</span>
                      <span>•</span>
                      <span className="text-emerald-600 font-medium">{job.imported_rows} imported</span>
                      {job.invalid_rows > 0 && (
                        <>
                          <span>•</span>
                          <span className="text-amber-600 font-medium">{job.invalid_rows} invalid</span>
                        </>
                      )}
                      <span>•</span>
                      <span className="text-slate-400 font-mono text-[11px] truncate max-w-[120px]">
                        {job.file_hash.substring(0, 10)}...
                      </span>
                    </div>
                  </div>

                  <div className="flex shrink-0 items-center gap-2">
                    <span
                      className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-semibold ${
                        job.status === 'COMPLETED'
                          ? 'bg-emerald-50 text-emerald-700 ring-1 ring-emerald-200'
                          : job.status === 'FAILED'
                          ? 'bg-red-50 text-red-700 ring-1 ring-red-200'
                          : job.status === 'AWAITING_CONFIRMATION'
                          ? 'bg-amber-50 text-amber-700 ring-1 ring-amber-200'
                          : 'bg-blue-50 text-blue-700 ring-1 ring-blue-200'
                      }`}
                    >
                      {job.status.replace(/_/g, ' ')}
                    </span>
                    <Link
                      to={`/admin/extraction/${job.id}`}
                      className="rounded border border-slate-200 bg-white px-2.5 py-1 text-xs font-semibold text-slate-700 hover:bg-slate-50 shadow-2xs"
                    >
                      Review
                    </Link>
                  </div>
                </div>
              ))
            )}
          </Card>
        </div>

        {/* System Notices & Institutional Alerts (1 col) */}
        <div className="space-y-3">
          <h2 className="text-sm font-bold uppercase tracking-wider text-slate-500">
            System Alerts & Operational Hygiene
          </h2>

          <Card className="p-4 space-y-3">
            {data?.alerts && data.alerts.length > 0 ? (
              data.alerts.map((alert) => (
                <div
                  key={alert.id}
                  className={`rounded-lg p-3 text-xs border ${
                    alert.type === 'critical'
                      ? 'border-red-200 bg-red-50 text-red-900'
                      : alert.type === 'warning'
                      ? 'border-amber-200 bg-amber-50 text-amber-900'
                      : 'border-blue-200 bg-blue-50 text-blue-900'
                  }`}
                >
                  <div className="flex items-center gap-1.5 font-bold">
                    {alert.type === 'critical' ? (
                      <AlertTriangle className="h-3.5 w-3.5 text-red-600" />
                    ) : alert.type === 'warning' ? (
                      <AlertTriangle className="h-3.5 w-3.5 text-amber-600" />
                    ) : (
                      <CheckCircle2 className="h-3.5 w-3.5 text-blue-600" />
                    )}
                    {alert.title}
                  </div>
                  <p className="mt-1 leading-relaxed opacity-90">{alert.message}</p>
                </div>
              ))
            ) : (
              <div className="flex items-center gap-2 text-xs text-emerald-700 bg-emerald-50 p-3 rounded-lg border border-emerald-200">
                <CheckCircle2 className="h-4 w-4 text-emerald-600 shrink-0" />
                <span>All operational subsystems healthy. Zero unresolved system alerts.</span>
              </div>
            )}

            <div className="pt-2 border-t border-slate-100">
              <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-400 mb-2">
                Download Standard Templates
              </div>
              <div className="space-y-1.5">
                <a
                  href="/api/v1/operations/templates/download/?dataset=STUDENTS&format=csv"
                  download="students_template.csv"
                  className="flex items-center justify-between text-xs text-slate-600 hover:text-blue-600 p-1.5 rounded hover:bg-slate-50"
                >
                  <span>Student Ledger (CSV)</span>
                  <Download className="h-3.5 w-3.5 text-slate-400" />
                </a>
                <a
                  href="/api/v1/operations/templates/download/?dataset=FACULTY&format=csv"
                  download="faculty_template.csv"
                  className="flex items-center justify-between text-xs text-slate-600 hover:text-blue-600 p-1.5 rounded hover:bg-slate-50"
                >
                  <span>Faculty Directory (CSV)</span>
                  <Download className="h-3.5 w-3.5 text-slate-400" />
                </a>
                <a
                  href="/api/v1/operations/templates/download/?dataset=SUBJECTS&format=csv"
                  download="subjects_template.csv"
                  className="flex items-center justify-between text-xs text-slate-600 hover:text-blue-600 p-1.5 rounded hover:bg-slate-50"
                >
                  <span>Curriculum Subjects (CSV)</span>
                  <Download className="h-3.5 w-3.5 text-slate-400" />
                </a>
              </div>
            </div>
          </Card>
        </div>
      </div>
    </div>
  );
}
