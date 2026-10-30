import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor, fireEvent } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import Reports from '../pages/shared/Reports';
import { AppProvider } from '../store/AppStore';

vi.mock('../lib/api', async () => {
  const actual = await vi.importActual('../lib/api');
  return {
    ...actual,
    reportsApi: {
      getStatutoryFilters: vi.fn(),
      getStatutoryReport: vi.fn(),
      getStatutoryExportUrl: vi.fn().mockReturnValue('http://localhost:8000/api/v1/reports/statutory-export/'),
      downloadStatutoryExport: vi.fn().mockResolvedValue(true),
    },
  };
});

import { reportsApi } from '../lib/api';

const mockFiltersData = {
  departments: [
    { id: 2, name: 'Department of Computer Science & Engineering', code: 'CSE' },
    { id: 1, name: 'Department of Information Technology', code: 'IT' },
  ],
  programs: [
    { id: 1, name: 'B.Tech CSE', code: 'BTECH-CSE', department_id: 2 },
  ],
  academic_years: [
    { id: 1, name: '2026-2027', is_current: true },
  ],
  semesters: [
    { id: 1, semester_number: 5, name: 'Sem 5', program_id: 1, academic_year_id: 1 },
  ],
  divisions: [
    {
      id: 2,
      name: 'Division A',
      semester_id: 1,
      semester_number: 5,
      department_id: 2,
      department_code: 'CSE',
      academic_year_id: 1,
      label: 'BTECH-CSE Sem 5 — Division A',
    },
  ],
  subjects: [
    {
      id: 3,
      name: 'Machine Learning',
      code: 'CS601',
      department_id: 2,
      semester_id: 1,
      department_code: 'CSE',
    },
  ],
  term_start: '2026-08-01',
  term_end: '2026-10-31',
  default_threshold: 75.0,
  is_hod_locked: false,
  locked_department_id: null,
};

const mockSubjectReport = {
  report_type: 'subject',
  title: 'Subject-wise Attendance Report',
  subtitle: 'CS601 · Machine Learning · Prof. Faculty Computer Science (GCOEK)',
  institution_name: 'GOVERNMENT COLLEGE OF ENGINEERING, KOLHAPUR',
  institution_sub: '(An Autonomous Institute of Government of Maharashtra)',
  department_name: 'Department of Computer Science & Engineering',
  metadata: [
    { label: 'Class', value: 'BTECH-CSE Sem 5 — Division A' },
    { label: 'Semester', value: 'Sem 5 · 2026–27' },
    { label: 'Period', value: '01 Aug 2026 – 31 Oct 2026' },
    { label: 'Lectures Conducted', value: '20' },
  ],
  head: ['Sr', 'PRN', 'Name', 'Attended / Conducted', '%'],
  numeric_from: 3,
  rows: [
    { cells: ['1', '22060361240001', 'Aarav Sharma', '18 / 20', '90.0%'], low: false },
    { cells: ['2', '22060361240002', 'Vikram Chavan', '12 / 20', '60.0% *'], low: true },
  ],
  summary: [
    { label: 'Students', value: '2' },
    { label: 'Class average', value: '75.0%' },
    { label: 'Below 75%', value: '1', red: true },
    { label: 'Lowest', value: '60.0%' },
  ],
  kpis: {
    turnout_percentage: 75.0,
    scholars_tracked: 2,
    critical_defaulters: 1,
    compliance_status: 'COMPLIANT' as const,
  },
  signatures: [
    { name: 'Prof. Faculty Computer Science', role: 'Subject Teacher' },
    { name: 'Prof. HOD Computer Science', role: 'Head of Department' },
    { name: 'Dr. D. S. More', role: 'Principal' },
  ],
  empty_reason: null,
  file_base: 'Subject-wise_CS601_Division_A',
  statutory_threshold: 75.0,
};

