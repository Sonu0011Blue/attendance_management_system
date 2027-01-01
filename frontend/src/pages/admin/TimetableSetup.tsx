import { useEffect, useMemo, useState } from 'react';
import { CalendarPlus, MapPin } from 'lucide-react';
import type { Day, SlotType } from '../../types';
import { DAYS, DEFAULT_PERIODS } from '../../lib/constants';
import { subjectName, useApp } from '../../store/AppStore';
import { span } from '../../lib/schedule';
import { Page } from '../../components/Shell';
import { Banner, Button, Card, Field, Input, PageHeader, Select, Textarea } from '../../components/ui';
import { WeekGrid } from '../../components/WeekGrid';
import { useToast } from '../../components/Toast';
import { cn, toIsoDate } from '../../lib/format';
import { useDocumentTitle } from '../../lib/useDocumentTitle';
import { academicsApi, facultyApi, orThrow, roomsApi, timetableApi } from '../../lib/api';

interface Division { id: number; name: string; semester: number; semester_info?: string }
interface Subject { id: number; code: string; name: string; semester: number; subject_type: string }
interface Room { id: number; name: string }
interface Teacher { id: number; full_name: string }
interface Year { id: number; name: string; is_current: boolean; end_date: string }

const message = (err: unknown, fallback: string) => (err instanceof Error && err.message) || fallback;

