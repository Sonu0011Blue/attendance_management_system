import { useEffect, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  CheckCircle2,
  RefreshCw,
  ShieldCheck,
} from 'lucide-react';
import { Card, PageHeader } from '../../components/ui';
import { operationsApi, type DataQualityReport, type DataQualityAnomaly } from '../../lib/api';

export default function DataQualityDiagnostics() {
  const [loading, setLoading] = useState(true);
  const [report, setReport] = useState<DataQualityReport | null>(null);
  const [selectedAnomaly, setSelectedAnomaly] = useState<DataQualityAnomaly | null>(null);
  const [error, setError] = useState<string | null>(null);

  const runScan = async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await operationsApi.getDataQuality();
      if (res.ok && res.data?.data) {
        setReport(res.data.data);
      } else {
        setError(res.error?.message || 'Database diagnostic scan failed.');
      }
    } catch {
      setError('Network communication failed during diagnostic audit.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    runScan();
  }, []);

  const summary = report?.summary;
  const anomalies = report?.anomalies || [];

  return (
    <div className="space-y-6 max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-6">
      <PageHeader
        title="Database Integrity & Data Quality Diagnostics"
        subtitle="Non-destructive statutory compliance scanner for GCOEK. Audits relational integrity, un-enrolled active student intervals, duplicate identifiers, and timetable collisions."
        actions={
          <button
            type="button"
            onClick={runScan}
            disabled={loading}
            className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-4 py-2 text-xs font-semibold text-white shadow-xs hover:bg-blue-700 disabled:opacity-50"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
            Run Diagnostic Scan
          </button>
        }
      />

      {error && (
        <div className="rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-800">
          <div className="flex items-center gap-2 font-bold">
            <AlertCircle className="h-4 w-4 text-red-600 shrink-0" />
            Diagnostic Scan Error
          </div>
          <p className="mt-1 text-red-700">{error}</p>
        </div>
      )}

      {/* Overall Health Status Card */}
      <Card
        className={`p-5 text-white shadow-md ${
          report?.status === 'HEALTHY'
            ? 'bg-gradient-to-r from-emerald-800 to-teal-950 border-emerald-700'
            : report?.status === 'CRITICAL'
            ? 'bg-gradient-to-r from-red-900 to-rose-950 border-red-700'
            : 'bg-gradient-to-r from-amber-800 to-orange-950 border-amber-700'
        }`}
      >
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex items-start gap-3.5">
            <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-white/10 ring-1 ring-white/20">
              {report?.status === 'HEALTHY' ? (
                <ShieldCheck className="h-7 w-7 text-emerald-300" />
              ) : report?.status === 'CRITICAL' ? (
                <AlertCircle className="h-7 w-7 text-red-300" />
              ) : (
                <AlertTriangle className="h-7 w-7 text-amber-300" />
              )}
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h2 className="text-lg font-bold text-white">
                  Database Ledger Status: {report?.status || 'SCANNING'}
                </h2>
                <span className="rounded-full bg-white/20 px-2.5 py-0.5 text-xs font-semibold text-white">
                  {anomalies.length} Findings Detected
                </span>
              </div>
              <p className="mt-1 text-xs text-white/80 max-w-2xl leading-relaxed">
                {report?.status === 'HEALTHY'
                  ? 'All relational foreign keys, student division intervals, and room timetables are compliant with GCOEK statutory guidelines.'
                  : report?.status === 'CRITICAL'
                  ? 'Critical integrity discrepancies detected. Primary identifiers or timetable clashes require administrative attention.'
                  : 'Operational warnings identified. Review affected entities below to maintain clean statutory reporting.'}
              </p>
            </div>
          </div>

          <div className="shrink-0 text-right text-xs text-white/70">
            <div>Last Scan:</div>
            <div className="font-semibold text-white">
              {report?.generated_at ? new Date(report.generated_at).toLocaleTimeString() : 'Just now'}
            </div>
          </div>
        </div>
      </Card>

      {/* Entity Summary Grid */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
        <Card className="p-3">
          <div className="text-[11px] font-semibold uppercase text-slate-400">Total Users</div>
          <div className="mt-1 text-xl font-bold text-slate-900">{summary?.total_users ?? 0}</div>
          <div className="text-[10px] text-slate-500 mt-0.5">Staff Accounts</div>
        </Card>
        <Card className="p-3">
          <div className="text-[11px] font-semibold uppercase text-slate-400">Students Active</div>
          <div className="mt-1 text-xl font-bold text-emerald-600">{summary?.students_active ?? 0}</div>
          <div className="text-[10px] text-slate-500 mt-0.5">/ {summary?.students_total ?? 0} total</div>
        </Card>
        <Card className="p-3">
          <div className="text-[11px] font-semibold uppercase text-slate-400">Departments</div>
          <div className="mt-1 text-xl font-bold text-slate-900">{summary?.departments_count ?? 0}</div>
          <div className="text-[10px] text-slate-500 mt-0.5">{summary?.divisions_count ?? 0} Divisions</div>
        </Card>
        <Card className="p-3">
          <div className="text-[11px] font-semibold uppercase text-slate-400">Curriculum</div>
          <div className="mt-1 text-xl font-bold text-slate-900">{summary?.subjects_count ?? 0}</div>
          <div className="text-[10px] text-slate-500 mt-0.5">Subjects</div>
        </Card>
        <Card className="p-3">
          <div className="text-[11px] font-semibold uppercase text-slate-400">Timetable Slots</div>
          <div className="mt-1 text-xl font-bold text-slate-900">{summary?.timetable_slots ?? 0}</div>
          <div className="text-[10px] text-slate-500 mt-0.5">{summary?.physical_rooms ?? 0} Rooms</div>
        </Card>
        <Card className="p-3">
          <div className="text-[11px] font-semibold uppercase text-slate-400">Attendance Marks</div>
          <div className="mt-1 text-xl font-bold text-indigo-600">
            {summary?.attendance_records_total ?? 0}
          </div>
          <div className="text-[10px] text-slate-500 mt-0.5">
            {summary?.sessions_conducted ?? 0} Conducted
          </div>
        </Card>
      </div>

      {/* Anomalies List */}
      <div className="space-y-3">
        <h2 className="text-sm font-bold uppercase tracking-wider text-slate-500">
          Detected Diagnostic Findings & Relational Anomalies
        </h2>

        {anomalies.length === 0 ? (
          <Card className="p-8 text-center text-slate-500 border border-emerald-200 bg-emerald-50/20">
            <CheckCircle2 className="mx-auto h-10 w-10 text-emerald-600 mb-2" />
            <h3 className="font-bold text-sm text-slate-900">Zero Anomalies Detected</h3>
            <p className="mt-1 text-xs text-slate-600">
              The institutional database is clean. All active students have division intervals, rooms have no schedule collisions, and conducted sessions have complete attendance rosters.
            </p>
          </Card>
        ) : (
          <div className="space-y-3">
            {anomalies.map((an, i) => (
              <Card
                key={i}
                className={`p-4 border transition-all ${
                  an.severity === 'CRITICAL'
                    ? 'border-red-300 bg-red-50/30'
                    : an.severity === 'HIGH'
                    ? 'border-amber-300 bg-amber-50/30'
                    : 'border-blue-200 bg-blue-50/20'
                }`}
              >
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div className="flex items-start gap-3">
                    <div
                      className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-lg ${
                        an.severity === 'CRITICAL'
                          ? 'bg-red-100 text-red-700'
                          : an.severity === 'HIGH'
                          ? 'bg-amber-100 text-amber-700'
                          : 'bg-blue-100 text-blue-700'
                      }`}
                    >
                      {an.severity === 'CRITICAL' ? (
                        <AlertCircle className="h-5 w-5" />
                      ) : (
                        <AlertTriangle className="h-5 w-5" />
                      )}
                    </div>
                    <div>
                      <div className="flex items-center gap-2">
                        <span className="font-bold text-sm text-slate-900">{an.title}</span>
                        <span
                          className={`rounded px-1.5 py-0.5 text-[10px] font-extrabold uppercase ${
                            an.severity === 'CRITICAL'
                              ? 'bg-red-600 text-white'
                              : an.severity === 'HIGH'
                              ? 'bg-amber-600 text-white'
                              : 'bg-blue-600 text-white'
                          }`}
                        >
                          {an.severity}
                        </span>
                        <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-mono text-slate-600">
                          {an.code}
                        </span>
                      </div>
                      <p className="mt-1 text-xs text-slate-600 leading-relaxed max-w-3xl">
                        {an.description}
                      </p>
                    </div>
                  </div>

                  <div className="flex shrink-0 items-center gap-2">
                    {an.sample && an.sample.length > 0 && (
                      <button
                        type="button"
                        onClick={() => setSelectedAnomaly(an)}
                        className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 shadow-2xs"
                      >
                        Inspect Sample Records ({an.affected_count})
                      </button>
                    )}
                  </div>
                </div>
              </Card>
            ))}
          </div>
        )}
      </div>

      {/* Sample Records Modal */}
      {selectedAnomaly && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-xs">
          <div className="w-full max-w-xl rounded-2xl bg-white p-6 shadow-2xl">
            <div className="flex items-center justify-between pb-3 border-b border-slate-100">
              <div className="flex items-center gap-2">
                <AlertCircle className="h-5 w-5 text-amber-600" />
                <h3 className="font-bold text-sm text-slate-900">
                  Anomaly Sample: {selectedAnomaly.title}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setSelectedAnomaly(null)}
                className="text-slate-400 hover:text-slate-600 text-sm font-bold"
              >
                ✕
              </button>
            </div>

            <div className="py-4 space-y-3">
              <p className="text-xs text-slate-600">{selectedAnomaly.description}</p>
              <div className="rounded-xl border border-slate-200 bg-slate-50 p-3 max-h-60 overflow-y-auto">
                <pre className="text-[11px] font-mono text-slate-800 whitespace-pre-wrap">
                  {JSON.stringify(selectedAnomaly.sample, null, 2)}
                </pre>
              </div>
            </div>

            <div className="pt-3 border-t border-slate-100 flex justify-end">
              <button
                type="button"
                onClick={() => setSelectedAnomaly(null)}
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
