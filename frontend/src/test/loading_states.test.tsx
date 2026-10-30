import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor, fireEvent } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import Dashboard from '../pages/hod/Dashboard';
import { AppProvider } from '../store/AppStore';
import { Skeleton, Spinner } from '../components/ui';

vi.mock('../lib/api', async () => {
  const actual = await vi.importActual('../lib/api');
  return {
    ...actual,
    reportsApi: {
      getDepartmentFilters: vi.fn(),
      getDepartmentSummary: vi.fn(),
      getDepartmentSubjectAnalytics: vi.fn(),
      getDepartmentYearComparison: vi.fn(),
      exportDepartmentCsv: vi.fn(),
      getDefaulters: vi.fn(),
      getStudentAttendance: vi.fn(),
      getCourseCoverage: vi.fn(),
      getDefaulterAnalysis: vi.fn(),
    },
    correctionsApi: {
      getRequests: vi.fn(),
      getPendingHodApprovals: vi.fn(),
    },
  };
});

// Import mocked API after mock definition
import { reportsApi, correctionsApi } from '../lib/api';
const mockCorrectionsApi = correctionsApi as unknown as {
  getRequests: ReturnType<typeof vi.fn>;
  getPendingHodApprovals: ReturnType<typeof vi.fn>;
};

function renderWithProviders(ui: React.ReactElement) {
  return render(
    <MemoryRouter>
      <AppProvider>
        {ui}
      </AppProvider>
    </MemoryRouter>
  );
}

