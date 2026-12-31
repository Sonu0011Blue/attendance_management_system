import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { AppProvider } from '../store/AppStore';
import StudentDirectory from '../pages/office/StudentDirectory';
import StudentProfile from '../pages/shared/students/StudentProfile';
import { studentsApi, escalationsApi, type StudentProfileData, type StudentTimelineResponse, type StudentFilterOptions } from '../lib/api';

const mockStudents = [
  {
    id: 1,
    roll_number: 'IT-01',
    classroom_display: '5001 — Aarav Sharma',
    last_4_prn: '5001',
    prn: '23060361245001',
    full_name: 'Aarav Sharma',
    status: 'ACTIVE',
    division: 1,
    division_name: 'Division A',
    department_name: 'Information Technology',
    department_code: 'IT',
    program_name: 'B.Tech IT',
    semester_number: 5,
    academic_year_name: '2026-2027',
    batch: 'B1',
    attendance_summary: {
      overall_percentage: 84.5,
      total_conducted: 40,
      total_attended: 34,
      total_absent: 6,
      statutory_threshold: 75.0,
      is_deficient: false,
      risk_category: 'COMPLIANT' as const,
    },
  },
  {
    id: 2,
    roll_number: 'IT-02',
    classroom_display: '5002 — Bhavna Kulkarni',
    last_4_prn: '5002',
    prn: '23060361245002',
    full_name: 'Bhavna Kulkarni',
    status: 'ACTIVE',
    division: 1,
    division_name: 'Division A',
    department_name: 'Information Technology',
    department_code: 'IT',
    program_name: 'B.Tech IT',
    semester_number: 5,
    academic_year_name: '2026-2027',
    batch: 'B1',
    attendance_summary: {
      overall_percentage: 77.0,
      total_conducted: 40,
      total_attended: 31,
      total_absent: 9,
      statutory_threshold: 75.0,
      is_deficient: false,
      risk_category: 'WARNING' as const,
    },
  },
  {
    id: 3,
    roll_number: 'IT-03',
    classroom_display: '5003 — Chetan Patil',
    last_4_prn: '5003',
    prn: '23060361245003',
    full_name: 'Chetan Patil',
    status: 'ACTIVE',
    division: 2,
    division_name: 'Division B',
    department_name: 'Information Technology',
    department_code: 'IT',
    program_name: 'B.Tech IT',
    semester_number: 5,
    academic_year_name: '2026-2027',
    batch: 'B2',
    attendance_summary: {
      overall_percentage: 62.5,
      total_conducted: 40,
      total_attended: 25,
      total_absent: 15,
      statutory_threshold: 75.0,
      is_deficient: true,
      risk_category: 'DEFAULTER' as const,
    },
  },
];

const mockFilterOptions: StudentFilterOptions = {
  success: true,
  academic_years: [{ id: 1, name: '2026-2027', is_current: true }],
  departments: [{ id: 1, code: 'IT', name: 'Information Technology' }],
  programs: [{ id: 1, code: 'BTECH-IT', name: 'B.Tech IT', department_id: 1 }],
  semesters: [{ id: 1, semester_number: 5, term_type: 'ODD', is_current: true, program_id: 1, academic_year_id: 1 }],
  divisions: [
    { id: 1, name: 'Division A', semester_id: 1 },
    { id: 2, name: 'Division B', semester_id: 1 },
  ],
  batches: ['B1', 'B2', 'B3'],
  statuses: ['ACTIVE', 'INACTIVE', 'ARCHIVED'],
  risk_categories: [
    { value: 'ALL', label: 'All Risk Categories' },
    { value: 'DEFAULTER', label: 'Statutory Defaulter (< 75%)' },
    { value: 'WARNING', label: 'Warning / At-Risk (75% - 79.99%)' },
    { value: 'COMPLIANT', label: 'Compliant (≥ 80%)' },
  ],
};

