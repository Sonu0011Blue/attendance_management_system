import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor, fireEvent } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import DefaulterMonitoring from '../pages/principal/DefaulterMonitoring';
import { AppProvider } from '../store/AppStore';

vi.mock('../lib/api', async () => {
  const actual = (await vi.importActual('../lib/api')) as any;
  return {
    ...actual,
    reportsApi: {
      ...actual.reportsApi,
      getInstitutionSummary: vi.fn(),
    },
    notificationsApi: {
      ...actual.notificationsApi,
      getStudentInterventionContext: vi.fn(),
      sendIntervention: vi.fn(),
      sendBulkIntervention: vi.fn(),
      getInterventionHistory: vi.fn(),
    },
  };
});

import { reportsApi, notificationsApi } from '../lib/api';

const mockDefaulters = [
  {
    student_id: 101,
    prn: '23060361241001',
    last_4_prn: '1001',
    roll_number: 'IT-01',
    full_name: 'Aarav Patel',
    department_id: 1,
    department_name: 'Information Technology',
    department_code: 'IT',
    division_name: 'Division A',
    attendance_pct: 62.5,
    total_conducted: 24,
    total_attended: 15,
    is_deficient: true,
    has_parent_email: true,
    parent_email: 'parent.aarav@example.com',
    parent_name: 'Mr. Rajesh Patel',
    official_email: 'aarav.patel@college.edu',
    interventions_count: 1,
    last_intervention_at: '2026-10-25T10:00:00Z',
  },
  {
    student_id: 102,
    prn: '23060361241002',
    last_4_prn: '1002',
    roll_number: 'IT-02',
    full_name: 'Diya Sharma',
    department_id: 1,
    department_name: 'Information Technology',
    department_code: 'IT',
    division_name: 'Division A',
    attendance_pct: 54.2,
    total_conducted: 24,
    total_attended: 13,
    is_deficient: true,
    has_parent_email: false,
    parent_email: null,
    parent_name: '',
    official_email: 'diya.sharma@college.edu',
    interventions_count: 0,
    last_intervention_at: null,
  },
];

const mockStudentContext = {
  success: true,
  student: {
    id: 101,
    full_name: 'Aarav Patel',
    roll_number: 'IT-01',
    prn: '23060361241001',
    last_4_prn: '1001',
    classroom_display: '1001 — Aarav Patel',
    division_name: 'Division A',
    department_name: 'Information Technology',
    department_code: 'IT',
    program_name: 'B.Tech IT',
    academic_year: '2026-2027',
    batch: 'Batch B1',
  },
  attendance: {
    total_conducted: 24,
    total_attended: 15,
    total_absent: 9,
    overall_percentage: 62.5,
    statutory_threshold: 75.0,
    is_deficient: true,
    recovery_lectures_needed: 12,
    gap_percentage: 12.5,
    is_provisional: false,
    provisional_note: null,
  },
  subjects: [
    {
      subject_id: 1,
      subject_name: 'Operating Systems',
      subject_code: 'IT301',
      subject_type: 'THEORY',
      conducted: 12,
      attended: 7,
      absent: 5,
      percentage: 58.3,
      is_deficient: true,
      recovery_lectures: 8,
      teacher_name: 'Prof. Kulkarni',
      teacher_email: 'kulkarni@college.edu',
      has_teacher_contact: true,
    },
  ],
  contacts: {
    student: {
      type: 'STUDENT',
      name: 'Aarav Patel',
      email: 'aarav.patel@college.edu',
      available: true,
      label: 'Student (Official Email)',
      description: 'Official student inbox',
    },
    parent: {
      type: 'PARENT',
      name: 'Mr. Rajesh Patel',
      email: 'parent.aarav@example.com',
      phone: '+91 98230 12345',
      available: true,
      label: 'Parent / Legal Guardian',
      description: 'Verified guardian',
    },
    teachers: [
      {
        type: 'FACULTY_SUBJECT',
        name: 'Prof. Kulkarni',
        email: 'kulkarni@college.edu',
        subject_id: 1,
        subject_name: 'Operating Systems',
        subject_code: 'IT301',
        available: true,
        label: 'Subject Teacher: IT301',
        description: 'Course instructor',
      },
    ],
    class_coordinator: {
      type: 'CLASS_COORDINATOR',
      name: 'Prof. Deshmukh',
      email: 'deshmukh@college.edu',
      available: true,
      label: 'Class Coordinator (Division A)',
      description: 'Division mentor',
    },
    hod: {
      type: 'HOD',
      name: 'Dr. Patil',
      email: 'hod.it@college.edu',
      available: true,
      label: 'Head of Department (IT)',
      description: 'Departmental head',
    },
    admin: {
      type: 'ADMIN',
      name: 'Principal Office',
      email: 'principal@college.edu',
      available: true,
      label: 'Office of the Principal',
      description: 'Executive leadership',
    },
  },
  templates: {
    PARENT_ALERT: {
      id: 'PARENT_ALERT',
      name: 'Parent Attendance Alert',
      default_recipient: 'PARENT',
      subject: 'Urgent Attendance Defaulter Alert: Aarav Patel (Roll: IT-01) Below 75% Requirement',
      body: 'Dear Mr. Rajesh Patel, your ward Aarav Patel has 62.5% attendance.',
    },
    STUDENT_WARNING: {
      id: 'STUDENT_WARNING',
      name: 'Student Attendance Warning',
      default_recipient: 'STUDENT',
      subject: 'Official Attendance Deficiency Notice: Action Required (IT-01)',
      body: 'Dear Aarav Patel, your attendance is 62.5%.',
    },
  },
  prior_interventions: [
    {
      id: 1,
      student: 101,
      student_id: 101,
      student_roll: 'IT-01',
      student_name: 'Aarav Patel',
      student_last_4_prn: '1001',
      recipient_type: 'PARENT',
      recipient_name: 'Mr. Rajesh Patel',
      recipient_email: 'parent.aarav@example.com',
      template_type: 'PARENT_ALERT',
      subject_line: 'Urgent Statutory Attendance Alert',
      message_body: 'Notice text',
      attendance_percentage: 62.5,
      lectures_conducted: 24,
      lectures_attended: 15,
      statutory_threshold: 75.0,
      status: 'ACCEPTED_BY_PROVIDER' as const,
      created_at: '2026-10-25T10:00:00Z',
    },
  ],
};