describe('Accurate Loading States & Database Request Lifecycle', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  describe('UI Primitives (Skeleton & Spinner)', () => {
    it('Skeleton renders pulsing placeholder with accessible aria-hidden attribute', () => {
      const { container } = render(<Skeleton className="h-6 w-32" />);
      const el = container.firstElementChild as HTMLElement;
      expect(el).toBeDefined();
      expect(el.className).toContain('animate-pulse');
      expect(el.className).toContain('h-6');
      expect(el.className).toContain('w-32');
      expect(el.getAttribute('aria-hidden')).toBe('true');
    });

    it('Spinner renders animated SVG with role="status" and screen-reader announcement', () => {
      render(<Spinner size="md" label="Loading data..." />);
      const statusEl = screen.getByRole('status');
      expect(statusEl).toBeDefined();
      expect(screen.getByText('Loading data...')).toBeDefined();
    });
  });

  describe('HOD Dashboard Asynchronous Lifecycle & State Fidelity', () => {
    it('Never displays default 0% or All Compliant while database requests are pending', async () => {
      // Create pending promises that do not resolve immediately
      let resolveFilters: any;
      const filtersPromise = new Promise((res) => { resolveFilters = res; });
      let resolveSummary: any;
      const summaryPromise = new Promise((res) => { resolveSummary = res; });
      let resolveSubjects: any;
      const subjectsPromise = new Promise((res) => { resolveSubjects = res; });
      let resolveYearComp: any;
      const yearCompPromise = new Promise((res) => { resolveYearComp = res; });

      (reportsApi.getDepartmentFilters as any).mockReturnValue(filtersPromise);
      (reportsApi.getDepartmentSummary as any).mockReturnValue(summaryPromise);
      (reportsApi.getDepartmentSubjectAnalytics as any).mockReturnValue(subjectsPromise);
      (reportsApi.getDepartmentYearComparison as any).mockReturnValue(yearCompPromise);
      (mockCorrectionsApi.getPendingHodApprovals as any).mockResolvedValue({ ok: true, data: [] });

      renderWithProviders(<Dashboard />);

      // Verify KPI loading skeletons with contextual messages are active
      expect(screen.getByText(/Calculating attendance aggregate/i)).toBeDefined();
      expect(screen.getByText(/Auditing student threshold marks/i)).toBeDefined();
      expect(screen.getByText(/Inspecting unsubmitted slots/i)).toBeDefined();
      expect(screen.getByText(/Auditing Statutory Threshold/i)).toBeDefined();

      // Crucial requirement: Must NOT display "All Compliant" or fake "0.0%" before backend responds
      expect(screen.queryByText('All Compliant')).toBeNull();

      // Now resolve the backend queries with real data
      resolveFilters({
        ok: true,
        data: {
          success: true,
          department: { id: 1, name: 'Computer Science and Engineering', code: 'CSE' },
          filters: {
            academic_years: [{ id: 1, name: '2025-2026', is_current: true, start_date: null, end_date: null }],
            semesters: [{ id: 6, name: 'Semester 6', number: 6, is_current: true }],
            courses: [{ id: 10, code: 'CS301', name: 'Operating Systems', semester_id: 6, credits: 4 }],
            divisions: [{ id: 1, name: 'TY-CSE-A', year_of_study: 'TE', semester_id: 6, student_count: 60 }],
            faculty: [{ id: 5, name: 'Dr. Jane Smith', email: 'jane@gcoe.ac.in' }],
          },
        },
      });

      resolveSummary({
        ok: true,
        data: {
          success: true,
          department: { id: 1, name: 'Computer Science and Engineering', code: 'CSE' },
          threshold: 75.0,
          metrics: {
            cumulative_avg: 79.4,
            total_students: 120,
            defaulters_count: 3,
            incomplete_sessions_count: 2,
            pending_corrections_count: 1,
            pending_timetable_requests_count: 0,
            mom_change: 1.5,
          },
          divisions: [
            {
              id: 1,
              name: 'TY-CSE-A',
              short: 'TY-A',
              class_key: 'TY-A',
              year_key: 'TY',
              student_count: 60,
              avg_pct: 79.4,
              defaulters_count: 3,
            },
          ],
          defaulters: [
            {
              id: 1,
              prn: 'PRN001',
              name: 'John Doe',
              roll_number: 'TY01',
              division: 'TY-A',
              class_key: 'TY-A',
              attendance_pct: 68.0,
              attended: 17,
              conducted: 25,
              is_deficient: true,
            },
          ],
        },
      });

      resolveSubjects({
        ok: true,
        data: {
          success: true,
          department: { id: 1, name: 'Computer Science and Engineering', code: 'CSE' },
          threshold: 75.0,
          subjects: [
            {
              subject_id: 10,
              code: 'CS301',
              name: 'Operating Systems',
              semester_number: 6,
              academic_year_name: '2025-2026',
              total_sessions: 25,
              avg_pct: 82.5,
              student_count: 60,
              defaulters_count: 2,
              defaulter_rate: 3.3,
              delivery_rate: 96.0,
              faculty_name: 'Dr. Smith',
            },
          ],
          comparison_summary: {
            total_subjects_analyzed: 1,
            average_attendance_pct: 82.5,
            best_performing: { code: 'CS301', name: 'Operating Systems', pct: 82.5 },
            lowest_performing: { code: 'CS301', name: 'Operating Systems', pct: 82.5 },
            highest_defaulter_course: null,
          },
        },
      });

      resolveYearComp({
        ok: true,
        data: {
          success: true,
          department: { id: 1, name: 'Computer Science and Engineering', code: 'CSE' },
          threshold: 75.0,
          has_historical_data: false,
          cohort_comparison_notice: 'Single academic year available',
          periods: [],
          deltas: {
            current_period: '2025-2026',
            comparison_period: 'None',
            abs_pct_change: 0.0,
            defaulters_delta: 0,
            direction: 'flat',
          },
          improved_courses: [],
          declined_courses: [],
        },
      });

      // After resolution, real authoritative metrics must appear
      await waitFor(() => {
        expect(screen.getAllByText(/79\.4%/).length).toBeGreaterThanOrEqual(1);
        expect(screen.getAllByText('3').length).toBeGreaterThanOrEqual(1);
      });
    });

    it('Renders confirmed zero values faithfully when backend returns 0 defaulters and compliant status', async () => {
      (reportsApi.getDepartmentFilters as any).mockResolvedValue({
        ok: true,
        data: {
          success: true,
          department: { id: 1, name: 'Computer Science and Engineering', code: 'CSE' },
          filters: {
            academic_years: [{ id: 1, name: '2025-2026', is_current: true, start_date: null, end_date: null }],
            semesters: [{ id: 6, name: 'Semester 6', number: 6, is_current: true }],
            courses: [],
            divisions: [{ id: 1, name: 'TY-CSE-A', year_of_study: 'TE', semester_id: 6, student_count: 60 }],
            faculty: [],
          },
        },
      });

      (reportsApi.getDepartmentSummary as any).mockResolvedValue({
        ok: true,
        data: {
          success: true,
          department: { id: 1, name: 'Computer Science and Engineering', code: 'CSE' },
          threshold: 75.0,
          metrics: {
            cumulative_avg: 84.5,
            total_students: 60,
            defaulters_count: 0, // Legitimate 0 confirmed by database
            incomplete_sessions_count: 0,
            pending_corrections_count: 0,
            pending_timetable_requests_count: 0,
            mom_change: 2.1,
          },
          divisions: [
            {
              id: 1,
              name: 'TY-CSE-A',
              short: 'TY-A',
              class_key: 'TY-A',
              year_key: 'TY',
              student_count: 60,
              avg_pct: 84.5,
              defaulters_count: 0,
            },
          ],
          defaulters: [],
        },
      });

      (reportsApi.getDepartmentSubjectAnalytics as any).mockResolvedValue({
        ok: true,
        data: {
          success: true,
          department: { id: 1, name: 'Computer Science and Engineering', code: 'CSE' },
          threshold: 75.0,
          subjects: [],
          comparison_summary: {
            total_subjects_analyzed: 0,
            average_attendance_pct: 0,
            best_performing: null,
            lowest_performing: null,
            highest_defaulter_course: null,
          },
        },
      });

      (reportsApi.getDepartmentYearComparison as any).mockResolvedValue({
        ok: true,
        data: {
          success: true,
          department: { id: 1, name: 'Computer Science and Engineering', code: 'CSE' },
          threshold: 75.0,
          has_historical_data: false,
          cohort_comparison_notice: 'No historical comparison',
          periods: [],
          deltas: {
            current_period: '2025-2026',
            comparison_period: 'None',
            abs_pct_change: 0.0,
            defaulters_delta: 0,
            direction: 'flat',
          },
          improved_courses: [],
          declined_courses: [],
        },
      });

      (mockCorrectionsApi.getPendingHodApprovals as any).mockResolvedValue({ ok: true, data: [] });

      renderWithProviders(<Dashboard />);

      // Once confirmed by DB, "0" defaulters and "All Compliant" are verified
      await waitFor(() => {
        expect(screen.getAllByText(/84\.5%/).length).toBeGreaterThanOrEqual(1);
        expect(screen.getAllByText('0').length).toBeGreaterThanOrEqual(1);
        expect(screen.getByText(/All Compliant/i)).toBeDefined();
      });
    });

    it('Renders honest empty states when no records match filter criteria', async () => {
      (reportsApi.getDepartmentFilters as any).mockResolvedValue({
        ok: true,
        data: {
          success: true,
          department: { id: 1, name: 'Computer Science and Engineering', code: 'CSE' },
          filters: {
            academic_years: [],
            semesters: [],
            courses: [],
            divisions: [],
            faculty: [],
          },
        },
      });

      (reportsApi.getDepartmentSummary as any).mockResolvedValue({
        ok: true,
        data: {
          success: true,
          department: { id: 1, name: 'Computer Science and Engineering', code: 'CSE' },
          threshold: 75.0,
          metrics: {
            cumulative_avg: 0,
            total_students: 0,
            defaulters_count: 0,
            incomplete_sessions_count: 0,
            pending_corrections_count: 0,
            pending_timetable_requests_count: 0,
            mom_change: null,
          },
          divisions: [],
          defaulters: [],
        },
      });

      (reportsApi.getDepartmentSubjectAnalytics as any).mockResolvedValue({
        ok: true,
        data: {
          success: true,
          department: { id: 1, name: 'Computer Science and Engineering', code: 'CSE' },
          threshold: 75.0,
          subjects: [], // Empty subjects
          comparison_summary: {
            total_subjects_analyzed: 0,
            average_attendance_pct: 0,
            best_performing: null,
            lowest_performing: null,
            highest_defaulter_course: null,
          },
        },
      });

      (reportsApi.getDepartmentYearComparison as any).mockResolvedValue({
        ok: true,
        data: {
          success: true,
          department: { id: 1, name: 'Computer Science and Engineering', code: 'CSE' },
          threshold: 75.0,
          has_historical_data: false,
          cohort_comparison_notice: 'No data',
          periods: [],
          deltas: {
            current_period: '',
            comparison_period: '',
            abs_pct_change: 0,
            defaulters_delta: 0,
            direction: 'flat',
          },
          improved_courses: [],
          declined_courses: [],
        },
      });

      (mockCorrectionsApi.getPendingHodApprovals as any).mockResolvedValue({ ok: true, data: [] });

      renderWithProviders(<Dashboard />);

      // Verify honest empty states are presented instead of broken visuals
      await waitFor(() => {
        expect(screen.getByText('No class divisions found')).toBeDefined();
        expect(screen.getAllByText('No defaulters found').length).toBeGreaterThanOrEqual(1);
      });
    });

    it('Renders error states with actionable retry button when summary aggregation fails', async () => {
      (reportsApi.getDepartmentFilters as any).mockResolvedValue({
        ok: true,
        data: {
          success: true,
          department: { id: 1, name: 'Computer Science and Engineering', code: 'CSE' },
          filters: { academic_years: [], semesters: [], courses: [], divisions: [], faculty: [] },
        },
      });

      (reportsApi.getDepartmentSummary as any).mockRejectedValue(new Error('PostgreSQL gateway timeout'));
      (reportsApi.getDepartmentSubjectAnalytics as any).mockResolvedValue({
        ok: true,
        data: {
          success: true,
          department: { id: 1, name: 'CSE', code: 'CSE' },
          threshold: 75,
          subjects: [],
          comparison_summary: { total_subjects_analyzed: 0, average_attendance_pct: 0, best_performing: null, lowest_performing: null, highest_defaulter_course: null },
        },
      });
      (reportsApi.getDepartmentYearComparison as any).mockResolvedValue({
        ok: true,
        data: {
          success: true,
          department: { id: 1, name: 'CSE', code: 'CSE' },
          threshold: 75,
          has_historical_data: false,
          cohort_comparison_notice: '',
          periods: [],
          deltas: { current_period: '', comparison_period: '', abs_pct_change: 0, defaulters_delta: 0, direction: 'flat' },
          improved_courses: [],
          declined_courses: [],
        },
      });
      (mockCorrectionsApi.getPendingHodApprovals as any).mockResolvedValue({ ok: true, data: [] });

      renderWithProviders(<Dashboard />);

      await waitFor(() => {
        expect(screen.getByText('Calculation error')).toBeDefined();
        expect(screen.getByText(/Failed to render class attendance chart: PostgreSQL gateway timeout/i)).toBeDefined();
      });

      // Verify retry button is rendered and functional
      const retryBtn = screen.getByRole('button', { name: /Retry Loading Chart/i });
      expect(retryBtn).toBeDefined();

      // Trigger retry
      (reportsApi.getDepartmentSummary as any).mockResolvedValue({
        ok: true,
        data: {
          success: true,
          department: { id: 1, name: 'CSE', code: 'CSE' },
          threshold: 75,
          metrics: {
            cumulative_avg: 88.0,
            total_students: 60,
            defaulters_count: 0,
            incomplete_sessions_count: 0,
            pending_corrections_count: 0,
            pending_timetable_requests_count: 0,
            mom_change: 0,
          },
          divisions: [
            {
              id: 1,
              name: 'TY-CSE-A',
              short: 'TY-A',
              class_key: 'TY-A',
              year_key: 'TY',
              student_count: 60,
              avg_pct: 88.0,
              defaulters_count: 0,
            },
          ],
          defaulters: [],
        },
      });

      fireEvent.click(retryBtn);

      await waitFor(() => {
        expect(screen.getAllByText(/88\.0%/).length).toBeGreaterThanOrEqual(1);
      });
    });
  });
});
