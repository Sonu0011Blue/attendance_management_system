import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import MarkAttendance from '../pages/faculty/MarkAttendance';
import { AppProvider } from '../store/AppStore';
import * as offlineStorage from '../lib/offlineStorage';

// Active test session: 'ses-1020-mllab-tya' (scheduled lab session with CS651, 30 students in A2 batch, empty initial marks)
const NEW_TEST_SESSION_ID = 'ses-1020-mllab-tya';

describe('AMS Present by Default Attendance Workflow', () => {
  beforeEach(() => {
    localStorage.clear();
    vi.restoreAllMocks();
  });

  it('1. New session initializes 100% of enrolled students as Present by default', async () => {
    render(
      <MemoryRouter initialEntries={[`/faculty/mark/${NEW_TEST_SESSION_ID}`]}>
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

    // Verify 30 students listed and all are Present by default
    expect(screen.getByText(/30 listed/i)).toBeDefined();

    // Verify metrics: 30 Present, 0 Absent, 0 Unmarked, 100% Complete
    await waitFor(() => {
      expect(screen.getByText(/All 30 students are currently marked Present/i)).toBeDefined();
      expect(screen.getByText(/100\.0% Complete/i)).toBeDefined();
    });

    // Every student row should have a "Mark Absent" button
    const markAbsentBtns = screen.getAllByRole('button', { name: /^mark student .* absent$/i });
    expect(markAbsentBtns.length).toBe(30);
  });

  it('2. Marking an individual student Absent updates counts immediately and toggles action to Mark Present', async () => {
    render(
      <MemoryRouter initialEntries={[`/faculty/mark/${NEW_TEST_SESSION_ID}`]}>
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

    // Find first student's "Mark Absent" button
    const markAbsentBtns = screen.getAllByRole('button', { name: /^mark student .* absent$/i });
    fireEvent.click(markAbsentBtns[0]);

    // Verify immediate status update: 1 Absent, 29 Present, 100% Complete
    await waitFor(() => {
      expect(screen.getByText(/1 student marked Absent \(29 Present\)/i)).toBeDefined();
    });

    // That student's action button now says "Mark Present"
    const markPresentBtn = screen.getByRole('button', { name: /^mark student .* present$/i });
    expect(markPresentBtn).toBeDefined();

    // Reversing absence: click "Mark Present"
    fireEvent.click(markPresentBtn);

    // Verify restored back to 30 Present, 0 Absent
    await waitFor(() => {
      expect(screen.getByText(/All 30 students are currently marked Present/i)).toBeDefined();
    });
  });

  it('3. Marking three students Absent updates Present to 27 and Absent to 3', async () => {
    render(
      <MemoryRouter initialEntries={[`/faculty/mark/${NEW_TEST_SESSION_ID}`]}>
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

    const markAbsentBtns = screen.getAllByRole('button', { name: /^mark student .* absent$/i });
    // Mark first 3 students absent
    fireEvent.click(markAbsentBtns[0]);
    fireEvent.click(markAbsentBtns[1]);
    fireEvent.click(markAbsentBtns[2]);

    await waitFor(() => {
      expect(screen.getByText(/3 students marked Absent \(27 Present\)/i)).toBeDefined();
    });

    // Filter by Absentees pill
    const absenteesFilterBtn = screen.getByRole('button', { name: /absentees \(3\)/i });
    fireEvent.click(absenteesFilterBtn);

    // Filtered list should display exactly 3 listed students
    expect(screen.getByText(/3 listed/i)).toBeDefined();
  });

  it('4. Saving a draft with absentees persists the exact Absent selections without resetting', async () => {
    let savedOp: any = null;
    vi.spyOn(offlineStorage, 'savePendingOperation').mockImplementation(async (op) => {
      savedOp = op;
    });

    render(
      <MemoryRouter initialEntries={[`/faculty/mark/${NEW_TEST_SESSION_ID}`]}>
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

    // Mark first student absent
    const markAbsentBtns = screen.getAllByRole('button', { name: /^mark student .* absent$/i });
    fireEvent.click(markAbsentBtns[0]);

    // Save draft
    const saveDraftBtns = screen.getAllByRole('button', { name: /save draft/i });
    fireEvent.click(saveDraftBtns[0]);

    await waitFor(() => {
      expect(savedOp).toBeDefined();
      expect(savedOp.finalize).toBe(false);
      // Verify marks in payload contain the recorded absence
      const absentMarks = Object.values(savedOp.marksSnapshot || {}).filter((m) => m === 'absent');
      expect(absentMarks.length).toBe(1);
    });
  });

  it('5. Submitting attendance when all students are accounted for submits marks and navigates to dashboard', async () => {
    let submittedOp: any = null;
    vi.spyOn(offlineStorage, 'savePendingOperation').mockImplementation(async (op) => {
      submittedOp = op;
    });

    render(
      <MemoryRouter initialEntries={[`/faculty/mark/${NEW_TEST_SESSION_ID}`]}>
        <AppProvider>
          <Routes>
            <Route path="/faculty/mark/:id" element={<MarkAttendance />} />
            <Route path="/faculty" element={<div>Faculty Home Dashboard</div>} />
          </Routes>
        </AppProvider>
      </MemoryRouter>
    );

    await waitFor(() => {
      expect(screen.getByRole('heading', { name: /Machine Learning Lab/i })).toBeDefined();
    });

    // Click Submit
    const submitBtn = screen.getByRole('button', { name: /^submit$/i });
    fireEvent.click(submitBtn);

    // Navigates to faculty home dashboard
    await waitFor(() => {
      expect(screen.getByText('Faculty Home Dashboard')).toBeDefined();
    });
    expect(submittedOp).toBeDefined();
    expect(submittedOp.finalize).toBe(true);
  });
});