describe('Attendance Intervention & Role-Based Communication', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    (reportsApi.getInstitutionSummary as any).mockResolvedValue({
      ok: true,
      data: {
        success: true,
        defaulters: mockDefaulters,
      },
    });
    (notificationsApi.getStudentInterventionContext as any).mockResolvedValue({
      ok: true,
      data: mockStudentContext,
    });
    (notificationsApi.sendIntervention as any).mockResolvedValue({
      ok: true,
      data: {
        success: true,
        message: 'Sent successfully',
        intervention: mockStudentContext.prior_interventions[0],
      },
    });
    (notificationsApi.getInterventionHistory as any).mockResolvedValue({
      ok: true,
      data: {
        success: true,
        total_count: 1,
        interventions: mockStudentContext.prior_interventions,
      },
    });
  });

  it('renders defaulter roster with masked PRNs, contact badges, and action buttons', async () => {
    render(
      <MemoryRouter>
        <AppProvider>
          <DefaulterMonitoring />
        </AppProvider>
      </MemoryRouter>
    );

    await waitFor(() => {
      expect(screen.getByText('Aarav Patel')).toBeDefined();
      expect(screen.getByText('Diya Sharma')).toBeDefined();
    });

    // PRN masking check
    expect(screen.getByText('...1001')).toBeDefined();
    expect(screen.getByText('...1002')).toBeDefined();

    // Contact verification badges
    expect(screen.getByText('Verified')).toBeDefined();
    expect(screen.getByText('Missing')).toBeDefined();

    // Intervene buttons exist
    const interveneButtons = screen.getAllByRole('button', { name: /Intervene/i });
    expect(interveneButtons.length).toBeGreaterThan(0);
  });

  it('filters students by contact verification status', async () => {
    render(
      <MemoryRouter>
        <AppProvider>
          <DefaulterMonitoring />
        </AppProvider>
      </MemoryRouter>
    );

    await waitFor(() => {
      expect(screen.getByText('Aarav Patel')).toBeDefined();
    });

    // Select 'Missing Parent Contact'
    const contactSelect = screen.getByDisplayValue('All Contacts');
    fireEvent.change(contactSelect, { target: { value: 'MISSING' } });

    // Aarav Patel (verified) should be filtered out, Diya Sharma (missing) remains
    expect(screen.queryByText('Aarav Patel')).toBeNull();
    expect(screen.getByText('Diya Sharma')).toBeDefined();
  });

  it('enables bulk selection and shows sticky mass-intervention action bar', async () => {
    render(
      <MemoryRouter>
        <AppProvider>
          <DefaulterMonitoring />
        </AppProvider>
      </MemoryRouter>
    );

    await waitFor(() => {
      expect(screen.getByText('Aarav Patel')).toBeDefined();
    });

    // Click select all header checkbox
    const selectAllBtn = screen.getByTitle('Select all');
    fireEvent.click(selectAllBtn);

    // Sticky action bar appears
    expect(screen.getByText(/At-Risk Students Selected/i)).toBeDefined();
    expect(screen.getByRole('button', { name: /Mass Intervention Notice \(2\)/i })).toBeDefined();
  });

  it('opens Student Intervention Panel with authoritative calculations and contact cards', async () => {
    render(
      <MemoryRouter>
        <AppProvider>
          <DefaulterMonitoring />
        </AppProvider>
      </MemoryRouter>
    );

    await waitFor(() => {
      expect(screen.getByText('Aarav Patel')).toBeDefined();
    });

    const interveneBtn = screen.getAllByRole('button', { name: /Intervene/i })[0];
    fireEvent.click(interveneBtn);

    await waitFor(() => {
      expect(notificationsApi.getStudentInterventionContext).toHaveBeenCalledWith(101);
      expect(screen.getByText('Attendance Intervention & Communication')).toBeDefined();
      expect(screen.getByText('12 classes')).toBeDefined(); // Recovery required
      expect(screen.getByText('Mr. Rajesh Patel')).toBeDefined(); // Verified Parent
      expect(screen.getByRole('button', { name: /Compose Alert/i })).toBeDefined();
    });
  });

  it('opens Notice History Modal and displays logged interventions', async () => {
    render(
      <MemoryRouter>
        <AppProvider>
          <DefaulterMonitoring />
        </AppProvider>
      </MemoryRouter>
    );

    await waitFor(() => {
      expect(screen.getByText('Aarav Patel')).toBeDefined();
    });

    const historyBtn = screen.getByRole('button', { name: /Intervention History/i });
    fireEvent.click(historyBtn);

    await waitFor(() => {
      expect(notificationsApi.getInterventionHistory).toHaveBeenCalled();
      expect(screen.getByText('Attendance Intervention & Communication History')).toBeDefined();
      expect(screen.getByText(/Urgent Statutory Attendance Alert/i)).toBeDefined();
    });
  });
});
