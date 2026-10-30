import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { HashRouter } from 'react-router-dom';
import EscalationsList from '../pages/shared/escalations/EscalationsList';
import CreateEscalationModal from '../pages/shared/escalations/CreateEscalationModal';
import EscalationDetailModal from '../pages/shared/escalations/EscalationDetailModal';
import { escalationsApi } from '../lib/api';

const mockCases = [
  {
    id: 1,
    reference_number: 'ESC-2026-0001',
    student: 101,
    student_name: 'Aarav Sharma',
    student_roll: 'CSE-01',
    last_4_prn: '...0001',
    department: 1,
    department_name: 'Computer Science & Engineering',
    department_code: 'CSE',
    division: 1,
    division_name: 'Div A',
    subject: 1,
    subject_code: 'CS501',
    subject_name: 'Database Systems',
    initiator: 13,
    initiator_name: 'Prof. Faculty Test',
    initiator_role: 'TEACHER',
    current_owner: 15,
    current_owner_name: 'Dr. HOD CSE',
    current_role: 'HOD',
    concern_category: 'ATTENDANCE_DEFICIT',
    concern_category_display: 'Attendance Below 75% Threshold',
    severity: 'HIGH' as const,
    severity_display: 'High Priority',
    status: 'SUBMITTED',
    status_display: 'Submitted for Review',
    title: 'Severe Attendance Deficit in Core Subject',
    attendance_percentage: 45.5,
    lectures_conducted: 22,
    lectures_attended: 10,
    is_confidential: false,
    is_overdue: false,
    deadline: '2026-11-01T10:00:00Z',
    pending_directives_count: 0,
    created_at: '2026-10-28T09:00:00Z',
    updated_at: '2026-10-28T09:00:00Z',
  },
  {
    id: 2,
    reference_number: 'ESC-2026-0002',
    student: 102,
    student_name: 'Rohan Patil',
    student_roll: 'MECH-01',
    last_4_prn: '...0002',
    department: 2,
    department_name: 'Mechanical Engineering',
    department_code: 'MECH',
    division: 2,
    division_name: 'Div M',
    subject: 2,
    subject_code: 'ME501',
    subject_name: 'Thermodynamics',
    initiator: 15,
    initiator_name: 'Dr. HOD CSE',
    initiator_role: 'HOD',
    current_owner: 17,
    current_owner_name: 'Dr. Principal More',
    current_role: 'PRINCIPAL',
    concern_category: 'REPEATED_ABSENCE',
    concern_category_display: 'Repeated Unexcused Absence',
    severity: 'URGENT' as const,
    severity_display: 'Urgent Escalation',
    status: 'ESCALATED_PRINCIPAL',
    status_display: 'Escalated to Principal',
    title: 'Chronic Absence and Statutory Bar Risk',
    attendance_percentage: 28.0,
    lectures_conducted: 25,
    lectures_attended: 7,
    is_confidential: false,
    is_overdue: true,
    deadline: '2026-10-25T10:00:00Z',
    pending_directives_count: 1,
    created_at: '2026-10-27T09:00:00Z',
    updated_at: '2026-10-28T09:00:00Z',
  },
];

const mockStats = {
  total_cases: 12,
  my_cases: 4,
  assigned_to_me: 3,
  awaiting_action: 5,
  overdue_cases: 2,
  resolved_cases: 6,
  urgent_cases: 2,
  high_priority_cases: 3,
  pending_directives: 1,
  categories: [
    { concern_category: 'ATTENDANCE_DEFICIT', count: 6 },
    { concern_category: 'REPEATED_ABSENCE', count: 4 },
  ],
};

const mockEligibleStudents = [
  {
    id: 101,
    full_name: 'Aarav Sharma',
    roll_number: 'CSE-01',
    last_4_prn: '...0001',
    department_id: 1,
    department_name: 'Computer Science & Engineering',
    division_id: 1,
    division_name: 'Div A',
  },
];

