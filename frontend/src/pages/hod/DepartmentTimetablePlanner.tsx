import { useEffect, useState, useMemo } from 'react';
import {
  ArrowLeft,
  BookOpen,
  CheckCircle2,
  AlertTriangle,
  Plus,
  Trash2,
  Send,
  Sparkles,
  RefreshCw,
  ShieldAlert,
  MessageSquare,
  Check,
  Clock,
} from 'lucide-react';
import {
  timetableApi,
  roomsApi,
  academicsApi,
  attendanceApi,
  getCurrentUser,
  TeachingRequirementsResponse,
  DepartmentTimetableProposalItem,
  ProposedSlotItem,
  RoomAvailabilityItem,
} from '../../lib/api';
import { useDocumentTitle } from '../../lib/useDocumentTitle';
import { Button, Banner, Card, Dialog } from '../../components/ui';
import { cn } from '../../lib/format';
import { useContextualBack } from '../../lib/navigation';

const DAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

export default function DepartmentTimetablePlanner() {
  useDocumentTitle('Collaborative Timetable Planner');
  const { goBack, fromTitle } = useContextualBack('/hod');

  // Loading & Error States
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);

  // Academic Selections
  const [departments, setDepartments] = useState<Array<{ id: number; name: string; code: string }>>([]);
  const [academicYears, setAcademicYears] = useState<Array<{ id: number | string; name: string }>>([]);
  const [semesters, setSemesters] = useState<Array<{ id: number | string; name: string; semester_number?: number }>>([]);
  const [divisions, setDivisions] = useState<Array<{ id: number; name: string }>>([]);

  const [selectedDeptId, setSelectedDeptId] = useState<number>(0);
  const [selectedAyId, setSelectedAyId] = useState<number>(0);
  const [selectedSemId, setSelectedSemId] = useState<number>(0);
  const [selectedDivId, setSelectedDivId] = useState<number>(0);

  // Teaching Requirements
  const [teachingReqs, setTeachingReqs] = useState<TeachingRequirementsResponse | null>(null);

  // Proposals
  const [proposals, setProposals] = useState<DepartmentTimetableProposalItem[]>([]);
  const [activeProposal, setActiveProposal] = useState<DepartmentTimetableProposalItem | null>(null);

  // Add Slot Dialog
  const [addSlotModalOpen, setAddSlotModalOpen] = useState(false);
  const [slotDay, setSlotDay] = useState<number>(0);
  const [slotStartTime, setSlotStartTime] = useState<string>('09:00');
  const [slotEndTime, setSlotEndTime] = useState<string>('10:00');
  const [slotSubjectId, setSlotSubjectId] = useState<number>(0);
  const [slotFacultyId, setSlotFacultyId] = useState<number>(0);
  const [slotRoomId, setSlotRoomId] = useState<number>(0);
  const [slotType, setSlotType] = useState<'THEORY' | 'LAB'>('THEORY');
  const [slotBatch, setSlotBatch] = useState<string>('');

  // Live Room Availability in Add Slot Modal
  const [liveRoomsLoading, setLiveRoomsLoading] = useState(false);
  const [availableRooms, setAvailableRooms] = useState<RoomAvailabilityItem[]>([]);

  // Alternative Slots Suggestion
  const [suggestModalOpen, setSuggestModalOpen] = useState(false);
  const [suggestLoading, setSuggestLoading] = useState(false);
  const [suggestedSlots, setSuggestedSlots] = useState<any[]>([]);

  // Conflict Report
  const [conflictReport, setConflictReport] = useState<{
    has_conflicts: boolean;
    has_hard_conflicts: boolean;
    total_conflicts: number;
    hard_conflicts_count: number;
    conflicts: Array<{ slot_ref: string; type: string; severity: string; message: string }>;
  } | null>(null);

  // Comments Modal
  const [commentsModalOpen, setCommentsModalOpen] = useState(false);
  const [proposalComments, setProposalComments] = useState<any[]>([]);
  const [newComment, setNewComment] = useState('');
  const [commentSubmitting, setCommentSubmitting] = useState(false);

  // Fetch teaching requirements and proposals
  const fetchDataForParams = async (deptId: number, semId: number, divId?: number) => {
    if (!deptId || !semId) return;
    setLoading(true);
    setError(null);
    try {
      const [reqRes, propRes] = await Promise.all([
        timetableApi.getTeachingRequirements({
          department_id: deptId,
          semester_id: semId,
          division_id: divId || undefined,
        }),
        timetableApi.getProposals({
          department_id: deptId,
          semester_id: semId,
        }),
      ]);

      if (reqRes.ok && reqRes.data) {
        setTeachingReqs(reqRes.data);
      }
      if (propRes.ok && propRes.data?.results) {
        setProposals(propRes.data.results);
        if (propRes.data.results.length > 0) {
          setActiveProposal(propRes.data.results[0]);
        } else {
          setActiveProposal(null);
        }
      }
    } catch (err: any) {
      setError(err.message || 'Failed to fetch requirements or proposals.');
    } finally {
      setLoading(false);
    }
  };

  const fetchRequirementsAndProposals = () => {
    fetchDataForParams(selectedDeptId, selectedSemId, selectedDivId);
  };

  // Initialize initial academic choices
  useEffect(() => {
    const initOptions = async () => {
      try {
        const [optRes, deptRes, divRes] = await Promise.all([
          attendanceApi.getHistoryOptions(),
          academicsApi.getDepartments(),
          academicsApi.getDivisions(),
        ]);

        let initialDeptId = 0;
        let initialSemId = 0;
        let initialDivId = 0;

        if (deptRes.ok && deptRes.data?.results) {
          setDepartments(deptRes.data.results);
          if (deptRes.data.results.length > 0) {
            initialDeptId = deptRes.data.results[0].id;
            setSelectedDeptId(initialDeptId);
          }
        }

        if (optRes.ok && optRes.data?.filter_options) {
          const opts = optRes.data.filter_options;
          setAcademicYears(opts.academic_years || []);
          setSemesters(opts.semesters || []);
          if (opts.academic_years?.length > 0) {
            setSelectedAyId(Number(opts.academic_years[0].id));
          }
          if (opts.semesters?.length > 0) {
            initialSemId = Number(opts.semesters[0].id);
            setSelectedSemId(initialSemId);
          }
        }

        if (divRes.ok && divRes.data?.results) {
          setDivisions(divRes.data.results);
          if (divRes.data.results.length > 0) {
            initialDivId = divRes.data.results[0].id;
            setSelectedDivId(initialDivId);
          }
        }

        if (initialDeptId && initialSemId) {
          fetchDataForParams(initialDeptId, initialSemId, initialDivId);
        }
      } catch (err: any) {
        console.error('Failed to load academic options', err);
      }
    };
    initOptions();
  }, []);

  // Update when user changes dropdowns manually
  useEffect(() => {
    if (selectedDeptId && selectedSemId) {
      fetchDataForParams(selectedDeptId, selectedSemId, selectedDivId);
    }
  }, [selectedDeptId, selectedSemId, selectedDivId]);

  // Query live room availability when timing/day changes in Add Slot modal
  useEffect(() => {
    if (!addSlotModalOpen) return;
    const fetchRooms = async () => {
      setLiveRoomsLoading(true);
      try {
        const res = await roomsApi.getRoomAvailability({
          day_of_week: slotDay,
          start_time: slotStartTime,
          end_time: slotEndTime,
          room_type: slotType === 'LAB' ? 'LABORATORY' : 'CLASSROOM',
          min_capacity: teachingReqs?.estimated_enrollment || undefined,
        });

        if (res.ok && res.data) {
          setAvailableRooms(res.data.available_rooms || []);
          if (res.data.available_rooms.length > 0 && (!slotRoomId || !res.data.available_rooms.some((r) => r.id === slotRoomId))) {
            setSlotRoomId(res.data.available_rooms[0].id);
          }
        }
      } catch (err) {
        console.error('Error querying rooms', err);
      } finally {
        setLiveRoomsLoading(false);
      }
    };
    fetchRooms();
  }, [addSlotModalOpen, slotDay, slotStartTime, slotEndTime, slotType]);

  // Calculate scheduled hours per subject in active proposal
  const scheduledHoursBySubject = useMemo(() => {
    const map: Record<number, { theory: number; lab: number }> = {};
    if (!activeProposal?.proposed_slots) return map;

    for (const slot of activeProposal.proposed_slots) {
      if (!map[slot.subject_id]) {
        map[slot.subject_id] = { theory: 0, lab: 0 };
      }
      if (slot.session_type === 'LAB') {
        map[slot.subject_id].lab += 1;
      } else {
        map[slot.subject_id].theory += 1;
      }
    }
    return map;
  }, [activeProposal]);

  // Create new proposal
  const handleCreateProposal = async () => {
    if (!selectedDeptId || !selectedSemId || !selectedAyId) {
      setError('Please select Department, Academic Year, and Semester first.');
      return;
    }
    setLoading(true);
    try {
      const semObj = semesters.find((s) => Number(s.id) === selectedSemId);
      const divObj = divisions.find((d) => d.id === selectedDivId);
      const title = `Timetable Proposal Sem ${semObj?.semester_number || ''} ${divObj ? `Div ${divObj.name}` : ''}`.trim();

      const res = await timetableApi.createProposal({
        department: selectedDeptId,
        academic_year: selectedAyId,
        semester: selectedSemId,
        division: selectedDivId || null,
        title: title || 'Department Timetable Proposal',
        proposed_slots: [],
      });

      if (res.ok && res.data) {
        setSuccessMessage('New timetable proposal draft initialized.');
        fetchRequirementsAndProposals();
      } else {
        setError(res.error?.message || 'Failed to create proposal.');
      }
    } catch (err: any) {
      setError(err.message || 'Error creating proposal.');
    } finally {
      setLoading(false);
    }
  };

  // Add Slot to current proposal
  const handleAddSlotToProposal = async () => {
    if (!activeProposal) return;
    if (!slotSubjectId || !slotFacultyId || !slotRoomId) {
      setError('Subject, Faculty, and Room are required for every slot.');
      return;
    }

    const sub = teachingReqs?.subjects.find((s) => s.subject_id === slotSubjectId);
    const teacher = sub?.assigned_teachers.find((t) => t.faculty_id === slotFacultyId);
    const room = availableRooms.find((r) => r.id === slotRoomId);

    const newSlot: ProposedSlotItem = {
      id: `slot_${Date.now()}_${Math.random().toString(36).substr(2, 4)}`,
      day_of_week: slotDay,
      start_time: slotStartTime,
      end_time: slotEndTime,
      subject_id: slotSubjectId,
      subject_code: sub?.code,
      subject_name: sub?.name,
      faculty_id: slotFacultyId,
      faculty_name: teacher?.faculty_name,
      room_id: slotRoomId,
      room_name: room?.name,
      session_type: slotType,
      batch: slotType === 'LAB' ? slotBatch || undefined : undefined,
    };

    const updatedSlots = [...(activeProposal.proposed_slots || []), newSlot];

    try {
      const res = await timetableApi.updateProposal(activeProposal.id, {
        proposed_slots: updatedSlots,
        version: activeProposal.version,
      });

      if (res.ok && res.data) {
        setActiveProposal(res.data);
        setAddSlotModalOpen(false);
        setSuccessMessage('Proposed slot added.');
      } else {
        setError(res.error?.message || 'Failed to update proposal slots.');
      }
    } catch (err: any) {
      setError(err.message || 'Error updating slots.');
    }
  };

  // Remove Slot from current proposal
  const handleRemoveSlot = async (slotId: string) => {
    if (!activeProposal) return;
    const updatedSlots = (activeProposal.proposed_slots || []).filter((s) => s.id !== slotId);
    try {
      const res = await timetableApi.updateProposal(activeProposal.id, {
        proposed_slots: updatedSlots,
        version: activeProposal.version,
      });
      if (res.ok && res.data) {
        setActiveProposal(res.data);
        setSuccessMessage('Slot removed.');
      } else {
        setError(res.error?.message || 'The slot was not removed.');
      }
    } catch (err: any) {
      setError(err.message || 'Error removing slot.');
    }
  };

  // Run Conflict Detector
  const handleDetectConflicts = async () => {
    if (!activeProposal) return;
    setLoading(true);
    setError(null);
    try {
      const res = await timetableApi.detectProposalConflicts(activeProposal.id);
      if (res.ok && res.data) {
        setConflictReport(res.data.report);
        if (res.data.report.has_hard_conflicts) {
          setError(`Detected ${res.data.report.hard_conflicts_count} hard schedule collisions!`);
        } else {
          setSuccessMessage('No hard collisions detected. Proposal is schedulable!');
        }
      }
    } catch (err: any) {
      setError(err.message || 'Failed to detect conflicts.');
    } finally {
      setLoading(false);
    }
  };

  // Workflow State Actions
  const handleSubmitRoomValidation = async () => {
    if (!activeProposal) return;
    setLoading(true);
    try {
      const res = await timetableApi.submitProposalRoomValidation(activeProposal.id);
      if (res.ok && res.data?.data) {
        setActiveProposal(res.data.data);
        setSuccessMessage('Proposal submitted to Institute Office for Room Feasibility Validation!');
        fetchRequirementsAndProposals();
      } else {
        setError(res.error?.message || 'Failed to submit for room validation.');
      }
    } catch (err: any) {
      setError(err.message || 'Error submitting proposal.');
    } finally {
      setLoading(false);
    }
  };

  const handleSendFacultyCoordination = async () => {
    if (!activeProposal) return;
    setLoading(true);
    try {
      const res = await timetableApi.sendProposalFacultyCoordination(activeProposal.id);
      if (res.ok && res.data?.data) {
        setActiveProposal(res.data.data);
        setSuccessMessage('Slots distributed to subject teachers for coordination and confirmation!');
        fetchRequirementsAndProposals();
      } else {
        setError(res.error?.message || 'Failed to send to faculty.');
      }
    } catch (err: any) {
      setError(err.message || 'Error initiating faculty coordination.');
    } finally {
      setLoading(false);
    }
  };

  const handleFinalizeProposal = async () => {
    if (!activeProposal) return;
    setLoading(true);
    setError(null);
    try {
      const res = await timetableApi.finalizeProposal(activeProposal.id);
      if (res.ok && res.data?.data) {
        setActiveProposal(res.data.data);
        setSuccessMessage('Proposal finalized by HOD. Next step: Submit for Institutional Review.');
        fetchRequirementsAndProposals();
      } else if ((res.error as any)?.status === 409 || res.error?.code === 'CONFLICT') {
        setError('Conflict (409): Proposal state changed or unresolved collisions remain. Refreshing latest state.');
        fetchRequirementsAndProposals();
      } else if ((res.error as any)?.status === 428 || res.error?.code === 'PRECONDITION_REQUIRED') {
        setError('Precondition Required (428): Missing or stale If-Match version tag. Refreshing latest proposal.');
        fetchRequirementsAndProposals();
      } else {
        setError(res.error?.message || 'Failed to finalize proposal.');
      }
    } catch (err: any) {
      setError(err.message || 'Error finalizing proposal.');
    } finally {
      setLoading(false);
    }
  };

  const handleSubmitInstitutionalReview = async () => {
    if (!activeProposal) return;
    setLoading(true);
    setError(null);
    try {
      const res = await timetableApi.submitInstitutionalReview(activeProposal.id);
      if (res.ok && res.data?.data) {
        setActiveProposal(res.data.data);
        setSuccessMessage('Proposal submitted for Institutional Review (Institute Office / Principal).');
        fetchRequirementsAndProposals();
      } else if ((res.error as any)?.status === 409 || res.error?.code === 'CONFLICT') {
        setError('Conflict (409): Proposal cannot enter Institutional Review from its current state. Refreshing.');
        fetchRequirementsAndProposals();
      } else if ((res.error as any)?.status === 428 || res.error?.code === 'PRECONDITION_REQUIRED') {
        setError('Precondition Required (428): Missing or stale If-Match version tag. Refreshing latest proposal.');
        fetchRequirementsAndProposals();
      } else {
        setError(res.error?.message || 'Failed to submit for institutional review.');
      }
    } catch (err: any) {
      setError(err.message || 'Error submitting for institutional review.');
    } finally {
      setLoading(false);
    }
  };

  const handlePublishProposal = async () => {
    if (!activeProposal) return;
    if (!window.confirm('Publishing will commit these timetable slots and make them authoritative for attendance marking. Proceed?')) {
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const res = await timetableApi.publishProposal(activeProposal.id);
      if (res.ok && res.data?.data) {
        setActiveProposal(res.data.data);
        setSuccessMessage('Authoritative timetable published successfully! Timetable slots are now active.');
        fetchRequirementsAndProposals();
      } else if ((res.error as any)?.status === 409 || res.error?.code === 'CONFLICT') {
        setError('Conflict (409): Timetable must be in INSTITUTIONAL_REVIEW state and free of version conflicts before publishing.');
        fetchRequirementsAndProposals();
      } else if ((res.error as any)?.status === 428 || res.error?.code === 'PRECONDITION_REQUIRED') {
        setError('Precondition Required (428): Missing or stale If-Match ETag header. Refreshing latest version.');
        fetchRequirementsAndProposals();
      } else {
        setError(res.error?.message || 'Failed to publish timetable proposal.');
      }
    } catch (err: any) {
      setError(err.message || 'Error publishing timetable.');
    } finally {
      setLoading(false);
    }
  };

  // Suggest Alternative Slots
  const handleOpenSuggestModal = async () => {
    if (!slotSubjectId || !slotFacultyId) {
      setError('Please select Subject and Faculty to find optimal slots.');
      return;
    }
    setSuggestModalOpen(true);
    setSuggestLoading(true);
    try {
      const res = await timetableApi.suggestAlternativeSlots({
        division_id: selectedDivId || undefined,
        faculty_id: slotFacultyId,
        subject_id: slotSubjectId,
        session_type: slotType,
        duration_minutes: slotType === 'LAB' ? 120 : 60,
        preferred_room_id: slotRoomId || undefined,
        max_suggestions: 5,
      });

      if (res.ok && res.data?.recommendations) {
        setSuggestedSlots(res.data.recommendations);
      }
    } catch (err) {
      console.error('Suggest slots error', err);
    } finally {
      setSuggestLoading(false);
    }
  };

  // Open Comments Thread
  const handleOpenComments = async () => {
    if (!activeProposal) return;
    setCommentsModalOpen(true);
    try {
      const res = await timetableApi.getProposalComments(activeProposal.id);
      if (res.ok && res.data) {
        setProposalComments(res.data);
      }
    } catch (err) {
      console.error('Failed to get comments', err);
    }
  };

  const handleAddComment = async () => {
    if (!activeProposal || !newComment.trim()) return;
    setCommentSubmitting(true);
    try {
      const res = await timetableApi.addProposalComment(activeProposal.id, {
        comment: newComment,
        action_type: 'COORDINATION_NOTE',
      });
      if (res.ok && res.data) {
        setProposalComments((prev) => [...prev, res.data]);
        setNewComment('');
      } else {
        setError(res.error?.message || 'The comment was not saved.');
      }
    } catch (err) {
      console.error('Failed to add comment', err);
    } finally {
      setCommentSubmitting(false);
    }
  };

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
            <h1 className="text-2xl font-bold text-slate-900 tracking-tight">
              Collaborative Department Timetable Planner
            </h1>
            <p className="text-sm text-slate-500 mt-0.5">
              Coordinate teaching requirements, room validation, faculty preferences, and conflict-free schedules
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          {activeProposal && (
            <Button variant="secondary" onClick={handleOpenComments} className="flex items-center gap-1.5 text-xs">
              <MessageSquare className="h-3.5 w-3.5" />
              Coordination Notes ({activeProposal.comments?.length || 0})
            </Button>
          )}
          <Button variant="secondary" onClick={fetchRequirementsAndProposals} className="flex items-center gap-1.5 text-xs">
            <RefreshCw className={cn("h-3.5 w-3.5", loading && "animate-spin")} />
            Refresh
          </Button>
        </div>
      </div>

      {/* Notifications */}
      {error && <Banner tone="red">{error}</Banner>}
      {successMessage && <Banner tone="green">{successMessage}</Banner>}

      {/* Context Selection Bar */}
      <Card className="p-4 bg-slate-50/50">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">Department</label>
            <select
              value={selectedDeptId}
              onChange={(e) => setSelectedDeptId(Number(e.target.value))}
              className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-500"
            >
              {departments.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.name} ({d.code})
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">Academic Year</label>
            <select
              value={selectedAyId}
              onChange={(e) => setSelectedAyId(Number(e.target.value))}
              className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-500"
            >
              {academicYears.map((ay) => (
                <option key={ay.id} value={ay.id}>
                  {ay.name}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">Semester</label>
            <select
              value={selectedSemId}
              onChange={(e) => setSelectedSemId(Number(e.target.value))}
              className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-500"
            >
              {semesters.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name} (Sem {s.semester_number})
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">Class Division</label>
            <select
              value={selectedDivId}
              onChange={(e) => setSelectedDivId(Number(e.target.value))}
              className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-500"
            >
              <option value={0}>All / None</option>
              {divisions.map((div) => (
                <option key={div.id} value={div.id}>
                  Division {div.name}
                </option>
              ))}
            </select>
          </div>
        </div>
      </Card>

      {/* =========================================================================
          SECTION 1: TEACHING REQUIREMENTS & FACULTY WORKLOADS
          ========================================================================= */}
      {teachingReqs && (
        <div className="rounded-xl border border-slate-200 bg-white shadow-xs overflow-hidden">
          <div className="p-4 border-b border-slate-100 bg-slate-50/70 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
            <div>
              <div className="flex items-center gap-2">
                <BookOpen className="h-4 w-4 text-blue-600" />
                <h2 className="text-base font-bold text-slate-900">
                  Department Teaching Requirements &amp; Faculty Assignments
                </h2>
              </div>
              <p className="text-xs text-slate-500 mt-0.5">
                Syllabus prescribed hours, assigned faculty, current weekly loads, and enrollment
              </p>
            </div>

            <div className="flex items-center gap-3 text-xs">
              <span className="px-2.5 py-1 rounded bg-blue-50 text-blue-800 font-semibold border border-blue-200">
                Enrollment: <strong>{teachingReqs.estimated_enrollment} students</strong>
              </span>
              <span className="px-2.5 py-1 rounded bg-purple-50 text-purple-800 font-semibold border border-purple-200">
                Batches: <strong>{teachingReqs.standard_batches?.join(', ') || 'B1, B2'}</strong>
              </span>
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 border-b border-slate-200 text-slate-500 uppercase font-semibold">
                <tr>
                  <th className="px-4 py-3">Subject</th>
                  <th className="px-4 py-3 text-center">Required Theory</th>
                  <th className="px-4 py-3 text-center">Required Lab</th>
                  <th className="px-4 py-3">Assigned Faculty</th>
                  <th className="px-4 py-3 text-center">Faculty Weekly Load</th>
                  <th className="px-4 py-3 text-center">Scheduled vs Goal</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {teachingReqs.subjects.map((sub) => {
                  const scheduled = scheduledHoursBySubject[sub.subject_id] || { theory: 0, lab: 0 };
                  const theoryMet = scheduled.theory >= sub.weekly_theory_hours;
                  const labMet = scheduled.lab >= sub.weekly_lab_hours;

                  return (
                    <tr key={sub.subject_id} className="hover:bg-slate-50/80">
                      <td className="px-4 py-3 font-medium text-slate-900">
                        <div className="font-bold">{sub.code}</div>
                        <div className="text-[11px] text-slate-500">{sub.name}</div>
                      </td>
                      <td className="px-4 py-3 text-center font-semibold text-slate-800">
                        {sub.weekly_theory_hours} hrs/wk
                      </td>
                      <td className="px-4 py-3 text-center font-semibold text-slate-800">
                        {sub.weekly_lab_hours} hrs/wk
                      </td>
                      <td className="px-4 py-3">
                        {sub.assigned_teachers.length === 0 ? (
                          <span className="text-red-600 font-semibold">Unassigned</span>
                        ) : (
                          <div className="space-y-1">
                            {sub.assigned_teachers.map((t) => (
                              <div key={t.assignment_id} className="flex items-center gap-1.5">
                                <span className="font-medium text-slate-900">{t.faculty_name}</span>
                                {t.is_primary && (
                                  <span className="px-1.5 py-0.2 rounded bg-blue-100 text-blue-800 text-[10px] font-bold">
                                    Primary
                                  </span>
                                )}
                                {t.has_preferences && (
                                  <span
                                    title="Preferences submitted"
                                    className="px-1.5 py-0.2 rounded bg-green-100 text-green-800 text-[10px] font-medium"
                                  >
                                    Pref Set
                                  </span>
                                )}
                              </div>
                            ))}
                          </div>
                        )}
                      </td>
                      <td className="px-4 py-3 text-center">
                        {sub.assigned_teachers.map((t) => (
                          <div key={t.assignment_id} className="text-slate-600 font-medium">
                            {t.current_weekly_hours} hrs across college
                          </div>
                        ))}
                      </td>
                      <td className="px-4 py-3 text-center">
                        <div className="flex items-center justify-center gap-1.5">
                          <span
                            className={cn(
                              "px-2 py-0.5 rounded text-[10px] font-bold",
                              theoryMet ? "bg-green-100 text-green-800" : "bg-amber-100 text-amber-800"
                            )}
                          >
                            T: {scheduled.theory}/{sub.weekly_theory_hours}
                          </span>
                          {sub.weekly_lab_hours > 0 && (
                            <span
                              className={cn(
                                "px-2 py-0.5 rounded text-[10px] font-bold",
                                labMet ? "bg-green-100 text-green-800" : "bg-purple-100 text-purple-800"
                              )}
                            >
                              L: {scheduled.lab}/{sub.weekly_lab_hours}
                            </span>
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

      {/* =========================================================================
          SECTION 2: COLLABORATIVE TIMETABLE PROPOSAL WORKSPACE
          ========================================================================= */}
      <div className="space-y-4">
        {/* Proposal Header & Controls */}
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 p-4 rounded-xl border border-slate-200 bg-white shadow-xs">
          <div>
            <div className="flex items-center gap-2">
              <h2 className="text-lg font-bold text-slate-900">
                {activeProposal ? activeProposal.title : 'No Timetable Proposal Selected'}
              </h2>
              {activeProposal && (
                <span
                  className={cn(
                    "px-2.5 py-0.5 rounded-full text-xs font-bold",
                    activeProposal.status === 'PUBLISHED'
                      ? "bg-green-100 text-green-800"
                      : activeProposal.status === 'ROOM_VALIDATION'
                      ? "bg-amber-100 text-amber-800"
                      : activeProposal.status === 'FACULTY_COORDINATION'
                      ? "bg-indigo-100 text-indigo-800"
                      : "bg-blue-100 text-blue-800"
                  )}
                >
                  {activeProposal.status.replace(/_/g, ' ')}
                </span>
              )}
            </div>
            {activeProposal && (
              <p className="text-xs text-slate-500 mt-0.5">
                Version {activeProposal.version} · Created by {activeProposal.created_by_name || 'HOD'} ·{' '}
                {activeProposal.proposed_slots?.length || 0} slots configured
              </p>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {proposals.length > 1 && (
              <select
                value={activeProposal?.id || 0}
                onChange={(e) => {
                  const p = proposals.find((x) => x.id === Number(e.target.value));
                  if (p) setActiveProposal(p);
                }}
                className="rounded-lg border border-slate-300 p-1.5 text-xs text-slate-800 bg-white"
              >
                {proposals.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.title} (v{p.version})
                  </option>
                ))}
              </select>
            )}

            {!activeProposal ? (
              <Button variant="primary" onClick={handleCreateProposal} className="flex items-center gap-1.5 text-xs">
                <Plus className="h-3.5 w-3.5" />
                Initialize New Proposal
              </Button>
            ) : (
              <>
                <Button variant="secondary" onClick={handleDetectConflicts} className="flex items-center gap-1.5 text-xs">
                  <ShieldAlert className="h-3.5 w-3.5" />
                  Check Collisions
                </Button>

                {activeProposal.status === 'DEPARTMENT_DRAFT' && (
                  <>
                    <Button
                      variant="secondary"
                      onClick={() => setAddSlotModalOpen(true)}
                      className="flex items-center gap-1.5 text-xs"
                    >
                      <Plus className="h-3.5 w-3.5" />
                      Add Proposed Slot
                    </Button>

                    <Button
                      variant="primary"
                      onClick={handleSubmitRoomValidation}
                      className="flex items-center gap-1.5 text-xs"
                    >
                      <Send className="h-3.5 w-3.5" />
                      Submit for Room Validation
                    </Button>
                  </>
                )}

                {activeProposal.status === 'ROOM_VALIDATION' && (
                  <span className="text-xs font-semibold text-amber-700 bg-amber-50 px-3 py-1.5 rounded-lg border border-amber-200 flex items-center gap-1.5">
                    <Clock className="h-3.5 w-3.5" /> Awaiting Institute Office Room Audit
                  </span>
                )}

                {activeProposal.status === 'FACULTY_COORDINATION' && (
                  <>
                    <Button
                      variant="secondary"
                      onClick={handleSendFacultyCoordination}
                      className="flex items-center gap-1.5 text-xs"
                    >
                      <Send className="h-3.5 w-3.5" />
                      Resend to Faculty
                    </Button>
                    <Button
                      variant="primary"
                      onClick={handleFinalizeProposal}
                      className="flex items-center gap-1.5 text-xs"
                    >
                      <CheckCircle2 className="h-3.5 w-3.5" />
                      Finalize Department Proposal
                    </Button>
                  </>
                )}

                {activeProposal.status === 'DEPARTMENT_FINALIZATION' && (
                  <Button
                    variant="primary"
                    onClick={handleSubmitInstitutionalReview}
                    className="flex items-center gap-1.5 text-xs bg-indigo-600 hover:bg-indigo-700 text-white"
                  >
                    <Send className="h-3.5 w-3.5" />
                    Submit for Institutional Review
                  </Button>
                )}

                {activeProposal.status === 'INSTITUTIONAL_REVIEW' && (() => {
                  const userRole = String(getCurrentUser()?.role || '').toUpperCase();
                  const canPublish = ['INSTITUTE_OFFICE', 'PRINCIPAL', 'ADMIN', 'PLATFORM_ADMIN'].includes(userRole);
                  if (canPublish) {
                    return (
                      <Button
                        variant="primary"
                        onClick={handlePublishProposal}
                        className="flex items-center gap-1.5 text-xs bg-green-600 hover:bg-green-700 text-white"
                      >
                        <Check className="h-3.5 w-3.5" />
                        Publish Authoritative Timetable
                      </Button>
                    );
                  }
                  return (
                    <span className="text-xs font-semibold text-indigo-700 bg-indigo-50 px-3 py-1.5 rounded-lg border border-indigo-200 flex items-center gap-1.5">
                      <Clock className="h-3.5 w-3.5" /> Awaiting Institute Office / Principal Publication (INST-08)
                    </span>
                  );
                })()}
              </>
            )}
          </div>
        </div>

        {/* Conflict Detection Banner */}
        {conflictReport && conflictReport.has_conflicts && (
          <div
            className={cn(
              "p-4 rounded-xl border",
              conflictReport.has_hard_conflicts ? "bg-red-50 border-red-200 text-red-900" : "bg-amber-50 border-amber-200 text-amber-900"
            )}
          >
            <div className="flex items-center gap-2 font-bold text-sm">
              <AlertTriangle className="h-4 w-4 text-red-600" />
              Schedule Collisions Detected ({conflictReport.total_conflicts} items)
            </div>
            <ul className="mt-2 list-disc list-inside text-xs space-y-1">
              {conflictReport.conflicts.map((c, i) => (
                <li key={i}>
                  <strong>{c.type}:</strong> {c.message}
                </li>
              ))}
            </ul>
          </div>
        )}

        {/* Proposed Slots Table */}
        {activeProposal && (
          <div className="rounded-xl border border-slate-200 bg-white overflow-hidden shadow-xs">
            <div className="px-5 py-3 border-b border-slate-100 bg-slate-50/50 flex items-center justify-between">
              <h3 className="text-sm font-bold text-slate-900">
                Proposed Timetable Grid ({activeProposal.proposed_slots?.length || 0} slots)
              </h3>
              {activeProposal.status === 'DEPARTMENT_DRAFT' && (
                <Button
                  variant="secondary"
                  onClick={() => setAddSlotModalOpen(true)}
                  className="text-xs flex items-center gap-1"
                >
                  <Plus className="h-3 w-3" /> Add Slot
                </Button>
              )}
            </div>

            {(!activeProposal.proposed_slots || activeProposal.proposed_slots.length === 0) ? (
              <div className="p-8 text-center text-sm text-slate-500">
                No slots added yet. Click &quot;Add Proposed Slot&quot; to begin building your department proposal.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="bg-slate-50 text-slate-500 uppercase font-semibold">
                    <tr>
                      <th className="px-4 py-3">Day</th>
                      <th className="px-4 py-3">Timing</th>
                      <th className="px-4 py-3">Subject</th>
                      <th className="px-4 py-3">Faculty</th>
                      <th className="px-4 py-3">Room</th>
                      <th className="px-4 py-3">Type / Batch</th>
                      <th className="px-4 py-3 text-center">Faculty Response</th>
                      <th className="px-4 py-3 text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {activeProposal.proposed_slots.map((s) => {
                      const facultyResp = activeProposal.faculty_responses?.[s.id];
                      return (
                        <tr key={s.id} className="hover:bg-slate-50">
                          <td className="px-4 py-3 font-bold text-slate-900">{DAYS[s.day_of_week]}</td>
                          <td className="px-4 py-3 font-mono font-medium text-slate-800">
                            {s.start_time?.slice(0, 5)} - {s.end_time?.slice(0, 5)}
                          </td>
                          <td className="px-4 py-3">
                            <div className="font-bold text-slate-900">{s.subject_code}</div>
                            <div className="text-[11px] text-slate-500">{s.subject_name}</div>
                          </td>
                          <td className="px-4 py-3 text-slate-800 font-medium">{s.faculty_name}</td>
                          <td className="px-4 py-3 font-bold text-slate-900">{s.room_name || `Room #${s.room_id}`}</td>
                          <td className="px-4 py-3">
                            <span
                              className={cn(
                                "px-2 py-0.5 rounded text-[10px] font-bold",
                                s.session_type === 'LAB' ? "bg-purple-100 text-purple-800" : "bg-blue-100 text-blue-800"
                              )}
                            >
                              {s.session_type}
                            </span>
                            {s.batch && (
                              <span className="ml-1.5 px-1.5 py-0.5 rounded bg-slate-100 text-slate-700 font-mono text-[10px]">
                                {s.batch}
                              </span>
                            )}
                          </td>
                          <td className="px-4 py-3 text-center">
                            {facultyResp ? (
                              <span
                                className={cn(
                                  "px-2 py-0.5 rounded text-[10px] font-bold",
                                  facultyResp.status === 'ACCEPTED'
                                    ? "bg-green-100 text-green-800"
                                    : facultyResp.status === 'PREFER_ALTERNATIVE'
                                    ? "bg-amber-100 text-amber-800"
                                    : "bg-red-100 text-red-800"
                                )}
                              >
                                {facultyResp.status}
                              </span>
                            ) : (
                              <span className="text-slate-400 text-[11px]">Pending</span>
                            )}
                          </td>
                          <td className="px-4 py-3 text-right">
                            {activeProposal.status === 'DEPARTMENT_DRAFT' && (
                              <Button
                                variant="secondary"
                                onClick={() => handleRemoveSlot(s.id)}
                                className="h-7 w-7 p-0 inline-flex items-center justify-center text-red-600 hover:bg-red-50"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </Button>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}
      </div>

      {/* =========================================================================
          ADD PROPOSED SLOT DIALOG
          ========================================================================= */}
      {addSlotModalOpen && (
        <Dialog
          open={addSlotModalOpen}
          onClose={() => setAddSlotModalOpen(false)}
          title="Add Slot to Department Proposal"
          wide={true}
        >
          <div className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Subject</label>
                <select
                  value={slotSubjectId}
                  onChange={(e) => {
                    const sid = Number(e.target.value);
                    setSlotSubjectId(sid);
                    const sub = teachingReqs?.subjects.find((s) => s.subject_id === sid);
                    if (sub?.assigned_teachers && sub.assigned_teachers.length > 0) {
                      setSlotFacultyId(sub.assigned_teachers[0].faculty_id);
                    }
                    if (sub?.subject_type === 'LAB') {
                      setSlotType('LAB');
                    } else {
                      setSlotType('THEORY');
                    }
                  }}
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-500"
                >
                  <option value={0}>-- Select Subject --</option>
                  {teachingReqs?.subjects.map((sub) => (
                    <option key={sub.subject_id} value={sub.subject_id}>
                      {sub.code} - {sub.name}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Subject Teacher</label>
                <select
                  value={slotFacultyId}
                  onChange={(e) => setSlotFacultyId(Number(e.target.value))}
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-500"
                >
                  <option value={0}>-- Select Teacher --</option>
                  {teachingReqs?.subjects
                    .find((s) => s.subject_id === slotSubjectId)
                    ?.assigned_teachers.map((t) => (
                      <option key={t.faculty_id} value={t.faculty_id}>
                        {t.faculty_name} ({t.current_weekly_hours} hrs/wk)
                      </option>
                    ))}
                </select>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Day of Week</label>
                <select
                  value={slotDay}
                  onChange={(e) => setSlotDay(Number(e.target.value))}
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-500"
                >
                  {DAYS.map((d, i) => (
                    <option key={d} value={i}>
                      {d}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Session Timing</label>
                <div className="flex items-center gap-2">
                  <input
                    type="time"
                    value={slotStartTime}
                    onChange={(e) => setSlotStartTime(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 px-2 py-2 text-xs font-medium text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-500"
                  />
                  <span className="text-xs text-slate-400">to</span>
                  <input
                    type="time"
                    value={slotEndTime}
                    onChange={(e) => setSlotEndTime(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 px-2 py-2 text-xs font-medium text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-500"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Session Type</label>
                <select
                  value={slotType}
                  onChange={(e) => setSlotType(e.target.value as 'THEORY' | 'LAB')}
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-500"
                >
                  <option value="THEORY">Theory Lecture</option>
                  <option value="LAB">Practical / Laboratory</option>
                </select>
              </div>

              {slotType === 'LAB' && (
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Lab Batch</label>
                  <select
                    value={slotBatch}
                    onChange={(e) => setSlotBatch(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-500"
                  >
                    <option value="">All Batches</option>
                    {teachingReqs?.standard_batches.map((b) => (
                      <option key={b} value={b}>
                        Batch {b}
                      </option>
                    ))}
                  </select>
                </div>
              )}
            </div>

            {/* Room Availability from Institute Office */}
            <div className="pt-2 border-t border-slate-100">
              <div className="flex items-center justify-between mb-1">
                <label className="block text-xs font-bold text-slate-700">
                  Select Room (Validated via Live Room Availability)
                </label>
                {liveRoomsLoading && <span className="text-[11px] text-blue-600">Verifying physical spaces...</span>}
              </div>

              <select
                value={slotRoomId}
                onChange={(e) => setSlotRoomId(Number(e.target.value))}
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-500"
              >
                <option value={0}>-- Select Available Room --</option>
                {availableRooms.map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.name} ({r.room_type}, Cap: {r.capacity}) - {r.building} Floor {r.floor}
                  </option>
                ))}
              </select>
              {availableRooms.length === 0 && !liveRoomsLoading && (
                <p className="text-xs text-red-600 mt-1 font-medium">
                  No rooms available for this day and time window. Consider alternative timings.
                </p>
              )}
            </div>

            <div className="flex items-center justify-between pt-4 border-t border-slate-200">
              <Button
                variant="secondary"
                onClick={handleOpenSuggestModal}
                className="flex items-center gap-1.5 text-xs text-indigo-700 border-indigo-200 hover:bg-indigo-50"
              >
                <Sparkles className="h-3.5 w-3.5" />
                Find Optimal Slots (AI Suggest)
              </Button>

              <div className="flex items-center gap-2">
                <Button variant="secondary" onClick={() => setAddSlotModalOpen(false)}>
                  Cancel
                </Button>
                <Button variant="primary" onClick={handleAddSlotToProposal}>
                  Add Slot
                </Button>
              </div>
            </div>
          </div>
        </Dialog>
      )}

      {/* =========================================================================
          SUGGEST OPTIMAL SLOTS MODAL
          ========================================================================= */}
      {suggestModalOpen && (
        <Dialog
          open={suggestModalOpen}
          onClose={() => setSuggestModalOpen(false)}
          title="Recommended Alternative Slots"
          wide={true}
        >
          <div className="space-y-4">
            <p className="text-xs text-slate-500">
              Slots scored against faculty scheduling preferences, hard constraints, and physical room availability:
            </p>

            {suggestLoading ? (
              <div className="p-8 text-center text-xs text-slate-500">Evaluating constraint satisfaction matrix...</div>
            ) : suggestedSlots.length === 0 ? (
              <div className="p-6 text-center text-xs text-slate-500">No suggestions found.</div>
            ) : (
              <div className="space-y-2">
                {suggestedSlots.map((rec, idx) => (
                  <div
                    key={idx}
                    className="p-3 rounded-lg border border-slate-200 bg-white hover:border-blue-400 flex items-center justify-between gap-3 text-xs"
                  >
                    <div>
                      <div className="font-bold text-slate-900">
                        {DAYS[rec.day_of_week]} · {rec.start_time?.slice(0, 5)} - {rec.end_time?.slice(0, 5)}
                      </div>
                      <div className="text-slate-500 mt-0.5">
                        Room: {rec.room_name} (Cap: {rec.room_capacity}) · Score: <strong>{rec.score}</strong>
                      </div>
                      {rec.explanation && (
                        <div className="text-[11px] text-green-700 font-medium mt-1">{rec.explanation}</div>
                      )}
                    </div>

                    <Button
                      variant="primary"
                      onClick={() => {
                        setSlotDay(rec.day_of_week);
                        setSlotStartTime(rec.start_time?.slice(0, 5));
                        setSlotEndTime(rec.end_time?.slice(0, 5));
                        if (rec.room_id) setSlotRoomId(rec.room_id);
                        setSuggestModalOpen(false);
                      }}
                      className="text-xs shrink-0"
                    >
                      Apply Timing
                    </Button>
                  </div>
                ))}
              </div>
            )}
          </div>
        </Dialog>
      )}

      {/* =========================================================================
          COORDINATION COMMENTS DIALOG
          ========================================================================= */}
      {commentsModalOpen && activeProposal && (
        <Dialog
          open={commentsModalOpen}
          onClose={() => setCommentsModalOpen(false)}
          title={`Coordination Notes: ${activeProposal.title}`}
          wide={true}
        >
          <div className="space-y-4">
            <div className="max-h-72 overflow-y-auto space-y-3 p-1">
              {proposalComments.length === 0 ? (
                <div className="p-6 text-center text-xs text-slate-500">No comments posted yet.</div>
              ) : (
                proposalComments.map((c) => (
                  <div key={c.id} className="p-3 rounded-lg bg-slate-50 border border-slate-200 text-xs space-y-1">
                    <div className="flex items-center justify-between text-slate-500 text-[11px]">
                      <span className="font-bold text-slate-900">
                        {c.author_name} ({c.author_role})
                      </span>
                      <span>{c.created_at?.slice(0, 16).replace('T', ' ')}</span>
                    </div>
                    <p className="text-slate-800">{c.comment}</p>
                  </div>
                ))
              )}
            </div>

            <div className="flex items-center gap-2 pt-2 border-t border-slate-200">
              <input
                type="text"
                placeholder="Post a coordination note..."
                value={newComment}
                onChange={(e) => setNewComment(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') handleAddComment();
                }}
                className="w-full rounded-lg border border-slate-300 p-2 text-xs focus:outline-none focus:ring-2 focus:ring-blue-500"
              />
              <Button
                variant="primary"
                onClick={handleAddComment}
                disabled={commentSubmitting || !newComment.trim()}
                className="shrink-0 text-xs"
              >
                Send
              </Button>
            </div>
          </div>
        </Dialog>
      )}
    </div>
  );
}
