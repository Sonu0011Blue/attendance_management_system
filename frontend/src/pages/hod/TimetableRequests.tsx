import React, { useState, useEffect, useMemo, useCallback } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
  CalendarDays,
  Clock,
  CheckCircle2,
  XCircle,
  HelpCircle,
  AlertTriangle,
  Flame,
  Search,
  RefreshCw,
  Send,
  MessageSquare,
  Sparkles,
  Repeat,
  FileText,
  ShieldAlert,
  ExternalLink,
} from 'lucide-react';
import { orThrow, timetableApi, TimetableChangeRequestItem } from '../../lib/api';
import { Card, Button } from '../../components/ui';

const DAY_NAMES = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];

export default function TimetableRequests() {
  const [searchParams] = useSearchParams();
  const targetId = searchParams.get('id');

  const [requests, setRequests] = useState<TimetableChangeRequestItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  // Filters
  const [statusTab, setStatusTab] = useState<'PENDING' | 'APPROVED' | 'MORE_INFO' | 'RESOLVED' | 'ALL'>('PENDING');
  const [changeTypeFilter, setChangeTypeFilter] = useState<'ALL' | 'TEMPORARY' | 'PERMANENT'>('ALL');
  const [searchQuery, setSearchQuery] = useState('');
  const [urgencyFilter, setUrgencyFilter] = useState<'ALL' | 'NORMAL' | 'URGENT'>('ALL');

  // Decision Modal State
  const [activeRequest, setActiveRequest] = useState<TimetableChangeRequestItem | null>(null);
  const [actionType, setActionType] = useState<'APPROVE' | 'REJECT' | 'MORE_INFO' | null>(null);
  const [decisionComments, setDecisionComments] = useState('');
  const [implementNow, setImplementNow] = useState(false);
  const [confirmPermanent, setConfirmPermanent] = useState(false);
  const [submittingAction, setSubmittingAction] = useState(false);

  // Conflict Inspection State
  const [inspectingConflictsId, setInspectingConflictsId] = useState<number | null>(null);
  const [conflictResults, setConflictResults] = useState<Record<number, { has_conflicts: boolean; conflicts: Array<{ type: string; message: string }> }>>({});
  const [checkingConflict, setCheckingConflict] = useState(false);

  // Comment Thread Modal State
  const [commentRequest, setCommentRequest] = useState<TimetableChangeRequestItem | null>(null);
  const [newComment, setNewComment] = useState('');
  const [isInternalComment, setIsInternalComment] = useState(false);
  const [postingComment, setPostingComment] = useState(false);

  const fetchRequests = useCallback(async () => {
    try {
      setError(null);
      const res = await timetableApi.getChangeRequests();
      if (res.ok && res.data) {
        const list = Array.isArray(res.data) ? res.data : res.data.results || [];
        setRequests(list);
      }
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Failed to load timetable change requests');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    fetchRequests();
  }, [fetchRequests]);

  const handleRefresh = () => {
    setRefreshing(true);
    fetchRequests();
  };

  // Run live conflict check on request
  const checkLiveConflicts = async (reqId: number) => {
    setInspectingConflictsId(reqId);
    setCheckingConflict(true);
    try {
      const res = await timetableApi.getConflicts(reqId);
      if (res.ok && res.data) {
        setConflictResults((prev) => ({
          ...prev,
          [reqId]: {
            has_conflicts: res.data!.has_conflicts,
            conflicts: res.data!.conflicts,
          },
        }));
      }
    } catch (err) {
      console.warn('Conflict check failed', err);
    } finally {
      setCheckingConflict(false);
    }
  };

  // Filtered requests
  const filteredRequests = useMemo(() => {
    return requests.filter((r) => {
      // Status tab
      if (statusTab === 'PENDING') {
        if (!['SUBMITTED', 'UNDER_REVIEW'].includes(r.status)) return false;
      } else if (statusTab === 'APPROVED') {
        if (!['APPROVED', 'FAILED'].includes(r.status)) return false;
      } else if (statusTab === 'MORE_INFO') {
        if (r.status !== 'MORE_INFO_REQUIRED') return false;
      } else if (statusTab === 'RESOLVED') {
        if (!['IMPLEMENTED', 'REJECTED', 'WITHDRAWN'].includes(r.status)) return false;
      }

      // Change Type filter
      if (changeTypeFilter !== 'ALL') {
        const type = r.change_type || 'TEMPORARY';
        if (type !== changeTypeFilter) return false;
      }

      // Urgency filter
      if (urgencyFilter !== 'ALL' && r.urgency !== urgencyFilter) {
        return false;
      }

      // Search query
      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase();
        const matches =
          r.subject_code.toLowerCase().includes(q) ||
          r.subject_name.toLowerCase().includes(q) ||
          r.division_name.toLowerCase().includes(q) ||
          r.requester_name.toLowerCase().includes(q) ||
          r.reason.toLowerCase().includes(q);
        if (!matches) return false;
      }

      return true;
    });
  }, [requests, statusTab, changeTypeFilter, urgencyFilter, searchQuery]);

  // Open target item if ID in URL
  useEffect(() => {
    if (targetId && requests.length > 0) {
      const found = requests.find((r) => String(r.id) === targetId);
      if (found) {
        if (['SUBMITTED', 'UNDER_REVIEW'].includes(found.status)) setStatusTab('PENDING');
        else if (['APPROVED', 'FAILED'].includes(found.status)) setStatusTab('APPROVED');
        else if (found.status === 'MORE_INFO_REQUIRED') setStatusTab('MORE_INFO');
        else setStatusTab('RESOLVED');
      }
    }
  }, [targetId, requests]);

  // Open review modal with auto conflict check
  const handleOpenReview = (req: TimetableChangeRequestItem, action: 'APPROVE' | 'REJECT' | 'MORE_INFO') => {
    setActiveRequest(req);
    setActionType(action);
    setDecisionComments('');
    setImplementNow(false);
    setConfirmPermanent(false);
    if (action === 'APPROVE') {
      checkLiveConflicts(req.id);
    }
  };

  // Handle Review Submission
  const handleReviewSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeRequest || !actionType) return;

    if (actionType === 'APPROVE' && activeRequest.change_type === 'PERMANENT' && !confirmPermanent) {
      setError('You must confirm the permanent schedule alteration checkbox before approving.');
      return;
    }

    if (actionType === 'REJECT' && !decisionComments.trim()) {
      setError('A rejection reason is mandatory.');
      return;
    }
    if (actionType === 'MORE_INFO' && !decisionComments.trim()) {
      setError('Please specify what clarification or additional information is required.');
      return;
    }

    setSubmittingAction(true);
    setError(null);

    const decisionCode =
      actionType === 'APPROVE'
        ? 'APPROVED'
        : actionType === 'REJECT'
        ? 'REJECTED'
        : 'MORE_INFO_REQUIRED';

    try {
      await orThrow(timetableApi.reviewChangeRequest(activeRequest.id, {
        decision: decisionCode,
        comments: decisionComments,
        implement_now: actionType === 'APPROVE' ? implementNow : false,
      }));

      setSuccessMsg(
        actionType === 'APPROVE'
          ? implementNow
            ? activeRequest.change_type === 'PERMANENT'
              ? 'Permanent timetable change approved and live weekly schedule updated!'
              : 'Temporary change approved and lecture occurrence rescheduled!'
            : 'Request approved successfully. Awaiting final schedule implementation.'
          : actionType === 'REJECT'
          ? 'Request marked as rejected.'
          : 'Clarification inquiry dispatched to faculty member.'
      );

      setActiveRequest(null);
      setActionType(null);
      setDecisionComments('');
      setImplementNow(false);
      setConfirmPermanent(false);
      fetchRequests();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Action failed');
    } finally {
      setSubmittingAction(false);
    }
  };

  // Handle Implementation Direct Call
  const handleImplement = async (req: TimetableChangeRequestItem) => {
    const isPerm = req.change_type === 'PERMANENT';
    const confirmMsg = isPerm
      ? `Apply PERMANENT timetable change for ${req.subject_code} (${req.division_name})? This will update the recurring schedule from ${req.effective_date || 'effective date'} onwards. Past sessions and attendance marks remain strictly preserved.`
      : `Implement TEMPORARY schedule change for ${req.subject_code} on ${req.proposed_date}?`;

    if (!window.confirm(confirmMsg)) {
      return;
    }
    setSubmittingAction(true);
    setError(null);
    try {
      await orThrow(timetableApi.implementChangeRequest(req.id));
      setSuccessMsg(`Change request #${req.id} implemented successfully into official timetable.`);
      fetchRequests();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Failed to implement timetable change');
    } finally {
      setSubmittingAction(false);
    }
  };

  // Handle Adding Comment
  const handleAddComment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!commentRequest || !newComment.trim()) return;
    setPostingComment(true);
    try {
      await orThrow(timetableApi.addChangeRequestComment(commentRequest.id, newComment, isInternalComment));
      setNewComment('');
      fetchRequests();
      const updated = await timetableApi.getChangeRequest(commentRequest.id);
      if (updated.ok && updated.data) {
        setCommentRequest(updated.data);
      }
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Failed to post comment');
    } finally {
      setPostingComment(false);
    }
  };

  const getStatusBadge = (status: string) => {
    switch (status) {
      case 'SUBMITTED':
        return <span className="inline-flex items-center px-2 py-0.5 rounded-full text-xs font-bold bg-blue-100 text-blue-800">SUBMITTED</span>;
      case 'UNDER_REVIEW':
        return <span className="inline-flex items-center px-2 py-0.5 rounded-full text-xs font-bold bg-slate-100 text-slate-800">UNDER REVIEW</span>;
      case 'MORE_INFO_REQUIRED':
        return <span className="inline-flex items-center px-2 py-0.5 rounded-full text-xs font-bold text-amber-800 bg-amber-100 border border-amber-300">NEEDS CLARIFICATION</span>;
      case 'APPROVED':
        return <span className="inline-flex items-center px-2 py-0.5 rounded-full text-xs font-bold bg-emerald-100 text-emerald-800 border border-emerald-300">APPROVED (PENDING IMPLEMENTATION)</span>;
      case 'IMPLEMENTED':
        return <span className="inline-flex items-center px-2 py-0.5 rounded-full text-xs font-bold bg-blue-100 text-blue-800 border border-blue-400">IMPLEMENTED IN SCHEDULE</span>;
      case 'FAILED':
        return <span className="inline-flex items-center px-2 py-0.5 rounded-full text-xs font-bold bg-rose-100 text-rose-800 border border-rose-300">IMPLEMENTATION FAILED</span>;
      case 'REJECTED':
        return <span className="inline-flex items-center px-2 py-0.5 rounded-full text-xs font-bold bg-rose-100 text-rose-800">REJECTED</span>;
      case 'WITHDRAWN':
        return <span className="inline-flex items-center px-2 py-0.5 rounded-full text-xs font-bold text-slate-500 bg-slate-100">WITHDRAWN</span>;
      default:
        return <span className="inline-flex items-center px-2 py-0.5 rounded-full text-xs font-bold bg-slate-100 text-slate-700">{status}</span>;
    }
  };

  const getChangeTypeBadge = (type?: 'TEMPORARY' | 'PERMANENT') => {
    if (type === 'PERMANENT') {
      return (
        <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-xs font-extrabold uppercase tracking-wide bg-purple-100 text-purple-900 border border-purple-300">
          <Repeat className="w-3.5 h-3.5 text-purple-700" />
          PERMANENT TIMETABLE CHANGE
        </span>
      );
    }
    return (
      <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-xs font-extrabold uppercase tracking-wide bg-amber-100 text-amber-900 border border-amber-300">
        <Clock className="w-3.5 h-3.5 text-amber-700" />
        TEMPORARY SCHEDULE CHANGE
      </span>
    );
  };

  return (
    <div className="space-y-6 max-w-7xl mx-auto px-4 py-6">
      {/* 1. Header & Quick Metrics */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2">
            <span className="px-2.5 py-0.5 rounded-full bg-primary/10 text-primary font-label-sm text-xs font-semibold uppercase tracking-wider">
              Governance &amp; Timetable Control
            </span>
          </div>
          <h1 className="text-2xl font-extrabold text-on-surface tracking-tight mt-1 flex items-center gap-2">
            <CalendarDays className="w-7 h-7 text-primary" />
            Timetable Change Requests
          </h1>
          <p className="text-sm text-on-surface-variant mt-0.5">
            Evaluate temporary single-date rescheduling vs permanent recurring slot alterations with automated collision detection.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <Button
            variant="secondary"
            size="sm"
            onClick={handleRefresh}
            disabled={refreshing}
            className="flex items-center gap-1.5"
          >
            <RefreshCw className={`w-4 h-4 ${refreshing ? 'animate-spin' : ''}`} />
            Refresh Queue
          </Button>
        </div>
      </div>

      {/* Messages */}
      {error && (
        <div className="p-4 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 text-sm flex items-start gap-2 animate-in fade-in">
          <AlertTriangle className="w-5 h-5 shrink-0 mt-0.5 text-rose-600" />
          <div className="flex-1">
            <span className="font-bold">Action Notice: </span>
            {error}
          </div>
          <button onClick={() => setError(null)} className="text-rose-500 hover:text-rose-700 font-bold ml-2">✕</button>
        </div>
      )}

      {successMsg && (
        <div className="p-4 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-800 text-sm flex items-start gap-2 animate-in fade-in">
          <CheckCircle2 className="w-5 h-5 shrink-0 mt-0.5 text-emerald-600" />
          <div className="flex-1 font-semibold">{successMsg}</div>
          <button onClick={() => setSuccessMsg(null)} className="text-emerald-500 hover:text-emerald-700 font-bold ml-2">✕</button>
        </div>
      )}

      {/* 2. Top Filter Navigation Tabs & Controls */}
      <div className="space-y-3 border-b border-outline-variant pb-4">
        {/* Status Tabs */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap gap-1.5">
            <button
              onClick={() => setStatusTab('PENDING')}
              className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all flex items-center gap-1.5 ${
                statusTab === 'PENDING'
                  ? 'bg-primary text-on-primary shadow-xs'
                  : 'bg-surface-container-low text-on-surface-variant hover:text-on-surface'
              }`}
            >
              <Clock className="w-3.5 h-3.5" />
              Pending Review
              <span className="ml-1 px-1.5 py-0.2 rounded-full text-[10px] bg-black/20 text-white font-mono">
                {requests.filter((r) => ['SUBMITTED', 'UNDER_REVIEW'].includes(r.status)).length}
              </span>
            </button>

            <button
              onClick={() => setStatusTab('APPROVED')}
              className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all flex items-center gap-1.5 ${
                statusTab === 'APPROVED'
                  ? 'bg-emerald-700 text-white shadow-xs'
                  : 'bg-surface-container-low text-on-surface-variant hover:text-on-surface'
              }`}
            >
              <CheckCircle2 className="w-3.5 h-3.5" />
              Approved (To Implement)
              <span className="ml-1 px-1.5 py-0.2 rounded-full text-[10px] bg-black/20 text-white font-mono">
                {requests.filter((r) => ['APPROVED', 'FAILED'].includes(r.status)).length}
              </span>
            </button>

            <button
              onClick={() => setStatusTab('MORE_INFO')}
              className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all flex items-center gap-1.5 ${
                statusTab === 'MORE_INFO'
                  ? 'bg-amber-700 text-white shadow-xs'
                  : 'bg-surface-container-low text-on-surface-variant hover:text-on-surface'
              }`}
            >
              <HelpCircle className="w-3.5 h-3.5" />
              Needs Clarification
              <span className="ml-1 px-1.5 py-0.2 rounded-full text-[10px] bg-black/20 text-white font-mono">
                {requests.filter((r) => r.status === 'MORE_INFO_REQUIRED').length}
              </span>
            </button>

            <button
              onClick={() => setStatusTab('RESOLVED')}
              className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all flex items-center gap-1.5 ${
                statusTab === 'RESOLVED'
                  ? 'bg-slate-700 text-white shadow-xs'
                  : 'bg-surface-container-low text-on-surface-variant hover:text-on-surface'
              }`}
            >
              Resolved / Archived
              <span className="ml-1 px-1.5 py-0.2 rounded-full text-[10px] bg-black/20 text-white font-mono">
                {requests.filter((r) => ['IMPLEMENTED', 'REJECTED', 'WITHDRAWN'].includes(r.status)).length}
              </span>
            </button>

            <button
              onClick={() => setStatusTab('ALL')}
              className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all ${
                statusTab === 'ALL'
                  ? 'bg-surface-container-highest text-on-surface shadow-xs'
                  : 'bg-surface-container-low text-on-surface-variant hover:text-on-surface'
              }`}
            >
              All ({requests.length})
            </button>
          </div>

          {/* Search Box */}
          <div className="relative">
            <Search className="w-3.5 h-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 text-on-surface-variant" />
            <input
              type="text"
              placeholder="Search subject, faculty, class..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="pl-8 pr-3 py-1.5 rounded-lg border border-outline-variant bg-surface-container-lowest text-xs text-on-surface w-48 sm:w-64 focus:outline-hidden focus:ring-1 focus:ring-primary"
            />
          </div>
        </div>

        {/* Change Type Filter + Urgency Filter Row */}
        <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
          <div className="flex items-center gap-2">
            <span className="text-xs font-bold text-on-surface-variant uppercase tracking-wider">Change Type:</span>
            <div className="inline-flex rounded-lg border border-outline-variant bg-surface-container-lowest p-0.5">
              <button
                type="button"
                onClick={() => setChangeTypeFilter('ALL')}
                className={`px-2.5 py-1 rounded-md text-xs font-semibold transition-all ${
                  changeTypeFilter === 'ALL'
                    ? 'bg-primary text-on-primary shadow-xs'
                    : 'text-on-surface-variant hover:text-on-surface'
                }`}
              >
                All Types
              </button>
              <button
                type="button"
                onClick={() => setChangeTypeFilter('TEMPORARY')}
                className={`px-2.5 py-1 rounded-md text-xs font-semibold transition-all flex items-center gap-1 ${
                  changeTypeFilter === 'TEMPORARY'
                    ? 'bg-amber-600 text-white shadow-xs'
                    : 'text-on-surface-variant hover:text-on-surface'
                }`}
              >
                <Clock className="w-3 h-3" />
                Temporary ({requests.filter((r) => (r.change_type || 'TEMPORARY') === 'TEMPORARY').length})
              </button>
              <button
                type="button"
                onClick={() => setChangeTypeFilter('PERMANENT')}
                className={`px-2.5 py-1 rounded-md text-xs font-semibold transition-all flex items-center gap-1 ${
                  changeTypeFilter === 'PERMANENT'
                    ? 'bg-purple-600 text-white shadow-xs'
                    : 'text-on-surface-variant hover:text-on-surface'
                }`}
              >
                <Repeat className="w-3 h-3" />
                Permanent ({requests.filter((r) => r.change_type === 'PERMANENT').length})
              </button>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <span className="text-xs font-bold text-on-surface-variant uppercase tracking-wider">Urgency:</span>
            <select
              value={urgencyFilter}
              onChange={(e) => setUrgencyFilter(e.target.value as any)}
              className="px-2.5 py-1 rounded-lg border border-outline-variant bg-surface-container-lowest text-xs font-semibold text-on-surface"
            >
              <option value="ALL">All Urgencies</option>
              <option value="NORMAL">Normal</option>
              <option value="URGENT">🔥 Urgent Only</option>
            </select>
          </div>
        </div>
      </div>

      {/* 3. Request Cards List */}
      {loading ? (
        <div className="py-20 text-center text-on-surface-variant flex flex-col items-center justify-center gap-2">
          <RefreshCw className="w-8 h-8 animate-spin text-primary" />
          <p className="text-sm font-semibold">Loading timetable change requests...</p>
        </div>
      ) : filteredRequests.length === 0 ? (
        <Card className="p-12 text-center text-on-surface-variant">
          <CalendarDays className="w-12 h-12 mx-auto text-outline-variant mb-2 opacity-60" />
          <h3 className="text-base font-bold text-on-surface">No Timetable Requests in this View</h3>
          <p className="text-xs text-on-surface-variant max-w-md mx-auto mt-1">
            {searchQuery
              ? 'No requests matched your search criteria.'
              : statusTab === 'PENDING'
              ? 'All pending timetable change requests have been reviewed!'
              : 'No items currently in this category.'}
          </p>
        </Card>
      ) : (
        <div className="space-y-4">
          {filteredRequests.map((req) => {
            const isPerm = req.change_type === 'PERMANENT';
            const isUrgent = req.urgency === 'URGENT';
            const isPending = ['SUBMITTED', 'UNDER_REVIEW'].includes(req.status);
            const isApproved = req.status === 'APPROVED';
            const isFailed = req.status === 'FAILED';
            const hasInitialConflict = req.conflict_audit_data && req.conflict_audit_data.length > 0;
            const liveConflict = conflictResults[req.id];
            const hasConflict = liveConflict ? liveConflict.has_conflicts : hasInitialConflict;
            const conflictsList = liveConflict ? liveConflict.conflicts : req.conflict_audit_data || [];

            return (
              <Card
                key={req.id}
                className={`p-5 rounded-2xl border transition-all ${
                  isUrgent
                    ? 'border-rose-300 bg-rose-50/20 shadow-xs'
                    : isPerm
                    ? 'border-purple-200 bg-purple-50/10 hover:border-purple-400'
                    : 'border-outline-variant bg-surface-container-lowest hover:border-primary/40'
                }`}
              >
                {/* Header row */}
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="space-y-1.5">
                    <div className="flex flex-wrap items-center gap-2">
                      {getStatusBadge(req.status)}
                      {getChangeTypeBadge(req.change_type)}
                      {isUrgent && (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[11px] font-extrabold uppercase tracking-wider bg-rose-600 text-white">
                          <Flame className="w-3 h-3" /> URGENT
                        </span>
                      )}
                      <span className="text-xs text-on-surface-variant font-mono">
                        Ref #{req.id} • {new Date(req.created_at).toLocaleDateString()}
                      </span>
                    </div>

                    <h2 className="text-lg font-bold text-on-surface flex items-center gap-2">
                      <span className="font-mono text-primary">{req.subject_code}</span> — {req.subject_name}
                    </h2>
                    <p className="text-xs text-on-surface-variant font-medium flex flex-wrap items-center gap-2">
                      <span className="font-bold text-slate-800">{req.division_name}</span>
                      {req.batch && <span className="text-blue-700 font-bold">({req.batch})</span>}
                      <span>• Requested by: <strong className="text-slate-900">{req.requester_name}</strong> ({req.requester_email})</span>
                    </p>

                    {/* Scope Banner */}
                    <div className="pt-0.5">
                      {isPerm ? (
                        <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-bold bg-purple-50 text-purple-950 border border-purple-200">
                          <Repeat className="w-3.5 h-3.5 text-purple-700" />
                          <span>
                            Permanent Timetable Restructuring · Effective from{' '}
                            <strong className="underline">{req.effective_date || 'Approved Date'}</strong> onwards ({req.recurrence_pattern || 'Weekly'})
                          </span>
                        </div>
                      ) : (
                        <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-bold bg-amber-50 text-amber-950 border border-amber-200">
                          <Clock className="w-3.5 h-3.5 text-amber-700" />
                          <span>
                            One-Time Rescheduling for Target Date:{' '}
                            <strong className="underline">{req.proposed_date || req.current_date}</strong> (Recurring slot remains untouched)
                          </span>
                        </div>
                      )}
                    </div>
                  </div>

                  {/* Actions Column */}
                  <div className="flex flex-wrap items-center gap-2 self-start">
                    <button
                      type="button"
                      onClick={() => setCommentRequest(req)}
                      className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-outline-variant text-xs font-semibold text-on-surface hover:bg-surface-container transition-all"
                    >
                      <MessageSquare className="w-3.5 h-3.5 text-primary" />
                      Comments ({req.comments?.length || 0})
                    </button>

                    <button
                      type="button"
                      onClick={() => checkLiveConflicts(req.id)}
                      disabled={checkingConflict && inspectingConflictsId === req.id}
                      className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-outline-variant text-xs font-semibold text-on-surface hover:bg-surface-container transition-all"
                    >
                      <ShieldAlert className="w-3.5 h-3.5 text-indigo-600" />
                      {checkingConflict && inspectingConflictsId === req.id ? 'Checking...' : 'Check Conflicts'}
                    </button>

                    {isPending && (
                      <div className="flex items-center gap-1.5">
                        <Button
                          size="sm"
                          variant="secondary"
                          onClick={() => handleOpenReview(req, 'MORE_INFO')}
                          className="text-xs font-semibold"
                        >
                          Need Info
                        </Button>
                        <Button
                          size="sm"
                          variant="danger"
                          onClick={() => handleOpenReview(req, 'REJECT')}
                          className="text-xs font-semibold"
                        >
                          Reject
                        </Button>
                        <Button
                          size="sm"
                          variant="primary"
                          onClick={() => handleOpenReview(req, 'APPROVE')}
                          className="text-xs font-bold bg-emerald-600 hover:bg-emerald-700 text-white"
                        >
                          Review &amp; Approve
                        </Button>
                      </div>
                    )}

                    {(isApproved || isFailed) && (
                      <Button
                        size="sm"
                        variant="primary"
                        onClick={() => handleImplement(req)}
                        disabled={submittingAction}
                        className={`text-xs font-bold text-white shadow-xs ${
                          isFailed ? 'bg-amber-600 hover:bg-amber-700' : 'bg-blue-600 hover:bg-blue-700'
                        }`}
                      >
                        {isFailed ? 'Retry Schedule Implementation' : 'Implement into Live Schedule'}
                      </Button>
                    )}
                  </div>
                </div>

                {/* 2. Side-by-Side Comparison: Before vs After */}
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3 mt-4 pt-4 border-t border-outline-variant">
                  {/* Current / Baseline Slot */}
                  <div className="p-3.5 rounded-xl bg-surface-container-low border border-outline-variant/60 space-y-2">
                    <div className="text-[11px] font-extrabold uppercase tracking-wider text-on-surface-variant flex items-center gap-1">
                      <Clock className="w-3.5 h-3.5" />
                      {isPerm ? 'Current Recurring Slot (To Be Replaced)' : 'Current Scheduled Occurrence'}
                    </div>
                    <div className="space-y-1.5 text-xs">
                      <div className="flex justify-between">
                        <span className="text-on-surface-variant">Scheduled Timing:</span>
                        <span className="font-bold text-on-surface font-mono">
                          {req.current_start_time.slice(0, 5)} – {req.current_end_time.slice(0, 5)}
                        </span>
                      </div>
                      <div className="flex justify-between">
                        <span className="text-on-surface-variant">{isPerm ? 'Current Recurring Day:' : 'Target Date:'}</span>
                        <span className="font-bold text-on-surface">
                          {isPerm
                            ? req.current_day_of_week !== null && req.current_day_of_week !== undefined
                              ? DAY_NAMES[req.current_day_of_week] || `Day ${req.current_day_of_week}`
                              : 'Recurring'
                            : req.current_date || 'Scheduled'}
                        </span>
                      </div>
                      <div className="flex justify-between">
                        <span className="text-on-surface-variant">Allocated Room:</span>
                        <span className="font-bold text-on-surface">{req.current_room_name}</span>
                      </div>
                      <div className="flex justify-between">
                        <span className="text-on-surface-variant">Faculty:</span>
                        <span className="font-semibold text-on-surface">{req.current_faculty_name}</span>
                      </div>
                    </div>
                  </div>

                  {/* Proposed Alternative / Replacement Slot */}
                  <div
                    className={`p-3.5 rounded-xl border space-y-2 ${
                      isPerm ? 'bg-purple-50/30 border-purple-200' : 'bg-primary/5 border-primary/20'
                    }`}
                  >
                    <div
                      className={`text-[11px] font-extrabold uppercase tracking-wider flex items-center gap-1 ${
                        isPerm ? 'text-purple-900' : 'text-primary'
                      }`}
                    >
                      {isPerm ? <Repeat className="w-3.5 h-3.5" /> : <Sparkles className="w-3.5 h-3.5" />}
                      {isPerm ? 'New Proposed Recurring Slot' : 'Proposed Replacement Occurrence'}
                    </div>
                    <div className="space-y-1.5 text-xs">
                      <div className="flex justify-between">
                        <span className="text-on-surface-variant">Proposed Timing:</span>
                        <span
                          className={`font-bold font-mono ${isPerm ? 'text-purple-900' : 'text-primary'}`}
                        >
                          {req.proposed_start_time
                            ? `${req.proposed_start_time.slice(0, 5)} – ${req.proposed_end_time?.slice(0, 5)}`
                            : 'Flexible / As Recommended'}
                        </span>
                      </div>
                      <div className="flex justify-between">
                        <span className="text-on-surface-variant">{isPerm ? 'New Recurring Day:' : 'Replacement Date:'}</span>
                        <span
                          className={`font-bold ${isPerm ? 'text-purple-900' : 'text-primary'}`}
                        >
                          {isPerm
                            ? req.proposed_day_of_week !== null && req.proposed_day_of_week !== undefined
                              ? `${DAY_NAMES[req.proposed_day_of_week]} (${req.recurrence_pattern || 'Weekly'})`
                              : 'Unspecified'
                            : req.proposed_date || 'Unspecified'}
                        </span>
                      </div>
                      <div className="flex justify-between">
                        <span className="text-on-surface-variant">Proposed Room:</span>
                        <span className="font-bold text-on-surface">
                          {req.proposed_room_name || req.current_room_name}
                        </span>
                      </div>
                      <div className="flex justify-between">
                        <span className="text-on-surface-variant">Proposed Faculty:</span>
                        <span className="font-semibold text-on-surface">
                          {req.proposed_faculty_name || req.current_faculty_name}
                        </span>
                      </div>
                    </div>
                  </div>
                </div>

                {/* 3. Reason & Supporting Document */}
                <div className="mt-3 p-3.5 rounded-xl bg-surface-container-lowest border border-outline-variant text-xs space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="uppercase text-[10px] tracking-wider text-on-surface-variant font-extrabold">
                      Faculty Justification &amp; Academic Need:
                    </span>
                    {req.supporting_document && (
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
                    )}
                  </div>
                  <p className="text-slate-800">{req.reason}</p>
                  {req.notes && <p className="text-slate-500 italic">Notes: {req.notes}</p>}
                </div>

                {/* 4. Conflict Warning Banner */}
                {hasConflict && (
                  <div className="mt-3 p-3 rounded-xl bg-amber-50 border border-amber-300 text-amber-900 text-xs flex items-start gap-2">
                    <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                    <div>
                      <strong className="font-bold">Collision Warning: </strong>
                      {conflictsList.map((c, i) => (
                        <div key={i} className="mt-0.5 font-medium">{c.message}</div>
                      ))}
                    </div>
                  </div>
                )}

                {/* 5. Implementation Failure Banner */}
                {isFailed && req.failure_reason && (
                  <div className="mt-3 p-3 rounded-xl bg-rose-50 border border-rose-300 text-rose-950 text-xs flex items-start gap-2">
                    <ShieldAlert className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
                    <div>
                      <strong className="font-bold text-rose-900">Implementation Encountered an Issue:</strong>
                      <p className="mt-0.5 font-medium">{req.failure_reason}</p>
                      <p className="mt-1 text-[11px] text-rose-800 font-semibold">
                        The live timetable remains protected. Resolve any schedule clashes and click "Retry Schedule Implementation".
                      </p>
                    </div>
                  </div>
                )}

                {/* 6. Clarification Response Banner */}
                {req.clarification_response && (
                  <div className="mt-3 p-3 rounded-xl bg-blue-50 border border-blue-200 text-blue-900 text-xs flex items-start gap-2">
                    <MessageSquare className="w-4 h-4 text-blue-600 shrink-0 mt-0.5" />
                    <div>
                      <strong className="font-bold">Faculty Response to Clarification:</strong>
                      <p className="mt-0.5">{req.clarification_response}</p>
                    </div>
                  </div>
                )}

                {/* 7. Reviewer Remarks */}
                {req.reviewer_comments && (
                  <div className="mt-3 p-2.5 rounded-lg bg-slate-100 text-slate-800 text-xs">
                    <span className="font-bold">HOD Remarks ({req.reviewed_by_name || 'HOD'}): </span>
                    {req.reviewer_comments}
                  </div>
                )}

                {/* 8. Implementation Success Badge */}
                {req.implemented_at && (
                  <div className="mt-3 text-[11px] text-blue-700 font-bold flex items-center gap-1">
                    <CheckCircle2 className="w-3.5 h-3.5" />
                    Implemented into live timetable schedule by {req.implemented_by_name || 'HOD'} on {new Date(req.implemented_at).toLocaleString()}
                    {isPerm && req.affected_future_sessions_count !== undefined && (
                      <span className="ml-1 text-slate-600 font-normal">
                        ({req.affected_future_sessions_count} future sessions shifted)
                      </span>
                    )}
                  </div>
                )}
              </Card>
            );
          })}
        </div>
      )}

      {/* Decision Modal */}
      {activeRequest && actionType && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-xs animate-in fade-in">
          <div className="bg-surface-container-lowest rounded-2xl border border-outline-variant max-w-lg w-full p-6 shadow-xl space-y-4">
            <div className="flex items-center justify-between border-b border-outline-variant pb-3">
              <h3 className="text-lg font-bold text-on-surface flex items-center gap-2">
                {actionType === 'APPROVE' && <CheckCircle2 className="w-5 h-5 text-emerald-600" />}
                {actionType === 'REJECT' && <XCircle className="w-5 h-5 text-rose-600" />}
                {actionType === 'MORE_INFO' && <HelpCircle className="w-5 h-5 text-amber-600" />}
                {actionType === 'APPROVE'
                  ? activeRequest.change_type === 'PERMANENT'
                    ? 'Approve Permanent Timetable Change'
                    : 'Approve Temporary Schedule Change'
                  : actionType === 'REJECT'
                  ? 'Reject Change Request'
                  : 'Request Faculty Clarification'}
              </h3>
              <button
                type="button"
                onClick={() => {
                  setActiveRequest(null);
                  setActionType(null);
                }}
                className="text-on-surface-variant hover:text-on-surface font-bold text-lg"
              >
                ✕
              </button>
            </div>

            {/* Scope Explanation Banner */}
            {activeRequest.change_type === 'PERMANENT' ? (
              <div className="p-3 rounded-xl bg-purple-50 border border-purple-200 text-purple-950 text-xs space-y-1">
                <div className="font-bold flex items-center gap-1.5 text-purple-900">
                  <Repeat className="w-4 h-4 text-purple-700" />
                  Permanent Recurring Timetable Restructuring
                </div>
                <p className="text-[11px] leading-relaxed">
                  Approving this request updates the weekly recurring slot starting from{' '}
                  <strong>{activeRequest.effective_date || 'the effective date'}</strong> onwards. Future unconducted sessions will automatically follow the new timing.
                </p>
                <p className="text-[11px] text-purple-800 font-semibold">
                  ✓ Historical sessions and past attendance marks remain strictly untouched.
                </p>
              </div>
            ) : (
              <div className="p-3 rounded-xl bg-amber-50 border border-amber-200 text-amber-950 text-xs space-y-1">
                <div className="font-bold flex items-center gap-1.5 text-amber-900">
                  <Clock className="w-4 h-4 text-amber-700" />
                  Temporary Single-Date Adjustment
                </div>
                <p className="text-[11px]">
                  Only the specific lecture on{' '}
                  <strong>{activeRequest.proposed_date || activeRequest.current_date}</strong> will be rescheduled. The recurring weekly schedule for subsequent weeks remains completely unchanged.
                </p>
              </div>
            )}

            {/* Collision warning in modal if detected */}
            {conflictResults[activeRequest.id]?.has_conflicts && (
              <div className="p-3 rounded-xl bg-rose-50 border border-rose-300 text-rose-900 text-xs flex items-start gap-2">
                <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
                <div>
                  <strong className="font-bold">Detected Schedule Clash:</strong>
                  {conflictResults[activeRequest.id].conflicts.map((c, i) => (
                    <div key={i} className="mt-0.5">{c.message}</div>
                  ))}
                </div>
              </div>
            )}

            <form onSubmit={handleReviewSubmit} className="space-y-4">
              <div>
                <label className="block text-xs font-bold text-on-surface mb-1">
                  {actionType === 'APPROVE' ? 'Approval Comments (Optional)' : actionType === 'REJECT' ? 'Mandatory Rejection Reason' : 'Clarification Question for Faculty'}
                </label>
                <textarea
                  rows={3}
                  required={actionType !== 'APPROVE'}
                  placeholder={
                    actionType === 'APPROVE'
                      ? 'Add any special approval notes or directives...'
                      : actionType === 'REJECT'
                      ? 'Explain why this timetable slot change cannot be approved...'
                      : 'Specify exactly what replacement slot, date, or justification is required...'
                  }
                  value={decisionComments}
                  onChange={(e) => setDecisionComments(e.target.value)}
                  className="w-full p-3 rounded-xl border border-outline-variant bg-surface-container-low text-xs text-on-surface focus:outline-hidden focus:ring-1 focus:ring-primary"
                />
              </div>

              {/* Permanent Confirmation Checkbox */}
              {actionType === 'APPROVE' && activeRequest.change_type === 'PERMANENT' && (
                <div className="p-3 rounded-xl bg-purple-100/50 border border-purple-300 flex items-start gap-2">
                  <input
                    type="checkbox"
                    id="confirmPermanent"
                    checked={confirmPermanent}
                    onChange={(e) => setConfirmPermanent(e.target.checked)}
                    className="mt-0.5 rounded text-purple-600 focus:ring-purple-500"
                  />
                  <label htmlFor="confirmPermanent" className="text-xs text-purple-950 font-medium cursor-pointer">
                    <strong>I confirm this permanent timetable alteration.</strong>
                    <span className="block text-[11px] text-purple-900 mt-0.5">
                      I have verified that shifting future unconducted sessions aligns with department requirements.
                    </span>
                  </label>
                </div>
              )}

              {/* Implement Immediately Checkbox */}
              {actionType === 'APPROVE' && (
                <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 flex items-start gap-2">
                  <input
                    type="checkbox"
                    id="implementNow"
                    checked={implementNow}
                    onChange={(e) => setImplementNow(e.target.checked)}
                    className="mt-0.5 rounded text-emerald-600 focus:ring-emerald-500"
                  />
                  <label htmlFor="implementNow" className="text-xs text-emerald-950 font-medium cursor-pointer">
                    <strong>Implement immediately into live timetable schedule.</strong>
                    <span className="block text-[11px] text-emerald-800 mt-0.5">
                      {activeRequest.change_type === 'PERMANENT'
                        ? 'Applies recurring slot change and shifts future sessions immediately.'
                        : 'Reschedules the specific lecture occurrence immediately without leaving it pending in the queue.'}
                    </span>
                  </label>
                </div>
              )}

              <div className="flex items-center justify-end gap-2 pt-2 border-t border-outline-variant">
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  onClick={() => {
                    setActiveRequest(null);
                    setActionType(null);
                  }}
                >
                  Cancel
                </Button>
                <Button
                  variant="primary"
                  type="submit"
                  size="sm"
                  disabled={submittingAction || (actionType === 'APPROVE' && activeRequest.change_type === 'PERMANENT' && !confirmPermanent)}
                  className={`font-bold ${
                    actionType === 'APPROVE'
                      ? '!bg-emerald-600 hover:!bg-emerald-700 !text-white'
                      : actionType === 'REJECT'
                      ? '!bg-rose-600 hover:!bg-rose-700 !text-white'
                      : '!bg-amber-600 hover:!bg-amber-700 !text-white'
                  }`}
                >
                  {submittingAction
                    ? 'Processing...'
                    : actionType === 'APPROVE'
                    ? implementNow
                      ? 'Approve & Implement Now'
                      : 'Approve (Await Implementation)'
                    : actionType === 'REJECT'
                    ? 'Confirm Rejection'
                    : 'Send Clarification'}
                </Button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Comments Drawer / Modal */}
      {commentRequest && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-xs animate-in fade-in">
          <div className="bg-surface-container-lowest rounded-2xl border border-outline-variant max-w-lg w-full p-6 shadow-xl space-y-4">
            <div className="flex items-center justify-between border-b border-outline-variant pb-3">
              <h3 className="text-base font-bold text-on-surface flex items-center gap-2">
                <MessageSquare className="w-5 h-5 text-primary" />
                Comments &amp; Audit Trail (Ref #{commentRequest.id})
              </h3>
              <button
                type="button"
                onClick={() => setCommentRequest(null)}
                className="text-on-surface-variant hover:text-on-surface font-bold text-lg"
              >
                ✕
              </button>
            </div>

            <div className="max-h-60 overflow-y-auto space-y-2.5 pr-1">
              {(!commentRequest.comments || commentRequest.comments.length === 0) && (
                <p className="text-xs text-on-surface-variant text-center py-6 italic">
                  No comments logged yet. Use the box below to post internal notes or messages.
                </p>
              )}
              {commentRequest.comments?.map((c) => (
                <div
                  key={c.id}
                  className={`p-3 rounded-xl text-xs space-y-1 ${
                    c.is_internal
                      ? 'bg-amber-50/80 border border-amber-200 text-amber-950'
                      : 'bg-surface-container-low border border-outline-variant text-on-surface'
                  }`}
                >
                  <div className="flex items-center justify-between text-[11px] font-bold">
                    <span>
                      {c.author_name} ({c.author_role})
                    </span>
                    <span className="text-on-surface-variant font-mono">
                      {new Date(c.created_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                    </span>
                  </div>
                  <p>{c.comment}</p>
                  {c.is_internal && (
                    <span className="text-[10px] font-extrabold uppercase text-amber-800 block">
                      🔒 Internal Institutional Note
                    </span>
                  )}
                </div>
              ))}
            </div>

            <form onSubmit={handleAddComment} className="space-y-2 pt-2 border-t border-outline-variant">
              <textarea
                rows={2}
                required
                placeholder="Type a comment or note..."
                value={newComment}
                onChange={(e) => setNewComment(e.target.value)}
                className="w-full p-2.5 rounded-xl border border-outline-variant bg-surface-container-low text-xs text-on-surface focus:outline-hidden focus:ring-1 focus:ring-primary"
              />
              <div className="flex items-center justify-between">
                <label className="flex items-center gap-1.5 text-xs text-on-surface-variant cursor-pointer">
                  <input
                    type="checkbox"
                    checked={isInternalComment}
                    onChange={(e) => setIsInternalComment(e.target.checked)}
                    className="rounded text-primary focus:ring-primary"
                  />
                  <span>Internal Note (Hidden from Faculty)</span>
                </label>
                <Button type="submit" size="sm" disabled={postingComment} className="text-xs font-bold">
                  <Send className="w-3.5 h-3.5 mr-1" />
                  Post
                </Button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
