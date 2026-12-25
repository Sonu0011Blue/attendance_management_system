import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import type {
  AuditEntry, AuditRole, ClassKey, Correction, LectureSession, Mark, MarkMode, Role, Slot, Student, StudentStatus,
} from '../types';
import { DEFAULT_INSTITUTION, DEFAULT_PERIODS, DEFAULT_THRESHOLD, NOW, TODAY, type ClassMeta, type PeriodDef } from '../lib/constants';
import { SEED_STUDENTS, computeStats, type StudentStat } from '../data/students';
import { SEED_SLOTS } from '../data/timetable';
import { EXTERNAL_SESSIONS, SEED_AUDIT, SEED_CORRECTIONS, seedSessions } from '../data/sessions';
import { fmtDayMonth, hoursBetween, sessionStart } from '../lib/format';
import {
  authApi, correctionsApi, orThrow, timetableApi, attendanceApi, studentsApi,
  academicsApi, roomsApi, institutionsApi, getCurrentUser, setStoredUser,
} from '../lib/api';
import {
  savePendingOperation,
  getAllPendingOperations,
  generateOperationId,
  withSyncLock,
  type PendingAttendanceOperation,
} from '../lib/offlineStorage';
import { useAuthSlice, AUDIT_ROLE, normalizeRole } from './slices/authSlice';
import { executeSyncOperation } from './slices/syncSlice';

/**
 * Robust Client Store with Durable IndexedDB Persistence & Live DRF Sync.
 * Ensures attendance marks survive tab closures, page reloads, and network drops.
 */

// Gating of mock data: In production and standard development, the app connects to the live backend.
// Seed fixtures are only permitted in automated unit test environments (vitest) or when explicitly enabled via configuration.
const IS_TEST = typeof process !== 'undefined' && (process.env?.NODE_ENV === 'test' || import.meta.env?.MODE === 'test');
export const ALLOW_DEMO_SEED = Boolean(
  IS_TEST ||
  import.meta.env.VITE_ENABLE_DEMO_FIXTURES === 'true' ||
  (typeof window !== 'undefined' && localStorage.getItem('ams.enable_fixtures') === 'true')
);

/** Today's date (prototype clock) with the real time of day, for new audit stamps. */
function stamp(): string {
  const d = new Date();
  const p = (n: number) => String(n).padStart(2, '0');
  return `${TODAY}T${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`;
}

let liveSubjectsMap: Record<string, string> = ALLOW_DEMO_SEED
  ? {
      CS301: 'Data Structures',
      CS302: 'Discrete Mathematics',
      CS303: 'Computer Organisation',
      CS601: 'Machine Learning',
      CS602: 'Compiler Design',
      CS603: 'Computer Networks',
      CS604: 'Software Engineering',
      CS651: 'Machine Learning Lab',
      CS652: 'Compiler Design Lab',
      CS653: 'Computer Networks Lab',
      CS701: 'Cloud Computing',
      CS702: 'Information Security',
      CS703: 'Big Data Analytics',
    }
  : {};
let liveClassesMap: Record<string, ClassMeta> = {};
let livePeriods: PeriodDef[] = DEFAULT_PERIODS;

export const sessionLabel = (s: Pick<LectureSession, 'subject' | 'classKey' | 'date' | 'period'> & { batch?: string }) =>
  `${s.subject} · ${liveClassesMap[s.classKey]?.label || s.classKey}${s.batch ? ` · ${s.batch}` : ''} · ${fmtDayMonth(s.date)} ${(livePeriods[s.period] || DEFAULT_PERIODS[s.period] || { start: '09:15' }).start}`;

export function markCounts(session: LectureSession, roster: Student[]) {
  let present = 0, absent = 0, unmarked = 0;
  roster.forEach((st) => {
    const m = session.marks[st.prn] ?? 'unmarked';
    if (m === 'present') present++;
    else if (m === 'absent') absent++;
    else unmarked++;
  });
  return { present, absent, unmarked, total: roster.length };
}

export interface CorrectionInput { sessionId: string; prn: string; to: Mark; reason: string }

