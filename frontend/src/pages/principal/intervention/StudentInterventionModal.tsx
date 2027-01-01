import { useState, useEffect } from 'react';
import {
  X,
  Mail,
  User,
  Users,
  Shield,
  AlertTriangle,
  CheckCircle2,
  Clock,
  BookOpen,
  Send,
  RefreshCw,
  PhoneCall,
  History,
  Info,
  ShieldAlert,
} from 'lucide-react';
import {
  notificationsApi,
  StudentInterventionContext,
  InterventionContact,
} from '../../../lib/api';
import { Button, Banner } from '../../../components/ui';
import CreateEscalationModal from '../../shared/escalations/CreateEscalationModal';

interface StudentInterventionModalProps {
  isOpen: boolean;
  onClose: () => void;
  studentId: number | null;
  onOpenComposer: (contact: InterventionContact, defaultTemplate?: string, subjectId?: number) => void;
  onInterventionSuccess?: () => void;
}

export default function StudentInterventionModal({
  isOpen,
  onClose,
  studentId,
  onOpenComposer,
}: StudentInterventionModalProps) {
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [context, setContext] = useState<StudentInterventionContext | null>(null);
  const [selectedTab, setSelectedTab] = useState<'contacts' | 'subjects' | 'history'>('contacts');
  const [isEscalateOpen, setIsEscalateOpen] = useState(false);

  const fetchContext = async () => {
    if (!studentId) return;
    setLoading(true);
    setError(null);
    try {
      const res = await notificationsApi.getStudentInterventionContext(studentId);
      if (res.ok && res.data) {
        setContext(res.data);
      } else {
        setError(res.error?.message || 'Failed to load student intervention context.');
      }
    } catch (err: any) {
      setError(err.message || 'Failed to connect to intervention service.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (isOpen && studentId) {
      fetchContext();
      setSelectedTab('contacts');
    } else {
      setContext(null);
    }
  }, [isOpen, studentId]);

  if (!isOpen) return null;

  const student = context?.student;
  const attendance = context?.attendance;
  const contacts = context?.contacts;
  const subjects = context?.subjects || [];
  const history = context?.prior_interventions || [];

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-6 bg-slate-950/70 backdrop-blur-xs animate-in fade-in duration-150">
      <div
        className="flex flex-col w-full max-w-4xl max-h-[92vh] bg-white rounded-2xl shadow-2xl border border-slate-200 overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between border-b border-slate-200 px-6 py-4 bg-slate-50/90 shrink-0">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-blue-100 text-blue-700">
              <Mail className="h-5 w-5" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h2 className="text-lg font-bold text-slate-900 leading-snug">
                  Attendance Intervention & Communication
                </h2>
                {attendance?.is_deficient && (
                  <span className="rounded-full bg-rose-100 px-2 py-0.5 text-xs font-bold text-rose-800 border border-rose-200">
                    Defaulter Flagged
                  </span>
                )}
              </div>
              <p className="text-xs text-slate-500 mt-0.5">
                Authoritative compliance profile and role-based statutory notification channels
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <button
              onClick={fetchContext}
              disabled={loading}
              className="rounded-lg p-2 text-slate-400 hover:bg-slate-200 hover:text-slate-700 transition-colors"
              title="Refresh student data"
            >
              <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />
            </button>
            <button
              onClick={onClose}
              className="rounded-lg p-2 text-slate-400 hover:bg-slate-200 hover:text-slate-700 transition-colors"
            >
              <X className="h-5 w-5" />
            </button>
          </div>
        </div>

        {/* Content Container */}
        <div className="flex-1 overflow-y-auto p-6 space-y-6">
          {loading ? (
            <div className="flex min-h-[300px] flex-col items-center justify-center gap-3">
              <div className="h-8 w-8 animate-spin rounded-full border-4 border-blue-600 border-t-transparent" />
              <p className="text-sm font-medium text-slate-500">
                Retrieving authoritative student record & calculating statutory figures...
              </p>
            </div>
          ) : error || !student || !attendance ? (
            <Banner tone="red">{error || 'Could not load student information.'}</Banner>
          ) : (
            <>
              {/* Student Identification Banner */}
              <div className="rounded-xl border border-slate-200 bg-gradient-to-r from-slate-50 via-white to-slate-50 p-4 shadow-xs">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                  <div className="space-y-1">
                    <div className="flex items-center gap-2">
                      <span className="font-mono text-sm font-extrabold text-blue-900 bg-blue-50 px-2.5 py-0.5 rounded border border-blue-200">
                        {student.roll_number}
                      </span>
                      <h3 className="text-base font-bold text-slate-900">{student.full_name}</h3>
                      <span className="text-xs text-slate-400 font-mono" title={`Full PRN: ${student.prn}`}>
                        (PRN: ...{student.last_4_prn})
                      </span>
                    </div>
                    <p className="text-xs text-slate-600">
                      {student.department_name} ({student.department_code}) · {student.division_name} · {student.program_name} · {student.batch}
                    </p>
                  </div>

                  <div className="flex items-center gap-3 sm:border-l sm:border-slate-200 sm:pl-4">
                    <div className="text-right">
                      <div className="text-xs text-slate-500 font-medium">Statutory Compliance</div>
                      <div className="text-xl font-extrabold text-rose-700">
                        {attendance.overall_percentage.toFixed(1)}%
                      </div>
                    </div>
                    <div className="text-xs text-slate-400">
                      Min: {attendance.statutory_threshold.toFixed(0)}%
                    </div>
                  </div>
                </div>

                {attendance.is_provisional && (
                  <div className="mt-3 flex items-start gap-2 rounded-lg bg-amber-50 p-2.5 text-xs text-amber-800 border border-amber-200">
                    <Info className="h-4 w-4 shrink-0 text-amber-600 mt-0.5" />
                    <span>{attendance.provisional_note || 'Provisional calculation: some scheduled sessions have unrecorded rosters.'}</span>
                  </div>
                )}
              </div>

              {/* Attendance KPI Cards */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <div className="rounded-xl border border-slate-200 bg-white p-3 shadow-xs">
                  <div className="text-xs font-semibold text-slate-500">Conducted Sessions</div>
                  <div className="mt-1 text-2xl font-bold text-slate-900">{attendance.total_conducted}</div>
                  <div className="text-[11px] text-slate-400">All lectures & labs</div>
                </div>

                <div className="rounded-xl border border-slate-200 bg-white p-3 shadow-xs">
                  <div className="text-xs font-semibold text-slate-500">Attended Sessions</div>
                  <div className="mt-1 text-2xl font-bold text-emerald-600">{attendance.total_attended}</div>
                  <div className="text-[11px] text-slate-400">Marked present</div>
                </div>

                <div className="rounded-xl border border-slate-200 bg-white p-3 shadow-xs">
                  <div className="text-xs font-semibold text-slate-500">Attendance Deficit</div>
                  <div className="mt-1 text-2xl font-bold text-rose-600">
                    -{attendance.gap_percentage.toFixed(1)}%
                  </div>
                  <div className="text-[11px] text-slate-400">Below 75.0% statutory mark</div>
                </div>

                <div className="rounded-xl border border-blue-200 bg-blue-50/50 p-3 shadow-xs">
                  <div className="text-xs font-semibold text-blue-900">Recovery Required</div>
                  <div className="mt-1 text-2xl font-bold text-blue-700">
                    {attendance.recovery_lectures_needed} classes
                  </div>
                  <div className="text-[11px] text-blue-600">Consecutive attendance to regain ≥75%</div>
                </div>
              </div>

              {/* Navigation Tabs */}
              <div className="border-b border-slate-200 flex gap-6">
                <button
                  onClick={() => setSelectedTab('contacts')}
                  className={`pb-2.5 text-xs font-bold transition-colors border-b-2 flex items-center gap-1.5 ${
                    selectedTab === 'contacts'
                      ? 'border-blue-600 text-blue-700'
                      : 'border-transparent text-slate-500 hover:text-slate-800'
                  }`}
                >
                  <Users className="h-4 w-4" />
                  Verified Contacts ({contacts ? '6 Roles' : '0'})
                </button>
                <button
                  onClick={() => setSelectedTab('subjects')}
                  className={`pb-2.5 text-xs font-bold transition-colors border-b-2 flex items-center gap-1.5 ${
                    selectedTab === 'subjects'
                      ? 'border-blue-600 text-blue-700'
                      : 'border-transparent text-slate-500 hover:text-slate-800'
                  }`}
                >
                  <BookOpen className="h-4 w-4" />
                  Course Breakdown ({subjects.length})
                </button>
                <button
                  onClick={() => setSelectedTab('history')}
                  className={`pb-2.5 text-xs font-bold transition-colors border-b-2 flex items-center gap-1.5 ${
                    selectedTab === 'history'
                      ? 'border-blue-600 text-blue-700'
                      : 'border-transparent text-slate-500 hover:text-slate-800'
                  }`}
                >
                  <History className="h-4 w-4" />
                  Notice History ({history.length})
                </button>
              </div>

              {/* Tab 1: Contacts Matrix */}
              {selectedTab === 'contacts' && contacts && (
                <div className="space-y-4">
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    {/* Contact 1: Parent / Legal Guardian */}
                    <div className={`rounded-xl border p-4 transition-all ${
                      contacts.parent.available
                        ? 'border-emerald-200 bg-emerald-50/20'
                        : 'border-amber-200 bg-amber-50/20'
                    }`}>
                      <div className="flex items-start justify-between">
                        <div className="flex items-center gap-2">
                          <div className={`p-2 rounded-lg ${
                            contacts.parent.available ? 'bg-emerald-100 text-emerald-700' : 'bg-amber-100 text-amber-700'
                          }`}>
                            <Users className="h-4 w-4" />
                          </div>
                          <div>
                            <span className="text-xs font-bold text-slate-900">{contacts.parent.label}</span>
                            <div className="text-[11px] text-slate-500">{contacts.parent.name}</div>
                          </div>
                        </div>
                        {contacts.parent.available ? (
                          <span className="text-[10px] font-bold bg-emerald-100 text-emerald-800 px-2 py-0.5 rounded-full flex items-center gap-1">
                            <CheckCircle2 className="h-3 w-3" /> Verified
                          </span>
                        ) : (
                          <span className="text-[10px] font-bold bg-amber-100 text-amber-800 px-2 py-0.5 rounded-full flex items-center gap-1">
                            <AlertTriangle className="h-3 w-3" /> Unavailable
                          </span>
                        )}
                      </div>

                      <div className="mt-3 text-xs">
                        {contacts.parent.available ? (
                          <div className="space-y-1">
                            <div className="font-mono text-slate-700 flex items-center gap-1.5">
                              <Mail className="h-3 w-3 text-slate-400" />
                              {contacts.parent.email}
                            </div>
                            {contacts.parent.phone && (
                              <div className="text-slate-500 text-[11px] flex items-center gap-1.5">
                                <PhoneCall className="h-3 w-3 text-slate-400" />
                                {contacts.parent.phone}
                              </div>
                            )}
                          </div>
                        ) : (
                          <p className="text-amber-700 text-[11px]">
                            {contacts.parent.missing_reason || 'No verified parent/guardian email found in student profile.'}
                          </p>
                        )}
                      </div>

                      <div className="mt-4 pt-3 border-t border-slate-100 flex items-center justify-between">
                        <span className="text-[11px] text-slate-400">Statutory Defaulter Notice</span>
                        <Button
                          variant={contacts.parent.available ? 'primary' : 'secondary'}
                          disabled={!contacts.parent.available}
                          onClick={() => onOpenComposer(contacts.parent, 'PARENT_ALERT')}
                          className="text-xs py-1 px-3 flex items-center gap-1.5"
                        >
                          <Send className="h-3 w-3" />
                          Compose Alert
                        </Button>
                      </div>
                    </div>

                    {/* Contact 2: Student */}
                    <div className="rounded-xl border border-blue-200 bg-blue-50/20 p-4">
                      <div className="flex items-start justify-between">
                        <div className="flex items-center gap-2">
                          <div className="p-2 rounded-lg bg-blue-100 text-blue-700">
                            <User className="h-4 w-4" />
                          </div>
                          <div>
                            <span className="text-xs font-bold text-slate-900">{contacts.student.label}</span>
                            <div className="text-[11px] text-slate-500">{contacts.student.name}</div>
                          </div>
                        </div>
                        <span className="text-[10px] font-bold bg-blue-100 text-blue-800 px-2 py-0.5 rounded-full flex items-center gap-1">
                          <CheckCircle2 className="h-3 w-3" /> Institutional
                        </span>
                      </div>

                      <div className="mt-3 text-xs font-mono text-slate-700 flex items-center gap-1.5">
                        <Mail className="h-3 w-3 text-slate-400" />
                        {contacts.student.email}
                      </div>

                      <div className="mt-4 pt-3 border-t border-slate-100 flex items-center justify-between">
                        <span className="text-[11px] text-slate-400">Student Deficiency Warning</span>
                        <Button
                          variant="secondary"
                          onClick={() => onOpenComposer(contacts.student, 'STUDENT_WARNING')}
                          className="text-xs py-1 px-3 flex items-center gap-1.5"
                        >
                          <Send className="h-3 w-3" />
                          Send Warning
                        </Button>
                      </div>
                    </div>

                    {/* Contact 3: Class Coordinator */}
                    <div className="rounded-xl border border-slate-200 bg-white p-4">
                      <div className="flex items-start justify-between">
                        <div className="flex items-center gap-2">
                          <div className="p-2 rounded-lg bg-indigo-100 text-indigo-700">
                            <Shield className="h-4 w-4" />
                          </div>
                          <div>
                            <span className="text-xs font-bold text-slate-900">{contacts.class_coordinator.label}</span>
                            <div className="text-[11px] text-slate-500">{contacts.class_coordinator.name}</div>
                          </div>
                        </div>
                        {contacts.class_coordinator.available ? (
                          <span className="text-[10px] font-bold bg-slate-100 text-slate-700 px-2 py-0.5 rounded-full">
                            Assigned
                          </span>
                        ) : (
                          <span className="text-[10px] font-bold bg-amber-100 text-amber-800 px-2 py-0.5 rounded-full">
                            Pending
                          </span>
                        )}
                      </div>

                      <div className="mt-3 text-xs font-mono text-slate-700">
                        {contacts.class_coordinator.email || 'No email assigned'}
                      </div>

                      <div className="mt-4 pt-3 border-t border-slate-100 flex items-center justify-between">
                        <span className="text-[11px] text-slate-400">Mentorship Advisory</span>
                        <Button
                          variant="secondary"
                          disabled={!contacts.class_coordinator.available}
                          onClick={() => onOpenComposer(contacts.class_coordinator, 'COORDINATOR_NOTICE')}
                          className="text-xs py-1 px-3 flex items-center gap-1.5"
                        >
                          <Send className="h-3 w-3" />
                          Notify Coordinator
                        </Button>
                      </div>
                    </div>

                    {/* Contact 4: HOD */}
                    <div className="rounded-xl border border-slate-200 bg-white p-4">
                      <div className="flex items-start justify-between">
                        <div className="flex items-center gap-2">
                          <div className="p-2 rounded-lg bg-amber-100 text-amber-700">
                            <Shield className="h-4 w-4" />
                          </div>
                          <div>
                            <span className="text-xs font-bold text-slate-900">{contacts.hod.label}</span>
                            <div className="text-[11px] text-slate-500">{contacts.hod.name}</div>
                          </div>
                        </div>
                        <span className="text-[10px] font-bold bg-slate-100 text-slate-700 px-2 py-0.5 rounded-full">
                          Executive
                        </span>
                      </div>

                      <div className="mt-3 text-xs font-mono text-slate-700">
                        {contacts.hod.email || 'No HOD email found'}
                      </div>

                      <div className="mt-4 pt-3 border-t border-slate-100 flex items-center justify-between">
                        <span className="text-[11px] text-slate-400">Department Escalation</span>
                        <Button
                          variant="secondary"
                          disabled={!contacts.hod.available}
                          onClick={() => onOpenComposer(contacts.hod, 'HOD_ESCALATION')}
                          className="text-xs py-1 px-3 flex items-center gap-1.5"
                        >
                          <Send className="h-3 w-3" />
                          Escalate to HOD
                        </Button>
                      </div>
                    </div>
                  </div>

                  {/* Subject Teachers Grid */}
                  <div className="rounded-xl border border-slate-200 bg-slate-50/60 p-4">
                    <h4 className="text-xs font-bold uppercase tracking-wider text-slate-600 mb-3 flex items-center gap-2">
                      <BookOpen className="h-3.5 w-3.5 text-blue-600" />
                      Deficient Course Subject Teachers
                    </h4>
                    {contacts.teachers.length === 0 ? (
                      <p className="text-xs text-slate-500 italic">No deficient course instructors found or assignments pending.</p>
                    ) : (
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        {contacts.teachers.map((t, idx) => (
                          <div key={idx} className="bg-white rounded-lg border border-slate-200 p-3 flex items-center justify-between">
                            <div>
                              <div className="text-xs font-bold text-slate-900">{t.name}</div>
                              <div className="text-[11px] text-slate-500">{t.subject_code} · {t.subject_name}</div>
                              <div className="text-[10px] font-mono text-slate-400">{t.email}</div>
                            </div>
                            <Button
                              variant="secondary"
                              onClick={() => onOpenComposer(t, 'TEACHER_NOTICE', t.subject_id)}
                              className="text-xs py-1 px-2.5"
                            >
                              Consult
                            </Button>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              )}

              {/* Tab 2: Course Breakdown */}
              {selectedTab === 'subjects' && (
                <div className="space-y-4">
                  <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
                    <table className="w-full text-left text-xs">
                      <thead className="bg-slate-50 border-b border-slate-200 font-semibold text-slate-600 uppercase tracking-wider text-[11px]">
                        <tr>
                          <th className="px-4 py-3">Course Code & Name</th>
                          <th className="px-4 py-3">Instructor</th>
                          <th className="px-4 py-3 text-center">Conducted</th>
                          <th className="px-4 py-3 text-center">Attended</th>
                          <th className="px-4 py-3 text-right">Attendance %</th>
                          <th className="px-4 py-3 text-center">Recovery</th>
                          <th className="px-4 py-3 text-right">Action</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {subjects.map((s) => (
                          <tr key={s.subject_id} className={`hover:bg-slate-50/50 ${s.is_deficient ? 'bg-rose-50/20' : ''}`}>
                            <td className="px-4 py-3">
                              <div className="font-bold text-slate-900">{s.subject_code}</div>
                              <div className="text-[11px] text-slate-500">{s.subject_name} ({s.subject_type})</div>
                            </td>
                            <td className="px-4 py-3 text-slate-700">
                              <div>{s.teacher_name}</div>
                              {s.teacher_email && (
                                <div className="text-[10px] font-mono text-slate-400">{s.teacher_email}</div>
                              )}
                            </td>
                            <td className="px-4 py-3 text-center font-medium">{s.conducted}</td>
                            <td className="px-4 py-3 text-center font-medium">{s.attended}</td>
                            <td className="px-4 py-3 text-right">
                              <span className={`font-bold ${s.is_deficient ? 'text-rose-700' : 'text-emerald-700'}`}>
                                {s.percentage.toFixed(1)}%
                              </span>
                            </td>
                            <td className="px-4 py-3 text-center">
                              {s.is_deficient ? (
                                <span className="text-[11px] font-bold text-amber-700 bg-amber-50 px-2 py-0.5 rounded">
                                  +{s.recovery_lectures} classes
                                </span>
                              ) : (
                                <span className="text-slate-400 text-[11px]">Compliant</span>
                              )}
                            </td>
                            <td className="px-4 py-3 text-right">
                              {s.has_teacher_contact && (
                                <Button
                                  variant="secondary"
                                  onClick={() =>
                                    onOpenComposer(
                                      {
                                        type: 'FACULTY_SUBJECT',
                                        name: s.teacher_name,
                                        email: s.teacher_email,
                                        available: true,
                                        label: `Teacher: ${s.subject_code}`,
                                        description: s.subject_name,
                                        subject_id: s.subject_id,
                                        subject_name: s.subject_name,
                                        subject_code: s.subject_code,
                                      },
                                      'TEACHER_NOTICE',
                                      s.subject_id
                                    )
                                  }
                                  className="text-[11px] py-1 px-2.5"
                                >
                                  Notify
                                </Button>
                              )}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}

              {/* Tab 3: Prior Intervention History */}
              {selectedTab === 'history' && (
                <div className="space-y-4">
                  {history.length === 0 ? (
                    <div className="rounded-xl border border-slate-200 bg-white p-8 text-center">
                      <History className="h-8 w-8 text-slate-300 mx-auto mb-2" />
                      <h4 className="text-sm font-bold text-slate-800">No Prior Interventions Recorded</h4>
                      <p className="text-xs text-slate-500 mt-1">
                        No previous official notices or warnings have been dispatched for this student.
                      </p>
                    </div>
                  ) : (
                    <div className="space-y-3">
                      {history.map((record) => (
                        <div key={record.id} className="rounded-xl border border-slate-200 bg-white p-4 shadow-xs">
                          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-slate-100 pb-2.5 mb-2.5">
                            <div className="flex items-center gap-2">
                              <span className="text-xs font-bold text-slate-900">
                                {record.subject_line}
                              </span>
                              <span className="text-[10px] font-bold bg-blue-50 text-blue-700 px-2 py-0.5 rounded border border-blue-200">
                                {record.recipient_type}
                              </span>
                            </div>
                            <div className="flex items-center gap-3 text-xs text-slate-500">
                              <span className="flex items-center gap-1">
                                <Clock className="h-3 w-3" />
                                {new Date(record.created_at).toLocaleString()}
                              </span>
                              <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${
                                record.status === 'ACCEPTED_BY_PROVIDER' || record.status === 'DELIVERED'
                                  ? 'bg-emerald-100 text-emerald-800'
                                  : 'bg-rose-100 text-rose-800'
                              }`}>
                                {record.status}
                              </span>
                            </div>
                          </div>

                          <div className="text-xs text-slate-600 space-y-1">
                            <div>
                              <span className="font-semibold text-slate-700">Recipient:</span> {record.recipient_name} ({record.recipient_email})
                            </div>
                            <div>
                              <span className="font-semibold text-slate-700">Sender:</span> {record.initiated_by_name} ({record.initiated_by_role})
                            </div>
                            <div>
                              <span className="font-semibold text-slate-700">Attendance Snapshot:</span> {record.attendance_percentage}% ({record.lectures_attended}/{record.lectures_conducted} sessions)
                            </div>
                          </div>

                          <div className="mt-3 bg-slate-50 p-2.5 rounded text-[11px] font-mono text-slate-700 whitespace-pre-wrap max-h-32 overflow-y-auto">
                            {record.message_body}
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </>
          )}
        </div>

        {/* Footer */}
        <div className="flex items-center justify-between border-t border-slate-200 px-6 py-4 bg-slate-50/90 shrink-0">
          <span className="text-xs text-slate-500">
            Audit protected · Transmissions are logged to compliance journal
          </span>
          <div className="flex items-center gap-2">
            <Button
              variant="secondary"
              onClick={() => setIsEscalateOpen(true)}
              className="text-xs py-1.5 px-3 flex items-center gap-1.5 text-rose-700 bg-rose-50 border-rose-200 hover:bg-rose-100 font-bold"
            >
              <ShieldAlert className="h-3.5 w-3.5" />
              Raise Escalation Case
            </Button>
            <Button variant="secondary" onClick={onClose} className="text-xs py-1.5 px-4">
              Close Panel
            </Button>
          </div>
        </div>

        {/* Create Escalation Modal */}
        <CreateEscalationModal
          isOpen={isEscalateOpen}
          onClose={() => setIsEscalateOpen(false)}
          initialStudentId={student?.id}
          initialStudentName={student?.full_name}
          initialRollNumber={student?.roll_number}
          onSuccess={() => {
            setIsEscalateOpen(false);
            fetchContext();
          }}
        />
      </div>
    </div>
  );
}
