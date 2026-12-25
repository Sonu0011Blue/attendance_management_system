import type { ClassKey, Day, LectureSession, Slot, SlotType } from '../types';
import { WEEK_EXCEPTIONS } from '../data/timetable';
import { WEEK_START } from '../lib/constants';
import { addDays, parseDate } from './format';

export interface WeekEntry {
  key: string;
  date: string;
  day: Day;
  period: number;
  type: SlotType;
  subject: string;
  facultyId: string;
  classKey: ClassKey;
  batch?: string;
  room: string;
  cancelledReason?: string;
  rescheduledNote?: string;
  departmentId?: number;
  departmentCode?: string;
  departmentName?: string;
  programName?: string;
  programCode?: string;
  academicYearLevel?: string;
  academicYearName?: string;
  semesterNumber?: number;
  academicTerm?: string;
  divisionName?: string;
  assignmentId?: number;
  divisionId?: number;
  subjectId?: number;
  roomId?: number;
  /** HH:MM as scheduled on the server. Prefer these to the period table, which only covers the standard periods. */
  startTime?: string;
  endTime?: string;
  /** Server ids of the recurring slot and of this date's lecture, when they exist. */
  slotId?: number;
  sessionId?: number;
}

export const span = (type: SlotType) => (type === 'lab' ? 2 : 1);

/** A faculty member's week: recurring slots + this week's cancellations and make-ups. */
export function facultyWeek(slots: Slot[], sessions: LectureSession[], facultyId: string, weekStart = WEEK_START): WeekEntry[] {
  const out: WeekEntry[] = slots
    .filter((s) => s.facultyId === facultyId)
    .map((s) => {
      const date = addDays(weekStart, s.day);
      const ex = WEEK_EXCEPTIONS.cancelled.find((c) => c.date === date && c.period === s.period && c.classKey === s.classKey);
      const ses = sessions.find((x) => x.date === date && x.period === s.period && x.classKey === s.classKey && x.status === 'cancelled');
      const lecture = sessions.find((x) => s.divisionId !== undefined && x.date === date && x.divisionId === s.divisionId
        && x.subjectId === s.subjectId && x.startTime === s.startTime && (x.batch || '') === (s.batch || ''));
      return {
        key: s.id, date, day: s.day, period: s.period, type: s.type, subject: s.subject, facultyId: s.facultyId,
        classKey: s.classKey, batch: s.batch, room: s.room, cancelledReason: ses?.cancelReason ?? ex?.reason,
        departmentId: s.departmentId,
        departmentCode: s.departmentCode,
        departmentName: s.departmentName,
        programName: s.programName,
        programCode: s.programCode,
        academicYearLevel: s.academicYearLevel,
        academicYearName: s.academicYearName,
        semesterNumber: s.semesterNumber,
        academicTerm: s.academicTerm,
        divisionName: s.divisionName,
        assignmentId: s.assignmentId,
        divisionId: s.divisionId,
        subjectId: s.subjectId,
        roomId: s.roomId,
        startTime: s.startTime,
        endTime: s.endTime,
        slotId: /^\d+$/.test(s.id) ? Number(s.id) : undefined,
        sessionId: lecture && /^\d+$/.test(lecture.id) ? Number(lecture.id) : undefined,
      };
    });
  WEEK_EXCEPTIONS.rescheduled
    .filter((r) => r.facultyId === facultyId && r.date >= weekStart && r.date < addDays(weekStart, 7))
    .forEach((r, i) => {
      const day = ((parseDate(r.date).getDay() + 6) % 7) as Day;
      out.push({ key: `rs-${i}`, date: r.date, day, period: r.period, type: r.type, subject: r.subject, facultyId: r.facultyId, classKey: r.classKey, room: r.room, rescheduledNote: r.fromNote });
    });
  return out.sort((a, b) => a.day - b.day || a.period - b.period);
}

export interface Clash { kind: 'faculty' | 'room' | 'class'; slot: Slot }

/** Same checks the server runs on save: one faculty, one room and one class (or batch) per period. */
export function findClashes(slots: Slot[], candidate: Omit<Slot, 'id'>): Clash[] {
  const periods = (s: Pick<Slot, 'period' | 'type'>) => (s.type === 'lab' ? [s.period, s.period + 1] : [s.period]);
  const mine = periods(candidate);
  const overlapping = slots.filter((s) => s.day === candidate.day && periods(s).some((p) => mine.includes(p)));
  const out: Clash[] = [];
  overlapping.forEach((s) => {
    if (s.facultyId === candidate.facultyId) out.push({ kind: 'faculty', slot: s });
    if (s.room === candidate.room) out.push({ kind: 'room', slot: s });
    // Two lab batches of the same division may run in parallel.
    const bothBatches = s.batch && candidate.batch && s.batch !== candidate.batch;
    if (s.classKey === candidate.classKey && !bothBatches) out.push({ kind: 'class', slot: s });
  });
  return out;
}
