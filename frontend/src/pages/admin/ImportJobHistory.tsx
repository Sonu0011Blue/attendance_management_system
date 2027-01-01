import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  AlertCircle,
  Database,
  FileSpreadsheet,
  RefreshCw,
  Search,
  UploadCloud,
  X,
} from 'lucide-react';
import { Card, PageHeader } from '../../components/ui';
import { operationsApi, type DataImportJob } from '../../lib/api';

export default function ImportJobHistory() {
  const [loading, setLoading] = useState(true);
  const [jobs, setJobs] = useState<DataImportJob[]>([]);
  const [selectedJob, setSelectedJob] = useState<DataImportJob | null>(null);
  const [filterDataset, setFilterDataset] = useState<string>('ALL');
  const [filterStatus, setFilterStatus] = useState<string>('ALL');
  const [search, setSearch] = useState('');
  const [error, setError] = useState<string | null>(null);

  const fetchJobs = async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await operationsApi.getJobs();
      if (res.ok && res.data) {
        setJobs(res.data.results || []);
      } else {
        setError(res.error?.message || 'Failed to load import job ledger.');
      }
    } catch {
      setError('Network communication failed while fetching import jobs.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchJobs();
  }, []);

  const filteredJobs = jobs.filter((j) => {
    if (filterDataset !== 'ALL' && j.dataset_type !== filterDataset) return false;
    if (filterStatus !== 'ALL' && j.status !== filterStatus) return false;
    if (search) {
      const q = search.toLowerCase();
      const matchFile = j.source_filename.toLowerCase().includes(q);
      const matchHash = j.file_hash.toLowerCase().includes(q);
      if (!matchFile && !matchHash) return false;
    }
    return true;
  });

  return (
    <div className="space-y-6 max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-6">
      <PageHeader
        title="Import Job Management & Historical Ledger"
        subtitle="Audited repository of all batch ingestion jobs, extraction results, execution logs, and validation error histories."
        actions={
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={fetchJobs}
              disabled={loading}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700 shadow-xs hover:bg-slate-50 disabled:opacity-50"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
              Refresh
            </button>
            <Link
              to="/admin/upload"
              className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-3.5 py-2 text-xs font-semibold text-white shadow-xs hover:bg-blue-700"
            >
              <UploadCloud className="h-4 w-4" />
              New Data Upload
            </Link>
          </div>
        }
      />

      {error && (
        <div className="rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-800">
          <div className="flex items-center gap-2 font-bold">
            <AlertCircle className="h-4 w-4 text-red-600 shrink-0" />
            Ledger Query Error
          </div>
          <p className="mt-1 text-red-700">{error}</p>
        </div>
      )}

      {/* Filter and Search Bar */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <select
            value={filterDataset}
            onChange={(e) => setFilterDataset(e.target.value)}
            className="h-9 rounded-lg border border-slate-300 bg-white px-2.5 text-xs font-semibold text-slate-700"
          >
            <option value="ALL">All Datasets</option>
            <option value="STUDENTS">Students</option>
            <option value="FACULTY">Faculty</option>
            <option value="SUBJECTS">Subjects</option>
            <option value="DIVISIONS">Divisions</option>
            <option value="TIMETABLE">Timetable</option>
          </select>

          <select
            value={filterStatus}
            onChange={(e) => setFilterStatus(e.target.value)}
            className="h-9 rounded-lg border border-slate-300 bg-white px-2.5 text-xs font-semibold text-slate-700"
          >
            <option value="ALL">All Statuses</option>
            <option value="COMPLETED">Completed</option>
            <option value="AWAITING_CONFIRMATION">Awaiting Confirmation</option>
            <option value="EXTRACTED">Extracted (Draft)</option>
            <option value="FAILED">Failed</option>
          </select>
        </div>

        <div className="relative">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
          <input
            type="text"
            placeholder="Search by filename or hash..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="h-9 w-full sm:w-64 rounded-lg border border-slate-300 pl-8 pr-3 text-xs focus:border-blue-500 focus:outline-none"
          />
        </div>
      </div>

      {/* Jobs Table */}
      <Card className="overflow-hidden border border-slate-200">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs border-collapse">
            <thead className="bg-slate-50 border-b border-slate-200 text-slate-700 font-bold uppercase tracking-wider text-[11px]">
              <tr>
                <th className="py-3 px-4">Job ID</th>
                <th className="py-3 px-4">Source File</th>
                <th className="py-3 px-4">Dataset</th>
                <th className="py-3 px-4">Policy</th>
                <th className="py-3 px-4 text-center">Rows (Imp / Total)</th>
                <th className="py-3 px-4 text-center">Status</th>
                <th className="py-3 px-4">Uploaded By</th>
                <th className="py-3 px-4">Timestamp</th>
                <th className="py-3 px-4 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 bg-white">
              {loading ? (
                <tr>
                  <td colSpan={9} className="py-12 text-center text-slate-400">
                    <RefreshCw className="mx-auto h-6 w-6 animate-spin text-blue-500 mb-2" />
                    Loading job logs...
                  </td>
                </tr>
              ) : filteredJobs.length === 0 ? (
                <tr>
                  <td colSpan={9} className="py-12 text-center text-slate-400">
                    <Database className="mx-auto h-8 w-8 text-slate-300 mb-2" />
                    No import jobs match the selected filters.
                  </td>
                </tr>
              ) : (
                filteredJobs.map((j) => (
                  <tr key={j.id} className="hover:bg-slate-50/70 transition-colors">
                    <td className="py-3 px-4 font-mono font-bold text-slate-800">#{j.id}</td>
                    <td className="py-3 px-4">
                      <div className="font-semibold text-slate-900">{j.source_filename}</div>
                      <div className="font-mono text-[10px] text-slate-400 truncate max-w-[140px]">
                        {j.file_hash}
                      </div>
                    </td>
                    <td className="py-3 px-4">
                      <span className="rounded bg-slate-100 px-2 py-0.5 text-[10px] font-bold text-slate-700">
                        {j.dataset_type}
                      </span>
                    </td>
                    <td className="py-3 px-4 text-slate-600 font-medium">{j.import_policy}</td>
                    <td className="py-3 px-4 text-center">
                      <span className="font-bold text-emerald-700">{j.imported_rows}</span>
                      <span className="text-slate-400 mx-1">/</span>
                      <span className="text-slate-600">{j.total_rows}</span>
                    </td>
                    <td className="py-3 px-4 text-center">
                      <span
                        className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${
                          j.status === 'COMPLETED'
                            ? 'bg-emerald-50 text-emerald-700 ring-1 ring-emerald-200'
                            : j.status === 'FAILED'
                            ? 'bg-red-50 text-red-700 ring-1 ring-red-200'
                            : j.status === 'AWAITING_CONFIRMATION'
                            ? 'bg-amber-50 text-amber-700 ring-1 ring-amber-200'
                            : 'bg-blue-50 text-blue-700 ring-1 ring-blue-200'
                        }`}
                      >
                        {j.status.replace(/_/g, ' ')}
                      </span>
                    </td>
                    <td className="py-3 px-4 text-slate-600">
                      {j.uploaded_by?.full_name || 'System Admin'}
                    </td>
                    <td className="py-3 px-4 text-slate-500 text-[11px]">
                      {new Date(j.created_at).toLocaleString()}
                    </td>
                    <td className="py-3 px-4 text-right">
                      <div className="flex items-center justify-end gap-1.5">
                        <button
                          type="button"
                          onClick={() => setSelectedJob(j)}
                          className="rounded border border-slate-200 bg-white px-2 py-1 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                        >
                          Logs
                        </button>
                        <Link
                          to={`/admin/extraction/${j.id}`}
                          className="rounded bg-blue-50 px-2 py-1 text-xs font-semibold text-blue-700 hover:bg-blue-100"
                        >
                          Review
                        </Link>
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </Card>

      {/* Execution Log & Error Details Modal */}
      {selectedJob && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-xs">
          <div className="w-full max-w-2xl max-h-[85vh] flex flex-col rounded-2xl bg-white p-6 shadow-2xl overflow-hidden">
            <div className="flex items-center justify-between pb-3 border-b border-slate-100">
              <div className="flex items-center gap-2">
                <FileSpreadsheet className="h-5 w-5 text-blue-600" />
                <h3 className="font-bold text-sm text-slate-900">
                  Execution Log — Job #{selectedJob.id} ({selectedJob.source_filename})
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setSelectedJob(null)}
                className="text-slate-400 hover:text-slate-600"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="py-4 space-y-4 overflow-y-auto">
              {/* Summary Stats */}
              <div className="grid grid-cols-4 gap-2 text-center text-xs">
                <div className="bg-slate-50 p-2.5 rounded-lg border border-slate-200">
                  <div className="text-slate-400 text-[10px] uppercase font-bold">Total Extracted</div>
                  <div className="text-base font-bold text-slate-900">{selectedJob.total_rows}</div>
                </div>
                <div className="bg-emerald-50 p-2.5 rounded-lg border border-emerald-200">
                  <div className="text-emerald-600 text-[10px] uppercase font-bold">Imported</div>
                  <div className="text-base font-bold text-emerald-800">{selectedJob.imported_rows}</div>
                </div>
                <div className="bg-amber-50 p-2.5 rounded-lg border border-amber-200">
                  <div className="text-amber-600 text-[10px] uppercase font-bold">Skipped</div>
                  <div className="text-base font-bold text-amber-800">{selectedJob.skipped_rows}</div>
                </div>
                <div className="bg-red-50 p-2.5 rounded-lg border border-red-200">
                  <div className="text-red-600 text-[10px] uppercase font-bold">Failed</div>
                  <div className="text-base font-bold text-red-800">{selectedJob.failed_rows}</div>
                </div>
              </div>

              {/* SHA-256 Checksum Note */}
              <div className="rounded-lg bg-slate-50 p-3 border border-slate-200 text-xs">
                <div className="text-slate-500 font-semibold mb-1">Cryptographic Fingerprint:</div>
                <div className="font-mono text-[11px] text-slate-700 break-all select-all">
                  SHA-256: {selectedJob.file_hash}
                </div>
              </div>

              {/* Execution Events */}
              <div>
                <h4 className="text-xs font-bold text-slate-700 uppercase tracking-wider mb-2">
                  Execution Trace
                </h4>
                <div className="rounded-xl bg-slate-950 p-3 text-[11px] font-mono text-emerald-400 space-y-1 max-h-48 overflow-y-auto">
                  {selectedJob.execution_log && selectedJob.execution_log.length > 0 ? (
                    selectedJob.execution_log.map((log: any, idx: number) => (
                      <div key={idx} className="flex gap-2">
                        <span className="text-slate-500 shrink-0">
                          [{new Date(log.timestamp).toLocaleTimeString()}]
                        </span>
                        <span
                          className={
                            log.level === 'ERROR'
                              ? 'text-red-400 font-bold'
                              : log.level === 'WARNING'
                              ? 'text-amber-300'
                              : 'text-emerald-300'
                          }
                        >
                          {log.message}
                        </span>
                      </div>
                    ))
                  ) : (
                    <div className="text-slate-500">No discrete execution logs recorded for this job.</div>
                  )}
                </div>
              </div>

              {/* Validation Errors */}
              {selectedJob.validation_errors && selectedJob.validation_errors.length > 0 && (
                <div>
                  <h4 className="text-xs font-bold text-red-700 uppercase tracking-wider mb-2">
                    Validation Errors ({selectedJob.validation_errors.length})
                  </h4>
                  <div className="divide-y divide-red-100 rounded-lg border border-red-200 bg-red-50/50 p-3 text-xs max-h-40 overflow-y-auto">
                    {selectedJob.validation_errors.map((ve: any, i: number) => (
                      <div key={i} className="py-1.5 flex gap-2">
                        <span className="font-mono font-bold text-red-700">Row {ve.row_index + 1}:</span>
                        <span className="text-red-900">{ve.errors?.join(', ')}</span>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>

            <div className="pt-3 border-t border-slate-100 flex justify-end gap-2">
              <Link
                to={`/admin/extraction/${selectedJob.id}`}
                className="rounded-lg bg-blue-600 px-4 py-2 text-xs font-bold text-white hover:bg-blue-700 shadow-xs"
              >
                Open in Workbench →
              </Link>
              <button
                type="button"
                onClick={() => setSelectedJob(null)}
                className="rounded-lg border border-slate-300 px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
