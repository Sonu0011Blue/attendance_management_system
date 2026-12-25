import React, { useState, useEffect } from 'react';
import {
  X,
  AlertTriangle,
  Send,
  UploadCloud,
  FileText,
  Lock,
  Search,
} from 'lucide-react';
import { Button } from '../../../components/ui';
import { useToast } from '../../../components/Toast';
import {
  escalationsApi,
  type EligibleStudent,
  type CreateEscalationPayload,
} from '../../../lib/api';

interface CreateEscalationModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSuccess: (caseId: number) => void;
  initialStudentId?: number;
  initialStudentName?: string;
  initialRollNumber?: string;
}

const CATEGORIES = [
  { value: 'ATTENDANCE_DEFICIT', label: 'Attendance Below 75% Threshold' },
  { value: 'REPEATED_ABSENCE', label: 'Repeated Consecutive Absences' },
  { value: 'SUDDEN_DETERIORATION', label: 'Sudden Deterioration in Attendance' },
  { value: 'DISPUTED_RECORD', label: 'Incomplete or Disputed Attendance Record' },
  { value: 'ACADEMIC_DIFFICULTY', label: 'Academic Difficulty & Falling Behind' },
  { value: 'BEHAVIORAL_CONCERN', label: 'Disciplinary or Behavioral Concern' },
  { value: 'PARENTAL_UNRESPONSIVENESS', label: 'Parent / Guardian Unresponsiveness' },
  { value: 'HOD_INTERVENTION_REQUIRED', label: 'Direct HOD Intervention Required' },
  { value: 'OTHER', label: 'Other Academic Concern' },
];

const SEVERITIES: Array<{ value: 'LOW' | 'MEDIUM' | 'HIGH' | 'URGENT'; label: string; sla: string; color: string }> = [
  { value: 'LOW', label: 'Low Priority', sla: '7 business days', color: 'bg-slate-100 text-slate-700 border-slate-300' },
  { value: 'MEDIUM', label: 'Medium Priority', sla: '5 business days', color: 'bg-blue-50 text-blue-700 border-blue-200' },
  { value: 'HIGH', label: 'High Priority', sla: '3 business days', color: 'bg-amber-50 text-amber-800 border-amber-300' },
  { value: 'URGENT', label: 'Urgent Escalation', sla: '48 hours SLA', color: 'bg-rose-50 text-rose-700 border-rose-300' },
];

