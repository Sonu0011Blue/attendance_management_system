import { useEffect, useState, useMemo } from 'react';
import { useNavigate, useLocation } from 'react-router-dom';
import {
  ArrowLeft, RefreshCw, Search, Users, Filter, CheckCircle, XCircle,
  AlertTriangle, Clock, ChevronRight
} from 'lucide-react';
import { studentsApi, type StudentSummaryItem, type StudentFilterOptions } from '../../lib/api';
import { useDocumentTitle } from '../../lib/useDocumentTitle';
import { Button, Banner } from '../../components/ui';
import { cn } from '../../lib/format';
import { useContextualBack } from '../../lib/navigation';

export default function StudentDirectory() {
  useDocumentTitle('Institutional Student Information & Directory');
  const navigate = useNavigate();
  const location = useLocation();
  const { goBack, fromTitle } = useContextualBack('/office');

  // Determine current shell prefix for deep link navigation
  const currentPrefix = useMemo(() => {
    const path = location.pathname;
    if (path.startsWith('/admin')) return '/admin';
    if (path.startsWith('/hod')) return '/hod';
    if (path.startsWith('/principal')) return '/principal';
    if (path.startsWith('/faculty')) return '/faculty';
    return '/office';
  }, [location.pathname]);

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [students, setStudents] = useState<StudentSummaryItem[]>([]);
  const [filterOptions, setFilterOptions] = useState<StudentFilterOptions | null>(null);

  // Filter States
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedDept, setSelectedDept] = useState('');
  const [selectedAY, setSelectedAY] = useState('');
  const [selectedSem, setSelectedSem] = useState('');
  const [selectedDiv, setSelectedDiv] = useState('');
  const [selectedBatch, setSelectedBatch] = useState('');
  const [statusFilter, setStatusFilter] = useState('ALL');
  const [riskFilter, setRiskFilter] = useState('ALL');

  const fetchFilterOptions = async () => {
    try {
      const res = await studentsApi.getFilterOptions();
      if (res.ok && res.data) {
        setFilterOptions(res.data);
      }
    } catch {
      // Non-critical
    }
  };

  const fetchStudents = async () => {
    setLoading(true);
    setError(null);
    try {
      const params: Record<string, string | number> = {};
      if (selectedDept) params.department_id = selectedDept;
      if (selectedAY) params.academic_year_id = selectedAY;
      if (selectedSem) params.semester_id = selectedSem;
      if (selectedDiv) params.division_id = selectedDiv;
      if (selectedBatch && selectedBatch !== 'ALL') params.batch = selectedBatch;
      if (statusFilter && statusFilter !== 'ALL') params.status = statusFilter;
      if (searchQuery.trim()) params.q = searchQuery.trim();

      const res = await studentsApi.getStudents(params);
      if (res.ok && res.data) {
        setStudents(res.data.results || []);
      } else {
        setError(res.error?.message || 'Failed to load students.');
      }
    } catch (e: any) {
      setError(e.message || 'Failed to load students.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchFilterOptions();
  }, []);

  useEffect(() => {
    fetchStudents();
  }, [selectedDept, selectedAY, selectedSem, selectedDiv, selectedBatch, statusFilter]);

  // Handle Enter key in search
  const handleSearchSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    fetchStudents();
  };

  // Client-side filtering for search and risk category
  const filtered = useMemo(() => {
    return students.filter((s) => {
      // Risk category filter
      const risk = s.attendance_summary?.risk_category || 'NEUTRAL';
      const matchRisk = riskFilter === 'ALL' || risk === riskFilter;

      // Status filter
      const matchStatus = statusFilter === 'ALL' || s.status === statusFilter;

      // Search query filter
      const q = searchQuery.trim().toLowerCase();
      const matchSearch =
        !q ||
        (s.full_name && s.full_name.toLowerCase().includes(q)) ||
        (s.prn && s.prn.toLowerCase().includes(q)) ||
        (s.last_4_prn && s.last_4_prn.toLowerCase().includes(q)) ||
        (s.roll_number && s.roll_number.toLowerCase().includes(q)) ||
        (s.division_name && s.division_name.toLowerCase().includes(q)) ||
        (s.department_name && s.department_name.toLowerCase().includes(q));

      return matchRisk && matchStatus && matchSearch;
    });
  }, [students, riskFilter, statusFilter, searchQuery]);

  // Aggregate Metrics for interactive KPI cards
  const stats = useMemo(() => {
    const total = students.length;
    let compliant = 0;
    let warning = 0;
    let defaulters = 0;

    for (const s of students) {
      const cat = s.attendance_summary?.risk_category;
      if (cat === 'COMPLIANT') compliant++;
      else if (cat === 'WARNING') warning++;
      else if (cat === 'DEFAULTER') defaulters++;
    }

    return { total, compliant, warning, defaulters };
  }, [students]);

  const handleCardClick = (cat: string) => {
    if (riskFilter === cat) {
      setRiskFilter('ALL');
    } else {
      setRiskFilter(cat);
    }
  };

  const handleOpenStudent = (studentId: number) => {
    navigate(`${currentPrefix}/students/${studentId}`);
  };

  return (
    <div className="space-y-6 max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 pb-4 border-b border-slate-200">
        <div className="flex items-center gap-3">
          <Button variant="secondary" onClick={() => goBack()} title={`Back to ${fromTitle}`} className="h-9 w-9 p-0 flex items-center justify-center">
            <ArrowLeft className="h-4 w-4" />
          </Button>
          <div>
            <h1 className="text-2xl font-bold text-slate-900 tracking-tight">Institutional Student Directory</h1>
            <p className="text-sm text-slate-500 mt-0.5">Authoritative academic records, attendance history, and student information system</p>
          </div>
        </div>
        <Button variant="secondary" onClick={fetchStudents} className="flex items-center gap-2 text-xs">
          <RefreshCw className="h-3.5 w-3.5" />
          Refresh
        </Button>
      </div>

      {error && (
        <Banner tone="red">
          {error}
        </Banner>
      )}

      {/* Interactive Summary Filter Cards */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
        {/* Total Students */}
        <button
          onClick={() => setRiskFilter('ALL')}
          className={cn(
            "p-4 rounded-xl border text-left transition-all",
            riskFilter === 'ALL'
              ? "bg-blue-50/70 border-blue-400 shadow-xs ring-1 ring-blue-300"
              : "bg-white border-slate-200 hover:border-slate-300 shadow-xs"
          )}
        >
          <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500 flex items-center gap-1.5">
            <Users className="h-3.5 w-3.5 text-blue-600" />
            Total Enrolled
          </span>
          <div className="mt-2 flex items-baseline gap-2">
            <span className="text-2xl font-extrabold text-slate-900 font-mono">{stats.total}</span>
            <span className="text-xs text-slate-400">students</span>
          </div>
          <p className="text-[11px] text-slate-500 mt-1">Institutional academic roster</p>
        </button>

        {/* Compliant Students */}
        <button
          onClick={() => handleCardClick('COMPLIANT')}
          className={cn(
            "p-4 rounded-xl border text-left transition-all",
            riskFilter === 'COMPLIANT'
              ? "bg-emerald-50/80 border-emerald-400 shadow-xs ring-1 ring-emerald-300"
              : "bg-white border-slate-200 hover:border-slate-300 shadow-xs"
          )}
        >
          <span className="text-[11px] font-bold uppercase tracking-wider text-emerald-700 flex items-center gap-1.5">
            <CheckCircle className="h-3.5 w-3.5 text-emerald-600" />
            Compliant (≥ 80%)
          </span>
          <div className="mt-2 flex items-baseline gap-2">
            <span className="text-2xl font-extrabold text-emerald-700 font-mono">{stats.compliant}</span>
            <span className="text-xs text-slate-400">students</span>
          </div>
          <p className="text-[11px] text-slate-500 mt-1">Good standing & eligible</p>
        </button>

        {/* Warning Students */}
        <button
          onClick={() => handleCardClick('WARNING')}
          className={cn(
            "p-4 rounded-xl border text-left transition-all",
            riskFilter === 'WARNING'
              ? "bg-amber-50/80 border-amber-400 shadow-xs ring-1 ring-amber-300"
              : "bg-white border-slate-200 hover:border-slate-300 shadow-xs"
          )}
        >
          <span className="text-[11px] font-bold uppercase tracking-wider text-amber-700 flex items-center gap-1.5">
            <Clock className="h-3.5 w-3.5 text-amber-600" />
            At-Risk (75% - 79.99%)
          </span>
          <div className="mt-2 flex items-baseline gap-2">
            <span className="text-2xl font-extrabold text-amber-700 font-mono">{stats.warning}</span>
            <span className="text-xs text-slate-400">students</span>
          </div>
          <p className="text-[11px] text-slate-500 mt-1">Early warning threshold</p>
        </button>

        {/* Defaulter Students */}
        <button
          onClick={() => handleCardClick('DEFAULTER')}
          className={cn(
            "p-4 rounded-xl border text-left transition-all",
            riskFilter === 'DEFAULTER'
              ? "bg-rose-50/80 border-rose-400 shadow-xs ring-1 ring-rose-300"
              : "bg-white border-slate-200 hover:border-slate-300 shadow-xs"
          )}
        >
          <span className="text-[11px] font-bold uppercase tracking-wider text-rose-700 flex items-center gap-1.5">
            <AlertTriangle className="h-3.5 w-3.5 text-rose-600" />
            Statutory Defaulters (&lt; 75%)
          </span>
          <div className="mt-2 flex items-baseline gap-2">
            <span className="text-2xl font-extrabold text-rose-700 font-mono">{stats.defaulters}</span>
            <span className="text-xs text-slate-400">students</span>
          </div>
          <p className="text-[11px] text-slate-500 mt-1">Subject to exam detention</p>
        </button>
      </div>

      {/* Filter and Search Bar */}
      <div className="bg-white p-4 rounded-xl border border-slate-200 shadow-xs space-y-3">
        <form onSubmit={handleSearchSubmit} className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3">
          <div className="flex items-center gap-2 flex-1 bg-slate-50 px-3 py-2 rounded-lg border border-slate-200 focus-within:border-blue-500 focus-within:bg-white">
            <Search className="h-4 w-4 text-slate-400 shrink-0" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search by student name, roll number, or permanent registration number (PRN)..."
              className="w-full text-xs bg-transparent border-0 outline-hidden placeholder:text-slate-400"
            />
          </div>
          <Button type="submit" variant="primary" className="text-xs font-semibold px-4">
            Search
          </Button>
        </form>

        {/* Dimensional Filters */}
        <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-slate-100 text-xs">
          <Filter className="h-3.5 w-3.5 text-slate-400 shrink-0" />

          {/* Department */}
          {filterOptions && filterOptions.departments.length > 0 && (
            <select
              value={selectedDept}
              onChange={(e) => setSelectedDept(e.target.value)}
              className="h-8 rounded-lg border border-slate-200 bg-slate-50 px-2 text-xs font-semibold text-slate-700 outline-hidden"
            >
              <option value="">All Departments</option>
              {filterOptions.departments.map((d) => (
                <option key={d.id} value={d.id}>{d.code} — {d.name}</option>
              ))}
            </select>
          )}

          {/* Academic Year */}
          {filterOptions && filterOptions.academic_years.length > 0 && (
            <select
              value={selectedAY}
              onChange={(e) => setSelectedAY(e.target.value)}
              className="h-8 rounded-lg border border-slate-200 bg-slate-50 px-2 text-xs font-semibold text-slate-700 outline-hidden"
            >
              <option value="">All Academic Years</option>
              {filterOptions.academic_years.map((ay) => (
                <option key={ay.id} value={ay.id}>{ay.name} {ay.is_current ? '(Current)' : ''}</option>
              ))}
            </select>
          )}

          {/* Semester */}
          {filterOptions && filterOptions.semesters.length > 0 && (
            <select
              value={selectedSem}
              onChange={(e) => setSelectedSem(e.target.value)}
              className="h-8 rounded-lg border border-slate-200 bg-slate-50 px-2 text-xs font-semibold text-slate-700 outline-hidden"
            >
              <option value="">All Semesters</option>
              {filterOptions.semesters.map((sem) => (
                <option key={sem.id} value={sem.id}>Sem {sem.semester_number} ({sem.term_type})</option>
              ))}
            </select>
          )}

          {/* Division */}
          {filterOptions && filterOptions.divisions.length > 0 && (
            <select
              value={selectedDiv}
              onChange={(e) => setSelectedDiv(e.target.value)}
              className="h-8 rounded-lg border border-slate-200 bg-slate-50 px-2 text-xs font-semibold text-slate-700 outline-hidden"
            >
              <option value="">All Divisions</option>
              {filterOptions.divisions.map((div) => (
                <option key={div.id} value={div.id}>{div.name}</option>
              ))}
            </select>
          )}

          {/* Lab Batch */}
          {filterOptions && filterOptions.batches.length > 0 && (
            <select
              value={selectedBatch}
              onChange={(e) => setSelectedBatch(e.target.value)}
              className="h-8 rounded-lg border border-slate-200 bg-slate-50 px-2 text-xs font-semibold text-slate-700 outline-hidden"
            >
              <option value="">All Lab Batches</option>
              {filterOptions.batches.map((b) => (
                <option key={b} value={b}>Batch {b}</option>
              ))}
            </select>
          )}

          {/* Risk Category */}
          <select
            value={riskFilter}
            onChange={(e) => setRiskFilter(e.target.value)}
            className="h-8 rounded-lg border border-slate-200 bg-slate-50 px-2 text-xs font-semibold text-slate-700 outline-hidden"
          >
            <option value="ALL">All Risk Standings</option>
            <option value="COMPLIANT">Compliant (≥ 80%)</option>
            <option value="WARNING">At-Risk Warning (75% - 79.99%)</option>
            <option value="DEFAULTER">Statutory Defaulters (&lt; 75%)</option>
          </select>

          {/* Status */}
          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className="h-8 rounded-lg border border-slate-200 bg-slate-50 px-2 text-xs font-semibold text-slate-700 outline-hidden"
          >
            <option value="ALL">All Statuses</option>
            <option value="ACTIVE">Active Only</option>
            <option value="INACTIVE">Inactive</option>
            <option value="ARCHIVED">Archived / Graduated</option>
          </select>

          {/* Reset button */}
          {(selectedDept || selectedAY || selectedSem || selectedDiv || selectedBatch || statusFilter !== 'ALL' || riskFilter !== 'ALL' || searchQuery) && (
            <Button
              variant="ghost"
              onClick={() => {
                setSelectedDept('');
                setSelectedAY('');
                setSelectedSem('');
                setSelectedDiv('');
                setSelectedBatch('');
                setStatusFilter('ALL');
                setRiskFilter('ALL');
                setSearchQuery('');
              }}
              className="h-8 text-xs text-rose-600 hover:text-rose-800 p-1"
            >
              Reset All
            </Button>
          )}
        </div>
      </div>

      {/* Students Table */}
      {loading ? (
        <div className="flex min-h-[40vh] items-center justify-center">
          <div className="flex flex-col items-center gap-3">
            <div className="h-8 w-8 animate-spin rounded-full border-4 border-blue-600 border-t-transparent" />
            <span className="text-sm font-medium text-slate-500">Querying student directory & authoritative metrics...</span>
          </div>
        </div>
      ) : filtered.length === 0 ? (
        <div className="rounded-xl border border-slate-200 bg-white p-12 text-center shadow-xs">
          <Users className="h-10 w-10 text-slate-300 mx-auto mb-3" />
          <h3 className="text-base font-bold text-slate-800">No Student Records Found</h3>
          <p className="text-xs text-slate-500 mt-1">Try adjusting your search criteria, risk filter, or department selections.</p>
        </div>
      ) : (
        <div className="rounded-xl border border-slate-200 bg-white shadow-xs overflow-hidden">
          <div className="px-6 py-4 border-b border-slate-100 bg-slate-50/60 flex items-center justify-between">
            <div className="flex items-center gap-2">
              <h2 className="text-base font-bold text-slate-900">Enrolled Students ({filtered.length})</h2>
              {riskFilter !== 'ALL' && (
                <span className="text-xs px-2.5 py-0.5 rounded-full bg-blue-100 text-blue-800 font-bold">
                  Filter: {riskFilter}
                </span>
              )}
            </div>
            <span className="text-xs text-slate-400">Click any student row to view full academic profile & attendance timeline</span>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="bg-slate-50 border-b border-slate-200 text-xs font-semibold uppercase tracking-wider text-slate-500">
                <tr>
                  <th className="px-6 py-3.5">Roll No</th>
                  <th className="px-6 py-3.5">University PRN</th>
                  <th className="px-6 py-3.5">Full Name</th>
                  <th className="px-6 py-3.5">Division & Dept</th>
                  <th className="px-6 py-3.5 text-center">Batch</th>
                  <th className="px-6 py-3.5 text-center">Attendance Standing</th>
                  <th className="px-6 py-3.5 text-center">Status</th>
                  <th className="px-6 py-3.5 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filtered.map((s) => {
                  const summary = s.attendance_summary;
                  const cat = summary?.risk_category || 'NEUTRAL';
                  const pct = summary?.overall_percentage ?? 100.0;

                  return (
                    <tr
                      key={s.id || s.prn}
                      onClick={() => handleOpenStudent(s.id)}
                      className="hover:bg-blue-50/40 transition-colors cursor-pointer group"
                    >
                      <td className="px-6 py-3.5 font-bold font-mono text-slate-800 text-xs">
                        {s.roll_number || '—'}
                      </td>

                      <td className="px-6 py-3.5 font-mono text-xs text-blue-700 font-semibold">
                        {s.prn || (s.last_4_prn ? `•••• ${s.last_4_prn}` : '—')}
                      </td>

                      <td className="px-6 py-3.5 font-semibold text-slate-900">
                        {s.full_name}
                      </td>

                      <td className="px-6 py-3.5 text-xs text-slate-600">
                        <span className="font-semibold text-slate-800 block">{s.division_name || s.division || '—'}</span>
                        <span className="text-[11px] text-slate-400">{s.department_code || s.department_name || ''}</span>
                      </td>

                      <td className="px-6 py-3.5 text-center font-mono text-xs text-slate-700">
                        {s.batch || '—'}
                      </td>

                      {/* Attendance standing pill */}
                      <td className="px-6 py-3.5 text-center">
                        <span className={cn(
                          "inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-xs font-mono font-bold border",
                          cat === 'COMPLIANT'
                            ? "bg-emerald-50 text-emerald-700 border-emerald-200"
                            : cat === 'WARNING'
                            ? "bg-amber-50 text-amber-700 border-amber-200"
                            : cat === 'DEFAULTER'
                            ? "bg-rose-50 text-rose-700 border-rose-200"
                            : "bg-slate-50 text-slate-700 border-slate-200"
                        )}>
                          {cat === 'COMPLIANT' && <CheckCircle className="h-3 w-3" />}
                          {cat === 'WARNING' && <Clock className="h-3 w-3" />}
                          {cat === 'DEFAULTER' && <AlertTriangle className="h-3 w-3" />}
                          {pct}% {cat === 'DEFAULTER' ? 'Defaulter' : cat === 'WARNING' ? 'Warning' : 'Compliant'}
                        </span>
                      </td>

                      <td className="px-6 py-3.5 text-center">
                        <span className={cn(
                          "inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-bold",
                          s.status === 'ACTIVE'
                            ? "bg-emerald-50 text-emerald-700 border border-emerald-200"
                            : "bg-slate-100 text-slate-600 border border-slate-200"
                        )}>
                          {s.status === 'ACTIVE' ? <CheckCircle className="h-3 w-3" /> : <XCircle className="h-3 w-3" />}
                          {s.status}
                        </span>
                      </td>

                      <td className="px-6 py-3.5 text-right">
                        <button
                          onClick={(e) => {
                            e.stopPropagation();
                            handleOpenStudent(s.id);
                          }}
                          className="inline-flex items-center gap-1 text-xs font-semibold text-blue-600 hover:text-blue-800 group-hover:translate-x-0.5 transition-transform"
                        >
                          Profile
                          <ChevronRight className="h-3.5 w-3.5" />
                        </button>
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
