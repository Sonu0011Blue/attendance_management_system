import type { ClassKey, Day, Person, Role, Subject } from '../types';

export const COLLEGE = {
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

/** Statutory minimum attendance. Exactly 75.00% is compliant. */
export const THRESHOLD = 75;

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
  const day = dateObj.getDay(); // 0 is Sunday, 1 is Monday...
  const diff = dateObj.getDate() - day + (day === 0 ? -6 : 1);
  const monday = new Date(y, m - 1, diff);
  const my = monday.getFullYear();
  const mm = String(monday.getMonth() + 1).padStart(2, '0');
  const md = String(monday.getDate()).padStart(2, '0');
  return `${my}-${mm}-${md}`;
};

/**
 * Institutional baseline clock: The academic term schedule in db.sqlite3
 * and reference fixtures are anchored to Tue 20 Oct 2026.
 * In live development/production deployments, this is derived dynamically
 * from the client clock, or can be overridden via VITE_TODAY_DATE.
 */
export const PROTOTYPE_DATE = '2026-10-20';
export const TODAY = (typeof import.meta !== 'undefined' && import.meta.env?.VITE_TODAY_DATE) || getSystemToday();
export const NOW = new Date();

export const PEOPLE: Record<string, Person> = {
  'f-patil': { id: 'f-patil', name: 'Prof. S. Patil', initials: 'SP', email: 's.patil@gcoek.ac.in', role: 'faculty' },
  'f-desai': { id: 'f-desai', name: 'Prof. M. Desai', initials: 'MD', email: 'm.desai@gcoek.ac.in', role: 'faculty' },
  'f-more': { id: 'f-more', name: 'Prof. K. More', initials: 'KM', email: 'k.more@gcoek.ac.in', role: 'faculty' },
  'f-jadhav': { id: 'f-jadhav', name: 'Prof. R. Jadhav', initials: 'RJ', email: 'r.jadhav@gcoek.ac.in', role: 'faculty' },
  'f-shinde': { id: 'f-shinde', name: 'Prof. V. Shinde', initials: 'VS', email: 'v.shinde@gcoek.ac.in', role: 'faculty' },
  'f-gaikwad': { id: 'f-gaikwad', name: 'Prof. P. Gaikwad', initials: 'PG', email: 'p.gaikwad@gcoek.ac.in', role: 'faculty' },
  'f-nkulkarni': { id: 'f-nkulkarni', name: 'Prof. N. Kulkarni', initials: 'NK', email: 'n.kulkarni@gcoek.ac.in', role: 'faculty' },
  'f-srkulkarni': { id: 'f-srkulkarni', name: 'Prof. S. R. Kulkarni', initials: 'SK', email: 'faculty.kulkarni@college.edu', role: 'faculty' },
  'f-cloud': { id: 'f-cloud', name: 'Prof. C. Cloud', initials: 'CC', email: 'computingscloud@gmail.com', role: 'faculty' },
  hod: { id: 'hod', name: 'Dr. A. Kulkarni', initials: 'AK', email: 'hod.cse@gcoek.ac.in', role: 'hod' },
  'hod-deshmukh': { id: 'hod-deshmukh', name: 'Dr. V. M. Deshmukh', initials: 'VD', email: 'v.deshmukh@gcoek.ac.in', role: 'hod' },
  admin: { id: 'admin', name: 'Mr. R. Deshpande', initials: 'RD', email: 'r.deshpande@gcoek.ac.in', role: 'admin' },
  'admin-sys': { id: 'admin-sys', name: 'System Administrator', initials: 'SA', email: 'admin@gcoek.ac.in', role: 'admin' },
  principal: { id: 'principal', name: 'Dr. D. S. More', initials: 'DM', email: 'principal@gcoek.ac.in', role: 'principal' },
  office: { id: 'office', name: 'Mr. S. K. Shinde', initials: 'SS', email: 'office.academic@gcoek.ac.in', role: 'office' },
  platform: { id: 'platform', name: 'Platform Administrator', initials: 'PA', email: 'platform.admin@ams.platform.test', role: 'platform' },
};

/** The signed-in person for each preview role. */
export const ROLE_USER: Record<Role, Person> = {
  faculty: PEOPLE['f-patil'],
  hod: PEOPLE.hod,
  admin: PEOPLE.admin,
  principal: PEOPLE.principal,
  office: PEOPLE.office,
  platform: PEOPLE.platform,
};

export const FACULTY_IDS = Object.values(PEOPLE).filter((p) => p.role === 'faculty').map((p) => p.id);