const mockEmptyReport = {
  report_type: 'subject',
  title: 'Subject-wise Attendance Report',
  subtitle: 'Empty Test',
  institution_name: 'GOVERNMENT COLLEGE OF ENGINEERING, KOLHAPUR',
  institution_sub: '(An Autonomous Institute of Government of Maharashtra)',
  department_name: 'Department of Computer Science & Engineering',
  metadata: [{ label: 'Status', value: 'No Records' }],
  head: ['Sr', 'PRN', 'Name', 'Attended / Conducted', '%'],
  numeric_from: 3,
  rows: [],
  summary: [
    { label: 'Students', value: '0' },
    { label: 'Class average', value: '0.0%' },
    { label: 'Below 75%', value: '0' },
    { label: 'Lowest', value: '—' },
  ],
  kpis: {
    turnout_percentage: 0.0,
    scholars_tracked: 0,
    critical_defaulters: 0,
    compliance_status: 'COMPLIANT' as const,
  },
  signatures: [],
  empty_reason: 'No attendance records or enrolled students found matching the selected filters.',
  file_base: 'Empty_Report',
  statutory_threshold: 75.0,
};

function renderReports() {
  return render(
    <MemoryRouter>
      <AppProvider>
        <Reports />
      </AppProvider>
    </MemoryRouter>
  );
}

