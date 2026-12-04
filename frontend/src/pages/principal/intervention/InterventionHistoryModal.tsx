import { useState, useEffect } from 'react';
import {
  X,
  History,
  Search,
  Filter,
  RefreshCw,
  Clock,
} from 'lucide-react';
import {
  notificationsApi,
  AttendanceInterventionRecord,
} from '../../../lib/api';
import { Button, Banner } from '../../../components/ui';

interface InterventionHistoryModalProps {
  isOpen: boolean;
  onClose: () => void;
}

export default function InterventionHistoryModal({
  isOpen,
  onClose,
}: InterventionHistoryModalProps) {
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [interventions, setInterventions] = useState<AttendanceInterventionRecord[]>([]);
  const [selectedRecipientType, setSelectedRecipientType] = useState<string>('ALL');
  const [searchQuery, setSearchQuery] = useState<string>('');

  const fetchHistory = async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await notificationsApi.getInterventionHistory({
        recipient_type: selectedRecipientType === 'ALL' ? undefined : selectedRecipientType,
        search: searchQuery || undefined,
      });
      if (res.ok && res.data) {
        setInterventions(res.data.interventions || []);
      } else {
        setError(res.error?.message || 'Failed to fetch intervention history.');
      }
    } catch (err: any) {
      setError(err.message || 'Error connecting to intervention history.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (isOpen) {
      fetchHistory();
    }
  }, [isOpen, selectedRecipientType]);

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-60 flex items-center justify-center p-3 sm:p-6 bg-slate-950/75 backdrop-blur-xs animate-in fade-in duration-150">
      <div
        className="flex flex-col w-full max-w-4xl max-h-[92vh] bg-white rounded-2xl shadow-2xl border border-slate-200 overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between border-b border-slate-200 px-6 py-4 bg-slate-50/90 shrink-0">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-slate-800 text-white shadow-xs">
              <History className="h-5 w-5" />
            </div>
            <div>
              <h2 className="text-base sm:text-lg font-bold text-slate-900 leading-snug">
                Attendance Intervention & Communication History
              </h2>
              <p className="text-xs text-slate-500">
                Official institutional journal of all dispatched statutory notices and warnings
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="rounded-lg p-2 text-slate-400 hover:bg-slate-200 hover:text-slate-700 transition-colors"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Filter Bar */}
        <div className="px-6 py-3 border-b border-slate-200 bg-white flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-2 flex-1 max-w-md">
            <Search className="h-4 w-4 text-slate-400 shrink-0" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && fetchHistory()}
              placeholder="Search recipient, student roll, or subject..."
              className="w-full text-xs bg-transparent border-0 outline-hidden placeholder:text-slate-400"
            />
          </div>

          <div className="flex items-center gap-2">
            <Filter className="h-4 w-4 text-slate-400" />
            <span className="text-xs text-slate-500 font-medium">Recipient:</span>
            <select
              value={selectedRecipientType}
              onChange={(e) => setSelectedRecipientType(e.target.value)}
              className="h-8 rounded-lg border border-slate-200 bg-slate-50 px-2 text-xs font-semibold text-slate-700 outline-hidden"
            >
              <option value="ALL">All Categories</option>
              <option value="PARENT">Parent / Legal Guardian</option>
              <option value="STUDENT">Student Official</option>
              <option value="FACULTY_SUBJECT">Subject Teacher</option>
              <option value="CLASS_COORDINATOR">Class Coordinator</option>
              <option value="HOD">Head of Department</option>
            </select>
            <Button variant="secondary" onClick={fetchHistory} className="h-8 text-xs py-0 px-2.5">
              <RefreshCw className={`h-3 w-3 ${loading ? 'animate-spin' : ''}`} />
            </Button>
          </div>
        </div>

        {/* Content */}
        <div className="flex-1 overflow-y-auto p-6 space-y-4">
          {error && <Banner tone="red">{error}</Banner>}

          {loading ? (
            <div className="flex min-h-[300px] flex-col items-center justify-center gap-3">
              <div className="h-8 w-8 animate-spin rounded-full border-4 border-blue-600 border-t-transparent" />
              <p className="text-sm font-medium text-slate-500">Scanning intervention audit ledger...</p>
            </div>
          ) : interventions.length === 0 ? (
            <div className="rounded-xl border border-slate-200 bg-white p-12 text-center">
              <History className="h-10 w-10 text-slate-300 mx-auto mb-3" />
              <h3 className="text-base font-bold text-slate-800">No Intervention Logs Found</h3>
              <p className="text-xs text-slate-500 mt-1 max-w-sm mx-auto">
                No attendance interventions match the current search filters.
              </p>
            </div>
          ) : (
            <div className="space-y-3">
              {interventions.map((record) => (
                <div
                  key={record.id}
                  className="rounded-xl border border-slate-200 bg-white p-4 shadow-xs hover:border-blue-300 transition-colors"
                >
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-slate-100 pb-2 mb-2">
                    <div className="flex items-center gap-2">
                      <span className="font-mono text-xs font-bold text-slate-900 bg-slate-100 px-2 py-0.5 rounded">
                        {record.student_roll}
                      </span>
                      <span className="font-bold text-xs text-slate-900">{record.student_name}</span>
                      <span className="text-xs font-medium text-slate-600">· {record.subject_line}</span>
                    </div>
                    <div className="flex items-center gap-2 text-xs text-slate-500">
                      <span className="flex items-center gap-1 font-mono text-[11px]">
                        <Clock className="h-3 w-3" />
                        {new Date(record.created_at).toLocaleString()}
                      </span>
                      <span
                        className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${
                          record.status === 'ACCEPTED_BY_PROVIDER' || record.status === 'DELIVERED'
                            ? 'bg-emerald-100 text-emerald-800'
                            : 'bg-rose-100 text-rose-800'
                        }`}
                      >
                        {record.status}
                      </span>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 text-xs text-slate-600">
                    <div>
                      <span className="font-semibold text-slate-700">Recipient:</span> {record.recipient_name} ({record.recipient_email})
                    </div>
                    <div>
                      <span className="font-semibold text-slate-700">Category:</span> {record.recipient_type}
                    </div>
                    <div>
                      <span className="font-semibold text-slate-700">Dispatched By:</span> {record.initiated_by_name} ({record.initiated_by_role})
                    </div>
                  </div>

                  <div className="mt-3 bg-slate-50 p-2.5 rounded text-[11px] font-mono text-slate-700 whitespace-pre-wrap max-h-28 overflow-y-auto">
                    {record.message_body}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="flex items-center justify-between border-t border-slate-200 px-6 py-4 bg-slate-50/90 shrink-0">
          <span className="text-xs text-slate-500">
            Showing {interventions.length} logged intervention records
          </span>
          <Button variant="secondary" onClick={onClose} className="text-xs py-1.5 px-4">
            Close Journal
          </Button>
        </div>
      </div>
    </div>
  );
}