export default function TimetableSetup() {
  useDocumentTitle('Timetable Setup');
  const { slots, refreshSlots, refreshSessions, periods } = useApp();
  const toast = useToast();
  const PERIODS = periods.length > 0 ? periods : DEFAULT_PERIODS;

  const [divisions, setDivisions] = useState<Division[]>([]);
  const [subjects, setSubjects] = useState<Subject[]>([]);
  const [rooms, setRooms] = useState<Room[]>([]);
  const [teachers, setTeachers] = useState<Teacher[]>([]);
  const [year, setYear] = useState<Year | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');

  const [divisionId, setDivisionId] = useState<number | null>(null);
  const [subjectId, setSubjectId] = useState<number | null>(null);
  const [teacherId, setTeacherId] = useState<number | null>(null);
  const [roomId, setRoomId] = useState<number | null>(null);
  const [day, setDay] = useState<Day>(0);
  const [start, setStart] = useState(PERIODS[0].start);
  const [end, setEnd] = useState(PERIODS[0].end);
  const [type, setType] = useState<SlotType>('theory');
  const [batch, setBatch] = useState('');

  const [saving, setSaving] = useState(false);
  const [problem, setProblem] = useState('');
  const [override, setOverride] = useState('');
  const [lastAdded, setLastAdded] = useState('');

  const today = toIsoDate(new Date());
  const [from, setFrom] = useState(today);
  const [to, setTo] = useState('');
  const [generating, setGenerating] = useState(false);
  const [generated, setGenerated] = useState<{ tone: 'green' | 'red'; text: string } | null>(null);

  useEffect(() => {
    (async () => {
      try {
        const [divs, subs, years, rms, faculty, hods] = await Promise.all([
          orThrow(academicsApi.getDivisions()),
          orThrow(academicsApi.getSubjects()),
          orThrow(academicsApi.getAcademicYears()),
          orThrow(roomsApi.getRooms()),
          orThrow(facultyApi.getFaculty()),
          orThrow(facultyApi.getFaculty({ role: 'HOD' })),
        ]);
        setDivisions(divs.results);
        setSubjects(subs.results);
        setRooms(rms.results);
        setTeachers([...faculty.results, ...hods.results].sort((a, b) => a.full_name.localeCompare(b.full_name)));
        const current = (years.results as Year[]).find((y) => y.is_current) ?? null;
        setYear(current);
        setTo(current?.end_date ?? '');
        setDivisionId(divs.results[0]?.id ?? null);
      } catch (err) {
        setLoadError(message(err, 'The classes, subjects and teachers could not be loaded.'));
      } finally {
        setLoading(false);
      }
    })();
  }, []);

  const division = divisions.find((d) => d.id === divisionId);
  const classSubjects = useMemo(() => subjects.filter((s) => s.semester === division?.semester), [subjects, division]);

  const chooseTime = (startAt: string, slotType: SlotType) => {
    const i = PERIODS.findIndex((p) => p.start === startAt);
    setStart(startAt);
    if (i >= 0) setEnd((slotType === 'lab' ? PERIODS[i + 1] ?? PERIODS[i] : PERIODS[i]).end);
  };
  const chooseType = (slotType: SlotType) => {
    setType(slotType);
    if (slotType === 'theory') setBatch('');
    chooseTime(start, slotType);
  };
  const chooseSubject = (id: number | null) => {
    setSubjectId(id);
    const kind = subjects.find((s) => s.id === id)?.subject_type;
    if (kind === 'LAB') chooseType('lab');
    if (kind === 'THEORY') chooseType('theory');
  };

  const missing = !year ? 'No academic year is marked as current. Set one in Academic Configuration.'
    : !divisionId || !subjectId || !teacherId || !roomId ? 'Choose a class, subject, teacher and room.' : '';

  const save = async (reason?: string) => {
    if (missing) return setProblem(missing);
    setSaving(true);
    setProblem('');
    try {
      const saved = await orThrow(timetableApi.createSlot({
        academic_year: year!.id, division: divisionId!, subject: subjectId!, faculty: teacherId!, room: roomId!,
        day_of_week: day, start_time: `${start}:00`, end_time: `${end}:00`,
        session_type: type === 'lab' ? 'LAB' : 'THEORY', batch: batch.trim().toUpperCase(),
        ...(reason ? { override_conflicts: true, override_reason: reason } : {}),
      }));
      setLastAdded(String(saved.id));
      setOverride('');
      await refreshSlots();
      toast(reason ? 'Slot saved despite the clash. The reason is in the audit log.' : 'Slot saved.');
    } catch (err) {
      setProblem(message(err, 'The slot was not saved.'));
    } finally {
      setSaving(false);
    }
  };

  const generate = async () => {
    setGenerating(true);
    setGenerated(null);
    try {
      const res = await orThrow(timetableApi.generateSessions({ start_date: from, end_date: to }));
      setGenerated({
        tone: 'green',
        text: `${res.created} lectures created, ${res.existing} already existed, ${res.holidays} holidays skipped`
          + (res.clashes ? `, ${res.clashes} skipped because the teacher or room was busy.` : '.'),
      });
      await refreshSessions();
    } catch (err) {
      setGenerated({ tone: 'red', text: message(err, 'No lectures were created.') });
    } finally {
      setGenerating(false);
    }
  };

  const items = slots.filter((s) => s.divisionId === divisionId).map((s) => ({
    key: s.id, day: s.day, period: s.period, span: span(s.type),
    node: (
      <div className={cn(
        'h-full rounded-xl border p-2.5 text-xs leading-snug shadow-xs',
        s.type === 'lab' ? 'border-secondary/30 bg-surface-container-low' : 'border-outline-variant bg-surface-container-lowest',
        s.id === lastAdded && 'ring-2 ring-secondary border-secondary',
      )}>
        <div className="truncate font-bold text-on-surface">{subjectName(s.subject)}</div>
        <div className="truncate text-[11px] text-on-surface-variant">{s.facultyName}</div>
        <div className="mt-1 flex items-center gap-1 text-[11px] text-on-surface-variant">
          <MapPin className="h-3 w-3" aria-hidden="true" />
          {s.room}{s.batch && ` · ${s.batch}`}
        </div>
        <div className="text-[11px] text-on-surface-variant">{s.startTime}–{s.endTime}</div>
      </div>
    ),
  }));

  const options = (list: Array<{ id: number; label: string }>, empty: string) => (
    <>
      <option value="">{list.length ? 'Choose…' : empty}</option>
      {list.map((o) => <option key={o.id} value={o.id}>{o.label}</option>)}
    </>
  );
  const toId = (value: string) => (value ? Number(value) : null);

  return (
    <Page>
      <PageHeader
        title="Timetable Setup"
        subtitle={`Weekly timetable${year ? ` for ${year.name}` : ''}. Each new slot is checked against the teacher, room and class.`}
      />
      {loadError && <Banner tone="red" className="mb-4">{loadError}</Banner>}

      <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_340px]">
        <div className="min-w-0 space-y-4">
          <Field label="Class" className="max-w-md">
            {(id) => (
              <Select id={id} value={divisionId ?? ''} disabled={loading}
                onChange={(e) => { setDivisionId(toId(e.target.value)); setSubjectId(null); setProblem(''); }}>
                {options(divisions.map((d) => ({ id: d.id, label: `${d.name} · ${d.semester_info ?? ''}` })), loading ? 'Loading…' : 'No classes yet')}
              </Select>
            )}
          </Field>
          <WeekGrid items={items} compactTimes minWidth={840} />
          {!loading && divisionId && items.length === 0 && (
            <p className="text-sm text-on-surface-variant">This class has no weekly slots yet. Add them here, or import a timetable file.</p>
          )}
        </div>

        <div className="space-y-6">
          <Card className="space-y-4 p-5">
            <h2 className="text-base font-bold text-on-surface">Add weekly slot</h2>
            <Field label="Subject" required>
              {(id) => (
                <Select id={id} value={subjectId ?? ''} onChange={(e) => chooseSubject(toId(e.target.value))}>
                  {options(classSubjects.map((s) => ({ id: s.id, label: `${s.code} · ${s.name}` })), 'No subjects in this semester')}
                </Select>
              )}
            </Field>
            <Field label="Teacher" required>
              {(id) => (
                <Select id={id} value={teacherId ?? ''} onChange={(e) => setTeacherId(toId(e.target.value))}>
                  {options(teachers.map((t) => ({ id: t.id, label: t.full_name })), 'No teachers yet')}
                </Select>
              )}
            </Field>
            <Field label="Room" required>
              {(id) => (
                <Select id={id} value={roomId ?? ''} onChange={(e) => setRoomId(toId(e.target.value))}>
                  {options(rooms.map((r) => ({ id: r.id, label: r.name })), 'No rooms yet')}
                </Select>
              )}
            </Field>
            <div className="grid grid-cols-2 gap-3">
              <Field label="Day">
                {(id) => (
                  <Select id={id} value={day} onChange={(e) => setDay(Number(e.target.value) as Day)}>
                    {DAYS.map((d) => <option key={d.day} value={d.day}>{d.long}</option>)}
                  </Select>
                )}
              </Field>
              <Field label="Type">
                {(id) => (
                  <Select id={id} value={type} onChange={(e) => chooseType(e.target.value as SlotType)}>
                    <option value="theory">Theory</option>
                    <option value="lab">Practical</option>
                  </Select>
                )}
              </Field>
              <Field label="Starts">
                {(id) => <Input id={id} type="time" list={`${id}-periods`} value={start} onChange={(e) => chooseTime(e.target.value, type)} />}
              </Field>
              <Field label="Ends">
                {(id) => <Input id={id} type="time" value={end} onChange={(e) => setEnd(e.target.value)} />}
              </Field>
            </div>
            {type === 'lab' && (
              <Field label="Batch" hint="Leave empty if the whole class attends.">
                {(id) => <Input id={id} value={batch} maxLength={20} placeholder="A1" onChange={(e) => setBatch(e.target.value)} />}
              </Field>
            )}

            {problem && (
              <div className="space-y-3">
                <Banner tone="red"><strong>Not saved.</strong> {problem}</Banner>
                {!missing && (
                  <>
                    <Field label="Save anyway: reason" hint="Recorded in the audit log.">
                      {(id) => <Textarea id={id} value={override} onChange={(e) => setOverride(e.target.value)} placeholder="Approved joint lecture" />}
                    </Field>
                    <Button variant="danger" block disabled={saving || override.trim().length < 5} onClick={() => save(override.trim())}>
                      Save despite clash
                    </Button>
                  </>
                )}
              </div>
            )}
            <Button variant="primary" size="lg" block disabled={saving || loading} onClick={() => save()}>
              {saving ? 'Saving…' : 'Check and save'}
            </Button>
          </Card>

          <Card className="space-y-4 p-5">
            <h2 className="text-base font-bold text-on-surface">Create lectures</h2>
            <p className="text-sm text-on-surface-variant">
              Teachers mark attendance on dated lectures. Create them from the weekly timetable of all classes. Holidays in the calendar are
              skipped, and running this again adds only what is missing.
            </p>
            <div className="grid grid-cols-2 gap-3">
              <Field label="From">{(id) => <Input id={id} type="date" value={from} onChange={(e) => setFrom(e.target.value)} />}</Field>
              <Field label="Last teaching day">{(id) => <Input id={id} type="date" value={to} onChange={(e) => setTo(e.target.value)} />}</Field>
            </div>
            {generated && <Banner tone={generated.tone}>{generated.text}</Banner>}
            <Button block disabled={generating || !from || !to || !year} onClick={generate}>
              <CalendarPlus className="h-4 w-4" aria-hidden="true" />
              {generating ? 'Creating…' : 'Create lectures'}
            </Button>
          </Card>
        </div>
      </div>
    </Page>
  );
}
