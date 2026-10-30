import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import {
  isValidInternalRoute,
  getRoleFallback,
  getTitleFromRoute,
  useContextualBack,
  getNavigationState,
} from '../lib/navigation';
import { AppProvider } from '../store/AppStore';
import MarkAttendance from '../pages/faculty/MarkAttendance';

// Test session from seed data
const TEST_SESSION_ID = 'ses-1020-mllab-tya';

describe('Contextual Navigation: Route Validation & Safety Invariants', () => {
  it('accepts valid internal paths and query strings', () => {
    expect(isValidInternalRoute('/faculty')).toBe(true);
    expect(isValidInternalRoute('/faculty/history?subject=CS651&completion=partial')).toBe(true);
    expect(isValidInternalRoute('/faculty/timetable?week=2026-W43')).toBe(true);
    expect(isValidInternalRoute('/hod/approvals')).toBe(true);
    expect(isValidInternalRoute('/office/register')).toBe(true);
    expect(isValidInternalRoute('/principal/defaulters?threshold=75')).toBe(true);
  });

  it('rejects external URLs, protocol tricks, and malicious payloads', () => {
    expect(isValidInternalRoute('https://evil.com')).toBe(false);
    expect(isValidInternalRoute('http://attacker.org/phish')).toBe(false);
    expect(isValidInternalRoute('//evil.com')).toBe(false);
    expect(isValidInternalRoute('/\\evil.com')).toBe(false);
    expect(isValidInternalRoute('javascript:alert(1)')).toBe(false);
    expect(isValidInternalRoute('data:text/html;base64,...')).toBe(false);
    expect(isValidInternalRoute('ftp://internal.repo')).toBe(false);
    expect(isValidInternalRoute('')).toBe(false);
    expect(isValidInternalRoute(null)).toBe(false);
    expect(isValidInternalRoute(undefined)).toBe(false);
    expect(isValidInternalRoute(12345)).toBe(false);
  });

  it('correctly maps roles to their standard fallback hubs', () => {
    expect(getRoleFallback('faculty')).toBe('/faculty');
    expect(getRoleFallback('hod')).toBe('/hod');
    expect(getRoleFallback('admin')).toBe('/admin');
    expect(getRoleFallback('principal')).toBe('/principal');
    expect(getRoleFallback('office')).toBe('/office');
    expect(getRoleFallback('platform')).toBe('/platform');
    expect(getRoleFallback(null)).toBe('/faculty');
    expect(getRoleFallback('unknown_role')).toBe('/faculty');
  });

  it('derives readable titles from route patterns', () => {
    expect(getTitleFromRoute('/faculty/history')).toBe('Lectures Archive');
    expect(getTitleFromRoute('/faculty/timetable')).toBe('Weekly Timetable');
    expect(getTitleFromRoute('/faculty')).toBe("Today's Schedule");
    expect(getTitleFromRoute('/hod/approvals')).toBe('Approval Queue');
    expect(getTitleFromRoute('/office/register')).toBe('Office Workspace');
    expect(getTitleFromRoute('/principal/defaulters')).toBe('Executive Dashboard');
  });

  it('getNavigationState packages current pathname, search, and scroll position', () => {
    const state = getNavigationState(
      { pathname: '/faculty/history', search: '?subject=CS651&page=2' },
      'Lectures Archive'
    );
    expect(state.from).toBe('/faculty/history?subject=CS651&page=2');
    expect(state.fromTitle).toBe('Lectures Archive');
    expect(typeof state.scrollY).toBe('number');
  });
});

