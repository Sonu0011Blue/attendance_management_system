import React, { useState, useEffect, useCallback, useRef } from 'react';
import {
  CalendarDays,
  Sparkles,
  CheckCircle2,
  AlertTriangle,
  Flame,
  Send,
  X,
  History,
  RotateCcw,
  HelpCircle,
  Check,
  Repeat,
  Clock,
  FileText,
  UploadCloud,
  ExternalLink,
} from 'lucide-react';
import { Button } from '../../components/ui';
import { orThrow, timetableApi, TimetableChangeRequestItem, SlotRecommendation, getCurrentUser } from '../../lib/api';
import { DEFAULT_PERIODS as PERIODS, formatClassLabel } from '../../lib/constants';
import { useApp, subjectName } from '../../store/AppStore';
import type { WeekEntry } from '../../lib/schedule';
import { cn } from '../../lib/format';

const DAY_OPTIONS = [
  { value: 0, label: 'Monday' },
  { value: 1, label: 'Tuesday' },
  { value: 2, label: 'Wednesday' },
  { value: 3, label: 'Thursday' },
  { value: 4, label: 'Friday' },
  { value: 5, label: 'Saturday' },
];

interface TimetableChangeModalProps {
  isOpen: boolean;
  onClose: () => void;
  selectedEntry: WeekEntry | null;
  allEntries: WeekEntry[];
  weekStart: string;
  onSuccess: () => void;
}