export const SUBJECTS: Record<string, Subject> = {
  CS301: { code: 'CS301', name: 'Data Structures', classYear: 'SY' },
  CS302: { code: 'CS302', name: 'Discrete Mathematics', classYear: 'SY' },
  CS303: { code: 'CS303', name: 'Computer Organisation', classYear: 'SY' },
  CS601: { code: 'CS601', name: 'Machine Learning', classYear: 'TY' },
  CS602: { code: 'CS602', name: 'Compiler Design', classYear: 'TY' },
  CS603: { code: 'CS603', name: 'Computer Networks', classYear: 'TY' },
  CS604: { code: 'CS604', name: 'Software Engineering', classYear: 'TY' },
  CS651: { code: 'CS651', name: 'Machine Learning Lab', classYear: 'TY' },
  CS652: { code: 'CS652', name: 'Compiler Design Lab', classYear: 'TY' },
  CS653: { code: 'CS653', name: 'Computer Networks Lab', classYear: 'TY' },
  CS701: { code: 'CS701', name: 'Cloud Computing', classYear: 'BT' },
  CS702: { code: 'CS702', name: 'Information Security', classYear: 'BT' },
  CS703: { code: 'CS703', name: 'Big Data Analytics', classYear: 'BT' },
  AI501: { code: 'AI501', name: 'Machine Learning & Neural Systems', classYear: 'TY' },
  AI551: { code: 'AI551', name: 'Machine Learning Lab', classYear: 'TY' },
  MA101: { code: 'MA101', name: 'Engineering Mathematics I', classYear: 'SY' },
  MA151: { code: 'MA151', name: 'Computational Mathematics Tutorial', classYear: 'SY' },
};

/** Theory subjects that count toward the reported attendance percentage, with lectures conducted so far. */
export const REPORTED_SUBJECTS: Record<'FY' | 'SY' | 'TY' | 'BT', { code: string; conducted: number }[]> = {
  FY: [
    { code: 'MA101', conducted: 36 },
  ],
  SY: [
    { code: 'CS301', conducted: 44 },
    { code: 'CS302', conducted: 40 },
    { code: 'CS303', conducted: 42 },
  ],
  TY: [
    { code: 'CS601', conducted: 42 },
    { code: 'CS602', conducted: 40 },
    { code: 'CS603', conducted: 44 },
  ],
  BT: [
    { code: 'CS701', conducted: 38 },
    { code: 'CS702', conducted: 42 },
    { code: 'CS703', conducted: 40 },
  ],
};

/** Who teaches each theory subject, per class (used for report signatures). */
export const SUBJECT_TEACHER: Record<string, string> = {
  CS301: 'f-jadhav', CS302: 'f-jadhav', CS303: 'f-gaikwad',
  CS601: 'f-patil', CS602: 'f-desai', CS603: 'f-more',
  CS701: 'f-patil', CS702: 'f-shinde', CS703: 'f-nkulkarni',
};

export interface ClassInfo {
  key: ClassKey;
  year: 'FY' | 'SY' | 'TY' | 'BT';
  div: string;
  label: string; // "TY CSE — Div A"
  short: string; // "TY A"
  sem: string;
  semLabel: string; // "V (TY)"
  prnYear: string;
}

const mk = (key: ClassKey, year: 'FY' | 'SY' | 'TY' | 'BT', div: string): ClassInfo => {
  const sem = year === 'FY' ? 'I' : year === 'SY' ? 'III' : year === 'TY' ? 'V' : 'VII';
  const yl = year === 'BT' ? 'BTech' : year;
  return {
    key, year, div, sem,
    label: `${yl} CSE — Div ${div}`,
    short: `${yl} ${div}`,
    semLabel: `${sem} (${yl})`,
    prnYear: year === 'FY' ? '2026' : year === 'SY' ? '2025' : year === 'TY' ? '2024' : '2023',
  };
};

export const CLASSES: Record<ClassKey, ClassInfo> = {
  'SY-A': mk('SY-A', 'SY', 'A'),
  'SY-B': mk('SY-B', 'SY', 'B'),
  'TY-A': mk('TY-A', 'TY', 'A'),
  'TY-B': mk('TY-B', 'TY', 'B'),
  'BT-A': mk('BT-A', 'BT', 'A'),
  'BT-B': mk('BT-B', 'BT', 'B'),
  'AIDS-A': { key: 'AIDS-A', year: 'TY', div: 'A', sem: 'V', label: 'Third Year AIDS — Div A', short: 'TY AIDS A', semLabel: 'V (TY)', prnYear: '2024' },
  'AIDS-B': { key: 'AIDS-B', year: 'TY', div: 'B', sem: 'V', label: 'Third Year AIDS — Div B', short: 'TY AIDS B', semLabel: 'V (TY)', prnYear: '2024' },
  'FE-1': { key: 'FE-1', year: 'FY', div: '1', sem: 'I', label: 'First Year Engineering — Div 1', short: 'FE Div 1', semLabel: 'I (FY)', prnYear: '2026' },
  'FE-2': { key: 'FE-2', year: 'FY', div: '2', sem: 'I', label: 'First Year Engineering — Div 2', short: 'FE Div 2', semLabel: 'I (FY)', prnYear: '2026' },
};
export const CLASS_KEYS = Object.keys(CLASSES) as ClassKey[];

export const ROOMS = ['Room 101', 'Room 204', 'Room 206', 'Room 301', 'Room 302', 'Lab 1', 'Lab 2', 'Lab 3'];

/** Teaching periods. Labs take two consecutive periods and start at 0, 2 or 4 so they never cross a break. */
export const PERIODS = [
  { start: '09:15', end: '10:15' },
  { start: '10:15', end: '11:15' },
  { start: '11:30', end: '12:30' },
  { start: '12:30', end: '13:30' },
  { start: '14:15', end: '15:15' },
  { start: '15:15', end: '16:15' },
];
export const BREAKS = [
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

/** Monday of the current teaching week (dynamically anchored to TODAY). */
export const WEEK_START = getSystemWeekStart(TODAY);
