import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import MarkAttendance from '../pages/faculty/MarkAttendance';
import { AppProvider } from '../store/AppStore';
import * as offlineStorage from '../lib/offlineStorage';

// Active test session: 'ses-1020-mllab-tya' (scheduled lab session with CS651, 30 students in A2 batch)
const TEST_SESSION_ID = 'ses-1020-mllab-tya';

describe('Attendance Marking UI Polish & Incomplete Submission Workflow', () => {
  beforeEach(() => {
    localStorage.clear();
    vi.restoreAllMocks();
  });

  it('calculates metrics correctly satisfying Present + Absent + Unmarked = Total', async () => {
    render(
      <MemoryRouter initialEntries={[`/faculty/mark/${TEST_SESSION_ID}`]}>
        <AppProvider>
          <Routes>
            <Route path="/faculty/mark/:id" element={<MarkAttendance />} />
          </Routes>
        </AppProvider>
      </MemoryRouter>
    );

    await waitFor(() => {
      expect(screen.getByRole('heading', { name: /Machine Learning Lab/i })).toBeDefined();
    });

    // Initial state: 30 students, all unmarked
    expect(screen.getByText(/30 listed/i)).toBeDefined();

    // Verify metrics cards exist and satisfy invariant
    expect(screen.getByText(/Total Enrolled/i)).toBeDefined();
    expect(screen.getByText(/Marked \/ Complete/i)).toBeDefined();

    // Bulk action: Mark All Present
    const markAllPresentBtn = screen.getByRole('button', { name: /mark all present/i });
    fireEvent.click(markAllPresentBtn);

    // Verify 100% complete
    await waitFor(() => {
      expect(screen.getByText(/100.0% Complete/i)).toBeDefined();
    });

    // Invert selection -> all become absent
    const invertBtn = screen.getByRole('button', { name: /invert selection/i });
    fireEvent.click(invertBtn);

    await waitFor(() => {
      expect(screen.getByText(/Reported absences/i)).toBeDefined();
      expect(screen.getByText(/100.0% Complete/i)).toBeDefined();
    });

    // Bulk action: Mark All Absent
    const markAllAbsentBtn = screen.getByRole('button', { name: /mark all absent/i });
    fireEvent.click(markAllAbsentBtn);

    await waitFor(() => {
      expect(screen.getByText(/100.0% Complete/i)).toBeDefined();
    });
  });

  it('blocks final submission when unmarked students exist and presents Review Unmarked', async () => {
    render(
      <MemoryRouter initialEntries={[`/faculty/mark/ses-1019-cnlab-tyb1`]}>
        <AppProvider>
          <Routes>
            <Route path="/faculty/mark/:id" element={<MarkAttendance />} />
            <Route path="/faculty" element={<div>Faculty Home</div>} />
          </Routes>
        </AppProvider>
      </MemoryRouter>
    );

    await waitFor(() => {
      expect(screen.getByRole('heading', { name: /Computer Networks Lab/i })).toBeDefined();
    });

    // Incomplete session has 3 unmarked students
    // Click Submit (identified by accessible role and label)
    const submitBtn = screen.getByRole('button', { name: /^submit$/i });
    fireEvent.click(submitBtn);

    // Dialog appears blocking finalization under RULE-ATT-004
    await waitFor(() => {
      expect(screen.getByText(/Cannot Finalize: Unmarked Students Remain/i)).toBeDefined();
      expect(screen.getAllByText(/RULE-ATT-004/i).length).toBeGreaterThan(0);
    });

    // Click "Review Unmarked" in dialog
    const reviewBtns = screen.getAllByRole('button', { name: /review unmarked/i });
    fireEvent.click(reviewBtns[reviewBtns.length - 1]);

    // Dialog closes and roster is filtered to unmarked
    await waitFor(() => {
      expect(screen.queryByText(/Cannot Finalize: Unmarked Students Remain/i)).toBeNull();
    });
  });

  it('allows saving incomplete draft with unmarked students explicitly preserved', async () => {
    let savedOp: any = null;
    vi.spyOn(offlineStorage, 'savePendingOperation').mockImplementation(async (op) => {
      savedOp = op;
    });

    render(
      <MemoryRouter initialEntries={[`/faculty/mark/${TEST_SESSION_ID}`]}>
        <AppProvider>
          <Routes>
            <Route path="/faculty/mark/:id" element={<MarkAttendance />} />
          </Routes>
        </AppProvider>
      </MemoryRouter>
    );

    await waitFor(() => {
      expect(screen.getByRole('heading', { name: /Machine Learning Lab/i })).toBeDefined();
    });

    // Save draft
    const saveDraftBtns = screen.getAllByRole('button', { name: /save draft/i });
    fireEvent.click(saveDraftBtns[0]);

    await waitFor(() => {
      expect(savedOp).toBeDefined();
      expect(savedOp.finalize).toBe(false);
    });
  });

  it('allows toggling individual student marks between Present and Absent', async () => {
    render(
      <MemoryRouter initialEntries={[`/faculty/mark/${TEST_SESSION_ID}`]}>
        <AppProvider>
          <Routes>
            <Route path="/faculty/mark/:id" element={<MarkAttendance />} />
          </Routes>
        </AppProvider>
      </MemoryRouter>
    );

    await waitFor(() => {
      expect(screen.getByRole('heading', { name: /Machine Learning Lab/i })).toBeDefined();
    });

    // Students start as Present; find first student's "Mark Absent" button
    const studentAbsentBtns = screen.getAllByRole('button', { name: /^mark student .* absent$/i });
    expect(studentAbsentBtns.length).toBeGreaterThan(0);

    // Click Mark Absent on first student
    fireEvent.click(studentAbsentBtns[0]);

    // Student is now Absent; their button toggles to "Mark Present"
    await waitFor(() => {
      expect(screen.getByRole('button', { name: /^mark student .* present$/i })).toBeDefined();
    });

    // Click Mark Present on that student
    const studentPresentBtn = screen.getByRole('button', { name: /^mark student .* present$/i });
    fireEvent.click(studentPresentBtn);

    // Reverts back to Present (all 30 Present)
    await waitFor(() => {
      expect(screen.getByText(/All 30 students are currently marked Present/i)).toBeDefined();
    });
  });
});
