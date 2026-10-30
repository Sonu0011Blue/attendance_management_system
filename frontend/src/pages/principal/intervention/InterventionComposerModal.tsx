import { useState, useEffect } from 'react';
import {
  X,
  Send,
  Shield,
  Eye,
  Edit3,
  Sparkles,
} from 'lucide-react';
import {
  notificationsApi,
  StudentInterventionContext,
  InterventionContact,
  SendInterventionPayload,
} from '../../../lib/api';
import { Button, Banner } from '../../../components/ui';

interface InterventionComposerModalProps {
  isOpen: boolean;
  onClose: () => void;
  context: StudentInterventionContext | null;
  initialContact: InterventionContact | null;
  initialTemplate?: string;
  initialSubjectId?: number;
  onSuccess: () => void;
}

export default function InterventionComposerModal({
  isOpen,
  onClose,
  context,
  initialContact,
  initialTemplate,
  initialSubjectId,
  onSuccess,
}: InterventionComposerModalProps) {
  const [selectedRecipientType, setSelectedRecipientType] = useState<string>('PARENT');
  const [recipientName, setRecipientName] = useState<string>('');
  const [recipientEmail, setRecipientEmail] = useState<string>('');
  const [selectedTemplate, setSelectedTemplate] = useState<string>('PARENT_ALERT');
  const [subjectLine, setSubjectLine] = useState<string>('');
  const [messageBody, setMessageBody] = useState<string>('');
  const [selectedSubjectId, setSelectedSubjectId] = useState<number | null>(null);

  const [isPreview, setIsPreview] = useState<boolean>(false);
  const [submitting, setSubmitting] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);

  // Initialize or reset form when modal opens or contact changes
  useEffect(() => {
    if (!isOpen || !context) return;

    const contact = initialContact || context.contacts.parent;
    setSelectedRecipientType(contact?.type || 'PARENT');
    setRecipientName(contact?.name || '');
    setRecipientEmail(contact?.email || '');
    setSelectedSubjectId(initialSubjectId || contact?.subject_id || null);

    // Pick template
    const tplKey = initialTemplate || (contact?.type === 'PARENT' ? 'PARENT_ALERT' : contact?.type === 'STUDENT' ? 'STUDENT_WARNING' : 'TEACHER_NOTICE');
    setSelectedTemplate(tplKey);

    const tpl = context.templates[tplKey];
    if (tpl) {
      setSubjectLine(tpl.subject);
      setMessageBody(tpl.body);
    }
    setIsPreview(false);
    setError(null);
  }, [isOpen, initialContact, initialTemplate, initialSubjectId, context]);

  if (!isOpen || !context) return null;

  const handleTemplateChange = (newTemplateKey: string) => {
    setSelectedTemplate(newTemplateKey);
    const tpl = context.templates[newTemplateKey];
    if (tpl) {
      setSubjectLine(tpl.subject);
      setMessageBody(tpl.body);
    }
  };

  const handleSend = async () => {
    if (!recipientEmail || !subjectLine || !messageBody) {
      setError('Please provide recipient email, subject line, and message body.');
      return;
    }

    setSubmitting(true);
    setError(null);

    const payload: SendInterventionPayload = {
      student_id: context.student.id,
      recipient_type: selectedRecipientType,
      recipient_name: recipientName,
      recipient_email: recipientEmail,
      template_type: selectedTemplate,
      subject_line: subjectLine,
      message_body: messageBody,
      subject_id: selectedSubjectId,
    };

    try {
      const res = await notificationsApi.sendIntervention(payload);
      if (res.ok && res.data?.success) {
        onSuccess();
        onClose();
      } else {
        setError(res.error?.message || 'Failed to dispatch intervention email.');
      }
    } catch (err: any) {
      setError(err.message || 'An unexpected transmission error occurred.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-60 flex items-center justify-center p-3 sm:p-6 bg-slate-950/75 backdrop-blur-xs animate-in fade-in duration-150">
      <div
        className="flex flex-col w-full max-w-3xl max-h-[92vh] bg-white rounded-2xl shadow-2xl border border-slate-200 overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between border-b border-slate-200 px-6 py-4 bg-slate-50/90 shrink-0">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-blue-600 text-white shadow-xs">
              <Send className="h-5 w-5" />
            </div>
            <div>
              <h2 className="text-base sm:text-lg font-bold text-slate-900 leading-snug">
                Compose Attendance Intervention Notice
              </h2>
              <p className="text-xs text-slate-500">
                Targeting {context.student.classroom_display} ({context.student.division_name})
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="rounded-lg p-2 text-slate-400 hover:bg-slate-200 hover:text-slate-700 transition-colors"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Form Body */}
        <div className="flex-1 overflow-y-auto p-6 space-y-5">
          {error && <Banner tone="red">{error}</Banner>}

          {/* Quick Context Summary */}
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-slate-50/70 p-3 text-xs">
            <div className="flex items-center gap-2">
              <span className="font-bold text-slate-800">Student:</span>
              <span className="text-slate-600 font-medium">{context.student.full_name} ({context.student.roll_number})</span>
            </div>
            <div className="flex items-center gap-3">
              <span>
                Attendance: <strong className="text-rose-700">{context.attendance.overall_percentage.toFixed(1)}%</strong>
              </span>
              <span>
                Attended: <strong>{context.attendance.total_attended}/{context.attendance.total_conducted}</strong>
              </span>
              <span>
                Recovery: <strong className="text-blue-700">{context.attendance.recovery_lectures_needed} classes</strong>
              </span>
            </div>
          </div>

          {!isPreview ? (
            <div className="space-y-4">
              {/* Recipient Details */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">Recipient Category</label>
                  <select
                    value={selectedRecipientType}
                    onChange={(e) => setSelectedRecipientType(e.target.value)}
                    className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-800 outline-hidden focus:border-blue-500 focus:ring-1 focus:ring-blue-500"
                  >
                    <option value="PARENT">Parent / Legal Guardian</option>
                    <option value="STUDENT">Student Official Email</option>
                    <option value="FACULTY_SUBJECT">Course Instructor / Teacher</option>
                    <option value="CLASS_COORDINATOR">Class Coordinator</option>
                    <option value="HOD">Head of Department</option>
                    <option value="ADMIN">Institutional Administration</option>
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">Recipient Name</label>
                  <input
                    type="text"
                    value={recipientName}
                    onChange={(e) => setRecipientName(e.target.value)}
                    placeholder="Full name of recipient"
                    className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-800 outline-hidden focus:border-blue-500 focus:ring-1 focus:ring-blue-500"
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    Recipient Email <span className="text-rose-600">*</span>
                  </label>
                  <input
                    type="email"
                    value={recipientEmail}
                    onChange={(e) => setRecipientEmail(e.target.value)}
                    placeholder="recipient@example.com"
                    className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-800 outline-hidden focus:border-blue-500 focus:ring-1 focus:ring-blue-500 font-mono"
                  />
                </div>
              </div>

              {/* Template Picker */}
              <div className="rounded-xl border border-blue-100 bg-blue-50/40 p-3.5">
                <div className="flex items-center justify-between mb-2">
                  <label className="text-xs font-bold text-blue-900 flex items-center gap-1.5">
                    <Sparkles className="h-3.5 w-3.5 text-blue-600" />
                    Standard Statutory Template
                  </label>
                  <span className="text-[11px] text-blue-700">Auto-populated with student metrics</span>
                </div>
                <select
                  value={selectedTemplate}
                  onChange={(e) => handleTemplateChange(e.target.value)}
                  className="w-full rounded-lg border border-blue-200 bg-white px-3 py-2 text-xs font-semibold text-slate-800 outline-hidden focus:border-blue-600 focus:ring-1 focus:ring-blue-600"
                >
                  {Object.entries(context.templates).map(([key, tpl]) => (
                    <option key={key} value={key}>
                      {tpl.name} ({tpl.default_recipient})
                    </option>
                  ))}
                </select>
              </div>

              {/* Subject Line */}
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  Subject Line <span className="text-rose-600">*</span>
                </label>
                <input
                  type="text"
                  value={subjectLine}
                  onChange={(e) => setSubjectLine(e.target.value)}
                  placeholder="Official Attendance Notice Subject..."
                  className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-900 outline-hidden focus:border-blue-500 focus:ring-1 focus:ring-blue-500"
                />
              </div>

              {/* Message Body */}
              <div>
                <div className="flex items-center justify-between mb-1">
                  <label className="text-xs font-bold text-slate-700">
                    Message Body <span className="text-rose-600">*</span>
                  </label>
                  <span className="text-[11px] text-slate-400">Standard institutional template text (editable)</span>
                </div>
                <textarea
                  rows={10}
                  value={messageBody}
                  onChange={(e) => setMessageBody(e.target.value)}
                  placeholder="Official notice body..."
                  className="w-full rounded-lg border border-slate-200 bg-white p-3 text-xs text-slate-800 outline-hidden focus:border-blue-500 focus:ring-1 focus:ring-blue-500 font-sans leading-relaxed resize-y"
                />
              </div>
            </div>
          ) : (
            /* Live Transmission Preview */
            <div className="space-y-4">
              <div className="rounded-xl border border-blue-200 bg-blue-50/30 p-3 text-xs text-blue-900 flex items-center justify-between">
                <span className="flex items-center gap-1.5 font-semibold">
                  <Eye className="h-4 w-4 text-blue-600" />
                  Live Transmission Preview
                </span>
                <span className="text-[11px] text-slate-500">Inspect outgoing email before confirming transmission</span>
              </div>

              <div className="rounded-xl border border-slate-200 bg-white shadow-xs overflow-hidden">
                <div className="bg-slate-50 border-b border-slate-200 p-4 space-y-1.5 text-xs">
                  <div>
                    <span className="font-bold text-slate-700">To:</span>{' '}
                    <span className="text-slate-900 font-mono">{recipientName} &lt;{recipientEmail}&gt;</span>
                  </div>
                  <div>
                    <span className="font-bold text-slate-700">Subject:</span>{' '}
                    <span className="font-bold text-slate-900">{subjectLine}</span>
                  </div>
                  <div>
                    <span className="font-bold text-slate-700">Context:</span>{' '}
                    <span className="text-slate-600">{context.student.classroom_display} · {context.attendance.overall_percentage.toFixed(1)}%</span>
                  </div>
                </div>

                <div className="p-6 whitespace-pre-wrap font-sans text-xs text-slate-800 leading-relaxed bg-white">
                  {messageBody}
                </div>
              </div>
            </div>
          )}

          {/* Legal / Audit Notice */}
          <div className="flex items-start gap-2 rounded-lg bg-slate-50 p-3 text-xs text-slate-500 border border-slate-200">
            <Shield className="h-4 w-4 shrink-0 text-slate-400 mt-0.5" />
            <span>
              All intervention communications are immutably logged with the sender's account, timestamp, and attendance snapshot.
            </span>
          </div>
        </div>

        {/* Footer */}
        <div className="flex items-center justify-between border-t border-slate-200 px-6 py-4 bg-slate-50/90 shrink-0">
          <div className="flex items-center gap-2">
            {!isPreview ? (
              <Button
                variant="secondary"
                onClick={() => setIsPreview(true)}
                className="text-xs py-1.5 px-3 flex items-center gap-1.5"
              >
                <Eye className="h-3.5 w-3.5" />
                Preview Notice
              </Button>
            ) : (
              <Button
                variant="secondary"
                onClick={() => setIsPreview(false)}
                className="text-xs py-1.5 px-3 flex items-center gap-1.5"
              >
                <Edit3 className="h-3.5 w-3.5" />
                Edit Message
              </Button>
            )}
          </div>

          <div className="flex items-center gap-2">
            <Button variant="secondary" onClick={onClose} disabled={submitting} className="text-xs py-1.5 px-3">
              Cancel
            </Button>
            <Button
              variant="primary"
              onClick={handleSend}
              disabled={submitting || !recipientEmail}
              className="text-xs py-1.5 px-4 flex items-center gap-1.5 bg-blue-600 hover:bg-blue-700 text-white font-bold"
            >
              <Send className="h-3.5 w-3.5" />
              {submitting ? 'Transmitting...' : 'Dispatch Intervention Notice'}
            </Button>
          </div>
        </div>
      </div>
    </div>
  );
}
