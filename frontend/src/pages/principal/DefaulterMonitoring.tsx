import { useEffect, useState, useMemo } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  AlertTriangle,
  ArrowLeft,
  RefreshCw,
  Search,
  FileText,
  Mail,
  Send,
  CheckSquare,
  Square,
  History,
  CheckCircle2,
} from 'lucide-react';
import {
  reportsApi,
  notificationsApi,
  StudentInterventionContext,
  InterventionContact,
} from '../../lib/api';
import { useDocumentTitle } from '../../lib/useDocumentTitle';
import { useInstitution } from '../../context/InstitutionContext';
import { Button, Banner } from '../../components/ui';
import { useContextualBack } from '../../lib/navigation';

import StudentInterventionModal from './intervention/StudentInterventionModal';
import InterventionComposerModal from './intervention/InterventionComposerModal';
import BulkInterventionModal from './intervention/BulkInterventionModal';
import InterventionHistoryModal from './intervention/InterventionHistoryModal';

interface DefaulterRecord {
  student_id: number;
  prn: string;
  last_4_prn?: string;
  roll_number: string;
  full_name: string;
  department_id: number;
  department_name: string;
  department_code: string;
  division_name: string;
  attendance_pct: number;
  total_conducted: number;
  total_attended: number;
  is_deficient: boolean;
  has_parent_email?: boolean;
  parent_email?: string | null;
  parent_name?: string;
  official_email?: string;
  interventions_count?: number;
  last_intervention_at?: string | null;
}

