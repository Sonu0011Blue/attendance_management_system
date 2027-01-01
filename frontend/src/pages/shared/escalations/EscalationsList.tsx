import { useState, useEffect, useCallback, type MouseEvent } from 'react';
import {
  ShieldAlert,
  Clock,
  CheckCircle2,
  Plus,
  Search,
  Filter,
  RefreshCw,
  Eye,
  CornerDownRight,
  Flame,
  X,
  RotateCcw,
} from 'lucide-react';
import { Button } from '../../../components/ui';
import {
  escalationsApi,
  type EscalationCaseSummary,
  type EscalationDashboardStats,
} from '../../../lib/api';
import CreateEscalationModal from './CreateEscalationModal';
import EscalationDetailModal from './EscalationDetailModal';

export type CardFilterKey =
  | 'total_active'
  | 'awaiting_action'
  | 'overdue'
  | 'urgent_high'
  | 'directives'
  | 'resolved';

interface CardFilterDef {
  id: CardFilterKey;
  label: string;
  sublabel: string;
  icon?: React.ComponentType<{ className?: string }>;
  viewType: string;
  activeBorder: string;
  defaultBg: string;
  accentColor: string;
  badgeBg: string;
}

const CARD_CONFIG: Record<CardFilterKey, CardFilterDef> = {
  total_active: {
    id: 'total_active',
    label: 'Total Active Cases',
    sublabel: 'Across department',
    viewType: 'active',
    defaultBg: 'bg-white border-slate-200/80',
    activeBorder: 'border-slate-800 ring-2 ring-slate-800 ring-offset-2 bg-slate-50/90 shadow-md',
    accentColor: 'text-slate-900',
    badgeBg: 'bg-slate-800 text-white',
  },
  awaiting_action: {
    id: 'awaiting_action',
    label: 'Awaiting My Action',
    sublabel: 'Assigned to your queue',
    viewType: 'awaiting_action',
    defaultBg: 'bg-blue-50/60 border-blue-200/80',
    activeBorder: 'border-blue-600 ring-2 ring-blue-600 ring-offset-2 bg-blue-100/70 shadow-md',
    accentColor: 'text-blue-900',
    badgeBg: 'bg-blue-600 text-white',
  },
  overdue: {
    id: 'overdue',
    label: 'Overdue SLA',
    sublabel: 'Exceeded target deadline',
    icon: Clock,
    viewType: 'overdue',
    defaultBg: 'bg-rose-50/70 border-rose-200/80',
    activeBorder: 'border-rose-600 ring-2 ring-rose-600 ring-offset-2 bg-rose-100/70 shadow-md',
    accentColor: 'text-rose-900',
    badgeBg: 'bg-rose-600 text-white',
  },
  urgent_high: {
    id: 'urgent_high',
    label: 'Urgent / High',
    sublabel: '48h / 72h SLA targets',
    icon: Flame,
    viewType: 'urgent_high',
    defaultBg: 'bg-amber-50/70 border-amber-200/80',
    activeBorder: 'border-amber-600 ring-2 ring-amber-600 ring-offset-2 bg-amber-100/70 shadow-md',
    accentColor: 'text-amber-900',
    badgeBg: 'bg-amber-600 text-white',
  },
  directives: {
    id: 'directives',
    label: 'Directives',
    sublabel: 'Downward action items',
    icon: CornerDownRight,
    viewType: 'directives',
    defaultBg: 'bg-purple-50/70 border-purple-200/80',
    activeBorder: 'border-purple-600 ring-2 ring-purple-600 ring-offset-2 bg-purple-100/70 shadow-md',
    accentColor: 'text-purple-900',
    badgeBg: 'bg-purple-600 text-white',
  },
  resolved: {
    id: 'resolved',
    label: 'Resolved Cases',
    sublabel: 'Outcome recorded',
    icon: CheckCircle2,
    viewType: 'resolved',
    defaultBg: 'bg-emerald-50/70 border-emerald-200/80',
    activeBorder: 'border-emerald-600 ring-2 ring-emerald-600 ring-offset-2 bg-emerald-100/70 shadow-md',
    accentColor: 'text-emerald-900',
    badgeBg: 'bg-emerald-600 text-white',
  },
};

