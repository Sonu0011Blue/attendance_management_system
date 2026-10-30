import { render, screen, fireEvent } from '@testing-library/react';
import { describe, it, expect, vi } from 'vitest';
import { MemoryRouter } from 'react-router-dom';
import FacultyTimetable, { getEntryDept, getEntryYearLevel, getDeptBadgeStyle } from '../pages/faculty/Timetable';
import type { WeekEntry } from '../lib/schedule';
import { AppProvider } from '../store/AppStore';

// Mock schedule module with realistic multi-department teaching entries
vi.mock('../lib/schedule', async () => {
  const actual = await vi.importActual('../lib/schedule');
  return {
    ...actual,
    facultyWeek: () => [
      {
        key: 'slot-1',
        date: '2026-10-20',
        day: 1,
        period: 0,
        type: 'theory',
        subject: 'CS603',
        facultyId: 'f-patil',
        classKey: 'TY-A',
        room: 'Room 204',
        departmentCode: 'CSE',
        departmentName: 'Computer Science and Engineering',
        academicYearLevel: 'TY',
        academicTerm: 'ODD',
      },
      {
        key: 'slot-2',
        date: '2026-10-20',
        day: 1,
        period: 2,
        type: 'theory',
        subject: 'MA101',
        facultyId: 'f-patil',
        classKey: 'FE-1',
        room: 'Room 206',
        departmentCode: 'FE',
        departmentName: 'First Year Engineering & Basic Sciences',
        academicYearLevel: 'FY',
        academicTerm: 'ODD',
      },
      {
        key: 'slot-3',
        date: '2026-10-21',
        day: 2,
        period: 4,
        type: 'lab',
        subject: 'AI551',
        facultyId: 'f-patil',
        classKey: 'AIDS-A',
        batch: 'B1',
        room: 'Lab 302',
        departmentCode: 'AIDS',
        departmentName: 'Artificial Intelligence and Data Science',
        academicYearLevel: 'TY',
        academicTerm: 'ODD',
      },
    ] as WeekEntry[],
  };
});

describe('Multi-Department Timetable Support & Cross-Branch Allocations', () => {
  it('correctly resolves department codes and names from WeekEntry metadata', () => {
    const cseEntry: WeekEntry = {
      key: '1', date: '2026-10-20', day: 0, period: 0, type: 'theory', subject: 'CS603',
      facultyId: 'f-1', classKey: 'TY-A', room: 'Room 204', departmentCode: 'CSE', departmentName: 'Computer Science'
    };
    const aidsEntry: WeekEntry = {
      key: '2', date: '2026-10-20', day: 0, period: 1, type: 'theory', subject: 'AI501',
      facultyId: 'f-1', classKey: 'AIDS-A', room: 'Room 206'
    };
    const feEntry: WeekEntry = {
      key: '3', date: '2026-10-20', day: 0, period: 2, type: 'theory', subject: 'MA101',
      facultyId: 'f-1', classKey: 'FE-1', room: 'Room 204'
    };

    expect(getEntryDept(cseEntry).code).toBe('CSE');
    expect(getEntryDept(aidsEntry).code).toBe('AIDS');
    expect(getEntryDept(feEntry).code).toBe('FE');
  });

  it('correctly maps academic year levels (FY, SY, TY, BT)', () => {
    const feEntry: WeekEntry = {
      key: '1', date: '2026-10-20', day: 0, period: 0, type: 'theory', subject: 'MA101',
      facultyId: 'f-1', classKey: 'FE-1', room: 'Room 204', academicYearLevel: 'FY'
    };
    const tyEntry: WeekEntry = {
      key: '2', date: '2026-10-20', day: 0, period: 1, type: 'theory', subject: 'AI501',
      facultyId: 'f-1', classKey: 'AIDS-A', room: 'Room 206'
    };

    expect(getEntryYearLevel(feEntry)).toBe('FY');
    expect(getEntryYearLevel(tyEntry)).toBe('TY');
  });

  it('provides distinctive semantic badge styling for different branches', () => {
    const aidsStyle = getDeptBadgeStyle('AIDS');
    const feStyle = getDeptBadgeStyle('FE');
    const cseStyle = getDeptBadgeStyle('CSE');

    expect(aidsStyle.badge).toContain('emerald');
    expect(feStyle.badge).toContain('amber');
    expect(cseStyle.badge).toContain('indigo');
  });

  it('renders cross-department header and allows filtering by department', () => {
    render(
      <MemoryRouter>
        <AppProvider>
          <FacultyTimetable />
        </AppProvider>
      </MemoryRouter>
    );

    // Cross-department banner indicates all teaching allocations
    expect(screen.getByText(/Cross-Department Teaching/i)).toBeTruthy();
    expect(screen.getAllByText(/AIDS • CSE • FE/i).length).toBeGreaterThanOrEqual(1);

    // Department filter options are rendered
    const deptFilter = screen.getByLabelText(/filter by department/i) as HTMLSelectElement;
    expect(deptFilter).toBeTruthy();
    expect(screen.getByText(/AIDS — Artificial Intelligence/i)).toBeTruthy();

    // Filter by AIDS
    fireEvent.change(deptFilter, { target: { value: 'AIDS' } });
    expect(deptFilter.value).toBe('AIDS');

    // Reset filters button appears and works
    const resetBtn = screen.getByRole('button', { name: /reset filters/i });
    expect(resetBtn).toBeTruthy();
    fireEvent.click(resetBtn);
    expect(deptFilter.value).toBe('ALL');
  });
});