describe('useContextualBack Hook In Isolation', () => {
  // Test harness component
  function DummyTarget() {
    const location = useLocation();
    const { backTarget, fromTitle, hasValidOrigin, goBack } = useContextualBack('/faculty');

    return (
      <div>
        <div data-testid="target">{backTarget}</div>
        <div data-testid="title">{fromTitle}</div>
        <div data-testid="has-valid">{String(hasValidOrigin)}</div>
        <div data-testid="current-path">{location.pathname}{location.search}</div>
        <button data-testid="back-button" onClick={() => goBack()}>Back</button>
      </div>
    );
  }

  function Destination({ label }: { label: string }) {
    const location = useLocation();
    return (
      <div>
        <div data-testid="dest-label">{label}</div>
        <div data-testid="dest-search">{location.search}</div>
        <div data-testid="dest-state">{JSON.stringify(location.state)}</div>
      </div>
    );
  }

  it('uses location.state.from when provided and passes scroll state', async () => {
    render(
      <MemoryRouter
        initialEntries={[
          {
            pathname: '/faculty/mark/test-id',
            state: { from: '/faculty/history?subject=CS651&completion=partial', fromTitle: 'Lectures Archive', scrollY: 420 },
          },
        ]}
      >
        <AppProvider>
          <Routes>
            <Route path="/faculty/mark/:id" element={<DummyTarget />} />
            <Route path="/faculty/history" element={<Destination label="History" />} />
          </Routes>
        </AppProvider>
      </MemoryRouter>
    );

    expect(screen.getByTestId('target').textContent).toBe('/faculty/history?subject=CS651&completion=partial');
    expect(screen.getByTestId('title').textContent).toBe('Lectures Archive');
    expect(screen.getByTestId('has-valid').textContent).toBe('true');

    fireEvent.click(screen.getByTestId('back-button'));

    await waitFor(() => {
      expect(screen.getByTestId('dest-label').textContent).toBe('History');
      expect(screen.getByTestId('dest-search').textContent).toBe('?subject=CS651&completion=partial');
      expect(screen.getByTestId('dest-state').textContent).toContain('"restoreScrollY":420');
    });
  });

  it('falls back to ?from= query parameter if state is not present', async () => {
    render(
      <MemoryRouter initialEntries={['/faculty/mark/test-id?from=/faculty/timetable?week=2026-W43']}>
        <AppProvider>
          <Routes>
            <Route path="/faculty/mark/:id" element={<DummyTarget />} />
            <Route path="/faculty/timetable" element={<Destination label="Timetable" />} />
          </Routes>
        </AppProvider>
      </MemoryRouter>
    );

    expect(screen.getByTestId('target').textContent).toBe('/faculty/timetable?week=2026-W43');
    expect(screen.getByTestId('title').textContent).toBe('Weekly Timetable');
    expect(screen.getByTestId('has-valid').textContent).toBe('true');

    fireEvent.click(screen.getByTestId('back-button'));

    await waitFor(() => {
      expect(screen.getByTestId('dest-label').textContent).toBe('Timetable');
      expect(screen.getByTestId('dest-search').textContent).toBe('?week=2026-W43');
    });
  });

  it('rejects malicious ?from=https://evil.com and defaults to fallback safely', async () => {
    render(
      <MemoryRouter initialEntries={['/faculty/mark/test-id?from=https://evil.com/phish']}>
        <AppProvider>
          <Routes>
            <Route path="/faculty/mark/:id" element={<DummyTarget />} />
            <Route path="/faculty" element={<Destination label="Faculty Home" />} />
          </Routes>
        </AppProvider>
      </MemoryRouter>
    );

    expect(screen.getByTestId('target').textContent).toBe('/faculty');
    expect(screen.getByTestId('has-valid').textContent).toBe('false');

    fireEvent.click(screen.getByTestId('back-button'));

    await waitFor(() => {
      expect(screen.getByTestId('dest-label').textContent).toBe('Faculty Home');
    });
  });

  it('defaults to role hub on direct navigation / fresh bookmark without state', async () => {
    render(
      <MemoryRouter initialEntries={['/faculty/mark/test-id']}>
        <AppProvider>
          <Routes>
            <Route path="/faculty/mark/:id" element={<DummyTarget />} />
            <Route path="/faculty" element={<Destination label="Faculty Home" />} />
          </Routes>
        </AppProvider>
      </MemoryRouter>
    );

    expect(screen.getByTestId('target').textContent).toBe('/faculty');
    expect(screen.getByTestId('has-valid').textContent).toBe('false');

    fireEvent.click(screen.getByTestId('back-button'));

    await waitFor(() => {
      expect(screen.getByTestId('dest-label').textContent).toBe('Faculty Home');
    });
  });
});

