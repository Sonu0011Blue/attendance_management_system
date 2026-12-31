import { useEffect, useState } from 'react';
import { useParams, useNavigate, Link } from 'react-router-dom';
import {
  AlertCircle,
  AlertTriangle,
  ArrowLeft,
  Check,
  CheckCircle2,
  Database,
  Edit2,
  RefreshCw,
  Save,
  Search,
  ShieldAlert,
} from 'lucide-react';
import { Card, PageHeader } from '../../components/ui';
import { operationsApi, type DataImportJob } from '../../lib/api';

const CANONICAL_SCHEMA: Record<string, string[]> = {
  STUDENTS: ['prn', 'roll_number', 'full_name', 'official_email', 'division', 'batch'],
  FACULTY: ['full_name', 'email', 'department', 'phone_number'],
  SUBJECTS: ['code', 'name', 'department', 'semester', 'subject_type'],
  DIVISIONS: ['name', 'semester', 'department'],
  TIMETABLE: ['day_of_week', 'start_time', 'end_time', 'subject', 'faculty', 'room', 'division'],
};

export default function ExtractionWorkbench() {
  const { jobId } = useParams<{ jobId: string }>();
  const navigate = useNavigate();

  const [loading, setLoading] = useState(true);
  const [job, setJob] = useState<DataImportJob | null>(null);
  const [preview, setPreview] = useState<any | null>(null);
  const [rows, setRows] = useState<Array<Record<string, any>>>([]);
  const [mapping, setMapping] = useState<Record<string, string>>({});
  const [policy, setPolicy] = useState<string>('UPDATE_EXISTING');
  const [editingCell, setEditingCell] = useState<{ rowIdx: number; colKey: string } | null>(null);
  const [filterMode, setFilterMode] = useState<'ALL' | 'VALID' | 'INVALID'>('ALL');
  const [searchQuery, setSearchQuery] = useState('');
  const [saving, setSaving] = useState(false);
  const [saveSuccess, setSaveSuccess] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Confirmation modal state
  const [showConfirmModal, setShowConfirmModal] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [confirmAcknowledged, setConfirmAcknowledged] = useState(false);

  const loadJob = async (id: number) => {
    setLoading(true);
    setError(null);
    try {
      const res = await operationsApi.getExtractionReview(id);
      if (res.ok && res.data) {
        setJob(res.data.job);
        setPreview(res.data.preview);
        setRows(res.data.job.extracted_data || []);
        setMapping(res.data.job.column_mapping || {});
        setPolicy(res.data.job.import_policy || 'UPDATE_EXISTING');
      } else {
        setError(res.error?.message || `Failed to load review details for Job #${id}`);
      }
    } catch {
      setError('Network communication failure while loading extraction workbench.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (jobId) {
      loadJob(parseInt(jobId, 10));
    } else {
      // If no ID passed, try to fetch recent active job
      operationsApi.getJobs({ limit: '1' }).then((res) => {
        if (res.ok && res.data?.results?.[0]) {
          navigate(`/admin/extraction/${res.data.results[0].id}`, { replace: true });
        } else {
          setLoading(false);
        }
      });
    }
  }, [jobId]);

  const handleCellChange = (rowIdx: number, colKey: string, newVal: string) => {
    const updated = [...rows];
    updated[rowIdx] = {
      ...updated[rowIdx],
      [colKey]: newVal,
    };
    setRows(updated);
  };

  const handleSaveAndRevalidate = async () => {
    if (!job) return;
    setSaving(true);
    setError(null);
    setSaveSuccess(false);

    try {
      const res = await operationsApi.updateExtractionReview(job.id, {
        extracted_data: rows,
        column_mapping: mapping,
        import_policy: policy,
      });

      if (res.ok && res.data) {
        setJob(res.data.job);
        setPreview(res.data.preview);
        setSaveSuccess(true);
        setTimeout(() => setSaveSuccess(false), 3000);
      } else {
        setError(res.error?.message || 'Re-validation failed.');
      }
    } catch {
      setError('Network communication failed during re-validation.');
    } finally {
      setSaving(false);
    }
  };

  const handleConfirmImport = async () => {
    if (!job || !confirmAcknowledged) return;
    setConfirming(true);
    setError(null);

    try {
      const res = await operationsApi.confirmImport(job.id, {
        approved_rows: rows,
        import_policy: policy,
      });

      if (res.ok && res.data) {
        setShowConfirmModal(false);
        navigate('/admin/jobs');
      } else {
        setError(res.error?.message || 'Import execution failed.');
      }
    } catch {
      setError('Network communication failed during import commit.');
    } finally {
      setConfirming(false);
    }
  };

  if (loading) {
    return (
      <div className="flex h-64 flex-col items-center justify-center gap-3">
        <RefreshCw className="h-8 w-8 animate-spin text-blue-600" />
        <span className="text-sm font-semibold text-slate-600">
          Loading Data Extraction Workbench...
        </span>
      </div>
    );
  }

  if (!job) {
    return (
      <div className="p-12 text-center">
        <Database className="mx-auto h-12 w-12 text-slate-300 mb-3" />
        <h2 className="text-lg font-bold text-slate-800">No Import Job Selected</h2>
        <p className="mt-1 text-sm text-slate-500">
          Please upload a data file first or select a past job from the Import Job History.
        </p>
        <div className="mt-4 flex justify-center gap-3">
          <Link
            to="/admin/upload"
            className="rounded-lg bg-blue-600 px-4 py-2 text-xs font-semibold text-white shadow-xs hover:bg-blue-700"
          >
            Upload Data File
          </Link>
          <Link
            to="/admin/jobs"
            className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
          >
            Job History
          </Link>
        </div>
      </div>
    );
  }

  // Determine error rows by row_index
  const errorRowIndices = new Set(
    preview?.validation_errors?.map((e: any) => e.row_index) || []
  );

  const displayCols =
    CANONICAL_SCHEMA[job.dataset_type] ||
    (rows.length > 0 ? Object.keys(rows[0]) : []);

  // Filtered rows
  const filteredRows: Array<Record<string, any> & { _origIdx: number }> = rows
    .map((r, idx) => ({ ...r, _origIdx: idx }))
    .filter((r) => {
      const isErr = errorRowIndices.has(r._origIdx);
      if (filterMode === 'VALID' && isErr) return false;
      if (filterMode === 'INVALID' && !isErr) return false;

      if (!searchQuery) return true;
      const q = searchQuery.toLowerCase();
      return Object.values(r).some((val) => String(val).toLowerCase().includes(q));
    });

  return (
    <div className="space-y-6 max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-6">
      <PageHeader
        title={`Extraction Workbench — Job #${job.id}`}
        subtitle={`Interactive review pipeline for ${job.source_filename}. Correct missing attributes, resolve validation warnings, and preview database diffs before committing to the institutional database.`}
        actions={
          <div className="flex items-center gap-2">
            <Link
              to="/admin/upload"
              className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700 shadow-xs hover:bg-slate-50"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              Upload Another
            </Link>
            <button
              type="button"
              onClick={handleSaveAndRevalidate}
              disabled={saving}
              className="inline-flex items-center gap-1.5 rounded-lg border border-blue-600 bg-white px-3.5 py-2 text-xs font-semibold text-blue-600 shadow-xs hover:bg-blue-50 disabled:opacity-50"
            >
              <Save className={`h-3.5 w-3.5 ${saving ? 'animate-spin' : ''}`} />
              {saving ? 'Re-validating...' : 'Save & Re-validate'}
            </button>
            <button
              type="button"
              onClick={() => setShowConfirmModal(true)}
              className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-4 py-2 text-xs font-bold text-white shadow-xs hover:bg-emerald-700"
            >
              <Check className="h-4 w-4" />
              Confirm & Commit Import
            </button>
          </div>
        }
      />

      {error && (
        <div className="rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-800">
          <div className="flex items-center gap-2 font-bold">
            <AlertCircle className="h-4 w-4 text-red-600 shrink-0" />
            Validation Alert
          </div>
          <p className="mt-1 text-red-700">{error}</p>
        </div>
      )}

      {saveSuccess && (
        <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-xs font-semibold text-emerald-800 flex items-center gap-2">
          <CheckCircle2 className="h-4 w-4 text-emerald-600" />
          Edits saved and validation re-evaluated successfully!
        </div>
      )}

      {/* 8-Step Pipeline Tracker */}
      <Card className="p-4 bg-slate-900 text-white overflow-x-auto">
        <div className="flex items-center justify-between min-w-[700px] text-xs">
          <div className="flex items-center gap-2 text-blue-400 font-bold">
            <span className="flex h-5 w-5 items-center justify-center rounded-full bg-blue-500 text-white text-[10px]">1</span>
            Upload
          </div>
          <span className="text-slate-600">→</span>
          <div className="flex items-center gap-2 text-blue-400 font-bold">
            <span className="flex h-5 w-5 items-center justify-center rounded-full bg-blue-500 text-white text-[10px]">2</span>
            Inspect
          </div>
          <span className="text-slate-600">→</span>
          <div className="flex items-center gap-2 text-blue-400 font-bold">
            <span className="flex h-5 w-5 items-center justify-center rounded-full bg-blue-500 text-white text-[10px]">3</span>
            Extract
          </div>
          <span className="text-slate-600">→</span>
          <div className="flex items-center gap-2 text-emerald-400 font-bold ring-2 ring-emerald-500/40 rounded-lg px-2 py-1 bg-emerald-950/60">
            <span className="flex h-5 w-5 items-center justify-center rounded-full bg-emerald-500 text-white text-[10px]">4</span>
            Workbench Review
          </div>
          <span className="text-slate-600">→</span>
          <div className="flex items-center gap-2 text-slate-400 font-medium">
            <span className="flex h-5 w-5 items-center justify-center rounded-full bg-slate-700 text-slate-300 text-[10px]">5</span>
            Validation
          </div>
          <span className="text-slate-600">→</span>
          <div className="flex items-center gap-2 text-slate-400 font-medium">
            <span className="flex h-5 w-5 items-center justify-center rounded-full bg-slate-700 text-slate-300 text-[10px]">6</span>
            Reconciliation
          </div>
          <span className="text-slate-600">→</span>
          <div className="flex items-center gap-2 text-slate-400 font-medium">
            <span className="flex h-5 w-5 items-center justify-center rounded-full bg-slate-700 text-slate-300 text-[10px]">7</span>
            Approval
          </div>
          <span className="text-slate-600">→</span>
          <div className="flex items-center gap-2 text-slate-400 font-medium">
            <span className="flex h-5 w-5 items-center justify-center rounded-full bg-slate-700 text-slate-300 text-[10px]">8</span>
            Commit
          </div>
        </div>
      </Card>

      {/* Row Breakdown Summary Card */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 lg:grid-cols-6">
        <Card className="p-3 text-center">
          <div className="text-[11px] font-semibold uppercase text-slate-400">Total Rows</div>
          <div className="mt-1 text-xl font-bold text-slate-900">{rows.length}</div>
        </Card>
        <Card className="p-3 text-center">
          <div className="text-[11px] font-semibold uppercase text-slate-400">Valid Rows</div>
          <div className="mt-1 text-xl font-bold text-emerald-600">
            {preview?.valid_rows ?? rows.length - errorRowIndices.size}
          </div>
        </Card>
        <Card className="p-3 text-center">
          <div className="text-[11px] font-semibold uppercase text-slate-400">Invalid / Review</div>
          <div className="mt-1 text-xl font-bold text-red-600">{errorRowIndices.size}</div>
        </Card>
        <Card className="p-3 text-center">
          <div className="text-[11px] font-semibold uppercase text-slate-400">New Records</div>
          <div className="mt-1 text-xl font-bold text-blue-600">{preview?.new_records ?? 0}</div>
        </Card>
        <Card className="p-3 text-center">
          <div className="text-[11px] font-semibold uppercase text-slate-400">Existing Updates</div>
          <div className="mt-1 text-xl font-bold text-indigo-600">{preview?.updated_records ?? 0}</div>
        </Card>
        <Card className="p-3 text-center">
          <div className="text-[11px] font-semibold uppercase text-slate-400">Policy</div>
          <div className="mt-1 text-xs font-bold text-slate-700 truncate">{policy}</div>
        </Card>
      </div>

      {/* Controls: Search, Row Filter Tabs, Policy Dropdown */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => setFilterMode('ALL')}
            className={`rounded-lg px-3 py-1.5 text-xs font-semibold ${
              filterMode === 'ALL'
                ? 'bg-slate-900 text-white'
                : 'border border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
            }`}
          >
            All Rows ({rows.length})
          </button>
          <button
            type="button"
            onClick={() => setFilterMode('VALID')}
            className={`rounded-lg px-3 py-1.5 text-xs font-semibold ${
              filterMode === 'VALID'
                ? 'bg-emerald-600 text-white'
                : 'border border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
            }`}
          >
            Valid Only ({rows.length - errorRowIndices.size})
          </button>
          <button
            type="button"
            onClick={() => setFilterMode('INVALID')}
            className={`rounded-lg px-3 py-1.5 text-xs font-semibold ${
              filterMode === 'INVALID'
                ? 'bg-red-600 text-white'
                : 'border border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
            }`}
          >
            Errors Only ({errorRowIndices.size})
          </button>
        </div>

        <div className="flex items-center gap-3">
          <div className="relative">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              placeholder="Search table rows..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="h-8 rounded-lg border border-slate-300 pl-8 pr-3 text-xs focus:border-blue-500 focus:outline-none"
            />
          </div>

          <select
            value={policy}
            onChange={(e) => setPolicy(e.target.value)}
            className="h-8 rounded-lg border border-slate-300 px-2 text-xs font-semibold text-slate-700 bg-white"
          >
            <option value="UPDATE_EXISTING">Policy: Update Existing</option>
            <option value="CREATE_ONLY">Policy: Strict Create Only</option>
            <option value="SKIP_DUPLICATES">Policy: Skip Duplicates</option>
            <option value="REJECT_CONFLICTS">Policy: Reject On Conflict</option>
          </select>
        </div>
      </div>

      {/* Editable Interactive Data Grid */}
      <Card className="overflow-hidden border border-slate-200">
        <div className="overflow-x-auto max-h-[500px]">
          <table className="w-full text-left text-xs border-collapse">
            <thead className="sticky top-0 z-10 bg-slate-100 border-b border-slate-200 text-slate-700 font-bold">
              <tr>
                <th className="py-2.5 px-3 w-12 text-center text-slate-400">#</th>
                <th className="py-2.5 px-3 w-20 text-center">Status</th>
                {displayCols.map((col) => (
                  <th key={col} className="py-2.5 px-3 font-semibold uppercase tracking-wider text-[11px]">
                    {col.replace(/_/g, ' ')}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 bg-white">
              {filteredRows.length === 0 ? (
                <tr>
                  <td colSpan={displayCols.length + 2} className="py-8 text-center text-slate-400">
                    No matching records found for this filter.
                  </td>
                </tr>
              ) : (
                filteredRows.map((r) => {
                  const isErr = errorRowIndices.has(r._origIdx);
                  const rowErrObj = preview?.validation_errors?.find(
                    (e: any) => e.row_index === r._origIdx
                  );

                  return (
                    <tr
                      key={r._origIdx}
                      className={`hover:bg-blue-50/40 transition-colors ${
                        isErr ? 'bg-red-50/40' : ''
                      }`}
                    >
                      <td className="py-2 px-3 text-center text-slate-400 font-mono text-[11px]">
                        {r._origIdx + 1}
                      </td>
                      <td className="py-2 px-3 text-center">
                        {isErr ? (
                          <span
                            title={rowErrObj?.errors?.join(', ')}
                            className="inline-flex items-center gap-1 rounded bg-red-100 px-1.5 py-0.5 text-[10px] font-bold text-red-700 cursor-help"
                          >
                            <AlertCircle className="h-3 w-3" />
                            Error
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 rounded bg-emerald-100 px-1.5 py-0.5 text-[10px] font-bold text-emerald-700">
                            <Check className="h-3 w-3" />
                            Valid
                          </span>
                        )}
                      </td>
                      {displayCols.map((col) => {
                        const cellVal = r[col] ?? '';
                        const isEditing =
                          editingCell?.rowIdx === r._origIdx && editingCell?.colKey === col;
                        const isMissing = !cellVal && ['prn', 'roll_number', 'full_name', 'email'].includes(col);

                        return (
                          <td
                            key={col}
                            onClick={() => setEditingCell({ rowIdx: r._origIdx, colKey: col })}
                            className={`py-2 px-3 cursor-pointer group ${
                              isMissing ? 'bg-amber-100/50' : ''
                            }`}
                          >
                            {isEditing ? (
                              <input
                                autoFocus
                                type="text"
                                value={cellVal}
                                onChange={(e) =>
                                  handleCellChange(r._origIdx, col, e.target.value)
                                }
                                onBlur={() => setEditingCell(null)}
                                onKeyDown={(e) => {
                                  if (e.key === 'Enter') setEditingCell(null);
                                }}
                                className="w-full rounded border border-blue-500 bg-white px-2 py-0.5 text-xs font-semibold focus:outline-none"
                              />
                            ) : (
                              <div className="flex items-center justify-between gap-1">
                                <span className={!cellVal ? 'text-slate-300 italic' : 'text-slate-900 font-medium'}>
                                  {cellVal || 'empty'}
                                </span>
                                <Edit2 className="h-3 w-3 text-slate-300 opacity-0 group-hover:opacity-100 transition-opacity" />
                              </div>
                            )}
                          </td>
                        );
                      })}
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </Card>

      {/* Validation Errors Accordion */}
      {preview?.validation_errors && preview.validation_errors.length > 0 && (
        <Card className="p-4 border-red-200 bg-red-50/30">
          <div className="flex items-center gap-2 font-bold text-sm text-red-900">
            <AlertTriangle className="h-4 w-4 text-red-600" />
            <span>Validation Issues Detected ({preview.validation_errors.length})</span>
          </div>
          <p className="mt-1 text-xs text-red-700">
            Click any cell in the table above to correct typos, fix missing emails/PRNs, or adjust division codes, then click <strong>Save & Re-validate</strong>.
          </p>

          <div className="mt-3 divide-y divide-red-100 max-h-48 overflow-y-auto">
            {preview.validation_errors.map((ve: any, i: number) => (
              <div key={i} className="py-2 text-xs flex items-start gap-2">
                <span className="font-mono font-bold text-red-800 bg-red-100 px-1 rounded">
                  Row {ve.row_index + 1}
                </span>
                <span className="text-red-700">{ve.errors?.join('; ')}</span>
              </div>
            ))}
          </div>
        </Card>
      )}

      {/* Admin Confirmation Modal */}
      {showConfirmModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-xs">
          <div className="w-full max-w-lg rounded-2xl bg-white p-6 shadow-2xl">
            <div className="flex items-center gap-2 text-base font-bold text-slate-900">
              <ShieldAlert className="h-5 w-5 text-blue-600" />
              <span>Confirm Institutional Ingestion — Job #{job.id}</span>
            </div>

            <p className="mt-2 text-xs text-slate-600 leading-relaxed">
              You are about to commit records into the active database ledger with policy{' '}
              <strong className="text-blue-700">{policy}</strong>.
            </p>

            <div className="mt-4 rounded-xl border border-slate-200 bg-slate-50 p-4 space-y-2 text-xs">
              <div className="flex justify-between">
                <span className="text-slate-500">Source File:</span>
                <span className="font-semibold text-slate-900">{job.source_filename}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-500">Target Dataset:</span>
                <span className="font-semibold text-slate-900">{job.dataset_type}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-500">Total Valid Rows:</span>
                <span className="font-bold text-emerald-700">{rows.length - errorRowIndices.size}</span>
              </div>
              {errorRowIndices.size > 0 && (
                <div className="flex justify-between text-red-600 font-semibold">
                  <span>Invalid Rows (Will be skipped):</span>
                  <span>{errorRowIndices.size}</span>
                </div>
              )}
            </div>

            <label className="mt-4 flex items-start gap-2 text-xs text-slate-700 cursor-pointer">
              <input
                type="checkbox"
                checked={confirmAcknowledged}
                onChange={(e) => setConfirmAcknowledged(e.target.checked)}
                className="mt-0.5 rounded border-slate-300 text-blue-600 focus:ring-blue-500"
              />
              <span>
                I confirm that I have verified the extracted records and approve transactional ingestion into Government College of Engineering Kolhapur's attendance database.
              </span>
            </label>

            <div className="mt-6 flex justify-end gap-3">
              <button
                type="button"
                onClick={() => setShowConfirmModal(false)}
                disabled={confirming}
                className="rounded-lg border border-slate-300 px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleConfirmImport}
                disabled={!confirmAcknowledged || confirming}
                className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-5 py-2 text-xs font-bold text-white shadow-xs hover:bg-emerald-700 disabled:opacity-50"
              >
                {confirming ? (
                  <>
                    <RefreshCw className="h-3.5 w-3.5 animate-spin" />
                    <span>Executing Ingestion...</span>
                  </>
                ) : (
                  <>
                    <Check className="h-4 w-4" />
                    <span>Approve & Ingest</span>
                  </>
                )}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
