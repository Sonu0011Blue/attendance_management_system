import type { ClassKey, Day, Slot, SlotType } from '../types';

let seq = 0;
const s = (
  day: Day, period: number, type: SlotType, subject: string, facultyId: string,
  classKey: ClassKey, room: string, batch?: string,
): Slot => ({ id: `slot-${++seq}`, day, period, type, subject, facultyId, classKey, room, batch });

/** Recurring weekly slots for the odd semester 2026–27. */
export const SEED_SLOTS: Slot[] = [
  // TY CSE — Div A (matches the admin "Timetable setup" reference)
  s(0, 0, 'theory', 'CS601', 'f-patil', 'TY-A', 'Room 204'),
  s(0, 1, 'theory', 'CS602', 'f-desai', 'TY-A', 'Room 204'),
  s(0, 2, 'theory', 'CS603', 'f-more', 'TY-A', 'Room 204'),
  s(0, 4, 'lab', 'CS652', 'f-desai', 'TY-A', 'Lab 1', 'A1'),
  s(1, 1, 'theory', 'CS601', 'f-patil', 'TY-A', 'Room 204'),
  s(1, 2, 'lab', 'CS651', 'f-patil', 'TY-A', 'Lab 3', 'A2'),
  s(1, 4, 'theory', 'CS603', 'f-more', 'TY-A', 'Room 204'),
  s(2, 0, 'theory', 'CS603', 'f-more', 'TY-A', 'Room 204'),
  s(2, 1, 'theory', 'CS602', 'f-desai', 'TY-A', 'Room 204'),
  s(2, 2, 'theory', 'CS601', 'f-patil', 'TY-A', 'Room 204'),
  s(3, 0, 'theory', 'CS601', 'f-patil', 'TY-A', 'Room 204'),
  s(3, 1, 'theory', 'CS603', 'f-more', 'TY-A', 'Room 204'),
  s(3, 2, 'theory', 'CS602', 'f-desai', 'TY-A', 'Room 204'),
  s(3, 4, 'lab', 'CS651', 'f-patil', 'TY-A', 'Lab 3', 'A1'),
  s(4, 0, 'theory', 'CS602', 'f-desai', 'TY-A', 'Room 204'),
  s(4, 2, 'theory', 'CS603', 'f-more', 'TY-A', 'Room 204'),
  s(4, 4, 'theory', 'CS601', 'f-patil', 'TY-A', 'Room 204'),
  s(5, 0, 'lab', 'CS653', 'f-more', 'TY-A', 'Lab 1', 'A2'),

  // TY CSE — Div B
  s(0, 0, 'theory', 'CS601', 'f-nkulkarni', 'TY-B', 'Room 206'),
  s(0, 1, 'theory', 'CS604', 'f-more', 'TY-B', 'Room 206'),
  s(0, 2, 'lab', 'CS653', 'f-patil', 'TY-B', 'Lab 2', 'B1'),
  s(1, 0, 'theory', 'CS603', 'f-patil', 'TY-B', 'Room 206'),
  s(1, 1, 'theory', 'CS602', 'f-desai', 'TY-B', 'Room 206'),
  s(2, 1, 'theory', 'CS603', 'f-patil', 'TY-B', 'Room 206'),
  s(2, 2, 'theory', 'CS601', 'f-nkulkarni', 'TY-B', 'Room 206'),
  s(3, 0, 'theory', 'CS601', 'f-nkulkarni', 'TY-B', 'Room 206'),
  s(3, 1, 'theory', 'CS602', 'f-desai', 'TY-B', 'Room 206'),
  s(3, 4, 'theory', 'CS604', 'f-more', 'TY-B', 'Room 206'),
  s(4, 1, 'theory', 'CS603', 'f-patil', 'TY-B', 'Room 206'),
  s(5, 0, 'lab', 'CS653', 'f-patil', 'TY-B', 'Lab 2', 'B2'),

  // BTech CSE — Div A
  s(0, 0, 'theory', 'CS702', 'f-shinde', 'BT-A', 'Room 301'),
  s(0, 4, 'theory', 'CS701', 'f-patil', 'BT-A', 'Room 301'),
  s(1, 1, 'theory', 'CS703', 'f-nkulkarni', 'BT-A', 'Room 301'),
  s(1, 4, 'theory', 'CS701', 'f-patil', 'BT-A', 'Room 301'),
  s(2, 5, 'theory', 'CS701', 'f-patil', 'BT-A', 'Room 301'),
  s(3, 1, 'theory', 'CS702', 'f-shinde', 'BT-A', 'Room 301'),
  s(4, 0, 'theory', 'CS703', 'f-nkulkarni', 'BT-A', 'Room 301'),

  // BTech CSE — Div B
  s(0, 1, 'theory', 'CS701', 'f-gaikwad', 'BT-B', 'Room 302'),
  s(1, 4, 'theory', 'CS702', 'f-shinde', 'BT-B', 'Room 302'),
  s(2, 0, 'theory', 'CS703', 'f-nkulkarni', 'BT-B', 'Room 302'),
  s(3, 2, 'theory', 'CS702', 'f-shinde', 'BT-B', 'Room 302'),

  // SY CSE — Div A / B
  s(0, 0, 'theory', 'CS302', 'f-jadhav', 'SY-B', 'Room 101'),
  s(1, 0, 'theory', 'CS301', 'f-jadhav', 'SY-A', 'Room 101'),
  s(2, 2, 'theory', 'CS303', 'f-gaikwad', 'SY-A', 'Room 101'),
  s(3, 2, 'theory', 'CS301', 'f-jadhav', 'SY-B', 'Room 101'),
  s(4, 2, 'theory', 'CS302', 'f-jadhav', 'SY-A', 'Room 101'),
];

/** One-off changes to this week (19–24 Oct) layered over the recurring slots. */
export const WEEK_EXCEPTIONS = {
  cancelled: [
    {
      // Tue 20 Oct 14:15, Cloud Computing, BTech A
      date: '2026-10-20', period: 4, classKey: 'BT-A' as ClassKey, subject: 'CS701',
      reason: 'Official duty — DBATU paper-setting meeting. Moved to Fri 11:30.',
    },
  ],
  rescheduled: [
    {
      date: '2026-10-23', period: 2, type: 'theory' as SlotType, subject: 'CS701', facultyId: 'f-patil',
      classKey: 'BT-A' as ClassKey, room: 'Room 302', fromNote: 'Make-up for Tue 20 Oct, 14:15',
    },
  ],
};
