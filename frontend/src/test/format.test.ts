import { describe, it, expect } from 'vitest';
import { fmtPct, hoursBetween, cn, parseDate, fmtTime } from '../lib/format';

describe('Frontend Formatting & Statutory Calculations', () => {
  it('formats percentages to one decimal place with percent sign', () => {
    expect(fmtPct(75.0)).toBe('75.0%');
    expect(fmtPct(74.99)).toBe('75.0%');
    expect(fmtPct(74.94)).toBe('74.9%');
    expect(fmtPct(100)).toBe('100.0%');
  });

  it('calculates hours between timestamps correctly', () => {
    const start = new Date('2026-10-22T09:00:00');
    const end = new Date('2026-10-22T11:30:00');
    expect(hoursBetween(start, end)).toBeCloseTo(2.5, 1);
  });

  it('correctly parses ISO dates and DRF timestamps with microseconds and trailing Z', () => {
    const dateOnly = parseDate('2026-10-23');
    expect(dateOnly.getFullYear()).toBe(2026);
    expect(dateOnly.getMonth()).toBe(9); // 0-indexed October
    expect(dateOnly.getDate()).toBe(23);

    const fullTimestamp = parseDate('2026-10-23T14:30:45.678901Z');
    expect(fullTimestamp.getHours()).toBe(14);
    expect(fullTimestamp.getMinutes()).toBe(30);
    expect(fullTimestamp.getSeconds()).toBe(45);
    expect(fmtTime('2026-10-23T14:30:45.678901Z')).toBe('14:30');
  });

  it('merges class names cleanly avoiding duplicate classes', () => {
    const result = cn('text-sm', 'text-ink-900', false && 'hidden', 'text-sm');
    expect(result).toContain('text-sm');
    expect(result).toContain('text-ink-900');
    expect(result).not.toContain('hidden');
  });
});
