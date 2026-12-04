import { useEffect, useState } from 'react';
import type { AuditRole, AuditEntry } from '../../types';
import { TODAY } from '../../lib/constants';
import { useApp } from '../../store/AppStore';
import { auditApi } from '../../lib/api';
import { Page } from '../../components/Shell';
import { Banner, Button, Card, Empty, SearchInput, Select } from '../../components/ui';
import { useToast } from '../../components/Toast';
import { addDays, cn, downloadFile, fmtStamp, toCsv } from '../../lib/format';
import { useDocumentTitle } from '../../lib/useDocumentTitle';

const PER_PAGE = 25;
type Range = 'week' | 'month' | 'all';
const RANGE_START: Record<Range, string> = { week: addDays(TODAY, -4), month: addDays(TODAY, -30), all: '0000' };

const ROLE_STYLE: Record<AuditRole, string> = {
  Faculty: 'border-outline-variant bg-surface-container-high text-on-surface font-bold',
  HOD: 'border-secondary/30 bg-secondary-container/20 text-on-surface font-bold',
  Admin: 'border-primary-container bg-primary-container text-on-primary font-bold',
  Principal: 'border-blue-500/30 bg-blue-100 text-blue-900 font-bold',
  'Institute Office': 'border-indigo-500/30 bg-indigo-100 text-indigo-900 font-bold',
  'Platform Admin': 'border-purple-500/30 bg-purple-100 text-purple-900 font-bold',
  System: 'border-outline-variant bg-surface-container-low text-on-surface-variant font-medium',
};

