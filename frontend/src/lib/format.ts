import { NOW, DEFAULT_PERIODS as PERIODS } from '../lib/constants';

export const cn = (...parts: (string | false | null | undefined)[]) => parts.filter(Boolean).join(' ');

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const MONTHS_LONG = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const WEEKDAYS_LONG = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

const pad = (n: number) => String(n).padStart(2, '0');

/** Parse a local YYYY-MM-DD or ISO string safely (avoids the UTC shift of `new Date('2026-10-20')`). */
export function parseDate(iso?: string | null): Date {
  if (!iso || typeof iso !== 'string') return new Date();
  const [y, m, d] = iso.slice(0, 10).split('-').map(Number);
  if (!y || isNaN(y)) return new Date();
  if (iso.length > 10) {
    const parts = iso.slice(11).split(':');
    const hh = parseInt(parts[0] || '0', 10) || 0;
    const mm = parseInt(parts[1] || '0', 10) || 0;
    const ss = Math.floor(parseFloat(parts[2] || '0')) || 0;
    return new Date(y, m - 1, d || 1, hh, mm, ss);
  }
  return new Date(y, m - 1, d || 1);
}

export function toIsoDate(d: Date): string {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

export function toIsoDateTime(d: Date): string {
  return `${toIsoDate(d)}T${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
}

export function addDays(iso: string, n: number): string {
  const d = parseDate(iso);
  d.setDate(d.getDate() + n);
  return toIsoDate(d);
}

/** "Tue 20 Oct" */
export const fmtDayShort = (iso: string) => {
  const d = parseDate(iso);
  return `${WEEKDAYS[d.getDay()]} ${d.getDate()} ${MONTHS[d.getMonth()]}`;
};
/** "20 Oct" */
export const fmtDayMonth = (iso: string) => {
  const d = parseDate(iso);
  return `${d.getDate()} ${MONTHS[d.getMonth()]}`;
};
/** "20 Oct 2026" */
export const fmtDate = (iso: string) => `${fmtDayMonth(iso)} ${parseDate(iso).getFullYear()}`;
/** "Tuesday, 20 October 2026" */
export const fmtLongDate = (iso: string) => {
  const d = parseDate(iso);
  return `${WEEKDAYS_LONG[d.getDay()]}, ${d.getDate()} ${MONTHS_LONG[d.getMonth()]} ${d.getFullYear()}`;
};
export const weekdayLong = (iso: string) => WEEKDAYS_LONG[parseDate(iso).getDay()];
/** "11:05" */
export const fmtTime = (isoDateTime: string) => {
  const d = parseDate(isoDateTime);
  return `${pad(d.getHours())}:${pad(d.getMinutes())}`;
};
/** "20 Oct, 11:05" */
export const fmtDayTime = (isoDateTime?: string | null) => (isoDateTime ? `${fmtDayMonth(isoDateTime)}, ${fmtTime(isoDateTime)}` : '—');
/** "20 Oct 2026, 11:24:08" */
export const fmtStamp = (isoDateTime: string) => {
  const d = parseDate(isoDateTime);
  return `${fmtDate(isoDateTime)}, ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
};

export const fmtPct = (n: number) => `${n.toFixed(1)}%`;

/** Start datetime of a session period on a date. */
export function sessionStart(date: string, period: number): Date {
  const [h, m] = PERIODS[period].start.split(':').map(Number);
  const d = parseDate(date);
  d.setHours(h, m, 0, 0);
  return d;
}

export function hoursBetween(a: Date, b: Date) {
  return (b.getTime() - a.getTime()) / 36e5;
}

export const nowIso = () => toIsoDateTime(NOW);

/** Last four digits of a PRN — classroom screens never show the full PRN. */
export const prn4 = (prn?: string | null) => (prn && typeof prn === 'string' ? prn.slice(-4) : '••••');

/** Small deterministic PRNG (mulberry32) so mock data is stable between reloads. */
export function rng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function downloadFile(name: string, content: string, type: string) {
  const blob = new Blob([content], { type });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function toCsv(rows: (string | number)[][]): string {
  return rows
    .map((r) => r.map((c) => {
      const s = String(c);
      return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
    }).join(','))
    .join('\r\n');
}