export default function DefaulterMonitoring() {
  useDocumentTitle('Institutional Defaulter Monitoring & Intervention');
  const navigate = useNavigate();
  const { goBack, fromTitle } = useContextualBack('/principal');
  const { statutoryAttendanceThreshold } = useInstitution();
  const threshold = statutoryAttendanceThreshold;

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [successToast, setSuccessToast] = useState<string | null>(null);
  const [defaulters, setDefaulters] = useState<DefaulterRecord[]>([]);

  // Selection state for mass-communication
  const [selectedStudentIds, setSelectedStudentIds] = useState<Set<number>>(new Set());

  // Filter state
  const [selectedDept, setSelectedDept] = useState<string>('ALL');
  const [selectedContactStatus, setSelectedContactStatus] = useState<string>('ALL');
  const [selectedInterventionStatus, setSelectedInterventionStatus] = useState<string>('ALL');
  const [searchQuery, setSearchQuery] = useState<string>('');

  // Modals state
  const [activeStudentId, setActiveStudentId] = useState<number | null>(null);
  const [isStudentModalOpen, setIsStudentModalOpen] = useState<boolean>(false);

  const [isComposerOpen, setIsComposerOpen] = useState<boolean>(false);
  const [composerContext, setComposerContext] = useState<StudentInterventionContext | null>(null);
  const [composerContact, setComposerContact] = useState<InterventionContact | null>(null);
  const [composerTemplate, setComposerTemplate] = useState<string | undefined>(undefined);
  const [composerSubjectId, setComposerSubjectId] = useState<number | undefined>(undefined);

  const [isBulkModalOpen, setIsBulkModalOpen] = useState<boolean>(false);
  const [isHistoryModalOpen, setIsHistoryModalOpen] = useState<boolean>(false);

  const fetchData = async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await reportsApi.getInstitutionSummary();
      if (res.ok && res.data) {
        setDefaulters(res.data.defaulters || []);
      } else {
        setError(res.error?.message || 'Failed to fetch defaulter records.');
      }
    } catch (e: any) {
      setError(e.message || 'Failed to fetch defaulter records.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchData();
  }, []);

  const deptCodes = useMemo(() => {
    const s = new Set<string>();
    defaulters.forEach((d) => {
      if (d.department_code) s.add(d.department_code);
    });
    return Array.from(s);
  }, [defaulters]);

  const filteredDefaulters = useMemo(() => {
    return defaulters.filter((d) => {
      const matchDept = selectedDept === 'ALL' || d.department_code === selectedDept;

      const matchContact =
        selectedContactStatus === 'ALL' ||
        (selectedContactStatus === 'VERIFIED' && d.has_parent_email) ||
        (selectedContactStatus === 'MISSING' && !d.has_parent_email);

      const matchIntervention =
        selectedInterventionStatus === 'ALL' ||
        (selectedInterventionStatus === 'CONTACTED' && (d.interventions_count || 0) > 0) ||
        (selectedInterventionStatus === 'NOT_CONTACTED' && (d.interventions_count || 0) === 0);

      const q = searchQuery.trim().toLowerCase();
      const matchSearch =
        !q ||
        d.full_name.toLowerCase().includes(q) ||
        d.prn.toLowerCase().includes(q) ||
        d.roll_number.toLowerCase().includes(q) ||
        d.division_name.toLowerCase().includes(q);

      return matchDept && matchContact && matchIntervention && matchSearch;
    });
  }, [defaulters, selectedDept, selectedContactStatus, selectedInterventionStatus, searchQuery]);

  // Bulk Selection Handlers
  const handleToggleSelectAll = () => {
    if (selectedStudentIds.size === filteredDefaulters.length && filteredDefaulters.length > 0) {
      setSelectedStudentIds(new Set());
    } else {
      setSelectedStudentIds(new Set(filteredDefaulters.map((d) => d.student_id)));
    }
  };

  const handleToggleStudent = (studentId: number) => {
    setSelectedStudentIds((prev) => {
      const next = new Set(prev);
      if (next.has(studentId)) {
        next.delete(studentId);
      } else {
        next.add(studentId);
      }
      return next;
    });
  };

  const handleOpenStudentModal = (studentId: number) => {
    setActiveStudentId(studentId);
    setIsStudentModalOpen(true);
  };

  const handleOpenComposerFromModal = async (
    contact: InterventionContact,
    defaultTemplate?: string,
    subjectId?: number
  ) => {
    if (!activeStudentId) return;
    try {
      const res = await notificationsApi.getStudentInterventionContext(activeStudentId);
      if (res.ok && res.data) {
        setComposerContext(res.data);
        setComposerContact(contact);
        setComposerTemplate(defaultTemplate);
        setComposerSubjectId(subjectId);
        setIsComposerOpen(true);
      }
    } catch (e: any) {
      setError(e.message || 'Failed to initialize composer.');
    }
  };

  const handleQuickContact = async (studentId: number, targetType: 'PARENT' | 'STUDENT') => {
    setActiveStudentId(studentId);
    try {
      const res = await notificationsApi.getStudentInterventionContext(studentId);
      if (res.ok && res.data) {
        setComposerContext(res.data);
        const contact = targetType === 'PARENT' ? res.data.contacts.parent : res.data.contacts.student;
        setComposerContact(contact);
        setComposerTemplate(targetType === 'PARENT' ? 'PARENT_ALERT' : 'STUDENT_WARNING');
        setIsComposerOpen(true);
      }
    } catch (e: any) {
      setError(e.message || 'Failed to initialize communication.');
    }
  };

  const handleInterventionSentSuccess = () => {
    setSuccessToast('Intervention notice transmitted and logged to compliance ledger.');
    fetchData();
    setTimeout(() => setSuccessToast(null), 5000);
  };

  const selectedDefaultersList = useMemo(() => {
    return defaulters.filter((d) => selectedStudentIds.has(d.student_id));
  }, [defaulters, selectedStudentIds]);

  return (
    <div className="space-y-6 max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 pb-4 border-b border-slate-200">
        <div className="flex items-center gap-3">
          <Button
            variant="secondary"
            onClick={() => goBack()}
            title={`Back to ${fromTitle}`}
            className="h-9 w-9 p-0 flex items-center justify-center"
          >
            <ArrowLeft className="h-4 w-4" />
          </Button>
          <div>
            <div className="flex items-center gap-2">
              <h1 className="text-2xl font-bold text-slate-900 tracking-tight">At-Risk Defaulter Monitoring</h1>
              <span className="px-2 py-0.5 rounded-full text-xs font-bold bg-rose-100 text-rose-800 border border-rose-200">
                &lt; {threshold.toFixed(1)}% Rule
              </span>
            </div>
            <p className="text-sm text-slate-500 mt-0.5">
              Statutory attendance deficiency register with role-based communication and intervention tracking
            </p>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <Button
            variant="secondary"
            onClick={() => setIsHistoryModalOpen(true)}
            className="flex items-center gap-2 text-xs"
          >
            <History className="h-3.5 w-3.5 text-slate-600" />
            Intervention History
          </Button>
          <Button variant="secondary" onClick={fetchData} className="flex items-center gap-2 text-xs">
            <RefreshCw className="h-3.5 w-3.5" />
            Refresh
          </Button>
          <Button
            variant="primary"
            onClick={() => navigate('/principal/reports')}
            className="flex items-center gap-2 text-xs"
          >
            <FileText className="h-3.5 w-3.5" />
            Statutory Reports
          </Button>
        </div>
      </div>

      {error && <Banner tone="red">{error}</Banner>}

      {successToast && (
        <div className="flex items-center justify-between rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-xs font-semibold text-emerald-900 shadow-xs animate-in fade-in duration-200">
          <div className="flex items-center gap-2">
            <CheckCircle2 className="h-4 w-4 text-emerald-600" />
            <span>{successToast}</span>
          </div>
          <button onClick={() => setSuccessToast(null)} className="text-emerald-700 hover:text-emerald-950">
            &times;
          </button>
        </div>
      )}

      {/* Filter and Search Bar */}
      <div className="flex flex-col lg:flex-row items-stretch lg:items-center justify-between gap-3 bg-white p-4 rounded-xl border border-slate-200 shadow-xs">
        <div className="flex items-center gap-2 flex-1 max-w-md">
          <Search className="h-4 w-4 text-slate-400 shrink-0" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search by student name, roll number, or PRN..."
            className="w-full text-xs bg-transparent border-0 outline-hidden placeholder:text-slate-400"
          />
        </div>

        <div className="flex flex-wrap items-center gap-3">
          {/* Department Filter */}
          <div className="flex items-center gap-1.5">
            <span className="text-xs text-slate-500 font-medium">Dept:</span>
            <select
              value={selectedDept}
              onChange={(e) => setSelectedDept(e.target.value)}
              className="h-8 rounded-lg border border-slate-200 bg-slate-50 px-2 text-xs font-semibold text-slate-700 outline-hidden focus:border-blue-500"
            >
              <option value="ALL">All ({defaulters.length})</option>
              {deptCodes.map((code) => (
                <option key={code} value={code}>
                  {code} ({defaulters.filter((d) => d.department_code === code).length})
                </option>
              ))}
            </select>
          </div>

          {/* Contact Verification Filter */}
          <div className="flex items-center gap-1.5">
            <span className="text-xs text-slate-500 font-medium">Contact:</span>
            <select
              value={selectedContactStatus}
              onChange={(e) => setSelectedContactStatus(e.target.value)}
              className="h-8 rounded-lg border border-slate-200 bg-slate-50 px-2 text-xs font-semibold text-slate-700 outline-hidden focus:border-blue-500"
            >
              <option value="ALL">All Contacts</option>
              <option value="VERIFIED">Verified Parent Contact</option>
              <option value="MISSING">Missing Parent Contact</option>
            </select>
          </div>

          {/* Intervention Status Filter */}
          <div className="flex items-center gap-1.5">
            <span className="text-xs text-slate-500 font-medium">Notified:</span>
            <select
              value={selectedInterventionStatus}
              onChange={(e) => setSelectedInterventionStatus(e.target.value)}
              className="h-8 rounded-lg border border-slate-200 bg-slate-50 px-2 text-xs font-semibold text-slate-700 outline-hidden focus:border-blue-500"
            >
              <option value="ALL">All Statuses</option>
              <option value="NOT_CONTACTED">Not Contacted</option>
              <option value="CONTACTED">Intervention Dispatched</option>
            </select>
          </div>
        </div>
      </div>

      {/* Sticky Bulk Action Bar */}
      {selectedStudentIds.size > 0 && (
        <div className="sticky top-4 z-20 flex items-center justify-between gap-4 rounded-xl border border-blue-200 bg-blue-50/95 px-4 py-3 shadow-md backdrop-blur-xs animate-in slide-in-from-top-2 duration-150">
          <div className="flex items-center gap-3">
            <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-blue-600 text-xs font-bold text-white">
              {selectedStudentIds.size}
            </span>
            <div>
              <span className="text-xs font-bold text-blue-950">At-Risk Students Selected</span>
              <span className="text-[11px] text-blue-700 ml-2 hidden sm:inline">
                ({selectedDefaultersList.filter((d) => d.has_parent_email).length} with verified parent email)
              </span>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <Button
              variant="secondary"
              onClick={() => setSelectedStudentIds(new Set())}
              className="text-xs py-1 px-3 h-8 bg-white"
            >
              Clear
            </Button>
            <Button
              variant="primary"
              onClick={() => setIsBulkModalOpen(true)}
              className="text-xs py-1 px-4 h-8 flex items-center gap-1.5 bg-blue-600 hover:bg-blue-700 text-white font-bold"
            >
              <Send className="h-3 w-3" />
              Mass Intervention Notice ({selectedStudentIds.size})
            </Button>
          </div>
        </div>
      )}

      {/* Defaulter Table */}
      {loading ? (
        <div className="flex min-h-[40vh] items-center justify-center">
          <div className="flex flex-col items-center gap-3">
            <div className="h-8 w-8 animate-spin rounded-full border-4 border-blue-600 border-t-transparent" />
            <span className="text-sm font-medium text-slate-500">Scanning institution attendance rosters...</span>
          </div>
        </div>
      ) : filteredDefaulters.length === 0 ? (
        <div className="rounded-xl border border-slate-200 bg-white p-12 text-center shadow-xs">
          <AlertTriangle className="h-10 w-10 text-slate-300 mx-auto mb-3" />
          <h3 className="text-base font-bold text-slate-800">No Defaulters Found</h3>
          <p className="text-xs text-slate-500 mt-1 max-w-md mx-auto">
            {searchQuery || selectedDept !== 'ALL' || selectedContactStatus !== 'ALL' || selectedInterventionStatus !== 'ALL'
              ? `No students matching the current filter criteria have attendance below the ${threshold.toFixed(0)}% threshold.`
              : 'All active students across the institution currently meet or exceed statutory compliance.'}
          </p>
        </div>
      ) : (
        <div className="rounded-xl border border-slate-200 bg-white shadow-xs overflow-hidden">
          <div className="px-6 py-4 border-b border-slate-100 bg-slate-50/60 flex items-center justify-between">
            <div>
              <h2 className="text-base font-bold text-slate-900">Flagged Defaulter Roster</h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Showing {filteredDefaulters.length} of {defaulters.length} total at-risk students below statutory compliance
              </p>
            </div>
            <span className="text-xs font-bold text-rose-600 bg-rose-50 px-3 py-1 rounded-full border border-rose-200">
              Statutory Action Required
            </span>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="bg-slate-50 border-b border-slate-200 text-xs font-semibold uppercase tracking-wider text-slate-500">
                <tr>
                  <th className="px-4 py-3.5 w-10 text-center">
                    <button
                      type="button"
                      onClick={handleToggleSelectAll}
                      className="text-slate-400 hover:text-slate-700"
                      title={selectedStudentIds.size === filteredDefaulters.length ? 'Deselect all' : 'Select all'}
                    >
                      {selectedStudentIds.size === filteredDefaulters.length && filteredDefaulters.length > 0 ? (
                        <CheckSquare className="h-4 w-4 text-blue-600" />
                      ) : (
                        <Square className="h-4 w-4 text-slate-400" />
                      )}
                    </button>
                  </th>
                  <th className="px-4 py-3.5">Roll No</th>
                  <th className="px-4 py-3.5">PRN (Masked)</th>
                  <th className="px-4 py-3.5">Student Name</th>
                  <th className="px-4 py-3.5">Department</th>
                  <th className="px-4 py-3.5">Division</th>
                  <th className="px-4 py-3.5 text-center">Conducted</th>
                  <th className="px-4 py-3.5 text-center">Attended</th>
                  <th className="px-4 py-3.5 text-right">Attendance %</th>
                  <th className="px-4 py-3.5 text-center">Parent Contact</th>
                  <th className="px-4 py-3.5 text-center">Notices</th>
                  <th className="px-4 py-3.5 text-right">Intervention Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredDefaulters.map((s) => {
                  const isSelected = selectedStudentIds.has(s.student_id);
                  const last4 = s.last_4_prn || (s.prn.length >= 4 ? s.prn.slice(-4) : s.prn);

                  return (
                    <tr
                      key={s.student_id}
                      className={`hover:bg-rose-50/20 transition-colors ${
                        isSelected ? 'bg-blue-50/40' : ''
                      }`}
                    >
                      {/* Checkbox */}
                      <td className="px-4 py-3 text-center">
                        <button
                          type="button"
                          onClick={() => handleToggleStudent(s.student_id)}
                          className="text-slate-400 hover:text-slate-700"
                        >
                          {isSelected ? (
                            <CheckSquare className="h-4 w-4 text-blue-600" />
                          ) : (
                            <Square className="h-4 w-4 text-slate-400" />
                          )}
                        </button>
                      </td>

                      {/* Roll No */}
                      <td className="px-4 py-3 font-bold font-mono text-slate-800 text-xs">
                        {s.roll_number}
                      </td>

                      {/* PRN Masked */}
                      <td className="px-4 py-3 font-mono text-xs text-slate-600" title={`Full PRN: ${s.prn}`}>
                        ...{last4}
                      </td>

                      {/* Student Name */}
                      <td className="px-4 py-3 font-semibold text-slate-900 text-xs">
                        {s.full_name}
                      </td>

                      {/* Department */}
                      <td className="px-4 py-3 text-xs text-slate-600">
                        <span className="inline-block px-2 py-0.5 rounded text-[10px] font-bold bg-slate-100 text-slate-700">
                          {s.department_code}
                        </span>
                      </td>

                      {/* Division */}
                      <td className="px-4 py-3 text-xs text-slate-600">
                        {s.division_name}
                      </td>

                      {/* Conducted */}
                      <td className="px-4 py-3 text-center font-medium text-slate-700 text-xs">
                        {s.total_conducted}
                      </td>

                      {/* Attended */}
                      <td className="px-4 py-3 text-center font-medium text-slate-700 text-xs">
                        {s.total_attended}
                      </td>

                      {/* Attendance % */}
                      <td className="px-4 py-3 text-right">
                        <span className="font-extrabold text-xs text-rose-700">
                          {s.attendance_pct.toFixed(1)}%
                        </span>
                      </td>

                      {/* Parent Contact Verification */}
                      <td className="px-4 py-3 text-center">
                        {s.has_parent_email ? (
                          <span
                            className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-50 text-emerald-800 border border-emerald-200"
                            title={s.parent_email || 'Verified parent email'}
                          >
                            <CheckCircle2 className="h-3 w-3 text-emerald-600" /> Verified
                          </span>
                        ) : (
                          <span
                            className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-50 text-amber-800 border border-amber-200"
                            title="No parent contact email recorded"
                          >
                            <AlertTriangle className="h-3 w-3 text-amber-600" /> Missing
                          </span>
                        )}
                      </td>

                      {/* Intervention Notice Badge */}
                      <td className="px-4 py-3 text-center">
                        {(s.interventions_count || 0) > 0 ? (
                          <span
                            className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-blue-50 text-blue-800 border border-blue-200"
                            title={`Last notified: ${s.last_intervention_at ? new Date(s.last_intervention_at).toLocaleDateString() : 'Yes'}`}
                          >
                            <Mail className="h-3 w-3 text-blue-600" />
                            {s.interventions_count} Sent
                          </span>
                        ) : (
                          <span className="inline-block px-2 py-0.5 rounded-full text-[10px] font-medium text-slate-400 bg-slate-100">
                            None
                          </span>
                        )}
                      </td>

                      {/* Actions Column */}
                      <td className="px-4 py-3 text-right">
                        <div className="flex items-center justify-end gap-1.5">
                          <Button
                            variant="primary"
                            onClick={() => handleOpenStudentModal(s.student_id)}
                            className="text-[11px] py-1 px-2.5 h-7 flex items-center gap-1 font-bold bg-blue-600 hover:bg-blue-700 text-white"
                          >
                            <Mail className="h-3 w-3" />
                            Intervene
                          </Button>

                          {s.has_parent_email ? (
                            <Button
                              variant="secondary"
                              onClick={() => handleQuickContact(s.student_id, 'PARENT')}
                              title="Quick dispatch to Parent"
                              className="text-[11px] py-1 px-2 h-7"
                            >
                              Parent
                            </Button>
                          ) : (
                            <Button
                              variant="secondary"
                              onClick={() => handleQuickContact(s.student_id, 'STUDENT')}
                              title="Quick dispatch to Student"
                              className="text-[11px] py-1 px-2 h-7"
                            >
                              Student
                            </Button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* 1. Comprehensive Student Intervention Modal */}
      <StudentInterventionModal
        isOpen={isStudentModalOpen}
        onClose={() => setIsStudentModalOpen(false)}
        studentId={activeStudentId}
        onOpenComposer={handleOpenComposerFromModal}
        onInterventionSuccess={handleInterventionSentSuccess}
      />

      {/* 2. Interactive Notice Composer Modal */}
      <InterventionComposerModal
        isOpen={isComposerOpen}
        onClose={() => setIsComposerOpen(false)}
        context={composerContext}
        initialContact={composerContact}
        initialTemplate={composerTemplate}
        initialSubjectId={composerSubjectId}
        onSuccess={handleInterventionSentSuccess}
      />

      {/* 3. Batch / Mass Intervention Modal */}
      <BulkInterventionModal
        isOpen={isBulkModalOpen}
        onClose={() => setIsBulkModalOpen(false)}
        selectedDefaulters={selectedDefaultersList}
        onSuccess={handleInterventionSentSuccess}
      />

      {/* 4. Complete Intervention Audit History Modal */}
      <InterventionHistoryModal
        isOpen={isHistoryModalOpen}
        onClose={() => setIsHistoryModalOpen(false)}
      />
    </div>
  );
}
