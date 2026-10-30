import type { ClassKey, Student, StudentStatus } from '../types';
import { CLASSES, CLASS_KEYS, COLLEGE, REPORTED_SUBJECTS } from './catalog';
import { rng } from '../lib/format';

/** Students named in the reference designs, pinned so every screen agrees. */
const FIXED: { prn: string; name: string; classKey: ClassKey; status?: StudentStatus; batch?: string }[] = [
  { prn: '2023BCS0402', name: 'Rahul Sharma', classKey: 'BT-A' },
  { prn: '2023BCS0415', name: 'Akshay Ghorpade', classKey: 'BT-B' },
  { prn: '2023BCS0428', name: 'Rohan Mane', classKey: 'BT-B' },
  { prn: '2023BCS0439', name: 'Neha Bhosale', classKey: 'BT-A', status: 'Inactive' },
  { prn: '2023BCS0477', name: 'Isha Jagtap', classKey: 'BT-B' },
  { prn: '2024BCS0407', name: 'Aishwarya Joshi', classKey: 'TY-B' },
  { prn: '2024BCS0416', name: 'Pratik Jadhav', classKey: 'TY-A' },
  { prn: '2024BCS0421', name: 'Tanvi Desai', classKey: 'TY-B' },
  { prn: '2024BCS0437', name: 'Komal Pawar', classKey: 'TY-A' },
  { prn: '2024BCS0438', name: 'Sneha Kulkarni', classKey: 'TY-B', batch: 'B1' },
  { prn: '2024BCS0441', name: 'Ganesh Kale', classKey: 'TY-B' },
  { prn: '2024BCS0446', name: 'Snehal Lokhande', classKey: 'TY-B' },
  { prn: '2024BCS0451', name: 'Rahul Kulkarni', classKey: 'TY-A' },
  { prn: '2024BCS0452', name: 'Tejas Shinde', classKey: 'TY-A' },
  { prn: '2024BCS0458', name: 'Yash Magdum', classKey: 'TY-B' },
  { prn: '2024BCS0459', name: 'Kunal Desai', classKey: 'TY-B' },
  { prn: '2024BCS0466', name: 'Omkar Salunkhe', classKey: 'TY-A', status: 'Archived' },
  { prn: '2024BCS0473', name: 'Gauri Kamble', classKey: 'TY-A' },
  { prn: '2024BCS0486', name: 'Vishal Jagtap', classKey: 'TY-A' },
  { prn: '2024BCS0487', name: 'Apurva Jadhav', classKey: 'TY-A' },
  { prn: '2024BCS0489', name: 'Swapnil Gaikwad', classKey: 'TY-A' },
  { prn: '2024BCS0492', name: 'Siddhi Sawant', classKey: 'TY-A' },
  { prn: '2025BCS0433', name: 'Mayur Chavan', classKey: 'SY-B' },
  { prn: '2025BCS0447', name: 'Siddhi Thorat', classKey: 'SY-B' },
  { prn: '2025BCS0468', name: 'Shravani Kadam', classKey: 'SY-A' },
  { prn: '2025BCS0481', name: 'Atharva Naik', classKey: 'SY-A', status: 'Inactive' },
];

/** Division sizes (all statuses) — 362 students in the department. */
const SIZES: Record<ClassKey, number> = { 'SY-A': 61, 'SY-B': 61, 'TY-A': 61, 'TY-B': 61, 'BT-A': 58, 'BT-B': 60 };

const FIRST = ['Aarav', 'Aditya', 'Akash', 'Amit', 'Aniket', 'Ankita', 'Bhakti', 'Chaitanya', 'Darshan', 'Dhanashree', 'Gaurav', 'Harshada', 'Jay', 'Kajal', 'Kiran', 'Mansi', 'Nikhil', 'Nisha', 'Pooja', 'Prachi', 'Pranav', 'Prathamesh', 'Priya', 'Rohit', 'Rutuja', 'Sakshi', 'Sanket', 'Saurabh', 'Shivani', 'Shreya', 'Shubham', 'Siddhesh', 'Suyash', 'Vaibhav', 'Vedant', 'Yogesh', 'Om', 'Riya', 'Tejaswini', 'Abhishek', 'Payal', 'Ruturaj', 'Sayali', 'Onkar', 'Vrushali'];
const LAST = ['Patil', 'Pawar', 'Jadhav', 'Shinde', 'Kulkarni', 'Deshmukh', 'Chavan', 'Kadam', 'Gaikwad', 'More', 'Salunkhe', 'Bhosale', 'Mane', 'Jagtap', 'Sawant', 'Desai', 'Naik', 'Nikam', 'Chougule', 'Powar', 'Magdum', 'Lokhande', 'Kale', 'Thorat', 'Kamble', 'Joshi', 'Mohite', 'Sutar', 'Kumbhar', 'Patankar'];

