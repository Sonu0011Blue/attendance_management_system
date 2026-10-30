import { useState } from 'react';
import {
  X,
  Send,
  Users,
  AlertTriangle,
  CheckCircle2,
  Shield,
} from 'lucide-react';
import {
  notificationsApi,
  BulkSendInterventionPayload,
  BulkSendInterventionResponse,
} from '../../../lib/api';
import { Button, Banner } from '../../../components/ui';

interface BulkInterventionModalProps {
  isOpen: boolean;
  onClose: () => void;
  selectedDefaulters: Array<{
    student_id: number;
    prn: string;
    last_4_prn?: string;
    roll_number: string;
    full_name: string;
    attendance_pct: number;
    has_parent_email?: boolean;
    parent_email?: string | null;
    official_email?: string;
  }>;
  onSuccess: () => void;
}

export default function BulkInterventionModal({
  isOpen,
  onClose,
  selectedDefaulters,
  onSuccess,
}: BulkInterventionModalProps) {
  const [recipientCategory, setRecipientCategory] = useState<'PARENT' | 'STUDENT'>('PARENT');
  const [templateType, setTemplateType] = useState<string>('PARENT_ALERT');
  const [customSubject, setCustomSubject] = useState<string>(
    'Urgent Statutory Attendance Alert: {student_name} (Roll: {roll_number}) Below 75% Requirement'
  );
  const [customBody, setCustomBody] = useState<string>(
    `Dear {recipient_name},

This is an official statutory notice from Government College of Engineering Kolhapur regarding the academic attendance of your ward, {student_name} (Roll No: {roll_number}, PRN: ...{last_4_prn}), enrolled in {division_name}.

As of today, {student_name}'s cumulative attendance is {attendance_pct}%, which is strictly below the mandatory institutional threshold of {statutory_threshold}%. To date, {student_name} has attended {lectures_attended} out of {lectures_conducted} conducted sessions.

Statutory Recovery Target:
To regain compliant standing, {student_name} must attend the next {recovery_lectures} consecutive scheduled lecture/lab sessions without absence.

Please discuss this urgent matter with your ward and contact the department coordinator immediately.

Sincerely,
Office of Academic Affairs
Government College of Engineering Kolhapur`
  );

  const [submitting, setSubmitting] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);
  const [dispatchResult, setDispatchResult] = useState<BulkSendInterventionResponse | null>(null);

  if (!isOpen) return null;

  // Compute eligible vs missing
  const eligibleDefaulters = selectedDefaulters.filter((d) =>
    recipientCategory === 'PARENT' ? d.has_parent_email && d.parent_email : !!d.official_email
  );
  const missingDefaulters = selectedDefaulters.filter((d) =>
    recipientCategory === 'PARENT' ? !d.has_parent_email || !d.parent_email : !d.official_email
  );

  const handleCategoryChange = (cat: 'PARENT' | 'STUDENT') => {
    setRecipientCategory(cat);
    if (cat === 'STUDENT') {
      setTemplateType('STUDENT_WARNING');
      setCustomSubject('Official Attendance Deficiency Warning: Action Required ({roll_number})');
      setCustomBody(
        `Dear {student_name},

Your recorded cumulative attendance has fallen to {attendance_pct}%, which is below the statutory requirement of {statutory_threshold}% set by the institution.

Current Attendance Record:
- Conducted Sessions: {lectures_conducted}
- Attended Sessions: {lectures_attended}
- Current Attendance Percentage: {attendance_pct}%
- Mandatory Recovery Target: Must attend next {recovery_lectures} consecutive scheduled classes

Please meet with your class coordinator or subject teachers immediately.

Office of Academic Affairs
Government College of Engineering Kolhapur`
      );
    } else {
      setTemplateType('PARENT_ALERT');
      setCustomSubject(
        'Urgent Statutory Attendance Alert: {student_name} (Roll: {roll_number}) Below 75% Requirement'
      );
      setCustomBody(
        `Dear {recipient_name},

This is an official statutory notice from Government College of Engineering Kolhapur regarding the academic attendance of your ward, {student_name} (Roll No: {roll_number}, PRN: ...{last_4_prn}), enrolled in {division_name}.

As of today, {student_name}'s cumulative attendance is {attendance_pct}%, which is strictly below the mandatory institutional threshold of {statutory_threshold}%. To date, {student_name} has attended {lectures_attended} out of {lectures_conducted} conducted sessions.

Statutory Recovery Target:
To regain compliant standing, {student_name} must attend the next {recovery_lectures} consecutive scheduled lecture/lab sessions without absence.

Please discuss this urgent matter with your ward and contact the department coordinator immediately.

Sincerely,
Office of Academic Affairs
Government College of Engineering Kolhapur`
      );
    }
  };

  const handleDispatch = async () => {
    if (eligibleDefaulters.length === 0) {
      setError('No students with verified contact email available in the current selection.');
      return;
    }

    setSubmitting(true);
    setError(null);

    const payload: BulkSendInterventionPayload = {
      student_ids: selectedDefaulters.map((d) => d.student_id),
      recipient_category: recipientCategory,
      template_type: templateType,
      custom_subject: customSubject,
      custom_body: customBody,
    };

    try {
      const res = await notificationsApi.sendBulkIntervention(payload);
      if (res.ok && res.data?.success) {
        setDispatchResult(res.data);
        onSuccess();
      } else {
        setError(res.error?.message || 'Failed to dispatch bulk notifications.');
      }
    } catch (err: any) {
      setError(err.message || 'An error occurred during bulk transmission.');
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
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-purple-600 text-white shadow-xs">
              <Users className="h-5 w-5" />
            </div>
            <div>
              <h2 className="text-base sm:text-lg font-bold text-slate-900 leading-snug">
                Batch Attendance Intervention Notice
              </h2>
              <p className="text-xs text-slate-500">
                Mass-dispatching customized statutory notices to {selectedDefaulters.length} selected at-risk students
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

        {/* Content */}
        <div className="flex-1 overflow-y-auto p-6 space-y-5">
          {error && <Banner tone="red">{error}</Banner>}

          {dispatchResult ? (
            /* Result Summary Screen */
            <div className="space-y-4">
              <div className="rounded-xl border border-emerald-200 bg-emerald-50/50 p-6 text-center">
                <CheckCircle2 className="h-10 w-10 text-emerald-600 mx-auto mb-2" />
                <h3 className="text-base font-bold text-emerald-950">Mass Transmission Complete</h3>
                <p className="text-xs text-emerald-800 mt-1 max-w-md mx-auto">
                  Statutory attendance notices were processed and logged to the institutional compliance ledger.
                </p>
              </div>

              <div className="grid grid-cols-3 gap-3">
                <div className="rounded-xl border border-slate-200 bg-white p-3 text-center">
                  <div className="text-xs text-slate-500 font-semibold">Total Selected</div>
                  <div className="text-2xl font-bold text-slate-900 mt-1">
                    {dispatchResult.summary.total_requested}
                  </div>
                </div>
                <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-center">
                  <div className="text-xs text-emerald-800 font-semibold">Successfully Sent</div>
                  <div className="text-2xl font-bold text-emerald-700 mt-1">
                    {dispatchResult.summary.sent_count}
                  </div>
                </div>
                <div className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-center">
                  <div className="text-xs text-amber-800 font-semibold">Skipped (Missing Contact)</div>
                  <div className="text-2xl font-bold text-amber-700 mt-1">
                    {dispatchResult.summary.skipped_missing_count}
                  </div>
                </div>
              </div>

              {dispatchResult.skipped_missing.length > 0 && (
                <div className="rounded-xl border border-amber-200 bg-white p-4">
                  <h4 className="text-xs font-bold text-amber-900 flex items-center gap-1.5 mb-2">
                    <AlertTriangle className="h-4 w-4 text-amber-600" />
                    Students Skipped Due to Missing Contact Details
                  </h4>
                  <ul className="text-xs text-slate-600 divide-y divide-slate-100 max-h-40 overflow-y-auto">
                    {dispatchResult.skipped_missing.map((s) => (
                      <li key={s.student_id} className="py-2 flex items-center justify-between">
                        <div>
                          <span className="font-mono font-bold text-slate-800">{s.roll_number}</span> ·{' '}
                          <span>{s.full_name}</span> ({s.division_name})
                        </div>
                        <span className="text-[11px] text-amber-700 italic">{s.reason}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
          ) : (
            /* Composer Screen */
            <div className="space-y-4">
              {/* Audience Breakdown Card */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div className="rounded-xl border border-slate-200 bg-slate-50 p-3">
                  <div className="text-xs text-slate-500 font-semibold">Target Cohort</div>
                  <div className="text-xl font-bold text-slate-900 mt-0.5">{selectedDefaulters.length} Students</div>
                  <div className="text-[11px] text-slate-400">Selected from roster</div>
                </div>

                <div className="rounded-xl border border-emerald-200 bg-emerald-50/50 p-3">
                  <div className="text-xs text-emerald-800 font-semibold">Verified Recipients</div>
                  <div className="text-xl font-bold text-emerald-700 mt-0.5">{eligibleDefaulters.length} Ready</div>
                  <div className="text-[11px] text-emerald-600">Will receive customized email</div>
                </div>

                <div className="rounded-xl border border-amber-200 bg-amber-50/50 p-3">
                  <div className="text-xs text-amber-800 font-semibold">Missing Contact Info</div>
                  <div className="text-xl font-bold text-amber-700 mt-0.5">{missingDefaulters.length} Unreachable</div>
                  <div className="text-[11px] text-amber-600">Will be skipped automatically</div>
                </div>
              </div>

              {/* Recipient Selection */}
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1.5">Recipient Target</label>
                <div className="grid grid-cols-2 gap-3">
                  <button
                    type="button"
                    onClick={() => handleCategoryChange('PARENT')}
                    className={`p-3 rounded-xl border text-left transition-all ${
                      recipientCategory === 'PARENT'
                        ? 'border-blue-600 bg-blue-50/60 ring-2 ring-blue-600/20'
                        : 'border-slate-200 hover:bg-slate-50'
                    }`}
                  >
                    <div className="text-xs font-bold text-slate-900">Parent / Legal Guardian</div>
                    <div className="text-[11px] text-slate-500 mt-0.5">
                      Statutory alert to verified guardian email address
                    </div>
                  </button>

                  <button
                    type="button"
                    onClick={() => handleCategoryChange('STUDENT')}
                    className={`p-3 rounded-xl border text-left transition-all ${
                      recipientCategory === 'STUDENT'
                        ? 'border-blue-600 bg-blue-50/60 ring-2 ring-blue-600/20'
                        : 'border-slate-200 hover:bg-slate-50'
                    }`}
                  >
                    <div className="text-xs font-bold text-slate-900">Student (Official Email)</div>
                    <div className="text-[11px] text-slate-500 mt-0.5">
                      Direct academic warning to student college inbox
                    </div>
                  </button>
                </div>
              </div>

              {/* Missing Warning */}
              {missingDefaulters.length > 0 && (
                <div className="rounded-xl border border-amber-200 bg-amber-50/60 p-3 flex items-start gap-2 text-xs text-amber-800">
                  <AlertTriangle className="h-4 w-4 shrink-0 text-amber-600 mt-0.5" />
                  <div>
                    <span className="font-bold">{missingDefaulters.length} students</span> do not have a verified{' '}
                    {recipientCategory === 'PARENT' ? 'parent/guardian' : 'student'} email recorded. The system will
                    safely skip them without halting the batch.
                  </div>
                </div>
              )}

              {/* Subject */}
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  Subject Line Template <span className="text-rose-600">*</span>
                </label>
                <input
                  type="text"
                  value={customSubject}
                  onChange={(e) => setCustomSubject(e.target.value)}
                  className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-900 outline-hidden focus:border-blue-500 focus:ring-1 focus:ring-blue-500"
                />
              </div>

              {/* Message Body */}
              <div>
                <div className="flex items-center justify-between mb-1">
                  <label className="text-xs font-bold text-slate-700">
                    Message Body Template <span className="text-rose-600">*</span>
                  </label>
                  <span className="text-[11px] text-slate-400">Tokens: &#123;student_name&#125;, &#123;roll_number&#125;, &#123;attendance_pct&#125;, &#123;recovery_lectures&#125;</span>
                </div>
                <textarea
                  rows={8}
                  value={customBody}
                  onChange={(e) => setCustomBody(e.target.value)}
                  className="w-full rounded-lg border border-slate-200 bg-white p-3 text-xs text-slate-800 outline-hidden focus:border-blue-500 focus:ring-1 focus:ring-blue-500 font-sans leading-relaxed resize-y"
                />
              </div>

              <div className="flex items-start gap-2 rounded-lg bg-slate-50 p-3 text-xs text-slate-500 border border-slate-200">
                <Shield className="h-4 w-4 shrink-0 text-slate-400 mt-0.5" />
                <span>
                  Each email is dynamically rendered with individual student statistics. Cross-student data leakage is strictly prevented.
                </span>
              </div>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="flex items-center justify-between border-t border-slate-200 px-6 py-4 bg-slate-50/90 shrink-0">
          <Button variant="secondary" onClick={onClose} disabled={submitting} className="text-xs py-1.5 px-3">
            {dispatchResult ? 'Close' : 'Cancel'}
          </Button>

          {!dispatchResult && (
            <Button
              variant="primary"
              onClick={handleDispatch}
              disabled={submitting || eligibleDefaulters.length === 0}
              className="text-xs py-1.5 px-4 flex items-center gap-1.5 bg-blue-600 hover:bg-blue-700 text-white font-bold"
            >
              <Send className="h-3.5 w-3.5" />
              {submitting
                ? 'Processing Batch...'
                : `Dispatch to ${eligibleDefaulters.length} Eligible Recipients`}
            </Button>
          )}
        </div>
      </div>
    </div>
  );
}
