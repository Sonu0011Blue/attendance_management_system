import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Users,
  TrendingUp,
  AlertTriangle,
  CalendarDays,
  FileText,
  ArrowRight,
  RefreshCw,
  CheckCircle2,
  Activity,
} from 'lucide-react';
import { reportsApi } from '../../lib/api';
import { useDocumentTitle } from '../../lib/useDocumentTitle';
import { Button, Banner } from '../../components/ui';
import { cn } from '../../lib/format';

export default function PrincipalDashboard() {
  useDocumentTitle('Principal Executive Dashboard');
  const navigate = useNavigate();

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [data, setData] = useState<{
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
    departments: Array<{
      id: number;
      name: string;
      code: string;
      total_students: number;
      average_attendance: number;
      defaulters_count: number;
      faculty_count: number;
      sessions_conducted: number;
    }>;
    defaulters: any[];
    recent_activity: any[];
  } | null>(null);

  const fetchSummary = async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await reportsApi.getInstitutionSummary();
      if (res.ok && res.data) {
        setData(res.data);
      } else {
        setError(res.error?.message || 'Failed to load institutional summary.');
      }
    } catch (e: any) {
      setError(e.message || 'Error communicating with attendance API.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchSummary();
  }, []);

  if (loading) {
    return (
      <div className="flex min-h-[50vh] items-center justify-center">
        <div className="flex flex-col items-center gap-3">
          <div className="h-8 w-8 animate-spin rounded-full border-4 border-blue-600 border-t-transparent" />
          <span className="text-sm font-medium text-slate-500">Aggregating institutional performance metrics...</span>
        </div>
      </div>
    );
  }

  const m = data?.metrics || {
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
      {/* Executive Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 pb-4 border-b border-slate-200">
        <div>
          <h1 className="text-2xl font-bold text-slate-900 tracking-tight">Institutional Executive Oversight</h1>
          <p className="text-sm text-slate-500 mt-1">
            Government College of Engineering, Kolhapur · Academic Performance &amp; Statutory Compliance Ledger
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Button variant="secondary" onClick={fetchSummary} className="flex items-center gap-2 text-xs">
            <RefreshCw className="h-3.5 w-3.5" />
            Refresh Metrics
          </Button>
          <Button variant="primary" onClick={() => navigate('/principal/reports')} className="flex items-center gap-2 text-xs">
            <FileText className="h-3.5 w-3.5" />
            Statutory Reports
          </Button>
        </div>
      </div>

      {error && (
        <Banner tone="red">
          {error}
        </Banner>
      )}

      {/* Primary KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        {/* Overall Attendance */}
        <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs transition hover:shadow-md">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-slate-500 uppercase tracking-wider">Institution Average</span>
            <div className={cn(
              "flex h-9 w-9 items-center justify-center rounded-lg",
              m.overall_attendance_percentage >= 75 ? "bg-emerald-50 text-emerald-600" : "bg-rose-50 text-rose-600"
            )}>
              <TrendingUp className="h-5 w-5" />
            </div>
          </div>
          <div className="mt-3 flex items-baseline gap-2">
            <span className={cn(
              "text-3xl font-extrabold tracking-tight",
              m.overall_attendance_percentage >= 75 ? "text-emerald-700" : "text-rose-700"
            )}>
              {m.overall_attendance_percentage}%
            </span>
            <span className="text-xs text-slate-400">Statutory min 75.0%</span>
          </div>
          <div className="mt-2 w-full bg-slate-100 rounded-full h-1.5 overflow-hidden">
            <div
              className={cn("h-1.5 rounded-full", m.overall_attendance_percentage >= 75 ? "bg-emerald-500" : "bg-rose-500")}
              style={{ width: `${Math.min(100, m.overall_attendance_percentage)}%` }}
            />
          </div>
        </div>

        {/* Total Enrolled Students */}
        <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs transition hover:shadow-md">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-slate-500 uppercase tracking-wider">Total Active Students</span>
            <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-blue-50 text-blue-600">
              <Users className="h-5 w-5" />
            </div>
          </div>
          <div className="mt-3 flex items-baseline gap-2">
            <span className="text-3xl font-extrabold text-slate-900 tracking-tight">{m.total_students}</span>
            <span className="text-xs text-slate-500">across {m.total_departments} depts</span>
          </div>
          <div className="mt-2 text-xs text-slate-500">
            {m.total_faculty} teaching faculty deployed
          </div>
        </div>

        {/* Defaulter / At-Risk Count */}
        <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs transition hover:shadow-md cursor-pointer" onClick={() => navigate('/principal/defaulters')}>
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-slate-500 uppercase tracking-wider">Defaulters (&lt;75%)</span>
            <div className={cn(
              "flex h-9 w-9 items-center justify-center rounded-lg",
              m.total_defaulters > 0 ? "bg-amber-50 text-amber-600" : "bg-emerald-50 text-emerald-600"
            )}>
              <AlertTriangle className="h-5 w-5" />
            </div>
          </div>
          <div className="mt-3 flex items-baseline gap-2">
            <span className={cn(
              "text-3xl font-extrabold tracking-tight",
              m.total_defaulters > 0 ? "text-amber-700" : "text-emerald-700"
            )}>
              {m.total_defaulters}
            </span>
            <span className="text-xs text-slate-500">at-risk students</span>
          </div>
          <div className="mt-2 flex items-center justify-between text-xs text-blue-600 font-medium">
            <span>View Defaulter Roster</span>
            <ArrowRight className="h-3 w-3" />
          </div>
        </div>

        {/* Sessions Today & Compliance */}
        <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs transition hover:shadow-md">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-slate-500 uppercase tracking-wider">Today's Conduction</span>
            <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-indigo-50 text-indigo-600">
              <CalendarDays className="h-5 w-5" />
            </div>
          </div>
          <div className="mt-3 flex items-baseline gap-2">
            <span className="text-3xl font-extrabold text-slate-900 tracking-tight">
              {m.conducted_today} <span className="text-lg font-normal text-slate-400">/ {m.sessions_today}</span>
            </span>
            <span className="text-xs text-slate-500">conducted</span>
          </div>
          <div className="mt-2 text-xs text-slate-500">
            {m.incomplete_past_sessions > 0 ? (
              <span className="text-amber-600 font-medium">{m.incomplete_past_sessions} past sessions pending mark</span>
            ) : (
              <span className="text-emerald-600 font-medium">All historical sessions reconciled</span>
            )}
          </div>
        </div>
      </div>

      {/* Departmental Comparative Performance Breakdown */}
      <div className="rounded-xl border border-slate-200 bg-white shadow-xs overflow-hidden">
        <div className="flex items-center justify-between px-6 py-4 border-b border-slate-100 bg-slate-50/60">
          <div>
            <h2 className="text-base font-bold text-slate-900">Departmental Comparative Attendance Matrix</h2>
            <p className="text-xs text-slate-500 mt-0.5">Statutory 75% threshold compliance breakdown across academic disciplines</p>
          </div>
          <Button variant="secondary" onClick={() => navigate('/principal/overview')} className="text-xs">
            Deep-Dive Matrix
          </Button>
        </div>

        <div className="p-6">
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
            {data?.departments?.map((dept) => {
              const isCompliant = dept.average_attendance >= 75.0;
              return (
                <div key={dept.id} className="rounded-xl border border-slate-200 bg-slate-50/50 p-4 hover:border-blue-300 transition">
                  <div className="flex items-start justify-between">
                    <div>
                      <span className="inline-block px-2 py-0.5 rounded text-[11px] font-bold bg-slate-200 text-slate-700">
                        {dept.code}
                      </span>
                      <h3 className="font-bold text-slate-900 text-sm mt-1.5 line-clamp-1">{dept.name}</h3>
                    </div>
                    <span className={cn(
                      "px-2 py-0.5 rounded-full text-[10px] font-bold",
                      isCompliant ? "bg-emerald-100 text-emerald-800" : "bg-rose-100 text-rose-800"
                    )}>
                      {isCompliant ? "Compliant" : "Deficient"}
                    </span>
                  </div>

                  <div className="mt-4 flex items-baseline justify-between">
                    <span className="text-xs text-slate-500">Avg Attendance</span>
                    <span className={cn(
                      "text-xl font-extrabold",
                      isCompliant ? "text-emerald-700" : "text-rose-700"
                    )}>
                      {dept.average_attendance}%
                    </span>
                  </div>

                  <div className="mt-1.5 w-full bg-slate-200 rounded-full h-1.5 overflow-hidden">
                    <div
                      className={cn("h-1.5 rounded-full", isCompliant ? "bg-emerald-500" : "bg-rose-500")}
                      style={{ width: `${Math.min(100, dept.average_attendance)}%` }}
                    />
                  </div>

                  <div className="mt-4 pt-3 border-t border-slate-200 grid grid-cols-3 gap-2 text-center text-xs">
                    <div>
                      <div className="font-bold text-slate-800">{dept.total_students}</div>
                      <div className="text-[10px] text-slate-500">Students</div>
                    </div>
                    <div>
                      <div className={cn("font-bold", dept.defaulters_count > 0 ? "text-rose-600" : "text-slate-800")}>
                        {dept.defaulters_count}
                      </div>
                      <div className="text-[10px] text-slate-500">&lt;75% Risk</div>
                    </div>
                    <div>
                      <div className="font-bold text-slate-800">{dept.sessions_conducted}</div>
                      <div className="text-[10px] text-slate-500">Sessions</div>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </div>

      {/* Two-Column Lower Grid: At-Risk Students & Compliance Ledger */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Top At-Risk Students Preview */}
        <div className="rounded-xl border border-slate-200 bg-white shadow-xs overflow-hidden flex flex-col">
          <div className="flex items-center justify-between px-6 py-4 border-b border-slate-100 bg-slate-50/60">
            <div className="flex items-center gap-2">
              <AlertTriangle className="h-4 w-4 text-amber-600" />
              <h2 className="text-base font-bold text-slate-900">Institutional At-Risk Defaulters (&lt;75%)</h2>
            </div>
            <Button variant="secondary" onClick={() => navigate('/principal/defaulters')} className="text-xs">
              View All ({data?.defaulters?.length || 0})
            </Button>
          </div>

          <div className="p-4 flex-1 overflow-x-auto">
            {(!data?.defaulters || data.defaulters.length === 0) ? (
              <div className="flex flex-col items-center justify-center p-8 text-center text-slate-500">
                <CheckCircle2 className="h-8 w-8 text-emerald-500 mb-2" />
                <p className="text-sm font-medium">All enrolled students meet the statutory 75% attendance threshold!</p>
              </div>
            ) : (
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-slate-100 text-slate-500 font-semibold uppercase tracking-wider">
                    <th className="pb-2">Roll &amp; Name</th>
                    <th className="pb-2">Dept / Div</th>
                    <th className="pb-2 text-right">Attended / Total</th>
                    <th className="pb-2 text-right">Percentage</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {data.defaulters.slice(0, 5).map((s) => (
                    <tr key={s.student_id} className="hover:bg-slate-50">
                      <td className="py-2.5">
                        <div className="font-semibold text-slate-900">{s.full_name}</div>
                        <div className="text-[11px] text-slate-400 font-mono">{s.roll_number} · PRN: {s.prn.slice(-4)}</div>
                      </td>
                      <td className="py-2.5 text-slate-600">
                        <div>{s.department_code}</div>
                        <div className="text-[11px] text-slate-400">{s.division_name}</div>
                      </td>
                      <td className="py-2.5 text-right font-medium text-slate-700">
                        {s.total_attended} / {s.total_conducted}
                      </td>
                      <td className="py-2.5 text-right">
                        <span className="inline-block px-2 py-0.5 rounded-full font-bold bg-rose-50 text-rose-700 border border-rose-200">
                          {s.attendance_pct}%
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        </div>

        {/* Recent Institutional Activity & Compliance Ledger */}
        <div className="rounded-xl border border-slate-200 bg-white shadow-xs overflow-hidden flex flex-col">
          <div className="flex items-center justify-between px-6 py-4 border-b border-slate-100 bg-slate-50/60">
            <div className="flex items-center gap-2">
              <Activity className="h-4 w-4 text-blue-600" />
              <h2 className="text-base font-bold text-slate-900">Recent Institutional Governance Ledger</h2>
            </div>
            <Button variant="secondary" onClick={() => navigate('/principal/audit')} className="text-xs">
              Audit Vault
            </Button>
          </div>

          <div className="p-4 flex-1">
            <div className="space-y-3">
              {(!data?.recent_activity || data.recent_activity.length === 0) ? (
                <div className="p-6 text-center text-sm text-slate-500">No recent audit log entries recorded.</div>
              ) : (
                data.recent_activity.slice(0, 5).map((log) => (
                  <div key={log.id} className="flex items-start gap-3 p-2.5 rounded-lg border border-slate-100 hover:bg-slate-50 transition">
                    <div className="flex h-7 w-7 items-center justify-center rounded-full bg-slate-100 text-slate-600 text-xs font-bold mt-0.5">
                      {log.action_type.slice(0, 2)}
                    </div>
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-semibold text-slate-900 text-xs">{log.action_type} · {log.entity_name}</span>
                        <span className="text-[10px] text-slate-400">
                          {new Date(log.timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                        </span>
                      </div>
                      <p className="text-xs text-slate-600 mt-0.5 line-clamp-1">{log.reason || 'Routine compliance logging.'}</p>
                      <div className="text-[10px] text-slate-400 mt-1">
                        Actor: <span className="font-medium text-slate-700">{log.actor_name}</span> ({log.actor_role})
                      </div>
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
