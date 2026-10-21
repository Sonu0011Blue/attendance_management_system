import type { AuditEntry, ClassKey, Correction, LectureSession, Mark, Student } from '../types';
import { rng } from '../lib/format';

/** Students expected in a session: active, in the division, and in the lab batch when there is one. */
export function rosterFor(students: Student[], classKey: ClassKey, batch?: string): Student[] {
  return students
    .filter((s) => s.classKey === classKey && s.status === 'Active' && (!batch || s.batch === batch))
    .sort((a, b) => a.prn.localeCompare(b.prn));
}

/** Deterministically spread present/absent/unmarked across a roster to hit the given counts. */
function makeMarks(
  roster: Student[], present: number, unmarked: number, seed: number,
  forced: Record<string, Mark> = {}, unmarkedFrom?: string,
): Record<string, Mark> {
  const marks: Record<string, Mark> = { ...forced };
  let rest = roster.filter((s) => !(s.prn in forced));
  let unmarkedLeft = unmarked - Object.values(forced).filter((m) => m === 'unmarked').length;
  if (unmarkedFrom) {
    // Unmarked students are the block starting at a given PRN (as in the roll-call reference).
    const start = Math.max(0, rest.findIndex((s) => s.prn === unmarkedFrom));
    rest.slice(start, start + unmarkedLeft).forEach((s) => (marks[s.prn] = 'unmarked'));
    rest = rest.filter((s) => !(s.prn in marks));
    unmarkedLeft = 0;
  }
  const rand = rng(seed);
  const order = [...rest].sort(() => rand() - 0.5);
  let presentLeft = present - Object.values(marks).filter((m) => m === 'present').length;
  order.forEach((s) => {
    if (unmarkedLeft > 0) { marks[s.prn] = 'unmarked'; unmarkedLeft--; }
    else if (presentLeft > 0) { marks[s.prn] = 'present'; presentLeft--; }
    else marks[s.prn] = 'absent';
  });
  return marks;
}

export function seedSessions(students: Student[]): LectureSession[] {
  const ty_a = rosterFor(students, 'TY-A');
  const ty_b = rosterFor(students, 'TY-B');
  const ty_b1 = rosterFor(students, 'TY-B', 'B1');
  const bt_a = rosterFor(students, 'BT-A');

  const base = { facultyId: 'f-patil', mode: 'mode1' as const };
  return [
    // ---- Today, Tue 20 Oct ----
    {
      ...base, id: 'ses-1020-cn-tyb', date: '2026-10-20', period: 0, type: 'theory', subject: 'CS603',
      classKey: 'TY-B', room: 'Room 206', status: 'conducted', record: 'draft', pendingSync: true,
      marks: makeMarks(ty_b, 54, 0, 1, { '2024BCS0459': 'present' }), topic: 'TCP congestion control',
      draftSavedAt: '2026-10-20T10:12:00',
    },
    {
      ...base, id: 'ses-1020-ml-tya', date: '2026-10-20', period: 1, type: 'theory', subject: 'CS601',
      classKey: 'TY-A', room: 'Room 204', status: 'scheduled', record: 'draft', mode: 'mode2', pendingSync: true,
      marks: makeMarks(ty_a, 44, 10, 2, {}, '2024BCS0486'), draftSavedAt: '2026-10-20T10:07:00',
    },
    {
      ...base, id: 'ses-1020-mllab-tya', date: '2026-10-20', period: 2, type: 'lab', subject: 'CS651',
      classKey: 'TY-A', batch: 'A2', room: 'Lab 3', status: 'scheduled', marks: {},
    },
    {
      ...base, id: 'ses-1020-cc-bta', date: '2026-10-20', period: 4, type: 'theory', subject: 'CS701',
      classKey: 'BT-A', room: 'Room 301', status: 'cancelled', marks: {},
      cancelReason: 'Official duty — DBATU paper-setting meeting. Moved to Fri 11:30.',
    },
    // ---- Earlier sessions ----
    {
      ...base, id: 'ses-1019-cnlab-tyb1', date: '2026-10-19', period: 2, type: 'lab', subject: 'CS653',
      classKey: 'TY-B', batch: 'B1', room: 'Lab 2', status: 'conducted', record: 'incomplete', pendingSync: true,
      marks: makeMarks(ty_b1, 28, 2, 3, { '2024BCS0438': 'present' }), topic: 'Socket programming — TCP echo server',
    },
    {
      ...base, id: 'ses-1019-ml-tya', date: '2026-10-19', period: 0, type: 'theory', subject: 'CS601',
      classKey: 'TY-A', room: 'Room 204', status: 'conducted', record: 'reviewed',
      marks: makeMarks(ty_a, 51, 0, 4, { '2024BCS0416': 'absent' }), topic: 'Support vector machines — margins',
    },
    {
      ...base, id: 'ses-1016-ml-tya', date: '2026-10-16', period: 4, type: 'theory', subject: 'CS601',
      classKey: 'TY-A', room: 'Room 204', status: 'conducted', record: 'incomplete',
      marks: makeMarks(ty_a, 47, 3, 5, { '2024BCS0473': 'unmarked' }), topic: 'Logistic regression',
    },
    {
      ...base, id: 'ses-1015-ml-tya', date: '2026-10-15', period: 0, type: 'theory', subject: 'CS601',
      classKey: 'TY-A', room: 'Room 204', status: 'conducted', record: 'finalized',
      marks: makeMarks(ty_a, 55, 0, 6, { '2024BCS0437': 'present' }), topic: 'Gradient descent variants',
    },
    {
      ...base, id: 'ses-1014-ml-tya', date: '2026-10-14', period: 2, type: 'theory', subject: 'CS601',
      classKey: 'TY-A', room: 'Room 204', status: 'conducted', record: 'finalized',
      marks: makeMarks(ty_a, 52, 0, 7, { '2024BCS0451': 'absent' }), topic: 'Linear regression — regularisation',
    },
    {
      ...base, id: 'ses-1014-cn-tyb', date: '2026-10-14', period: 1, type: 'theory', subject: 'CS603',
      classKey: 'TY-B', room: 'Room 206', status: 'conducted', record: 'finalized',
      marks: makeMarks(ty_b, 57, 0, 8), topic: 'Sliding window protocols',
    },
    {
      ...base, id: 'ses-1013-cc-bta', date: '2026-10-13', period: 4, type: 'theory', subject: 'CS701',
      classKey: 'BT-A', room: 'Room 301', status: 'conducted', record: 'finalized',
      marks: makeMarks(bt_a, 49, 0, 9), topic: 'Virtualisation and hypervisors',
    },
  ];
}

