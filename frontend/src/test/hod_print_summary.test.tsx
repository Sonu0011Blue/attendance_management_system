import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import Dashboard from '../pages/hod/Dashboard';
import { DepartmentAttendanceSummaryReport } from '../pages/hod/DepartmentAttendanceSummaryReport';
import { AppProvider } from '../store/AppStore';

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

import { reportsApi } from '../lib/api';

const defaultFiltersState = {
  yearOfStudy: 'all',
  selectedAyId: '1',
  selectedSemId: '5',
  selectedDivId: 'all',
  selectedSubjId: 'all',
  selectedFacultyId: 'all',
  selectedStatus: 'all',
  datePreset: 'term',
  customStartDate: '',
  customEndDate: '',
  targetThreshold: 75.0,
};

const mockFilterOptions = {
  academic_years: [{ id: 1, name: '2025-2026', is_current: true, start_date: null, end_date: null }],
  semesters: [{ id: 5, label: 'Semester 5', number: 5, is_current: true }],
  subjects: [{ id: 101, code: 'CS301', name: 'Database Management Systems', credits: 4 }],
  divisions: [{ id: 1, label: 'TY-CSE-A', name: 'TY-CSE-A', year_of_study: 'TE' }, { id: 2, label: 'TY-CSE-B', name: 'TY-CSE-B', year_of_study: 'TE' }],
  faculty: [{ id: 1, full_name: 'Dr. Alan Turing', email: 'alan@gcoe.ac.in' }],
};

const mockDepartmentSummaryData = {
  success: true,
  department: {
    id: 1,
    name: 'Department of Computer Science & Engineering',
    code: 'CSE',
  },
  threshold: 75.0,
  metrics: {
    cumulative_avg: 78.4,
    total_students: 240,
    defaulters_count: 14,
    incomplete_sessions_count: 3,
    pending_corrections_count: 2,
    pending_timetable_requests_count: 1,
    mom_change: 2.3,
  },
  divisions: [
    {
      id: 1,
      name: 'TY-CSE-A',
      short: 'TY-A',
      class_key: 'TY-A',
      year_key: 'TE',
      student_count: 120,
      avg_pct: 82.5,
      defaulters_count: 5,
    },
    {
      id: 2,
      name: 'TY-CSE-B',
      short: 'TY-B',
      class_key: 'TY-B',
      year_key: 'TE',
      student_count: 120,
      avg_pct: 74.3,
      defaulters_count: 9,
    },
  ],
  action_items: {
    incomplete_by_faculty: [
      { faculty_id: 1, faculty_name: 'Dr. Alan Turing', incomplete_count: 3 },
    ],
    pending_corrections: [
      { id: 1, requested_by_name: 'Prof. Grace Hopper', reason: 'System timeout during entry', created_at: '2026-10-25T10:00:00Z' },
      { id: 2, requested_by_name: 'Dr. Alan Turing', reason: 'Student marked absent erroneously', created_at: '2026-10-26T11:00:00Z' },
    ],
    pending_tt_requests: [
      { id: 1, faculty_name: 'Dr. Alan Turing', type: 'SWAP', status: 'PENDING' },
    ],
  },
  defaulters: [],
};