export default function TimetableChangeModal({
  isOpen,
  onClose,
  selectedEntry,
  allEntries,
  weekStart,
  onSuccess,
}: TimetableChangeModalProps) {
  const user = getCurrentUser();
  const { roomsList } = useApp();
  const ROOMS = roomsList || [];
  const fileInputRef = useRef<HTMLInputElement>(null);

  const [activeTab, setActiveTab] = useState<'SUGGEST' | 'CUSTOM' | 'MY_REQUESTS'>('SUGGEST');
  const [chosenEntry, setChosenEntry] = useState<WeekEntry | null>(selectedEntry);

  // Change Type
  const [changeType, setChangeType] = useState<'TEMPORARY' | 'PERMANENT'>('TEMPORARY');

  // Suggestions State
  const [loadingSuggestions, setLoadingSuggestions] = useState(false);
  const [suggestions, setSuggestions] = useState<SlotRecommendation[]>([]);
  const [selectedSlot, setSelectedSlot] = useState<SlotRecommendation | null>(null);
  const [suggestionMessage, setSuggestionMessage] = useState<string>('');

  // Form State
  const [urgency, setUrgency] = useState<'NORMAL' | 'URGENT'>('NORMAL');
  const [changeTarget, setChangeTarget] = useState<
    'TIME' | 'DAY' | 'ROOM' | 'FACULTY' | 'RESCHEDULE_SESSION' | 'RECURRING_SLOT' | 'OTHER'
  >('TIME');
  const [customDate, setCustomDate] = useState('');
  const [customStartTime, setCustomStartTime] = useState('09:15');
  const [customEndTime, setCustomEndTime] = useState('10:15');
  const [customRoom, setCustomRoom] = useState<number | ''>('');
  const [effectiveDate, setEffectiveDate] = useState('');
  const [proposedDayOfWeek, setProposedDayOfWeek] = useState<number>(0);
  const [recurrencePattern, setRecurrencePattern] = useState<'WEEKLY' | 'BIWEEKLY'>('WEEKLY');
  const [reason, setReason] = useState('');
  const [notes, setNotes] = useState('');
  const [evidenceFile, setEvidenceFile] = useState<File | null>(null);

  // Status & Notifications
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  // My Requests State
  const [myRequests, setMyRequests] = useState<TimetableChangeRequestItem[]>([]);
  const [loadingRequests, setLoadingRequests] = useState(false);
  const [clarifyingId, setClarifyingId] = useState<number | null>(null);
  const [clarificationText, setClarificationText] = useState('');
  const [submittingClarification, setSubmittingClarification] = useState(false);

  // Sync selectedEntry when prop changes
  useEffect(() => {
    const entry = selectedEntry || (allEntries.length > 0 ? allEntries[0] : null);
    setChosenEntry(entry);
    setCustomRoom(entry?.roomId ?? '');
    setError(null);
    setSuccessMsg(null);
  }, [selectedEntry, allEntries]);

  // Set default effective date to next Monday if empty
  useEffect(() => {
    if (!effectiveDate) {
      const d = new Date();
      d.setDate(d.getDate() + 7);
      setEffectiveDate(d.toISOString().slice(0, 10));
    }
  }, [effectiveDate]);

  // Load Alternative Slots
  const fetchSuggestions = useCallback(async (entry: WeekEntry | null) => {
    if (!entry?.divisionId) return;
    setLoadingSuggestions(true);
    setSuggestions([]);
    setError(null);
    try {
      const res = await timetableApi.suggestAlternativeSlots({
        division_id: entry.divisionId,
        subject_id: entry.subjectId,
        session_id: entry.sessionId,
        preferred_room_id: entry.roomId,
        session_type: entry.type === 'lab' ? 'LAB' : 'THEORY',
        duration_minutes: entry.type === 'lab' ? 120 : 60,
        target_week_start: weekStart,
        target_date: entry.date,
        max_suggestions: 5,
      });

      if (res.ok && res.data && res.data.recommendations) {
        setSuggestions(res.data.recommendations);
        setSuggestionMessage(res.data.message || '');
        if (res.data.recommendations.length > 0) {
          setSelectedSlot(res.data.recommendations[0]);
        }
      }
    } catch (err: unknown) {
      console.warn('Alternative slot suggestion error:', err);
      setSuggestionMessage('Could not load automated suggestions. You can propose a custom slot below.');
    } finally {
      setLoadingSuggestions(false);
    }
  }, [weekStart]);

  useEffect(() => {
    if (isOpen && activeTab === 'SUGGEST' && chosenEntry) {
      fetchSuggestions(chosenEntry);
    }
  }, [isOpen, activeTab, chosenEntry, fetchSuggestions]);

  // Fetch My Requests
  const fetchMyRequests = useCallback(async () => {
    setLoadingRequests(true);
    try {
      const res = await timetableApi.getChangeRequests();
      if (res.ok && res.data) {
        const list = Array.isArray(res.data) ? res.data : res.data.results || [];
        setMyRequests(list);
      }
    } catch (err: unknown) {
      console.warn('Failed to load my change requests', err);
    } finally {
      setLoadingRequests(false);
    }
  }, []);

  useEffect(() => {
    if (isOpen && activeTab === 'MY_REQUESTS') {
      fetchMyRequests();
    }
  }, [isOpen, activeTab, fetchMyRequests]);

  if (!isOpen) return null;

  // File change handler
  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (e.target.files && e.target.files[0]) {
      const file = e.target.files[0];
      if (file.size > 10 * 1024 * 1024) {
        setError('Attachment must be smaller than 10MB.');
        return;
      }
      setEvidenceFile(file);
      setError(null);
    }
  };

  // Handle Submit Change Request
  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!chosenEntry) {
      setError('Please choose a lecture or slot to request change.');
      return;
    }
    if (!chosenEntry.divisionId || !chosenEntry.subjectId || !chosenEntry.roomId) {
      setError('This lecture is not in the official timetable yet, so a change cannot be requested for it.');
      return;
    }
    if (!reason.trim()) {
      setError('A justification reason is mandatory.');
      return;
    }

    if (activeTab === 'CUSTOM' && changeType === 'PERMANENT' && !effectiveDate) {
      setError('Effective date is required for a permanent timetable change.');
      return;
    }

    setSubmitting(true);
    setError(null);

    const isSuggest = activeTab === 'SUGGEST';
    const effectiveChangeType = isSuggest ? 'TEMPORARY' : changeType;
    const proposedDate = isSuggest && selectedSlot ? selectedSlot.date : customDate || chosenEntry.date;
    const proposedStart = isSuggest && selectedSlot ? `${selectedSlot.start_time}:00` : `${customStartTime}:00`;
    const proposedEnd = isSuggest && selectedSlot ? `${selectedSlot.end_time}:00` : `${customEndTime}:00`;
    const proposedRoomId = isSuggest && selectedSlot ? selectedSlot.room.id : customRoom || chosenEntry.roomId;

    const curPeriod = chosenEntry.period < PERIODS.length ? PERIODS[chosenEntry.period] : { start: '09:15', end: '10:15' };
    const curEnd = chosenEntry.type === 'lab' && chosenEntry.period + 1 < PERIODS.length
      ? PERIODS[chosenEntry.period + 1].end
      : curPeriod.end;

    try {
      const formData = new FormData();
      formData.append('division', String(chosenEntry.divisionId));
      formData.append('subject', String(chosenEntry.subjectId));
      if (chosenEntry.slotId) formData.append('slot', String(chosenEntry.slotId));
      // A one-off change moves this date's lecture; a permanent one changes the weekly slot.
      if (chosenEntry.sessionId && effectiveChangeType === 'TEMPORARY') formData.append('session', String(chosenEntry.sessionId));
      formData.append('current_day_of_week', String(chosenEntry.day));
      formData.append('change_type', effectiveChangeType);
      formData.append('request_type', isSuggest ? 'SUGGEST_ALTERNATIVE' : 'CHANGE_SLOT');
      formData.append('change_target', isSuggest ? 'TIME' : changeTarget);
      formData.append('urgency', urgency);
      formData.append('current_date', chosenEntry.date);
      formData.append('current_start_time', `${chosenEntry.startTime || curPeriod.start}:00`);
      formData.append('current_end_time', `${chosenEntry.endTime || curEnd}:00`);
      formData.append('current_room', String(chosenEntry.roomId));
      if (user?.id) formData.append('current_faculty', String(user.id));
      formData.append('proposed_start_time', proposedStart);
      formData.append('proposed_end_time', proposedEnd);
      formData.append('proposed_room', String(proposedRoomId));
      formData.append('reason', reason.trim());
      if (notes.trim()) formData.append('notes', notes.trim());

      if (effectiveChangeType === 'PERMANENT') {
        formData.append('effective_date', effectiveDate);
        formData.append('proposed_day_of_week', String(proposedDayOfWeek));
        formData.append('recurrence_pattern', recurrencePattern);
      } else {
        formData.append('proposed_date', proposedDate);
      }

      if (evidenceFile) {
        formData.append('supporting_document', evidenceFile);
      }

      if (isSuggest && selectedSlot) {
        formData.append('alternative_slot_recommendation', JSON.stringify(selectedSlot));
      }

      await orThrow(timetableApi.createChangeRequest(formData));

      setSuccessMsg(
        effectiveChangeType === 'PERMANENT'
          ? 'Permanent timetable change request submitted to HOD for review!'
          : 'Temporary schedule change request submitted to HOD for review!'
      );
      setReason('');
      setNotes('');
      setEvidenceFile(null);
      if (fileInputRef.current) fileInputRef.current.value = '';
      onSuccess();
      setTimeout(() => {
        setActiveTab('MY_REQUESTS');
        fetchMyRequests();
      }, 1000);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Submission failed');
    } finally {
      setSubmitting(false);
    }
  };

  // Handle Withdraw
  const handleWithdraw = async (reqId: number) => {
    const wReason = window.prompt('Optional withdrawal reason:') || 'Withdrawn by faculty';
    try {
      await orThrow(timetableApi.withdrawChangeRequest(reqId, wReason));
      fetchMyRequests();
    } catch (err: unknown) {
      alert(err instanceof Error ? err.message : 'Withdrawal failed');
    }
  };

  // Handle Clarification Response
  const handleSendClarification = async (reqId: number) => {
    if (!clarificationText.trim()) return;
    setSubmittingClarification(true);
    try {
      await orThrow(timetableApi.clarifyChangeRequest(reqId, clarificationText.trim()));
      setClarifyingId(null);
      setClarificationText('');
      fetchMyRequests();
    } catch (err: unknown) {
      alert(err instanceof Error ? err.message : 'Failed to send clarification');
    } finally {
      setSubmittingClarification(false);
    }
  };

  const currentPeriodStart = chosenEntry && chosenEntry.period < PERIODS.length ? PERIODS[chosenEntry.period].start : '09:15';
  const currentPeriodEnd = chosenEntry && chosenEntry.period < PERIODS.length
    ? (chosenEntry.type === 'lab' && chosenEntry.period + 1 < PERIODS.length ? PERIODS[chosenEntry.period + 1].end : PERIODS[chosenEntry.period].end)
    : '10:15';

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-black/60 backdrop-blur-xs animate-in fade-in">
      <div className="bg-surface-container-lowest rounded-2xl border border-outline-variant max-w-2xl w-full max-h-[90vh] flex flex-col shadow-2xl overflow-hidden">
        {/* 1. Modal Header */}
        <div className="p-4 sm:p-5 border-b border-outline-variant flex items-center justify-between bg-surface-container-low shrink-0">
          <div className="flex items-center gap-2.5">
            <div className="w-10 h-10 rounded-xl bg-primary text-on-primary flex items-center justify-center shadow-xs shrink-0">
              <CalendarDays className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-base sm:text-lg font-extrabold text-on-surface leading-tight">
                Timetable Change &amp; Alternative Slots
              </h2>
              <p className="text-xs text-on-surface-variant mt-0.5">
                Propose temporary single-date rescheduling or request permanent recurring slot adjustments.
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="w-8 h-8 rounded-lg flex items-center justify-center text-on-surface-variant hover:text-on-surface hover:bg-surface-container transition-all"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* 2. Top Tabs */}
        <div className="px-5 pt-3 border-b border-outline-variant flex items-center gap-2 bg-surface-container-lowest shrink-0">
          <button
            onClick={() => {
              setActiveTab('SUGGEST');
              setChangeType('TEMPORARY');
            }}
            className={`pb-2.5 px-3 text-xs font-bold border-b-2 transition-all flex items-center gap-1.5 ${
              activeTab === 'SUGGEST'
                ? 'border-primary text-primary'
                : 'border-transparent text-on-surface-variant hover:text-on-surface'
            }`}
          >
            <Sparkles className="w-3.5 h-3.5 text-primary" />
            Suggest Alternative Slot
            <span className="px-1.5 py-0.2 rounded text-[10px] bg-primary/10 text-primary font-extrabold uppercase">
              Smart
            </span>
          </button>

          <button
            onClick={() => setActiveTab('CUSTOM')}
            className={`pb-2.5 px-3 text-xs font-bold border-b-2 transition-all flex items-center gap-1.5 ${
              activeTab === 'CUSTOM'
                ? 'border-primary text-primary'
                : 'border-transparent text-on-surface-variant hover:text-on-surface'
            }`}
          >
            <CalendarDays className="w-3.5 h-3.5" />
            Custom Proposal
          </button>

          <button
            onClick={() => setActiveTab('MY_REQUESTS')}
            className={`pb-2.5 px-3 text-xs font-bold border-b-2 transition-all flex items-center gap-1.5 ${
              activeTab === 'MY_REQUESTS'
                ? 'border-primary text-primary'
                : 'border-transparent text-on-surface-variant hover:text-on-surface'
            }`}
          >
            <History className="w-3.5 h-3.5" />
            My Requests
            {myRequests.length > 0 && (
              <span className="px-1.5 py-0.2 rounded-full text-[10px] bg-surface-container-highest text-on-surface font-mono">
                {myRequests.length}
              </span>
            )}
          </button>
        </div>

        {/* 3. Modal Body (Scrollable) */}
        <div className="p-4 sm:p-5 overflow-y-auto space-y-4 flex-1">
          {/* Alerts */}
          {error && (
            <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 text-xs flex items-start gap-2">
              <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
              <div className="flex-1 font-semibold">{error}</div>
            </div>
          )}

          {successMsg && (
            <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs flex items-start gap-2">
              <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
              <div className="flex-1 font-semibold">{successMsg}</div>
            </div>
          )}

          {activeTab !== 'MY_REQUESTS' ? (
            <form onSubmit={handleSubmit} className="space-y-4">
              {/* Lecture Selector Strip */}
              <div className="p-3 rounded-xl bg-surface-container-low border border-outline-variant space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-bold uppercase tracking-wider text-on-surface-variant">
                    Current Scheduled Lecture to Modify
                  </span>
                  {allEntries.length > 1 && (
                    <select
                      value={chosenEntry?.key || ''}
                      onChange={(e) => {
                        const found = allEntries.find((entry) => entry.key === e.target.value);
                        setChosenEntry(found || null);
                      }}
                      className="px-2 py-1 rounded-lg border border-outline-variant bg-surface-container-lowest text-xs font-semibold text-on-surface"
                    >
                      {allEntries.map((ent) => (
                        <option key={ent.key} value={ent.key}>
                          {ent.subject} ({ent.classKey}) • {ent.day} {ent.date} ({PERIODS[ent.period]?.start})
                        </option>
                      ))}
                    </select>
                  )}
                </div>

                {chosenEntry ? (
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs">
                    <div>
                      <span className="text-[10px] uppercase text-on-surface-variant block font-medium">Subject</span>
                      <strong className="text-on-surface font-mono">{chosenEntry.subject}</strong>
                      <span className="block text-[11px] text-on-surface-variant truncate">
                        {subjectName(chosenEntry.subject) !== chosenEntry.subject ? subjectName(chosenEntry.subject) : ''}
                      </span>
                    </div>
                    <div>
                      <span className="text-[10px] uppercase text-on-surface-variant block font-medium">Division &amp; Batch</span>
                      <strong className="text-on-surface">{formatClassLabel(chosenEntry.classKey)}</strong>
                      {chosenEntry.batch && <span className="text-blue-700 font-bold ml-1">({chosenEntry.batch})</span>}
                    </div>
                    <div>
                      <span className="text-[10px] uppercase text-on-surface-variant block font-medium">Current Time</span>
                      <strong className="text-on-surface font-mono">
                        {currentPeriodStart} – {currentPeriodEnd}
                      </strong>
                    </div>
                    <div>
                      <span className="text-[10px] uppercase text-on-surface-variant block font-medium">Room &amp; Date</span>
                      <strong className="text-on-surface">{chosenEntry.room}</strong>
                      <span className="block text-[11px] text-on-surface-variant font-mono">{chosenEntry.date}</span>
                    </div>
                  </div>
                ) : (
                  <p className="text-xs text-on-surface-variant italic">No lecture selected.</p>
                )}
              </div>

              {/* Tab 1 Content: Suggest Alternative Slots */}
              {activeTab === 'SUGGEST' && (
                <div className="space-y-3">
                  <div className="flex items-center justify-between">
                    <div>
                      <h3 className="text-xs font-bold text-on-surface uppercase tracking-wider flex items-center gap-1.5">
                        <Sparkles className="w-3.5 h-3.5 text-primary" />
                        Automated Conflict-Free Recommendations
                      </h3>
                      <p className="text-[11px] text-on-surface-variant">
                        Ranked by availability of faculty, division commitments, and room capacity for the current week.
                      </p>
                    </div>
                    <Button
                      type="button"
                      size="sm"
                      variant="secondary"
                      onClick={() => fetchSuggestions(chosenEntry)}
                      disabled={loadingSuggestions}
                      className="text-xs"
                    >
                      <RotateCcw className={`w-3.5 h-3.5 mr-1 ${loadingSuggestions ? 'animate-spin' : ''}`} />
                      Re-evaluate
                    </Button>
                  </div>

                  {loadingSuggestions ? (
                    <div className="p-8 text-center text-xs text-on-surface-variant space-y-2 bg-surface-container-low rounded-xl">
                      <Sparkles className="w-6 h-6 animate-spin text-primary mx-auto" />
                      <p className="font-semibold">Evaluating timetable constraints across rooms, faculty, and classes...</p>
                    </div>
                  ) : suggestions.length === 0 ? (
                    <div className="p-6 text-center text-xs text-on-surface-variant bg-surface-container-low rounded-xl border border-dashed border-outline-variant">
                      <AlertTriangle className="w-6 h-6 text-amber-600 mx-auto mb-1.5" />
                      <p className="font-bold text-on-surface">{suggestionMessage}</p>
                      <p className="mt-1 text-on-surface-variant">
                        Switch to <strong>Custom Proposal</strong> tab to propose specific replacement dates or permanent changes.
                      </p>
                    </div>
                  ) : (
                    <div className="space-y-2">
                      {suggestions.map((slot, idx) => {
                        const isSelected = selectedSlot?.date === slot.date && selectedSlot?.start_time === slot.start_time;
                        return (
                          <div
                            key={idx}
                            role="button"
                            tabIndex={0}
                            onClick={() => setSelectedSlot(slot)}
                            className={`p-3 rounded-xl border transition-all text-xs cursor-pointer flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 ${
                              isSelected
                                ? 'border-primary bg-primary/10 ring-1 ring-primary shadow-xs'
                                : 'border-outline-variant bg-surface-container-lowest hover:border-primary/50'
                            }`}
                          >
                            <div className="space-y-1">
                              <div className="flex items-center gap-2">
                                <span className="font-bold text-on-surface">
                                  {slot.day_name}, {slot.date}
                                </span>
                                <span className="font-mono font-bold text-primary px-1.5 py-0.2 rounded bg-primary/10">
                                  {slot.start_time} – {slot.end_time}
                                </span>
                                <span className="px-1.5 py-0.2 rounded bg-surface-container-highest text-on-surface font-semibold text-[10px]">
                                  {slot.room.name}
                                </span>
                                {slot.is_original_room && (
                                  <span className="px-1.5 py-0.2 rounded bg-emerald-100 text-emerald-800 font-bold text-[10px]">
                                    Original Room
                                  </span>
                                )}
                              </div>
                              <p className="text-[11px] text-on-surface-variant">{slot.rationale}</p>
                            </div>

                            <div className="flex items-center gap-2 shrink-0 self-end sm:self-center">
                              <span className="text-[11px] font-mono font-extrabold text-emerald-700">
                                {slot.score}% match
                              </span>
                              <div
                                className={`w-5 h-5 rounded-full border flex items-center justify-center ${
                                  isSelected
                                    ? 'bg-primary border-primary text-white'
                                    : 'border-outline-variant bg-surface-container-lowest'
                                }`}
                              >
                                {isSelected && <Check className="w-3 h-3 stroke-[3]" />}
                              </div>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              )}

              {/* Tab 2 Content: Custom Timetable Proposal */}
              {activeTab === 'CUSTOM' && (
                <div className="space-y-4">
                  {/* Change Type Selector */}
                  <div className="space-y-1.5">
                    <label className="block text-xs font-bold text-on-surface uppercase tracking-wider">
                      Select Change Workflow Type <span className="text-rose-500">*</span>
                    </label>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                      <div
                        role="button"
                        tabIndex={0}
                        onClick={() => setChangeType('TEMPORARY')}
                        className={`p-3 rounded-xl border text-xs cursor-pointer transition-all space-y-1 ${
                          changeType === 'TEMPORARY'
                            ? 'border-amber-500 bg-amber-50/50 ring-1 ring-amber-500 shadow-xs'
                            : 'border-outline-variant bg-surface-container-low hover:border-outline'
                        }`}
                      >
                        <div className="flex items-center justify-between">
                          <span className="font-bold text-amber-950 flex items-center gap-1.5">
                            <Clock className="w-4 h-4 text-amber-600" />
                            Temporary Schedule Change
                          </span>
                          <span className="text-[10px] font-extrabold px-1.5 py-0.2 rounded bg-amber-200 text-amber-900">
                            ONE-TIME
                          </span>
                        </div>
                        <p className="text-[11px] text-slate-600">
                          Reschedules a single lecture occurrence (guest speaker, leave, room maintenance). The recurring timetable slot remains unchanged.
                        </p>
                      </div>

                      <div
                        role="button"
                        tabIndex={0}
                        onClick={() => setChangeType('PERMANENT')}
                        className={`p-3 rounded-xl border text-xs cursor-pointer transition-all space-y-1 ${
                          changeType === 'PERMANENT'
                            ? 'border-purple-500 bg-purple-50/50 ring-1 ring-purple-500 shadow-xs'
                            : 'border-outline-variant bg-surface-container-low hover:border-outline'
                        }`}
                      >
                        <div className="flex items-center justify-between">
                          <span className="font-bold text-purple-950 flex items-center gap-1.5">
                            <Repeat className="w-4 h-4 text-purple-600" />
                            Permanent Timetable Change
                          </span>
                          <span className="text-[10px] font-extrabold px-1.5 py-0.2 rounded bg-purple-200 text-purple-900">
                            RECURRING
                          </span>
                        </div>
                        <p className="text-[11px] text-slate-600">
                          Modifies the weekly recurring slot from an effective date onwards. Past sessions and attendance marks remain strictly preserved.
                        </p>
                      </div>
                    </div>
                  </div>

                  {/* Form fields depending on Temporary vs Permanent */}
                  <div className="p-3.5 rounded-xl bg-surface-container-low border border-outline-variant space-y-3">
                    {changeType === 'PERMANENT' ? (
                      /* Permanent Change Form Fields */
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                        <div>
                          <label className="block font-bold text-on-surface mb-1">
                            Effective Date (Starts From) <span className="text-rose-500">*</span>
                          </label>
                          <input
                            type="date"
                            required
                            value={effectiveDate}
                            onChange={(e) => setEffectiveDate(e.target.value)}
                            className="w-full p-2 rounded-lg border border-outline-variant bg-surface-container-lowest text-xs font-semibold text-on-surface"
                          />
                        </div>

                        <div>
                          <label className="block font-bold text-on-surface mb-1">
                            Proposed Recurring Day <span className="text-rose-500">*</span>
                          </label>
                          <select
                            value={proposedDayOfWeek}
                            onChange={(e) => setProposedDayOfWeek(Number(e.target.value))}
                            className="w-full p-2 rounded-lg border border-outline-variant bg-surface-container-lowest text-xs font-semibold text-on-surface"
                          >
                            {DAY_OPTIONS.map((opt) => (
                              <option key={opt.value} value={opt.value}>
                                {opt.label}
                              </option>
                            ))}
                          </select>
                        </div>

                        <div>
                          <label className="block font-bold text-on-surface mb-1">New Recurring Start Time</label>
                          <input
                            type="time"
                            value={customStartTime}
                            onChange={(e) => setCustomStartTime(e.target.value)}
                            className="w-full p-2 rounded-lg border border-outline-variant bg-surface-container-lowest text-xs font-mono font-semibold text-on-surface"
                          />
                        </div>

                        <div>
                          <label className="block font-bold text-on-surface mb-1">New Recurring End Time</label>
                          <input
                            type="time"
                            value={customEndTime}
                            onChange={(e) => setCustomEndTime(e.target.value)}
                            className="w-full p-2 rounded-lg border border-outline-variant bg-surface-container-lowest text-xs font-mono font-semibold text-on-surface"
                          />
                        </div>

                        <div>
                          <label className="block font-bold text-on-surface mb-1">Recurrence Pattern</label>
                          <select
                            value={recurrencePattern}
                            onChange={(e) => setRecurrencePattern(e.target.value as any)}
                            className="w-full p-2 rounded-lg border border-outline-variant bg-surface-container-lowest text-xs font-semibold text-on-surface"
                          >
                            <option value="WEEKLY">Every Week (Standard)</option>
                            <option value="BIWEEKLY">Every Two Weeks (Alternate)</option>
                          </select>
                        </div>

                        <div>
                          <label className="block font-bold text-on-surface mb-1">Allocated Room</label>
                          <select
                            value={customRoom}
                            onChange={(e) => setCustomRoom(Number(e.target.value))}
                            className="w-full p-2 rounded-lg border border-outline-variant bg-surface-container-lowest text-xs font-semibold text-on-surface"
                          >
                            {ROOMS.map((rm) => (
                              <option key={rm.id} value={rm.id}>
                                {rm.name}
                              </option>
                            ))}
                          </select>
                        </div>
                      </div>
                    ) : (
                      /* Temporary Change Form Fields */
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                        <div>
                          <label className="block font-bold text-on-surface mb-1">Requested Change Focus</label>
                          <select
                            value={changeTarget}
                            onChange={(e) => setChangeTarget(e.target.value as any)}
                            className="w-full p-2 rounded-lg border border-outline-variant bg-surface-container-lowest text-xs font-semibold text-on-surface"
                          >
                            <option value="TIME">Time Slot Only</option>
                            <option value="DAY">Day / Date Change</option>
                            <option value="ROOM">Room Allocation</option>
                            <option value="FACULTY">Substitute Faculty Assignment</option>
                            <option value="OTHER">Other Adjustment</option>
                          </select>
                        </div>

                        <div>
                          <label className="block font-bold text-on-surface mb-1">Proposed Replacement Date</label>
                          <input
                            type="date"
                            value={customDate || chosenEntry?.date || ''}
                            onChange={(e) => setCustomDate(e.target.value)}
                            className="w-full p-2 rounded-lg border border-outline-variant bg-surface-container-lowest text-xs font-semibold text-on-surface"
                          />
                        </div>

                        <div>
                          <label className="block font-bold text-on-surface mb-1">Target Start Time</label>
                          <input
                            type="time"
                            value={customStartTime}
                            onChange={(e) => setCustomStartTime(e.target.value)}
                            className="w-full p-2 rounded-lg border border-outline-variant bg-surface-container-lowest text-xs font-mono font-semibold text-on-surface"
                          />
                        </div>

                        <div>
                          <label className="block font-bold text-on-surface mb-1">Target End Time</label>
                          <input
                            type="time"
                            value={customEndTime}
                            onChange={(e) => setCustomEndTime(e.target.value)}
                            className="w-full p-2 rounded-lg border border-outline-variant bg-surface-container-lowest text-xs font-mono font-semibold text-on-surface"
                          />
                        </div>

                        <div className="sm:col-span-2">
                          <label className="block font-bold text-on-surface mb-1">Preferred Room</label>
                          <select
                            value={customRoom}
                            onChange={(e) => setCustomRoom(Number(e.target.value))}
                            className="w-full p-2 rounded-lg border border-outline-variant bg-surface-container-lowest text-xs font-semibold text-on-surface"
                          >
                            {ROOMS.map((rm) => (
                              <option key={rm.id} value={rm.id}>
                                {rm.name}
                              </option>
                            ))}
                          </select>
                        </div>
                      </div>
                    )}
                  </div>
                </div>
              )}

              {/* Justification, Urgency, & Evidence Attachment */}
              <div className="space-y-3 pt-2 border-t border-outline-variant">
                <div className="flex items-center justify-between">
                  <label className="block text-xs font-bold text-on-surface">
                    Reason &amp; Academic Justification <span className="text-rose-500">*</span>
                  </label>
                  <div className="flex items-center gap-2">
                    <span className="text-[11px] font-semibold text-on-surface-variant">Urgency:</span>
                    <button
                      type="button"
                      onClick={() => setUrgency('NORMAL')}
                      className={`px-2 py-0.5 rounded text-[11px] font-bold transition-all ${
                        urgency === 'NORMAL'
                          ? 'bg-primary text-on-primary'
                          : 'bg-surface-container text-on-surface-variant hover:text-on-surface'
                      }`}
                    >
                      Normal
                    </button>
                    <button
                      type="button"
                      onClick={() => setUrgency('URGENT')}
                      className={`px-2 py-0.5 rounded text-[11px] font-bold transition-all flex items-center gap-1 ${
                        urgency === 'URGENT'
                          ? 'bg-rose-600 text-white'
                          : 'bg-surface-container text-on-surface-variant hover:text-rose-600'
                      }`}
                    >
                      <Flame className="w-3 h-3" /> Urgent
                    </button>
                  </div>
                </div>

                <textarea
                  rows={2}
                  required
                  placeholder="Explain why this timetable adjustment is needed (e.g. guest speaker arrival, medical leave, lab equipment maintenance, syllabus alignment)..."
                  value={reason}
                  onChange={(e) => setReason(e.target.value)}
                  className="w-full p-2.5 rounded-xl border border-outline-variant bg-surface-container-lowest text-xs text-on-surface focus:outline-hidden focus:ring-1 focus:ring-primary"
                />

                <input
                  type="text"
                  placeholder="Optional additional notes for HOD or timetable committee..."
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  className="w-full p-2 rounded-lg border border-outline-variant bg-surface-container-lowest text-xs text-on-surface focus:outline-hidden focus:ring-1 focus:ring-primary"
                />

                {/* Supporting Document Upload */}
                <div className="p-3 rounded-xl bg-surface-container-low border border-outline-variant space-y-2">
                  <div className="flex items-center justify-between">
                    <label className="text-xs font-bold text-on-surface flex items-center gap-1.5">
                      <FileText className="w-3.5 h-3.5 text-primary" />
                      Supporting Evidence / Approval Notice (Optional)
                    </label>
                    {evidenceFile && (
                      <button
                        type="button"
                        onClick={() => {
                          setEvidenceFile(null);
                          if (fileInputRef.current) fileInputRef.current.value = '';
                        }}
                        className="text-[11px] text-rose-600 hover:text-rose-800 font-bold"
                      >
                        Remove Attachment
                      </button>
                    )}
                  </div>

                  {!evidenceFile ? (
                    <div
                      onClick={() => fileInputRef.current?.click()}
                      className="p-3 rounded-lg border border-dashed border-outline-variant hover:border-primary bg-surface-container-lowest text-center cursor-pointer transition-all"
                    >
                      <UploadCloud className="w-5 h-5 text-on-surface-variant mx-auto mb-1" />
                      <span className="text-xs text-primary font-bold">Browse or attach supporting document</span>
                      <p className="text-[10px] text-on-surface-variant mt-0.5">PDF, PNG, JPG up to 10MB (e.g., department circular, guest letter)</p>
                    </div>
                  ) : (
                    <div className="flex items-center justify-between p-2 rounded-lg bg-surface-container-lowest border border-outline-variant text-xs">
                      <div className="flex items-center gap-2 truncate">
                        <FileText className="w-4 h-4 text-primary shrink-0" />
                        <span className="font-semibold text-on-surface truncate">{evidenceFile.name}</span>
                        <span className="text-on-surface-variant text-[11px]">({(evidenceFile.size / 1024).toFixed(1)} KB)</span>
                      </div>
                      <span className="px-2 py-0.5 rounded bg-emerald-100 text-emerald-800 text-[10px] font-bold">Ready</span>
                    </div>
                  )}

                  <input
                    ref={fileInputRef}
                    type="file"
                    accept=".pdf,.png,.jpg,.jpeg,.doc,.docx"
                    onChange={handleFileChange}
                    className="hidden"
                  />
                </div>
              </div>

              {/* Submit Buttons */}
              <div className="flex items-center justify-end gap-2 pt-3 border-t border-outline-variant">
                <Button type="button" variant="secondary" size="sm" onClick={onClose}>
                  Cancel
                </Button>
                <Button type="submit" size="sm" disabled={submitting} className="font-bold">
                  <Send className="w-3.5 h-3.5 mr-1" />
                  {submitting
                    ? 'Submitting...'
                    : changeType === 'PERMANENT' && activeTab === 'CUSTOM'
                    ? 'Submit Permanent Change Request'
                    : 'Submit Request for HOD Review'}
                </Button>
              </div>
            </form>
          ) : (
            /* Tab 3: My Requests History */
            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <h3 className="text-xs font-bold uppercase tracking-wider text-on-surface-variant">
                  Track Your Timetable Change Requests
                </h3>
                <Button
                  size="sm"
                  variant="secondary"
                  onClick={fetchMyRequests}
                  disabled={loadingRequests}
                  className="text-xs"
                >
                  <RotateCcw className={`w-3.5 h-3.5 mr-1 ${loadingRequests ? 'animate-spin' : ''}`} />
                  Refresh
                </Button>
              </div>

              {loadingRequests ? (
                <div className="p-8 text-center text-xs text-on-surface-variant">Loading your requests...</div>
              ) : myRequests.length === 0 ? (
                <div className="p-8 text-center text-xs text-on-surface-variant bg-surface-container-low rounded-xl">
                  No timetable requests submitted yet. Use the other tabs to propose changes.
                </div>
              ) : (
                <div className="space-y-2.5">
                  {myRequests.map((req) => {
                    const isClarifying = clarifyingId === req.id;
                    const isPerm = req.change_type === 'PERMANENT';
                    return (
                      <div
                        key={req.id}
                        className={`p-3.5 rounded-xl border space-y-2 text-xs ${
                          isPerm
                            ? 'border-purple-200 bg-purple-50/10'
                            : 'border-outline-variant bg-surface-container-lowest'
                        }`}
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div>
                            <div className="flex flex-wrap items-center gap-1.5 mb-1">
                              <span
                                className={cn(
                                  'inline-flex items-center px-2 py-0.5 rounded-full font-bold text-[10px]',
                                  req.status === 'APPROVED'
                                    ? 'bg-emerald-100 text-emerald-800'
                                    : req.status === 'REJECTED'
                                    ? 'bg-rose-100 text-rose-800'
                                    : req.status === 'MORE_INFO_REQUIRED'
                                    ? 'bg-amber-100 text-amber-800'
                                    : req.status === 'IMPLEMENTED'
                                    ? 'bg-blue-100 text-blue-800'
                                    : req.status === 'FAILED'
                                    ? 'bg-rose-100 text-rose-800'
                                    : 'bg-slate-100 text-slate-700'
                                )}
                              >
                                {req.status.replace(/_/g, ' ')}
                              </span>

                              {isPerm ? (
                                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-extrabold bg-purple-100 text-purple-900 border border-purple-200">
                                  <Repeat className="w-3 h-3 text-purple-700" /> PERMANENT
                                </span>
                              ) : (
                                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-extrabold bg-amber-100 text-amber-900 border border-amber-200">
                                  <Clock className="w-3 h-3 text-amber-700" /> TEMPORARY
                                </span>
                              )}

                              {req.urgency === 'URGENT' && (
                                <span className="px-1.5 py-0.2 rounded bg-rose-600 text-white font-extrabold text-[9.5px]">
                                  URGENT
                                </span>
                              )}
                              <span className="text-on-surface-variant text-[11px] font-mono">
                                Ref #{req.id} • {new Date(req.created_at).toLocaleDateString()}
                              </span>
                            </div>
                            <h4 className="font-bold text-on-surface">
                              {req.subject_code} — {req.subject_name} ({req.division_name})
                            </h4>
                          </div>

                          {['SUBMITTED', 'UNDER_REVIEW', 'MORE_INFO_REQUIRED'].includes(req.status) && (
                            <Button
                              size="sm"
                              variant="secondary"
                              onClick={() => handleWithdraw(req.id)}
                              className="text-[11px] text-rose-700 hover:text-rose-800"
                            >
                              Withdraw
                            </Button>
                          )}
                        </div>

                        {/* Current vs Proposed snippet */}
                        <div className="p-2.5 rounded-lg bg-surface-container-low grid grid-cols-2 gap-2 text-[11px]">
                          <div>
                            <span className="text-on-surface-variant block font-bold uppercase text-[9.5px]">
                              {isPerm ? 'Current Recurring Slot:' : 'Original Slot:'}
                            </span>
                            <span className="font-semibold text-on-surface">
                              {req.current_date || 'Weekly'} • {req.current_start_time.slice(0, 5)}–{req.current_end_time.slice(0, 5)} ({req.current_room_name})
                            </span>
                          </div>
                          <div>
                            <span className="text-primary block font-bold uppercase text-[9.5px]">
                              {isPerm ? 'New Recurring Slot:' : 'Replacement Slot:'}
                            </span>
                            <span className="font-semibold text-primary">
                              {isPerm
                                ? `Effective: ${req.effective_date} • ${req.proposed_start_time?.slice(0, 5)}–${req.proposed_end_time?.slice(0, 5)}`
                                : `${req.proposed_date || 'Flexible'} • ${req.proposed_start_time?.slice(0, 5)}–${req.proposed_end_time?.slice(0, 5)}`}
                            </span>
                          </div>
                        </div>

                        <p className="text-slate-700">
                          <strong>Reason: </strong> {req.reason}
                        </p>

                        {req.supporting_document && (
                          <div className="pt-1">
                            <a
                              href={req.supporting_document}
                              target="_blank"
                              rel="noreferrer"
                              className="inline-flex items-center gap-1 text-[11px] text-primary font-bold hover:underline"
                            >
                              <FileText className="w-3.5 h-3.5" />
                              View Attached Document
                              <ExternalLink className="w-3 h-3" />
                            </a>
                          </div>
                        )}

                        {/* Reviewer remarks */}
                        {req.reviewer_comments && (
                          <div className="p-2 rounded bg-slate-100 text-[11px] text-slate-800">
                            <strong>Reviewer Note ({req.reviewed_by_name || 'HOD'}): </strong>
                            {req.reviewer_comments}
                          </div>
                        )}

                        {/* Clarification prompt */}
                        {req.status === 'MORE_INFO_REQUIRED' && (
                          <div className="p-2.5 rounded-lg bg-amber-50 border border-amber-200 text-amber-900 space-y-2">
                            <div className="flex items-center gap-1 font-bold text-[11px]">
                              <HelpCircle className="w-3.5 h-3.5 text-amber-700" />
                              Clarification Required by HOD:
                            </div>
                            <p className="text-[11px]">{req.reviewer_comments}</p>

                            {!isClarifying ? (
                              <Button
                                size="sm"
                                variant="primary"
                                onClick={() => {
                                  setClarifyingId(req.id);
                                  setClarificationText('');
                                }}
                                className="text-xs font-bold"
                              >
                                Respond to HOD
                              </Button>
                            ) : (
                              <div className="space-y-2 pt-2 border-t border-amber-300">
                                <textarea
                                  rows={2}
                                  placeholder="Provide the requested details or alternative choices..."
                                  value={clarificationText}
                                  onChange={(e) => setClarificationText(e.target.value)}
                                  className="w-full p-2 rounded-lg border border-amber-300 bg-white text-xs text-on-surface"
                                />
                                <div className="flex items-center justify-end gap-2">
                                  <Button size="sm" variant="secondary" onClick={() => setClarifyingId(null)}>
                                    Cancel
                                  </Button>
                                  <Button
                                    size="sm"
                                    variant="primary"
                                    disabled={submittingClarification}
                                    onClick={() => handleSendClarification(req.id)}
                                  >
                                    Submit Response
                                  </Button>
                                </div>
                              </div>
                            )}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