const c = (x: Omit<Correction, 'decidedAt' | 'decisionNote'> & Partial<Correction>): Correction => x;

export const SEED_CORRECTIONS: Correction[] = [
  c({
    id: 'cor-1', prn: '2024BCS0459', sessionId: 'ses-1020-cn-tyb', facultyId: 'f-patil', from: 'absent', to: 'present',
    reason: 'Arrived 5 minutes late with a library gate pass.', status: 'auto', requestedAt: '2026-10-20T10:42:51',
  }),
  c({
    id: 'cor-2', prn: '2024BCS0416', sessionId: 'ses-1019-ml-tya', facultyId: 'f-patil', from: 'absent', to: 'present',
    reason: 'On NSS blood-donation camp duty; OD letter submitted to the department office.', status: 'pending',
    requestedAt: '2026-10-20T11:05:19',
  }),
  c({
    id: 'cor-3', prn: '2024BCS0473', sessionId: 'ses-1016-ml-tya', facultyId: 'f-patil', from: 'unmarked', to: 'present',
    reason: 'Missed during roll call; present as per the class register signature.', status: 'pending',
    requestedAt: '2026-10-19T16:20:00',
  }),
  c({
    id: 'cor-4', prn: '2024BCS0438', sessionId: 'ses-1019-cnlab-tyb1', facultyId: 'f-patil', from: 'absent', to: 'present',
    reason: 'Marked absent by mistake; she was at her lab bench during roll call.', status: 'auto',
    requestedAt: '2026-10-19T15:02:10',
  }),
  c({
    id: 'cor-5', prn: '2024BCS0437', sessionId: 'ses-1015-ml-tya', facultyId: 'f-patil', from: 'absent', to: 'present',
    reason: 'Attended the inter-college coding contest (approved OD).', status: 'approved',
    requestedAt: '2026-10-16T17:40:00', decidedAt: '2026-10-17T12:30:14', decisionNote: 'OD letter verified.',
  }),
  c({
    id: 'cor-6', prn: '2024BCS0451', sessionId: 'ses-1014-ml-tya', facultyId: 'f-patil', from: 'absent', to: 'present',
    reason: 'Was at the T&P cell for an aptitude test.', status: 'rejected',
    requestedAt: '2026-10-15T14:10:00', decidedAt: '2026-10-16T10:05:51',
    decisionNote: 'No T&P attendance list attached. Re-submit with the list.',
  }),
  // Other faculty — appear only in the HOD queue.
  c({
    id: 'cor-7', prn: '2024BCS0407', sessionId: 'ext-1013-cd-tyb', facultyId: 'f-desai', from: 'absent', to: 'present',
    reason: 'Attended the Smart India Hackathon internal round (approved OD).', status: 'pending',
    requestedAt: '2026-10-19T09:40:00',
  }),
  c({
    id: 'cor-8', prn: '2025BCS0433', sessionId: 'ext-1015-ds-syb', facultyId: 'f-jadhav', from: 'absent', to: 'present',
    reason: 'Medical certificate for viral fever (15–16 Oct) submitted.', status: 'pending',
    requestedAt: '2026-10-18T10:12:00',
  }),
  c({
    id: 'cor-9', prn: '2023BCS0428', sessionId: 'ext-1013-is-btb', facultyId: 'f-shinde', from: 'absent', to: 'present',
    reason: 'At the TCS campus placement drive; T&P attendance list attached.', status: 'pending',
    requestedAt: '2026-10-17T15:30:00',
  }),
  c({
    id: 'cor-10', prn: '2025BCS0447', sessionId: 'ext-1012-dm-syb', facultyId: 'f-jadhav', from: 'present', to: 'absent',
    reason: 'Marked present by mistake; student was on approved leave.', status: 'pending',
    requestedAt: '2026-10-17T11:10:00',
  }),
];

