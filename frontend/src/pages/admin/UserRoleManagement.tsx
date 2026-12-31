import { useEffect, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  KeyRound,
  RefreshCw,
  Search,
  Shield,
  ShieldAlert,
  Users,
} from 'lucide-react';
import { Card, PageHeader } from '../../components/ui';
import { operationsApi, type UserManagementItem, getCurrentUser } from '../../lib/api';

const ROLES = [
  { value: 'FACULTY', label: 'Faculty (Teacher)' },
  { value: 'HOD', label: 'Head of Department' },
  { value: 'ADMIN', label: 'System Administrator' },
  { value: 'PRINCIPAL', label: 'Principal (Executive)' },
  { value: 'INSTITUTE_OFFICE', label: 'Institute Office' },
];

export default function UserRoleManagement() {
  const currentUser = getCurrentUser();

  const [loading, setLoading] = useState(true);
  const [users, setUsers] = useState<UserManagementItem[]>([]);
  const [search, setSearch] = useState('');
  const [roleFilter, setRoleFilter] = useState('ALL');
  const [statusFilter, setStatusFilter] = useState('ALL');
  const [error, setError] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  // Modals state
  const [roleModalUser, setRoleModalUser] = useState<UserManagementItem | null>(null);
  const [newRole, setNewRole] = useState<string>('FACULTY');
  const [roleReason, setRoleReason] = useState<string>('');
  const [updatingRole, setUpdatingRole] = useState(false);

  const [statusModalUser, setStatusModalUser] = useState<UserManagementItem | null>(null);
  const [statusReason, setStatusReason] = useState<string>('');
  const [updatingStatus, setUpdatingStatus] = useState(false);

  const fetchUsers = async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await operationsApi.getUsers();
      if (res.ok && res.data) {
        setUsers(res.data.results || []);
      } else {
        setError(res.error?.message || 'Failed to load staff user ledger.');
      }
    } catch {
      setError('Network communication failed while fetching user records.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchUsers();
  }, []);

  const handleUpdateRole = async () => {
    if (!roleModalUser) return;
    if (!roleReason.trim()) {
      setError('A mandatory justification reason is required for institutional role alterations.');
      return;
    }

    setUpdatingRole(true);
    setError(null);

    try {
      const res = await operationsApi.updateUserRole(roleModalUser.id, newRole, roleReason);
      if (res.ok && res.data?.success) {
        setRoleModalUser(null);
        setRoleReason('');
        setSuccessMsg(res.data.message || 'User role updated successfully.');
        fetchUsers();
      } else {
        setError(res.error?.message || 'Failed to update user role.');
      }
    } catch {
      setError('Network communication failed during role assignment.');
    } finally {
      setUpdatingRole(false);
    }
  };

  const handleToggleStatus = async () => {
    if (!statusModalUser) return;
    if (!statusReason.trim()) {
      setError('A mandatory justification reason is required for account status alterations.');
      return;
    }

    setUpdatingStatus(true);
    setError(null);

    try {
      const nextStatus = !statusModalUser.is_active;
      const res = await operationsApi.updateUserStatus(statusModalUser.id, nextStatus, statusReason);
      if (res.ok && res.data?.success) {
        setStatusModalUser(null);
        setStatusReason('');
        setSuccessMsg(res.data.message || 'User status updated successfully.');
        fetchUsers();
      } else {
        setError(res.error?.message || 'Failed to change user status.');
      }
    } catch {
      setError('Network communication failed during status update.');
    } finally {
      setUpdatingStatus(false);
    }
  };

  const filteredUsers = users.filter((u) => {
    if (roleFilter !== 'ALL' && u.role !== roleFilter) return false;
    if (statusFilter === 'ACTIVE' && !u.is_active) return false;
    if (statusFilter === 'INACTIVE' && u.is_active) return false;

    if (search) {
      const q = search.toLowerCase();
      const matchName = u.full_name.toLowerCase().includes(q);
      const matchEmail = u.email.toLowerCase().includes(q);
      if (!matchName && !matchEmail) return false;
    }
    return true;
  });

  return (
    <div className="space-y-6 max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-6">
      <PageHeader
        title="User & Role Administration"
        subtitle="Manage institutional access permissions across Faculty, Head of Department, System Administrator, Principal, and Institute Office. All privilege alterations are logged to the immutable compliance audit ledger."
        actions={
          <button
            type="button"
            onClick={fetchUsers}
            disabled={loading}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700 shadow-xs hover:bg-slate-50 disabled:opacity-50"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
            Refresh Accounts
          </button>
        }
      />

      {error && (
        <div className="rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-800">
          <div className="flex items-center gap-2 font-bold">
            <AlertCircle className="h-4 w-4 text-red-600 shrink-0" />
            Administration Error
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

      {/* Filter and Search Bar */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <select
            value={roleFilter}
            onChange={(e) => setRoleFilter(e.target.value)}
            className="h-9 rounded-lg border border-slate-300 bg-white px-2.5 text-xs font-semibold text-slate-700"
          >
            <option value="ALL">All Roles ({users.length})</option>
            {ROLES.map((r) => (
              <option key={r.value} value={r.value}>
                {r.label}
              </option>
            ))}
          </select>

          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className="h-9 rounded-lg border border-slate-300 bg-white px-2.5 text-xs font-semibold text-slate-700"
          >
            <option value="ALL">All Statuses</option>
            <option value="ACTIVE">Active Accounts</option>
            <option value="INACTIVE">Deactivated Accounts</option>
          </select>
        </div>

        <div className="relative">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
          <input
            type="text"
            placeholder="Search by full name or email..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="h-9 w-full sm:w-72 rounded-lg border border-slate-300 pl-8 pr-3 text-xs focus:border-blue-500 focus:outline-none"
          />
        </div>
      </div>

      {/* Users Table */}
      <Card className="overflow-hidden border border-slate-200">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs border-collapse">
            <thead className="bg-slate-50 border-b border-slate-200 text-slate-700 font-bold uppercase tracking-wider text-[11px]">
              <tr>
                <th className="py-3 px-4">User</th>
                <th className="py-3 px-4">Role</th>
                <th className="py-3 px-4">Department</th>
                <th className="py-3 px-4 text-center">MFA Security</th>
                <th className="py-3 px-4 text-center">Status</th>
                <th className="py-3 px-4">Last Login</th>
                <th className="py-3 px-4 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 bg-white">
              {loading ? (
                <tr>
                  <td colSpan={7} className="py-12 text-center text-slate-400">
                    <RefreshCw className="mx-auto h-6 w-6 animate-spin text-blue-500 mb-2" />
                    Loading staff directory...
                  </td>
                </tr>
              ) : filteredUsers.length === 0 ? (
                <tr>
                  <td colSpan={7} className="py-12 text-center text-slate-400">
                    <Users className="mx-auto h-8 w-8 text-slate-300 mb-2" />
                    No user accounts match the current filter.
                  </td>
                </tr>
              ) : (
                filteredUsers.map((u) => {
                  const isSelf = currentUser?.email === u.email;

                  return (
                    <tr key={u.id} className="hover:bg-slate-50/70 transition-colors">
                      <td className="py-3 px-4">
                        <div className="flex items-center gap-2">
                          <span className="font-semibold text-slate-900">{u.full_name}</span>
                          {isSelf && (
                            <span className="rounded bg-blue-100 px-1.5 py-0.2 text-[10px] font-bold text-blue-700">
                              You
                            </span>
                          )}
                        </div>
                        <div className="text-[11px] text-slate-500 font-mono">{u.email}</div>
                      </td>

                      <td className="py-3 px-4">
                        <span
                          className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-[11px] font-bold ${
                            u.role === 'ADMIN'
                              ? 'bg-purple-100 text-purple-800 ring-1 ring-purple-300'
                              : u.role === 'PRINCIPAL'
                              ? 'bg-amber-100 text-amber-800 ring-1 ring-amber-300'
                              : u.role === 'HOD'
                              ? 'bg-blue-100 text-blue-800 ring-1 ring-blue-300'
                              : u.role === 'INSTITUTE_OFFICE'
                              ? 'bg-teal-100 text-teal-800 ring-1 ring-teal-300'
                              : 'bg-slate-100 text-slate-700'
                          }`}
                        >
                          {u.role.replace(/_/g, ' ')}
                        </span>
                      </td>

                      <td className="py-3 px-4 text-slate-600">
                        {u.department?.name ? (
                          <span>
                            {u.department.name}{' '}
                            <span className="text-slate-400 font-mono text-[10px]">
                              ({u.department.code})
                            </span>
                          </span>
                        ) : (
                          <span className="text-slate-400 italic">Institutional Scope</span>
                        )}
                      </td>

                      <td className="py-3 px-4 text-center">
                        {u.mfa_enabled ? (
                          <span className="inline-flex items-center gap-1 rounded bg-emerald-50 px-2 py-0.5 text-[10px] font-bold text-emerald-700 ring-1 ring-emerald-200">
                            <KeyRound className="h-3 w-3" />
                            MFA Active
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 text-[10px] text-slate-400">
                            Email OTP Only
                          </span>
                        )}
                      </td>

                      <td className="py-3 px-4 text-center">
                        {u.is_active ? (
                          <span className="inline-flex items-center gap-1 rounded-full bg-emerald-100 px-2.5 py-0.5 text-[10px] font-bold text-emerald-800">
                            Active
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 rounded-full bg-red-100 px-2.5 py-0.5 text-[10px] font-bold text-red-800">
                            Deactivated
                          </span>
                        )}
                      </td>

                      <td className="py-3 px-4 text-slate-500 text-[11px]">
                        {u.last_login ? new Date(u.last_login).toLocaleDateString() : 'Never'}
                      </td>

                      <td className="py-3 px-4 text-right">
                        <div className="flex items-center justify-end gap-1.5">
                          <button
                            type="button"
                            onClick={() => {
                              setRoleModalUser(u);
                              setNewRole(u.role);
                              setRoleReason('');
                            }}
                            className="rounded border border-slate-200 bg-white px-2 py-1 text-xs font-semibold text-slate-700 hover:bg-slate-50 shadow-2xs"
                          >
                            Change Role
                          </button>

                          <button
                            type="button"
                            disabled={isSelf}
                            title={isSelf ? 'Cannot deactivate your own logged-in account' : ''}
                            onClick={() => {
                              setStatusModalUser(u);
                              setStatusReason('');
                            }}
                            className={`rounded px-2 py-1 text-xs font-semibold ${
                              u.is_active
                                ? 'border border-red-200 bg-red-50 text-red-700 hover:bg-red-100'
                                : 'border border-emerald-200 bg-emerald-50 text-emerald-700 hover:bg-emerald-100'
                            } disabled:opacity-40 disabled:cursor-not-allowed`}
                          >
                            {u.is_active ? 'Deactivate' : 'Activate'}
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </Card>

      {/* Role Change Modal */}
      {roleModalUser && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-xs">
          <div className="w-full max-w-md rounded-2xl bg-white p-6 shadow-2xl">
            <div className="flex items-center gap-2 text-base font-bold text-slate-900">
              <Shield className="h-5 w-5 text-blue-600" />
              <span>Modify Role: {roleModalUser.full_name}</span>
            </div>

            <p className="mt-1 text-xs text-slate-500">
              Target Account: <strong className="text-slate-800">{roleModalUser.email}</strong>
            </p>

            <div className="mt-4 space-y-3">
              <div>
                <label className="text-xs font-bold text-slate-700 block mb-1">
                  Assign New Institutional Role
                </label>
                <select
                  value={newRole}
                  onChange={(e) => setNewRole(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 p-2 text-xs font-semibold text-slate-900 focus:border-blue-500 focus:outline-none"
                >
                  {ROLES.map((r) => (
                    <option key={r.value} value={r.value}>
                      {r.label}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="text-xs font-bold text-slate-700 block mb-1">
                  Mandatory Audit Justification (Required)
                </label>
                <textarea
                  rows={3}
                  placeholder="e.g., Promoted to HOD CSE as per Office Order GCOEK/EST/2026/41."
                  value={roleReason}
                  onChange={(e) => setRoleReason(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 p-2 text-xs text-slate-900 focus:border-blue-500 focus:outline-none"
                />
              </div>
            </div>

            <div className="mt-6 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setRoleModalUser(null)}
                disabled={updatingRole}
                className="rounded-lg border border-slate-300 px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleUpdateRole}
                disabled={updatingRole || !roleReason.trim() || newRole === roleModalUser.role}
                className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-4 py-2 text-xs font-bold text-white hover:bg-blue-700 disabled:opacity-50"
              >
                {updatingRole ? 'Updating...' : 'Save Role Change'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Status Toggle Modal */}
      {statusModalUser && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-xs">
          <div className="w-full max-w-md rounded-2xl bg-white p-6 shadow-2xl">
            <div className="flex items-center gap-2 text-base font-bold text-slate-900">
              <ShieldAlert className="h-5 w-5 text-amber-600" />
              <span>
                {statusModalUser.is_active ? 'Deactivate Account' : 'Reactivate Account'}
              </span>
            </div>

            <p className="mt-2 text-xs text-slate-600 leading-relaxed">
              You are about to {statusModalUser.is_active ? 'deactivate' : 'reactivate'} the account for{' '}
              <strong>{statusModalUser.full_name}</strong> ({statusModalUser.email}).
            </p>

            <div className="mt-4 space-y-3">
              <div>
                <label className="text-xs font-bold text-slate-700 block mb-1">
                  Reason for Account State Alteration (Mandatory)
                </label>
                <textarea
                  rows={3}
                  placeholder="e.g., Staff on deputation / Retired / Temporary suspension pending review."
                  value={statusReason}
                  onChange={(e) => setStatusReason(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 p-2 text-xs text-slate-900 focus:border-blue-500 focus:outline-none"
                />
              </div>
            </div>

            <div className="mt-6 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setStatusModalUser(null)}
                disabled={updatingStatus}
                className="rounded-lg border border-slate-300 px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleToggleStatus}
                disabled={updatingStatus || !statusReason.trim()}
                className={`inline-flex items-center gap-1.5 rounded-lg px-4 py-2 text-xs font-bold text-white disabled:opacity-50 ${
                  statusModalUser.is_active
                    ? 'bg-red-600 hover:bg-red-700'
                    : 'bg-emerald-600 hover:bg-emerald-700'
                }`}
              >
                {updatingStatus
                  ? 'Updating...'
                  : statusModalUser.is_active
                  ? 'Confirm Deactivation'
                  : 'Confirm Activation'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