const mockSubjectsAnalyticsData = {
  success: true,
  department_id: 1,
  threshold: 75.0,
  summary: {
    total_subjects: 2,
    average_attendance_pct: 77.5,
    high_attendance_subjects_count: 1,
    critical_defaulter_subjects_count: 1,
  },
  subjects: [
    {
      id: 101,
      code: 'CS301',
      name: 'Database Management Systems',
      semester_number: 5,
      assigned_faculty: ['Dr. Alan Turing'],
      sessions_conducted: 36,
      total_sessions: 40,
      enrolled_students: 120,
      attendance_pct: 81.2,
      completion_rate: 90.0,
      defaulters_count: 6,
    },
    {
      id: 102,
      code: 'CS302',
      name: 'Operating Systems',
      semester_number: 5,
      assigned_faculty: ['Prof. Grace Hopper'],
      sessions_conducted: 32,
      total_sessions: 40,
      enrolled_students: 120,
      attendance_pct: 73.8,
      completion_rate: 80.0,
      defaulters_count: 12,
    },
  ],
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

describe('HOD Professional Print Summary & Dedicated Report Document', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  describe('DepartmentAttendanceSummaryReport Component', () => {
    it('renders institution branding, title, department name and report metadata', () => {
      renderWithProviders(
        <DepartmentAttendanceSummaryReport
          summary={mockDepartmentSummaryData as any}
          subjectAnalytics={mockSubjectsAnalyticsData as any}
          filterOptions={mockFilterOptions as any}
          filters={defaultFiltersState}
          institutionName="Government College of Engineering, Kolhapur"
          shortName="GCOE Kolhapur"
        />
      );

      // Title & Department
      expect(screen.getByText('Department Attendance Summary Report')).toBeDefined();
      expect(screen.getAllByText(/Department of Computer Science & Engineering/i).length).toBeGreaterThanOrEqual(1);

      // Metadata items
      expect(screen.getByText(/2025-2026/)).toBeDefined();
      expect(screen.getByText(/Semester 5/)).toBeDefined();
    });

    it('renders Section A: Executive Attendance & Operations Summary with authoritative metrics', () => {
      renderWithProviders(
        <DepartmentAttendanceSummaryReport
          summary={mockDepartmentSummaryData as any}
          subjectAnalytics={mockSubjectsAnalyticsData as any}
          filterOptions={mockFilterOptions as any}
          filters={defaultFiltersState}
          institutionName="Government College of Engineering, Kolhapur"
        />
      );

      expect(screen.getByText(/Section A.*Executive/i)).toBeDefined();
      expect(screen.getAllByText('240').length).toBeGreaterThanOrEqual(1); // Total enrolled students
      expect(screen.getAllByText('68').length).toBeGreaterThanOrEqual(1); // Total sessions conducted across subjects (36 + 32)
      expect(screen.getAllByText('78.4%').length).toBeGreaterThanOrEqual(1); // Overall attendance pct
      expect(screen.getAllByText('14').length).toBeGreaterThanOrEqual(1); // Defaulters count
      expect(screen.getByText(/3 Sessions Pending Markings/i)).toBeDefined(); // Incomplete sessions
      expect(screen.getByText(/2 Requests Awaiting Review/i)).toBeDefined(); // Pending corrections
      expect(screen.getByText(/1 Requests Pending/i)).toBeDefined(); // Pending timetable swaps
    });

    it('renders Section B: Class & Division Attendance Performance table with compliance ratings', () => {
      renderWithProviders(
        <DepartmentAttendanceSummaryReport
          summary={mockDepartmentSummaryData as any}
          subjectAnalytics={mockSubjectsAnalyticsData as any}
          filterOptions={mockFilterOptions as any}
          filters={defaultFiltersState}
          institutionName="Government College of Engineering, Kolhapur"
        />
      );

      expect(screen.getByText(/Section B.*Class/i)).toBeDefined();
      expect(screen.getByText('TY-CSE-A')).toBeDefined();
      expect(screen.getByText('82.5%')).toBeDefined();
      expect(screen.getByText('Compliant')).toBeDefined();

      expect(screen.getByText('TY-CSE-B')).toBeDefined();
      expect(screen.getByText('74.3%')).toBeDefined();
      expect(screen.getByText(/Deficient/i)).toBeDefined();
    });

    it('renders Section C: Subject & Course-Wise Delivery & Attendance Summary table', () => {
      renderWithProviders(
        <DepartmentAttendanceSummaryReport
          summary={mockDepartmentSummaryData as any}
          subjectAnalytics={mockSubjectsAnalyticsData as any}
          filterOptions={mockFilterOptions as any}
          filters={defaultFiltersState}
          institutionName="Government College of Engineering, Kolhapur"
        />
      );

      expect(screen.getByText(/Section C.*Subject/i)).toBeDefined();
      expect(screen.getByText('CS301')).toBeDefined();
      expect(screen.getByText('Database Management Systems')).toBeDefined();
      expect(screen.getAllByText('Dr. Alan Turing').length).toBeGreaterThanOrEqual(1);
      expect(screen.getByText('81.2%')).toBeDefined();
      expect(screen.getByText('90.0%')).toBeDefined();

      expect(screen.getByText('CS302')).toBeDefined();
      expect(screen.getByText('Operating Systems')).toBeDefined();
      expect(screen.getAllByText('Prof. Grace Hopper').length).toBeGreaterThanOrEqual(1);
      expect(screen.getByText('73.8%')).toBeDefined();
      expect(screen.getByText('80.0%')).toBeDefined();
    });

    it('renders Section D: Department Operational & Statutory Follow-Up Items with active actions', () => {
      renderWithProviders(
        <DepartmentAttendanceSummaryReport
          summary={mockDepartmentSummaryData as any}
          subjectAnalytics={mockSubjectsAnalyticsData as any}
          filterOptions={mockFilterOptions as any}
          filters={defaultFiltersState}
          institutionName="Government College of Engineering, Kolhapur"
        />
      );

      expect(screen.getByText(/Section D.*Departmental/i)).toBeDefined();
      expect(screen.getAllByText(/Unsubmitted Lecture Marks/i).length).toBeGreaterThanOrEqual(1);
      expect(screen.getAllByText(/Attendance Correction/i).length).toBeGreaterThanOrEqual(1);
      expect(screen.getAllByText(/Timetable/i).length).toBeGreaterThanOrEqual(1);
    });

    it('renders Section E: Statutory Notes & Computation Methodology and Official Signatures block', () => {
      renderWithProviders(
        <DepartmentAttendanceSummaryReport
          summary={mockDepartmentSummaryData as any}
          subjectAnalytics={mockSubjectsAnalyticsData as any}
          filterOptions={mockFilterOptions as any}
          filters={defaultFiltersState}
          institutionName="Government College of Engineering, Kolhapur"
        />
      );

      // Statutory notes with rule citations
      expect(screen.getByText(/Section E.*Statutory/i)).toBeDefined();
      expect(screen.getAllByText(/RULE-ATT-001/i).length).toBeGreaterThanOrEqual(1);
      expect(screen.getAllByText(/RULE-ATT-002/i).length).toBeGreaterThanOrEqual(1);
      expect(screen.getAllByText(/RULE-ATT-003/i).length).toBeGreaterThanOrEqual(1);

      // Signatures block
      expect(screen.getByText('AMS Department Coordinator')).toBeDefined();
      expect(screen.getAllByText(/Head of Department/i).length).toBeGreaterThanOrEqual(1);
      expect(screen.getByText('Dean (Academics) / Principal')).toBeDefined();
    });
  });

  describe('HOD Dashboard Print Summary & Preview Workflow', () => {
    it('provides Preview Report modal and Print Summary invocation', async () => {
      (reportsApi.getDepartmentFilters as any).mockResolvedValue({
        ok: true,
        data: {
          department: { id: 1, name: 'Computer Science & Engineering', code: 'CSE' },
          filters: mockFilterOptions,
        },
      });
      (reportsApi.getDepartmentSummary as any).mockResolvedValue({
        ok: true,
        data: mockDepartmentSummaryData,
      });
      (reportsApi.getDepartmentSubjectAnalytics as any).mockResolvedValue({
        ok: true,
        data: mockSubjectsAnalyticsData,
      });
      (reportsApi.getDepartmentYearComparison as any).mockResolvedValue({
        ok: true,
        data: {
          department_name: 'Computer Science & Engineering',
          comparisons: [],
        },
      });

      const printSpy = vi.spyOn(window, 'print').mockImplementation(() => {});

      renderWithProviders(<Dashboard />);

      // Wait for data to load
      await waitFor(() => {
        expect(screen.getAllByText('TY-CSE-A').length).toBeGreaterThanOrEqual(1);
      });

      // Find "Preview Report" and "Print Summary" buttons
      const previewBtn = screen.getByRole('button', { name: /Preview Report/i });
      const printBtn = screen.getByRole('button', { name: /Print Summary/i });
      expect(previewBtn).toBeDefined();
      expect(printBtn).toBeDefined();

      // Click "Print Summary" -> triggers window.print()
      fireEvent.click(printBtn);
      expect(printSpy).toHaveBeenCalled();

      // Click "Preview Report" -> opens on-screen modal containing the dedicated report
      fireEvent.click(previewBtn);

      expect(screen.getByText(/HOD Print Summary Preview \(A4 Portrait\)/i)).toBeDefined();
      expect(screen.getAllByText(/Section A.*Executive/i).length).toBeGreaterThanOrEqual(1);
      expect(screen.getAllByText(/Section E.*Statutory/i).length).toBeGreaterThanOrEqual(1);

      // Modal has action buttons: Print / Save as PDF and Close Preview
      const modalPrintBtn = screen.getByRole('button', { name: /Print \/ Save as PDF/i });
      fireEvent.click(modalPrintBtn);
      expect(printSpy).toHaveBeenCalledTimes(2);

      const closeBtn = screen.getByRole('button', { name: /Close Preview/i });
      fireEvent.click(closeBtn);

      // Modal closed
      await waitFor(() => {
        expect(screen.queryByText(/HOD Print Summary Preview \(A4 Portrait\)/i)).toBeNull();
      });

      printSpy.mockRestore();
    });
  });
});