const mockProfileData: StudentProfileData = {
  success: true,
  student: {
    id: 1,
    roll_number: 'IT-01',
    prn: '23060361245001',
    full_prn: '23060361245001',
    last_4_prn: '5001',
    classroom_display: '5001 — Aarav Sharma',
    full_name: 'Aarav Sharma',
    official_email: 'aarav.s@college.edu',
    parent_name: 'Ramesh Sharma',
    parent_email: 'ramesh.sharma@example.com',
    parent_phone: '+91 98765 11111',
    division_id: 1,
    division_name: 'Division A',
    batch: 'B1',
    status: 'ACTIVE',
    department_id: 1,
    department_name: 'Information Technology',
    department_code: 'IT',
    program_id: 1,
    program_name: 'B.Tech IT',
    program_code: 'BTECH-IT',
    semester_id: 1,
    semester_number: 5,
    term_type: 'ODD',
    academic_year_id: 1,
    academic_year_name: '2026-2027',
  },
  overall_metrics: {
    total_scheduled: 45,
    total_conducted: 40,
    total_attended: 34,
    total_absent: 5,
    total_unmarked: 1,
    overall_percentage: 87.18,
    theory_conducted: 30,
    theory_attended: 26,
    theory_percentage: 86.67,
    lab_conducted: 10,
    lab_attended: 8,
    lab_percentage: 80.0,
    statutory_threshold: 75.0,
    warning_threshold: 80.0,
    is_deficient: false,
    risk_category: 'COMPLIANT',
    consecutive_needed_for_75: 0,
    buffer_can_miss: 4,
  },
  subject_breakdown: [
    {
      subject_id: 101,
      subject_code: 'CS501',
      subject_name: 'Database Management Systems',
      subject_type: 'THEORY',
      faculty_name: 'Dr. V. K. Verma',
      faculty_email: 'v.verma@college.edu',
      total_scheduled: 25,
      total_conducted: 22,
      attended: 20,
      absent: 2,
      unmarked: 0,
      attendance_percentage: 90.91,
      is_deficient: false,
      risk_category: 'COMPLIANT',
      last_attended_date: '2026-10-24',
      last_missed_date: '2026-10-10',
      recent_sessions: [
        { session_date: '2026-10-24', status: 'PRESENT', session_type: 'THEORY' },
        { session_date: '2026-10-22', status: 'PRESENT', session_type: 'THEORY' },
      ],
    },
    {
      subject_id: 102,
      subject_code: 'CS502',
      subject_name: 'DBMS Laboratory',
      subject_type: 'LAB',
      faculty_name: 'Dr. V. K. Verma',
      faculty_email: 'v.verma@college.edu',
      total_scheduled: 10,
      total_conducted: 8,
      attended: 6,
      absent: 2,
      unmarked: 0,
      attendance_percentage: 75.0,
      is_deficient: false,
      risk_category: 'WARNING',
      last_attended_date: '2026-10-20',
      last_missed_date: '2026-10-06',
      recent_sessions: [
        { session_date: '2026-10-20', status: 'PRESENT', session_type: 'LAB' },
      ],
    },
  ],
  weekly_trends: [
    { week_label: 'W/C 01 Oct', start_date: '2026-10-01', conducted: 8, attended: 7, percentage: 87.5 },
    { week_label: 'W/C 08 Oct', start_date: '2026-10-08', conducted: 8, attended: 6, percentage: 75.0 },
  ],
  enrollment_history: [
    {
      id: 1,
      academic_year: '2026-2027',
      division_id: 1,
      division_name: 'Division A',
      start_date: '2026-07-01',
      end_date: null,
      is_current: true,
    },
  ],
  corrections_summary: [
    {
      id: 5,
      session_id: 105,
      session_date: '2026-10-10',
      subject_code: 'CS501',
      subject_name: 'Database Management Systems',
      original_status: 'ABSENT',
      new_status: 'PRESENT',
      reason: 'On-duty participation in inter-college coding competition',
      status: 'APPROVED',
      requested_by_name: 'Dr. V. K. Verma',
      reviewed_by_name: 'Dr. A. P. Deshmukh',
      reviewed_at: '2026-10-12T14:30:00Z',
      created_at: '2026-10-11T10:00:00Z',
    },
  ],
  audit_events: [
    {
      id: 'aud-1',
      action_type: 'UPDATE',
      actor_name: 'Office Registrar',
      reason: 'Verified admission roster credentials',
      timestamp: '2026-07-05T09:00:00Z',
    },
  ],
};

