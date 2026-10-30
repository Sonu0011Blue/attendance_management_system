import { useEffect, useState } from 'react';
import {
  ArrowLeft,
  RefreshCw,
  Building2,
  Calendar,
  CheckCircle2,
  AlertTriangle,
  XCircle,
  Search,
  Check,
  RotateCcw,
  Eye,
  FileSpreadsheet,
} from 'lucide-react';
import {
  roomsApi,
  timetableApi,
  RoomUtilizationItem,
  RoomAvailabilityItem,
  DepartmentTimetableProposalItem,
  ProposedSlotItem,
} from '../../lib/api';
import { useDocumentTitle } from '../../lib/useDocumentTitle';
import { Button, Banner, Card, KpiCard, Dialog } from '../../components/ui';
import { cn } from '../../lib/format';
import { useContextualBack } from '../../lib/navigation';

const DAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

export default function SpaceAllocation() {
  useDocumentTitle('Space & Room Allocations');
  const { goBack, fromTitle } = useContextualBack('/office');

  // Primary active tab
  const [activeTab, setActiveTab] = useState<'inventory' | 'checker' | 'validation' | 'slots'>('inventory');

  // Common Loading & Error States
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);

  // Tab 1: Inventory & Dashboard
  const [roomStats, setRoomStats] = useState<{
    total_rooms: number;
    usable_rooms: number;
    classrooms_count: number;
    laboratories_count: number;
    average_utilization_percent: number;
    rooms: RoomUtilizationItem[];
  } | null>(null);

  // Tab 2: Availability Checker
  const [checkerDay, setCheckerDay] = useState<number>(0);
  const [checkerStartTime, setCheckerStartTime] = useState<string>('09:00');
  const [checkerEndTime, setCheckerEndTime] = useState<string>('10:00');
  const [checkerDate, setCheckerDate] = useState<string>('');
  const [checkerRoomType, setCheckerRoomType] = useState<string>('');
  const [checkerMinCapacity, setCheckerMinCapacity] = useState<string>('');
  const [checkerLoading, setCheckerLoading] = useState(false);
  const [availabilityResults, setAvailabilityResults] = useState<{
    total_rooms: number;
    available_count: number;
    occupied_count: number;
    capacity_shortage_count: number;
    available_rooms: RoomAvailabilityItem[];
    occupied_rooms: RoomAvailabilityItem[];
    capacity_shortage_rooms: RoomAvailabilityItem[];
  } | null>(null);

  // Tab 3: Proposals for Room Validation
  const [proposals, setProposals] = useState<DepartmentTimetableProposalItem[]>([]);
  const [selectedProposal, setSelectedProposal] = useState<DepartmentTimetableProposalItem | null>(null);
  const [proposalModalOpen, setProposalModalOpen] = useState(false);
  const [validationComments, setValidationComments] = useState('');
  const [validatingAction, setValidatingAction] = useState(false);
  const [auditReport, setAuditReport] = useState<{
    is_feasible: boolean;
    feasible_count: number;
    issues_count: number;
    issues: Array<{ slot_id: string; room_id: number; type: string; message: string }>;
  } | null>(null);

  // Tab 4: Slots Schedule
  const [slots, setSlots] = useState<any[]>([]);
  const [selectedDay, setSelectedDay] = useState<number>(0);

  // Fetch initial dashboard and proposals
  const fetchDashboardData = async () => {
    setLoading(true);
    setError(null);
    try {
      const [dashRes, slotsRes, propRes] = await Promise.all([
        roomsApi.getRoomDashboard(),
        timetableApi.getSlots(),
        timetableApi.getProposals(),
      ]);

      if (dashRes.ok && dashRes.data) {
        setRoomStats(dashRes.data);
      }
      if (slotsRes.ok && slotsRes.data) {
        setSlots(slotsRes.data.results || []);
      }
      if (propRes.ok && propRes.data) {
        setProposals(propRes.data.results || []);
      }
    } catch (e: any) {
      setError(e.message || 'Failed to load room allocation data.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchDashboardData();
  }, []);

  // Run Availability Checker
  const handleCheckAvailability = async () => {
    setCheckerLoading(true);
    setError(null);
    try {
      const res = await roomsApi.getRoomAvailability({
        day_of_week: checkerDay,
        start_time: checkerStartTime,
        end_time: checkerEndTime,
        session_date: checkerDate || undefined,
        room_type: checkerRoomType || undefined,
        min_capacity: checkerMinCapacity ? parseInt(checkerMinCapacity, 10) : undefined,
      });

      if (res.ok && res.data) {
        setAvailabilityResults(res.data);
      } else {
        setError(res.error?.message || 'Failed to check room availability.');
      }
    } catch (e: any) {
      setError(e.message || 'Failed to execute availability query.');
    } finally {
      setCheckerLoading(false);
    }
  };

  // Open proposal audit modal
  const handleOpenProposal = async (p: DepartmentTimetableProposalItem) => {
    setSelectedProposal(p);
    setValidationComments(p.revision_notes || '');
    setProposalModalOpen(true);
    setAuditReport(null);

    // Automatically run room feasibility audit
    if (p.proposed_slots && p.proposed_slots.length > 0) {
      try {
        const auditRes = await roomsApi.validateProposalRooms(p.proposed_slots);
        if (auditRes.ok && auditRes.data) {
          setAuditReport(auditRes.data);
        }
      } catch (err) {
        console.error('Failed to run pre-flight room audit', err);
      }
    }
  };

  // Execute Room Validation Decision (Approve or Reject/Revision)
  const handleValidateRoomsDecision = async (isApproved: boolean) => {
    if (!selectedProposal) return;
    setValidatingAction(true);
    setError(null);
    try {
      const res = await timetableApi.validateProposalRooms(selectedProposal.id, {
        is_approved: isApproved,
        comments: validationComments,
        issues: auditReport?.issues || [],
      });

      if (res.ok) {
        setSuccessMessage(
          isApproved
            ? `Proposal "${selectedProposal.title}" rooms successfully validated and advanced to Faculty Coordination!`
            : `Proposal "${selectedProposal.title}" returned to department with revision notes.`
        );
        setProposalModalOpen(false);
        fetchDashboardData();
      } else {
        setError(res.error?.message || 'Failed to submit room validation decision.');
      }
    } catch (e: any) {
      setError(e.message || 'Error updating proposal room validation status.');
    } finally {
      setValidatingAction(false);
    }
  };

  const daySlots = slots.filter((s) => s.day_of_week === selectedDay);
  const pendingProposals = proposals.filter((p) => p.status === 'ROOM_VALIDATION');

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
              Institutional Space Allocation &amp; Room Inspector
            </h1>
            <p className="text-sm text-slate-500 mt-0.5">
              Authoritative physical inventory, live availability validation, and cross-department timetable coordination
            </p>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <Button variant="secondary" onClick={fetchDashboardData} className="flex items-center gap-2 text-xs">
            <RefreshCw className={cn("h-3.5 w-3.5", loading && "animate-spin")} />
            Refresh All
          </Button>
        </div>
      </div>

      {/* Notifications */}
      {error && <Banner tone="red">{error}</Banner>}
      {successMessage && <Banner tone="green">{successMessage}</Banner>}

      {/* Navigation Tabs */}
      <div className="flex items-center gap-2 border-b border-slate-200 overflow-x-auto">
        <button
          onClick={() => setActiveTab('inventory')}
          className={cn(
            "px-4 py-2.5 text-sm font-semibold border-b-2 -mb-px flex items-center gap-2 transition-colors whitespace-nowrap",
            activeTab === 'inventory'
              ? "border-blue-600 text-blue-600"
              : "border-transparent text-slate-600 hover:text-slate-900"
          )}
        >
          <Building2 className="h-4 w-4" />
          Room Inventory &amp; Capacity
        </button>

        <button
          onClick={() => setActiveTab('checker')}
          className={cn(
            "px-4 py-2.5 text-sm font-semibold border-b-2 -mb-px flex items-center gap-2 transition-colors whitespace-nowrap",
            activeTab === 'checker'
              ? "border-blue-600 text-blue-600"
              : "border-transparent text-slate-600 hover:text-slate-900"
          )}
        >
          <Search className="h-4 w-4" />
          Live Room Availability Checker
        </button>

        <button
          onClick={() => setActiveTab('validation')}
          className={cn(
            "px-4 py-2.5 text-sm font-semibold border-b-2 -mb-px flex items-center gap-2 transition-colors whitespace-nowrap",
            activeTab === 'validation'
              ? "border-blue-600 text-blue-600"
              : "border-transparent text-slate-600 hover:text-slate-900"
          )}
        >
          <FileSpreadsheet className="h-4 w-4" />
          Proposals Awaiting Room Validation
          {pendingProposals.length > 0 && (
            <span className="px-2 py-0.5 text-xs bg-amber-100 text-amber-800 rounded-full font-bold">
              {pendingProposals.length}
            </span>
          )}
        </button>

        <button
          onClick={() => setActiveTab('slots')}
          className={cn(
            "px-4 py-2.5 text-sm font-semibold border-b-2 -mb-px flex items-center gap-2 transition-colors whitespace-nowrap",
            activeTab === 'slots'
              ? "border-blue-600 text-blue-600"
              : "border-transparent text-slate-600 hover:text-slate-900"
          )}
        >
          <Calendar className="h-4 w-4" />
          Weekly Timetable Slots
        </button>
      </div>

      {/* =========================================================================
          TAB 1: INVENTORY & UTILIZATION
          ========================================================================= */}
      {activeTab === 'inventory' && (
        <div className="space-y-6">
          {/* KPI Summary */}
          {roomStats && (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-4">
              <KpiCard
                label="Total Physical Rooms"
                value={String(roomStats.total_rooms)}
              >
                <span className="text-xs text-slate-500">{roomStats.usable_rooms} usable spaces</span>
              </KpiCard>
              <KpiCard
                label="Classrooms / Theatres"
                value={String(roomStats.classrooms_count)}
              >
                <span className="text-xs text-slate-500">Lecture instruction spaces</span>
              </KpiCard>
              <KpiCard
                label="Laboratories / Computing"
                value={String(roomStats.laboratories_count)}
              >
                <span className="text-xs text-slate-500">Practical &amp; batch facilities</span>
              </KpiCard>
              <KpiCard
                label="Average Weekly Utilization"
                value={`${roomStats.average_utilization_percent}%`}
              >
                <span className="text-xs text-slate-500">Across standard college hours</span>
              </KpiCard>
              <KpiCard
                label="Proposals Pending Audit"
                value={String(pendingProposals.length)}
              >
                <span className="text-xs text-slate-500">Requires Office approval</span>
              </KpiCard>
            </div>
          )}

          {/* Room Cards Grid */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
            {roomStats?.rooms.map((room) => (
              <div
                key={room.id}
                className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs flex flex-col justify-between hover:border-slate-300 transition-colors"
              >
                <div>
                  <div className="flex items-center justify-between">
                    <span
                      className={cn(
                        "px-2.5 py-0.5 rounded text-[11px] font-bold tracking-wider",
                        room.room_type.includes('LAB')
                          ? "bg-purple-100 text-purple-800"
                          : "bg-blue-100 text-blue-800"
                      )}
                    >
                      {room.room_type}
                    </span>
                    <span className="text-xs font-semibold text-slate-500 bg-slate-100 px-2 py-0.5 rounded">
                      Capacity: {room.capacity}
                    </span>
                  </div>

                  <h3 className="text-lg font-bold text-slate-900 mt-2">{room.name}</h3>
                  <p className="text-xs text-slate-500 font-medium">
                    {room.building} · Floor {room.floor}
                  </p>

                  {/* Facilities Badges */}
                  {room.facilities && room.facilities.length > 0 && (
                    <div className="flex flex-wrap gap-1.5 mt-3">
                      {room.facilities.map((fac, idx) => (
                        <span
                          key={idx}
                          className="px-2 py-0.5 rounded bg-slate-100 text-slate-600 text-[10px] font-medium"
                        >
                          {fac}
                        </span>
                      ))}
                    </div>
                  )}
                </div>

                <div className="mt-4 pt-3 border-t border-slate-100 space-y-2">
                  <div className="flex items-center justify-between text-xs text-slate-600">
                    <span className="font-medium">Weekly Slots:</span>
                    <span className="font-bold text-slate-900">{room.weekly_slots_assigned} periods</span>
                  </div>

                  <div>
                    <div className="flex items-center justify-between text-xs text-slate-500 mb-1">
                      <span>Utilization</span>
                      <span className="font-semibold text-slate-800">{room.utilization_percentage}%</span>
                    </div>
                    <div className="w-full bg-slate-100 rounded-full h-1.5 overflow-hidden">
                      <div
                        className={cn(
                          "h-full rounded-full transition-all",
                          room.utilization_percentage > 85
                            ? "bg-red-500"
                            : room.utilization_percentage > 60
                            ? "bg-amber-500"
                            : "bg-blue-500"
                        )}
                        style={{ width: `${Math.min(100, room.utilization_percentage)}%` }}
                      />
                    </div>
                  </div>

                  {/* Department Sharing info */}
                  {room.is_shared_cross_dept && (
                    <div className="pt-1 flex items-center gap-1.5 text-[11px] text-indigo-700 font-medium">
                      <CheckCircle2 className="h-3 w-3 text-indigo-500 shrink-0" />
                      Shared across multiple departments
                    </div>
                  )}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* =========================================================================
          TAB 2: LIVE ROOM AVAILABILITY CHECKER
          ========================================================================= */}
      {activeTab === 'checker' && (
        <div className="space-y-6">
          {/* Query Filter Bar */}
          <Card className="p-5">
            <h2 className="text-base font-bold text-slate-900 mb-1">Live Space Availability Engine</h2>
            <p className="text-xs text-slate-500 mb-4">
              Inspect unallocated classrooms and laboratories across recurring slots, single-day events, and active maintenance closures
            </p>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-3">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Day of Week</label>
                <select
                  value={checkerDay}
                  onChange={(e) => setCheckerDay(parseInt(e.target.value, 10))}
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-500"
                >
                  {DAYS.map((d, idx) => (
                    <option key={d} value={idx}>
                      {d}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Start Time</label>
                <input
                  type="time"
                  value={checkerStartTime}
                  onChange={(e) => setCheckerStartTime(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-500"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">End Time</label>
                <input
                  type="time"
                  value={checkerEndTime}
                  onChange={(e) => setCheckerEndTime(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-500"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Room Type</label>
                <select
                  value={checkerRoomType}
                  onChange={(e) => setCheckerRoomType(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-500"
                >
                  <option value="">Any Room Type</option>
                  <option value="CLASSROOM">Classroom</option>
                  <option value="LABORATORY">Laboratory</option>
                  <option value="SEMINAR_HALL">Seminar Hall</option>
                </select>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Min Capacity</label>
                <input
                  type="number"
                  placeholder="e.g. 60"
                  value={checkerMinCapacity}
                  onChange={(e) => setCheckerMinCapacity(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-500"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Date (Optional)</label>
                <input
                  type="date"
                  value={checkerDate}
                  onChange={(e) => setCheckerDate(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-500"
                />
              </div>
            </div>

            <div className="mt-4 flex justify-end">
              <Button
                variant="primary"
                onClick={handleCheckAvailability}
                disabled={checkerLoading}
                className="flex items-center gap-2 text-xs"
              >
                <Search className={cn("h-3.5 w-3.5", checkerLoading && "animate-spin")} />
                {checkerLoading ? 'Querying Availability...' : 'Check Space Availability'}
              </Button>
            </div>
          </Card>

          {/* Results Summary */}
          {availabilityResults && (
            <div className="space-y-6">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div className="p-4 rounded-xl border border-green-200 bg-green-50/50">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-bold text-green-700 uppercase tracking-wide">Available Rooms</span>
                    <CheckCircle2 className="h-4 w-4 text-green-600" />
                  </div>
                  <p className="text-2xl font-black text-green-900 mt-2">{availabilityResults.available_count}</p>
                  <p className="text-xs text-green-700 mt-0.5">Ready for immediate slot assignment</p>
                </div>

                <div className="p-4 rounded-xl border border-red-200 bg-red-50/50">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-bold text-red-700 uppercase tracking-wide">Occupied / Closed</span>
                    <XCircle className="h-4 w-4 text-red-600" />
                  </div>
                  <p className="text-2xl font-black text-red-900 mt-2">{availabilityResults.occupied_count}</p>
                  <p className="text-xs text-red-700 mt-0.5">Recurring slot or maintenance closure</p>
                </div>

                <div className="p-4 rounded-xl border border-amber-200 bg-amber-50/50">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-bold text-amber-700 uppercase tracking-wide">Capacity Deficits</span>
                    <AlertTriangle className="h-4 w-4 text-amber-600" />
                  </div>
                  <p className="text-2xl font-black text-amber-900 mt-2">{availabilityResults.capacity_shortage_count}</p>
                  <p className="text-xs text-amber-700 mt-0.5">Available but capacity &lt; required</p>
                </div>
              </div>

              {/* Available Rooms Table */}
              <div className="rounded-xl border border-slate-200 bg-white overflow-hidden shadow-xs">
                <div className="px-5 py-3 border-b border-slate-100 bg-slate-50/50">
                  <h3 className="text-sm font-bold text-slate-900">Available Rooms for Proposed Window</h3>
                </div>
                {availabilityResults.available_rooms.length === 0 ? (
                  <div className="p-8 text-center text-sm text-slate-500">
                    No available rooms match the requested timing and criteria.
                  </div>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-sm">
                      <thead className="bg-slate-50 text-xs font-semibold text-slate-500 uppercase">
                        <tr>
                          <th className="px-4 py-3">Room Name</th>
                          <th className="px-4 py-3">Type</th>
                          <th className="px-4 py-3">Location</th>
                          <th className="px-4 py-3">Capacity</th>
                          <th className="px-4 py-3">Facilities</th>
                          <th className="px-4 py-3 text-right">Status</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {availabilityResults.available_rooms.map((r) => (
                          <tr key={r.id} className="hover:bg-slate-50">
                            <td className="px-4 py-3 font-bold text-slate-900">{r.name}</td>
                            <td className="px-4 py-3">
                              <span className="px-2 py-0.5 rounded text-[10px] font-bold bg-blue-100 text-blue-800">
                                {r.room_type}
                              </span>
                            </td>
                            <td className="px-4 py-3 text-xs text-slate-600">
                              {r.building} · Floor {r.floor}
                            </td>
                            <td className="px-4 py-3 font-semibold text-slate-800">{r.capacity} seats</td>
                            <td className="px-4 py-3">
                              <div className="flex flex-wrap gap-1">
                                {r.facilities?.map((f, i) => (
                                  <span key={i} className="px-1.5 py-0.5 rounded bg-slate-100 text-[10px] text-slate-600">
                                    {f}
                                  </span>
                                ))}
                              </div>
                            </td>
                            <td className="px-4 py-3 text-right">
                              <span className="inline-flex items-center gap-1 text-xs font-bold text-green-700 bg-green-100 px-2.5 py-1 rounded-full">
                                <Check className="h-3 w-3" /> Available
                              </span>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>

              {/* Occupied Rooms Table */}
              {availabilityResults.occupied_rooms.length > 0 && (
                <div className="rounded-xl border border-red-200 bg-white overflow-hidden shadow-xs">
                  <div className="px-5 py-3 border-b border-red-100 bg-red-50/50">
                    <h3 className="text-sm font-bold text-red-900">Occupied Rooms &amp; Scheduling Collisions</h3>
                  </div>
                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-sm">
                      <thead className="bg-slate-50 text-xs font-semibold text-slate-500 uppercase">
                        <tr>
                          <th className="px-4 py-3">Room</th>
                          <th className="px-4 py-3">Type</th>
                          <th className="px-4 py-3">Occupying Dept / Class</th>
                          <th className="px-4 py-3">Faculty</th>
                          <th className="px-4 py-3">Collision Reason</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {availabilityResults.occupied_rooms.map((r) => (
                          <tr key={r.id} className="hover:bg-red-50/30">
                            <td className="px-4 py-3 font-bold text-slate-900">{r.name}</td>
                            <td className="px-4 py-3 text-xs text-slate-600">{r.room_type}</td>
                            <td className="px-4 py-3">
                              {r.occupation_details ? (
                                <span className="font-semibold text-slate-900">
                                  {r.occupation_details.department_code} · {r.occupation_details.subject_code}
                                </span>
                              ) : (
                                <span className="text-slate-400">N/A</span>
                              )}
                            </td>
                            <td className="px-4 py-3 text-xs text-slate-700">
                              {r.occupation_details?.faculty_name || 'N/A'}
                            </td>
                            <td className="px-4 py-3 text-xs text-red-700 font-medium">
                              {r.reason || 'Collision detected'}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* =========================================================================
          TAB 3: PROPOSALS AWAITING ROOM VALIDATION
          ========================================================================= */}
      {activeTab === 'validation' && (
        <div className="space-y-6">
          <div className="rounded-xl border border-slate-200 bg-white overflow-hidden shadow-xs">
            <div className="p-4 border-b border-slate-100 bg-slate-50/60 flex items-center justify-between">
              <div>
                <h2 className="text-base font-bold text-slate-900">Department Proposals for Room Feasibility Audit</h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  Institute Office validates physical room feasibility before timetable proposals advance to faculty coordination
                </p>
              </div>
              <span className="px-2.5 py-1 rounded-full bg-blue-100 text-blue-800 text-xs font-bold">
                {proposals.length} Total Proposals
              </span>
            </div>

            {proposals.length === 0 ? (
              <div className="p-8 text-center text-sm text-slate-500">
                No timetable proposals submitted yet.
              </div>
            ) : (
              <div className="divide-y divide-slate-100">
                {proposals.map((prop) => (
                  <div key={prop.id} className="p-5 hover:bg-slate-50/60 transition-colors flex flex-col md:flex-row md:items-center md:justify-between gap-4">
                    <div className="space-y-1.5">
                      <div className="flex items-center gap-2">
                        <span className="font-mono text-xs font-bold text-blue-700 bg-blue-50 px-2 py-0.5 rounded border border-blue-200">
                          {prop.department_code || 'DEPT'}
                        </span>
                        <h3 className="text-base font-bold text-slate-900">{prop.title}</h3>
                        <span
                          className={cn(
                            "px-2.5 py-0.5 rounded-full text-xs font-bold",
                            prop.status === 'ROOM_VALIDATION'
                              ? "bg-amber-100 text-amber-800 border border-amber-200"
                              : prop.status === 'FACULTY_COORDINATION'
                              ? "bg-indigo-100 text-indigo-800"
                              : prop.status === 'PUBLISHED'
                              ? "bg-green-100 text-green-800"
                              : "bg-slate-100 text-slate-700"
                          )}
                        >
                          {prop.status.replace(/_/g, ' ')}
                        </span>
                      </div>
                      <p className="text-xs text-slate-500">
                        {prop.academic_year_name} · Semester {prop.semester_number} · Division: {prop.division_name || 'All'} · Version {prop.version}
                      </p>
                      <div className="flex items-center gap-4 text-xs text-slate-600 pt-1">
                        <span>Slots: <strong>{prop.proposed_slots?.length || 0}</strong></span>
                        <span>Created by: <strong>{prop.created_by_name || 'HOD'}</strong></span>
                        <span>Updated: {prop.updated_at?.slice(0, 10)}</span>
                      </div>
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                      <Button
                        variant={prop.status === 'ROOM_VALIDATION' ? 'primary' : 'secondary'}
                        onClick={() => handleOpenProposal(prop)}
                        className="text-xs flex items-center gap-1.5"
                      >
                        <Eye className="h-3.5 w-3.5" />
                        {prop.status === 'ROOM_VALIDATION' ? 'Audit & Validate Rooms' : 'Inspect Proposal'}
                      </Button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* =========================================================================
          TAB 4: WEEKLY TIMETABLE SLOTS GRID
          ========================================================================= */}
      {activeTab === 'slots' && (
        <div className="rounded-xl border border-slate-200 bg-white shadow-xs overflow-hidden">
          <div className="p-4 border-b border-slate-100 bg-slate-50/60 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
            <div>
              <h2 className="text-base font-bold text-slate-900">Physical Room Schedule Grid</h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Inspect physical space allocations across institutional facilities
              </p>
            </div>

            <div className="flex items-center gap-1.5 overflow-x-auto pb-1 sm:pb-0">
              {DAYS.map((dayName, idx) => (
                <button
                  key={dayName}
                  onClick={() => setSelectedDay(idx)}
                  className={cn(
                    "px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors",
                    selectedDay === idx
                      ? "bg-blue-600 text-white shadow-xs"
                      : "bg-white text-slate-600 hover:bg-slate-100 border border-slate-200"
                  )}
                >
                  {dayName}
                </button>
              ))}
            </div>
          </div>

          <div className="p-4">
            {daySlots.length === 0 ? (
              <div className="p-8 text-center text-sm text-slate-500">
                No academic slots scheduled for {DAYS[selectedDay]}.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-sm">
                  <thead className="bg-slate-50 border-b border-slate-200 text-xs font-semibold uppercase tracking-wider text-slate-500">
                    <tr>
                      <th className="px-4 py-3">Timing</th>
                      <th className="px-4 py-3">Room</th>
                      <th className="px-4 py-3">Subject</th>
                      <th className="px-4 py-3">Division / Batch</th>
                      <th className="px-4 py-3">Faculty</th>
                      <th className="px-4 py-3 text-center">Type</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {daySlots.map((slot) => (
                      <tr key={slot.id} className="hover:bg-slate-50/80">
                        <td className="px-4 py-3 font-mono text-xs font-semibold text-slate-800">
                          {slot.start_time?.slice(0, 5)} - {slot.end_time?.slice(0, 5)}
                        </td>
                        <td className="px-4 py-3 font-semibold text-slate-900">
                          {slot.room_name || slot.room_details?.name || `Room #${slot.room}`}
                        </td>
                        <td className="px-4 py-3">
                          <div className="font-semibold text-slate-900">{slot.subject_code}</div>
                          <div className="text-xs text-slate-500">{slot.subject_name}</div>
                        </td>
                        <td className="px-4 py-3 text-xs text-slate-700">
                          {slot.division_name || `Div #${slot.division}`}
                          {slot.batch && (
                            <span className="ml-1.5 px-1.5 py-0.5 rounded bg-slate-100 font-mono text-[10px]">
                              {slot.batch}
                            </span>
                          )}
                        </td>
                        <td className="px-4 py-3 text-xs text-slate-700">{slot.faculty_name}</td>
                        <td className="px-4 py-3 text-center">
                          <span
                            className={cn(
                              "px-2 py-0.5 rounded text-[10px] font-bold",
                              slot.session_type === 'LAB'
                                ? "bg-purple-100 text-purple-800"
                                : "bg-blue-100 text-blue-800"
                            )}
                          >
                            {slot.session_type}
                          </span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}

      {/* =========================================================================
          PROPOSAL ROOM VALIDATION MODAL
          ========================================================================= */}
      {proposalModalOpen && selectedProposal && (
        <Dialog
          open={proposalModalOpen}
          onClose={() => setProposalModalOpen(false)}
          title={`Room Feasibility Audit: ${selectedProposal.title}`}
          wide={true}
        >
          <div className="space-y-6">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between pb-3 border-b border-slate-200 text-xs text-slate-600 gap-2">
              <div>
                <strong>Department:</strong> {selectedProposal.department_name} ({selectedProposal.department_code})
              </div>
              <div>
                <strong>Academic Year:</strong> {selectedProposal.academic_year_name} · <strong>Semester:</strong> {selectedProposal.semester_number}
              </div>
              <div>
                <strong>Status:</strong>{' '}
                <span className="px-2 py-0.5 rounded bg-slate-100 font-bold text-slate-800">
                  {selectedProposal.status}
                </span>
              </div>
            </div>

            {/* Pre-flight Audit Banner */}
            {auditReport && (
              <div
                className={cn(
                  "p-4 rounded-xl border",
                  auditReport.is_feasible
                    ? "bg-green-50 border-green-200 text-green-900"
                    : "bg-red-50 border-red-200 text-red-900"
                )}
              >
                <div className="flex items-center gap-2 font-bold text-sm">
                  {auditReport.is_feasible ? (
                    <>
                      <CheckCircle2 className="h-5 w-5 text-green-600" />
                      All Proposed Rooms Are Feasible (No Space Collisions Detected)
                    </>
                  ) : (
                    <>
                      <AlertTriangle className="h-5 w-5 text-red-600" />
                      Room Feasibility Issues Detected ({auditReport.issues_count} issues)
                    </>
                  )}
                </div>
                {auditReport.issues && auditReport.issues.length > 0 && (
                  <ul className="mt-2 list-disc list-inside text-xs space-y-1">
                    {auditReport.issues.map((iss, idx) => (
                      <li key={idx}>
                        <strong>{iss.type}:</strong> {iss.message}
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            )}

            {/* Proposed Slots Table */}
            <div>
              <h4 className="text-xs font-bold uppercase tracking-wider text-slate-600 mb-2">
                Proposed Slot Allocations ({selectedProposal.proposed_slots?.length || 0})
              </h4>
              <div className="max-h-64 overflow-y-auto rounded-lg border border-slate-200">
                <table className="w-full text-left text-xs">
                  <thead className="bg-slate-50 text-slate-500 uppercase font-semibold sticky top-0">
                    <tr>
                      <th className="px-3 py-2">Day</th>
                      <th className="px-3 py-2">Timing</th>
                      <th className="px-3 py-2">Subject</th>
                      <th className="px-3 py-2">Faculty</th>
                      <th className="px-3 py-2">Assigned Room</th>
                      <th className="px-3 py-2">Type</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {selectedProposal.proposed_slots?.map((s: ProposedSlotItem, idx: number) => (
                      <tr key={s.id || idx} className="hover:bg-slate-50">
                        <td className="px-3 py-2 font-medium">{DAYS[s.day_of_week] || `Day ${s.day_of_week}`}</td>
                        <td className="px-3 py-2 font-mono">{s.start_time?.slice(0, 5)} - {s.end_time?.slice(0, 5)}</td>
                        <td className="px-3 py-2 font-semibold text-slate-900">{s.subject_code}</td>
                        <td className="px-3 py-2 text-slate-700">{s.faculty_name}</td>
                        <td className="px-3 py-2 font-bold text-slate-900">{s.room_name || `Room #${s.room_id}`}</td>
                        <td className="px-3 py-2">
                          <span
                            className={cn(
                              "px-1.5 py-0.5 rounded text-[10px] font-bold",
                              s.session_type === 'LAB' ? "bg-purple-100 text-purple-800" : "bg-blue-100 text-blue-800"
                            )}
                          >
                            {s.session_type}
                          </span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>

            {/* Review Notes / Comments */}
            <div>
              <label className="block text-xs font-bold text-slate-700 uppercase mb-1">
                Institute Office Notes &amp; Feedback
              </label>
              <textarea
                rows={3}
                value={validationComments}
                onChange={(e) => setValidationComments(e.target.value)}
                placeholder="Enter feedback or instructions for the department..."
                className="w-full rounded-lg border border-slate-300 p-2.5 text-xs text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-500"
              />
            </div>

            {/* Action Buttons */}
            <div className="flex items-center justify-between pt-4 border-t border-slate-200">
              <Button variant="secondary" onClick={() => setProposalModalOpen(false)}>
                Close
              </Button>

              {selectedProposal.status === 'ROOM_VALIDATION' && (
                <div className="flex items-center gap-2">
                  <Button
                    variant="danger"
                    onClick={() => handleValidateRoomsDecision(false)}
                    disabled={validatingAction}
                    className="flex items-center gap-1.5 text-xs"
                  >
                    <RotateCcw className="h-3.5 w-3.5" />
                    Request Revision
                  </Button>

                  <Button
                    variant="primary"
                    onClick={() => handleValidateRoomsDecision(true)}
                    disabled={validatingAction}
                    className="flex items-center gap-1.5 text-xs"
                  >
                    <CheckCircle2 className="h-3.5 w-3.5" />
                    Validate &amp; Advance to Faculty
                  </Button>
                </div>
              )}
            </div>
          </div>
        </Dialog>
      )}
    </div>
  );
}
