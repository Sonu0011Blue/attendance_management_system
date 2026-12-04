import { useState, useEffect } from 'react';
import type { ClassKey, Day, Slot, SlotType } from '../../types';
import { DEFAULT_INSTITUTION as COLLEGE, DAYS, LAB_START_PERIODS, DEFAULT_PERIODS as PERIODS, formatClassLabel } from '../../lib/constants';
import { subjectName, useApp } from '../../store/AppStore';
import { findClashes, span, type Clash } from '../../lib/schedule';
import { Page } from '../../components/Shell';
import { Banner, Button, Card, Field, Select, Textarea } from '../../components/ui';
import { WeekGrid } from '../../components/WeekGrid';
import { useToast } from '../../components/Toast';
import { cn } from '../../lib/format';
import { useDocumentTitle } from '../../lib/useDocumentTitle';
import { academicsApi, roomsApi, facultyApi, timetableApi } from '../../lib/api';

const isLabSubject = (code: string) => /Lab$/i.test(subjectName(code));

export default function TimetableSetup() {
  useDocumentTitle('Timetable Setup');
  const { slots, addSlot, refreshSlots, classesMap, subjectsMap, roomsList } = useApp();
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

  // Backend-driven entity state for real slot creation (GAP-2 / GAP-11)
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
  const subjects = Object.values(subjectsMap || {});
  const startOptions = draft.type === 'lab' ? LAB_START_PERIODS : PERIODS.map((_, i) => i);

  const handleCreateSlot = async (overrideReason?: string) => {
    if (!slotDivisionId || !slotSubjectId || !slotRoomId || !slotFacultyId || !currentAcademicYear) {
      return addSlot(draft, overrideReason);
    }
    const periodInfo = PERIODS[draft.period];
    const startTime = `${periodInfo?.start || '09:30'}:00`;
    const endTime = draft.type === 'lab' ? `${PERIODS[draft.period + 1]?.end || '17:00'}:00` : `${periodInfo?.end || '10:30'}:00`;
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
    return addSlot(draft, overrideReason);
  };

  const classSlots = slots.filter((s) => s.classKey === viewing);
  const items = classSlots.map((s) => ({
    key: s.id, day: s.day, period: s.period, span: span(s.type),
    node: (
      <div className={cn(
        'h-full rounded-xl border p-2.5 text-xs leading-snug transition-all shadow-xs',
        s.type === 'lab'
          ? 'border-secondary/30 bg-surface-container-low'
          : 'border-outline-variant bg-surface-container-lowest',
        s.id === lastAdded && 'ring-2 ring-secondary border-secondary',
      )}>
        <div className="text-xs font-bold text-on-surface truncate">{subjectName(s.subject).replace(/ Lab$/, '')}</div>
        <div className="text-[11px] text-on-surface-variant font-medium truncate">{s.facultyId}</div>
        <div className="text-[10px] text-on-surface-variant flex items-center gap-1 mt-1">
          <span className="material-symbols-outlined text-[13px] text-outline">location_on</span>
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
      {/* Top Workspace Context Banner (Stitch admin_master_timetable_management) */}
      <div className="relative overflow-hidden rounded-2xl bg-surface-container-low p-6 shadow-sm border border-outline-variant mb-6">
        <div className="absolute -right-16 -top-16 w-80 h-80 rounded-full bg-secondary/5 blur-3xl pointer-events-none" />
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 relative z-10">
          <div className="flex flex-col gap-1.5">
            <div className="flex items-center gap-2 flex-wrap">
              <span className="px-2.5 py-0.5 rounded-full bg-primary-container text-on-primary font-label-sm text-label-sm uppercase tracking-wider font-bold">
                Central Scheduling Engine
              </span>
              <span className="font-label-sm text-label-sm text-outline font-medium tracking-wide">
                COLLISION GUARD ACTIVE (RULE-TIME-001)
              </span>
            </div>
            <h1 className="font-headline-lg text-headline-lg text-on-surface font-bold tracking-tight">
              Timetable Setup · Master Allocation &amp; Space Schedules
            </h1>
            <p className="font-body-sm text-body-sm text-on-surface-variant max-w-3xl">
              Schedule recurring weekly periods for {COLLEGE.term}. Every assignment is validated against faculty, classroom space, and division schedules to prevent collisions.
            </p>
          </div>

          <div className="flex items-center gap-3 self-start lg:self-center shrink-0">
            <span className="text-xs font-bold text-on-surface-variant uppercase tracking-wider">Class Filter:</span>
            <Select
              value={viewing}
              onChange={(e) => setViewing(e.target.value as ClassKey)}
              className="w-48 text-xs font-bold"
            >
              {(Object.keys(classesMap || {}).length > 0 ? Object.keys(classesMap || {}) : ['SY-A', 'SY-B', 'TY-A', 'TY-B', 'BT-A', 'BT-B']).map((k) => (
                <option key={k} value={k}>{formatClassLabel(k, classesMap)}</option>
              ))}
            </Select>
          </div>
        </div>
      </div>

      <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_340px]">
        {/* Main Interactive Grid */}
        <div className="overflow-x-auto">
          <WeekGrid items={items} compactTimes minWidth={840} />
        </div>

        {/* Slot Scheduler Configuration Card */}
        <Card className="h-fit p-5 shadow-sm border border-outline-variant">
          <div className="border-b border-outline-variant pb-3 mb-4">
            <h2 className="text-base font-bold text-on-surface">Add Recurring Slot</h2>
            <p className="text-xs text-on-surface-variant mt-0.5">Recurring weekly institutional schedule</p>
          </div>

          <div className="space-y-4">
            {/* Backend Entity Assignment — real DB IDs for slot creation (GAP-2 / GAP-11) */}
            {(backendDivisions.length > 0 || backendSubjects.length > 0 || backendRooms.length > 0 || backendFaculty.length > 0) && (
              <div className="rounded-xl border border-secondary/30 bg-secondary-container/10 p-3 space-y-3">
                <p className="text-[11px] font-bold text-secondary uppercase tracking-wider">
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
                <p className="text-[10px] text-on-surface-variant leading-normal">
                  These backend IDs are submitted to the server. The catalog fields below control visual display and clash detection.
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
                        ? { period: LAB_START_PERIODS.includes(draft.period) ? draft.period : 0, batch: `${String(draft.classKey).split('-')[1] || 'A'}1` }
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
                  {backendFaculty.map((f: any) => (
                    <option key={f.id} value={String(f.id)}>{f.full_name || f.email || `Faculty ${f.id}`}</option>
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
                      set({
                        classKey: k,
                        batch: draft.type === 'lab' ? `${String(k).split('-')[1] || 'A'}1` : undefined,
                      });
                    }}
                  >
                    {(Object.keys(classesMap || {}).length > 0 ? Object.keys(classesMap || {}) : ['SY-A', 'SY-B', 'TY-A', 'TY-B', 'BT-A', 'BT-B']).map((k) => (
                      <option key={k} value={k}>{formatClassLabel(k, classesMap)}</option>
                    ))}
                  </Select>
                )}
              </Field>

              <Field label="Assigned Room">
                {(id) => (
                  <Select id={id} value={draft.room} onChange={(e) => set({ room: e.target.value })}>
                    {(roomsList || []).map((r) => (
                      <option key={r.name} value={r.name}>{r.name}</option>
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
                      <option key={p} value={p}>{PERIODS[p]?.start} (P{p + 1})</option>
                    ))}
                  </Select>
                )}
              </Field>
            </div>

            <div>
              <span className="mb-1.5 block text-xs font-bold uppercase tracking-wider text-on-surface-variant">Slot Type</span>
              <div className="grid grid-cols-2 gap-2">
                {(['theory', 'lab'] as SlotType[]).map((t) => (
                  <button
                    key={t}
                    type="button"
                    onClick={() => set({
                      type: t,
                      period: t === 'lab' && !LAB_START_PERIODS.includes(draft.period) ? draft.period - 1 : draft.period,
                      batch: t === 'lab' ? `${String(draft.classKey).split('-')[1] || 'A'}1` : undefined,
                    })}
                    className={cn(
                      'h-10 rounded-xl border text-xs font-bold transition-all shadow-xs',
                      draft.type === t
                        ? 'border-secondary bg-secondary-container text-on-secondary-container ring-1 ring-secondary'
                        : 'border-outline-variant bg-surface-container-lowest text-on-surface hover:bg-surface-container',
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
                      <option key={n} value={`${String(draft.classKey).split('-')[1] || 'A'}${n}`}>
                        Batch {String(draft.classKey).split('-')[1] || 'A'}{n}
                      </option>
                    ))}
                  </Select>
                )}
              </Field>
            )}

            {serverError && (
              <Banner tone="red">
                <div className="font-bold">Failed to allocate slot</div>
                <div className="mt-0.5 text-xs">{serverError}</div>
              </Banner>
            )}

            {clashes && clashes.length > 0 ? (
              <div className="space-y-3 rounded-xl bg-error-container p-3.5 border border-error">
                <Banner tone="red">
                  <div className="font-bold">{clashes.length} collision{clashes.length > 1 ? 's' : ''} detected</div>
                  <ul className="mt-1 space-y-1 text-xs">
                    {clashes.map((c, i) => (
                      <li key={i}>
                        <strong className="capitalize">{c.kind}:</strong>{' '}
                        {c.kind === 'faculty' ? c.slot.facultyId : c.kind === 'room' ? c.slot.room : formatClassLabel(c.slot.classKey, classesMap)} already assigned to {c.slot.subject} ({DAYS[c.slot.day]?.short} {PERIODS[c.slot.period]?.start})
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
              <Button variant="primary" size="lg" block onClick={check} disabled={saving} className="font-bold shadow-sm flex items-center justify-center gap-2">
                <span className="material-symbols-outlined text-[18px]">verified</span>
                <span>{saving ? 'Validating collision safety…' : 'Check Clash & Save Slot'}</span>
              </Button>
            )}

            <p className="text-[11px] text-on-surface-variant leading-normal">
              Statutory Invariant: Future timetable modifications do not alter historical attendance logs.
            </p>
          </div>
        </Card>
      </div>
    </Page>
  );
}
