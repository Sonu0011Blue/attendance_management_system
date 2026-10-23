import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { ErrorBoundary } from '../components/ErrorBoundary';
import NotFound from '../pages/shared/NotFound';
import AccessDenied from '../pages/shared/AccessDenied';
import { useDocumentTitle } from '../lib/useDocumentTitle';
import { AppProvider, useApp } from '../store/AppStore';
import { AppLayout } from '../components/Shell';

// Component that throws to verify ErrorBoundary recovery
function CrashingComponent({ shouldThrow }: { shouldThrow: boolean }) {
  if (shouldThrow) {
    throw new Error('Simulated component crash');
  }
  return <div>Component rendered safely</div>;
}

// Test component to verify useDocumentTitle
function TitleTestComponent({ title }: { title: string }) {
  useDocumentTitle(title);
  return <div>Title test</div>;
}

describe('ErrorBoundary, 404, 403 and Accessibility Resilience', () => {
  const originalError = console.error;

  beforeEach(() => {
    // Suppress React boundary console noise during crash tests
    console.error = vi.fn();
  });

  afterEach(() => {
    console.error = originalError;
  });

  it('ErrorBoundary renders children normally when no exception is thrown', () => {
    render(
      <ErrorBoundary>
        <CrashingComponent shouldThrow={false} />
      </ErrorBoundary>
    );

    expect(screen.getByText('Component rendered safely')).toBeDefined();
  });

  it('ErrorBoundary catches errors and presents recovery controls without white screen', () => {
    render(
      <ErrorBoundary>
        <CrashingComponent shouldThrow={true} />
      </ErrorBoundary>
    );

    expect(screen.getByText('Something went wrong')).toBeDefined();
    expect(screen.getByText(/The Attendance Management System encountered an unexpected issue/i)).toBeDefined();
    expect(screen.getByRole('button', { name: /reload view/i })).toBeDefined();
    expect(screen.getByRole('button', { name: /go to home/i })).toBeDefined();
  });

  it('NotFound renders institutional 404 screen with navigation recovery', () => {
    render(
      <MemoryRouter>
        <AppProvider>
          <NotFound />
        </AppProvider>
      </MemoryRouter>
    );

    expect(screen.getByText('404 · NOT FOUND')).toBeDefined();
    expect(screen.getByText('Page Not Found')).toBeDefined();
    expect(screen.getByText(/The requested page or resource does not exist/i)).toBeDefined();
    expect(screen.getByRole('link')).toBeDefined();
  });

  it('AccessDenied renders institutional 403 screen with clear role restriction feedback', () => {
    render(
      <MemoryRouter>
        <AppProvider>
          <AccessDenied />
        </AppProvider>
      </MemoryRouter>
    );

    expect(screen.getByText('403 · ACCESS RESTRICTED')).toBeDefined();
    expect(screen.getByText('Access Restricted')).toBeDefined();
    expect(screen.getByText(/Your current account role does not have authorization/i)).toBeDefined();
    expect(screen.getByRole('link')).toBeDefined();
  });

  it('useDocumentTitle updates document title and restores it on unmount', () => {
    document.title = 'Default Title';
    const { unmount } = render(<TitleTestComponent title="Test Dashboard" />);

    expect(document.title).toBe('Test Dashboard | AMS Kolhapur');

    unmount();
    expect(document.title).toBe('Default Title');
  });

  it('In-app navigation is intercepted and guarded when hasUnsavedMarks is true', async () => {
    function TestConsumer() {
      const { setHasUnsavedMarks } = useApp();
      return (
        <div>
          <button type="button" onClick={() => setHasUnsavedMarks(true)}>Make Dirty</button>
        </div>
      );
    }

    render(
      <MemoryRouter initialEntries={['/faculty']}>
        <AppProvider>
          <AppLayout role="faculty" />
          <TestConsumer />
        </AppProvider>
      </MemoryRouter>
    );

    // Make state dirty
    const dirtyBtn = screen.getByText('Make Dirty');
    fireEvent.click(dirtyBtn);

    // Click navigation item (e.g. Timetable)
    const timetableLinks = screen.getAllByRole('link', { name: /timetable/i });
    fireEvent.click(timetableLinks[0]);

    // In-app navigation guard Dialog should now be open
    expect(screen.getByText('Unsaved Attendance Marks')).toBeDefined();
    expect(screen.getByText(/You have unsaved changes on the attendance roster/i)).toBeDefined();
    expect(screen.getByRole('button', { name: /stay & keep marking/i })).toBeDefined();
    expect(screen.getByRole('button', { name: /discard & leave/i })).toBeDefined();
  });
});