export default function CreateEscalationModal({
  isOpen,
  onClose,
  onSuccess,
  initialStudentId,
  initialStudentName,
  initialRollNumber,
}: CreateEscalationModalProps) {
  const [students, setStudents] = useState<EligibleStudent[]>([]);
  const [loadingStudents, setLoadingStudents] = useState(false);
  const [studentSearch, setStudentSearch] = useState('');
  const [selectedStudent, setSelectedStudent] = useState<EligibleStudent | null>(null);

  const [category, setCategory] = useState('ATTENDANCE_DEFICIT');
  const [severity, setSeverity] = useState<'LOW' | 'MEDIUM' | 'HIGH' | 'URGENT'>('HIGH');
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [actionsAttempted, setActionsAttempted] = useState('');
  const [recommendedAction, setRecommendedAction] = useState('');
  const [recipientRole, setRecipientRole] = useState<'TEACHER' | 'FACULTY_ADVISER' | 'HOD' | 'PRINCIPAL'>('HOD');
  const [isConfidential, setIsConfidential] = useState(false);

  // Evidence file
  const [attachmentFile, setAttachmentFile] = useState<File | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const toast = useToast();
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    setError(null);

    // If initial student provided
    if (initialStudentId) {
      setSelectedStudent({
        id: initialStudentId,
        full_name: initialStudentName || 'Selected Student',
        roll_number: initialRollNumber || '',
        last_4_prn: '',
        department_id: null,
        department_name: '',
        division_id: null,
        division_name: '',
      });
    }

    // Fetch eligible students
    setLoadingStudents(true);
    escalationsApi
      .getEligibleStudents({ limit: 50 })
      .then((res) => {
        if (res.data) setStudents(res.data);
      })
      .finally(() => setLoadingStudents(false));
  }, [isOpen, initialStudentId, initialStudentName, initialRollNumber]);

  if (!isOpen) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedStudent) {
      setError('Please select a student to escalate.');
      return;
    }
    if (!title.trim() || !description.trim()) {
      setError('Please provide a title and detailed description of the concern.');
      return;
    }

    setSubmitting(true);
    setError(null);

    try {
      const payload: CreateEscalationPayload = {
        student_id: selectedStudent.id,
        division_id: selectedStudent.division_id,
        concern_category: category,
        severity,
        title: title.trim(),
        description: description.trim(),
        actions_attempted: actionsAttempted.trim(),
        recommended_action: recommendedAction.trim(),
        intended_recipient_role: recipientRole,
        is_confidential: isConfidential,
      };

      const res = await escalationsApi.createCase(payload);
      if (res.error || !res.data) {
        throw new Error(res.error?.message || 'Failed to create escalation case.');
      }

      const caseId = res.data.id;

      // Upload file attachment if present
      if (attachmentFile) {
        const formData = new FormData();
        formData.append('file', attachmentFile);
        formData.append('description', 'Supporting evidence attached during case creation.');
        formData.append('is_confidential', String(isConfidential));
        const uploaded = await escalationsApi.uploadAttachment(caseId, formData);
        if (!uploaded.ok) toast(`Case created, but the file was not attached: ${uploaded.error?.message || 'upload failed'}`, 'warning');
      }

      onSuccess(caseId);
      onClose();
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Error creating escalation case.';
      setError(msg);
    } finally {
      setSubmitting(false);
    }
  };

  const filteredStudents = students.filter(
    (s) =>
      s.full_name.toLowerCase().includes(studentSearch.toLowerCase()) ||
      s.roll_number.toLowerCase().includes(studentSearch.toLowerCase())
  );

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-6 bg-slate-950/70 backdrop-blur-xs animate-in fade-in duration-150">
      <div
        className="flex flex-col w-full max-w-3xl max-h-[92vh] bg-white rounded-2xl shadow-2xl border border-slate-200 overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between border-b border-slate-200 px-6 py-4 bg-slate-50/90 shrink-0">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-rose-600 text-white shadow-xs">
              <AlertTriangle className="h-5 w-5" />
            </div>
            <div>
              <h2 className="text-base sm:text-lg font-bold text-slate-900 leading-snug">
                Raise Academic Concern / Student Escalation
              </h2>
              <p className="text-xs text-slate-500">
                Initiate a formal, auditable case routed through the academic hierarchy.
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-200/60 transition-colors"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Content */}
        <form onSubmit={handleSubmit} className="flex-1 overflow-y-auto p-6 space-y-5">
          {error && (
            <div className="p-3.5 rounded-xl bg-rose-50 border border-rose-200 text-xs text-rose-700 flex items-center gap-2">
              <AlertTriangle className="h-4 w-4 shrink-0 text-rose-600" />
              <span>{error}</span>
            </div>
          )}

          {/* Student Selection */}
          <div>
            <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider mb-1.5">
              Target Student <span className="text-rose-500">*</span>
            </label>
            {selectedStudent ? (
              <div className="flex items-center justify-between p-3 rounded-xl bg-blue-50/80 border border-blue-200">
                <div>
                  <div className="text-sm font-bold text-slate-900">
                    {selectedStudent.full_name} ({selectedStudent.roll_number})
                  </div>
                  <div className="text-xs text-slate-600">
                    {selectedStudent.department_name} {selectedStudent.division_name && `• ${selectedStudent.division_name}`}
                  </div>
                </div>
                {!initialStudentId && (
                  <Button
                    type="button"
                    variant="secondary"
                    className="text-xs py-1 px-2.5 h-7"
                    onClick={() => setSelectedStudent(null)}
                  >
                    Change
                  </Button>
                )}
              </div>
            ) : (
              <div className="space-y-2">
                <div className="relative">
                  <Search className="absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
                  <input
                    type="text"
                    value={studentSearch}
                    onChange={(e) => setStudentSearch(e.target.value)}
                    placeholder="Search by student name or roll number..."
                    className="w-full pl-9 pr-3 py-2 text-xs rounded-xl border border-slate-300 focus:outline-none focus:ring-2 focus:ring-blue-500"
                  />
                </div>
                <div className="max-h-36 overflow-y-auto rounded-xl border border-slate-200 divide-y divide-slate-100 bg-white shadow-inner">
                  {loadingStudents ? (
                    <div className="p-3 text-xs text-slate-400 text-center">Loading authorized students...</div>
                  ) : filteredStudents.length === 0 ? (
                    <div className="p-3 text-xs text-slate-400 text-center">No matching students found</div>
                  ) : (
                    filteredStudents.map((s) => (
                      <button
                        key={s.id}
                        type="button"
                        onClick={() => setSelectedStudent(s)}
                        className="w-full text-left px-3.5 py-2 hover:bg-blue-50/60 flex items-center justify-between transition-colors"
                      >
                        <div>
                          <span className="text-xs font-bold text-slate-900">{s.full_name}</span>
                          <span className="text-xs text-slate-500 ml-2">({s.roll_number})</span>
                        </div>
                        <span className="text-xs text-slate-400">{s.division_name}</span>
                      </button>
                    ))
                  )}
                </div>
              </div>
            )}
          </div>

          {/* Category & Severity Grid */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider mb-1.5">
                Concern Category <span className="text-rose-500">*</span>
              </label>
              <select
                value={category}
                onChange={(e) => setCategory(e.target.value)}
                className="w-full px-3 py-2 text-xs rounded-xl border border-slate-300 bg-white focus:outline-none focus:ring-2 focus:ring-blue-500"
              >
                {CATEGORIES.map((c) => (
                  <option key={c.value} value={c.value}>
                    {c.label}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider mb-1.5">
                Initial Routing Recipient <span className="text-rose-500">*</span>
              </label>
              <select
                value={recipientRole}
                onChange={(e) => setRecipientRole(e.target.value as any)}
                className="w-full px-3 py-2 text-xs rounded-xl border border-slate-300 bg-white focus:outline-none focus:ring-2 focus:ring-blue-500"
              >
                <option value="HOD">Head of Department (HOD) - Standard</option>
                <option value="FACULTY_ADVISER">Class Coordinator / Faculty Adviser</option>
                <option value="PRINCIPAL">Principal / Institutional Authority (Direct Urgent)</option>
              </select>
            </div>
          </div>

          {/* Severity Badges */}
          <div>
            <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider mb-1.5">
              Severity & Target Resolution SLA
            </label>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
              {SEVERITIES.map((s) => (
                <button
                  type="button"
                  key={s.value}
                  onClick={() => setSeverity(s.value)}
                  className={`p-2.5 rounded-xl border text-left transition-all ${
                    severity === s.value
                      ? `${s.color} ring-2 ring-blue-500 shadow-xs font-bold`
                      : 'bg-white border-slate-200 text-slate-600 hover:border-slate-300'
                  }`}
                >
                  <div className="text-xs font-bold">{s.label}</div>
                  <div className="text-[10px] opacity-75">{s.sla}</div>
                </button>
              ))}
            </div>
          </div>

          {/* Title */}
          <div>
            <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider mb-1.5">
              Concern Summary Title <span className="text-rose-500">*</span>
            </label>
            <input
              type="text"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="e.g. Critical attendance deficit and missing tutorial marks..."
              className="w-full px-3 py-2 text-xs rounded-xl border border-slate-300 focus:outline-none focus:ring-2 focus:ring-blue-500 font-medium"
            />
          </div>

          {/* Detailed Description */}
          <div>
            <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider mb-1.5">
              Factual Observations & Description <span className="text-rose-500">*</span>
            </label>
            <textarea
              rows={3}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Provide specific dates, missing lectures, observable patterns, or academic milestones missed..."
              className="w-full px-3 py-2 text-xs rounded-xl border border-slate-300 focus:outline-none focus:ring-2 focus:ring-blue-500 leading-relaxed"
            />
          </div>

          {/* Actions Attempted & Recommended */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider mb-1.5">
                Actions Already Attempted
              </label>
              <textarea
                rows={2}
                value={actionsAttempted}
                onChange={(e) => setActionsAttempted(e.target.value)}
                placeholder="e.g. Informal reminder on 14th Oct, verbal warning after lecture..."
                className="w-full px-3 py-2 text-xs rounded-xl border border-slate-300 focus:outline-none focus:ring-2 focus:ring-blue-500 text-xs"
              />
            </div>
            <div>
              <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider mb-1.5">
                Recommended Departmental Action
              </label>
              <textarea
                rows={2}
                value={recommendedAction}
                onChange={(e) => setRecommendedAction(e.target.value)}
                placeholder="e.g. Parental summons, remedial classes, official debarment warning..."
                className="w-full px-3 py-2 text-xs rounded-xl border border-slate-300 focus:outline-none focus:ring-2 focus:ring-blue-500 text-xs"
              />
            </div>
          </div>

          {/* File Attachment & Confidentiality */}
          <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200/80 space-y-3">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <FileText className="h-4 w-4 text-slate-500" />
                <span className="text-xs font-bold text-slate-800">Optional Evidence Document</span>
              </div>
              <label className="inline-flex items-center gap-1.5 text-xs text-slate-600 cursor-pointer">
                <input
                  type="checkbox"
                  checked={isConfidential}
                  onChange={(e) => setIsConfidential(e.target.checked)}
                  className="rounded text-blue-600 focus:ring-blue-500 h-3.5 w-3.5"
                />
                <Lock className="h-3.5 w-3.5 text-amber-600" />
                <span className="font-semibold text-slate-700">Confidential Case (HOD/Principal Only)</span>
              </label>
            </div>

            <div className="flex items-center gap-3">
              <label className="cursor-pointer inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-300 bg-white text-xs font-bold text-slate-700 hover:bg-slate-100 shadow-2xs">
                <UploadCloud className="h-3.5 w-3.5 text-blue-600" />
                Browse Document
                <input
                  type="file"
                  className="hidden"
                  accept=".pdf,.png,.jpg,.jpeg,.doc,.docx"
                  onChange={(e) => setAttachmentFile(e.target.files?.[0] || null)}
                />
              </label>
              {attachmentFile ? (
                <div className="text-xs text-slate-700 flex items-center gap-2 font-medium">
                  <span>{attachmentFile.name} ({(attachmentFile.size / 1024).toFixed(1)} KB)</span>
                  <button
                    type="button"
                    onClick={() => setAttachmentFile(null)}
                    className="text-rose-500 hover:text-rose-700 font-bold"
                  >
                    Remove
                  </button>
                </div>
              ) : (
                <span className="text-xs text-slate-400">PDF, PNG, JPG or DOC up to 10MB</span>
              )}
            </div>
          </div>

          {/* Footer Controls */}
          <div className="pt-2 border-t border-slate-200 flex items-center justify-between">
            <Button type="button" variant="secondary" onClick={onClose} disabled={submitting}>
              Cancel
            </Button>
            <Button
              type="submit"
              variant="primary"
              disabled={submitting}
              className="bg-rose-600 hover:bg-rose-700 text-white flex items-center gap-2 text-xs py-2 px-5 font-bold shadow-xs"
            >
              <Send className="h-4 w-4" />
              {submitting ? 'Submitting Case...' : 'Submit Escalation Case'}
            </Button>
          </div>
        </form>
      </div>
    </div>
  );
}
