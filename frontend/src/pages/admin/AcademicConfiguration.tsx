import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  AlertCircle,
  Calendar,
  RefreshCw,
  Scale,
  Palette,
} from 'lucide-react';
import { Card, PageHeader } from '../../components/ui';
import { operationsApi } from '../../lib/api';

export default function AcademicConfiguration() {
  const [loading, setLoading] = useState(true);
  const [config, setConfig] = useState<any | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<'DEPARTMENTS' | 'YEARS' | 'POLICIES'>('DEPARTMENTS');

  const fetchConfig = async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await operationsApi.getAcademicConfig();
      if (res.ok && res.data?.data) {
        setConfig(res.data.data);
      } else {
        setError(res.error?.message || 'Failed to load academic configuration.');
      }
    } catch {
      setError('Network communication failed while fetching academic structure.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchConfig();
  }, []);

  return (
    <div className="space-y-6">
      <PageHeader
        title="Academic Configuration & Statutory Policies"
        subtitle="Institutional curriculum framework, active academic calendar terms, departmental divisions, and statutory attendance rule configurations for Government College of Engineering, Kolhapur."
        actions={
          <div className="flex items-center gap-2">
            <Link
              to="/admin/settings"
              className="inline-flex items-center gap-1.5 rounded-lg bg-navy px-3 py-2 text-xs font-semibold text-white shadow-xs hover:opacity-90"
            >
              <Palette className="h-3.5 w-3.5" />
              Configure Branding & Term
            </Link>
            <button
              type="button"
              onClick={fetchConfig}
              disabled={loading}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700 shadow-xs hover:bg-slate-50 disabled:opacity-50"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
              Refresh
            </button>
          </div>
        }
      />

      {error && (
        <div className="rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-800">
          <div className="flex items-center gap-2 font-bold">
            <AlertCircle className="h-4 w-4 text-red-600 shrink-0" />
            Configuration Query Error
          </div>
          <p className="mt-1 text-red-700">{error}</p>
        </div>
      )}

      {/* Statutory Invariants Highlight Banner */}
      <Card className="border-blue-200 bg-blue-50/50 p-4 shadow-xs">
        <div className="flex items-start gap-3">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-blue-600 text-white shadow-xs">
            <Scale className="h-5 w-5" />
          </div>
          <div className="text-xs">
            <div className="flex items-center gap-2 font-bold text-sm text-blue-950">
              Statutory 75.0% Attendance Requirement (RULE-ATT-001)
              <span className="rounded bg-blue-200/80 px-2 py-0.5 text-[10px] font-bold text-blue-800">
                Mandatory
              </span>
            </div>
            <p className="mt-1 text-blue-900 leading-relaxed">
              In accordance with Maharashtra State Directorate of Technical Education (DTE) regulations, students strictly below <strong>75.0%</strong> attendance in any enrolled course are automatically flagged on deficiency lists and prohibited from term-end examination hall tickets without sanctioned Dean/Principal condonation.
            </p>
          </div>
        </div>
      </Card>

      {/* Tabs */}
      <div className="flex border-b border-slate-200 gap-2">
        <button
          type="button"
          onClick={() => setActiveTab('DEPARTMENTS')}
          className={`pb-3 px-3 text-xs font-bold transition-colors ${
            activeTab === 'DEPARTMENTS'
              ? 'border-b-2 border-blue-600 text-blue-600'
              : 'text-slate-500 hover:text-slate-900'
          }`}
        >
          Departments & Divisions ({config?.departments?.length ?? 0})
        </button>
        <button
          type="button"
          onClick={() => setActiveTab('YEARS')}
          className={`pb-3 px-3 text-xs font-bold transition-colors ${
            activeTab === 'YEARS'
              ? 'border-b-2 border-blue-600 text-blue-600'
              : 'text-slate-500 hover:text-slate-900'
          }`}
        >
          Academic Years & Terms ({config?.academic_years?.length ?? 0})
        </button>
        <button
          type="button"
          onClick={() => setActiveTab('POLICIES')}
          className={`pb-3 px-3 text-xs font-bold transition-colors ${
            activeTab === 'POLICIES'
              ? 'border-b-2 border-blue-600 text-blue-600'
              : 'text-slate-500 hover:text-slate-900'
          }`}
        >
          Enforced Statutory Invariants
        </button>
      </div>

      {activeTab === 'DEPARTMENTS' && (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {config?.departments?.map((dept: any) => (
            <Card key={dept.id} className="p-4 border border-slate-200 hover:border-blue-300 transition-colors">
              <div className="flex items-center justify-between">
                <span className="rounded bg-blue-100 px-2 py-0.5 text-xs font-bold font-mono text-blue-800">
                  {dept.code}
                </span>
                <span className="text-[10px] text-emerald-600 font-semibold bg-emerald-50 px-2 py-0.5 rounded-full ring-1 ring-emerald-200">
                  Active
                </span>
              </div>
              <h3 className="mt-2 text-sm font-bold text-slate-900">{dept.name}</h3>
              <p className="mt-1 text-xs text-slate-500 leading-relaxed">
                {dept.description || 'Degree granting engineering discipline.'}
              </p>

              <div className="mt-4 pt-3 border-t border-slate-100 flex items-center justify-between text-xs text-slate-500">
                <span>Associated Divisions:</span>
                <span className="font-semibold text-slate-800">
                  {config?.divisions?.filter((d: any) => d.department === dept.id).length || 'Configured'}
                </span>
              </div>
            </Card>
          ))}
        </div>
      )}

      {activeTab === 'YEARS' && (
        <div className="space-y-4">
          <Card className="divide-y divide-slate-100 overflow-hidden">
            {config?.academic_years?.map((ay: any) => (
              <div key={ay.id} className="p-4 flex items-center justify-between hover:bg-slate-50">
                <div className="flex items-center gap-3">
                  <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-slate-100 text-slate-700 font-bold">
                    <Calendar className="h-5 w-5" />
                  </div>
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="font-bold text-sm text-slate-900">{ay.name}</span>
                      {ay.is_current && (
                        <span className="rounded-full bg-emerald-100 px-2 py-0.5 text-[10px] font-bold text-emerald-800 ring-1 ring-emerald-300">
                          Current Active Session
                        </span>
                      )}
                    </div>
                    <div className="mt-0.5 text-xs text-slate-500">
                      Duration: {ay.start_date} to {ay.end_date}
                    </div>
                  </div>
                </div>

                <div className="text-right text-xs text-slate-500">
                  <span className="font-semibold text-slate-800">
                    {config?.semesters?.filter((s: any) => s.academic_year === ay.id).length || 2} Semesters
                  </span>
                </div>
              </div>
            ))}
          </Card>
        </div>
      )}

      {activeTab === 'POLICIES' && (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <Card className="p-4 border-l-4 border-blue-600">
            <div className="font-bold text-xs uppercase tracking-wider text-blue-600 mb-1 font-mono">
              RULE-ATT-001 • Statutory Threshold
            </div>
            <h4 className="text-sm font-bold text-slate-900">75% Statutory Attendance Line</h4>
            <p className="mt-1 text-xs text-slate-600 leading-relaxed">
              Flags any student with calculated attendance strictly below 75.0% as deficient. Students with zero conducted sessions default to compliant.
            </p>
          </Card>

          <Card className="p-4 border-l-4 border-emerald-600">
            <div className="font-bold text-xs uppercase tracking-wider text-emerald-600 mb-1 font-mono">
              RULE-CORR-001 • Correction Window
            </div>
            <h4 className="text-sm font-bold text-slate-900">24-Hour Faculty Self-Correction</h4>
            <p className="mt-1 text-xs text-slate-600 leading-relaxed">
              Faculty can independently correct lecture attendance marks within 24 hours of session conduction. Older corrections require formal HOD review and approval.
            </p>
          </Card>

          <Card className="p-4 border-l-4 border-purple-600">
            <div className="font-bold text-xs uppercase tracking-wider text-purple-600 mb-1 font-mono">
              RULE-SYNC-001 • Offline Idempotency
            </div>
            <h4 className="text-sm font-bold text-slate-900">UUID Idempotency Protection</h4>
            <p className="mt-1 text-xs text-slate-600 leading-relaxed">
              Every offline attendance batch generated by the Progressive Web App carries a client UUID idempotency key to prevent double-marking during intermittent Wi-Fi re-connections.
            </p>
          </Card>

          <Card className="p-4 border-l-4 border-amber-600">
            <div className="font-bold text-xs uppercase tracking-wider text-amber-600 mb-1 font-mono">
              RULE-ATT-002 • Transfer Continuity
            </div>
            <h4 className="text-sm font-bold text-slate-900">Division Transfer Mark Continuity</h4>
            <p className="mt-1 text-xs text-slate-600 leading-relaxed">
              When a student transfers between divisions within an academic year, historical marks from prior division intervals are preserved via union queries for complete term calculation.
            </p>
          </Card>
        </div>
      )}
    </div>
  );
}