const mockCaseDetail = {
  ...mockCases[0],
  description: 'Student missed 14 scheduled lectures without medical documentation.',
  actions_attempted: 'Informal verbal reminder sent.',
  recommended_action: 'Direct parental summons.',
  evidence_summary: 'Attendance is 45.5% against 75% statutory requirement.',
  resolution_notes: '',
  resolution_outcome: '',
  resolved_at: null,
  resolved_by: null,
  resolved_by_name: '',
  comments: [
    {
      id: 1,
      author: 13,
      author_name: 'Prof. Faculty Test',
      author_email: 'faculty@example.com',
      author_role: 'FACULTY',
      comment_type: 'GENERAL',
      comment_type_display: 'General Discussion',
      message: 'Report submitted to HOD office for inquiry.',
      is_internal: false,
      created_at: '2026-10-28T09:00:00Z',
    },
  ],
  attachments: [],
  directives: [
    {
      id: 1,
      issued_by: 17,
      issued_by_name: 'Dr. Principal More',
      assigned_to: 15,
      assigned_to_name: 'Dr. HOD CSE',
      assigned_role: 'HOD',
      action_type: 'PARENT_MEETING',
      action_type_display: 'Mandatory Parent-Teacher Conference',
      directive_text: 'Convene parent meeting within 3 business days.',
      deadline: '2026-11-01T10:00:00Z',
      status: 'PENDING' as const,
      status_display: 'Pending Assignment',
      is_overdue: false,
      completion_notes: '',
      completed_at: null,
      created_at: '2026-10-28T09:30:00Z',
    },
  ],
  audit_logs: [
    {
      id: 1,
      actor: 13,
      actor_name: 'Prof. Faculty Test',
      actor_role: 'FACULTY',
      action: 'CASE_CREATED',
      from_status: '',
      to_status: 'SUBMITTED',
      details: 'Case raised for student CSE-01.',
      created_at: '2026-10-28T09:00:00Z',
    },
  ],
};

