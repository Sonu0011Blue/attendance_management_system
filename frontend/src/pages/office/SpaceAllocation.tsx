import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { ArrowLeft, RefreshCw } from 'lucide-react';
import { roomsApi, timetableApi } from '../../lib/api';
import { useDocumentTitle } from '../../lib/useDocumentTitle';
import { Button, Banner } from '../../components/ui';
import { cn } from '../../lib/format';

export default function SpaceAllocation() {
  useDocumentTitle('Space & Room Allocations');
  const navigate = useNavigate();

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [rooms, setRooms] = useState<any[]>([]);
  const [slots, setSlots] = useState<any[]>([]);
  const [selectedDay, setSelectedDay] = useState<number>(0); // 0=Monday

  const DAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

  const fetchData = async () => {
    setLoading(true);
    setError(null);
    try {
      const [roomsRes, slotsRes] = await Promise.all([
        roomsApi.getRooms(),
        timetableApi.getSlots(),
      ]);
      if (roomsRes.ok && roomsRes.data) {
        setRooms(roomsRes.data.results || []);
      }
      if (slotsRes.ok && slotsRes.data) {
        setSlots(slotsRes.data.results || []);
      }
    } catch (e: any) {
      setError(e.message || 'Failed to load space allocation data.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchData();
  }, []);

  const daySlots = slots.filter((s) => s.day_of_week === selectedDay);

  return (
    <div className="space-y-6 max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 pb-4 border-b border-slate-200">
        <div className="flex items-center gap-3">
          <Button variant="secondary" onClick={() => navigate('/office')} className="h-9 w-9 p-0 flex items-center justify-center">
            <ArrowLeft className="h-4 w-4" />
          </Button>
          <div>
            <h1 className="text-2xl font-bold text-slate-900 tracking-tight">Institutional Space Allocation &amp; Room Inspector</h1>
            <p className="text-sm text-slate-500 mt-0.5">Physical facility capacity and weekly timetable slot distribution</p>
          </div>
        </div>
        <Button variant="secondary" onClick={fetchData} className="flex items-center gap-2 text-xs">
          <RefreshCw className="h-3.5 w-3.5" />
          Refresh Spaces
        </Button>
      </div>

      {error && (
        <Banner tone="red">
          {error}
        </Banner>
      )}

      {/* Facilities Overview Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        {rooms.map((room) => {
          const roomSlots = slots.filter((s) => s.room === room.id || s.room_id === room.id);
          return (
            <div key={room.id} className="rounded-xl border border-slate-200 bg-white p-4 shadow-xs">
              <div className="flex items-center justify-between">
                <span className={cn(
                  "px-2 py-0.5 rounded text-[10px] font-bold",
                  room.room_type === 'LABORATORY' ? "bg-purple-100 text-purple-800" : "bg-blue-100 text-blue-800"
                )}>
                  {room.room_type}
                </span>
                <span className="text-xs text-slate-400 font-medium">Cap: {room.capacity}</span>
              </div>
              <h3 className="text-base font-bold text-slate-900 mt-2">{room.name}</h3>
              <p className="text-xs text-slate-500 mt-0.5">{room.building} · {room.floor}</p>
              <div className="mt-3 pt-2 border-t border-slate-100 flex items-center justify-between text-xs text-slate-600">
                <span>Weekly Utilization</span>
                <span className="font-semibold text-slate-800">{roomSlots.length} slots assigned</span>
              </div>
            </div>
          );
        })}
      </div>

      {/* Weekly Schedule by Day */}
      <div className="rounded-xl border border-slate-200 bg-white shadow-xs overflow-hidden">
        <div className="p-4 border-b border-slate-100 bg-slate-50/60 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <div>
            <h2 className="text-base font-bold text-slate-900">Room Timetable Slots</h2>
            <p className="text-xs text-slate-500 mt-0.5">Inspect physical space collisions and allocations across the week</p>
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
          {loading ? (
            <div className="flex min-h-[30vh] items-center justify-center">
              <div className="h-6 w-6 animate-spin rounded-full border-2 border-blue-600 border-t-transparent" />
            </div>
          ) : daySlots.length === 0 ? (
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
                        {slot.batch && <span className="ml-1.5 px-1.5 py-0.5 rounded bg-slate-100 font-mono text-[10px]">{slot.batch}</span>}
                      </td>
                      <td className="px-4 py-3 text-xs text-slate-700">
                        {slot.faculty_name}
                      </td>
                      <td className="px-4 py-3 text-center">
                        <span className={cn(
                          "px-2 py-0.5 rounded text-[10px] font-bold",
                          slot.session_type === 'LAB' ? "bg-purple-100 text-purple-800" : "bg-blue-100 text-blue-800"
                        )}>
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
    </div>
  );
}