const mockTimelineData: StudentTimelineResponse = {
  success: true,
  student_id: 1,
  summary: {
    total_sessions: 40,
    present_count: 34,
    absent_count: 5,
    unmarked_count: 1,
    cancelled_count: 0,
  },
  pagination: {
    count: 2,
    page: 1,
    page_size: 20,
    total_pages: 1,
    has_next: false,
    has_previous: false,
  },
  results: [
    {
      session_id: 201,
      session_date: '2026-10-24',
      start_time: '10:00',
      end_time: '11:00',
      duration_minutes: 60,
      session_type: 'THEORY',
      batch: '',
      subject_id: 101,
      subject_code: 'CS501',
      subject_name: 'Database Management Systems',
      faculty_name: 'Dr. V. K. Verma',
      room_name: 'Room 301',
      session_status: 'CONDUCTED',
      cancellation_reason: '',
      lifecycle_state: 'FINALIZED',
      student_status: 'PRESENT',
      marked_by_name: 'Dr. V. K. Verma',
      marked_at: '2026-10-24T11:05:00Z',
      correction: null,
    },
    {
      session_id: 202,
      session_date: '2026-10-10',
      start_time: '10:00',
      end_time: '11:00',
      duration_minutes: 60,
      session_type: 'THEORY',
      batch: '',
      subject_id: 101,
      subject_code: 'CS501',
      subject_name: 'Database Management Systems',
      faculty_name: 'Dr. V. K. Verma',
      room_name: 'Room 301',
      session_status: 'CONDUCTED',
      cancellation_reason: '',
      lifecycle_state: 'FINALIZED',
      student_status: 'ABSENT',
      marked_by_name: 'Dr. V. K. Verma',
      marked_at: '2026-10-10T11:05:00Z',
      correction: {
        id: 5,
        status: 'APPROVED',
        original_status: 'ABSENT',
        new_status: 'PRESENT',
        reason: 'On-duty participation in inter-college coding competition',
        reviewed_by: 'Dr. A. P. Deshmukh',
        reviewed_at: '2026-10-12T14:30:00Z',
      },
    },
  ],
};

