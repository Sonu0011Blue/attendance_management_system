import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import type {
  AuditEntry, AuditRole, ClassKey, Correction, LectureSession, Mark, MarkMode, Role, Slot, Student, StudentStatus,
} from '../types';
import { CLASSES, COLLEGE, NOW, PEOPLE, PERIODS, ROLE_USER, SUBJECTS, TODAY } from '../data/catalog';
import { SEED_STUDENTS, computeStats, type StudentStat } from '../data/students';
import { SEED_SLOTS } from '../data/timetable';
import { EXTERNAL_SESSIONS, SEED_AUDIT, SEED_CORRECTIONS, seedSessions } from '../data/sessions';
import { fmtDayMonth, hoursBetween, sessionStart } from '../lib/format';
import { correctionsApi, syncApi, timetableApi, authApi, attendanceApi, clearAuth, getCurrentUser } from '../lib/api';
import {
  savePendingOperation,
  getAllPendingOperations,
  updateOperation,
  deleteOperation,
  generateOperationId,
  withSyncLock,
  clearOfflineDatabase,
  type PendingAttendanceOperation,
} from '../lib/offlineStorage';

/**
 * Robust Client Store with Durable IndexedDB Persistence & Live DRF Sync.
 * Ensures attendance marks survive tab closures, page reloads, and network drops.
 */

const ROLE_KEY = 'ams.role';
const AUDIT_ROLE: Record<Role, AuditRole> = { faculty: 'Faculty', hod: 'HOD', admin: 'Admin' };

// Gating of mock data: In production mode, prevent fabricated seeds from impersonating live institutional records
const IS_DEV = import.meta.env.DEV;
export const ALLOW_DEMO_SEED = Boolean(
  import.meta.env.VITE_ENABLE_DEMO_FIXTURES === 'true' ||
  (typeof window !== 'undefined' && localStorage.getItem('ams.enable_fixtures') === 'true') ||
  IS_DEV
);

/** Today's date (prototype clock) with the real time of day, for new audit stamps. */
function stamp(): string {
  const d = new Date();
  const p = (n: number) => String(n).padStart(2, '0');
  return `${TODAY}T${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`;
}

const readRole = (): Role | null => {
  try {
    const token = localStorage.getItem('ams.auth.token');
    const user = getCurrentUser();
    if (user && user.role) {
      const r = user.role.toLowerCase() as Role;
      if (r === 'faculty' || r === 'hod' || r === 'admin') {
        return r;
      }
    }
    // Only in development prototype mode allow unauthenticated mock role switching
    if (ALLOW_DEMO_SEED) {
      const r = localStorage.getItem(ROLE_KEY);
      return r === 'faculty' || r === 'hod' || r === 'admin' ? r : null;
    }
    // In production mode, strictly reject any mock role without an authoritative token
    if (!token) {
      return null;
    }
    return null;
  } catch {
    return null;
  }
};

export const sessionLabel = (s: Pick<LectureSession, 'subject' | 'classKey' | 'date' | 'period'> & { batch?: string }) =>
  `${s.subject} · ${CLASSES[s.classKey].label}${s.batch ? ` · ${s.batch}` : ''} · ${fmtDayMonth(s.date)} ${PERIODS[s.period].start}`;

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
  saveDraft: (id: string, data: { marks: Record<string, Mark>; mode: MarkMode; topic?: string }) => void;
  submitSession: (id: string, data: { marks: Record<string, Mark>; mode: MarkMode; topic?: string }) => Promise<'reviewed' | 'incomplete'>;
  cancelSession: (id: string, reason: string) => void;
  syncPending: () => Promise<number>;
  requestCorrection: (input: CorrectionInput) => Correction;
  decideCorrection: (id: string, approve: boolean, note: string) => void;
  setStudentStatus: (prn: string, status: StudentStatus, reason: string) => void;
  importStudents: (rows: Student[], fileName: string) => { added: number; skipped: number };
  addSlot: (slot: Omit<Slot, 'id'>, overrideReason?: string) => string;
  log: (action: string, entity: string, old: string, next: string) => void;
}

const Ctx = createContext<AppValue | null>(null);

function toClassKey(name?: string): ClassKey {
  if (!name) return 'TY-A';
  const upper = name.toUpperCase();
  if (upper.includes('TY')) return upper.includes('B') ? 'TY-B' : 'TY-A';
  if (upper.includes('SY')) return upper.includes('B') ? 'SY-B' : 'SY-A';
  if (upper.includes('BT')) return upper.includes('B') ? 'BT-B' : 'BT-A';
  return upper.includes('B') ? 'TY-B' : 'TY-A';
}

