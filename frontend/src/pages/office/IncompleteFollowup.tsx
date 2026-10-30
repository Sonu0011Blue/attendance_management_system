import { useEffect, useState } from 'react';
import { ArrowLeft, RefreshCw, Send, CheckCircle2, Mail } from 'lucide-react';
import { reportsApi } from '../../lib/api';
import { useDocumentTitle } from '../../lib/useDocumentTitle';
import { Button, Banner } from '../../components/ui';
import { cn } from '../../lib/format';
import { useContextualBack } from '../../lib/navigation';

export default function IncompleteFollowup() {
  useDocumentTitle('Incomplete Attendance Follow-Up');
  const { goBack, fromTitle } = useContextualBack('/office');

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);
  const [sessions, setSessions] = useState<Array<{
    id: number;
    session_date: string;
    start_time: string;
    end_time: string;
    subject_code: string;
    subject_name: string;
    division_name: string;
    department_name: string;
    department_code: string;
    faculty_id: number | null;
    faculty_name: string;
    faculty_email: string;
    room_name: string;
    session_type: string;
    days_overdue: number;
    status: string;
  }>>([]);

  const [remindingId, setRemindingId] = useState<number | null>(null);

  const fetchIncomplete = async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await reportsApi.getIncompleteSessions();
      if (res.ok && res.data) {
        setSessions(res.data.sessions || []);
      } else {
        setError(res.error?.message || 'Failed to fetch incomplete sessions.');
      }
    } catch (e: any) {
      setError(e.message || 'Failed to fetch incomplete sessions.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchIncomplete();
  }, []);

  const handleSendReminder = async (session: (typeof sessions)[0]) => {
    setRemindingId(session.id);
    setError(null);
    setSuccessMsg(null);
    try {
      const res = await reportsApi.sendSessionReminder(session.id);
      if (res.ok && res.data) {
        setSuccessMsg(res.data.message);
      } else {
        setError(res.error?.message || 'Failed to dispatch reminder.');
      }
    } catch (e: any) {
      setError(e.message || 'Failed to dispatch reminder.');
    } finally {
      setRemindingId(null);
    }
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
            <div className="flex items-center gap-2">
              <h1 className="text-2xl font-bold text-slate-900 tracking-tight">Pending Attendance Follow-Up</h1>
              <span className="px-2 py-0.5 rounded-full text-xs font-bold bg-amber-100 text-amber-800">
                Overdue Filings
              </span>
            </div>
            <p className="text-sm text-slate-500 mt-0.5">
              Lecture sessions conducted or past due where student attendance has not been finalized
            </p>
          </div>
        </div>
        <Button variant="secondary" onClick={fetchIncomplete} className="flex items-center gap-2 text-xs">
          <RefreshCw className="h-3.5 w-3.5" />
          Refresh
        </Button>
      </div>

      {error && (
        <Banner tone="red">
          {error}
        </Banner>
      )}

      {successMsg && (
        <Banner tone="green">
          {successMsg}
        </Banner>
      )}

      {loading ? (
        <div className="flex min-h-[40vh] items-center justify-center">
          <div className="flex flex-col items-center gap-3">
            <div className="h-8 w-8 animate-spin rounded-full border-4 border-amber-600 border-t-transparent" />
            <span className="text-sm font-medium text-slate-500">Checking unfinalized lecture sessions...</span>
          </div>
        </div>
      ) : sessions.length === 0 ? (
        <div className="rounded-xl border border-slate-200 bg-white p-12 text-center shadow-xs">
          <CheckCircle2 className="h-10 w-10 text-emerald-500 mx-auto mb-3" />
          <h3 className="text-base font-bold text-slate-800">All Lecture Filings Reconciled</h3>
          <p className="text-xs text-slate-500 mt-1 max-w-md mx-auto">
            There are currently no overdue or unfinalized lecture sessions across any engineering department.
          </p>
        </div>
      ) : (
        <div className="rounded-xl border border-slate-200 bg-white shadow-xs overflow-hidden">
          <div className="px-6 py-4 border-b border-slate-100 bg-slate-50/60 flex items-center justify-between">
            <div>
              <h2 className="text-base font-bold text-slate-900">Overdue Sessions ({sessions.length})</h2>
              <p className="text-xs text-slate-500 mt-0.5">Send official statutory reminders logged to the institutional audit vault</p>
            </div>
            <span className="text-xs font-semibold text-amber-700 bg-amber-50 px-3 py-1 rounded-full border border-amber-200">
              Immediate Follow-up
            </span>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="bg-slate-50 border-b border-slate-200 text-xs font-semibold uppercase tracking-wider text-slate-500">
                <tr>
                  <th className="px-6 py-3.5">Session Date</th>
                  <th className="px-6 py-3.5">Time &amp; Room</th>
                  <th className="px-6 py-3.5">Course &amp; Class</th>
                  <th className="px-6 py-3.5">Assigned Faculty</th>
                  <th className="px-6 py-3.5 text-center">Overdue</th>
                  <th className="px-6 py-3.5 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {sessions.map((s) => (
                  <tr key={s.id} className="hover:bg-amber-50/20 transition-colors">
                    <td className="px-6 py-4">
                      <div className="font-bold text-slate-900 font-mono text-xs">{s.session_date}</div>
                      <span className="inline-block px-2 py-0.5 rounded text-[10px] font-bold bg-slate-100 text-slate-600 mt-1">
                        {s.session_type}
                      </span>
                    </td>
                    <td className="px-6 py-4">
                      <div className="font-mono text-xs text-slate-800 font-semibold">{s.start_time} - {s.end_time}</div>
                      <div className="text-xs text-slate-500 mt-0.5">{s.room_name}</div>
                    </td>
                    <td className="px-6 py-4">
                      <div className="font-bold text-slate-900 text-xs">{s.subject_code} - {s.subject_name}</div>
                      <div className="text-xs text-slate-500 mt-0.5">
                        {s.department_code} · {s.division_name}
                      </div>
                    </td>
                    <td className="px-6 py-4">
                      <div className="font-semibold text-slate-900 text-xs">{s.faculty_name}</div>
                      <div className="text-[11px] text-slate-400 font-mono flex items-center gap-1 mt-0.5">
                        <Mail className="h-3 w-3" />
                        {s.faculty_email}
                      </div>
                    </td>
                    <td className="px-6 py-4 text-center">
                      <span className={cn(
                        "inline-block px-2.5 py-0.5 rounded-full text-xs font-bold",
                        s.days_overdue > 1 ? "bg-rose-100 text-rose-800 border border-rose-200" : "bg-amber-100 text-amber-800 border border-amber-200"
                      )}>
                        {s.days_overdue === 0 ? "Due Today" : `${s.days_overdue} day${s.days_overdue === 1 ? '' : 's'} overdue`}
                      </span>
                    </td>
                    <td className="px-6 py-4 text-right">
                      <Button
                        variant="secondary"
                        disabled={remindingId === s.id}
                        onClick={() => handleSendReminder(s)}
                        className="flex items-center gap-1.5 text-xs text-blue-700 border-blue-200 hover:bg-blue-50"
                      >
                        <Send className="h-3.5 w-3.5" />
                        {remindingId === s.id ? "Sending..." : "Send Reminder"}
                      </Button>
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
