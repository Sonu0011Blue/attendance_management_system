import { useEffect, useState, useMemo } from 'react';
import { useNavigate } from 'react-router-dom';
import { AlertTriangle, ArrowLeft, RefreshCw, Search, Filter, FileText } from 'lucide-react';
import { reportsApi } from '../../lib/api';
import { useDocumentTitle } from '../../lib/useDocumentTitle';
import { Button, Banner } from '../../components/ui';

export default function DefaulterMonitoring() {
  useDocumentTitle('Institutional Defaulter Monitoring');
  const navigate = useNavigate();

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [defaulters, setDefaulters] = useState<Array<{
    student_id: number;
    prn: string;
    roll_number: string;
    full_name: string;
    department_id: number;
    department_name: string;
    department_code: string;
    division_name: string;
    attendance_pct: number;
    total_conducted: number;
    total_attended: number;
    is_deficient: boolean;
  }>>([]);

  const [selectedDept, setSelectedDept] = useState<string>('ALL');
  const [searchQuery, setSearchQuery] = useState<string>('');

  const fetchData = async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await reportsApi.getInstitutionSummary();
      if (res.ok && res.data) {
        setDefaulters(res.data.defaulters || []);
      } else {
        setError(res.error?.message || 'Failed to fetch defaulter records.');
      }
    } catch (e: any) {
      setError(e.message || 'Failed to fetch defaulter records.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchData();
  }, []);

  const deptCodes = useMemo(() => {
    const s = new Set<string>();
    defaulters.forEach((d) => {
      if (d.department_code) s.add(d.department_code);
    });
    return Array.from(s);
  }, [defaulters]);

  const filteredDefaulters = useMemo(() => {
    return defaulters.filter((d) => {
      const matchDept = selectedDept === 'ALL' || d.department_code === selectedDept;
      const q = searchQuery.trim().toLowerCase();
      const matchSearch =
        !q ||
        d.full_name.toLowerCase().includes(q) ||
        d.prn.toLowerCase().includes(q) ||
        d.roll_number.toLowerCase().includes(q) ||
        d.division_name.toLowerCase().includes(q);
      return matchDept && matchSearch;
    });
  }, [defaulters, selectedDept, searchQuery]);

  return (
    <div className="space-y-6 max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 pb-4 border-b border-slate-200">
        <div className="flex items-center gap-3">
          <Button variant="secondary" onClick={() => navigate('/principal')} className="h-9 w-9 p-0 flex items-center justify-center">
            <ArrowLeft className="h-4 w-4" />
          </Button>
          <div>
            <div className="flex items-center gap-2">
              <h1 className="text-2xl font-bold text-slate-900 tracking-tight">At-Risk Defaulter Monitoring</h1>
              <span className="px-2 py-0.5 rounded-full text-xs font-bold bg-rose-100 text-rose-800">
                &lt; 75.0% Rule
              </span>
            </div>
            <p className="text-sm text-slate-500 mt-0.5">
              Statutory attendance deficiency register across all academic departments
            </p>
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

      {/* Filter and Search Bar */}
      <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3 bg-white p-4 rounded-xl border border-slate-200 shadow-xs">
        <div className="flex items-center gap-2 flex-1 max-w-md">
          <Search className="h-4 w-4 text-slate-400 shrink-0" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search by student name, roll number, or PRN..."
            className="w-full text-xs bg-transparent border-0 outline-hidden placeholder:text-slate-400"
          />
        </div>

        <div className="flex items-center gap-2">
          <Filter className="h-4 w-4 text-slate-400" />
          <span className="text-xs text-slate-500 font-medium">Department:</span>
          <select
            value={selectedDept}
            onChange={(e) => setSelectedDept(e.target.value)}
            className="h-8 rounded-lg border border-slate-200 bg-slate-50 px-2 text-xs font-semibold text-slate-700 outline-hidden focus:border-blue-500"
          >
            <option value="ALL">All Departments ({defaulters.length})</option>
            {deptCodes.map((code) => (
              <option key={code} value={code}>
                {code} ({defaulters.filter((d) => d.department_code === code).length})
              </option>
            ))}
          </select>
        </div>
      </div>

      {/* Defaulter Table */}
      {loading ? (
        <div className="flex min-h-[40vh] items-center justify-center">
          <div className="flex flex-col items-center gap-3">
            <div className="h-8 w-8 animate-spin rounded-full border-4 border-blue-600 border-t-transparent" />
            <span className="text-sm font-medium text-slate-500">Scanning institution attendance rosters...</span>
          </div>
        </div>
      ) : filteredDefaulters.length === 0 ? (
        <div className="rounded-xl border border-slate-200 bg-white p-12 text-center shadow-xs">
          <AlertTriangle className="h-10 w-10 text-slate-300 mx-auto mb-3" />
          <h3 className="text-base font-bold text-slate-800">No Defaulters Found</h3>
          <p className="text-xs text-slate-500 mt-1 max-w-md mx-auto">
            {searchQuery || selectedDept !== 'ALL'
              ? 'No students matching the current filter have attendance below the 75% threshold.'
              : 'All active students across the institution currently meet or exceed statutory compliance.'}
          </p>
        </div>
      ) : (
        <div className="rounded-xl border border-slate-200 bg-white shadow-xs overflow-hidden">
          <div className="px-6 py-4 border-b border-slate-100 bg-slate-50/60 flex items-center justify-between">
            <div>
              <h2 className="text-base font-bold text-slate-900">Flagged Defaulter Roster</h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Showing {filteredDefaulters.length} of {defaulters.length} total at-risk students
              </p>
            </div>
            <span className="text-xs font-bold text-rose-600 bg-rose-50 px-3 py-1 rounded-full border border-rose-200">
              Statutory Action Required
            </span>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="bg-slate-50 border-b border-slate-200 text-xs font-semibold uppercase tracking-wider text-slate-500">
                <tr>
                  <th className="px-6 py-3.5">Roll No</th>
                  <th className="px-6 py-3.5">PRN</th>
                  <th className="px-6 py-3.5">Student Name</th>
                  <th className="px-6 py-3.5">Department</th>
                  <th className="px-6 py-3.5">Division</th>
                  <th className="px-6 py-3.5 text-center">Conducted</th>
                  <th className="px-6 py-3.5 text-center">Attended</th>
                  <th className="px-6 py-3.5 text-right">Attendance %</th>
                  <th className="px-6 py-3.5 text-center">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredDefaulters.map((s) => (
                  <tr key={s.student_id} className="hover:bg-rose-50/30 transition-colors">
                    <td className="px-6 py-3.5 font-bold font-mono text-slate-800 text-xs">
                      {s.roll_number}
                    </td>
                    <td className="px-6 py-3.5 font-mono text-xs text-slate-600">
                      {s.prn}
                    </td>
                    <td className="px-6 py-3.5 font-semibold text-slate-900">
                      {s.full_name}
                    </td>
                    <td className="px-6 py-3.5 text-xs text-slate-600">
                      <span className="inline-block px-2 py-0.5 rounded text-[10px] font-bold bg-slate-100 text-slate-700">
                        {s.department_code}
                      </span>
                    </td>
                    <td className="px-6 py-3.5 text-xs text-slate-600">
                      {s.division_name}
                    </td>
                    <td className="px-6 py-3.5 text-center font-medium text-slate-700">
                      {s.total_conducted}
                    </td>
                    <td className="px-6 py-3.5 text-center font-medium text-slate-700">
                      {s.total_attended}
                    </td>
                    <td className="px-6 py-3.5 text-right">
                      <span className="font-extrabold text-sm text-rose-700">
                        {s.attendance_pct}%
                      </span>
                    </td>
                    <td className="px-6 py-3.5 text-center">
                      <span className="inline-block px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-rose-100 text-rose-800 border border-rose-200">
                        DEFICIENT
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}
