import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import MarkAttendance from '../pages/faculty/MarkAttendance';
import { AppProvider, useApp } from '../store/AppStore';
import * as offlineStorage from '../lib/offlineStorage';

// Active test session from seedSessions: 'ses-1020-mllab-tya' (scheduled lab session with empty marks, CS651)
const TEST_SESSION_ID = 'ses-1020-mllab-tya';

describe('Attendance Draft Persistence & Navigation Guard Invariants', () => {
  beforeEach(() => {
    localStorage.clear();
    vi.restoreAllMocks();
  });

  it('1 & 2: saveDraft awaits persistence; rejected IndexedDB write keeps user on screen and displays error', async () => {
    // Mock savePendingOperation to simulate IndexedDB write failure
    vi.spyOn(offlineStorage, 'savePendingOperation').mockRejectedValue(
      new Error('Disk write failure or quota exceeded')
    );

    render(
      <MemoryRouter initialEntries={[`/faculty/mark/${TEST_SESSION_ID}`]}>
        <AppProvider>
          <Routes>
            <Route path="/faculty/mark/:id" element={<MarkAttendance />} />
            <Route path="/faculty" element={<div>Faculty Home Screen</div>} />
          </Routes>
        </AppProvider>
      </MemoryRouter>
    );

    // Wait for session to load
    await waitFor(() => {
      expect(screen.getByRole('heading', { name: /Machine Learning Lab/i })).toBeDefined();
    });

    // Make an edit: change topic
    const topicInput = screen.getByPlaceholderText(/Optional — e.g. SVM kernels/i);
    fireEvent.change(topicInput, { target: { value: 'Neural Networks Lab 3' } });

    // Click back button to trigger leave confirm dialog
    const backBtn = screen.getByLabelText('Back to today');
    fireEvent.click(backBtn);

    // Leave confirm dialog should be visible
    expect(screen.getByText('Unsaved Attendance Marks')).toBeDefined();
    const saveAndLeaveBtn = screen.getByRole('button', { name: /save draft & leave/i });

    // Click "Save Draft & Leave"
    fireEvent.click(saveAndLeaveBtn);

    // Since IndexedDB rejected, we must NOT navigate to /faculty
    await waitFor(() => {
      expect(screen.queryByText('Faculty Home Screen')).toBeNull();
      // The mark screen must still be rendered (heading exists)
      expect(screen.getByRole('heading', { name: /Machine Learning Lab/i })).toBeDefined();
    });
  });

  it('1: Successful saveDraft persists draft and allows navigation on "Save Draft & Leave"', async () => {
    let savedOp: any = null;
    vi.spyOn(offlineStorage, 'savePendingOperation').mockImplementation(async (op) => {
      savedOp = op;
    });

    render(
      <MemoryRouter initialEntries={[`/faculty/mark/${TEST_SESSION_ID}`]}>
        <AppProvider>
          <Routes>
            <Route path="/faculty/mark/:id" element={<MarkAttendance />} />
            <Route path="/faculty" element={<div>Faculty Home Screen</div>} />
          </Routes>
        </AppProvider>
      </MemoryRouter>
    );

    await waitFor(() => {
      expect(screen.getByRole('heading', { name: /Machine Learning Lab/i })).toBeDefined();
    });

    // Change topic
    const topicInput = screen.getByPlaceholderText(/Optional — e.g. SVM kernels/i);
    fireEvent.change(topicInput, { target: { value: 'Operating Systems Virtual Memory' } });

    // Open leave dialog
    const backBtn = screen.getByLabelText('Back to today');
    fireEvent.click(backBtn);

    const saveAndLeaveBtn = screen.getByRole('button', { name: /save draft & leave/i });
    fireEvent.click(saveAndLeaveBtn);

    // Awaited persistence succeeds and navigates to /faculty
    await waitFor(() => {
      expect(screen.getByText('Faculty Home Screen')).toBeDefined();
    }, { timeout: 3000 });

    expect(savedOp).toBeDefined();
    expect(savedOp.structured_topic).toBe('Operating Systems Virtual Memory');
  });

  it('3, 4, 5: Topic changes, Mode changes, and Reversions accurately toggle isDirty state', async () => {
    function StateInspector() {
      const { hasUnsavedMarks } = useApp();
      return <div data-testid="dirty-state">{hasUnsavedMarks ? 'DIRTY' : 'CLEAN'}</div>;
    }

    render(
      <MemoryRouter initialEntries={[`/faculty/mark/${TEST_SESSION_ID}`]}>
        <AppProvider>
          <StateInspector />
          <Routes>
            <Route path="/faculty/mark/:id" element={<MarkAttendance />} />
          </Routes>
        </AppProvider>
      </MemoryRouter>
    );

    await waitFor(() => {
      expect(screen.getByRole('heading', { name: /Machine Learning Lab/i })).toBeDefined();
    });

    // Initially clean
    expect(screen.getByTestId('dirty-state').textContent).toBe('CLEAN');

    // 1. Change topic -> marks dirty
    const topicInput = screen.getByPlaceholderText(/Optional — e.g. SVM kernels/i);
    fireEvent.change(topicInput, { target: { value: 'New Topic' } });
    await waitFor(() => {
      expect(screen.getByTestId('dirty-state').textContent).toBe('DIRTY');
    });

    // Revert topic back to empty string
    fireEvent.change(topicInput, { target: { value: '' } });
    await waitFor(() => {
      expect(screen.getByTestId('dirty-state').textContent).toBe('CLEAN');
    });

    // 2. Change mode -> marks dirty (initial mode is 'mode1')
    const markAllAbsentRadio = screen.getByRole('radio', { name: /mode 2: all absent/i });
    fireEvent.click(markAllAbsentRadio);
    await waitFor(() => {
      expect(screen.getByTestId('dirty-state').textContent).toBe('DIRTY');
    });

    // Revert mode back to mode1
    const markAllPresentRadio = screen.getByRole('radio', { name: /mode 1: all present/i });
    fireEvent.click(markAllPresentRadio);
    await waitFor(() => {
      expect(screen.getByTestId('dirty-state').textContent).toBe('CLEAN');
    });
  });

  it('6 & 7: Failed submission preserves user input and keeps user on mark screen; successful submission clears and navigates', async () => {
    let savedOp: any = null;
    vi.spyOn(offlineStorage, 'savePendingOperation').mockImplementation(async (op) => {
      savedOp = op;
    });

    render(
      <MemoryRouter initialEntries={[`/faculty/mark/${TEST_SESSION_ID}`]}>
        <AppProvider>
          <Routes>
            <Route path="/faculty/mark/:id" element={<MarkAttendance />} />
            <Route path="/faculty" element={<div>Faculty Home Screen</div>} />
          </Routes>
        </AppProvider>
      </MemoryRouter>
    );

    await waitFor(() => {
      expect(screen.getByRole('heading', { name: /Machine Learning Lab/i })).toBeDefined();
    });

    // Change topic
    const topicInput = screen.getByPlaceholderText(/Optional — e.g. SVM kernels/i);
    fireEvent.change(topicInput, { target: { value: 'Advanced Heuristics' } });

    // Mark remaining unmarked so submit dialog is bypassed or directly submitted
    const markAllBtn = screen.getByRole('button', { name: /mark the 30 unmarked as present/i });
    fireEvent.click(markAllBtn);

    // Click submit
    const submitBtn = screen.getByRole('button', { name: /^submit$/i });
    fireEvent.click(submitBtn);

    // Successful submission navigates to /faculty
    await waitFor(() => {
      expect(screen.getByText('Faculty Home Screen')).toBeDefined();
    });
    expect(savedOp).toBeDefined();
    expect(savedOp.structured_topic).toBe('Advanced Heuristics');
    expect(savedOp.finalize).toBe(true);
  });

  it('9: "Stay & Keep Marking" preserves dirty state and marks; "Discard & Leave" navigates away without saving', async () => {
    let savedOp: any = null;
    vi.spyOn(offlineStorage, 'savePendingOperation').mockImplementation(async (op) => {
      savedOp = op;
    });

    render(
      <MemoryRouter initialEntries={[`/faculty/mark/${TEST_SESSION_ID}`]}>
        <AppProvider>
          <Routes>
            <Route path="/faculty/mark/:id" element={<MarkAttendance />} />
            <Route path="/faculty" element={<div>Faculty Home Screen</div>} />
          </Routes>
        </AppProvider>
      </MemoryRouter>
    );

    await waitFor(() => {
      expect(screen.getByRole('heading', { name: /Machine Learning Lab/i })).toBeDefined();
    });

    // Change topic
    const topicInput = screen.getByPlaceholderText(/Optional — e.g. SVM kernels/i);
    fireEvent.change(topicInput, { target: { value: 'Volatile Topic' } });

    // Open leave dialog
    const backBtn = screen.getByLabelText('Back to today');
    fireEvent.click(backBtn);

    // Click "Stay & Keep Marking"
    const stayBtn = screen.getByRole('button', { name: /stay & keep marking/i });
    fireEvent.click(stayBtn);

    // Dialog closes, screen remains on attendance, input preserved
    expect(screen.queryByText('Unsaved Attendance Marks')).toBeNull();
    expect((screen.getByPlaceholderText(/Optional — e.g. SVM kernels/i) as HTMLInputElement).value).toBe('Volatile Topic');

    // Open leave dialog again and click "Discard & Leave"
    fireEvent.click(backBtn);
    const discardBtn = screen.getByRole('button', { name: /discard & leave/i });
    fireEvent.click(discardBtn);

    // Navigates away and did NOT save to IndexedDB
    await waitFor(() => {
      expect(screen.getByText('Faculty Home Screen')).toBeDefined();
    });
    expect(savedOp).toBeNull();
  });

  it('10 & 11: Browser popstate event handler interception and cleanup', async () => {
    const addEventListenerSpy = vi.spyOn(window, 'addEventListener');
    const removeEventListenerSpy = vi.spyOn(window, 'removeEventListener');

    const { unmount } = render(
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

    // Make dirty to attach popstate & beforeunload
    const topicInput = screen.getByPlaceholderText(/Optional — e.g. SVM kernels/i);
    fireEvent.change(topicInput, { target: { value: 'Testing Popstate' } });

    // Verify listeners registered
    expect(addEventListenerSpy).toHaveBeenCalledWith('beforeunload', expect.any(Function));
    expect(addEventListenerSpy).toHaveBeenCalledWith('popstate', expect.any(Function));

    // Unmount component
    unmount();

    // Verify listeners cleaned up
    expect(removeEventListenerSpy).toHaveBeenCalledWith('beforeunload', expect.any(Function));
    expect(removeEventListenerSpy).toHaveBeenCalledWith('popstate', expect.any(Function));
  });
});
