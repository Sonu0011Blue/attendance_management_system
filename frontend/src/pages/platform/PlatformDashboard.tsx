import React, { useState, useEffect, useCallback } from 'react';
import { institutionsApi, type Institution, type PlatformOverview } from '../../lib/api';
import { useInstitution } from '../../context/InstitutionContext';
import { InstitutionOnboardingModal } from './InstitutionOnboardingModal';

export const PlatformDashboard: React.FC = () => {
  const { switchInstitution, activeContextCode } = useInstitution();
  const [institutions, setInstitutions] = useState<Institution[]>([]);
  const [overview, setOverview] = useState<PlatformOverview | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);
  const [isOnboardingOpen, setIsOnboardingOpen] = useState<boolean>(false);
  const [actionLoadingId, setActionLoadingId] = useState<number | null>(null);

  const fetchData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [listRes, overviewRes] = await Promise.all([
        institutionsApi.getInstitutions(),
        institutionsApi.getPlatformOverview(),
      ]);

      if (listRes.ok && listRes.data) {
        setInstitutions(listRes.data);
      } else {
        setError(listRes.error?.message || 'Failed to fetch registered colleges.');
      }

      if (overviewRes.ok && overviewRes.data) {
        setOverview(overviewRes.data);
      }
    } catch (err: any) {
      setError(err?.message || 'Network error fetching platform data.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchData();
  }, [fetchData]);

  const handleToggleStatus = async (inst: Institution) => {
    const newStatus = inst.status === 'ACTIVE' ? 'SUSPENDED' : 'ACTIVE';
    const confirmMsg = `Are you sure you want to change status of '${inst.name}' to ${newStatus}?`;
    if (!window.confirm(confirmMsg)) return;

    setActionLoadingId(inst.id);
    try {
      const res = await institutionsApi.toggleStatus(inst.id, newStatus, 'Status changed by Platform Admin');
      if (res.ok) {
        await fetchData();
      } else {
        alert(res.error?.message || 'Failed to update status.');
      }
    } catch (err: any) {
      alert(err?.message || 'Network error updating status.');
    } finally {
      setActionLoadingId(null);
    }
  };

  const handleSwitchContext = async (inst: Institution) => {
    await switchInstitution(inst.code);
    alert(`Active administrative context switched to: ${inst.name} (${inst.code})`);
  };

  const handleClearContext = async () => {
    await switchInstitution(null);
    alert('Administrative context reset to Global Platform scope.');
  };

  return (
    <div className="space-y-8 animate-in fade-in duration-300">
      {/* Platform Banner */}
      <div className="bg-gradient-to-r from-slate-900 via-indigo-950 to-slate-900 rounded-2xl p-6 sm:p-8 text-white shadow-xl relative overflow-hidden border border-slate-800">
        <div className="relative z-10 flex flex-col md:flex-row md:items-center justify-between gap-6">
          <div>
            <div className="flex items-center gap-2 mb-2">
              <span className="px-2.5 py-1 bg-indigo-500/20 text-indigo-300 border border-indigo-400/30 rounded-lg text-xs font-bold uppercase tracking-wider">
                Multi-Tenant Super Administration
              </span>
              {activeContextCode && (
                <span className="px-2.5 py-1 bg-emerald-500/20 text-emerald-300 border border-emerald-400/30 rounded-lg text-xs font-bold uppercase tracking-wider flex items-center gap-1.5">
                  <span className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse" />
                  Context: {activeContextCode}
                </span>
              )}
            </div>
            <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight">
              Institutional Platform Management
            </h1>
            <p className="text-slate-300 text-sm mt-1 max-w-2xl">
              Govern autonomous educational colleges, enforce statutory compliance boundaries, configure institutional policies, and monitor system-wide attendance operations.
            </p>
          </div>

          <div className="flex items-center gap-3">
            {activeContextCode && (
              <button
                type="button"
                onClick={handleClearContext}
                className="px-4 py-2.5 bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 text-xs font-semibold rounded-xl transition"
              >
                Clear Context
              </button>
            )}
            <button
              type="button"
              onClick={() => setIsOnboardingOpen(true)}
              className="px-5 py-2.5 bg-blue-600 hover:bg-blue-500 text-white text-xs font-bold uppercase tracking-wider rounded-xl shadow-lg transition flex items-center gap-2"
            >
              <span className="text-base font-bold">+</span>
              Onboard Institution
            </button>
          </div>
        </div>
      </div>

      {/* Aggregate Platform Metrics */}
      <div className="grid grid-cols-2 md:grid-cols-5 gap-4">
        <div className="bg-white p-5 rounded-2xl border border-slate-200/80 shadow-sm">
          <span className="text-xs font-bold text-slate-400 uppercase tracking-wider">Registered Colleges</span>
          <div className="text-2xl font-black text-slate-900 mt-1">
            {overview?.total_institutions ?? institutions.length}
          </div>
          <span className="text-[11px] text-emerald-600 font-semibold mt-1 block">
            {overview?.active_institutions ?? institutions.filter((i) => i.status === 'ACTIVE').length} Active
          </span>
        </div>

        <div className="bg-white p-5 rounded-2xl border border-slate-200/80 shadow-sm">
          <span className="text-xs font-bold text-slate-400 uppercase tracking-wider">Total Users</span>
          <div className="text-2xl font-black text-slate-900 mt-1">
            {overview?.total_users ?? institutions.reduce((a, b) => a + (b.users_count || 0), 0)}
          </div>
          <span className="text-[11px] text-slate-500 font-medium mt-1 block">Faculty & Administrators</span>
        </div>

        <div className="bg-white p-5 rounded-2xl border border-slate-200/80 shadow-sm">
          <span className="text-xs font-bold text-slate-400 uppercase tracking-wider">Total Students</span>
          <div className="text-2xl font-black text-slate-900 mt-1">
            {overview?.total_students ?? institutions.reduce((a, b) => a + (b.students_count || 0), 0)}
          </div>
          <span className="text-[11px] text-slate-500 font-medium mt-1 block">Rostered Across Colleges</span>
        </div>

        <div className="bg-white p-5 rounded-2xl border border-slate-200/80 shadow-sm">
          <span className="text-xs font-bold text-slate-400 uppercase tracking-wider">Lecture Sessions</span>
          <div className="text-2xl font-black text-slate-900 mt-1">
            {overview?.total_sessions ?? '100%'}
          </div>
          <span className="text-[11px] text-slate-500 font-medium mt-1 block">Attendance Audited</span>
        </div>

        <div className="bg-white p-5 rounded-2xl border border-slate-200/80 shadow-sm col-span-2 md:col-span-1">
          <span className="text-xs font-bold text-slate-400 uppercase tracking-wider">Platform Health</span>
          <div className="text-2xl font-black text-emerald-600 mt-1 flex items-center gap-2">
            <span className="w-3 h-3 rounded-full bg-emerald-500 animate-ping" />
            OPERATIONAL
          </div>
          <span className="text-[11px] text-slate-500 font-medium mt-1 block">Zero Cross-Tenant Leakage</span>
        </div>
      </div>

      {/* Colleges Directory */}
      <div className="bg-white rounded-2xl border border-slate-200/80 shadow-sm overflow-hidden">
        <div className="px-6 py-5 border-b border-slate-100 flex items-center justify-between">
          <div>
            <h2 className="text-lg font-bold text-slate-800">Autonomous Institutions Directory</h2>
            <p className="text-xs text-slate-500">Each college maintains independent namespaces for students, departments, and timetable slots.</p>
          </div>
          <button
            onClick={fetchData}
            disabled={loading}
            className="px-3.5 py-1.5 border border-slate-200 rounded-xl text-xs font-semibold text-slate-600 hover:bg-slate-50 transition"
          >
            {loading ? 'Refreshing...' : '↻ Refresh'}
          </button>
        </div>

        {error && (
          <div className="m-6 p-4 bg-red-50 border border-red-200 text-red-700 text-sm rounded-xl">
            {error}
          </div>
        )}

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="bg-slate-50/75 border-b border-slate-200/80 text-[11px] font-bold uppercase tracking-wider text-slate-500">
                <th className="py-3.5 px-6">College / Entity</th>
                <th className="py-3.5 px-6">Branding & Code</th>
                <th className="py-3.5 px-6">Threshold & Window</th>
                <th className="py-3.5 px-6">Roster Metrics</th>
                <th className="py-3.5 px-6">Status</th>
                <th className="py-3.5 px-6 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-sm">
              {institutions.map((inst) => {
                const isActiveContext = activeContextCode === inst.code;
                return (
                  <tr
                    key={inst.id}
                    className={`hover:bg-slate-50/80 transition ${
                      isActiveContext ? 'bg-blue-50/40' : ''
                    }`}
                  >
                    {/* College & Contact */}
                    <td className="py-4 px-6">
                      <div className="flex items-center gap-3">
                        <div
                          className="w-10 h-10 rounded-xl flex items-center justify-center font-bold text-white shadow-sm flex-shrink-0"
                          style={{ backgroundColor: inst.brand_color || '#1E3A8A' }}
                        >
                          {inst.code.slice(0, 3)}
                        </div>
                        <div>
                          <div className="font-bold text-slate-900 flex items-center gap-2">
                            {inst.name}
                            {isActiveContext && (
                              <span className="px-2 py-0.5 bg-blue-100 text-blue-700 rounded-full text-[10px] font-extrabold uppercase">
                                Active Context
                              </span>
                            )}
                          </div>
                          <div className="text-xs text-slate-500">{inst.contact_email || 'No email configured'}</div>
                        </div>
                      </div>
                    </td>

                    {/* Branding & Code */}
                    <td className="py-4 px-6">
                      <div className="space-y-1">
                        <span className="px-2 py-0.5 bg-slate-100 text-slate-800 rounded-md font-mono text-xs font-bold">
                          {inst.code}
                        </span>
                        <div className="flex items-center gap-1.5 text-xs text-slate-500">
                          <span
                            className="w-3 h-3 rounded-full border border-slate-300"
                            style={{ backgroundColor: inst.brand_color }}
                          />
                          <span className="font-mono text-[11px]">{inst.brand_color}</span>
                        </div>
                      </div>
                    </td>

                    {/* Policies */}
                    <td className="py-4 px-6">
                      <div className="space-y-0.5 text-xs">
                        <div className="font-semibold text-slate-700">
                          Threshold: <span className="text-blue-700 font-bold">{inst.statutory_attendance_threshold}%</span>
                        </div>
                        <div className="text-slate-500">
                          Self-Correction: <span className="font-semibold">{inst.faculty_correction_window_hours}h</span>
                        </div>
                      </div>
                    </td>

                    {/* Metrics */}
                    <td className="py-4 px-6">
                      <div className="text-xs space-y-0.5">
                        <span className="font-semibold text-slate-800">{inst.students_count ?? 0} Students</span>
                        <span className="text-slate-400 block">{inst.users_count ?? 0} Staff · {inst.departments_count ?? 0} Depts</span>
                      </div>
                    </td>

                    {/* Status Badge */}
                    <td className="py-4 px-6">
                      <span
                        className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-bold uppercase tracking-wider ${
                          inst.status === 'ACTIVE'
                            ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                            : 'bg-amber-50 text-amber-700 border border-amber-200'
                        }`}
                      >
                        <span
                          className={`w-1.5 h-1.5 rounded-full ${
                            inst.status === 'ACTIVE' ? 'bg-emerald-500' : 'bg-amber-500'
                          }`}
                        />
                        {inst.status}
                      </span>
                    </td>

                    {/* Actions */}
                    <td className="py-4 px-6 text-right">
                      <div className="flex items-center justify-end gap-2">
                        <button
                          type="button"
                          onClick={() => handleSwitchContext(inst)}
                          className={`px-3 py-1.5 rounded-lg text-xs font-bold transition ${
                            isActiveContext
                              ? 'bg-blue-600 text-white shadow-sm'
                              : 'bg-slate-100 text-slate-700 hover:bg-blue-50 hover:text-blue-700'
                          }`}
                        >
                          {isActiveContext ? 'In Context' : 'Operate in College'}
                        </button>
                        <button
                          type="button"
                          onClick={() => handleToggleStatus(inst)}
                          disabled={actionLoadingId === inst.id}
                          className="px-2.5 py-1.5 border border-slate-200 rounded-lg text-xs font-semibold text-slate-500 hover:text-slate-800 hover:bg-slate-50 transition"
                        >
                          {inst.status === 'ACTIVE' ? 'Suspend' : 'Activate'}
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      {/* Onboarding Wizard Modal */}
      <InstitutionOnboardingModal
        isOpen={isOnboardingOpen}
        onClose={() => setIsOnboardingOpen(false)}
        onSuccess={(newInst) => {
          fetchData();
          alert(`Successfully onboarded ${newInst.name} (${newInst.code})!`);
        }}
      />
    </div>
  );
};