describe('AMS Principal Statutory Attendance Reports Page', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    (reportsApi.getStatutoryFilters as any).mockResolvedValue({
      ok: true,
      data: { success: true, data: mockFiltersData },
    });
    (reportsApi.getStatutoryReport as any).mockResolvedValue({
      ok: true,
      data: { success: true, data: mockSubjectReport },
    });
  });

  it('1. Fetches server filters and displays dynamic departments and classes', async () => {
    renderReports();

    await waitFor(() => {
      expect(reportsApi.getStatutoryFilters).toHaveBeenCalledTimes(1);
    });

    // Check Department options rendered
    expect(await screen.findByText('Department of Computer Science & Engineering (CSE)')).toBeDefined();

    // Check Class Division rendered
    expect(await screen.findByText('BTECH-CSE Sem 5 — Division A')).toBeDefined();
  });

  it('2. Renders authoritative KPI cards without Infinity% or NaN', async () => {
    renderReports();

    // Check Turnout Card
    await waitFor(() => {
      const elements = screen.getAllByText('75.0%');
      expect(elements.length).toBeGreaterThanOrEqual(1);
    });

    // Check Scholars Tracked
    expect(screen.getAllByText('2').length).toBeGreaterThanOrEqual(1);

    // Check Critical Defaulters
    expect(screen.getAllByText('1').length).toBeGreaterThanOrEqual(1);

    // Confirm Infinity does not appear on screen
    expect(screen.queryByText(/Infinity/i)).toBeNull();
    expect(screen.queryByText(/NaN/i)).toBeNull();
  });

  it('3. Renders live A4 sheet preview with real student names and attendance marks', async () => {
    renderReports();

    // Confirm student names appear in the preview table
    await waitFor(() => {
      expect(screen.getByText('Aarav Sharma')).toBeDefined();
      expect(screen.getByText('Vikram Chavan')).toBeDefined();
      expect(screen.getByText('22060361240001')).toBeDefined();
      expect(screen.getByText('18 / 20')).toBeDefined();
      expect(screen.getByText('90.0%')).toBeDefined();
    });

    // Lowest attendance metric in summary strip is 60.0% (NOT Infinity%)
    expect(screen.getByText('60.0%')).toBeDefined();
  });

  it('4. Handles empty dataset safely without throwing or rendering Infinity%', async () => {
    (reportsApi.getStatutoryReport as any).mockResolvedValue({
      ok: true,
      data: { success: true, data: mockEmptyReport },
    });

    renderReports();

    await waitFor(() => {
      expect(screen.getByText('No attendance records or enrolled students found matching the selected filters.')).toBeDefined();
    });

    // Verify Lowest displays '—' instead of 'Infinity%'
    expect(screen.getByText('—')).toBeDefined();
    expect(screen.queryByText(/Infinity/i)).toBeNull();
  });

  it('5. Invokes authoritative export with parity for PDF, Word DOCX, and CSV', async () => {
    renderReports();

    await waitFor(() => {
      expect(screen.getByText('Aarav Sharma')).toBeDefined();
    });

    // 1. Export PDF
    const pdfBtn = screen.getByRole('button', { name: /Print \/ PDF \(A4\)/i });
    fireEvent.click(pdfBtn);

    await waitFor(() => {
      expect(reportsApi.downloadStatutoryExport).toHaveBeenCalledWith(
        expect.objectContaining({ format: 'pdf', report_type: 'subject' }),
        'Subject-wise_CS601_Division_A.pdf'
      );
    });

    // 2. Export Word DOCX
    const docxBtn = screen.getByRole('button', { name: /Word \(DOCX\)/i });
    fireEvent.click(docxBtn);

    await waitFor(() => {
      expect(reportsApi.downloadStatutoryExport).toHaveBeenCalledWith(
        expect.objectContaining({ format: 'docx', report_type: 'subject' }),
        'Subject-wise_CS601_Division_A.docx'
      );
    });

    // 3. Export CSV
    const csvBtn = screen.getByRole('button', { name: /Excel \/ CSV/i });
    fireEvent.click(csvBtn);

    await waitFor(() => {
      expect(reportsApi.downloadStatutoryExport).toHaveBeenCalledWith(
        expect.objectContaining({ format: 'csv', report_type: 'subject' }),
        'Subject-wise_CS601_Division_A.csv'
      );
    });
  });

  it('6. Manages optional report visualizations with preview & export parity', async () => {
    const mockReportWithViz = {
      ...mockSubjectReport,
      include_visualizations: true,
      selected_charts: ['dept_comparison', 'trends'],
      visualizations: {
        department_comparison: [
          { id: 2, name: 'Computer Science', code: 'CSE', student_count: 60, average_attendance: 84.5, defaulters_count: 3, defaulter_percentage: 5.0, sessions_conducted: 24 },
        ],
        attendance_trend: [
          { period: '2026-10', label: 'Oct 2026', attendance_pct: 84.5, conducted_sessions: 24 },
        ],
        subject_comparison: [],
        defaulter_distribution: [],
      },
    };

    (reportsApi.getStatutoryReport as any).mockResolvedValue({
      ok: true,
      data: { success: true, data: mockReportWithViz },
    });

    renderReports();

    await waitFor(() => {
      expect(screen.getByText('Include Visualizations & Charts')).toBeDefined();
    });

    // Checkbox is unchecked by default
    const vizCheckbox = screen.getByRole('checkbox', { name: /Include Visualizations & Charts/i }) as HTMLInputElement;
    expect(vizCheckbox.checked).toBe(false);

    // Click to enable visualizations
    fireEvent.click(vizCheckbox);
    expect(vizCheckbox.checked).toBe(true);

    // Sub-checkboxes appear
    await waitFor(() => {
      expect(screen.getByText('Department Comparison Matrix')).toBeDefined();
      expect(screen.getByText('Periodic Attendance Trends')).toBeDefined();
    });

    // Preview displays the visualization section when data is present
    await waitFor(() => {
      expect(screen.getByText('Statutory Visual Analytics & Performance Trends')).toBeDefined();
      expect(screen.getByText(/Figure 1: Department Attendance Comparison/i)).toBeDefined();
    });

    // Export includes include_visualizations flag
    const pdfBtn = screen.getByRole('button', { name: /Print \/ PDF \(A4\)/i });
    fireEvent.click(pdfBtn);

    await waitFor(() => {
      expect(reportsApi.downloadStatutoryExport).toHaveBeenCalledWith(
        expect.objectContaining({
          format: 'pdf',
          include_visualizations: true,
        }),
        expect.any(String)
      );
    });
  });
});