describe('Academic Escalations & Student Interventions Workflow', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.spyOn(escalationsApi, 'getCases').mockResolvedValue({
      data: mockCases,
      error: null,
      ok: true,
    });
    vi.spyOn(escalationsApi, 'getDashboardStats').mockResolvedValue({
      data: mockStats,
      error: null,
      ok: true,
    });
    vi.spyOn(escalationsApi, 'getEligibleStudents').mockResolvedValue({
      data: mockEligibleStudents,
      error: null,
      ok: true,
    });
    vi.spyOn(escalationsApi, 'getCase').mockResolvedValue({
      data: mockCaseDetail,
      error: null,
      ok: true,
    });
  });

  it('renders escalations dashboard with title, KPI metrics, and cases roster', async () => {
    render(
      <HashRouter>
        <EscalationsList />
      </HashRouter>
    );

    await waitFor(() => {
      expect(screen.getByText('Academic Escalations & Student Interventions')).toBeDefined();
      expect(screen.getByText('ESC-2026-0001')).toBeDefined();
      expect(screen.getByText('ESC-2026-0002')).toBeDefined();
      expect(screen.getByText('Aarav Sharma')).toBeDefined();
      expect(screen.getByText('Rohan Patil')).toBeDefined();
      expect(screen.getByText('Raise Student Concern')).toBeDefined();
    });
  });

  it('displays overdue SLA indicator for overdue cases', async () => {
    render(
      <HashRouter>
        <EscalationsList />
      </HashRouter>
    );

    await waitFor(() => {
      expect(screen.getByText('(Overdue)')).toBeDefined();
    });
  });

  it('switches views via tabs', async () => {
    render(
      <HashRouter>
        <EscalationsList />
      </HashRouter>
    );

    await waitFor(() => {
      expect(screen.getByText('Overdue Cases')).toBeDefined();
    });

    fireEvent.click(screen.getByText('Overdue Cases'));

    await waitFor(() => {
      expect(escalationsApi.getCases).toHaveBeenCalledWith(
        expect.objectContaining({ view_type: 'overdue' })
      );
    });
  });

  it('renders CreateEscalationModal with required fields and student selection', async () => {
    render(
      <CreateEscalationModal
        isOpen={true}
        onClose={vi.fn()}
        onSuccess={vi.fn()}
      />
    );

    await waitFor(() => {
      expect(screen.getByText('Raise Academic Concern / Student Escalation')).toBeDefined();
      expect(screen.getByText('Concern Category')).toBeDefined();
      expect(screen.getByText('Initial Routing Recipient')).toBeDefined();
      expect(screen.getByText('Severity & Target Resolution SLA')).toBeDefined();
      expect(screen.getByText('Submit Escalation Case')).toBeDefined();
    });
  });

  it('renders EscalationDetailModal with directives and discussion thread', async () => {
    render(
      <EscalationDetailModal
        isOpen={true}
        onClose={vi.fn()}
        caseId={1}
        onCaseUpdated={vi.fn()}
      />
    );

    await waitFor(() => {
      expect(screen.getByText('Factual Concern Description')).toBeDefined();
      expect(screen.getByText(/Directives & Actions/i)).toBeDefined();
    });

    // Switch to Discussion Thread tab
    fireEvent.click(screen.getByText(/Discussion Thread/i));

    await waitFor(() => {
      expect(screen.getByText('Report submitted to HOD office for inquiry.')).toBeDefined();
    });
  });

  describe('Interactive Summary Cards Filtering Behavior', () => {
    it('clicking summary cards filters case list immediately with authoritative view_type', async () => {
      render(
        <HashRouter>
          <EscalationsList />
        </HashRouter>
      );

      await waitFor(() => {
        expect(screen.getByText('Total Active Cases')).toBeDefined();
        expect(screen.getByLabelText(/Filter by Awaiting My Action/i)).toBeDefined();
        expect(screen.getByText('Overdue SLA')).toBeDefined();
        expect(screen.getByText('Urgent / High')).toBeDefined();
        expect(screen.getByText('Directives')).toBeDefined();
        expect(screen.getByText('Resolved Cases')).toBeDefined();
      });

      // 1. Click "Total Active Cases" -> filters with view_type: 'active'
      fireEvent.click(screen.getByLabelText(/Filter by Total Active Cases/i));
      await waitFor(() => {
        expect(escalationsApi.getCases).toHaveBeenCalledWith(
          expect.objectContaining({ view_type: 'active' })
        );
        expect(screen.getByText(/Active Card Filter:/i)).toBeDefined();
      });

      // 2. Click "Overdue SLA" -> filters with view_type: 'overdue'
      fireEvent.click(screen.getByLabelText(/Filter by Overdue SLA/i));
      await waitFor(() => {
        expect(escalationsApi.getCases).toHaveBeenCalledWith(
          expect.objectContaining({ view_type: 'overdue' })
        );
      });

      // 3. Click "Urgent / High" -> filters with view_type: 'urgent_high'
      fireEvent.click(screen.getByLabelText(/Filter by Urgent \/ High/i));
      await waitFor(() => {
        expect(escalationsApi.getCases).toHaveBeenCalledWith(
          expect.objectContaining({ view_type: 'urgent_high' })
        );
      });

      // 4. Click "Directives" -> filters with view_type: 'directives'
      fireEvent.click(screen.getByLabelText(/Filter by Directives/i));
      await waitFor(() => {
        expect(escalationsApi.getCases).toHaveBeenCalledWith(
          expect.objectContaining({ view_type: 'directives' })
        );
      });

      // 5. Click "Resolved Cases" -> filters with view_type: 'resolved'
      fireEvent.click(screen.getByLabelText(/Filter by Resolved Cases/i));
      await waitFor(() => {
        expect(escalationsApi.getCases).toHaveBeenCalledWith(
          expect.objectContaining({ view_type: 'resolved' })
        );
      });

      // 6. Click "Awaiting My Action" -> filters with view_type: 'awaiting_action'
      fireEvent.click(screen.getByLabelText(/Filter by Awaiting My Action/i));
      await waitFor(() => {
        expect(escalationsApi.getCases).toHaveBeenCalledWith(
          expect.objectContaining({ view_type: 'awaiting_action' })
        );
      });
    });

    it('clicking an active card again toggles it off and resets to default view', async () => {
      render(
        <HashRouter>
          <EscalationsList />
        </HashRouter>
      );

      const overdueCard = await screen.findByLabelText(/Filter by Overdue SLA/i);
      fireEvent.click(overdueCard);

      await waitFor(() => {
        expect(overdueCard.getAttribute('aria-pressed')).toBe('true');
        expect(screen.getByText(/Active Card Filter:/i)).toBeDefined();
      });

      // Click again to toggle off
      fireEvent.click(overdueCard);

      await waitFor(() => {
        expect(overdueCard.getAttribute('aria-pressed')).toBe('false');
        expect(screen.queryByText(/Active Card Filter:/i)).toBeNull();
      });
    });

    it('clears active card filter via explicit "Clear filter" button', async () => {
      render(
        <HashRouter>
          <EscalationsList />
        </HashRouter>
      );

      fireEvent.click(await screen.findByLabelText(/Filter by Directives/i));
      await waitFor(() => {
        expect(screen.getByText(/Clear filter/i)).toBeDefined();
      });

      fireEvent.click(screen.getByText(/Clear filter/i));
      await waitFor(() => {
        expect(screen.queryByText(/Active Card Filter:/i)).toBeNull();
      });
    });

    it('combines card filter with search query and secondary filters using logical AND', async () => {
      render(
        <HashRouter>
          <EscalationsList />
        </HashRouter>
      );

      // Select Urgent / High card
      fireEvent.click(await screen.findByLabelText(/Filter by Urgent \/ High/i));

      // Type in search query
      const searchInput = screen.getByPlaceholderText(/Search reference #/i);
      fireEvent.change(searchInput, { target: { value: 'Aarav' } });

      await waitFor(() => {
        expect(escalationsApi.getCases).toHaveBeenCalledWith(
          expect.objectContaining({
            view_type: 'urgent_high',
            search: 'Aarav',
          })
        );
      });

      // Clear all filters resets search and card filter
      fireEvent.click(screen.getByText(/Clear all/i));
      await waitFor(() => {
        expect(searchInput.getAttribute('value')).toBe('');
        expect(screen.queryByText(/Active Card Filter:/i)).toBeNull();
      });
    });

    it('supports keyboard accessibility via Enter key on summary cards', async () => {
      render(
        <HashRouter>
          <EscalationsList />
        </HashRouter>
      );

      const resolvedCard = await screen.findByLabelText(/Filter by Resolved Cases/i);
      fireEvent.keyDown(resolvedCard, { key: 'Enter', code: 'Enter' });

      await waitFor(() => {
        expect(resolvedCard.getAttribute('aria-pressed')).toBe('true');
        expect(escalationsApi.getCases).toHaveBeenCalledWith(
          expect.objectContaining({ view_type: 'resolved' })
        );
      });
    });

    it('renders tailored empty state with clear button when 0 records match the filter', async () => {
      vi.spyOn(escalationsApi, 'getCases').mockResolvedValue({
        data: [],
        error: null,
        ok: true,
      });

      render(
        <HashRouter>
          <EscalationsList />
        </HashRouter>
      );

      fireEvent.click(await screen.findByLabelText(/Filter by Overdue SLA/i));

      await waitFor(() => {
        expect(screen.getByText(/No Escalation Cases Found/i)).toBeDefined();
        expect(screen.getByText(/No cases match the "Overdue SLA" filter./i)).toBeDefined();
        expect(screen.getByText('Clear All Filters')).toBeDefined();
      });

      fireEvent.click(screen.getByText('Clear All Filters'));
      await waitFor(() => {
        expect(screen.queryByText(/No cases match the "Overdue SLA" filter./i)).toBeNull();
      });
    });
  });
});