describe('MarkAttendance Context-Aware Back Navigation E2E In Vitest', () => {
  beforeEach(() => {
    localStorage.clear();
    vi.restoreAllMocks();
  });

  it('navigates back to Lectures Archive preserving query params when clean', async () => {
    render(
      <MemoryRouter
        initialEntries={[
          {
            pathname: `/faculty/mark/${TEST_SESSION_ID}`,
            state: { from: '/faculty/history?subject=CS651&completion=all', fromTitle: 'Lectures Archive' },
          },
        ]}
      >
        <AppProvider>
          <Routes>
            <Route path="/faculty/mark/:id" element={<MarkAttendance />} />
            <Route
              path="/faculty/history"
              element={<div data-testid="archive-screen">Lectures Archive Landed</div>}
            />
          </Routes>
        </AppProvider>
      </MemoryRouter>
    );

    // Wait for session to load
    await waitFor(() => {
      expect(screen.getByRole('heading', { name: /Machine Learning Lab/i })).toBeDefined();
    });

    // Inspect Back button title and aria-label
    const backBtn = screen.getByLabelText('Back to Lectures Archive');
    expect(backBtn).toBeDefined();
    expect(backBtn.getAttribute('title')).toBe('Back to Lectures Archive');

    // Click back button without making any changes (clean state)
    fireEvent.click(backBtn);

    // Verifies navigation landed on Lectures Archive
    await waitFor(() => {
      expect(screen.getByTestId('archive-screen').textContent).toBe('Lectures Archive Landed');
    });
  });

  it('navigates back to Weekly Timetable preserving week param when clean', async () => {
    render(
      <MemoryRouter
        initialEntries={[
          {
            pathname: `/faculty/mark/${TEST_SESSION_ID}`,
            state: { from: '/faculty/timetable?week=2026-W42', fromTitle: 'Weekly Timetable' },
          },
        ]}
      >
        <AppProvider>
          <Routes>
            <Route path="/faculty/mark/:id" element={<MarkAttendance />} />
            <Route
              path="/faculty/timetable"
              element={<div data-testid="timetable-screen">Weekly Timetable Landed</div>}
            />
          </Routes>
        </AppProvider>
      </MemoryRouter>
    );

    await waitFor(() => {
      expect(screen.getByRole('heading', { name: /Machine Learning Lab/i })).toBeDefined();
    });

    const backBtn = screen.getByLabelText('Back to Weekly Timetable');
    expect(backBtn).toBeDefined();

    fireEvent.click(backBtn);

    await waitFor(() => {
      expect(screen.getByTestId('timetable-screen').textContent).toBe('Weekly Timetable Landed');
    });
  });

  it('navigates back to originating page on Discard & Leave when dirty', async () => {
    render(
      <MemoryRouter
        initialEntries={[
          {
            pathname: `/faculty/mark/${TEST_SESSION_ID}`,
            state: { from: '/faculty/history?subject=CS651', fromTitle: 'Lectures Archive' },
          },
        ]}
      >
        <AppProvider>
          <Routes>
            <Route path="/faculty/mark/:id" element={<MarkAttendance />} />
            <Route
              path="/faculty/history"
              element={<div data-testid="archive-screen">Lectures Archive Landed</div>}
            />
          </Routes>
        </AppProvider>
      </MemoryRouter>
    );

    await waitFor(() => {
      expect(screen.getByRole('heading', { name: /Machine Learning Lab/i })).toBeDefined();
    });

    // Make an edit to mark it dirty
    const topicInput = screen.getByPlaceholderText(/Optional — e.g. SVM kernels/i);
    fireEvent.change(topicInput, { target: { value: 'Contextual Back Nav Test' } });

    // Click back button
    const backBtn = screen.getByLabelText('Back to Lectures Archive');
    fireEvent.click(backBtn);

    // Confirm dialog appears
    expect(screen.getByText('Unsaved Attendance Marks')).toBeDefined();

    // Click "Discard & Leave"
    const discardBtn = screen.getByRole('button', { name: /discard & leave/i });
    fireEvent.click(discardBtn);

    // Should return to Lectures Archive
    await waitFor(() => {
      expect(screen.getByTestId('archive-screen').textContent).toBe('Lectures Archive Landed');
    });
  });
});
