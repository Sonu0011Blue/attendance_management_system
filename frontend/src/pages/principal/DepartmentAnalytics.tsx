import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { ArrowLeft, RefreshCw, FileText, CheckCircle, AlertTriangle } from 'lucide-react';
import { reportsApi } from '../../lib/api';
import { useDocumentTitle } from '../../lib/useDocumentTitle';
import { useInstitution } from '../../context/InstitutionContext';
import { Button, Banner } from '../../components/ui';
import { cn } from '../../lib/format';
import { useContextualBack } from '../../lib/navigation';

export default function DepartmentAnalytics() {
  useDocumentTitle('Department Attendance Analytics');
  const navigate = useNavigate();
  const { goBack, fromTitle } = useContextualBack('/principal');
  const { statutoryAttendanceThreshold } = useInstitution();
  const threshold = statutoryAttendanceThreshold;

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [departments, setDepartments] = useState<Array<{
    id: number;
    name: string;
    code: string;
    total_students: number;
    average_attendance: number;
    defaulters_count: number;
    faculty_count: number;
    sessions_conducted: number;
  }>>([]);

  const fetchData = async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await reportsApi.getInstitutionSummary();
      if (res.ok && res.data) {
        setDepartments(res.data.departments || []);
      } else {
        setError(res.error?.message || 'Failed to load department analytics.');
      }
    } catch (e: any) {
      setError(e.message || 'Failed to load department analytics.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchData();
  }, []);

  return (
    <div className="space-y-6 max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 pb-4 border-b border-slate-200">
        <div className="flex items-center gap-3">
          <Button variant="secondary" onClick={() => goBack()} title={`Back to ${fromTitle}`} aria-label={`Back to ${fromTitle}`} className="h-9 w-9 p-0 flex items-center justify-center">
            <ArrowLeft className="h-4 w-4" />
          </Button>
          <div>
            <h1 className="text-2xl font-bold text-slate-900 tracking-tight">Department Comparative Analytics</h1>
            <p className="text-sm text-slate-500 mt-0.5">Cross-disciplinary attendance performance and compliance metrics</p>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <Button variant="secondary" onClick={fetchData} className="flex items-center gap-2 text-xs">
            <RefreshCw className="h-3.5 w-3.5" />
            Refresh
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

      {loading ? (
        <div className="flex min-h-[40vh] items-center justify-center">
          <div className="flex flex-col items-center gap-3">
            <div className="h-8 w-8 animate-spin rounded-full border-4 border-blue-600 border-t-transparent" />
            <span className="text-sm font-medium text-slate-500">Loading department performance data...</span>
          </div>
        </div>
      ) : (
        <div className="rounded-xl border border-slate-200 bg-white shadow-xs overflow-hidden">
          <div className="px-6 py-4 border-b border-slate-100 bg-slate-50/60 flex items-center justify-between">
            <div>
              <h2 className="text-base font-bold text-slate-900">Academic Department Roster</h2>
              <p className="text-xs text-slate-500 mt-0.5">Evaluated against statutory attendance requirements ({threshold.toFixed(1)}% threshold)</p>
            </div>
            <span className="text-xs text-slate-400 font-medium">{departments.length} departments tracked</span>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="bg-slate-50 border-b border-slate-200 text-xs font-semibold uppercase tracking-wider text-slate-500">
                <tr>
                  <th className="px-6 py-3.5">Department</th>
                  <th className="px-6 py-3.5 text-center">Enrolled Students</th>
                  <th className="px-6 py-3.5 text-center">Faculty</th>
                  <th className="px-6 py-3.5 text-center">Sessions Held</th>
                  <th className="px-6 py-3.5 text-center">Defaulters (&lt;{threshold.toFixed(0)}%)</th>
                  <th className="px-6 py-3.5 text-right">Avg Attendance</th>
                  <th className="px-6 py-3.5 text-center">Compliance Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {departments.map((dept) => {
                  const isCompliant = dept.average_attendance >= threshold;
                  return (
                    <tr key={dept.id} className="hover:bg-slate-50/80 transition-colors">
                      <td className="px-6 py-4">
                        <div className="font-bold text-slate-900">{dept.name}</div>
                        <div className="text-xs text-slate-400 font-mono mt-0.5">Code: {dept.code}</div>
                      </td>
                      <td className="px-6 py-4 text-center font-medium text-slate-800">
                        {dept.total_students}
                      </td>
                      <td className="px-6 py-4 text-center text-slate-600">
                        {dept.faculty_count}
                      </td>
                      <td className="px-6 py-4 text-center text-slate-600">
                        {dept.sessions_conducted}
                      </td>
                      <td className="px-6 py-4 text-center">
                        <span className={cn(
                          "inline-block px-2.5 py-0.5 rounded-full text-xs font-bold",
                          dept.defaulters_count > 0 ? "bg-rose-50 text-rose-700 border border-rose-200" : "bg-emerald-50 text-emerald-700 border border-emerald-200"
                        )}>
                          {dept.defaulters_count}
                        </span>
                      </td>
                      <td className="px-6 py-4 text-right">
                        <div className="flex flex-col items-end">
                          <span className={cn("font-extrabold text-base", isCompliant ? "text-emerald-700" : "text-rose-700")}>
                            {dept.average_attendance}%
                          </span>
                          <div className="w-24 bg-slate-100 rounded-full h-1.5 overflow-hidden mt-1">
                            <div
                              className={cn("h-1.5 rounded-full", isCompliant ? "bg-emerald-500" : "bg-rose-500")}
                              style={{ width: `${Math.min(100, dept.average_attendance)}%` }}
                            />
                          </div>
                        </div>
                      </td>
                      <td className="px-6 py-4 text-center">
                        <span className={cn(
                          "inline-flex items-center gap-1 px-3 py-1 rounded-full text-xs font-bold",
                          isCompliant ? "bg-emerald-100 text-emerald-800" : "bg-rose-100 text-rose-800"
                        )}>
                          {isCompliant ? (
                            <>
                              <CheckCircle className="h-3 w-3" />
                              Compliant
                            </>
                          ) : (
                            <>
                              <AlertTriangle className="h-3 w-3" />
                              Under Watch
                            </>
                          )}
                        </span>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}