export interface AppValue {
  role: Role | null;
  signIn: (role: Role) => void;
  signOut: (options?: { discardUnsynced?: boolean }) => Promise<{ serverRevoked: boolean; error?: string }>;
  students: Student[];
  stats: Record<string, StudentStat>;
  slots: Slot[];
  sessions: LectureSession[];
  externalSessions: typeof EXTERNAL_SESSIONS;
  corrections: Correction[];
  audit: AuditEntry[];
  isLoading: boolean;
  loadError: string | null;
  refreshSessions: () => Promise<void>;
  loadSessionRoster: (sessionId: string | number) => Promise<Student[]>;
  saveDraft: (id: string, data: { marks: Record<string, Mark>; mode: MarkMode; topic?: string }) => Promise<void>;
  submitSession: (id: string, data: { marks: Record<string, Mark>; mode: MarkMode; topic?: string }) => Promise<'finalized' | 'queued'>;
  cancelSession: (id: string, reason: string) => Promise<void>;
  syncPending: (forceRetryAll?: boolean) => Promise<number>;
  requestCorrection: (input: CorrectionInput) => Correction;
  decideCorrection: (id: string, approve: boolean, note: string) => void;
  setStudentStatus: (prn: string, status: StudentStatus, reason: string) => Promise<void>;
  importStudents: (rows: Student[], fileName: string, fileObj?: File) => Promise<{ added: number; skipped: number }>;
  addSlot: (slot: Omit<Slot, 'id'>, overrideReason?: string) => Promise<string>;
  refreshStudents?: () => Promise<void>;
  refreshSlots?: () => Promise<void>;
  hasUnsavedMarks: boolean;
  setHasUnsavedMarks: (v: boolean) => void;
  log: (action: string, entity: string, old: string, next: string) => void;
  institution?: typeof DEFAULT_INSTITUTION & { threshold?: number };
  threshold?: number;
  periods?: PeriodDef[];
  classesMap?: Record<string, ClassMeta>;
  subjectsMap?: Record<string, { code: string; name: string; type?: string }>;
  roomsList?: Array<{ id: number; name: string; room_type?: string; capacity?: number }>;
}

const Ctx = createContext<AppValue | null>(null);

function toStudentStatus(s?: string): StudentStatus {
  if (!s) return 'Active';
  const u = s.toUpperCase();
  if (u === 'INACTIVE') return 'Inactive';
  if (u === 'ARCHIVED') return 'Archived';
  return 'Active';
}

function toClassKey(name?: string): ClassKey {
  if (!name) return 'TY-A';
  const upper = name.toUpperCase();
  if (upper.includes('AIDS') || upper.includes('DIV-AIDS')) return upper.includes('B') ? 'AIDS-B' : 'AIDS-A';
  if (upper.includes('DIV-FE') || upper.includes('FE-ENG') || upper.includes('FE-1') || upper.includes('FY')) return upper.includes('2') ? 'FE-2' : 'FE-1';
  if (upper.includes('TY')) return upper.includes('B') ? 'TY-B' : 'TY-A';
  if (upper.includes('SY')) return upper.includes('B') ? 'SY-B' : 'SY-A';
  if (upper.includes('BT')) return upper.includes('B') ? 'BT-B' : 'BT-A';
  return upper.includes('B') ? 'TY-B' : 'TY-A';
}

