import { useState, useEffect } from 'react';
import { AlertCircle, CheckCircle2, MapPin } from 'lucide-react';
import type { ClassKey, Day, Slot, SlotType } from '../../types';
import { CLASSES, CLASS_KEYS, COLLEGE, DAYS, FACULTY_IDS, LAB_START_PERIODS, PEOPLE, PERIODS, ROOMS, SUBJECTS } from '../../data/catalog';
import { subjectName, useApp } from '../../store/AppStore';
import { findClashes, span, type Clash } from '../../lib/schedule';
import { Page } from '../../components/Shell';
import { Banner, Button, Card, Field, PageHeader, Select, Textarea } from '../../components/ui';
import { WeekGrid } from '../../components/WeekGrid';
import { useToast } from '../../components/Toast';
import { cn } from '../../lib/format';
import { useDocumentTitle } from '../../lib/useDocumentTitle';
import { academicsApi, roomsApi, facultyApi, timetableApi } from '../../lib/api';

const isLabSubject = (code: string) => /Lab$/.test(SUBJECTS[code]?.name ?? '');

export default function TimetableSetup() {
  useDocumentTitle('Timetable Setup');
  const { slots, addSlot, refreshSlots } = useApp();
  const toast = useToast();
  const [viewing, setViewing] = useState<ClassKey>('TY-A');
  const [draft, setDraft] = useState<Omit<Slot, 'id'>>({
    subject: 'CS603', facultyId: 'f-patil', classKey: 'TY-A', room: 'Room 206', day: 1, period: 0, type: 'theory',
  });
  const [clashes, setClashes] = useState<Clash[] | null>(null);
  const [override, setOverride] = useState('');
  const [overrideError, setOverrideError] = useState('');
  const [serverError, setServerError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [lastAdded, setLastAdded] = useState<string | null>(null);

  // --- Backend-driven entity state for real slot creation (GAP-2 / GAP-11) ---
  const [backendDivisions, setBackendDivisions] = useState<Array<{id: number; name: string; code: string}>>([]);
  const [backendSubjects, setBackendSubjects] = useState<Array<{id: number; code: string; name: string}>>([]);
  const [backendRooms, setBackendRooms] = useState<Array<{id: number; name: string; room_number: string}>>([]);
  const [backendFaculty, setBackendFaculty] = useState<Array<{id: number; full_name: string; email: string}>>([]);
  const [currentAcademicYear, setCurrentAcademicYear] = useState<number | null>(null);
  const [loadingBackendData, setLoadingBackendData] = useState(false);

  // Selected backend entity IDs for the slot creation form
  const [slotDivisionId, setSlotDivisionId] = useState<number | null>(null);
  const [slotSubjectId, setSlotSubjectId] = useState<number | null>(null);
  const [slotRoomId, setSlotRoomId] = useState<number | null>(null);
  const [slotFacultyId, setSlotFacultyId] = useState<number | null>(null);

  // Fetch all backend entities required for real slot creation on mount
  useEffect(() => {
    setLoadingBackendData(true);
    Promise.all([
      academicsApi.getDivisions().catch(() => ({ data: null, ok: false })),
      academicsApi.getSubjects().catch(() => ({ data: null, ok: false })),
      academicsApi.getAcademicYears().catch(() => ({ data: null, ok: false })),
      roomsApi.getRooms().catch(() => ({ data: null, ok: false })),
      facultyApi.getFaculty().catch(() => ({ data: null, ok: false })),
    ]).then(([divRes, subRes, yearRes, roomRes, facRes]) => {
      const divData = divRes as { data: any; ok: boolean };
      const subData = subRes as { data: any; ok: boolean };
      const yearData = yearRes as { data: any; ok: boolean };
      const roomData = roomRes as { data: any; ok: boolean };
      const facData = facRes as { data: any; ok: boolean };

      if (divData.ok && divData.data) {
        const divs = (divData.data as any).results || [];
        setBackendDivisions(divs);
        if (divs.length > 0) setSlotDivisionId(divs[0].id);
      }
      if (subData.ok && subData.data) {
        const subs = (subData.data as any).results || [];
        setBackendSubjects(subs);
        if (subs.length > 0) setSlotSubjectId(subs[0].id);
      }
      if (yearData.ok && yearData.data) {
        const years = (yearData.data as any).results || [];
        const current = years.find((y: any) => y.is_current) || years[0];
        if (current) setCurrentAcademicYear(current.id);
      }
      if (roomData.ok && roomData.data) {
        const rms = (roomData.data as any).results || [];
        setBackendRooms(rms);
        if (rms.length > 0) setSlotRoomId(rms[0].id);
      }
      if (facData.ok && facData.data) {
        const facs = (facData.data as any).results || [];
        setBackendFaculty(facs);
        if (facs.length > 0) setSlotFacultyId(facs[0].id);
      }
    }).finally(() => setLoadingBackendData(false));
  }, []);

  const set = (patch: Partial<Omit<Slot, 'id'>>) => { setDraft((d) => ({ ...d, ...patch })); setClashes(null); setServerError(null); };
  const year = CLASSES[draft.classKey].year;
  const subjects = Object.values(SUBJECTS).filter((s) => s.classYear === year);
  const startOptions = draft.type === 'lab' ? LAB_START_PERIODS : PERIODS.map((_, i) => i);

  // Direct backend slot creation using real entity IDs (bypasses addSlot's hardcoded placeholders)
  const handleCreateSlot = async (overrideReason?: string) => {
    if (!slotDivisionId || !slotSubjectId || !slotRoomId || !slotFacultyId || !currentAcademicYear) {
      // Fallback: use legacy addSlot when backend entities aren't loaded (offline/no data)
      return addSlot(draft, overrideReason);
    }
    const periodInfo = PERIODS[draft.period];
    const startTime = `${periodInfo.start}:00`;
    const endTime = draft.type === 'lab' ? `${PERIODS[draft.period + 1]?.end || '17:00'}:00` : `${periodInfo.end}:00`;
    const res = await timetableApi.createSlot({
      academic_year: currentAcademicYear,
      division: slotDivisionId,
      subject: slotSubjectId,
      faculty: slotFacultyId,
      room: slotRoomId,
      day_of_week: draft.day,
      start_time: startTime,
      end_time: endTime,
      session_type: draft.type === 'lab' ? 'LAB' : 'THEORY',
      override_reason: overrideReason || '',
    });
    if (res.ok && res.data && (res.data as any).id) {
      const serverId = String((res.data as any).id);
      refreshSlots?.();
      return serverId;
    } else if (!res.ok && res.error) {
      throw new Error(res.error.message || 'Timetable slot rejected by server.');
    }
    // Fallback: persist locally if server gave no ID
    return addSlot(draft, overrideReason);
  };

  const classSlots = slots.filter((s) => s.classKey === viewing);
  const items = classSlots.map((s) => ({
    key: s.id, day: s.day, period: s.period, span: span(s.type),
    node: (
      <div className={cn(
        'h-full rounded-lg border p-2.5 text-xs leading-snug transition-all shadow-xs',
        s.type === 'lab' ? 'border-info-border bg-info-fill' : 'border-line-strong bg-white',
        s.id === lastAdded && 'ring-2 ring-accent border-accent',
      )}>
        <div className="text-xs font-bold text-ink-900 truncate">{subjectName(s.subject).replace(/ Lab$/, '')}</div>
        <div className="text-[11px] text-ink-600 font-medium truncate">{PEOPLE[s.facultyId]?.name || s.facultyId}</div>
        <div className="text-[10px] text-ink-500 flex items-center gap-1 mt-0.5">
          <MapPin className="h-3 w-3 text-ink-400" />
          <span>{s.room}{s.batch && ` · ${s.batch}`}</span>
        </div>
      </div>
    ),
  }));

  const check = () => {
    setServerError(null);
    const found = findClashes(slots, draft);
    if (found.length === 0) save();
    else setClashes(found);
  };

  const save = async (reason?: string) => {
    setSaving(true);
    setServerError(null);
    try {
      // Use handleCreateSlot which passes real backend IDs when available,
      // falling back to addSlot (legacy catalog IDs) when backend data is unavailable.
      const id = await handleCreateSlot(reason);
      setLastAdded(id);
      setViewing(draft.classKey);
      setClashes(null);
      setOverride('');
      toast(reason ? 'Slot saved with statutory override. Logged to audit.' : 'Slot saved successfully. Zero clashes detected.');
    } catch (err: any) {
      setServerError(err?.message || 'Server rejected slot assignment.');
    } finally {
      setSaving(false);
    }
  };

  const saveOverride = () => {
    if (override.trim().length < 5) {
      setOverrideError('A minimum 5-character reason is required for administrative overrides.');
      return;
    }
    save(override.trim());
  };

  return (
    <Page>
      <PageHeader
        title="Timetable Administration"
        subtitle={`Schedule recurring weekly periods for ${COLLEGE.term}. Every assignment is validated against faculty, classroom space, and division schedules to prevent collisions (RULE-TIME-001).`}
        actions={
          <div className="flex items-center gap-2">
            <span className="text-xs font-bold text-ink-500 uppercase tracking-wider">Class Filter:</span>
            <Select
              value={viewing}
              onChange={(e) => setViewing(e.target.value as ClassKey)}
              className="w-48 text-xs font-bold"
            >
              {CLASS_KEYS.map((k) => (
                <option key={k} value={k}>{CLASSES[k].label}</option>
              ))}
            </Select>
          </div>
        }
      />

      <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_340px]">
        {/* Main Interactive Grid */}
        <div className="overflow-x-auto">
          <WeekGrid items={items} compactTimes minWidth={840} />
        </div>

        {/* Slot Scheduler Configuration Card */}
        <Card className="h-fit p-5 shadow-xs">
          <div className="border-b border-line pb-3 mb-4">
            <h2 className="text-base font-bold text-ink-900">Add Recurring Slot</h2>
            <p className="text-xs text-ink-500 mt-0.5">Recurring weekly institutional schedule</p>
          </div>

          <div className="space-y-4">
            {/* Backend Entity Assignment — real DB IDs for slot creation (GAP-2 / GAP-11) */}
            {(backendDivisions.length > 0 || backendSubjects.length > 0 || backendRooms.length > 0 || backendFaculty.length > 0) && (
              <div className="rounded-lg border border-accent/30 bg-accent-soft/20 p-3 space-y-3">
                <p className="text-[11px] font-bold text-accent uppercase tracking-wider">
                  {loadingBackendData ? 'Loading backend entities…' : 'Backend Entity Assignment'}
                </p>

                <div className="grid grid-cols-2 gap-3">
                  {backendDivisions.length > 0 && (
                    <Field label="Division (DB)">
                      {(id) => (
                        <Select
                          id={id}
                          value={slotDivisionId ?? ''}
                          onChange={(e) => setSlotDivisionId(Number(e.target.value) || null)}
                        >
                          {backendDivisions.map((d) => (
                            <option key={d.id} value={d.id}>{d.code} — {d.name}</option>
                          ))}
                        </Select>
                      )}
                    </Field>
                  )}

                  {backendSubjects.length > 0 && (
                    <Field label="Subject (DB)">
                      {(id) => (
                        <Select
                          id={id}
                          value={slotSubjectId ?? ''}
                          onChange={(e) => setSlotSubjectId(Number(e.target.value) || null)}
                        >
                          {backendSubjects.map((s) => (
                            <option key={s.id} value={s.id}>{s.code} · {s.name}</option>
                          ))}
                        </Select>
                      )}
                    </Field>
                  )}

                  {backendFaculty.length > 0 && (
                    <Field label="Faculty (DB)">
                      {(id) => (
                        <Select
                          id={id}
                          value={slotFacultyId ?? ''}
                          onChange={(e) => setSlotFacultyId(Number(e.target.value) || null)}
                        >
                          {backendFaculty.map((f) => (
                            <option key={f.id} value={f.id}>{f.full_name}</option>
                          ))}
                        </Select>
                      )}
                    </Field>
                  )}

                  {backendRooms.length > 0 && (
                    <Field label="Room (DB)">
                      {(id) => (
                        <Select
                          id={id}
                          value={slotRoomId ?? ''}
                          onChange={(e) => setSlotRoomId(Number(e.target.value) || null)}
                        >
                          {backendRooms.map((r) => (
                            <option key={r.id} value={r.id}>{r.room_number} — {r.name}</option>
                          ))}
                        </Select>
                      )}
                    </Field>
                  )}
                </div>
                <p className="text-[10px] text-ink-500 leading-normal">
                  These backend IDs are submitted to the server. The catalog fields below control visual display and clash detection only.
                </p>
              </div>
            )}

            <Field label="Course / Subject" required>
              {(id) => (
                <Select
                  id={id}
                  value={draft.subject}
                  onChange={(e) => {
                    const lab = isLabSubject(e.target.value);
                    set({
                      subject: e.target.value,
                      type: lab ? 'lab' : 'theory',
                      ...(lab
                        ? { period: LAB_START_PERIODS.includes(draft.period) ? draft.period : 0, batch: `${CLASSES[draft.classKey].div}1` }
                        : { batch: undefined }),
                    });
                  }}
                >
                  {subjects.map((s) => (
                    <option key={s.code} value={s.code}>{s.code} · {s.name}</option>
                  ))}
                </Select>
              )}
            </Field>

            <Field label="Faculty Member" required>
              {(id) => (
                <Select id={id} value={draft.facultyId} onChange={(e) => set({ facultyId: e.target.value })}>
                  {FACULTY_IDS.map((f) => (
                    <option key={f} value={f}>{PEOPLE[f]?.name || f}</option>
                  ))}
                </Select>
              )}
            </Field>

            <div className="grid grid-cols-2 gap-3">
              <Field label="Target Class">
                {(id) => (
                  <Select
                    id={id}
                    value={draft.classKey}
                    onChange={(e) => {
                      const k = e.target.value as ClassKey;
                      const sameYear = CLASSES[k].year === year;
                      set({
                        classKey: k,
                        subject: sameYear ? draft.subject : Object.values(SUBJECTS).find((s) => s.classYear === CLASSES[k].year)!.code,
                        batch: draft.type === 'lab' ? `${CLASSES[k].div}1` : undefined,
                      });
                    }}
                  >
                    {CLASS_KEYS.map((k) => (
                      <option key={k} value={k}>{CLASSES[k].label}</option>
                    ))}
                  </Select>
                )}
              </Field>

              <Field label="Assigned Room">
                {(id) => (
                  <Select id={id} value={draft.room} onChange={(e) => set({ room: e.target.value })}>
                    {ROOMS.map((r) => (
                      <option key={r} value={r}>{r}</option>
                    ))}
                  </Select>
                )}
              </Field>

              <Field label="Weekday">
                {(id) => (
                  <Select id={id} value={draft.day} onChange={(e) => set({ day: Number(e.target.value) as Day })}>
                    {DAYS.map((d) => (
                      <option key={d.day} value={d.day}>{d.long}</option>
                    ))}
                  </Select>
                )}
              </Field>

              <Field label="Start Period">
                {(id) => (
                  <Select id={id} value={draft.period} onChange={(e) => set({ period: Number(e.target.value) })}>
                    {startOptions.map((p) => (
                      <option key={p} value={p}>{PERIODS[p].start} (P{p + 1})</option>
                    ))}
                  </Select>
                )}
              </Field>
            </div>

            <div>
              <span className="mb-1.5 block text-xs font-bold uppercase tracking-wider text-ink-500">Slot Type</span>
              <div className="grid grid-cols-2 gap-2">
                {(['theory', 'lab'] as SlotType[]).map((t) => (
                  <button
                    key={t}
                    type="button"
                    onClick={() => set({
                      type: t,
                      period: t === 'lab' && !LAB_START_PERIODS.includes(draft.period) ? draft.period - 1 : draft.period,
                      batch: t === 'lab' ? `${CLASSES[draft.classKey].div}1` : undefined,
                    })}
                    className={cn(
                      'h-10 rounded-lg border text-xs font-bold transition-all shadow-xs',
                      draft.type === t
                        ? 'border-accent bg-accent-soft text-accent ring-1 ring-accent'
                        : 'border-line bg-white text-ink-700 hover:bg-surface',
                    )}
                  >
                    {t === 'theory' ? 'Theory (1 Hour)' : 'Lab Practical (2 Hours)'}
                  </button>
                ))}
              </div>
            </div>

            {draft.type === 'lab' && (
              <Field label="Laboratory Batch">
                {(id) => (
                  <Select id={id} value={draft.batch} onChange={(e) => set({ batch: e.target.value })}>
                    {[1, 2].map((n) => (
                      <option key={n} value={`${CLASSES[draft.classKey].div}${n}`}>
                        Batch {CLASSES[draft.classKey].div}{n}
                      </option>
                    ))}
                  </Select>
                )}
              </Field>
            )}

            {serverError && (
              <Banner tone="red" icon={<AlertCircle className="h-4 w-4" />}>
                <div className="font-bold">Failed to allocate slot</div>
                <div className="mt-0.5 text-xs">{serverError}</div>
              </Banner>
            )}

            {clashes && clashes.length > 0 ? (
              <div className="space-y-3 rounded-xl bg-bad-fill/30 p-3.5 border border-bad-border">
                <Banner tone="red" icon={<AlertCircle className="h-4 w-4" />}>
                  <div className="font-bold">{clashes.length} collision{clashes.length > 1 ? 's' : ''} detected</div>
                  <ul className="mt-1 space-y-1 text-xs">
                    {clashes.map((c, i) => (
                      <li key={i}>
                        <strong className="capitalize">{c.kind}:</strong>{' '}
                        {c.kind === 'faculty' ? PEOPLE[c.slot.facultyId]?.name || c.slot.facultyId : c.kind === 'room' ? c.slot.room : CLASSES[c.slot.classKey]?.label || c.slot.classKey} already assigned to {c.slot.subject} ({DAYS[c.slot.day]?.short} {PERIODS[c.slot.period]?.start})
                      </li>
                    ))}
                  </ul>
                </Banner>
                <Field label="Administrative Override Justification" required error={overrideError}>
                  {(id) => (
                    <Textarea
                      id={id}
                      value={override}
                      invalid={!!overrideError}
                      onChange={(e) => { setOverride(e.target.value); setOverrideError(''); }}
                      placeholder="e.g. Approved joint lecture arrangement with HoD permission"
                    />
                  )}
                </Field>
                <div className="grid grid-cols-2 gap-2">
                  <Button onClick={() => setClashes(null)} disabled={saving} variant="secondary">
                    Change Slot
                  </Button>
                  <Button variant="danger" onClick={saveOverride} disabled={saving} className="font-bold">
                    {saving ? 'Overriding…' : 'Save with Override'}
                  </Button>
                </div>
              </div>
            ) : (
              <Button variant="primary" size="lg" block onClick={check} disabled={saving} className="font-bold shadow-sm">
                <CheckCircle2 className="h-4 w-4" />
                {saving ? 'Validating collision safety…' : 'Check Clash & Save Slot'}
              </Button>
            )}

            <p className="text-[11px] text-ink-500 leading-normal">
              Statutory Invariant: Future timetable modifications do not alter historical attendance logs.
            </p>
          </div>
        </Card>
      </div>
    </Page>
  );
}