/** Sessions run by other faculty, referenced by the HOD correction queue. Marks are not loaded. */
export const EXTERNAL_SESSIONS: Pick<LectureSession, 'id' | 'date' | 'period' | 'subject' | 'classKey' | 'facultyId' | 'type'>[] = [
  { id: 'ext-1013-cd-tyb', date: '2026-10-13', period: 1, subject: 'CS602', classKey: 'TY-B', facultyId: 'f-desai', type: 'theory' },
  { id: 'ext-1015-ds-syb', date: '2026-10-15', period: 2, subject: 'CS301', classKey: 'SY-B', facultyId: 'f-jadhav', type: 'theory' },
  { id: 'ext-1013-is-btb', date: '2026-10-13', period: 4, subject: 'CS702', classKey: 'BT-B', facultyId: 'f-shinde', type: 'theory' },
  { id: 'ext-1012-dm-syb', date: '2026-10-12', period: 0, subject: 'CS302', classKey: 'SY-B', facultyId: 'f-jadhav', type: 'theory' },
];

let auditSeq = 0;
const a = (at: string, actor: string, role: AuditEntry['role'], action: string, entity: string, old: string, next: string): AuditEntry =>
  ({ id: `aud-seed-${++auditSeq}`, at, actor, role, action, entity, old, next });