describe('Student Directory Component', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.spyOn(studentsApi, 'getStudents').mockResolvedValue({
      ok: true,
      data: { count: mockStudents.length, results: mockStudents },
      error: null,
    });
    vi.spyOn(studentsApi, 'getFilterOptions').mockResolvedValue({
      ok: true,
      data: mockFilterOptions,
      error: null,
    });
  });

  it('renders student roster with authoritative attendance metrics and summary cards', async () => {
    render(
      <AppProvider>
        <MemoryRouter initialEntries={['/office/students']}>
          <Routes>
            <Route path="/office/students" element={<StudentDirectory />} />
          </Routes>
        </MemoryRouter>
      </AppProvider>
    );

    // Header and title
    expect(await screen.findByText(/Institutional Student Directory/i)).toBeDefined();

    // Summary cards metrics
    expect(screen.getByText('Total Enrolled')).toBeDefined();
    expect(screen.getAllByText(/Compliant \(≥ 80%\)/i)[0]).toBeDefined();
    expect(screen.getAllByText(/At-Risk \(75% - 79.99%\)/i)[0]).toBeDefined();
    expect(screen.getAllByText(/Statutory Defaulters/i)[0]).toBeDefined();

    // Students rendered in table
    expect(screen.getByText('Aarav Sharma')).toBeDefined();
    expect(screen.getByText('Bhavna Kulkarni')).toBeDefined();
    expect(screen.getByText('Chetan Patil')).toBeDefined();

    // Attendance standing badges
    expect(screen.getByText(/84.5% Compliant/i)).toBeDefined();
    expect(screen.getByText(/77% Warning/i)).toBeDefined();
    expect(screen.getByText(/62.5% Defaulter/i)).toBeDefined();
  });

  it('filters students when interactive KPI summary cards are clicked', async () => {
    render(
      <AppProvider>
        <MemoryRouter initialEntries={['/office/students']}>
          <Routes>
            <Route path="/office/students" element={<StudentDirectory />} />
          </Routes>
        </MemoryRouter>
      </AppProvider>
    );

    await screen.findByText('Aarav Sharma');

    // Click on Defaulters card
    const defaulterCard = screen.getByRole('button', { name: /Statutory Defaulters/i });
    fireEvent.click(defaulterCard);

    // Only Chetan Patil (Defaulter) should remain visible
    expect(screen.getByText('Chetan Patil')).toBeDefined();
    expect(screen.queryByText('Aarav Sharma')).toBeNull();
    expect(screen.queryByText('Bhavna Kulkarni')).toBeNull();

    // Click again to reset filter
    fireEvent.click(defaulterCard);
    expect(screen.getByText('Aarav Sharma')).toBeDefined();
    expect(screen.getByText('Bhavna Kulkarni')).toBeDefined();
  });

  it('filters students via search query input', async () => {
    render(
      <AppProvider>
        <MemoryRouter initialEntries={['/office/students']}>
          <Routes>
            <Route path="/office/students" element={<StudentDirectory />} />
          </Routes>
        </MemoryRouter>
      </AppProvider>
    );

    await screen.findByText('Aarav Sharma');

    const searchInput = screen.getByPlaceholderText(/Search by student name, roll number/i);
    fireEvent.change(searchInput, { target: { value: 'Bhavna' } });

    expect(screen.getByText('Bhavna Kulkarni')).toBeDefined();
    expect(screen.queryByText('Aarav Sharma')).toBeNull();
    expect(screen.queryByText('Chetan Patil')).toBeNull();
  });
});