function build(): Student[] {
  const rand = rng(20261020);
  const out: Student[] = [];
  const usedNames = new Set(FIXED.map((f) => f.name));

  for (const year of ['SY', 'TY', 'BT'] as const) {
    const keys = CLASS_KEYS.filter((k) => CLASSES[k].year === year);
    const prnYear = CLASSES[keys[0]].prnYear;
    const fixed = FIXED.filter((f) => keys.includes(f.classKey));
    const used = new Set(fixed.map((f) => Number(f.prn.slice(-4))));
    const count: Record<string, number> = {};
    keys.forEach((k) => (count[k] = fixed.filter((f) => f.classKey === k).length));

    fixed.forEach((f) =>
      out.push({ prn: f.prn, name: f.name, classKey: f.classKey, status: f.status ?? 'Active', email: '', batch: f.batch ?? '' }),
    );

    let n = 401;
    while (keys.some((k) => count[k] < SIZES[k])) {
      if (!used.has(n)) {
        // Fill whichever division is furthest from its target so PRNs interleave.
        const k = keys.filter((k) => count[k] < SIZES[k]).sort((a, b) => count[a] / SIZES[a] - count[b] / SIZES[b])[0];
        let name = '';
        do {
          name = `${FIRST[Math.floor(rand() * FIRST.length)]} ${LAST[Math.floor(rand() * LAST.length)]}`;
        } while (usedNames.has(name));
        usedNames.add(name);
        const r = rand();
        out.push({
          prn: `${prnYear}BCS${String(n).padStart(4, '0')}`,
          name,
          classKey: k,
          status: r < 0.012 ? 'Inactive' : 'Active',
          email: '',
          batch: '',
        });
        count[k]++;
      }
      n++;
    }
  }

  out.sort((a, b) => a.prn.localeCompare(b.prn));
  // Lab batches: first half of the division is X1, second half X2.
  for (const k of CLASS_KEYS) {
    const list = out.filter((s) => s.classKey === k);
    const half = Math.floor(list.length / 2);
    list.forEach((s, i) => {
      if (!s.batch) s.batch = `${CLASSES[k].div}${i < half ? 1 : 2}`;
      s.email = `${s.prn.toLowerCase()}@${COLLEGE.emailDomain}`;
    });
  }

  out.forEach((s, i) => {
    s.id = i + 1;
    s.rollNumber = `ROLL-${String(i + 1).padStart(3, '0')}`;
    s.last4Prn = s.prn.slice(-4);
    s.classroomDisplay = `${s.last4Prn} — ${s.name}`;
  });

  return out;
}

export const SEED_STUDENTS: Student[] = build();

// ---------------------------------------------------------------------------
// Attendance to date (1 Aug – 20 Oct). In production this is computed server-side.
// ---------------------------------------------------------------------------

export interface SubjectStat { code: string; attended: number; conducted: number; pct: number }
export interface StudentStat { prn: string; subjects: SubjectStat[]; attended: number; conducted: number; pct: number }

/** Reference defaulters keep the subject-wise percentages shown in the designs. */
const PINNED_PCTS: Record<string, number[]> = {
  '2023BCS0428': [58, 66, 71],
  '2024BCS0416': [62, 70, 74],
  '2024BCS0446': [71, 64, 72],
  '2025BCS0433': [66, 73, 70],
  '2024BCS0441': [68, 71, 73],
  '2024BCS0437': [72, 69, 76],
  '2023BCS0415': [70, 74, 75],
  '2024BCS0421': [77, 68, 74],
  '2024BCS0452': [74, 72, 75],
  '2025BCS0468': [75, 71, 76],
  '2024BCS0458': [73, 75, 74],
  '2023BCS0477': [72, 77, 74],
};

/** Per-division profile: how many chronic absentees and where everyone else sits. */
const PROFILE: Record<string, { defaulters: number; low: [number, number]; ok: [number, number] }> = {
  'SY-A': { defaulters: 6, low: [62, 73], ok: [79, 96] },
  'SY-B': { defaulters: 7, low: [58, 73], ok: [77, 90] },
  'TY-A': { defaulters: 7, low: [63, 73], ok: [76.5, 86] },
  'TY-B': { defaulters: 14, low: [44, 66], ok: [76.5, 80] },
  'BT-A': { defaulters: 3, low: [65, 73], ok: [80, 97] },
  'BT-B': { defaulters: 10, low: [46, 66], ok: [76.5, 81] },
};

export function computeStats(students: Student[]): Record<string, StudentStat> {
  const rand = rng(75);
  const out: Record<string, StudentStat> = {};
  for (const k of CLASS_KEYS) {
    const info = CLASSES[k];
    const subjects = (REPORTED_SUBJECTS as Record<string, { code: string; conducted: number }[]>)[info.year] || REPORTED_SUBJECTS.TY;
    const active = students.filter((s) => s.classKey === k && s.status === 'Active');
    const pinned = active.filter((s) => PINNED_PCTS[s.prn]);
    const free = active.filter((s) => !PINNED_PCTS[s.prn]);
    const { defaulters, low, ok } = PROFILE[k] || { defaulters: 4, low: [60, 72] as [number, number], ok: [78, 92] as [number, number] };
    // Pick which unpinned students are the remaining defaulters, deterministically.
    const shuffled = [...free].sort(() => rand() - 0.5);
    const lowSet = new Set(shuffled.slice(0, Math.max(0, defaulters - pinned.length)).map((s) => s.prn));

    for (const s of active) {
      let pcts = PINNED_PCTS[s.prn];
      if (!pcts) {
        const [lo, hi] = lowSet.has(s.prn) ? low : ok;
        const target = lo + rand() * (hi - lo);
        const n1 = (rand() - 0.5) * 8;
        const n2 = (rand() - 0.5) * 8;
        pcts = [target + n1, target + n2, target - n1 - n2].map((p) => Math.min(100, Math.max(20, p)));
      }
      const subs = subjects.map((sub: { code: string; conducted: number }, i: number) => {
        const attended = Math.round((pcts[i] / 100) * sub.conducted);
        return { code: sub.code, attended, conducted: sub.conducted, pct: (attended / sub.conducted) * 100 };
      });
      const attended = subs.reduce((a: number, b: { attended: number }) => a + b.attended, 0);
      const conducted = subs.reduce((a: number, b: { conducted: number }) => a + b.conducted, 0);
      out[s.prn] = { prn: s.prn, subjects: subs, attended, conducted, pct: (attended / conducted) * 100 };
    }
  }
  return out;
}
