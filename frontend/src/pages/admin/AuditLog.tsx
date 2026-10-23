import { useEffect, useState } from 'react';
import { AlertCircle, ArrowRight, Download, Lock, RefreshCw } from 'lucide-react';
import type { AuditRole, AuditEntry } from '../../types';
import { TODAY } from '../../data/catalog';
import { useApp } from '../../store/AppStore';
import { auditApi } from '../../lib/api';
import { Page } from '../../components/Shell';
import { Banner, Button, Card, Empty, PageHeader, SearchInput, Select } from '../../components/ui';
import { useToast } from '../../components/Toast';
import { addDays, cn, downloadFile, fmtStamp, toCsv } from '../../lib/format';
import { useDocumentTitle } from '../../lib/useDocumentTitle';

const PER_PAGE = 25;
type Range = 'week' | 'month' | 'all';
const RANGE_START: Record<Range, string> = { week: addDays(TODAY, -4), month: addDays(TODAY, -30), all: '0000' };

const ROLE_STYLE: Record<AuditRole, string> = {
  Faculty: 'border-info-border bg-info-fill text-navy font-bold',
  HOD: 'border-[#CBD5E1] bg-navy-50 text-navy-900 font-bold',
  Admin: 'border-navy bg-navy text-white font-bold',
  System: 'border-line bg-surface-subtle text-ink-600 font-medium',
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
      <PageHeader
        title="Institutional Audit Trail"
        subtitle="Append-only compliance ledger. Every authentication attempt, attendance submission, HOD correction decision, roster alteration, and statutory export is permanently captured."
        actions={
          <div className="flex gap-2">
            <Button variant="secondary" onClick={fetchAudit} disabled={loading} className="font-semibold">
              <RefreshCw className={cn('h-4 w-4', loading && 'animate-spin')} />
              Refresh
            </Button>
            <Button variant="primary" onClick={exportCsv} className="font-bold shadow-sm">
              <Download className="h-4 w-4" /> Export CSV
            </Button>
          </div>
        }
      />

      <div className="mb-5">
        <Banner tone="info" icon={<Lock className="h-4 w-4" />}>
          <span className="font-bold text-ink-900">Cryptographically Protected &amp; Immutable:</span> Audit records are append-only and cannot be altered or purged by any user or administrator.
        </Banner>
      </div>

      {error && (
        <div className="mb-5">
          <Banner tone="red" icon={<AlertCircle className="h-4 w-4" />}>
            <span className="font-semibold">{error}</span>
          </Banner>
        </div>
      )}

      <Card className="shadow-xs overflow-hidden">
        {/* Filter Toolbar */}
        <div className="flex flex-col gap-3 border-b border-line p-4 lg:flex-row lg:items-center bg-surface-subtle/40">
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
          <span className="text-xs font-semibold text-ink-500 lg:ml-auto">
            {shown.length} of {list.length} entries shown
          </span>
        </div>

        {/* Master Audit Table View */}
        <div className="hidden overflow-x-auto md:block">
          <table className="w-full min-w-[980px] text-left text-sm">
            <thead className="bg-surface text-xs font-bold uppercase tracking-wider text-ink-500 border-b border-line">
              <tr>
                <th scope="col" className="px-5 py-3.5">Timestamp</th>
                <th scope="col" className="px-5 py-3.5">Actor</th>
                <th scope="col" className="px-4 py-3.5">Role</th>
                <th scope="col" className="px-5 py-3.5">Action Type</th>
                <th scope="col" className="px-5 py-3.5">Affected Entity</th>
                <th scope="col" className="px-5 py-3.5">State Transition (Old → New)</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {shown.map((a) => (
                <tr key={a.id} className="hover:bg-surface/60 transition-colors align-top">
                  <td className="whitespace-nowrap px-5 py-3.5 tabular-nums font-mono text-xs text-ink-600">
                    {fmtStamp(a.at)}
                  </td>
                  <td className="px-5 py-3.5 font-bold text-ink-900">{a.actor}</td>
                  <td className="px-4 py-3.5"><RoleTag role={a.role} /></td>
                  <td className="px-5 py-3.5 font-semibold text-ink-900">{a.action}</td>
                  <td className="max-w-[220px] px-5 py-3.5 text-xs text-ink-700 font-mono">{a.entity}</td>
                  <td className="px-5 py-3.5 text-xs"><Change old={a.old} next={a.next} /></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        {/* Mobile Phone Card List */}
        <ul className="divide-y divide-line md:hidden">
          {shown.map((a) => (
            <li key={a.id} className="p-4 space-y-1.5 hover:bg-surface transition-colors text-xs">
              <div className="flex items-center justify-between gap-2">
                <span className="font-bold text-sm text-ink-900">{a.action}</span>
                <RoleTag role={a.role} />
              </div>
              <div className="text-ink-700 font-mono">{a.entity}</div>
              <div className="p-2 rounded bg-surface-subtle border border-line">
                <Change old={a.old} next={a.next} />
              </div>
              <div className="text-[11px] text-ink-500 font-medium pt-1">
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

        {/* Pagination Bar */}
        <div className="flex items-center justify-between border-t border-line px-5 py-3 bg-surface-subtle/40">
          <span className="text-xs font-semibold text-ink-500">
            Page {current + 1} of {pages} · {PER_PAGE} records per page
          </span>
          <div className="flex gap-2">
            <Button
              size="sm"
              variant="secondary"
              disabled={current === 0}
              onClick={() => setPage(current - 1)}
            >
              Previous
            </Button>
            <Button
              size="sm"
              variant="secondary"
              disabled={current >= pages - 1}
              onClick={() => setPage(current + 1)}
            >
              Next
            </Button>
          </div>
        </div>
      </Card>
    </Page>
  );
}

const RoleTag = ({ role }: { role: AuditRole }) => (
  <span className={cn('inline-block rounded-md border px-2 py-0.5 text-xs', ROLE_STYLE[role])}>
    {role}
  </span>
);

const Change = ({ old, next }: { old: string; next: string }) => (
  <span className="text-ink-600 break-all leading-relaxed">
    <span className="text-ink-400 font-mono">{old}</span>{' '}
    <ArrowRight className="inline h-3 w-3 text-ink-400 mx-1" />{' '}
    <span className="font-bold text-ink-900 font-mono">{next}</span>
  </span>
);