describe('Student Profile Component', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.spyOn(studentsApi, 'getStudentProfile').mockResolvedValue({
      ok: true,
      data: mockProfileData,
      error: null,
    });
    vi.spyOn(studentsApi, 'getStudentTimeline').mockResolvedValue({
      ok: true,
      data: mockTimelineData,
      error: null,
    });
  });

  it('renders complete student identity, authoritative KPIs, and statutory indicators', async () => {
    render(
      <AppProvider>
        <MemoryRouter initialEntries={['/office/students/1']}>
          <Routes>
            <Route path="/office/students/:id" element={<StudentProfile />} />
          </Routes>
        </MemoryRouter>
      </AppProvider>
    );

    // Name, PRN, Roll
    expect(await screen.findByRole('heading', { name: 'Aarav Sharma' })).toBeDefined();
    expect(screen.getByText(/Roll: IT-01/i)).toBeDefined();
    expect(screen.getByText(/PRN: 23060361245001/i)).toBeDefined();
    expect(screen.getByText(/Statutory Compliant \(≥ 80%\)/i)).toBeDefined();

    // Authoritative percentage KPI
    expect(screen.getByText('87.18%')).toBeDefined();
    expect(screen.getByText('Theory Lectures')).toBeDefined();
    expect(screen.getByText('86.67%')).toBeDefined();
    expect(screen.getByText('Lab Practicals')).toBeDefined();
    expect(screen.getByText('80%')).toBeDefined();

    // Unmarked distinction
    expect(screen.getByText('Unmarked')).toBeDefined();
    expect(screen.getByText(/Never treated as absences/i)).toBeDefined();
  });

  it('switches between tabs: Overview, Lecture Timeline, Subject Breakdown, and History', async () => {
    render(
      <AppProvider>
        <MemoryRouter initialEntries={['/office/students/1']}>
          <Routes>
            <Route path="/office/students/:id" element={<StudentProfile />} />
          </Routes>
        </MemoryRouter>
      </AppProvider>
    );

    await screen.findByRole('heading', { name: 'Aarav Sharma' });

    // Tab 1: Overview (default)
    expect(screen.getByText(/Verified Academic Profile/i)).toBeDefined();
    expect(screen.getByText('Ramesh Sharma')).toBeDefined();

    // Tab 2: Switch to Timeline
    const timelineTab = screen.getByRole('button', { name: /Lecture Timeline Ledger/i });
    fireEvent.click(timelineTab);

    const cs501Elements = await screen.findAllByText('CS501');
    expect(cs501Elements[0]).toBeDefined();
    expect(screen.getAllByText('Dr. V. K. Verma')[0]).toBeDefined();
    expect(screen.getAllByText(/Present/i)[0]).toBeDefined();
    expect(screen.getAllByText(/Absent/i)[0]).toBeDefined();
    expect(screen.getByText(/Correction: APPROVED/i)).toBeDefined();

    // Tab 3: Switch to Subjects
    const subjectsTab = screen.getByRole('button', { name: /Subject Analysis & Trends/i });
    fireEvent.click(subjectsTab);

    expect(await screen.findByText('Subject-by-Subject Attendance Ledger')).toBeDefined();
    expect(screen.getByText('Database Management Systems')).toBeDefined();
    expect(screen.getByText('DBMS Laboratory')).toBeDefined();

    // Tab 4: Switch to History
    const historyTab = screen.getByRole('button', { name: /Enrollment History & Audit/i });
    fireEvent.click(historyTab);

    expect(await screen.findByText(/Division Enrollment Timeline \(DATA-01\)/i)).toBeDefined();
    expect(screen.getByText(/Attendance Corrections & Overrides Log/i)).toBeDefined();
    expect(screen.getByText(/On-duty participation in inter-college coding competition/i)).toBeDefined();
  });

  it('opens communication dialog with parent and student contact details', async () => {
    render(
      <AppProvider>
        <MemoryRouter initialEntries={['/office/students/1']}>
          <Routes>
            <Route path="/office/students/:id" element={<StudentProfile />} />
          </Routes>
        </MemoryRouter>
      </AppProvider>
    );

    await screen.findByRole('heading', { name: 'Aarav Sharma' });

    const contactBtn = screen.getByRole('button', { name: /Contact/i });
    fireEvent.click(contactBtn);

    expect(await screen.findByText('Student & Parent Communication Channel')).toBeDefined();
    expect(screen.getAllByText('+91 98765 11111')[0]).toBeDefined();
    expect(screen.getAllByText('ramesh.sharma@example.com')[0]).toBeDefined();
    expect(screen.getAllByText('aarav.s@college.edu')[0]).toBeDefined();
  });

  it('opens and submits academic concern modal', async () => {
    vi.spyOn(escalationsApi, 'createCase').mockResolvedValue({
      ok: true,
      data: { id: 99, reference_number: 'ESC-2026-0099' } as any,
      error: null,
    });

    render(
      <AppProvider>
        <MemoryRouter initialEntries={['/office/students/1']}>
          <Routes>
            <Route path="/office/students/:id" element={<StudentProfile />} />
          </Routes>
        </MemoryRouter>
      </AppProvider>
    );

    await screen.findByRole('heading', { name: 'Aarav Sharma' });

    const raiseBtn = screen.getByRole('button', { name: /Raise Concern/i });
    fireEvent.click(raiseBtn);

    expect(await screen.findByText('Raise Academic Concern to Leadership')).toBeDefined();

    const descTextarea = screen.getByPlaceholderText(/Detail the specific concern/i);
    fireEvent.change(descTextarea, { target: { value: 'Student has missed 3 consecutive DBMS sessions without medical note.' } });

    const submitBtn = screen.getByRole('button', { name: /Submit Concern/i });
    fireEvent.click(submitBtn);

    await waitFor(() => {
      expect(escalationsApi.createCase).toHaveBeenCalledWith(
        expect.objectContaining({
          student_id: 1,
          concern_category: 'ATTENDANCE_DEFICIT',
          severity: 'HIGH',
          description: 'Student has missed 3 consecutive DBMS sessions without medical note.',
        })
      );
    });

    expect(await screen.findByText(/Academic concern successfully submitted/i)).toBeDefined();
  });
});
