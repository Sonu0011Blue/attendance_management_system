import type { ClassKey, Day } from '../types';

/** Default statutory minimum attendance threshold (%). Overridden by institution.statutory_attendance_threshold. */
export const DEFAULT_THRESHOLD = 75;

export const DEFAULT_INSTITUTION = {
  name: 'Government College of Engineering, Kolhapur',
  short: 'GCOE Kolhapur',
  affiliation: 'Affiliated to Dr. Babasaheb Ambedkar Technological University',
  affiliationShort: 'Affiliated to Dr. Babasaheb Ambedkar Technological University, Lonere',
  department: 'Computer Science & Engineering',
  departmentShort: 'Computer Science & Engg.',
  term: 'Odd semester 2026–27',
  termStart: '2026-08-01',
  emailDomain: 'gcoek.ac.in',
};

export const getSystemToday = (): string => {
  const d = new Date();
  const year = d.getFullYear();
  const month = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
};

export const getSystemWeekStart = (dateStr: string): string => {
  const [y, m, d] = dateStr.split('-').map(Number);
  const dateObj = new Date(y, m - 1, d);
  const day = dateObj.getDay();
  const diff = dateObj.getDate() - day + (day === 0 ? -6 : 1);
  const monday = new Date(y, m - 1, diff);
  const my = monday.getFullYear();
  const mm = String(monday.getMonth() + 1).padStart(2, '0');
  const md = String(monday.getDate()).padStart(2, '0');
  return `${my}-${mm}-${md}`;
};

export const PROTOTYPE_DATE = '2026-10-20';
export const TODAY =
  (typeof import.meta !== 'undefined' && import.meta.env?.VITE_TODAY_DATE) || getSystemToday();
export const NOW = new Date();
export const WEEK_START = getSystemWeekStart(TODAY);

export interface PeriodDef {
  start: string;
  end: string;
  label?: string;
}

export interface BreakDef {
  after: number;
  label: string;
  start: string;
  end: string;
}

export const DEFAULT_PERIODS: PeriodDef[] = [
  { start: '09:15', end: '10:15' },
  { start: '10:15', end: '11:15' },
  { start: '11:30', end: '12:30' },
  { start: '12:30', end: '13:30' },
  { start: '14:15', end: '15:15' },
  { start: '15:15', end: '16:15' },
];

export const DEFAULT_BREAKS: BreakDef[] = [
  { after: 1, label: 'Break', start: '11:15', end: '11:30' },
  { after: 3, label: 'Lunch', start: '13:30', end: '14:15' },
];

export const LAB_START_PERIODS = [0, 2, 4];

export const DAYS: { day: Day; short: string; long: string }[] = [
  { day: 0, short: 'Mon', long: 'Monday' },
  { day: 1, short: 'Tue', long: 'Tuesday' },
  { day: 2, short: 'Wed', long: 'Wednesday' },
  { day: 3, short: 'Thu', long: 'Thursday' },
  { day: 4, short: 'Fri', long: 'Friday' },
  { day: 5, short: 'Sat', long: 'Saturday' },
];

export interface ClassMeta {
  key: ClassKey;
  year: 'FY' | 'SY' | 'TY' | 'BT';
  div: string;
  label: string;
  short: string;
  sem: string;
  semLabel: string;
  prnYear: string;
}

export function formatClassLabel(classKey: string, classesMap?: Record<string, ClassMeta>): string {
  return classesMap?.[classKey]?.label || classKey;
}
