import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  AlertCircle,
  Calendar,
  Clock,
  Plus,
  RefreshCw,
  Scale,
  Palette,
  Trash2,
  Users,
} from 'lucide-react';
import { Card, PageHeader } from '../../components/ui';
import { academicsApi, facultyApi, operationsApi } from '../../lib/api';

export default function AcademicConfiguration() {
  const [loading, setLoading] = useState(true);
  const [config, setConfig] = useState<any | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<'DEPARTMENTS' | 'YEARS' | 'POLICIES' | 'ADVISERS' | 'SLOTS' | 'CALENDAR'>('DEPARTMENTS');
  const [advisers, setAdvisers] = useState<any[]>([]);
  const [timeSlots, setTimeSlots] = useState<any[]>([]);
  const [calendarEvents, setCalendarEvents] = useState<any[]>([]);
  const [facultyList, setFacultyList] = useState<any[]>([]);
  const [advForm, setAdvForm] = useState({ faculty: '', division: '', academic_year: '' });
  const [slotForm, setSlotForm] = useState({ label: '', slot_number: 1, start_time: '09:15', end_time: '10:15' });
  const [calForm, setCalForm] = useState({ title: '', event_type: 'HOLIDAY', start_date: '', end_date: '' });

  const fetchR6Data = async () => {
    try {
      const [advRes, slotRes, calRes, facRes] = await Promise.all([
        academicsApi.getFacultyAdvisers().catch(() => null),
        academicsApi.getTimeSlots().catch(() => null),
        academicsApi.getCalendarEvents().catch(() => null),
        facultyApi.getFaculty().catch(() => null),
      ]);
      if (advRes?.ok && advRes.data?.results) setAdvisers(advRes.data.results);
      if (slotRes?.ok && slotRes.data?.results) setTimeSlots(slotRes.data.results);
      if (calRes?.ok && calRes.data?.results) setCalendarEvents(calRes.data.results);
      if (facRes?.ok && (facRes.data as any)?.results) setFacultyList((facRes.data as any).results);
    } catch { /* non-blocking */ }
  };

  const fetchConfig = async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await operationsApi.getAcademicConfig();
      if (res.ok && res.data?.data) {
        setConfig(res.data.data);
      } else {
        setError(res.error?.message || 'Failed to load academic configuration.');
      }
    } catch {
      setError('Network communication failed while fetching academic structure.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchConfig();
    fetchR6Data();
  }, []);

  return (
    <div className="space-y-6 max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-6">
      <PageHeader
        title="Academic Configuration & Statutory Policies"
        subtitle="Institutional curriculum framework, active academic calendar terms, departmental divisions, and statutory attendance rule configurations for Government College of Engineering, Kolhapur."
        actions={
          <div className="flex items-center gap-2">
            <Link
              to="/admin/settings"
              className="inline-flex items-center gap-1.5 rounded-lg bg-navy px-3 py-2 text-xs font-semibold text-white shadow-xs hover:opacity-90"
            >
              <Palette className="h-3.5 w-3.5" />
              Configure Branding & Term
            </Link>
            <button
              type="button"
              onClick={fetchConfig}
              disabled={loading}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700 shadow-xs hover:bg-slate-50 disabled:opacity-50"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
              Refresh
            </button>
          </div>
        }
      />

      {error && (
        <div className="rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-800">
          <div className="flex items-center gap-2 font-bold">
            <AlertCircle className="h-4 w-4 text-red-600 shrink-0" />
            Configuration Query Error
          </div>
          <p className="mt-1 text-red-700">{error}</p>
        </div>
      )}

      {/* Statutory Invariants Highlight Banner */}
      <Card className="border-blue-200 bg-blue-50/50 p-4 shadow-xs">
        <div className="flex items-start gap-3">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-blue-600 text-white shadow-xs">
            <Scale className="h-5 w-5" />
          </div>
          <div className="text-xs">
            <div className="flex items-center gap-2 font-bold text-sm text-blue-950">
              Statutory 75.0% Attendance Requirement (RULE-ATT-001)
              <span className="rounded bg-blue-200/80 px-2 py-0.5 text-[10px] font-bold text-blue-800">
                Mandatory
              </span>
            </div>
            <p className="mt-1 text-blue-900 leading-relaxed">
              In accordance with Maharashtra State Directorate of Technical Education (DTE) regulations, students strictly below <strong>75.0%</strong> attendance in any enrolled course are automatically flagged on deficiency lists and prohibited from term-end examination hall tickets without sanctioned Dean/Principal condonation.
            </p>
          </div>
        </div>
      </Card>

      {/* Tabs */}
      <div className="flex border-b border-slate-200 gap-2">
        <button
          type="button"
          onClick={() => setActiveTab('DEPARTMENTS')}
          className={`pb-3 px-3 text-xs font-bold transition-colors ${
            activeTab === 'DEPARTMENTS'
              ? 'border-b-2 border-blue-600 text-blue-600'
              : 'text-slate-500 hover:text-slate-900'
          }`}
        >
          Departments & Divisions ({config?.departments?.length ?? 0})
        </button>
        <button
          type="button"
          onClick={() => setActiveTab('YEARS')}
          className={`pb-3 px-3 text-xs font-bold transition-colors ${
            activeTab === 'YEARS'
              ? 'border-b-2 border-blue-600 text-blue-600'
              : 'text-slate-500 hover:text-slate-900'
          }`}
        >
          Academic Years & Terms ({config?.academic_years?.length ?? 0})
        </button>
        <button
          type="button"
          onClick={() => setActiveTab('POLICIES')}
          className={`pb-3 px-3 text-xs font-bold transition-colors ${
            activeTab === 'POLICIES'
              ? 'border-b-2 border-blue-600 text-blue-600'
              : 'text-slate-500 hover:text-slate-900'
          }`}
        >
          Enforced Statutory Invariants
        </button>
        <button
          type="button"
          onClick={() => setActiveTab('ADVISERS')}
          className={`pb-3 px-3 text-xs font-bold transition-colors ${
            activeTab === 'ADVISERS'
              ? 'border-b-2 border-blue-600 text-blue-600'
              : 'text-slate-500 hover:text-slate-900'
          }`}
        >
          Faculty Advisers ({advisers.length})
        </button>
        <button
          type="button"
          onClick={() => setActiveTab('SLOTS')}
          className={`pb-3 px-3 text-xs font-bold transition-colors ${
            activeTab === 'SLOTS'
              ? 'border-b-2 border-blue-600 text-blue-600'
              : 'text-slate-500 hover:text-slate-900'
          }`}
        >
          Time Slots ({timeSlots.length})
        </button>
        <button
          type="button"
          onClick={() => setActiveTab('CALENDAR')}
          className={`pb-3 px-3 text-xs font-bold transition-colors ${
            activeTab === 'CALENDAR'
              ? 'border-b-2 border-blue-600 text-blue-600'
              : 'text-slate-500 hover:text-slate-900'
          }`}
        >
          Calendar Events ({calendarEvents.length})
        </button>
      </div>

      {activeTab === 'DEPARTMENTS' && (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {config?.departments?.map((dept: any) => (
            <Card key={dept.id} className="p-4 border border-slate-200 hover:border-blue-300 transition-colors">
              <div className="flex items-center justify-between">
                <span className="rounded bg-blue-100 px-2 py-0.5 text-xs font-bold font-mono text-blue-800">
                  {dept.code}
                </span>
                <span className="text-[10px] text-emerald-600 font-semibold bg-emerald-50 px-2 py-0.5 rounded-full ring-1 ring-emerald-200">
                  Active
                </span>
              </div>
              <h3 className="mt-2 text-sm font-bold text-slate-900">{dept.name}</h3>
              <p className="mt-1 text-xs text-slate-500 leading-relaxed">
                {dept.description || 'Degree granting engineering discipline.'}
              </p>

              <div className="mt-4 pt-3 border-t border-slate-100 flex items-center justify-between text-xs text-slate-500">
                <span>Associated Divisions:</span>
                <span className="font-semibold text-slate-800">
                  {config?.divisions?.filter((d: any) => d.department === dept.id).length ?? 0}
                </span>
              </div>
            </Card>
          ))}
        </div>
      )}

      {activeTab === 'YEARS' && (
        <div className="space-y-4">
          <Card className="divide-y divide-slate-100 overflow-hidden">
            {config?.academic_years?.map((ay: any) => (
              <div key={ay.id} className="p-4 flex items-center justify-between hover:bg-slate-50">
                <div className="flex items-center gap-3">
                  <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-slate-100 text-slate-700 font-bold">
                    <Calendar className="h-5 w-5" />
                  </div>
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="font-bold text-sm text-slate-900">{ay.name}</span>
                      {ay.is_current && (
                        <span className="rounded-full bg-emerald-100 px-2 py-0.5 text-[10px] font-bold text-emerald-800 ring-1 ring-emerald-300">
                          Current Active Session
                        </span>
                      )}
                    </div>
                    <div className="mt-0.5 text-xs text-slate-500">
                      Duration: {ay.start_date} to {ay.end_date}
                    </div>
                  </div>
                </div>

                <div className="text-right text-xs text-slate-500">
                  <span className="font-semibold text-slate-800">
                    {config?.semesters?.filter((s: any) => s.academic_year === ay.id).length ?? 0} Semesters
                  </span>
                </div>
              </div>
            ))}
          </Card>
        </div>
      )}

      {activeTab === 'POLICIES' && (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <Card className="p-4 border-l-4 border-blue-600">
            <div className="font-bold text-xs uppercase tracking-wider text-blue-600 mb-1 font-mono">
              RULE-ATT-001 • Statutory Threshold
            </div>
            <h4 className="text-sm font-bold text-slate-900">75% Statutory Attendance Line</h4>
            <p className="mt-1 text-xs text-slate-600 leading-relaxed">
              Flags any student with calculated attendance strictly below 75.0% as deficient. Students with zero conducted sessions default to compliant.
            </p>
          </Card>

          <Card className="p-4 border-l-4 border-emerald-600">
            <div className="font-bold text-xs uppercase tracking-wider text-emerald-600 mb-1 font-mono">
              RULE-CORR-001 • Correction Window
            </div>
            <h4 className="text-sm font-bold text-slate-900">24-Hour Faculty Self-Correction</h4>
            <p className="mt-1 text-xs text-slate-600 leading-relaxed">
              Faculty can independently correct lecture attendance marks within 24 hours of session conduction. Older corrections require formal HOD review and approval.
            </p>
          </Card>

          <Card className="p-4 border-l-4 border-purple-600">
            <div className="font-bold text-xs uppercase tracking-wider text-purple-600 mb-1 font-mono">
              RULE-SYNC-001 • Offline Idempotency
            </div>
            <h4 className="text-sm font-bold text-slate-900">UUID Idempotency Protection</h4>
            <p className="mt-1 text-xs text-slate-600 leading-relaxed">
              Every offline attendance batch generated by the Progressive Web App carries a client UUID idempotency key to prevent double-marking during intermittent Wi-Fi re-connections.
            </p>
          </Card>

          <Card className="p-4 border-l-4 border-amber-600">
            <div className="font-bold text-xs uppercase tracking-wider text-amber-600 mb-1 font-mono">
              RULE-ATT-002 • Transfer Continuity
            </div>
            <h4 className="text-sm font-bold text-slate-900">Division Transfer Mark Continuity</h4>
            <p className="mt-1 text-xs text-slate-600 leading-relaxed">
              When a student transfers between divisions within an academic year, historical marks from prior division intervals are preserved via union queries for complete term calculation.
            </p>
          </Card>
        </div>
      )}

      {activeTab === 'ADVISERS' && (
        <div className="space-y-4">
          <Card className="p-4">
            <h3 className="text-sm font-bold text-slate-900 flex items-center gap-2 mb-3">
              <Users className="h-4 w-4 text-blue-600" />
              Assign Faculty Adviser (Class Coordinator)
            </h3>
            <div className="grid grid-cols-1 sm:grid-cols-4 gap-3 text-xs">
              <select
                aria-label="Faculty Member"
                value={advForm.faculty}
                onChange={(e) => setAdvForm((p) => ({ ...p, faculty: e.target.value }))}
                className="rounded-lg border border-slate-300 px-2.5 py-2"
              >
                <option value="">Select Faculty...</option>
                {facultyList.map((f: any) => (
                  <option key={f.id} value={f.id}>{f.full_name || f.email}</option>
                ))}
              </select>
              <select
                aria-label="Division"
                value={advForm.division}
                onChange={(e) => setAdvForm((p) => ({ ...p, division: e.target.value }))}
                className="rounded-lg border border-slate-300 px-2.5 py-2"
              >
                <option value="">Select Division...</option>
                {(config?.divisions || []).map((d: any) => (
                  <option key={d.id} value={d.id}>{d.display_name || d.name}</option>
                ))}
              </select>
              <select
                aria-label="Academic Year"
                value={advForm.academic_year}
                onChange={(e) => setAdvForm((p) => ({ ...p, academic_year: e.target.value }))}
                className="rounded-lg border border-slate-300 px-2.5 py-2"
              >
                <option value="">Select Academic Year...</option>
                {(config?.academic_years || []).map((ay: any) => (
                  <option key={ay.id} value={ay.id}>{ay.name}</option>
                ))}
              </select>
              <button
                type="button"
                onClick={async () => {
                  const year = config?.academic_years?.find((ay: any) => String(ay.id) === String(advForm.academic_year));
                  if (!advForm.faculty || !advForm.division || !year) return;
                  const res = await academicsApi.createFacultyAdviser({
                    faculty: Number(advForm.faculty),
                    division: Number(advForm.division),
                    effective_from: year.start_date,
                    effective_to: year.end_date,
                    is_active: true,
                  });
                  if (res.ok) {
                    setAdvForm({ faculty: '', division: '', academic_year: '' });
                    fetchR6Data();
                  } else {
                    setError(res.error?.message || 'Failed to assign faculty adviser.');
                  }
                }}
                className="inline-flex items-center justify-center gap-1 rounded-lg bg-blue-600 px-3 py-2 font-semibold text-white hover:bg-blue-700"
              >
                <Plus className="h-3.5 w-3.5" /> Assign Adviser
              </button>
            </div>
          </Card>

          <Card className="divide-y divide-slate-100">
            {advisers.length === 0 ? (
              <div className="p-6 text-center text-xs text-slate-500">No faculty advisers assigned yet.</div>
            ) : (
              advisers.map((a: any) => (
                <div key={a.id} className="p-4 flex items-center justify-between text-xs">
                  <div>
                    <div className="font-bold text-slate-900">{a.faculty_name || `Faculty #${a.faculty}`}</div>
                    <div className="text-slate-500">
                      Division: {a.division_name || a.division} • {a.effective_from} to {a.effective_to || 'present'}
                    </div>
                  </div>
                  <button
                    type="button"
                    aria-label="Remove Faculty Adviser"
                    onClick={async () => {
                      const res = await academicsApi.deleteFacultyAdviser(a.id);
                      if (!res.ok) setError(res.error?.message || 'Could not delete this entry.');
                      fetchR6Data();
                    }}
                    className="rounded-lg border border-red-200 bg-red-50 p-1.5 text-red-700 hover:bg-red-100"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              ))
            )}
          </Card>
        </div>
      )}

      {activeTab === 'SLOTS' && (
        <div className="space-y-4">
          <Card className="p-4">
            <h3 className="text-sm font-bold text-slate-900 flex items-center gap-2 mb-3">
              <Clock className="h-4 w-4 text-blue-600" />
              Configure Institutional Time Slots
            </h3>
            <div className="grid grid-cols-1 sm:grid-cols-5 gap-3 text-xs">
              <input
                type="text"
                placeholder="Label (e.g. Period 1)"
                value={slotForm.label}
                onChange={(e) => setSlotForm((p) => ({ ...p, label: e.target.value }))}
                className="rounded-lg border border-slate-300 px-2.5 py-2"
              />
              <input
                type="number"
                placeholder="Order"
                value={slotForm.slot_number}
                onChange={(e) => setSlotForm((p) => ({ ...p, slot_number: Number(e.target.value) }))}
                className="rounded-lg border border-slate-300 px-2.5 py-2"
              />
              <input
                type="time"
                aria-label="Start Time"
                value={slotForm.start_time}
                onChange={(e) => setSlotForm((p) => ({ ...p, start_time: e.target.value }))}
                className="rounded-lg border border-slate-300 px-2.5 py-2"
              />
              <input
                type="time"
                aria-label="End Time"
                value={slotForm.end_time}
                onChange={(e) => setSlotForm((p) => ({ ...p, end_time: e.target.value }))}
                className="rounded-lg border border-slate-300 px-2.5 py-2"
              />
              <button
                type="button"
                onClick={async () => {
                  if (!slotForm.label) return;
                  const res = await academicsApi.createTimeSlot({
                    label: slotForm.label,
                    slot_number: slotForm.slot_number,
                    start_time: `${slotForm.start_time}:00`,
                    end_time: `${slotForm.end_time}:00`,
                  });
                  if (res.ok) {
                    setSlotForm({ label: '', slot_number: slotForm.slot_number + 1, start_time: '09:15', end_time: '10:15' });
                    fetchR6Data();
                  } else {
                    setError(res.error?.message || 'Failed to create time slot.');
                  }
                }}
                className="inline-flex items-center justify-center gap-1 rounded-lg bg-blue-600 px-3 py-2 font-semibold text-white hover:bg-blue-700"
              >
                <Plus className="h-3.5 w-3.5" /> Add Time Slot
              </button>
            </div>
          </Card>

          <Card className="divide-y divide-slate-100">
            {timeSlots.length === 0 ? (
              <div className="p-6 text-center text-xs text-slate-500">No custom time slots configured.</div>
            ) : (
              timeSlots.map((ts: any) => (
                <div key={ts.id} className="p-4 flex items-center justify-between text-xs">
                  <div>
                    <div className="font-bold text-slate-900">#{ts.slot_number} · {ts.label}</div>
                    <div className="text-slate-500 font-mono">{ts.start_time} – {ts.end_time}</div>
                  </div>
                  <button
                    type="button"
                    aria-label="Delete Time Slot"
                    onClick={async () => {
                      const res = await academicsApi.deleteTimeSlot(ts.id);
                      if (!res.ok) setError(res.error?.message || 'Could not delete this entry.');
                      fetchR6Data();
                    }}
                    className="rounded-lg border border-red-200 bg-red-50 p-1.5 text-red-700 hover:bg-red-100"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              ))
            )}
          </Card>
        </div>
      )}

      {activeTab === 'CALENDAR' && (
        <div className="space-y-4">
          <Card className="p-4">
            <h3 className="text-sm font-bold text-slate-900 flex items-center gap-2 mb-3">
              <Calendar className="h-4 w-4 text-blue-600" />
              Add Academic Calendar Event / Holiday
            </h3>
            <div className="grid grid-cols-1 sm:grid-cols-5 gap-3 text-xs">
              <input
                type="text"
                placeholder="Event Title"
                value={calForm.title}
                onChange={(e) => setCalForm((p) => ({ ...p, title: e.target.value }))}
                className="rounded-lg border border-slate-300 px-2.5 py-2"
              />
              <select
                aria-label="Event Type"
                value={calForm.event_type}
                onChange={(e) => setCalForm((p) => ({ ...p, event_type: e.target.value }))}
                className="rounded-lg border border-slate-300 px-2.5 py-2"
              >
                <option value="HOLIDAY">Holiday</option>
                <option value="EXAM">Examination</option>
                <option value="EVENT">Institutional Event</option>
                <option value="TERM_BREAK">Term Break</option>
              </select>
              <input
                type="date"
                aria-label="Start Date"
                value={calForm.start_date}
                onChange={(e) => setCalForm((p) => ({ ...p, start_date: e.target.value }))}
                className="rounded-lg border border-slate-300 px-2.5 py-2"
              />
              <input
                type="date"
                aria-label="End Date"
                value={calForm.end_date}
                onChange={(e) => setCalForm((p) => ({ ...p, end_date: e.target.value }))}
                className="rounded-lg border border-slate-300 px-2.5 py-2"
              />
              <button
                type="button"
                onClick={async () => {
                  if (!calForm.title || !calForm.start_date || !calForm.end_date) return;
                  const res = await academicsApi.createCalendarEvent({
                    title: calForm.title,
                    event_type: calForm.event_type,
                    start_date: calForm.start_date,
                    end_date: calForm.end_date,
                  });
                  if (res.ok) {
                    setCalForm({ title: '', event_type: 'HOLIDAY', start_date: '', end_date: '' });
                    fetchR6Data();
                  } else {
                    setError(res.error?.message || 'Failed to add calendar event.');
                  }
                }}
                className="inline-flex items-center justify-center gap-1 rounded-lg bg-blue-600 px-3 py-2 font-semibold text-white hover:bg-blue-700"
              >
                <Plus className="h-3.5 w-3.5" /> Add Event
              </button>
            </div>
          </Card>

          <Card className="divide-y divide-slate-100">
            {calendarEvents.length === 0 ? (
              <div className="p-6 text-center text-xs text-slate-500">No calendar events scheduled.</div>
            ) : (
              calendarEvents.map((ev: any) => (
                <div key={ev.id} className="p-4 flex items-center justify-between text-xs">
                  <div>
                    <div className="font-bold text-slate-900">{ev.title} <span className="ml-1 rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-mono">{ev.event_type}</span></div>
                    <div className="text-slate-500">{ev.start_date} to {ev.end_date}</div>
                  </div>
                  <button
                    type="button"
                    aria-label="Delete Calendar Event"
                    onClick={async () => {
                      const res = await academicsApi.deleteCalendarEvent(ev.id);
                      if (!res.ok) setError(res.error?.message || 'Could not delete this entry.');
                      fetchR6Data();
                    }}
                    className="rounded-lg border border-red-200 bg-red-50 p-1.5 text-red-700 hover:bg-red-100"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              ))
            )}
          </Card>
        </div>
      )}
    </div>
  );
}
