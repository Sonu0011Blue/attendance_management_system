import { useEffect, useState } from 'react';
import { useNavigate, useLocation } from 'react-router-dom';
import {
  Users,
  CalendarDays,
  Clock,
  CheckCircle2,
  FileText,
  RefreshCw,
  ArrowRight,
  Send,
  Search,
} from 'lucide-react';
import { reportsApi, correctionsApi } from '../../lib/api';
import { useDocumentTitle } from '../../lib/useDocumentTitle';
import { Button, Banner } from '../../components/ui';
import { cn } from '../../lib/format';

export default function OfficeDashboard() {
  useDocumentTitle('Institute Office Dashboard');
  const navigate = useNavigate();
  const location = useLocation();

  const navTo = (path: string) => {
    navigate(path, { state: { from: `${location.pathname}${location.search}`, fromTitle: 'Office Dashboard' } });
  };

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [summary, setSummary] = useState<{
    metrics: {
      total_students: number;
      overall_attendance_percentage: number;
      total_defaulters: number;
      total_departments: number;
      total_faculty: number;
      sessions_today: number;
      conducted_today: number;
      pending_today: number;
      incomplete_past_sessions: number;
    };
    departments: any[];
  } | null>(null);

  const [incompleteCount, setIncompleteCount] = useState<number>(0);
  const [correctionsCount, setCorrectionsCount] = useState<number>(0);

  const fetchDashboardData = async () => {
    setLoading(true);
    setError(null);
    try {
      const [sumRes, incRes, corrRes] = await Promise.all([
        reportsApi.getInstitutionSummary(),
        reportsApi.getIncompleteSessions(),
        correctionsApi.getRequests(),
      ]);

      if (sumRes.ok && sumRes.data) setSummary(sumRes.data);
      if (incRes.ok && incRes.data) setIncompleteCount(incRes.data.total_incomplete || 0);
      if (corrRes.ok && corrRes.data) {
        setCorrectionsCount(corrRes.data.count || corrRes.data.results?.length || 0);
      }
    } catch (e: any) {
      setError(e.message || 'Error loading office dashboard metrics.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchDashboardData();
  }, []);

  if (loading) {
    return (
      <div className="flex min-h-[50vh] items-center justify-center">
        <div className="flex flex-col items-center gap-3">
          <div className="h-8 w-8 animate-spin rounded-full border-4 border-blue-600 border-t-transparent" />
          <span className="text-sm font-medium text-slate-500">Loading academic office operations...</span>
        </div>
      </div>
    );
  }

  const m = summary?.metrics || {
    total_students: 0,
    overall_attendance_percentage: 100,
    total_defaulters: 0,
    total_departments: 0,
    total_faculty: 0,
    sessions_today: 0,
    conducted_today: 0,
    pending_today: 0,
    incomplete_past_sessions: 0,
  };

  return (
    <div className="space-y-6 max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 pb-4 border-b border-slate-200">
        <div>
          <h1 className="text-2xl font-bold text-slate-900 tracking-tight">Academic Office Operations Workspace</h1>
          <p className="text-sm text-slate-500 mt-1">
            Government College of Engineering, Kolhapur · Centralized Records, Space Allocations &amp; Registers
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Button variant="secondary" onClick={fetchDashboardData} className="flex items-center gap-2 text-xs">
            <RefreshCw className="h-3.5 w-3.5" />
            Refresh Operations
          </Button>
          <Button variant="primary" onClick={() => navTo('/office/register')} className="flex items-center gap-2 text-xs">
            <FileText className="h-3.5 w-3.5" />
            Attendance Register
          </Button>
        </div>
      </div>

      {error && (
        <Banner tone="red">
          {error}
        </Banner>
      )}

      {/* Primary KPI Grid */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        {/* Total Students */}
        <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs transition hover:shadow-md cursor-pointer" onClick={() => navTo('/office/students')}>
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-slate-500 uppercase tracking-wider">Enrolled Students</span>
            <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-blue-50 text-blue-600">
              <Users className="h-5 w-5" />
            </div>
          </div>
          <div className="mt-3 flex items-baseline gap-2">
            <span className="text-3xl font-extrabold text-slate-900 tracking-tight">{m.total_students}</span>
            <span className="text-xs text-slate-500">enrolled</span>
          </div>
          <div className="mt-2 flex items-center justify-between text-xs text-blue-600 font-medium">
            <span>Student Directory</span>
            <ArrowRight className="h-3 w-3" />
          </div>
        </div>

        {/* Incomplete / Overdue Filings */}
        <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs transition hover:shadow-md cursor-pointer" onClick={() => navTo('/office/incomplete')}>
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-slate-500 uppercase tracking-wider">Incomplete Filings</span>
            <div className={cn(
              "flex h-9 w-9 items-center justify-center rounded-lg",
              incompleteCount > 0 ? "bg-amber-50 text-amber-600" : "bg-emerald-50 text-emerald-600"
            )}>
              <Clock className="h-5 w-5" />
            </div>
          </div>
          <div className="mt-3 flex items-baseline gap-2">
            <span className={cn(
              "text-3xl font-extrabold tracking-tight",
              incompleteCount > 0 ? "text-amber-700" : "text-emerald-700"
            )}>
              {incompleteCount}
            </span>
            <span className="text-xs text-slate-500">overdue sessions</span>
          </div>
          <div className="mt-2 flex items-center justify-between text-xs text-amber-600 font-medium">
            <span>Dispatch Reminders</span>
            <ArrowRight className="h-3 w-3" />
          </div>
        </div>

        {/* Academic Departments & Programs */}
        <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs transition hover:shadow-md cursor-pointer" onClick={() => navTo('/office/space')}>
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-slate-500 uppercase tracking-wider">Space &amp; Timetable</span>
            <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-indigo-50 text-indigo-600">
              <CalendarDays className="h-5 w-5" />
            </div>
          </div>
          <div className="mt-3 flex items-baseline gap-2">
            <span className="text-3xl font-extrabold text-slate-900 tracking-tight">4 Blocks</span>
            <span className="text-xs text-slate-500">Rooms &amp; Labs</span>
          </div>
          <div className="mt-2 flex items-center justify-between text-xs text-indigo-600 font-medium">
            <span>Inspect Allocations</span>
            <ArrowRight className="h-3 w-3" />
          </div>
        </div>

        {/* Corrections Ledger */}
        <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs transition hover:shadow-md cursor-pointer" onClick={() => navTo('/office/corrections')}>
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-slate-500 uppercase tracking-wider">Attendance Corrections</span>
            <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-purple-50 text-purple-600">
              <CheckCircle2 className="h-5 w-5" />
            </div>
          </div>
          <div className="mt-3 flex items-baseline gap-2">
            <span className="text-3xl font-extrabold text-slate-900 tracking-tight">{correctionsCount}</span>
            <span className="text-xs text-slate-500">logged requests</span>
          </div>
          <div className="mt-2 flex items-center justify-between text-xs text-purple-600 font-medium">
            <span>View Tracker</span>
            <ArrowRight className="h-3 w-3" />
          </div>
        </div>
      </div>

      {/* Operational Workflows & Quick Actions */}
      <div className="rounded-xl border border-slate-200 bg-white shadow-xs p-6">
        <h2 className="text-base font-bold text-slate-900 mb-4">Core Operational Workflows</h2>
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <div className="p-4 rounded-xl border border-slate-200 bg-slate-50/50 hover:bg-white hover:border-blue-400 hover:shadow-xs transition group cursor-pointer" onClick={() => navTo('/office/register')}>
            <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-blue-100 text-blue-700 mb-3 group-hover:scale-105 transition-transform">
              <FileText className="h-5 w-5" />
            </div>
            <h3 className="font-bold text-slate-900 text-sm">Official Attendance Register</h3>
            <p className="text-xs text-slate-500 mt-1">
              Generate and print statutory division attendance registers with theory and lab breakdown in PDF/CSV format.
            </p>
          </div>

          <div className="p-4 rounded-xl border border-slate-200 bg-slate-50/50 hover:bg-white hover:border-amber-400 hover:shadow-xs transition group cursor-pointer" onClick={() => navTo('/office/incomplete')}>
            <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-amber-100 text-amber-700 mb-3 group-hover:scale-105 transition-transform">
              <Send className="h-5 w-5" />
            </div>
            <h3 className="font-bold text-slate-900 text-sm">Filing Reminders &amp; Follow-up</h3>
            <p className="text-xs text-slate-500 mt-1">
              Track lecture sessions unfinalized by faculty and send instant compliance notices logged to the audit ledger.
            </p>
          </div>

          <div className="p-4 rounded-xl border border-slate-200 bg-slate-50/50 hover:bg-white hover:border-indigo-400 hover:shadow-xs transition group cursor-pointer" onClick={() => navTo('/office/students')}>
            <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-indigo-100 text-indigo-700 mb-3 group-hover:scale-105 transition-transform">
              <Search className="h-5 w-5" />
            </div>
            <h3 className="font-bold text-slate-900 text-sm">Centralized Student Registry</h3>
            <p className="text-xs text-slate-500 mt-1">
              Look up student records across engineering branches, examine enrollment statuses, and verify official PRNs.
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}