export const SEED_AUDIT: AuditEntry[] = [
  a('2026-10-19T13:41:20', 'Prof. S. Patil', 'Faculty', 'Attendance submitted', 'CS653 · TY CSE — Div B · B1 · 19 Oct 11:30', 'Draft', 'Incomplete Records (2 unmarked)'),
  a('2026-10-20T11:05:19', 'Prof. S. Patil', 'Faculty', 'Correction requested', '2024BCS0416 · CS601 · 19 Oct 09:15', 'Absent', 'Present (pending HOD)'),
  a('2026-10-20T10:42:51', 'Prof. S. Patil', 'Faculty', 'Correction auto-applied', '2024BCS0459 · CS603 · 20 Oct 09:15', 'Absent', 'Present'),
  a('2026-10-20T10:07:30', 'Prof. S. Patil', 'Faculty', 'Draft saved (offline sync)', 'CS601 · TY CSE — Div A · 20 Oct 10:15', '—', 'Draft · 50 marked'),
  a('2026-10-20T09:58:12', 'Prof. S. Patil', 'Faculty', 'Session cancelled', 'CS701 · BTech CSE — Div A · 20 Oct 14:15', 'Scheduled', 'Cancelled — Official duty'),
  a('2026-10-20T09:02:44', 'Prof. S. Patil', 'Faculty', 'Signed in (OTP)', 's.patil@gcoek.ac.in', '—', 'Session started'),
  a('2026-10-20T08:51:03', 'Dr. A. Kulkarni', 'HOD', 'Signed in (OTP)', 'hod.cse@gcoek.ac.in', '—', 'Session started'),
  a('2026-10-19T18:30:00', 'AMS Scheduler', 'System', 'Below-75% alerts emailed', '47 students · CSE', '—', '47 emails sent'),
  a('2026-10-19T16:48:05', 'Mr. R. Deshpande', 'Admin', 'Status changed', '2024BCS0466 · Omkar Salunkhe', 'Active', 'Archived — left college'),
  a('2026-10-19T16:40:37', 'Mr. R. Deshpande', 'Admin', 'Students imported', 'TY_CSE_DivB_2026-27.xlsx', '—', '212 rows · 4 skipped'),
  a('2026-10-19T16:20:00', 'Prof. S. Patil', 'Faculty', 'Correction requested', '2024BCS0473 · CS601 · 16 Oct 14:15', 'Unmarked', 'Present (pending HOD)'),
  a('2026-10-19T15:12:09', 'Mr. R. Deshpande', 'Admin', 'Slot saved with override', 'CS604 · TY CSE — Div B · Thu 14:15', '—', 'Room clash overridden'),
  a('2026-10-19T15:02:10', 'Prof. S. Patil', 'Faculty', 'Correction auto-applied', '2024BCS0438 · CS653 · 19 Oct 11:30', 'Absent', 'Present'),
  a('2026-10-19T11:47:22', 'unknown', 'Faculty', 'Sign-in locked (3 wrong OTPs)', 'v.shinde@gcoek.ac.in', '—', 'Locked 15 min'),
  a('2026-10-19T09:40:00', 'Prof. M. Desai', 'Faculty', 'Correction requested', '2024BCS0407 · CS602 · 13 Oct 10:15', 'Absent', 'Present (pending HOD)'),
  a('2026-10-18T10:12:00', 'Prof. R. Jadhav', 'Faculty', 'Correction requested', '2025BCS0433 · CS301 · 15 Oct 11:30', 'Absent', 'Present (pending HOD)'),
  a('2026-10-17T15:30:00', 'Prof. V. Shinde', 'Faculty', 'Correction requested', '2023BCS0428 · CS702 · 13 Oct 14:15', 'Absent', 'Present (pending HOD)'),
  a('2026-10-17T12:30:14', 'Dr. A. Kulkarni', 'HOD', 'Correction approved', '2024BCS0437 · CS601 · 15 Oct 09:15', 'Absent', 'Present'),
  a('2026-10-17T11:10:00', 'Prof. R. Jadhav', 'Faculty', 'Correction requested', '2025BCS0447 · CS302 · 12 Oct 09:15', 'Present', 'Absent (pending HOD)'),
  a('2026-10-16T10:05:51', 'Dr. A. Kulkarni', 'HOD', 'Correction rejected', '2024BCS0451 · CS601 · 14 Oct 11:30', 'Absent', 'Absent (unchanged)'),
  a('2026-10-16T09:00:00', 'AMS Scheduler', 'System', 'Sessions finalized (locked)', '38 sessions · week of 5 Oct', 'Reviewed', 'Finalized'),
  a('2026-10-15T14:10:00', 'Prof. S. Patil', 'Faculty', 'Correction requested', '2024BCS0451 · CS601 · 14 Oct 11:30', 'Absent', 'Present (pending HOD)'),
  a('2026-10-15T10:21:40', 'Prof. S. Patil', 'Faculty', 'Attendance submitted', 'CS601 · TY CSE — Div A · 15 Oct 09:15', 'Draft', 'Reviewed (55 / 60 present)'),
  a('2026-10-14T12:41:02', 'Prof. S. Patil', 'Faculty', 'Attendance submitted', 'CS601 · TY CSE — Div A · 14 Oct 11:30', 'Draft', 'Reviewed (52 / 60 present)'),
  a('2026-10-14T11:20:16', 'Prof. S. Patil', 'Faculty', 'Attendance submitted', 'CS603 · TY CSE — Div B · 14 Oct 10:15', 'Draft', 'Reviewed (57 / 61 present)'),
  a('2026-10-13T15:31:48', 'Prof. S. Patil', 'Faculty', 'Attendance submitted', 'CS701 · BTech CSE — Div A · 13 Oct 14:15', 'Draft', 'Reviewed (49 / 57 present)'),
  a('2026-10-12T18:30:00', 'AMS Scheduler', 'System', 'Below-75% alerts emailed', '44 students · CSE', '—', '44 emails sent'),
  a('2026-10-12T17:02:33', 'Mr. R. Deshpande', 'Admin', 'Report exported (CSV)', 'Defaulter list · CSE · all years', '—', 'CSV, 44 rows'),
  a('2026-10-09T09:00:00', 'AMS Scheduler', 'System', 'Sessions finalized (locked)', '41 sessions · week of 28 Sep', 'Reviewed', 'Finalized'),
  a('2026-10-08T14:22:10', 'Mr. R. Deshpande', 'Admin', 'Slot saved', 'CS303 · SY CSE — Div A · Wed 11:30', '—', 'Room 101 · Prof. P. Gaikwad'),
];
