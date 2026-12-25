import React, { useState, useEffect } from 'react';
import {
  X,
  AlertTriangle,
  Clock,
  Shield,
  MessageSquare,
  Paperclip,
  CheckCircle2,
  CornerDownRight,
  Send,
  Upload,
  Lock,
  Calendar,
  RotateCcw,
  BookOpen,
} from 'lucide-react';
import { Button } from '../../../components/ui';
import { useToast } from '../../../components/Toast';
import {
  escalationsApi,
  getCurrentUser,
  type EscalationCaseDetail,
} from '../../../lib/api';

interface EscalationDetailModalProps {
  isOpen: boolean;
  onClose: () => void;
  caseId: number | null;
  onCaseUpdated: () => void;
}

export default function EscalationDetailModal({
  isOpen,
  onClose,
  caseId,
  onCaseUpdated,
}: EscalationDetailModalProps) {
  const [caseData, setCaseData] = useState<EscalationCaseDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Active Tab
  const [activeTab, setActiveTab] = useState<'overview' | 'thread' | 'directives' | 'audit'>('overview');

  // Comment state
  const [commentText, setCommentText] = useState('');
  const [isInternalComment, setIsInternalComment] = useState(false);
  const [commentType, setCommentType] = useState('GENERAL');
  const [postingComment, setPostingComment] = useState(false);

  // Attachment upload state
  const [uploadFile, setUploadFile] = useState<File | null>(null);
  const [uploadDesc, setUploadDesc] = useState('');
  const [uploading, setUploading] = useState(false);

  // Action Dialog state
  const [actionDialog, setActionDialog] = useState<{
    type: 'TRANSITION' | 'COMPLETE_DIRECTIVE';
    title: string;
    targetStatus?: string;
    directiveId?: number;
    showDirectiveInput?: boolean;
    showReassign?: boolean;
    showDeadline?: boolean;
    showResolutionOutcome?: boolean;
  } | null>(null);

  const [dialogReason, setDialogReason] = useState('');
  const [dialogDirectiveText, setDialogDirectiveText] = useState('');
  const [dialogActionType, setDialogActionType] = useState('DIRECT_INTERVENTION');
  const [dialogDeadlineDays, setDialogDeadlineDays] = useState<number>(3);
  const [dialogResolutionOutcome, setDialogResolutionOutcome] = useState('INTERVENTION_COMPLETED');
  const [submittingAction, setSubmittingAction] = useState(false);
  const toast = useToast();
  const reportFailure = (res: { error?: { message?: string } | null }) =>
    toast(res.error?.message || 'The server did not accept this action. Nothing was saved.', 'warning');

  const currentUser = getCurrentUser();
  const isPrivileged = currentUser?.role === 'HOD' || currentUser?.role === 'PRINCIPAL' || currentUser?.role === 'ADMIN';

  const fetchDetail = async () => {
    if (!caseId) return;
    setLoading(true);
    setError(null);
    try {
      const res = await escalationsApi.getCase(caseId);
      if (res.data) {
        setCaseData(res.data);
      } else {
        setError(res.error?.message || 'Failed to load escalation case.');
      }
    } catch {
      setError('An unexpected error occurred while loading case details.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (isOpen && caseId) {
      fetchDetail();
      setActiveTab('overview');
      setActionDialog(null);
    }
  }, [isOpen, caseId]);

  if (!isOpen) return null;

  // Handle Comment Submission
  const handleSendComment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!caseId || !commentText.trim()) return;
    setPostingComment(true);
    try {
      const res = await escalationsApi.addComment(caseId, {
        message: commentText.trim(),
        comment_type: commentType,
        is_internal: isInternalComment,
      });
      if (res.data) {
        setCommentText('');
        fetchDetail();
        onCaseUpdated();
      } else {
        reportFailure(res);
      }
    } finally {
      setPostingComment(false);
    }
  };

  // Handle Attachment Upload
  const handleUploadAttachment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!caseId || !uploadFile) return;
    setUploading(true);
    try {
      const formData = new FormData();
      formData.append('file', uploadFile);
      formData.append('description', uploadDesc.trim());
      formData.append('is_confidential', String(isInternalComment));
      const res = await escalationsApi.uploadAttachment(caseId, formData);
      if (res.data) {
        setUploadFile(null);
        setUploadDesc('');
        fetchDetail();
        onCaseUpdated();
      } else {
        reportFailure(res);
      }
    } finally {
      setUploading(false);
    }
  };

  // Handle Action/Transition Submission
  const handleExecuteAction = async () => {
    if (!caseId || !actionDialog) return;
    setSubmittingAction(true);
    try {
      if (actionDialog.type === 'TRANSITION' && actionDialog.targetStatus) {
        const res = await escalationsApi.transitionCase(caseId, {
          new_status: actionDialog.targetStatus,
          reason: dialogReason.trim(),
          directive_text: actionDialog.showDirectiveInput ? dialogDirectiveText.trim() : undefined,
          action_type: actionDialog.showDirectiveInput ? dialogActionType : undefined,
          deadline_days: actionDialog.showDeadline ? dialogDeadlineDays : undefined,
          resolution_outcome: actionDialog.showResolutionOutcome ? dialogResolutionOutcome : undefined,
        });
        if (res.data) {
          setActionDialog(null);
          setDialogReason('');
          setDialogDirectiveText('');
          fetchDetail();
          onCaseUpdated();
        } else {
          reportFailure(res);
        }
      } else if (actionDialog.type === 'COMPLETE_DIRECTIVE' && actionDialog.directiveId) {
        const res = await escalationsApi.completeDirective(actionDialog.directiveId, dialogReason.trim());
        if (res.data) {
          setActionDialog(null);
          setDialogReason('');
          fetchDetail();
          onCaseUpdated();
        } else {
          reportFailure(res);
        }
      }
    } finally {
      setSubmittingAction(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-6 bg-slate-950/70 backdrop-blur-xs animate-in fade-in duration-150">
      <div
        className="flex flex-col w-full max-w-4xl max-h-[94vh] bg-white rounded-2xl shadow-2xl border border-slate-200 overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Modal Top Header */}
        <div className="flex items-center justify-between border-b border-slate-200 px-6 py-4 bg-slate-50/90 shrink-0">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-slate-800 text-white shadow-xs">
              <Shield className="h-5 w-5" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <span className="font-mono text-sm font-bold text-blue-700 bg-blue-50 px-2 py-0.5 rounded-md border border-blue-200">
                  {caseData?.reference_number || 'Loading...'}
                </span>
                {caseData && (
                  <span
                    className={`text-[11px] font-bold px-2 py-0.5 rounded-full border ${
                      caseData.severity === 'URGENT'
                        ? 'bg-rose-50 text-rose-700 border-rose-200'
                        : caseData.severity === 'HIGH'
                        ? 'bg-amber-50 text-amber-800 border-amber-200'
                        : 'bg-blue-50 text-blue-700 border-blue-200'
                    }`}
                  >
                    {caseData.severity_display}
                  </span>
                )}
                {caseData?.is_overdue && (
                  <span className="text-[11px] font-bold px-2 py-0.5 rounded-full bg-red-100 text-red-800 border border-red-300 animate-pulse">
                    OVERDUE
                  </span>
                )}
              </div>
              <h2 className="text-base font-bold text-slate-900 mt-0.5">
                {caseData?.title || 'Academic Escalation Record'}
              </h2>
            </div>
          </div>
          <button
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-200/60 transition-colors"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Tab Navigation */}
        <div className="flex border-b border-slate-200 px-6 bg-white gap-6 shrink-0">
          <button
            onClick={() => setActiveTab('overview')}
            className={`py-3 text-xs font-bold border-b-2 transition-colors flex items-center gap-2 ${
              activeTab === 'overview'
                ? 'border-blue-600 text-blue-600'
                : 'border-transparent text-slate-500 hover:text-slate-800'
            }`}
          >
            <BookOpen className="h-4 w-4" />
            Case Overview & Evidence
          </button>
          <button
            onClick={() => setActiveTab('directives')}
            className={`py-3 text-xs font-bold border-b-2 transition-colors flex items-center gap-2 ${
              activeTab === 'directives'
                ? 'border-blue-600 text-blue-600'
                : 'border-transparent text-slate-500 hover:text-slate-800'
            }`}
          >
            <CornerDownRight className="h-4 w-4" />
            Directives & Actions ({caseData?.directives?.length || 0})
          </button>
          <button
            onClick={() => setActiveTab('thread')}
            className={`py-3 text-xs font-bold border-b-2 transition-colors flex items-center gap-2 ${
              activeTab === 'thread'
                ? 'border-blue-600 text-blue-600'
                : 'border-transparent text-slate-500 hover:text-slate-800'
            }`}
          >
            <MessageSquare className="h-4 w-4" />
            Discussion Thread ({caseData?.comments?.length || 0})
          </button>
          <button
            onClick={() => setActiveTab('audit')}
            className={`py-3 text-xs font-bold border-b-2 transition-colors flex items-center gap-2 ${
              activeTab === 'audit'
                ? 'border-blue-600 text-blue-600'
                : 'border-transparent text-slate-500 hover:text-slate-800'
            }`}
          >
            <Clock className="h-4 w-4" />
            Audit Journal ({caseData?.audit_logs?.length || 0})
          </button>
        </div>

        {/* Modal Main Body */}
        <div className="flex-1 overflow-y-auto p-6">
          {loading ? (
            <div className="py-12 text-center text-xs text-slate-400">Loading comprehensive case details...</div>
          ) : error || !caseData ? (
            <div className="p-4 rounded-xl bg-rose-50 border border-rose-200 text-xs text-rose-700">
              {error || 'Unable to display case data.'}
            </div>
          ) : (
            <div className="space-y-6">
              {/* TAB 1: OVERVIEW */}
              {activeTab === 'overview' && (
                <div className="space-y-5">
                  {/* Student & Academic Context Card */}
                  <div className="grid grid-cols-1 md:grid-cols-3 gap-4 p-4 rounded-xl bg-slate-50 border border-slate-200">
                    <div>
                      <div className="text-[10px] font-bold text-slate-400 uppercase tracking-wider">Student Profile</div>
                      <div className="text-sm font-bold text-slate-900 mt-0.5">{caseData.student_name}</div>
                      <div className="text-xs text-slate-600">
                        Roll: <span className="font-bold">{caseData.student_roll}</span> • PRN: {caseData.last_4_prn}
                      </div>
                    </div>
                    <div>
                      <div className="text-[10px] font-bold text-slate-400 uppercase tracking-wider">Department & Division</div>
                      <div className="text-xs font-bold text-slate-900 mt-0.5">{caseData.department_name}</div>
                      <div className="text-xs text-slate-600">
                        {caseData.division_name || 'Standard Batch'} {caseData.subject_name && `• ${caseData.subject_name}`}
                      </div>
                    </div>
                    <div>
                      <div className="text-[10px] font-bold text-slate-400 uppercase tracking-wider">Current Ownership</div>
                      <div className="text-xs font-bold text-slate-900 mt-0.5">{caseData.current_owner_name}</div>
                      <div className="text-xs text-slate-600">
                        Role: <span className="font-bold text-blue-600">{caseData.current_role}</span> • Status:{' '}
                        <span className="font-bold">{caseData.status_display}</span>
                      </div>
                    </div>
                  </div>

                  {/* Attendance & Stats Snapshot */}
                  {caseData.attendance_percentage !== null && (
                    <div className="p-3.5 rounded-xl bg-amber-50/70 border border-amber-200/80 flex items-center justify-between">
                      <div className="flex items-center gap-3">
                        <AlertTriangle className="h-5 w-5 text-amber-600 shrink-0" />
                        <div>
                          <div className="text-xs font-bold text-amber-900">
                            Statutory Attendance at Time of Case Submission:{' '}
                            <span className="text-sm font-mono font-black">{caseData.attendance_percentage}%</span>
                          </div>
                          <div className="text-[11px] text-amber-700">
                            Attended: {caseData.lectures_attended} / Conducted: {caseData.lectures_conducted} sessions
                          </div>
                        </div>
                      </div>
                      <span className="text-xs font-bold text-amber-800 bg-white/80 px-2.5 py-1 rounded-md border border-amber-300">
                        Statutory 75% Threshold Enforced
                      </span>
                    </div>
                  )}

                  {/* Description & Observations */}
                  <div className="space-y-3">
                    <h3 className="text-xs font-bold text-slate-900 uppercase tracking-wider">
                      Factual Concern Description
                    </h3>
                    <div className="p-4 rounded-xl bg-white border border-slate-200 text-xs text-slate-800 leading-relaxed whitespace-pre-line shadow-2xs">
                      {caseData.description}
                    </div>
                  </div>

                  {/* Actions Attempted & Recommended Action */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200">
                      <div className="text-[10px] font-bold text-slate-400 uppercase tracking-wider mb-1">
                        Actions Already Attempted
                      </div>
                      <p className="text-xs text-slate-700 leading-relaxed">
                        {caseData.actions_attempted || 'No prior informal actions documented.'}
                      </p>
                    </div>
                    <div className="p-3.5 rounded-xl bg-blue-50/50 border border-blue-200">
                      <div className="text-[10px] font-bold text-blue-700 uppercase tracking-wider mb-1">
                        Recommended Next Action
                      </div>
                      <p className="text-xs text-slate-800 leading-relaxed font-medium">
                        {caseData.recommended_action || 'Review and determine formal intervention.'}
                      </p>
                    </div>
                  </div>

                  {/* Resolution Notes if Resolved */}
                  {caseData.status === 'RESOLVED' && (
                    <div className="p-4 rounded-xl bg-emerald-50 border border-emerald-200 space-y-1.5">
                      <div className="flex items-center gap-2 text-xs font-bold text-emerald-800">
                        <CheckCircle2 className="h-4 w-4 text-emerald-600" />
                        Case Resolved by {caseData.resolved_by_name || 'Authority'}
                      </div>
                      <p className="text-xs text-emerald-950 leading-relaxed">
                        {caseData.resolution_notes || 'Case closed with recorded intervention.'}
                      </p>
                      <div className="text-[10px] text-emerald-700 font-bold">
                        Outcome: {caseData.resolution_outcome}
                      </div>
                    </div>
                  )}

                  {/* Supporting Attachments Section */}
                  <div className="space-y-3">
                    <div className="flex items-center justify-between">
                      <h3 className="text-xs font-bold text-slate-900 uppercase tracking-wider">
                        Supporting Evidence Documents
                      </h3>
                    </div>
                    {caseData.attachments.length === 0 ? (
                      <div className="p-4 rounded-xl border border-dashed border-slate-200 text-xs text-slate-400 text-center">
                        No supporting documents attached to this case.
                      </div>
                    ) : (
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        {caseData.attachments.map((att) => (
                          <div
                            key={att.id}
                            className="p-3 rounded-xl border border-slate-200 bg-white flex items-center justify-between shadow-2xs"
                          >
                            <div className="flex items-center gap-2.5 overflow-hidden">
                              <Paperclip className="h-4 w-4 text-blue-600 shrink-0" />
                              <div className="truncate">
                                <div className="text-xs font-bold text-slate-900 truncate">
                                  {att.original_filename}
                                </div>
                                <div className="text-[10px] text-slate-500">
                                  {(att.file_size / 1024).toFixed(1)} KB • by {att.uploaded_by_name}
                                </div>
                              </div>
                            </div>
                            {att.file_url ? (
                              <a
                                href={att.file_url}
                                target="_blank"
                                rel="noreferrer"
                                className="text-xs font-bold text-blue-600 hover:text-blue-800 px-2 py-1 bg-blue-50 rounded"
                              >
                                View
                              </a>
                            ) : (
                              <span className="text-xs text-slate-400">Archived</span>
                            )}
                          </div>
                        ))}
                      </div>
                    )}

                    {/* Upload new attachment form */}
                    <form onSubmit={handleUploadAttachment} className="p-3 rounded-xl bg-slate-50 border border-slate-200 flex flex-wrap items-center gap-3">
                      <label className="cursor-pointer inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-300 bg-white text-xs font-bold text-slate-700 hover:bg-slate-100">
                        <Upload className="h-3.5 w-3.5 text-blue-600" />
                        Choose File
                        <input
                          type="file"
                          className="hidden"
                          onChange={(e) => setUploadFile(e.target.files?.[0] || null)}
                        />
                      </label>
                      <input
                        type="text"
                        value={uploadDesc}
                        onChange={(e) => setUploadDesc(e.target.value)}
                        placeholder="Description (e.g. Medical certificate, signed undertaking)..."
                        className="flex-1 min-w-[200px] text-xs px-3 py-1.5 rounded-lg border border-slate-300 focus:outline-none focus:ring-1 focus:ring-blue-500"
                      />
                      <Button
                        type="submit"
                        variant="secondary"
                        disabled={!uploadFile || uploading}
                        className="text-xs py-1.5 px-3 font-bold"
                      >
                        {uploading ? 'Uploading...' : 'Attach Evidence'}
                      </Button>
                    </form>
                  </div>
                </div>
              )}

              {/* TAB 2: DIRECTIVES & ACTIONS */}
              {activeTab === 'directives' && (
                <div className="space-y-4">
                  <div className="flex items-center justify-between">
                    <div>
                      <h3 className="text-xs font-bold text-slate-900 uppercase tracking-wider">
                        Executive Directives & Assigned Action Items
                      </h3>
                      <p className="text-xs text-slate-500">
                        Downward directives issued by Principal or delegated by HOD to faculty.
                      </p>
                    </div>
                  </div>

                  {caseData.directives.length === 0 ? (
                    <div className="py-8 text-center text-xs text-slate-400 rounded-xl border border-dashed border-slate-200">
                      No directives or action items assigned on this case yet.
                    </div>
                  ) : (
                    <div className="space-y-3">
                      {caseData.directives.map((dir) => (
                        <div
                          key={dir.id}
                          className={`p-4 rounded-xl border ${
                            dir.status === 'COMPLETED'
                              ? 'bg-emerald-50/60 border-emerald-200'
                              : dir.is_overdue
                              ? 'bg-rose-50/70 border-rose-300'
                              : 'bg-white border-slate-200 shadow-2xs'
                          }`}
                        >
                          <div className="flex items-center justify-between">
                            <div className="flex items-center gap-2">
                              <span className="text-xs font-bold px-2 py-0.5 rounded-md bg-blue-100 text-blue-800">
                                {dir.action_type_display}
                              </span>
                              <span className="text-xs text-slate-600">
                                Assigned to: <strong className="text-slate-900">{dir.assigned_to_name}</strong> ({dir.assigned_role})
                              </span>
                            </div>
                            <div className="flex items-center gap-2">
                              <span
                                className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${
                                  dir.status === 'COMPLETED'
                                    ? 'bg-emerald-100 text-emerald-800'
                                    : 'bg-amber-100 text-amber-800'
                                }`}
                              >
                                {dir.status_display}
                              </span>
                              {dir.status === 'PENDING' && (currentUser?.id === dir.assigned_to || isPrivileged) && (
                                <Button
                                  type="button"
                                  variant="primary"
                                  className="text-[11px] py-1 px-2.5 h-7 bg-emerald-600 hover:bg-emerald-700 text-white font-bold"
                                  onClick={() =>
                                    setActionDialog({
                                      type: 'COMPLETE_DIRECTIVE',
                                      title: `Complete Directive: ${dir.action_type_display}`,
                                      directiveId: dir.id,
                                    })
                                  }
                                >
                                  Mark Completed
                                </Button>
                              )}
                            </div>
                          </div>
                          <p className="text-xs text-slate-800 mt-2 font-medium leading-relaxed">
                            {dir.directive_text}
                          </p>
                          {dir.completion_notes && (
                            <div className="mt-2.5 p-2.5 rounded-lg bg-white/90 border border-emerald-200 text-xs text-emerald-900">
                              <strong>Completion Outcome:</strong> {dir.completion_notes}
                            </div>
                          )}
                          <div className="mt-2 text-[10px] text-slate-400 flex items-center gap-3">
                            <span>Issued by: {dir.issued_by_name}</span>
                            {dir.deadline && (
                              <span className="flex items-center gap-1 font-semibold text-slate-600">
                                <Calendar className="h-3 w-3" />
                                Deadline: {new Date(dir.deadline).toLocaleDateString()}
                              </span>
                            )}
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}

              {/* TAB 3: DISCUSSION THREAD */}
              {activeTab === 'thread' && (
                <div className="space-y-4">
                  <div className="space-y-3 max-h-96 overflow-y-auto pr-1">
                    {caseData.comments.length === 0 ? (
                      <div className="py-8 text-center text-xs text-slate-400">
                        No discussion entries recorded on this case.
                      </div>
                    ) : (
                      caseData.comments.map((c) => (
                        <div
                          key={c.id}
                          className={`p-3.5 rounded-xl border leading-relaxed ${
                            c.is_internal
                              ? 'bg-amber-50/70 border-amber-200'
                              : 'bg-slate-50 border-slate-200'
                          }`}
                        >
                          <div className="flex items-center justify-between mb-1.5">
                            <div className="flex items-center gap-2">
                              <span className="text-xs font-bold text-slate-900">{c.author_name}</span>
                              <span className="text-[10px] font-bold px-1.5 py-0.2 rounded bg-slate-200 text-slate-700">
                                {c.author_role}
                              </span>
                              {c.is_internal && (
                                <span className="text-[10px] font-bold px-1.5 py-0.2 rounded bg-amber-200 text-amber-900 flex items-center gap-1">
                                  <Lock className="h-2.5 w-2.5" /> Confidential Internal Note
                                </span>
                              )}
                            </div>
                            <span className="text-[10px] text-slate-400">
                              {new Date(c.created_at).toLocaleString([], { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })}
                            </span>
                          </div>
                          <p className="text-xs text-slate-800 whitespace-pre-line">{c.message}</p>
                        </div>
                      ))
                    )}
                  </div>

                  {/* Reply Composer */}
                  <form onSubmit={handleSendComment} className="pt-3 border-t border-slate-200 space-y-2.5">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-bold text-slate-700">Post Reply or Clarification</span>
                      {isPrivileged && (
                        <label className="inline-flex items-center gap-1.5 text-xs text-slate-600 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={isInternalComment}
                            onChange={(e) => setIsInternalComment(e.target.checked)}
                            className="rounded text-amber-600 focus:ring-amber-500 h-3.5 w-3.5"
                          />
                          <Lock className="h-3.5 w-3.5 text-amber-600" />
                          <span className="font-semibold text-slate-700">Internal Note (Restricted)</span>
                        </label>
                      )}
                    </div>
                    <textarea
                      rows={2}
                      value={commentText}
                      onChange={(e) => setCommentText(e.target.value)}
                      placeholder="Add reply, request information, or document findings..."
                      className="w-full text-xs p-3 rounded-xl border border-slate-300 focus:outline-none focus:ring-2 focus:ring-blue-500"
                    />
                    <div className="flex justify-between items-center">
                      <select
                        value={commentType}
                        onChange={(e) => setCommentType(e.target.value)}
                        className="text-xs px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white text-slate-700"
                      >
                        <option value="GENERAL">General Comment</option>
                        <option value="INFO_REQUEST">Clarification Request</option>
                        <option value="INFO_REPLY">Clarification Response</option>
                      </select>
                      <Button
                        type="submit"
                        variant="primary"
                        disabled={!commentText.trim() || postingComment}
                        className="text-xs py-1.5 px-4 font-bold flex items-center gap-1.5 bg-blue-600 hover:bg-blue-700 text-white"
                      >
                        <Send className="h-3.5 w-3.5" />
                        {postingComment ? 'Posting...' : 'Post Message'}
                      </Button>
                    </div>
                  </form>
                </div>
              )}

              {/* TAB 4: AUDIT JOURNAL */}
              {activeTab === 'audit' && (
                <div className="space-y-3">
                  <h3 className="text-xs font-bold text-slate-900 uppercase tracking-wider mb-2">
                    Append-Only Immutable Audit Log
                  </h3>
                  <div className="space-y-2 max-h-96 overflow-y-auto pr-1">
                    {caseData.audit_logs.map((log) => (
                      <div
                        key={log.id}
                        className="p-3 rounded-xl bg-slate-50 border border-slate-200 text-xs flex items-start justify-between gap-3"
                      >
                        <div>
                          <div className="font-bold text-slate-900 flex items-center gap-2">
                            <span>{log.action}</span>
                            <span className="text-[10px] font-semibold text-slate-500">
                              by {log.actor_name || 'System'} ({log.actor_role})
                            </span>
                          </div>
                          {log.details && <p className="text-slate-600 mt-1">{log.details}</p>}
                        </div>
                        <span className="text-[10px] text-slate-400 whitespace-nowrap">
                          {new Date(log.created_at).toLocaleString([], { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}
        </div>

        {/* Modal Action Footer Bar (Contextual Workflow Controls) */}
        {caseData && (
          <div className="border-t border-slate-200 px-6 py-3.5 bg-slate-50 flex flex-wrap items-center justify-between gap-3 shrink-0">
            <div className="flex items-center gap-2">
              <span className="text-xs text-slate-500 font-medium">Actions:</span>
              {/* Reviewer / HOD / Principal transition buttons */}
              {caseData.status === 'SUBMITTED' && isPrivileged && (
                <Button
                  variant="secondary"
                  className="text-xs py-1.5 px-3 font-bold"
                  onClick={() =>
                    setActionDialog({
                      type: 'TRANSITION',
                      title: 'Mark Case Under Active Review',
                      targetStatus: 'UNDER_REVIEW',
                    })
                  }
                >
                  Start Review
                </Button>
              )}

              {(caseData.status === 'SUBMITTED' || caseData.status === 'UNDER_REVIEW') && isPrivileged && (
                <>
                  <Button
                    variant="secondary"
                    className="text-xs py-1.5 px-3 font-bold"
                    onClick={() =>
                      setActionDialog({
                        type: 'TRANSITION',
                        title: 'Request Information from Teacher',
                        targetStatus: 'INFO_REQUESTED',
                      })
                    }
                  >
                    Request Info
                  </Button>
                  <Button
                    variant="secondary"
                    className="text-xs py-1.5 px-3 font-bold text-blue-700 bg-blue-50 border-blue-200 hover:bg-blue-100"
                    onClick={() =>
                      setActionDialog({
                        type: 'TRANSITION',
                        title: 'Assign Action Item to Faculty',
                        targetStatus: 'ACTION_ASSIGNED',
                        showDirectiveInput: true,
                        showDeadline: true,
                      })
                    }
                  >
                    Assign Action
                  </Button>
                </>
              )}

              {/* Escalate to Principal (Upward) */}
              {(caseData.status === 'SUBMITTED' || caseData.status === 'UNDER_REVIEW' || caseData.status === 'ESCALATED_HOD') &&
                currentUser?.role === 'HOD' && (
                  <Button
                    variant="secondary"
                    className="text-xs py-1.5 px-3 font-bold text-purple-700 bg-purple-50 border-purple-200 hover:bg-purple-100"
                    onClick={() =>
                      setActionDialog({
                        type: 'TRANSITION',
                        title: 'Escalate to Principal (Upward Escalation)',
                        targetStatus: 'ESCALATED_PRINCIPAL',
                      })
                    }
                  >
                    Escalate to Principal
                  </Button>
                )}

              {/* Issue Principal Executive Directive (Downward) */}
              {(caseData.status === 'ESCALATED_PRINCIPAL' || caseData.status === 'UNDER_REVIEW') &&
                (currentUser?.role === 'PRINCIPAL' || currentUser?.role === 'ADMIN') && (
                  <Button
                    variant="primary"
                    className="text-xs py-1.5 px-3 font-bold bg-indigo-600 hover:bg-indigo-700 text-white"
                    onClick={() =>
                      setActionDialog({
                        type: 'TRANSITION',
                        title: 'Issue Downward Executive Directive to HOD',
                        targetStatus: 'DIRECTIVE_ISSUED',
                        showDirectiveInput: true,
                        showDeadline: true,
                      })
                    }
                  >
                    Issue Executive Directive
                  </Button>
                )}

              {/* Resolve Case */}
              {caseData.status !== 'RESOLVED' && caseData.status !== 'ARCHIVED' && isPrivileged && (
                <Button
                  variant="primary"
                  className="text-xs py-1.5 px-3 font-bold bg-emerald-600 hover:bg-emerald-700 text-white"
                  onClick={() =>
                    setActionDialog({
                      type: 'TRANSITION',
                      title: 'Resolve and Close Case',
                      targetStatus: 'RESOLVED',
                      showResolutionOutcome: true,
                    })
                  }
                >
                  Resolve Case
                </Button>
              )}

              {/* Reopen Case */}
              {caseData.status === 'RESOLVED' && isPrivileged && (
                <Button
                  variant="secondary"
                  className="text-xs py-1.5 px-3 font-bold flex items-center gap-1.5"
                  onClick={() =>
                    setActionDialog({
                      type: 'TRANSITION',
                      title: 'Reopen Escalation Case',
                      targetStatus: 'REOPENED',
                    })
                  }
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                  Reopen Case
                </Button>
              )}
            </div>

            <Button variant="secondary" onClick={onClose} className="text-xs py-1.5 px-4">
              Close Case
            </Button>
          </div>
        )}

        {/* Modal Action Sub-Dialog */}
        {actionDialog && (
          <div className="fixed inset-0 z-60 flex items-center justify-center p-4 bg-slate-950/60 backdrop-blur-xs">
            <div className="bg-white rounded-2xl shadow-xl border border-slate-200 p-5 w-full max-w-md space-y-4 animate-in fade-in zoom-in-95 duration-100">
              <h3 className="text-sm font-bold text-slate-900">{actionDialog.title}</h3>

              {actionDialog.showDirectiveInput && (
                <div className="space-y-3">
                  <div>
                    <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider mb-1">
                      Action Type
                    </label>
                    <select
                      value={dialogActionType}
                      onChange={(e) => setDialogActionType(e.target.value)}
                      className="w-full text-xs p-2 rounded-lg border border-slate-300 bg-white"
                    >
                      <option value="COUNSELING">Student Academic Counseling</option>
                      <option value="PARENT_MEETING">Mandatory Parent-Teacher Conference</option>
                      <option value="REMEDIAL_CLASSES">Remedial Lecture & Tutorial Attendance</option>
                      <option value="ATTENDANCE_CORRECTION_REVIEW">Attendance Audit & Discrepancy Review</option>
                      <option value="FORMAL_WARNING">Statutory Attendance Warning Letter</option>
                      <option value="DIRECT_INTERVENTION">Direct Departmental Action</option>
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider mb-1">
                      Directive Specifics / Instructions
                    </label>
                    <textarea
                      rows={3}
                      value={dialogDirectiveText}
                      onChange={(e) => setDialogDirectiveText(e.target.value)}
                      placeholder="Specify explicit directives, instructions, or required deliverables..."
                      className="w-full text-xs p-2.5 rounded-lg border border-slate-300 focus:outline-none focus:ring-1 focus:ring-blue-500"
                    />
                  </div>
                </div>
              )}

              {actionDialog.showDeadline && (
                <div>
                  <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider mb-1">
                    Completion Deadline (Days)
                  </label>
                  <input
                    type="number"
                    min={1}
                    max={30}
                    value={dialogDeadlineDays}
                    onChange={(e) => setDialogDeadlineDays(Number(e.target.value))}
                    className="w-full text-xs p-2 rounded-lg border border-slate-300"
                  />
                </div>
              )}

              {actionDialog.showResolutionOutcome && (
                <div>
                  <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider mb-1">
                    Resolution Outcome
                  </label>
                  <select
                    value={dialogResolutionOutcome}
                    onChange={(e) => setDialogResolutionOutcome(e.target.value)}
                    className="w-full text-xs p-2 rounded-lg border border-slate-300 bg-white"
                  >
                    <option value="INTERVENTION_COMPLETED">Intervention Completed Successfully</option>
                    <option value="PARENT_UNDERTAKING_OBTAINED">Parent Signed Statutory Undertaking</option>
                    <option value="MEDICAL_LEAVE_APPROVED">Medical Leave Exemption Approved</option>
                    <option value="DEBARRED_FROM_EXAMS">Debarred from University Exams</option>
                    <option value="WITHDRAWN">Concern Withdrawn / Regularized</option>
                  </select>
                </div>
              )}

              <div>
                <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider mb-1">
                  Justification / Notes
                </label>
                <textarea
                  rows={2}
                  value={dialogReason}
                  onChange={(e) => setDialogReason(e.target.value)}
                  placeholder="Record formal reasons for this action..."
                  className="w-full text-xs p-2 rounded-lg border border-slate-300"
                />
              </div>

              <div className="flex justify-end gap-2 pt-2 border-t border-slate-100">
                <Button
                  variant="secondary"
                  className="text-xs py-1.5 px-3"
                  onClick={() => setActionDialog(null)}
                  disabled={submittingAction}
                >
                  Cancel
                </Button>
                <Button
                  variant="primary"
                  className="text-xs py-1.5 px-4 font-bold bg-blue-600 hover:bg-blue-700 text-white"
                  onClick={handleExecuteAction}
                  disabled={submittingAction}
                >
                  {submittingAction ? 'Processing...' : 'Confirm Action'}
                </Button>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