export function AppProvider({ children }: { children: ReactNode }) {
  const [role, setRole] = useState<Role | null>(readRole);
  const [students, setStudents] = useState<Student[]>(ALLOW_DEMO_SEED ? SEED_STUDENTS : []);
  const [slots, setSlots] = useState<Slot[]>(ALLOW_DEMO_SEED ? SEED_SLOTS : []);
  const [sessions, setSessions] = useState<LectureSession[]>(() =>
    ALLOW_DEMO_SEED ? seedSessions(SEED_STUDENTS) : []
  );
  const [corrections, setCorrections] = useState<Correction[]>(ALLOW_DEMO_SEED ? SEED_CORRECTIONS : []);
  const [audit, setAudit] = useState<AuditEntry[]>(ALLOW_DEMO_SEED ? SEED_AUDIT : []);
  const [isLoading, setIsLoading] = useState<boolean>(false);
  const [loadError, setLoadError] = useState<string | null>(null);

  const stats = useMemo(() => computeStats(students), [students]);

  const actor = role ? ROLE_USER[role].name : 'unknown';
  const actorRole: AuditRole = role ? AUDIT_ROLE[role] : 'Faculty';

  const log = useCallback(
    (action: string, entity: string, old: string, next: string) =>
      setAudit((prev) => [{ id: `aud-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`, at: stamp(), actor, role: actorRole, action, entity, old, next }, ...prev]),
    [actor, actorRole],
  );

  const signIn = useCallback((r: Role) => {
    setRole(r);
    try { localStorage.setItem(ROLE_KEY, r); } catch { /* storage unavailable */ }
  }, []);
  const signOut = useCallback(async (options?: { discardUnsynced?: boolean }): Promise<{ serverRevoked: boolean; error?: string }> => {
    const user = getCurrentUser();
    const currentUserEmail = user?.email;
    let logoutResult: { ok: boolean; error?: string } = { ok: true };
    try {
      logoutResult = await authApi.logout();
    } catch (e: any) {
      clearAuth();
      logoutResult = { ok: false, error: e?.message || 'Network unreachable' };
    }
    if (options?.discardUnsynced) {
      try {
        await clearOfflineDatabase(currentUserEmail);
      } catch (e) {
        console.warn('Could not clear offline database:', e);
      }
    }
    setRole(null);
    try { localStorage.removeItem(ROLE_KEY); } catch { /* storage unavailable */ }
    return { serverRevoked: logoutResult.ok, error: logoutResult.error };
  }, []);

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

          const recordState = (item.session_state ? item.session_state.toLowerCase() : 'draft') as any;

          return {
            id: String(item.id),
            date: item.session_date,
            period,
            type: item.session_type === 'LAB' ? 'lab' : 'theory',
            subject: item.subject_code,
            facultyId: 'f-patil',
            classKey: toClassKey(item.division_name),
            room: item.room_name,
            status: item.status.toLowerCase() as any,
            record: recordState,
            mode: 'mode1',
            marks: {},
            topic: item.topic_log?.structured_topic || '',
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
            email: `${prnVal.toLowerCase()}@${COLLEGE.emailDomain}`,
            batch: `${targetClassKey.split('-')[1] || 'A'}1`,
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

        const initialMarks: Record<string, Mark> = {};
        roster.forEach((r) => {
          if (r.is_recorded) {
            initialMarks[r.prn || `STU${r.student_id}`] = r.status === 'PRESENT' ? 'present' : 'absent';
          }
        });

        setSessions((prev) => {
          const sid = String(sessionId);
          const existing = prev.find((s) => s.id === sid);
          if (existing) {
            return prev.map((s) =>
              s.id === sid
                ? {
                    ...s,
                    marks: { ...initialMarks, ...s.marks },
                    mode: serverSession.mode === 'MODE_2_ALL_ABSENT' ? 'mode2' : 'mode1',
                    topic: serverSession.topic?.structured_topic || s.topic,
                    record: serverSession.state.toLowerCase() as any,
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
              record: serverSession.state.toLowerCase() as any,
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

  useEffect(() => {
    if (role) {
      refreshSessions().catch(() => {});
    }
  }, [role, refreshSessions]);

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
  const saveDraft: AppValue['saveDraft'] = (id, { marks, mode, topic }) => {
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
    savePendingOperation(op).catch((err) => console.warn('Could not persist draft to IndexedDB:', err));

    patchSession(id, (x) => ({ ...x, operationId: opId, marks, mode, topic, record: 'draft', draftSavedAt: at, pendingSync: offline }));
    if (s) log(offline ? 'Draft saved (offline)' : 'Draft saved', sessionLabel(s), '—', `Draft · ${Object.values(marks).filter((m) => m !== 'unmarked').length} marked`);
  };

  // Sync a single pending operation against the DRF backend
  const syncSingleOperation = async (op: PendingAttendanceOperation): Promise<boolean> => {
    try {
      await updateOperation(op.operationId, { status: 'syncing', lastAttemptAt: stamp() });
      patchSession(op.sessionId, (x) => ({ ...x, syncStatus: 'syncing' }));

      const numericSessionId = Number(op.sessionId);
      if (!numericSessionId || isNaN(numericSessionId) || numericSessionId <= 0) {
        await updateOperation(op.operationId, {
          status: 'failed',
          lastErrorCategory: 'VALIDATION',
          lastErrorMessage: `Invalid backend session ID "${op.sessionId}". Server requires an authoritative integer session ID.`,
        });
        patchSession(op.sessionId, (x) => ({
          ...x,
          pendingSync: true,
          syncStatus: 'failed',
          syncError: `Invalid session ID "${op.sessionId}".`,
        }));
        return false;
      }
      const res = await syncApi.syncAttendance({
        idempotency_key: op.operationId,
        session_id: numericSessionId,
        records: op.records,
        structured_topic: op.structured_topic,
        finalize: op.finalize,
        mode: op.mode,
      });

      if (res.ok && res.data && res.data.success) {
        await deleteOperation(op.operationId);
        patchSession(op.sessionId, (x) => ({
          ...x,
          pendingSync: false,
          syncStatus: 'synced',
          syncError: undefined,
          draftSavedAt: stamp(),
        }));
        return true;
      }

      const err = res.error;
      const errCode = err?.code || '';
      const errDetails = (err?.details as Record<string, any>)?.error?.details || {};
      const errMsg = err?.message || 'Sync failed.';

      if (errCode === 'SYNC_CONFLICT' || errCode === 'HTTP_409') {
        await updateOperation(op.operationId, {
          status: 'conflict',
          lastErrorCategory: 'CONFLICT',
          lastErrorMessage: errMsg,
          conflictDetails: errDetails,
        });
        patchSession(op.sessionId, (x) => ({
          ...x,
          pendingSync: true,
          syncStatus: 'conflict',
          syncError: errMsg,
          conflictDetails: errDetails,
        }));
      } else if (errCode === 'HTTP_401') {
        await updateOperation(op.operationId, {
          status: 'failed',
          lastErrorCategory: 'AUTH',
          lastErrorMessage: 'Authentication token expired. Please re-authenticate.',
        });
        patchSession(op.sessionId, (x) => ({
          ...x,
          pendingSync: true,
          syncStatus: 'failed',
          syncError: 'Authentication expired.',
        }));
      } else {
        await updateOperation(op.operationId, {
          status: 'failed',
          lastErrorCategory: 'NETWORK',
          lastErrorMessage: errMsg,
          retryCount: op.retryCount + 1,
        });
        patchSession(op.sessionId, (x) => ({
          ...x,
          pendingSync: true,
          syncStatus: 'failed',
          syncError: errMsg,
        }));
      }
      return false;
    } catch (unexpectedErr: any) {
      await updateOperation(op.operationId, {
        status: 'failed',
        lastErrorCategory: 'NETWORK',
        lastErrorMessage: unexpectedErr?.message || 'Network unreachable',
        retryCount: op.retryCount + 1,
      });
      patchSession(op.sessionId, (x) => ({
        ...x,
        pendingSync: true,
        syncStatus: 'failed',
        syncError: unexpectedErr?.message || 'Network unreachable',
      }));
      return false;
    }
  };

  // POST /api/v1/attendance/sessions/{id}/submit/
  // Guarantees durable IndexedDB persistence before presenting "Saved offline"
  const submitSession: AppValue['submitSession'] = async (id, { marks, mode, topic }) => {
    const offline = typeof navigator !== 'undefined' && !navigator.onLine;
    const s = sessions.find((x) => x.id === id)!;
    const roster = students.filter((st) => st.classKey === s.classKey && st.status === 'Active' && (!s.batch || st.batch === s.batch));
    const unmarked = roster.filter((st) => (marks[st.prn] ?? 'unmarked') === 'unmarked').length;
    const record = unmarked > 0 ? 'incomplete' : 'reviewed';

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

    log('Attendance submitted', sessionLabel(s), recordLabel(s.record), record === 'incomplete' ? `Incomplete Records (${unmarked} unmarked)` : `Reviewed (${roster.length - unmarked} marked)`);

    // 3. If online, attempt immediate background sync
    if (!offline) {
      syncSingleOperation(op).catch(() => {});
    }

    return record;
  };

  // POST /api/v1/timetable/sessions/{id}/cancel/
  const cancelSession: AppValue['cancelSession'] = (id, reason) => {
    const s = sessions.find((x) => x.id === id)!;
    patchSession(id, (x) => ({ ...x, status: 'cancelled', cancelReason: reason }));
    log('Session cancelled', sessionLabel(s), 'Scheduled', `Cancelled — ${reason}`);
    if (/^\d+$/.test(id)) {
      timetableApi.cancelSession(id, reason).catch(() => {});
    }
  };

  // POST /api/v1/sync/attendance/ (idempotent batch queue drain with cross-tab Web Locks)
  const syncPending = async (): Promise<number> => {
    const result = await withSyncLock(async () => {
      const currentUser = getCurrentUser();
      const ops = await getAllPendingOperations(currentUser?.email);
      if (!ops || ops.length === 0) return 0;

      let syncedCount = 0;
      for (const op of ops) {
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
    log(withinWindow ? 'Correction auto-applied' : 'Correction requested', `${prn} · ${s.subject} · ${fmtDayMonth(s.date)} ${PERIODS[s.period].start}`,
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
    const entity = ses ? `${cor.prn} · ${ses.subject} · ${fmtDayMonth(ses.date)} ${PERIODS[ses.period].start}` : cor.prn;
    log(approve ? 'Correction approved' : 'Correction rejected', entity, cap(cor.from), approve ? cap(cor.to) : `${cap(cor.from)} (unchanged)`);

    if (/^\d+$/.test(id)) {
      correctionsApi.reviewCorrection(Number(id), { approved: approve, remarks: note }).catch(() => {});
    }
  };

  // PATCH /api/v1/students/{prn}/status/
  const setStudentStatus: AppValue['setStudentStatus'] = (prn, status, reason) => {
    const st = students.find((s) => s.prn === prn)!;
    setStudents((prev) => prev.map((s) => (s.prn === prn ? { ...s, status } : s)));
    log('Status changed', `${prn} · ${st.name}`, st.status, `${status} — ${reason}`);
  };

  // POST /api/v1/students/import/
  const importStudents: AppValue['importStudents'] = (rows, fileName) => {
    const existing = new Set(students.map((s) => s.prn));
    const fresh = rows.filter((r) => !existing.has(r.prn));
    setStudents((prev) => [...prev, ...fresh].sort((a, b) => a.prn.localeCompare(b.prn)));
    const res = { added: fresh.length, skipped: rows.length - fresh.length };
    log('Students imported', fileName, '—', `${res.added} rows · ${res.skipped} skipped`);
    return res;
  };

  // POST /api/v1/timetable/slots/
  const addSlot: AppValue['addSlot'] = (slot, overrideReason) => {
    const id = `slot-${Date.now()}`;
    setSlots((prev) => [...prev, { ...slot, id }]);
    const day = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'][slot.day];
    log(overrideReason ? 'Slot saved with override' : 'Slot saved',
      `${slot.subject} · ${CLASSES[slot.classKey].label} · ${day} ${PERIODS[slot.period].start}`,
      '—', overrideReason ? `Clash overridden — ${overrideReason}` : `${slot.room} · ${PEOPLE[slot.facultyId].name}`);
    return id;
  };

  const value: AppValue = {
    role, signIn, signOut, students, stats, slots, sessions, externalSessions: EXTERNAL_SESSIONS, corrections, audit,
    isLoading, loadError, refreshSessions, loadSessionRoster,
    saveDraft, submitSession, cancelSession, syncPending, requestCorrection, decideCorrection,
    setStudentStatus, importStudents, addSlot, log,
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

export const subjectName = (code: string) => SUBJECTS[code]?.name ?? code;
