import { useEffect, useState, useMemo } from 'react';
import { CheckCircle2, ArrowLeft, RefreshCw, Filter } from 'lucide-react';
import { correctionsApi } from '../../lib/api';
import { useDocumentTitle } from '../../lib/useDocumentTitle';
import { Button, Banner } from '../../components/ui';
import { cn } from '../../lib/format';
import { useContextualBack } from '../../lib/navigation';

export default function CorrectionsTracker() {
  useDocumentTitle('Institutional Corrections Tracker');
  const { goBack, fromTitle } = useContextualBack('/office');

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [corrections, setCorrections] = useState<any[]>([]);
  const [statusFilter, setStatusFilter] = useState('ALL');

  const fetchCorrections = async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await correctionsApi.getRequests();
      if (res.ok && res.data) {
        setCorrections(res.data.results || []);
      } else {
        setError(res.error?.message || 'Failed to load correction records.');
      }
    } catch (e: any) {
      setError(e.message || 'Failed to load correction records.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchCorrections();
  }, []);

  const filtered = useMemo(() => {
    return corrections.filter((c) => {
      if (statusFilter === 'ALL') return true;
      return c.status === statusFilter;
    });
  }, [corrections, statusFilter]);

  return (
    <div className="space-y-6 max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 pb-4 border-b border-slate-200">
        <div className="flex items-center gap-3">
          <Button variant="secondary" onClick={() => goBack()} title={`Back to ${fromTitle}`} className="h-9 w-9 p-0 flex items-center justify-center">
            <ArrowLeft className="h-4 w-4" />
          </Button>
          <div>
            <h1 className="text-2xl font-bold text-slate-900 tracking-tight">Institutional Attendance Corrections Tracker</h1>
            <p className="text-sm text-slate-500 mt-0.5">
              Comprehensive ledger of faculty 24h self-corrections and HOD approval decisions
            </p>
          </div>
        </div>
        <Button variant="secondary" onClick={fetchCorrections} className="flex items-center gap-2 text-xs">
          <RefreshCw className="h-3.5 w-3.5" />
          Refresh
        </Button>
      </div>

      {error && (
        <Banner tone="red">
          {error}
        </Banner>
      )}

      {/* Filter Bar */}
      <div className="flex items-center justify-between bg-white p-4 rounded-xl border border-slate-200 shadow-xs">
        <div className="flex items-center gap-2">
          <Filter className="h-4 w-4 text-slate-400" />
          <span className="text-xs text-slate-500 font-medium">Status Filter:</span>
          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className="h-8 rounded-lg border border-slate-200 bg-slate-50 px-2 text-xs font-semibold text-slate-700 outline-hidden focus:border-blue-500"
          >
            <option value="ALL">All Statuses ({corrections.length})</option>
            <option value="AUTO_APPLIED">Auto Applied (24h Window)</option>
            <option value="PENDING">Pending HOD Review</option>
            <option value="APPROVED">HOD Approved</option>
            <option value="REJECTED">Rejected</option>
          </select>
        </div>
        <span className="text-xs text-slate-400 font-medium">{filtered.length} entries shown</span>
      </div>

      {/* Corrections Table */}
      {loading ? (
        <div className="flex min-h-[40vh] items-center justify-center">
          <div className="flex flex-col items-center gap-3">
            <div className="h-8 w-8 animate-spin rounded-full border-4 border-blue-600 border-t-transparent" />
            <span className="text-sm font-medium text-slate-500">Retrieving correction audit history...</span>
          </div>
        </div>
      ) : filtered.length === 0 ? (
        <div className="rounded-xl border border-slate-200 bg-white p-12 text-center shadow-xs">
          <CheckCircle2 className="h-10 w-10 text-slate-300 mx-auto mb-3" />
          <h3 className="text-base font-bold text-slate-800">No Correction Requests Found</h3>
          <p className="text-xs text-slate-500 mt-1">No correction records match the selected status.</p>
        </div>
      ) : (
        <div className="rounded-xl border border-slate-200 bg-white shadow-xs overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="bg-slate-50 border-b border-slate-200 text-xs font-semibold uppercase tracking-wider text-slate-500">
                <tr>
                  <th className="px-6 py-3.5">Student</th>
                  <th className="px-6 py-3.5">Mark Change</th>
                  <th className="px-6 py-3.5">Reason &amp; Faculty</th>
                  <th className="px-6 py-3.5">Requested Date</th>
                  <th className="px-6 py-3.5 text-center">Status</th>
                  <th className="px-6 py-3.5">Review Remarks</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filtered.map((c) => {
                  const studentName = c.student_display || `Record #${c.attendance_record}`;
                  const facultyName = c.requested_by_name || 'Faculty';

                  return (
                    <tr key={c.id} className="hover:bg-slate-50/80 transition-colors">
                      <td className="px-6 py-4">
                        <div className="font-bold text-slate-900">{studentName}</div>
                        <div className="text-xs text-slate-400 font-mono mt-0.5">
                          ID: #{c.id}
                        </div>
                      </td>
                      <td className="px-6 py-4">
                        <div className="flex items-center gap-1.5 font-mono text-xs">
                          <span className={cn(
                            "px-1.5 py-0.5 rounded font-bold",
                            c.old_status === 'PRESENT' ? "bg-emerald-100 text-emerald-800" : "bg-rose-100 text-rose-800"
                          )}>
                            {c.old_status}
                          </span>
                          <span className="text-slate-400">→</span>
                          <span className={cn(
                            "px-1.5 py-0.5 rounded font-bold",
                            c.new_status === 'PRESENT' ? "bg-emerald-100 text-emerald-800" : "bg-rose-100 text-rose-800"
                          )}>
                            {c.new_status}
                          </span>
                        </div>
                      </td>
                      <td className="px-6 py-4">
                        <p className="text-xs text-slate-700 line-clamp-2 max-w-sm">{c.reason}</p>
                        <div className="text-[11px] text-slate-400 mt-1">Requested by: {facultyName}</div>
                      </td>
                      <td className="px-6 py-4 text-xs font-mono text-slate-600">
                        {c.created_at ? new Date(c.created_at).toLocaleDateString() : '—'}
                      </td>
                      <td className="px-6 py-4 text-center">
                        <span className={cn(
                          "inline-block px-2.5 py-0.5 rounded-full text-xs font-bold",
                          c.status === 'AUTO_APPLIED' && "bg-blue-50 text-blue-700 border border-blue-200",
                          c.status === 'PENDING' && "bg-amber-50 text-amber-700 border border-amber-200",
                          c.status === 'APPROVED' && "bg-emerald-50 text-emerald-700 border border-emerald-200",
                          c.status === 'REJECTED' && "bg-rose-50 text-rose-700 border border-rose-200",
                        )}>
                          {c.status}
                        </span>
                      </td>
                      <td className="px-6 py-4 text-xs text-slate-500 italic">
                        {c.review_remarks || (c.status === 'AUTO_APPLIED' ? 'Auto-applied within 24h faculty grace window' : 'No remarks')}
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