export function AppProvider({ children }: { children: ReactNode }) {
  const { role, signIn, signOut } = useAuthSlice(ALLOW_DEMO_SEED);
  const [students, setStudents] = useState<Student[]>(ALLOW_DEMO_SEED ? SEED_STUDENTS : []);
  const [slots, setSlots] = useState<Slot[]>(ALLOW_DEMO_SEED ? SEED_SLOTS : []);
  const [sessions, setSessions] = useState<LectureSession[]>(() =>
    ALLOW_DEMO_SEED ? seedSessions(SEED_STUDENTS) : []
  );
  const [corrections, setCorrections] = useState<Correction[]>(ALLOW_DEMO_SEED ? SEED_CORRECTIONS : []);
  const [audit, setAudit] = useState<AuditEntry[]>(ALLOW_DEMO_SEED ? SEED_AUDIT : []);
  const [isLoading, setIsLoading] = useState<boolean>(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [hasUnsavedMarks, setHasUnsavedMarks] = useState<boolean>(false);
  const [institution, setInstitution] = useState<typeof DEFAULT_INSTITUTION & { threshold?: number }>({
    ...DEFAULT_INSTITUTION,
    threshold: DEFAULT_THRESHOLD,
  });
  const [threshold, setThreshold] = useState<number>(DEFAULT_THRESHOLD);
  const [periods, setPeriods] = useState<PeriodDef[]>(DEFAULT_PERIODS);
  const [classesMap, setClassesMap] = useState<Record<string, ClassMeta>>({});
  const [subjectsMap, setSubjectsMap] = useState<Record<string, { code: string; name: string; type?: string }>>({});
  const [roomsList, setRoomsList] = useState<Array<{ id: number; name: string; room_type?: string; capacity?: number }>>([]);

  useEffect(() => {
    if (IS_TEST) return;
    let active = true;
    const loadMetadata = async () => {
      try {
        const instRes = await institutionsApi.getPublicConfig();
        if (active && instRes.ok && instRes.data) {
          const d = instRes.data;
          const th = Number(d.statutory_attendance_threshold ?? DEFAULT_THRESHOLD);
          setThreshold(Number.isFinite(th) ? th : DEFAULT_THRESHOLD);
          setInstitution((prev) => ({
            ...prev,
            name: d.name || prev.name,
            short: d.short_name || prev.short,
            emailDomain: (d as any).domain || prev.emailDomain,
            threshold: Number.isFinite(th) ? th : DEFAULT_THRESHOLD,
          }));
        }
      } catch { /* fallback to defaults */ }
      if (!getCurrentUser()) return;
      try {
        const [subjRes, divRes, slotRes, roomRes] = await Promise.all([
          academicsApi.getSubjects().catch(() => null),
          academicsApi.getDivisions().catch(() => null),
          academicsApi.getTimeSlots().catch(() => null),
          roomsApi.getRooms().catch(() => null),
        ]);
        if (!active) return;
        if (subjRes?.ok && subjRes.data?.results) {
          const map: Record<string, { code: string; name: string; type?: string }> = {};
          const nameMap: Record<string, string> = {};
          subjRes.data.results.forEach((s: any) => {
            if (s.code) {
              map[s.code] = { code: s.code, name: s.name || s.code, type: s.subject_type };
              nameMap[s.code] = s.name || s.code;
            }
          });
          liveSubjectsMap = nameMap;
          setSubjectsMap(map);
        }
        if (divRes?.ok && divRes.data?.results) {
          const cmap: Record<string, ClassMeta> = {};
          divRes.data.results.forEach((d: any) => {
            const key = toClassKey(d.name);
            cmap[key] = {
              key,
              year: (key.split('-')[0] as any) || 'TY',
              div: d.name || key,
              label: d.display_name || d.name || key,
              short: d.name || key,
              sem: String(d.semester_number || ''),
              semLabel: d.semester_name || '',
              prnYear: '',
            };
          });
          liveClassesMap = cmap;
          setClassesMap(cmap);
        }
        if (slotRes?.ok && slotRes.data?.results && slotRes.data.results.length > 0) {
          const mappedPeriods: PeriodDef[] = slotRes.data.results.map((ts: any) => ({
            start: String(ts.start_time || '').slice(0, 5),
            end: String(ts.end_time || '').slice(0, 5),
            label: ts.label || ts.name,
          }));
          livePeriods = mappedPeriods;
          setPeriods(mappedPeriods);
        }
        if (roomRes?.ok && roomRes.data?.results) {
          setRoomsList(roomRes.data.results);
        }
      } catch { /* fallback to defaults */ }
    };
    loadMetadata();
    return () => { active = false; };
  }, [role]);

  const stats = useMemo(() => computeStats(students), [students]);

  const currentUser = getCurrentUser();
  const actor = currentUser?.full_name || currentUser?.email || (role ? String(role) : 'unknown');
  const actorRole: AuditRole = (role && AUDIT_ROLE[role]) || 'Faculty';

  const log = useCallback(
    (action: string, entity: string, old: string, next: string) =>
      setAudit((prev) => [{ id: `aud-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`, at: stamp(), actor, role: actorRole, action, entity, old, next }, ...prev]),
    [actor, actorRole],
  );

  const patchSession = (id: string, patch: (s: LectureSession) => LectureSession) =>
    setSessions((prev) => prev.map((s) => (s.id === id ? patch(s) : s)));

  const refreshSessions = useCallback(async () => {
    setIsLoading(true);
    setLoadError(null);
    try {
      const res = await timetableApi.getSessions();
      if (res.ok && res.data?.results) {
        const liveSessions: LectureSession[] = res.data.results.map((item) => {
          const startHour = parseInt(item.start_time.split(':')[0], 10);
          let period = 0;
          if (startHour === 9) period = 0;
          else if (startHour === 10) period = 1;
          else if (startHour === 11) period = 2;
          else if (startHour === 12) period = 3;
          else if (startHour === 14) period = 4;
          else if (startHour === 15) period = 5;

          const rawState = (item.session_state || 'DRAFT').toUpperCase();
          const recordState = (
            rawState === 'FINALIZED' ? 'finalized' :
            rawState === 'REVIEWED' ? 'reviewed' :
            rawState === 'INCOMPLETE_RECORDS' ? 'incomplete' :
            'draft'
          ) as any;

          return {
            id: String(item.id),
            date: item.session_date,
            period,
            type: item.session_type === 'LAB' ? 'lab' : 'theory',
            subject: item.subject_code,
            facultyId: item.faculty ? `f-${item.faculty}` : 'f-patil',
            classKey: toClassKey(item.division_name),
            batch: item.batch,
            room: item.room_name,
            status: item.status.toLowerCase() as any,
            record: recordState,
            mode: 'mode1',
            marks: {},
            topic: item.topic_log?.structured_topic || '',
            departmentId: item.department_id,
            departmentCode: item.department_code,
            departmentName: item.department_name,
            programName: item.program_name,
            programCode: item.program_code,
            academicYearLevel: item.academic_year_level,
            academicYearName: item.academic_year_name,
            semesterNumber: item.semester_number,
            academicTerm: item.academic_term,
            divisionName: item.division_name,
            assignmentId: item.assignment,
            divisionId: item.division,
            subjectId: item.subject,
            roomId: item.room,
            startTime: item.start_time?.slice(0, 5),
            endTime: item.end_time?.slice(0, 5),
          };
        });

        setSessions((prev) => {
          if (prev.length === 0) return liveSessions;
          const merged = [...liveSessions];
          for (const local of prev) {
            const idx = merged.findIndex((m) => m.id === local.id);
            if (idx >= 0) {
              if (local.pendingSync || Object.keys(local.marks).length > 0) {
                merged[idx] = { ...merged[idx], ...local };
              }
            } else if (!ALLOW_DEMO_SEED) {
              if (local.pendingSync) merged.push(local);
            } else {
              merged.push(local);
            }
          }
          return merged;
        });
      }
    } catch (err: any) {
      setLoadError(err?.message || 'Failed to refresh timetable sessions.');
    } finally {
      setIsLoading(false);
    }
  }, []);

  const loadSessionRoster = useCallback(async (sessionId: string | number): Promise<Student[]> => {
    try {
      const res = await attendanceApi.getSessionRoster(sessionId);
      if (res.ok && res.data) {
        const { session: serverSession, roster } = res.data;
        const targetClassKey = toClassKey(serverSession.division_name);
        const mappedStudents: Student[] = roster.map((r) => {
          const prnVal = r.prn || `STU${r.student_id}`;
          return {
            id: r.student_id,
            prn: prnVal,
            name: r.full_name,
            classKey: targetClassKey,
            email: `${prnVal.toLowerCase()}@${institution.emailDomain}`,
            batch: r.batch || `${targetClassKey.split('-')[1] || 'A'}1`,
            rollNumber: r.roll_number,
            classroomDisplay: r.classroom_display,
            last4Prn: r.last_4_prn,
            status: 'Active',
            roll: Number(r.roll_number) || undefined,
          };
        });

        setStudents((prev) => {
          const map = new Map<string, Student>();
          prev.forEach((s) => map.set(s.prn, s));
          mappedStudents.forEach((s) => map.set(s.prn, s));
          return Array.from(map.values());
        });

        const policy = (serverSession as any).default_attendance_policy || 'PRESENT';
        const initialMarks: Record<string, Mark> = {};
        roster.forEach((r) => {
          const prn = r.prn || `STU${r.student_id}`;
          if (r.is_recorded) {
            initialMarks[prn] = r.status === 'PRESENT' ? 'present' : 'absent';
          } else {
            // Institutional policy: Present by default, Absent by default, or Unmarked
            if (policy === 'ABSENT' || serverSession.mode === 'MODE_2_ALL_ABSENT') {
              initialMarks[prn] = 'absent';
            } else if (policy === 'UNMARKED') {
              initialMarks[prn] = 'unmarked';
            } else {
              initialMarks[prn] = 'present';
            }
          }
        });

        setSessions((prev) => {
          const sid = String(sessionId);
          const existing = prev.find((s) => s.id === sid);
          if (existing) {
            const hasExistingLocalMarks = existing.marks && Object.keys(existing.marks).length > 0;
            const mergedMarks = hasExistingLocalMarks
              ? { ...initialMarks, ...existing.marks }
              : initialMarks;

            return prev.map((s) =>
              s.id === sid
                ? {
                    ...s,
                    marks: mergedMarks,
                    mode: serverSession.mode === 'MODE_2_ALL_ABSENT' ? 'mode2' : 'mode1',
                    topic: serverSession.topic?.structured_topic || s.topic,
                    record: (serverSession.state === 'FINALIZED' ? 'finalized' : serverSession.state === 'REVIEWED' ? 'reviewed' : serverSession.state === 'INCOMPLETE_RECORDS' ? 'incomplete' : 'draft') as any,
                  }
                : s
            );
          } else {
            const startHour = parseInt(serverSession.start_time.split(':')[0], 10);
            let period = 0;
            if (startHour === 9) period = 0;
            else if (startHour === 10) period = 1;
            else if (startHour === 11) period = 2;
            else if (startHour === 12) period = 3;
            else if (startHour === 14) period = 4;
            else if (startHour === 15) period = 5;

            const rawServerState = (serverSession.state || 'DRAFT').toUpperCase();
            const serverRecordState = (
              rawServerState === 'FINALIZED' ? 'finalized' :
              rawServerState === 'INCOMPLETE_RECORDS' ? 'incomplete' :
              'draft'
            ) as any;

            const newSes: LectureSession = {
              id: sid,
              date: serverSession.session_date,
              period,
              type: serverSession.session_type === 'LAB' ? 'lab' : 'theory',
              subject: serverSession.subject_code,
              facultyId: 'f-patil',
              classKey: targetClassKey,
              room: serverSession.room_name,
              status: serverSession.status.toLowerCase() as any,
              record: serverRecordState,
              mode: serverSession.mode === 'MODE_2_ALL_ABSENT' ? 'mode2' : 'mode1',
              marks: initialMarks,
              topic: serverSession.topic?.structured_topic || '',
            };
            return [...prev, newSes];
          }
        });

        return mappedStudents;
      }
      return [];
    } catch (err: any) {
      console.warn('Could not load session roster:', err);
      throw err;
    }
  }, []);

  const refreshStudents = useCallback(async () => {
    try {
      const res = await studentsApi.getAllStudents();
      if (res.ok && res.data?.results && res.data.results.length > 0) {
        const liveStudents: Student[] = res.data.results.map((st) => ({
          id: st.id,
          prn: (st as any).prn || `STU${st.id}`,
          name: st.full_name,
          rollNumber: st.roll_number,
          classroomDisplay: st.classroom_display,
          classKey: toClassKey(st.division_name),
          email: `${((st as any).prn || `stu${st.id}`).toLowerCase()}@${institution.emailDomain}`,
          status: toStudentStatus(st.status),
          batch: (st as any).batch || 'A1',
        }));
        setStudents(liveStudents);
      }
    } catch {
      // Fallback to existing state
    }
  }, []);

  const refreshSlots = useCallback(async () => {
    try {
      const res = await timetableApi.getSlots();
      if (res.ok && res.data?.results && res.data.results.length > 0) {
        const liveSlots: Slot[] = res.data.results.map((item: any) => {
          const startHour = parseInt((item.start_time || '09:00').split(':')[0], 10);
          let period = 0;
          if (startHour === 9) period = 0;
          else if (startHour === 10) period = 1;
          else if (startHour === 11) period = 2;
          else if (startHour === 12) period = 3;
          else if (startHour === 14) period = 4;
          else if (startHour === 15) period = 5;

          return {
            id: String(item.id),
            subject: item.subject_code || 'CS301',
            facultyId: item.faculty ? `f-${item.faculty}` : 'f-patil',
            classKey: toClassKey(item.division_name),
            room: item.room_name || 'Room 206',
            day: Number(item.day_of_week ?? 0) as any,
            period,
            type: item.session_type === 'LAB' ? 'lab' : 'theory',
            batch: item.batch,
            departmentId: item.department_id,
            departmentCode: item.department_code,
            departmentName: item.department_name,
            programName: item.program_name,
            programCode: item.program_code,
            academicYearLevel: item.academic_year_level,
            academicYearName: item.academic_year_name,
            semesterNumber: item.semester_number,
            academicTerm: item.academic_term,
            divisionName: item.division_name,
            assignmentId: item.assignment,
            divisionId: item.division,
            subjectId: item.subject,
            roomId: item.room,
            startTime: item.start_time?.slice(0, 5),
            endTime: item.end_time?.slice(0, 5),
          };
        });
        setSlots(liveSlots);
      }
    } catch {
      // Fallback
    }
  }, []);

  useEffect(() => {
    if (role) {
      refreshSessions().catch(() => {});
      refreshSlots().catch(() => {});
      if (role === 'admin' || role === 'hod') {
        refreshStudents().catch(() => {});
      }
    }
  }, [role, refreshSessions, refreshStudents, refreshSlots]);

  // Verify stored session with backend on startup (SEC: prevent stale localStorage role)
  useEffect(() => {
    const storedUser = getCurrentUser();
    if (!storedUser || !role) return;
    authApi.getCurrentUser().then((res) => {
      if (res.ok && res.data) {
        setStoredUser(res.data);
        const serverRole = normalizeRole(res.data.role);
        if (serverRole && serverRole !== role) {
          signIn(serverRole);
        }
      } else if (res.error?.code === 'HTTP_401' || res.error?.code === 'HTTP_403') {
        signOut().catch(() => {});
      }
    }).catch(() => {});
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // On mount: Restore pending operations from IndexedDB so offline work survives page reloads
  useEffect(() => {
    const currentUser = getCurrentUser();
    getAllPendingOperations(currentUser?.email)
      .then((pendingOps) => {
        if (!pendingOps || pendingOps.length === 0) return;
        setSessions((prev) =>
          prev.map((s) => {
            const op = pendingOps.find((o) => o.sessionId === s.id);
            if (!op) return s;
            return {
              ...s,
              marks: { ...s.marks, ...op.marksSnapshot },
              mode: op.mode === 'MODE_2_ALL_ABSENT' ? 'mode2' : 'mode1',
              topic: op.structured_topic,
              status: 'conducted',
              record: op.unmarkedCount > 0 ? 'incomplete' : 'reviewed',
              pendingSync: op.status !== 'synced',
              operationId: op.operationId,
              syncStatus: op.status,
              syncError: op.lastErrorMessage,
              conflictDetails: op.conflictDetails,
            };
          })
        );
      })
      .catch((err) => {
        console.warn('Could not restore offline queue from IndexedDB:', err);
      });
  }, []);

  // PUT /api/v1/attendance/sessions/{id}/draft/
  const saveDraft: AppValue['saveDraft'] = async (id, { marks, mode, topic }) => {
    const offline = typeof navigator !== 'undefined' && !navigator.onLine;
    const at = stamp();
    const s = sessions.find((x) => x.id === id);
    const opId = s?.operationId || generateOperationId();

    const currentUser = getCurrentUser();
    const op: PendingAttendanceOperation = {
      operationId: opId,
      sessionId: id,
      userEmail: currentUser?.email,
      userId: currentUser?.id,
      classKey: s ? s.classKey : '',
      batch: s?.batch,
      subject: s ? s.subject : '',
      mode: mode === 'mode2' ? 'MODE_2_ALL_ABSENT' : 'MODE_1_ALL_PRESENT',
      records: Object.entries(marks)
        .filter(([_, m]) => m === 'present' || m === 'absent')
        .map(([prn, m]) => {
          const st = students.find((x) => x.prn === prn);
          if (!st || typeof st.id !== 'number' || st.id <= 0) {
            throw new Error(`Authoritative student ID missing for student PRN ${prn}. Draft save rejected to protect data integrity.`);
          }
          return {
            student_id: st.id,
            status: (m === 'present' ? 'PRESENT' : 'ABSENT') as 'PRESENT' | 'ABSENT',
          };
        }),
      structured_topic: topic || '',
      finalize: false,
      unmarkedCount: Object.values(marks).filter((m) => m === 'unmarked').length,
      marksSnapshot: marks,
      status: 'pending',
      createdAt: at,
      retryCount: 0,
    };
    try {
      await savePendingOperation(op);
    } catch (err) {
      console.warn('Could not persist draft to IndexedDB:', err);
      throw new Error('Local database storage failed. Draft could not be saved to offline storage.');
    }

    patchSession(id, (x) => ({ ...x, operationId: opId, marks, mode, topic, record: 'draft', draftSavedAt: at, pendingSync: offline }));
    if (s) log(offline ? 'Draft saved (offline)' : 'Draft saved', sessionLabel(s), '—', `Draft · ${Object.values(marks).filter((m) => m !== 'unmarked').length} marked`);
  };

  // Sync a single pending operation against the DRF backend via syncSlice
  const syncSingleOperation = (op: PendingAttendanceOperation): Promise<boolean> =>
    executeSyncOperation(op, patchSession, stamp);

  // POST /api/v1/attendance/sessions/{id}/submit/
  // Guarantees durable IndexedDB persistence before presenting "Saved offline"
  const submitSession: AppValue['submitSession'] = async (id, { marks, mode, topic }) => {
    const offline = typeof navigator !== 'undefined' && !navigator.onLine;
    const s = sessions.find((x) => x.id === id)!;
    // Prefer the server-authoritative roster for this session; fall back to the local list when offline.
    const serverRoster = !offline && /^\d+$/.test(id)
      ? await loadSessionRoster(id).catch(() => null)
      : null;
    const roster = serverRoster ?? students.filter((st) => st.classKey === s.classKey && st.status === 'Active' && (!s.batch || st.batch === s.batch));
    if (roster.length === 0) {
      throw new Error('The student roster for this lecture is not available on this device. Attendance was NOT submitted. Reconnect and try again.');
    }
    const unmarked = roster.filter((st) => (marks[st.prn] ?? 'unmarked') === 'unmarked').length;
    if (unmarked > 0) {
      throw new Error(`Cannot finalize attendance: ${unmarked} student(s) remain unmarked. Mark each student Present or Absent before final submission.`);
    }
    const record = 'reviewed';

    const serverRecords = roster
      .filter((st) => marks[st.prn] === 'present' || marks[st.prn] === 'absent')
      .map((st) => {
        if (!st.id || typeof st.id !== 'number' || st.id <= 0) {
          throw new Error(`Authoritative student ID missing or invalid for student ${st.name} (${st.prn}). Submission aborted to prevent data corruption.`);
        }
        return {
          student_id: st.id,
          status: (marks[st.prn] === 'present' ? 'PRESENT' : 'ABSENT') as 'PRESENT' | 'ABSENT',
        };
      });

    // Stable UUID: reuse existing operationId if already assigned, or generate fresh RFC4122 UUID
    const opId = s.operationId || generateOperationId();

    const currentUser = getCurrentUser();
    const op: PendingAttendanceOperation = {
      operationId: opId,
      sessionId: id,
      userEmail: currentUser?.email,
      userId: currentUser?.id,
      classKey: s.classKey,
      batch: s.batch,
      subject: s.subject,
      mode: mode === 'mode2' ? 'MODE_2_ALL_ABSENT' : 'MODE_1_ALL_PRESENT',
      records: serverRecords,
      structured_topic: topic || '',
      finalize: unmarked === 0,
      unmarkedCount: unmarked,
      marksSnapshot: marks,
      status: 'pending',
      createdAt: stamp(),
      retryCount: 0,
    };

    // 1. Mandatory Durable Persistence in IndexedDB
    try {
      await savePendingOperation(op);
    } catch (dbErr) {
      console.error('Fatal: Could not persist attendance into IndexedDB:', dbErr);
      throw new Error('Local database storage failed. Attendance was NOT saved. Please check browser storage permissions.');
    }

    // 2. Update In-Memory React state
    patchSession(id, (x) => ({
      ...x,
      marks,
      mode,
      topic,
      record,
      status: 'conducted',
      pendingSync: true,
      operationId: opId,
      syncStatus: 'pending',
      draftSavedAt: stamp(),
    }));

    log('Attendance submitted', sessionLabel(s), recordLabel(s.record), `Reviewed (${roster.length} marked)`);

    // 3. If online, sync now and report what the server actually decided. The draft is already
    //    durable in IndexedDB, so a failure here leaves it queued rather than lost.
    const synced = offline ? false : await syncSingleOperation(op).catch(() => false);
    return synced ? 'finalized' : 'queued';
  };

  // POST /api/v1/timetable/sessions/{id}/cancel/
  const cancelSession: AppValue['cancelSession'] = async (id, reason) => {
    const s = sessions.find((x) => x.id === id)!;
    if (/^\d+$/.test(id)) await orThrow(timetableApi.cancelSession(id, reason));
    patchSession(id, (x) => ({ ...x, status: 'cancelled', cancelReason: reason }));
    log('Session cancelled', sessionLabel(s), 'Scheduled', `Cancelled — ${reason}`);
  };

  // POST /api/v1/sync/attendance/ (idempotent batch queue drain with cross-tab Web Locks)
  const syncPending = async (forceRetryAll = false): Promise<number> => {
    const result = await withSyncLock(async () => {
      const currentUser = getCurrentUser();
      const ops = await getAllPendingOperations(currentUser?.email);
      if (!ops || ops.length === 0) return 0;

      let syncedCount = 0;
      for (const op of ops) {
        // SYNC-01-FE: Skip terminal authorization failures and conflicts from background auto-retry storms
        // UNLESS the user explicitly initiates a manual retry (forceRetryAll = true)
        if (!forceRetryAll && (op.lastErrorCategory === 'AUTH' || op.status === 'conflict')) {
          continue;
        }
        const ok = await syncSingleOperation(op);
        if (ok) syncedCount++;
      }
      if (syncedCount > 0) {
        log('Offline drafts synced', `${syncedCount} session${syncedCount > 1 ? 's' : ''}`, 'Saved offline', 'Synced');
      }
      return syncedCount;
    });

    return result ?? 0;
  };

  // POST /api/v1/corrections/request/
  const requestCorrection: AppValue['requestCorrection'] = ({ sessionId, prn, to, reason }) => {
    const s = sessions.find((x) => x.id === sessionId)!;
    const from = s.marks[prn] ?? 'unmarked';
    const withinWindow = hoursBetween(sessionStart(s.date, s.period), NOW) <= 24 && s.record !== 'finalized';
    const cor: Correction = {
      id: `cor-${Date.now()}`, prn, sessionId, facultyId: 'f-patil', from, to, reason,
      status: withinWindow ? 'auto' : 'pending', requestedAt: stamp(),
    };
    setCorrections((prev) => [cor, ...prev]);
    if (withinWindow) patchSession(sessionId, (x) => ({ ...x, marks: { ...x.marks, [prn]: to } }));
    log(withinWindow ? 'Correction auto-applied' : 'Correction requested', `${prn} · ${s.subject} · ${fmtDayMonth(s.date)} ${(periods[s.period] || DEFAULT_PERIODS[s.period] || { start: '09:15' }).start}`,
      cap(from), withinWindow ? cap(to) : `${cap(to)} (pending HOD)`);

    if (/^\d+$/.test(sessionId)) {
      const st = students.find((x) => x.prn === prn);
      correctionsApi.requestCorrection({
        session_id: Number(sessionId),
        student_id: st?.id,
        new_status: to === 'present' ? 'PRESENT' : 'ABSENT',
        reason,
      }).catch(() => {});
    }

    return cor;
  };

  // POST /api/v1/corrections/requests/{id}/review/
  const decideCorrection: AppValue['decideCorrection'] = (id, approve, note) => {
    const cor = corrections.find((c) => c.id === id)!;
    setCorrections((prev) => prev.map((c) => (c.id === id ? { ...c, status: approve ? 'approved' : 'rejected', decidedAt: stamp(), decisionNote: note } : c)));
    if (approve) patchSession(cor.sessionId, (x) => ({ ...x, marks: { ...x.marks, [cor.prn]: cor.to } }));
    const ses = sessions.find((x) => x.id === cor.sessionId) ?? EXTERNAL_SESSIONS.find((x) => x.id === cor.sessionId);
    const entity = ses ? `${cor.prn} · ${ses.subject} · ${fmtDayMonth(ses.date)} ${(periods[ses.period] || DEFAULT_PERIODS[ses.period] || { start: '09:15' }).start}` : cor.prn;
    log(approve ? 'Correction approved' : 'Correction rejected', entity, cap(cor.from), approve ? cap(cor.to) : `${cap(cor.from)} (unchanged)`);

    if (/^\d+$/.test(id)) {
      correctionsApi.reviewCorrection(Number(id), { approved: approve, remarks: note }).catch(() => {});
    }
  };

  // PATCH /api/v1/students/{prn}/status/
  const setStudentStatus: AppValue['setStudentStatus'] = async (prn, status, reason) => {
    const st = students.find((s) => s.prn === prn);
    const oldStatus = st ? st.status : 'Active';
    if (st?.id || !ALLOW_DEMO_SEED) await orThrow(studentsApi.updateStatus(st?.id || prn, status, reason));
    setStudents((prev) => prev.map((s) => (s.prn === prn ? { ...s, status } : s)));
    log('Status changed', `${prn} · ${st?.name || prn}`, oldStatus, `${status} — ${reason}`);
  };

  // POST /api/v1/students/import/
  const importStudents: AppValue['importStudents'] = async (rows, fileName, fileObj) => {
    if (fileObj) {
      try {
        const res = await studentsApi.importFile(fileObj);
        if (res.ok && res.data && (res.data as any).data) {
          const importedCount = (res.data as any).data.imported || 0;
          const skippedCount = ((res.data as any).data.total_rows || 0) - importedCount;
          log('Students imported', fileName, '—', `${importedCount} rows · ${skippedCount} skipped`);
          await refreshStudents();
          return { added: importedCount, skipped: skippedCount };
        }
      } catch (err) {
        console.warn('Failed to upload student file to server:', err);
      }
    }

    const existing = new Set(students.map((s) => s.prn));
    const fresh = rows.filter((r) => !existing.has(r.prn));
    setStudents((prev) => [...prev, ...fresh].sort((a, b) => a.prn.localeCompare(b.prn)));
    const res = { added: fresh.length, skipped: rows.length - fresh.length };
    log('Students imported', fileName, '—', `${res.added} rows · ${res.skipped} skipped`);
    return res;
  };

  // POST /api/v1/timetable/slots/
  const addSlot: AppValue['addSlot'] = async (slot, overrideReason) => {
    const localId = `slot-${Date.now()}`;
    setSlots((prev) => [...prev, { ...slot, id: localId }]);
    const day = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'][slot.day];
    log(overrideReason ? 'Slot saved with override' : 'Slot saved',
      `${slot.subject} · ${classesMap[slot.classKey]?.label || slot.classKey} · ${day} ${(periods[slot.period] || DEFAULT_PERIODS[slot.period] || { start: '09:15' }).start}`,
      '—', overrideReason ? `Clash overridden — ${overrideReason}` : `${slot.room} · ${slot.facultyId || 'Faculty'}`);

    try {
      const periodInfo = periods[slot.period] || DEFAULT_PERIODS[slot.period] || { start: '09:15', end: '10:15' };
      const startTime = `${periodInfo.start}:00`;
      const endTime = slot.type === 'lab' ? `${(periods[slot.period + 1] || DEFAULT_PERIODS[slot.period + 1])?.end || '17:00'}:00` : `${periodInfo.end}:00`;

      const res = await timetableApi.createSlot({
        academic_year: 1,
        division: 1,
        subject: 1,
        faculty: 1,
        room: 1,
        day_of_week: slot.day,
        start_time: startTime,
        end_time: endTime,
        session_type: slot.type === 'lab' ? 'LAB' : 'THEORY',
        override_reason: overrideReason || '',
      });

      if (res.ok && res.data && (res.data as any).id) {
        const serverId = String((res.data as any).id);
        setSlots((prev) => prev.map((s) => (s.id === localId ? { ...s, id: serverId } : s)));
        return serverId;
      } else if (!res.ok && res.error) {
        throw new Error(res.error.message || 'Timetable slot rejected by server.');
      }
    } catch (err) {
      console.warn('Backend slot creation error:', err);
      if (err instanceof Error && !err.message.includes('Network') && !err.message.includes('Failed to fetch')) {
        throw err;
      }
    }
    return localId;
  };

  const value: AppValue = {
    role, signIn, signOut, students, stats, slots, sessions, externalSessions: EXTERNAL_SESSIONS, corrections, audit,
    isLoading, loadError, refreshSessions, loadSessionRoster, refreshStudents, refreshSlots,
    saveDraft, submitSession, cancelSession, syncPending, requestCorrection, decideCorrection,
    setStudentStatus, importStudents, addSlot, log,
    hasUnsavedMarks, setHasUnsavedMarks,
    institution, threshold, periods, classesMap, subjectsMap, roomsList,
  };
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

const cap = (m: string) => m.charAt(0).toUpperCase() + m.slice(1);
const recordLabel = (r?: string) => (r ? cap(r) : 'Draft');

export function useApp() {
  const v = useContext(Ctx);
  if (!v) throw new Error('useApp must be used inside <AppProvider>');
  return v;
}

export const subjectName = (code: string) => liveSubjectsMap[code] ?? code;