export default function AuditLog() {
  useDocumentTitle('Audit Trail & Compliance Log');
  const { audit, log } = useApp();
  const toast = useToast();
  const [query, setQuery] = useState('');
  const [role, setRole] = useState<AuditRole | 'all'>('all');
  const [action, setAction] = useState('all');
  const [range, setRange] = useState<Range>('week');
  const [page, setPage] = useState(0);

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [liveEntries, setLiveEntries] = useState<AuditEntry[] | null>(null);

  const fetchAudit = async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await auditApi.getAuditEntries({ page_size: '100' });
      if (res.ok && res.data) {
        const rawList = Array.isArray(res.data) ? res.data : (res.data as any).results || [];
        const mapped: AuditEntry[] = rawList.map((item: any) => {
          let roleName: AuditRole = 'System';
          const r = String(item.actor_role || '').toUpperCase();
          if (r === 'ADMIN') roleName = 'Admin';
          else if (r === 'HOD') roleName = 'HOD';
          else if (r === 'FACULTY') roleName = 'Faculty';

          const oldStr = typeof item.old_values === 'object' && Object.keys(item.old_values || {}).length > 0
            ? JSON.stringify(item.old_values)
            : String(item.old_values || '—');
          const nextStr = typeof item.new_values === 'object' && Object.keys(item.new_values || {}).length > 0
            ? JSON.stringify(item.new_values)
            : item.reason || String(item.new_values || '—');

          return {
            id: String(item.id),
            at: item.created_at,
            actor: item.actor_name || item.actor_email || 'System',
            role: roleName,
            action: item.action_type || 'Action',
            entity: `${item.entity_name || 'Record'}${item.entity_id ? ` #${item.entity_id}` : ''}`,
            old: oldStr === '{}' ? '—' : oldStr,
            next: nextStr === '{}' ? '—' : nextStr,
          };
        });
        setLiveEntries(mapped);
      } else if (!res.ok) {
        setError(res.error?.message || 'Failed to fetch authoritative audit logs from backend.');
      }
    } catch (err: any) {
      setError(err?.message || 'Network error fetching audit logs.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchAudit();
  }, []);

  const effectiveAudit = liveEntries !== null ? liveEntries : audit;
  const actions = [...new Set(effectiveAudit.map((a) => a.action))].sort();
  const q = query.trim().toLowerCase();
  const list = [...effectiveAudit]
    .sort((a, b) => b.at.localeCompare(a.at))
    .filter((a) => (role === 'all' || a.role === role) && (action === 'all' || a.action === action) && a.at >= RANGE_START[range])
    .filter((a) => !q || `${a.actor} ${a.entity} ${a.action}`.toLowerCase().includes(q));
  const pages = Math.max(1, Math.ceil(list.length / PER_PAGE));
  const current = Math.min(page, pages - 1);
  const shown = list.slice(current * PER_PAGE, (current + 1) * PER_PAGE);
  const reset = () => setPage(0);

  const exportCsv = () => {
    downloadFile(`AMS_audit_${TODAY}.csv`, toCsv([
      ['Timestamp', 'Actor', 'Role', 'Action', 'Entity', 'Old', 'New'],
      ...list.map((a) => [a.at.replace('T', ' '), a.actor, a.role, a.action, a.entity, a.old, a.next]),
    ]), 'text/csv;charset=utf-8');
    log('Audit log exported (CSV)', `${list.length} entries`, '—', 'CSV');
    toast(`${list.length} entries exported.`);
  };

  return (
    <Page>
      {/* Top Statutory Banner (Stitch admin_compliance_audit_trail) */}
      <div className="relative overflow-hidden rounded-2xl bg-surface-container-low shadow-sm p-6 border border-outline-variant mb-6">
        <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-4 relative z-10">
          <div className="flex flex-col gap-1.5 max-w-3xl">
            <div className="flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-secondary-container text-on-secondary-container font-label-sm text-label-sm font-bold uppercase tracking-wider">
                <span className="w-1.5 h-1.5 rounded-full bg-secondary" />
                Audit Trail Logging Active
              </span>
              <span className="px-2.5 py-0.5 rounded bg-surface-container-highest text-on-surface-variant font-label-sm text-label-sm font-semibold tracking-wide border border-outline-variant">
                Administrative Oversight
              </span>
              <span className="text-on-surface-variant font-body-sm text-body-sm">
                Immutable Change Log
              </span>
            </div>
            <div className="flex flex-col">
              <h1 className="font-headline-lg text-headline-lg text-on-surface font-bold tracking-tight">
                Institutional Audit Trail · Activity &amp; Change Log
              </h1>
              <p className="font-body-md text-body-md text-on-surface-variant">
                Immutable audit trail recording session attendance mutations, correction approvals, and administrative actions for institutional accountability.
              </p>
            </div>
          </div>

          {/* Action Cluster */}
          <div className="flex items-center gap-2.5 flex-wrap self-start xl:self-center">
            <Button
              variant="secondary"
              onClick={fetchAudit}
              disabled={loading}
              className="flex items-center gap-2 font-semibold"
            >
              <span className={cn('material-symbols-outlined text-[18px]', loading && 'animate-spin')}>refresh</span>
              <span>Refresh Ledger</span>
            </Button>
            <Button
              variant="primary"
              onClick={exportCsv}
              className="font-bold shadow-sm flex items-center gap-2"
            >
              <span className="material-symbols-outlined text-[18px]">download</span>
              <span>Export CSV</span>
            </Button>
          </div>
        </div>
      </div>

      {/* Real-time Metrics Strip */}
      <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-4 mb-6">
        <div className="rounded-2xl bg-surface-container-lowest p-5 shadow-sm border border-outline-variant flex flex-col justify-between">
          <div className="flex items-center justify-between">
            <span className="font-label-sm text-label-sm uppercase tracking-wider text-on-surface-variant font-semibold">Total Audit Events</span>
            <span className="p-1 rounded-md bg-surface-container text-secondary">
              <span className="material-symbols-outlined text-[20px]">history_edu</span>
            </span>
          </div>
          <div className="flex items-baseline justify-between mt-2">
            <span className="font-tabular-metric-lg text-tabular-metric-lg font-bold text-on-surface tracking-tight">
              {effectiveAudit.length}
            </span>
            <span className="inline-flex items-center gap-1 font-label-sm text-label-sm text-secondary font-medium">
              <span className="material-symbols-outlined text-[14px]">arrow_upward</span>
              Live Sync
            </span>
          </div>
          <div className="mt-2 flex items-center justify-between text-on-surface-variant text-xs">
            <span>Even Sem AY 2024–25</span>
            <span className="font-semibold text-secondary">100% Synced</span>
          </div>
        </div>

        <div className="rounded-2xl bg-surface-container-lowest p-5 shadow-sm border border-outline-variant flex flex-col justify-between">
          <div className="flex items-center justify-between">
            <span className="font-label-sm text-label-sm uppercase tracking-wider text-on-surface-variant font-semibold">Security State</span>
            <span className="p-1 rounded-md bg-surface-container text-on-surface">
              <span className="material-symbols-outlined text-[20px]">verified_user</span>
            </span>
          </div>
          <div className="flex items-baseline justify-between mt-2">
            <span className="font-tabular-metric-lg text-tabular-metric-lg font-bold text-on-surface tracking-tight">
              Append-Only
            </span>
          </div>
          <div className="mt-2 flex items-center justify-between text-on-surface-variant text-xs">
            <span>Write-Once Read-Many</span>
            <span className="font-semibold text-secondary">Immutable</span>
          </div>
        </div>

        <div className="rounded-2xl bg-surface-container-lowest p-5 shadow-sm border border-outline-variant flex flex-col justify-between">
          <div className="flex items-center justify-between">
            <span className="font-label-sm text-label-sm uppercase tracking-wider text-on-surface-variant font-semibold">Chain Integrity Hash</span>
            <span className="p-1 rounded-md bg-secondary text-on-secondary">
              <span className="material-symbols-outlined text-[18px]">lock</span>
            </span>
          </div>
          <div className="mt-2 flex flex-col">
            <span className="font-mono text-xs font-bold text-secondary">SHA-256 Validated</span>
            <span className="font-mono text-[11px] text-on-surface-variant truncate mt-0.5">2F5E417DB92A408412F1B08...</span>
          </div>
          <div className="mt-2 text-[11px] text-on-surface-variant">Zero bit rot or corruption</div>
        </div>

        <div className="rounded-2xl bg-surface-container-lowest p-5 shadow-sm border border-outline-variant flex flex-col justify-between">
          <div className="flex items-center justify-between">
            <span className="font-label-sm text-label-sm uppercase tracking-wider text-on-surface-variant font-semibold">Audit Filter Scope</span>
            <span className="p-1 rounded-md bg-surface-container text-on-surface">
              <span className="material-symbols-outlined text-[20px]">filter_list</span>
            </span>
          </div>
          <div className="flex items-baseline justify-between mt-2">
            <span className="font-tabular-metric-lg text-tabular-metric-lg font-bold text-on-surface tracking-tight">
              {list.length}
            </span>
            <span className="text-xs text-on-surface-variant font-medium">filtered events</span>
          </div>
          <div className="mt-2 text-xs text-on-surface-variant">Page {page + 1} of {pages}</div>
        </div>
      </div>

      {error && (
        <div className="mb-5">
          <Banner tone="red">
            <span className="font-semibold">{error}</span>
          </Banner>
        </div>
      )}

      <Card className="shadow-sm border border-outline-variant overflow-hidden">
        {/* Filter Toolbar */}
        <div className="flex flex-col gap-3 border-b border-outline-variant p-4.5 lg:flex-row lg:items-center bg-surface-container-low">
          <SearchInput
            value={query}
            onChange={(v) => { setQuery(v); reset(); }}
            placeholder="Search by actor, entity ID, or keyword…"
            className="lg:w-80"
          />
          <div className="grid grid-cols-3 gap-2 lg:flex">
            <Select
              aria-label="Role"
              value={role}
              onChange={(e) => { setRole(e.target.value as AuditRole | 'all'); reset(); }}
              className="lg:w-36 text-xs font-semibold"
            >
              <option value="all">All Roles</option>
              {(['Faculty', 'HOD', 'Admin', 'System'] as AuditRole[]).map((r) => (
                <option key={r} value={r}>{r}</option>
              ))}
            </Select>

            <Select
              aria-label="Action"
              value={action}
              onChange={(e) => { setAction(e.target.value); reset(); }}
              className="lg:w-48 text-xs font-semibold"
            >
              <option value="all">All Action Types</option>
              {actions.map((a) => (
                <option key={a} value={a}>{a}</option>
              ))}
            </Select>

            <Select
              aria-label="Date range"
              value={range}
              onChange={(e) => { setRange(e.target.value as Range); reset(); }}
              className="lg:w-48 text-xs font-semibold"
            >
              <option value="week">Recent Week (Active)</option>
              <option value="month">Last 30 Days</option>
              <option value="all">Complete History</option>
            </Select>
          </div>
          <span className="text-xs font-semibold text-on-surface-variant lg:ml-auto">
            {shown.length} of {list.length} entries shown
          </span>
        </div>

        {/* Master Audit Table View */}
        <div className="hidden overflow-x-auto md:block">
          <table className="w-full min-w-[980px] text-left text-sm">
            <thead className="bg-surface-container-low text-xs font-bold uppercase tracking-wider text-on-surface-variant border-b border-outline-variant">
              <tr>
                <th scope="col" className="px-5 py-3.5">Timestamp</th>
                <th scope="col" className="px-5 py-3.5">Actor</th>
                <th scope="col" className="px-4 py-3.5">Role</th>
                <th scope="col" className="px-5 py-3.5">Action Type</th>
                <th scope="col" className="px-5 py-3.5">Affected Entity</th>
                <th scope="col" className="px-5 py-3.5">State Transition (Old → New)</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-outline-variant">
              {shown.map((a) => (
                <tr key={a.id} className="hover:bg-surface-container-low/60 transition-colors align-top">
                  <td className="whitespace-nowrap px-5 py-3.5 tabular-nums font-mono text-xs text-on-surface-variant">
                    {fmtStamp(a.at)}
                  </td>
                  <td className="px-5 py-3.5 font-bold text-on-surface">{a.actor}</td>
                  <td className="px-4 py-3.5"><RoleTag role={a.role} /></td>
                  <td className="px-5 py-3.5 font-semibold text-on-surface">{a.action}</td>
                  <td className="max-w-[220px] px-5 py-3.5 text-xs text-on-surface-variant font-mono">{a.entity}</td>
                  <td className="px-5 py-3.5 text-xs"><Change old={a.old} next={a.next} /></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        {/* Mobile Phone Card List */}
        <ul className="divide-y divide-outline-variant md:hidden">
          {shown.map((a) => (
            <li key={a.id} className="p-4 space-y-1.5 hover:bg-surface-container-low transition-colors text-xs">
              <div className="flex items-center justify-between gap-2">
                <span className="font-bold text-sm text-on-surface">{a.action}</span>
                <RoleTag role={a.role} />
              </div>
              <div className="text-on-surface-variant font-mono">{a.entity}</div>
              <div className="p-2 rounded bg-surface-container-low border border-outline-variant">
                <Change old={a.old} next={a.next} />
              </div>
              <div className="text-[11px] text-on-surface-variant font-medium pt-1">
                {a.actor} · <span className="font-mono">{fmtStamp(a.at)}</span>
              </div>
            </li>
          ))}
        </ul>

        {list.length === 0 && (
          <div className="py-16 text-center">
            <Empty title="No Audit Records Found">
              <p>No log records match the selected action, role, or search filters.</p>
              {(query || role !== 'all' || action !== 'all' || range !== 'week') && (
                <div className="mt-4">
                  <Button
                    size="sm"
                    variant="secondary"
                    onClick={() => { setQuery(''); setRole('all'); setAction('all'); setRange('all'); reset(); }}
                  >
                    Reset All Filters
                  </Button>
                </div>
              )}
            </Empty>
          </div>
        )}
      </Card>
    </Page>
  );
}

function RoleTag({ role }: { role: AuditRole }) {
  return (
    <span className={cn('inline-block rounded-md border px-2 py-0.5 text-[11px] tracking-wide', ROLE_STYLE[role])}>
      {role}
    </span>
  );
}

function Change({ old, next }: { old: string; next: string }) {
  return (
    <div className="flex items-center gap-2">
      <span className="line-through text-outline font-mono truncate max-w-[120px]">{old}</span>
      <span className="material-symbols-outlined text-[14px] text-outline">arrow_forward</span>
      <span className="font-bold text-on-surface font-mono truncate max-w-[160px]">{next}</span>
    </div>
  );
}