export default function EscalationsList() {
  const [cases, setCases] = useState<EscalationCaseSummary[]>([]);
  const [stats, setStats] = useState<EscalationDashboardStats | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Active Summary Card Filter (null means default tab-based viewing)
  const [activeCardFilter, setActiveCardFilter] = useState<CardFilterKey | null>(null);

  // Tab View
  const [activeTab, setActiveTab] = useState<string>('awaiting_action');

  // Secondary Filters
  const [searchQuery, setSearchQuery] = useState('');
  const [severityFilter, setSeverityFilter] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('');

  // Modals
  const [isCreateOpen, setIsCreateOpen] = useState(false);
  const [selectedCaseId, setSelectedCaseId] = useState<number | null>(null);

  // Compute effective view_type: card filter takes precedence when active
  const effectiveViewType = activeCardFilter
    ? CARD_CONFIG[activeCardFilter].viewType
    : activeTab;

  const fetchData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [casesRes, statsRes] = await Promise.all([
        escalationsApi.getCases({
          view_type: effectiveViewType,
          search: searchQuery.trim() || undefined,
          severity: severityFilter || undefined,
          category: categoryFilter || undefined,
        }),
        escalationsApi.getDashboardStats(),
      ]);

      if (casesRes.data) {
        setCases(casesRes.data);
      } else {
        setError(casesRes.error?.message || 'Failed to fetch escalation cases.');
      }

      if (statsRes.data) {
        setStats(statsRes.data);
      }
    } catch {
      setError('An error occurred while loading escalation records.');
    } finally {
      setLoading(false);
    }
  }, [effectiveViewType, searchQuery, severityFilter, categoryFilter]);

  useEffect(() => {
    fetchData();
  }, [fetchData]);

  // Handle clicking a summary card
  const handleCardClick = (cardKey: CardFilterKey) => {
    if (activeCardFilter === cardKey) {
      // Toggle off / clear filter
      setActiveCardFilter(null);
    } else {
      setActiveCardFilter(cardKey);
    }
  };

  // Handle switching tabs
  const handleTabChange = (tabId: string) => {
    setActiveTab(tabId);
    // Clearing card filter when user selects an explicit workflow tab
    setActiveCardFilter(null);
  };

  // Clear all filters
  const handleClearAllFilters = () => {
    setActiveCardFilter(null);
    setSearchQuery('');
    setSeverityFilter('');
    setCategoryFilter('');
  };

  // Card count resolvers ensuring 1:1 definition consistency
  const getCardCount = (key: CardFilterKey): number | string => {
    if (!stats) return '—';
    switch (key) {
      case 'total_active':
        return stats.total_active_cases ?? (stats.total_cases - stats.resolved_cases);
      case 'awaiting_action':
        return stats.awaiting_action;
      case 'overdue':
        return stats.overdue_cases;
      case 'urgent_high':
        return stats.urgent_high_cases ?? (stats.urgent_cases + stats.high_priority_cases);
      case 'directives':
        return stats.directives_cases_count ?? stats.pending_directives;
      case 'resolved':
        return stats.resolved_cases;
    }
  };

  const hasAnyFilter = Boolean(
    activeCardFilter || searchQuery.trim() || severityFilter || categoryFilter
  );

  return (
    <div className="space-y-6 max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-6">
      {/* Page Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 border-b border-slate-200/80 pb-5">
        <div>
          <div className="flex items-center gap-2">
            <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-slate-900">
              Academic Escalations & Student Interventions
            </h1>
            <span className="text-xs font-bold px-2 py-0.5 rounded-full bg-blue-100 text-blue-800 border border-blue-200">
              Two-Way Hierarchy
            </span>
          </div>
          <p className="mt-1 text-xs sm:text-sm text-slate-500">
            Multi-tier auditable escalation workflow connecting Teachers, Class Coordinators, HODs, and the Principal.
          </p>
        </div>

        <div className="flex items-center gap-2.5">
          <Button
            variant="secondary"
            onClick={fetchData}
            disabled={loading}
            className="text-xs py-2 px-3 flex items-center gap-1.5"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
            Refresh
          </Button>
          <Button
            variant="primary"
            onClick={() => setIsCreateOpen(true)}
            className="text-xs py-2 px-4 font-bold bg-rose-600 hover:bg-rose-700 text-white flex items-center gap-1.5 shadow-xs"
          >
            <Plus className="h-4 w-4" />
            Raise Student Concern
          </Button>
        </div>
      </div>

      {/* Top KPI Metrics Grid (Interactive Filter Cards) */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3.5">
        {(Object.keys(CARD_CONFIG) as CardFilterKey[]).map((key) => {
          const card = CARD_CONFIG[key];
          const isActive = activeCardFilter === key;
          const count = getCardCount(key);
          const Icon = card.icon;

          return (
            <div
              key={key}
              role="button"
              tabIndex={0}
              aria-pressed={isActive}
              aria-label={`Filter by ${card.label} (${count} cases)`}
              onClick={() => handleCardClick(key)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  handleCardClick(key);
                }
              }}
              className={`relative p-4 rounded-2xl transition-all cursor-pointer select-none text-left border focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 focus-visible:ring-offset-2 hover:scale-[1.01] active:scale-[0.99] ${
                isActive ? card.activeBorder : `${card.defaultBg} shadow-2xs hover:shadow-xs hover:border-slate-300`
              }`}
            >
              {isActive && (
                <span className="absolute top-2.5 right-2.5 inline-flex items-center px-1.5 py-0.5 rounded text-[9px] font-extrabold uppercase tracking-wider bg-slate-900 text-white shadow-2xs">
                  Active
                </span>
              )}
              <div className="text-[11px] font-bold uppercase tracking-wider flex items-center gap-1 text-slate-500">
                {Icon && <Icon className="h-3.5 w-3.5" />}
                <span className="truncate">{card.label}</span>
              </div>
              <div className={`mt-1.5 text-2xl font-extrabold font-mono ${card.accentColor}`}>
                {count}
              </div>
              <div className="mt-1 text-[11px] text-slate-500 font-medium truncate">
                {card.sublabel}
              </div>
            </div>
          );
        })}
      </div>

      {/* Tabs & View Modes */}
      <div className="border-b border-slate-200">
        <nav className="flex space-x-6 overflow-x-auto scrollbar-none">
          {[
            { id: 'awaiting_action', label: 'Awaiting My Action' },
            { id: 'incoming', label: 'Incoming Escalations' },
            { id: 'assigned_to_me', label: 'Assigned to Me' },
            { id: 'my_cases', label: 'My Initiated Cases' },
            { id: 'overdue', label: 'Overdue Cases' },
            { id: 'resolved', label: 'Resolved & Closed' },
          ].map((tab) => (
            <button
              key={tab.id}
              onClick={() => handleTabChange(tab.id)}
              className={`py-3 text-xs font-bold whitespace-nowrap border-b-2 transition-colors ${
                !activeCardFilter && activeTab === tab.id
                  ? 'border-blue-600 text-blue-700'
                  : 'border-transparent text-slate-500 hover:text-slate-700 hover:border-slate-300'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </nav>
      </div>

      {/* Active Filter Banner & Filter Bar */}
      <div className="space-y-3">
        {activeCardFilter && (
          <div className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2 rounded-xl bg-blue-50/80 border border-blue-200 text-xs text-blue-900">
            <div className="flex items-center gap-2">
              <span className="font-semibold text-blue-700">Active Card Filter:</span>
              <span className="font-bold bg-blue-600 text-white px-2 py-0.5 rounded-full text-[11px]">
                {CARD_CONFIG[activeCardFilter].label}
              </span>
              <span className="text-blue-600 font-medium">({cases.length} matching)</span>
            </div>
            <button
              type="button"
              onClick={() => setActiveCardFilter(null)}
              className="inline-flex items-center gap-1 font-bold text-blue-700 hover:text-blue-900 underline text-xs"
            >
              <X className="h-3.5 w-3.5" />
              Clear filter
            </button>
          </div>
        )}

        <div className="p-3.5 rounded-2xl bg-white border border-slate-200 shadow-2xs flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-3 flex-1">
            <div className="relative min-w-[240px] flex-1 max-w-md">
              <Search className="absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search reference #, student name, roll, PRN..."
                className="w-full pl-9 pr-3 py-1.5 text-xs rounded-xl border border-slate-300 focus:outline-none focus:ring-2 focus:ring-blue-500"
              />
            </div>

            <div className="flex items-center gap-2">
              <Filter className="h-3.5 w-3.5 text-slate-400" />
              <select
                value={severityFilter}
                onChange={(e) => setSeverityFilter(e.target.value)}
                className="text-xs px-2.5 py-1.5 rounded-xl border border-slate-300 bg-white text-slate-700 font-medium"
              >
                <option value="">All Severities</option>
                <option value="URGENT">Urgent (48h)</option>
                <option value="HIGH">High (3 Days)</option>
                <option value="MEDIUM">Medium (5 Days)</option>
                <option value="LOW">Low (7 Days)</option>
              </select>

              <select
                value={categoryFilter}
                onChange={(e) => setCategoryFilter(e.target.value)}
                className="text-xs px-2.5 py-1.5 rounded-xl border border-slate-300 bg-white text-slate-700 font-medium"
              >
                <option value="">All Categories</option>
                <option value="ATTENDANCE_DEFICIT">Attendance Below 75%</option>
                <option value="REPEATED_ABSENCE">Repeated Absences</option>
                <option value="SUDDEN_DETERIORATION">Sudden Drop</option>
                <option value="ACADEMIC_DIFFICULTY">Academic Difficulty</option>
                <option value="DISPUTED_RECORD">Disputed Record</option>
                <option value="BEHAVIORAL_CONCERN">Behavioral / Disciplinary</option>
              </select>

              {hasAnyFilter && (
                <button
                  type="button"
                  onClick={handleClearAllFilters}
                  className="text-xs font-semibold text-rose-600 hover:text-rose-800 flex items-center gap-1 ml-1"
                >
                  <RotateCcw className="h-3 w-3" /> Clear all
                </button>
              )}
            </div>
          </div>

          <div className="text-xs text-slate-500 font-medium">
            Showing <span className="font-bold text-slate-900">{cases.length}</span> {cases.length === 1 ? 'case' : 'cases'}
            {activeCardFilter && (
              <span className="text-slate-600"> matching &ldquo;{CARD_CONFIG[activeCardFilter].label}&rdquo;</span>
            )}
          </div>
        </div>
      </div>

      {/* Main Cases Table */}
      <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden shadow-2xs">
        {loading ? (
          <div className="py-16 text-center text-xs text-slate-400 flex flex-col items-center justify-center gap-2">
            <RefreshCw className="h-5 w-5 animate-spin text-blue-600" />
            <span>Loading academic escalations...</span>
          </div>
        ) : error ? (
          <div className="p-8 text-center text-xs text-rose-600">
            <p>{error}</p>
            <Button
              variant="secondary"
              onClick={fetchData}
              className="mt-3 text-xs"
            >
              Retry
            </Button>
          </div>
        ) : cases.length === 0 ? (
          <div className="py-16 text-center text-slate-400">
            <ShieldAlert className="h-10 w-10 text-slate-300 mx-auto mb-2" />
            <div className="text-sm font-bold text-slate-700">No Escalation Cases Found</div>
            <p className="text-xs text-slate-500 mt-1 max-w-sm mx-auto">
              {activeCardFilter
                ? `No cases match the "${CARD_CONFIG[activeCardFilter].label}" filter.`
                : 'There are no active cases matching your current tab and filters.'}
            </p>
            {hasAnyFilter && (
              <div className="mt-4">
                <Button variant="secondary" onClick={handleClearAllFilters} className="text-xs">
                  Clear All Filters
                </Button>
              </div>
            )}
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50/80 text-slate-500 uppercase tracking-wider font-bold text-[10px]">
                  <th className="py-3 px-4">Ref Number</th>
                  <th className="py-3 px-4">Student & Class</th>
                  <th className="py-3 px-4">Concern / Title</th>
                  <th className="py-3 px-4">Severity</th>
                  <th className="py-3 px-4">Ownership</th>
                  <th className="py-3 px-4">Status</th>
                  <th className="py-3 px-4">Deadline</th>
                  <th className="py-3 px-4 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {cases.map((c) => (
                  <tr
                    key={c.id}
                    onClick={() => setSelectedCaseId(c.id)}
                    className="hover:bg-slate-50/80 cursor-pointer transition-colors"
                  >
                    <td className="py-3.5 px-4 font-mono font-bold text-blue-700 whitespace-nowrap">
                      {c.reference_number}
                    </td>

                    <td className="py-3.5 px-4">
                      <div className="font-bold text-slate-900">{c.student_name}</div>
                      <div className="text-[11px] text-slate-500">
                        Roll: <span className="font-semibold text-slate-700">{c.student_roll}</span> ({c.last_4_prn}) •{' '}
                        {c.division_name || c.department_code}
                      </div>
                    </td>

                    <td className="py-3.5 px-4 max-w-xs">
                      <div className="font-bold text-slate-800 truncate">{c.title}</div>
                      <div className="text-[11px] text-slate-500 truncate">{c.concern_category_display}</div>
                    </td>

                    <td className="py-3.5 px-4 whitespace-nowrap">
                      <span
                        className={`text-[10px] font-bold px-2 py-0.5 rounded-full border ${
                          c.severity === 'URGENT'
                            ? 'bg-rose-50 text-rose-700 border-rose-200 font-extrabold'
                            : c.severity === 'HIGH'
                            ? 'bg-amber-50 text-amber-800 border-amber-200'
                            : c.severity === 'MEDIUM'
                            ? 'bg-blue-50 text-blue-700 border-blue-200'
                            : 'bg-slate-100 text-slate-600 border-slate-200'
                        }`}
                      >
                        {c.severity_display}
                      </span>
                    </td>

                    <td className="py-3.5 px-4 whitespace-nowrap">
                      <div className="font-bold text-slate-800">{c.current_owner_name}</div>
                      <div className="text-[10px] text-slate-500">
                        Role: <span className="font-semibold text-blue-600">{c.current_role}</span>
                      </div>
                    </td>

                    <td className="py-3.5 px-4 whitespace-nowrap">
                      <span
                        className={`text-[10px] font-bold px-2.5 py-0.5 rounded-full ${
                          c.status === 'RESOLVED'
                            ? 'bg-emerald-100 text-emerald-800'
                            : c.status === 'ESCALATED_PRINCIPAL'
                            ? 'bg-purple-100 text-purple-800'
                            : c.status === 'DIRECTIVE_ISSUED'
                            ? 'bg-indigo-100 text-indigo-800'
                            : c.status === 'ACTION_ASSIGNED'
                            ? 'bg-amber-100 text-amber-800'
                            : 'bg-slate-100 text-slate-800'
                        }`}
                      >
                        {c.status_display}
                      </span>
                    </td>

                    <td className="py-3.5 px-4 whitespace-nowrap">
                      {c.deadline ? (
                        <div
                          className={`text-xs font-semibold ${
                            c.is_overdue ? 'text-red-600 font-bold' : 'text-slate-600'
                          }`}
                        >
                          {new Date(c.deadline).toLocaleDateString()}
                          {c.is_overdue && (
                            <span className="ml-1 text-[10px] font-bold text-red-600">(Overdue)</span>
                          )}
                        </div>
                      ) : (
                        <span className="text-slate-400 text-xs">—</span>
                      )}
                    </td>

                    <td className="py-3.5 px-4 text-right whitespace-nowrap">
                      <Button
                        type="button"
                        variant="secondary"
                        className="text-xs py-1 px-3 h-7 font-bold flex items-center gap-1 ml-auto"
                        onClick={(e: MouseEvent) => {
                          e.stopPropagation();
                          setSelectedCaseId(c.id);
                        }}
                      >
                        <Eye className="h-3 w-3" />
                        Inspect
                      </Button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Create Modal */}
      <CreateEscalationModal
        isOpen={isCreateOpen}
        onClose={() => setIsCreateOpen(false)}
        onSuccess={(newCaseId) => {
          fetchData();
          setSelectedCaseId(newCaseId);
        }}
      />

      {/* Detail Modal */}
      <EscalationDetailModal
        isOpen={selectedCaseId !== null}
        onClose={() => setSelectedCaseId(null)}
        caseId={selectedCaseId}
        onCaseUpdated={fetchData}
      />
    </div>
  );
}
