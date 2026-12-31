// Domain types. Names mirror the Django models (see backend/apps/*/models.py)
// so the mock data layer can later be swapped for the DRF API.

export type Role = 'faculty' | 'hod' | 'admin' | 'principal' | 'office' | 'platform';

export type Tone = 'green' | 'red' | 'amber' | 'gray' | 'info';

export type ClassKey = string;

export type StudentStatus = 'Active' | 'Inactive' | 'Archived';

export interface Student {
  /** Authoritative Backend Database ID (Student.id) */
  id?: number;
  prn: string;
  name: string;
  rollNumber?: string;
  classroomDisplay?: string;
  last4Prn?: string;
  classKey: ClassKey;
  email: string;
  status: StudentStatus;
  /** Lab batch within the division, e.g. "A1" / "B2". */
  batch: string;
}

export interface Subject {
  code: string;
  name: string;
  classYear: 'SY' | 'TY' | 'BT';
}

export interface Person {
  id: string;
  name: string;
  initials: string;
  email: string;
  role: Role;
}

export type Day = 0 | 1 | 2 | 3 | 4 | 5; // Mon..Sat
export type SlotType = 'theory' | 'lab';

/** A recurring weekly timetable slot (timetable.TimetableSlot). */
export interface Slot {
  id: string;
  day: Day;
  /** Index into PERIODS (0 = 09:15). Labs occupy two consecutive periods. */
  period: number;
  type: SlotType;
  subject: string; // subject code
  facultyId: string;
  classKey: ClassKey;
  batch?: string;
  room: string;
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
  facultyName?: string;
  roomId?: number;
  /** HH:MM as scheduled on the server. Prefer these to the period table, which only covers the standard periods. */
  startTime?: string;
  endTime?: string;
}

/** timetable.LectureSession.status */
export type SessionStatus = 'scheduled' | 'conducted' | 'cancelled';
/** attendance.SessionLifecycleState.status */
export type RecordState = 'draft' | 'incomplete' | 'reviewed' | 'finalized';
export type Mark = 'present' | 'absent' | 'unmarked';
export type MarkMode = 'mode1' | 'mode2';

export interface LectureSession {
  id: string;
  /** ISO date YYYY-MM-DD */
  date: string;
  period: number;
  type: SlotType;
  subject: string;
  facultyId: string;
  classKey: ClassKey;
  batch?: string;
  room: string;
  status: SessionStatus;
  record?: RecordState;
  mode: MarkMode;
  marks: Record<string, Mark>; // prn -> mark
  topic?: string;
  cancelReason?: string;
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
  facultyName?: string;
  roomId?: number;
  /** HH:MM as scheduled on the server. Prefer these to the period table, which only covers the standard periods. */
  startTime?: string;
  endTime?: string;
  /** Local draft not yet acknowledged by the server. */
  pendingSync?: boolean;
  draftSavedAt?: string;
  operationId?: string;
  syncStatus?: 'pending' | 'syncing' | 'synced' | 'failed' | 'conflict';
  syncError?: string;
  conflictDetails?: Record<string, any>;
}

export type CorrectionStatus = 'auto' | 'pending' | 'info_requested' | 'approved' | 'rejected';

export interface CorrectionAttachment {
  id: number;
  original_filename: string;
  file_size: number;
  content_type: string;
  description: string;
  sha256_hash: string;
  is_supplementary: boolean;
  uploaded_at: string;
  preview_url: string;
  download_url: string;
}

export interface Correction {
  id: string;
  prn: string;
  sessionId: string;
  facultyId: string;
  from: Mark;
  to: Mark;
  reason: string;
  status: CorrectionStatus;
  requestedAt: string; // ISO datetime
  decidedAt?: string;
  decisionNote?: string;
  attachments?: CorrectionAttachment[];
  attachmentsCount?: number;
  infoRequestNote?: string;
  infoRequestedAt?: string;
  facultyResponseNote?: string;
  facultyRespondedAt?: string;
  departmentName?: string;
  subjectName?: string;
}

export type AuditRole = 'Faculty' | 'HOD' | 'Admin' | 'Principal' | 'Institute Office' | 'Platform Admin' | 'System';

export interface AuditEntry {
  id: string;
  at: string; // ISO datetime
  actor: string;
  role: AuditRole;
  action: string;
  entity: string;
  old: string;
  next: string;
}
