import { useEffect, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Database,
  HardDrive,
  Lock,
  Plus,
  RefreshCw,
  ShieldCheck,
} from 'lucide-react';
import { Card, PageHeader } from '../../components/ui';
import { operationsApi, type DatabaseBackupRecord } from '../../lib/api';

const EXPECTED_BASELINE_HASH = '2F5E417DB92A408412F1B08652501DDA2FE19D191A7B694B67228D5065802293';

export default function BackupRecovery() {
  const [loading, setLoading] = useState(true);
  const [backups, setBackups] = useState<DatabaseBackupRecord[]>([]);
  const [baselineVerified, setBaselineVerified] = useState<boolean | null>(null);
  const [currentHash, setCurrentHash] = useState<string>('');
  const [error, setError] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  // Snapshot Creation Modal
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [note, setNote] = useState('');
  const [latestBackup, setLatestBackup] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const [verifying, setVerifying] = useState(false);

  const fetchBackupsAndVerify = async () => {
    setLoading(true);
    setError(null);
    try {
      const [listRes, verifyRes] = await Promise.all([
        operationsApi.getBackups(),
        operationsApi.verifyBackups(),
      ]);

      if (listRes.ok && listRes.data) {
        setBackups(listRes.data.results || []);
      }
      if (verifyRes.ok && verifyRes.data) {
        setBaselineVerified(verifyRes.data.baseline_verified);
        setCurrentHash(verifyRes.data.baseline_hash);
        setLatestBackup(verifyRes.data.latest_backup_at);
      }
    } catch {
      setError('Network communication failed during backup ledger synchronization.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchBackupsAndVerify();
  }, []);

  const handleCreateSnapshot = async () => {
    setCreating(true);
    setError(null);

    try {
      const res = await operationsApi.createBackup(note);
      if (res.ok && res.data?.success) {
        setShowCreateModal(false);
        setNote('');
        setSuccessMsg(res.data.message || 'Safe database snapshot generated successfully.');
        fetchBackupsAndVerify();
      } else {
        setError(res.error?.message || 'Failed to create snapshot.');
      }
    } catch {
      setError('Network communication failed during snapshot creation.');
    } finally {
      setCreating(false);
    }
  };

  const handleVerifyIntegrity = async () => {
    setVerifying(true);
    setError(null);
    try {
      const res = await operationsApi.verifyBackups();
      if (res.ok && res.data) {
        setBaselineVerified(res.data.baseline_verified);
        setCurrentHash(res.data.baseline_hash);
        setLatestBackup(res.data.latest_backup_at);
        const bad = res.data.tampered_backups_count;
        if (bad > 0) {
          setError(`${bad} backup file(s) are missing or changed since they were created. Create a new backup now.`);
        } else {
          setSuccessMsg(`${res.data.verified_backups_count} backup file(s) checked and intact.`);
        }
        const list = await operationsApi.getBackups();
        if (list.ok && list.data) setBackups(list.data.results || []);
      } else {
        setError(res.error?.message || 'Integrity verification failed.');
      }
    } catch {
      setError('Network communication failed during checksum validation.');
    } finally {
      setVerifying(false);
    }
  };

  return (
    <div className="space-y-6 max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-6">
      <PageHeader
        title="Backup Safeguards & Disaster Recovery"
        subtitle="On-demand backups of the live database. Encrypted backups also run every night."
        actions={
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleVerifyIntegrity}
              disabled={verifying}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700 shadow-xs hover:bg-slate-50 disabled:opacity-50"
            >
              <ShieldCheck className={`h-3.5 w-3.5 ${verifying ? 'animate-spin' : ''}`} />
              Verify Checksums
            </button>
            <button
              type="button"
              onClick={() => setShowCreateModal(true)}
              className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3.5 py-2 text-xs font-semibold text-white shadow-xs hover:bg-emerald-700"
            >
              <Plus className="h-4 w-4" />
              Create Snapshot
            </button>
          </div>
        }
      />

      {error && (
        <div className="rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-800">
          <div className="flex items-center gap-2 font-bold">
            <AlertCircle className="h-4 w-4 text-red-600 shrink-0" />
            Backup Error
          </div>
          <p className="mt-1 text-red-700">{error}</p>
        </div>
      )}

      {successMsg && (
        <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-xs font-semibold text-emerald-800 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <CheckCircle2 className="h-4 w-4 text-emerald-600" />
            {successMsg}
          </div>
          <button
            type="button"
            onClick={() => setSuccessMsg(null)}
            className="text-emerald-700 font-bold hover:underline"
          >
            Dismiss
          </button>
        </div>
      )}

      {latestBackup && (
        <p className="text-xs text-slate-600">
          Newest backup on the server: <strong>{new Date(latestBackup).toLocaleString()}</strong>
        </p>
      )}

      {/* Development only: production has no baseline file */}
      {currentHash && <Card className="border border-slate-200 p-5 shadow-xs bg-slate-900 text-white">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex items-start gap-3.5">
            <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-blue-500/20 text-blue-300 ring-1 ring-white/20">
              <Lock className="h-6 w-6" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <span className="text-sm font-bold text-white">
                  Baseline Database Invariant: <code className="text-emerald-400 font-mono">backend/db.sqlite3</code>
                </span>
                {baselineVerified ? (
                  <span className="rounded-full bg-emerald-500/20 px-2 py-0.5 text-[10px] font-bold text-emerald-300 ring-1 ring-emerald-500/40">
                    PROTECTED & VERIFIED
                  </span>
                ) : (
                  <span className="rounded-full bg-amber-500/20 px-2 py-0.5 text-[10px] font-bold text-amber-300 ring-1 ring-amber-500/40">
                    UNVERIFIED
                  </span>
                )}
              </div>
              <p className="mt-1 text-xs text-slate-300 leading-relaxed font-mono select-all">
                Expected SHA-256: {EXPECTED_BASELINE_HASH}
              </p>
              {currentHash && (
                <p className="mt-0.5 text-[11px] text-slate-400 font-mono select-all">
                  Observed SHA-256: {currentHash}
                </p>
              )}
            </div>
          </div>

          <div className="shrink-0 text-right text-xs text-slate-400">
            <div>Target Size: <strong className="text-white">688,128 bytes</strong></div>
            <div className="mt-1 text-[11px] text-emerald-400">ReadOnly Baseline</div>
          </div>
        </div>
      </Card>}

      {/* Snapshots Table */}
      <Card className="overflow-hidden border border-slate-200">
        <div className="p-4 bg-slate-50 border-b border-slate-200 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <HardDrive className="h-4 w-4 text-slate-600" />
            <h3 className="font-bold text-xs uppercase tracking-wider text-slate-700">
              Verified Snapshot Repository ({backups.length})
            </h3>
          </div>
          <span className="text-xs text-slate-500">
            Stored on the server, outside the public website
          </span>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs border-collapse">
            <thead className="bg-slate-100 border-b border-slate-200 text-slate-700 font-bold uppercase tracking-wider text-[11px]">
              <tr>
                <th className="py-2.5 px-4">Backup File</th>
                <th className="py-2.5 px-4">SHA-256 Checksum</th>
                <th className="py-2.5 px-4 text-center">Size</th>
                <th className="py-2.5 px-4 text-center">Integrity</th>
                <th className="py-2.5 px-4">Created By</th>
                <th className="py-2.5 px-4">Timestamp</th>
                <th className="py-2.5 px-4">Notes</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 bg-white">
              {loading ? (
                <tr>
                  <td colSpan={7} className="py-12 text-center text-slate-400">
                    <RefreshCw className="mx-auto h-6 w-6 animate-spin text-blue-500 mb-2" />
                    Loading snapshot records...
                  </td>
                </tr>
              ) : backups.length === 0 ? (
                <tr>
                  <td colSpan={7} className="py-12 text-center text-slate-400">
                    <Database className="mx-auto h-8 w-8 text-slate-300 mb-2" />
                    No snapshots created yet. Click <strong>Create Snapshot</strong> to capture a point-in-time image.
                  </td>
                </tr>
              ) : (
                backups.map((b) => (
                  <tr key={b.id} className="hover:bg-slate-50/70 transition-colors">
                    <td className="py-3 px-4 font-mono font-bold text-slate-900">
                      {b.filename}
                    </td>
                    <td className="py-3 px-4 font-mono text-[10px] text-slate-500 max-w-[180px] truncate select-all">
                      {b.sha256_hash}
                    </td>
                    <td className="py-3 px-4 text-center text-slate-700 font-semibold">
                      {(b.size_bytes / 1024).toFixed(1)} KB
                    </td>
                    <td className="py-3 px-4 text-center">
                      {b.is_verified ? (
                        <span className="inline-flex items-center gap-1 rounded bg-emerald-50 px-2 py-0.5 text-[10px] font-bold text-emerald-700 ring-1 ring-emerald-200">
                          <CheckCircle2 className="h-3 w-3" />
                          Verified
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 rounded bg-red-50 px-2 py-0.5 text-[10px] font-bold text-red-700 ring-1 ring-red-200">
                          <AlertCircle className="h-3 w-3" />
                          Mismatch
                        </span>
                      )}
                    </td>
                    <td className="py-3 px-4 text-slate-600">
                      {b.created_by?.full_name || 'System Admin'}
                    </td>
                    <td className="py-3 px-4 text-slate-500 text-[11px]">
                      {new Date(b.created_at).toLocaleString()}
                    </td>
                    <td className="py-3 px-4 text-slate-600 text-[11px] max-w-xs truncate">
                      {b.notes}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </Card>

      {/* Snapshot Creation Modal */}
      {showCreateModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-xs">
          <div className="w-full max-w-md rounded-2xl bg-white p-6 shadow-2xl">
            <div className="flex items-center gap-2 text-base font-bold text-slate-900">
              <HardDrive className="h-5 w-5 text-emerald-600" />
              <span>Create Safe Database Snapshot</span>
            </div>

            <p className="mt-2 text-xs text-slate-600 leading-relaxed">
              Creates a backup of the live database and records its SHA-256 checksum. The application stays available while it runs.
            </p>

            <div className="mt-4 space-y-3">
              <div>
                <label className="text-xs font-bold text-slate-700 block mb-1">
                  Snapshot Note / Justification (Optional)
                </label>
                <textarea
                  rows={3}
                  placeholder="e.g., Pre-import snapshot prior to Semester 6 student roster batch ingestion."
                  value={note}
                  onChange={(e) => setNote(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 p-2 text-xs text-slate-900 focus:border-emerald-500 focus:outline-none"
                />
              </div>
            </div>

            <div className="mt-6 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowCreateModal(false)}
                disabled={creating}
                className="rounded-lg border border-slate-300 px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleCreateSnapshot}
                disabled={creating}
                className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-4 py-2 text-xs font-bold text-white hover:bg-emerald-700 disabled:opacity-50"
              >
                {creating ? 'Creating Snapshot...' : 'Generate Snapshot'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
