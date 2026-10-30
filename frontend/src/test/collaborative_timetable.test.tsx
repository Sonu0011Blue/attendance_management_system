import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { MemoryRouter } from 'react-router-dom';
import SpaceAllocation from '../pages/office/SpaceAllocation';
import DepartmentTimetablePlanner from '../pages/hod/DepartmentTimetablePlanner';
import FacultyTimetable from '../pages/faculty/Timetable';
import { roomsApi } from '../lib/api';
import { AppProvider } from '../store/AppStore';

// Mock the APIs
vi.mock('../lib/api', async () => {
  const actual = await vi.importActual('../lib/api');
  return {
    ...actual,
    getCurrentUser: () => ({
      id: 10,
      username: 'apatil',
      full_name: 'Dr. Arvind S. Patil',
      role: 'FACULTY',
      institution_name: 'Government College of Engineering, Karad',
    }),
    roomsApi: {
      getRooms: vi.fn().mockResolvedValue({
        ok: true,
        data: {
          count: 2,
          results: [
            { id: 1, name: 'Room 204', room_number: '204', capacity: 70, room_type: 'CLASSROOM' },
            { id: 2, name: 'Lab 302', room_number: '302', capacity: 35, room_type: 'LABORATORY' },
          ],
        },
      }),
      getRoomDashboard: vi.fn().mockResolvedValue({
        ok: true,
        data: {
          total_rooms: 12,
          usable_rooms: 12,
          classrooms_count: 8,
          laboratories_count: 4,
          average_utilization_percent: 68.5,
          rooms: [
            {
              id: 1,
              name: 'Room 204',
              room_type: 'CLASSROOM',
              capacity: 70,
              building: 'Main Academic Wing',
              floor: 2,
              facilities: ['Projector', 'Smart Board'],
              weekly_slots_assigned: 24,
              utilization_percentage: 66.7,
              department_shares: { CSE: 16, AIDS: 8 },
              is_shared_cross_dept: true,
            },
            {
              id: 2,
              name: 'Lab 302',
              room_type: 'LABORATORY',
              capacity: 35,
              building: 'Computing Annex',
              floor: 3,
              facilities: ['High-Performance GPUs', 'Gigabit LAN'],
              weekly_slots_assigned: 28,
              utilization_percentage: 77.8,
              department_shares: { CSE: 28 },
              is_shared_cross_dept: false,
            },
          ],
        },
      }),
      getRoomAvailability: vi.fn().mockResolvedValue({
        ok: true,
        data: {
          total_rooms: 2,
          available_count: 1,
          occupied_count: 1,
          capacity_shortage_count: 0,
          available_rooms: [
            {
              id: 1,
              name: 'Room 204',
              room_type: 'CLASSROOM',
              capacity: 70,
              building: 'Main Academic Wing',
              floor: 2,
              facilities: ['Projector'],
              is_available: true,
            },
          ],
          occupied_rooms: [
            {
              id: 2,
              name: 'Lab 302',
              room_type: 'LABORATORY',
              capacity: 35,
              building: 'Computing Annex',
              floor: 3,
              facilities: ['High-Performance GPUs'],
              is_available: false,
              reason: 'Occupied by CSE (CS304) for Division A',
              occupation_details: {
                type: 'RECURRING_SLOT',
                subject_code: 'CS304',
                department_code: 'CSE',
                faculty_name: 'Prof. K. Sharma',
              },
            },
          ],
          capacity_shortage_rooms: [],
        },
      }),
      validateProposalRooms: vi.fn().mockResolvedValue({
        ok: true,
        data: {
          total_slots_evaluated: 2,
          feasible_count: 2,
          issues_count: 0,
          is_feasible: true,
          issues: [],
        },
      }),
    },
    timetableApi: {
      getSlots: vi.fn().mockResolvedValue({
        ok: true,
        data: {
          count: 1,
          results: [
            {
              id: 101,
              day_of_week: 0,
              start_time: '09:00:00',
              end_time: '10:00:00',
              subject_code: 'CS601',
              subject_name: 'Compiler Design',
              division_name: 'Division A',
              faculty_name: 'Dr. Arvind S. Patil',
              room_name: 'Room 204',
              session_type: 'THEORY',
            },
          ],
        },
      }),
      getTeachingRequirements: vi.fn().mockResolvedValue({
        ok: true,
        data: {
          department: { id: 1, name: 'Computer Science & Engineering', code: 'CSE' },
          semester: { id: 6, number: 6, term_type: 'EVEN' },
          academic_year: { id: 2, name: 'AY 2026-27' },
          division: { id: 1, name: 'A' },
          estimated_enrollment: 65,
          standard_batches: ['B1', 'B2', 'B3'],
          subjects: [
            {
              subject_id: 11,
              code: 'CS601',
              name: 'Compiler Design',
              subject_type: 'THEORY',
              weekly_theory_hours: 4,
              weekly_lab_hours: 0,
              assigned_teachers: [
                {
                  assignment_id: 1,
                  faculty_id: 10,
                  faculty_name: 'Dr. Arvind S. Patil',
                  faculty_email: 'apatil@gcoek.ac.in',
                  assignment_type: 'THEORY',
                  is_primary: true,
                  current_weekly_hours: 12,
                  has_preferences: true,
                  preferred_days: [0, 1, 2, 3],
                  unavailable_slots_count: 1,
                },
              ],
            },
            {
              subject_id: 12,
              code: 'CS602',
              name: 'Network Security Lab',
              subject_type: 'LAB',
              weekly_theory_hours: 0,
              weekly_lab_hours: 2,
              assigned_teachers: [
                {
                  assignment_id: 2,
                  faculty_id: 10,
                  faculty_name: 'Dr. Arvind S. Patil',
                  faculty_email: 'apatil@gcoek.ac.in',
                  assignment_type: 'LAB',
                  is_primary: true,
                  current_weekly_hours: 12,
                  has_preferences: true,
                  preferred_days: [0, 1, 2, 3],
                  unavailable_slots_count: 1,
                },
              ],
            },
          ],
          total_weekly_theory_hours_required: 4,
          total_weekly_lab_hours_required: 2,
        },
      }),
      getMyPreferences: vi.fn().mockResolvedValue({
        ok: true,
        data: {
          success: true,
          data: {
            preferred_days: [0, 1, 2, 3, 4],
            preferred_time_blocks: [{ start_time: '09:00', end_time: '12:00' }],
            unavailable_slots: [
              { day_of_week: 1, start_time: '14:00', end_time: '16:00', reason: 'PhD Committee' },
            ],
            lab_preferences: {},
            max_hours_per_day: 4,
            notes: 'Prefer morning lecture slots.',
          },
        },
      }),
      saveMyPreferences: vi.fn().mockResolvedValue({
        ok: true,
        data: {
          success: true,
          message: 'Saved',
        },
      }),
      getProposals: vi.fn().mockResolvedValue({
        ok: true,
        data: {
          count: 1,
          results: [
            {
              id: 501,
              title: 'Timetable Proposal Sem 6 Div A',
              department: 1,
              department_name: 'Computer Science & Engineering',
              department_code: 'CSE',
              academic_year: 2,
              academic_year_name: 'AY 2026-27',
              semester: 6,
              semester_number: 6,
              division: 1,
              division_name: 'Division A',
              status: 'FACULTY_COORDINATION',
              version: 1,
              proposed_slots: [
                {
                  id: 'slot-p1',
                  day_of_week: 0,
                  start_time: '09:00:00',
                  end_time: '10:00:00',
                  subject_id: 11,
                  subject_code: 'CS601',
                  subject_name: 'Compiler Design',
                  faculty_id: 10,
                  faculty_name: 'Dr. Arvind S. Patil',
                  room_id: 1,
                  room_name: 'Room 204',
                  session_type: 'THEORY',
                },
              ],
              faculty_responses: {},
              room_validation_results: { is_feasible: true },
              history: [],
              comments: [],
            },
          ],
        },
      }),
      detectProposalConflicts: vi.fn().mockResolvedValue({
        ok: true,
        data: {
          success: true,
          report: {
            has_conflicts: false,
            has_hard_conflicts: false,
            total_conflicts: 0,
            hard_conflicts_count: 0,
            conflicts: [],
          },
        },
      }),
      submitProposalRoomValidation: vi.fn().mockResolvedValue({
        ok: true,
        data: { success: true, message: 'Submitted', data: { id: 501, status: 'ROOM_VALIDATION' } },
      }),
      validateProposalRooms: vi.fn().mockResolvedValue({
        ok: true,
        data: { success: true, message: 'Validated', data: { id: 501, status: 'FACULTY_COORDINATION' } },
      }),
      sendProposalFacultyCoordination: vi.fn().mockResolvedValue({
        ok: true,
        data: { success: true, message: 'Sent', data: { id: 501, status: 'FACULTY_COORDINATION' } },
      }),
      facultyRespondProposal: vi.fn().mockResolvedValue({
        ok: true,
        data: { success: true, message: 'Feedback recorded', data: { id: 501 } },
      }),
      finalizeProposal: vi.fn().mockResolvedValue({
        ok: true,
        data: { success: true, message: 'Finalized', data: { id: 501, status: 'DEPARTMENT_FINALIZATION' } },
      }),
      publishProposal: vi.fn().mockResolvedValue({
        ok: true,
        data: { success: true, message: 'Published', data: { id: 501, status: 'PUBLISHED' } },
      }),
      getProposalComments: vi.fn().mockResolvedValue({
        ok: true,
        data: [],
      }),
      addProposalComment: vi.fn().mockResolvedValue({
        ok: true,
        data: { id: 1, comment: 'Test note', author_name: 'HOD', created_at: new Date().toISOString() },
      }),
    },
    academicsApi: {
      getDepartments: vi.fn().mockResolvedValue({
        ok: true,
        data: { results: [{ id: 1, name: 'Computer Science & Engineering', code: 'CSE' }] },
      }),
      getDivisions: vi.fn().mockResolvedValue({
        ok: true,
        data: { results: [{ id: 1, name: 'A' }] },
      }),
    },
    attendanceApi: {
      getHistoryOptions: vi.fn().mockResolvedValue({
        ok: true,
        data: {
          filter_options: {
            academic_years: [{ id: 2, name: 'AY 2026-27' }],
            semesters: [{ id: 6, name: 'Semester 6', semester_number: 6 }],
            subjects: [],
            divisions: [],
          },
        },
      }),
    },
  };
});

describe('Collaborative Timetable Planning & Room Availability System', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('renders Space Allocation tabs, room inventory KPIs, and utilization cards', async () => {
    render(
      <MemoryRouter>
        <AppProvider>
          <SpaceAllocation />
        </AppProvider>
      </MemoryRouter>
    );

    // Verify main headings and tabs
    expect(screen.getByText(/Institutional Space Allocation & Room Inspector/i)).toBeDefined();
    expect(screen.getByText(/Room Inventory & Capacity/i)).toBeDefined();
    expect(screen.getByText(/Live Room Availability Checker/i)).toBeDefined();
    expect(screen.getByText(/Proposals Awaiting Room Validation/i)).toBeDefined();
    expect(screen.getByText(/Weekly Timetable Slots/i)).toBeDefined();

    // Verify room dashboard KPIs
    await waitFor(() => {
      expect(screen.getByText('Room 204')).toBeDefined();
      expect(screen.getByText('Lab 302')).toBeDefined();
      expect(screen.getByText(/Shared across multiple departments/i)).toBeDefined();
    });
  });

  it('allows Institute Office to test live room availability queries', async () => {
    render(
      <MemoryRouter>
        <AppProvider>
          <SpaceAllocation />
        </AppProvider>
      </MemoryRouter>
    );

    // Switch to Checker tab
    const checkerTab = screen.getByText(/Live Room Availability Checker/i);
    fireEvent.click(checkerTab);

    // Verify query form is rendered
    expect(screen.getByText(/Live Space Availability Engine/i)).toBeDefined();
    const checkBtn = screen.getByText(/Check Space Availability/i);
    expect(checkBtn).toBeDefined();

    // Trigger check
    fireEvent.click(checkBtn);

    await waitFor(() => {
      expect(roomsApi.getRoomAvailability).toHaveBeenCalled();
      expect(screen.getByText(/Available Rooms for Proposed Window/i)).toBeDefined();
    });
  });

  it('renders HOD Department Timetable Planner with teaching requirements and proposed slots', async () => {
    render(
      <MemoryRouter>
        <AppProvider>
          <DepartmentTimetablePlanner />
        </AppProvider>
      </MemoryRouter>
    );

    // Check header
    expect(screen.getByText(/Collaborative Department Timetable Planner/i)).toBeDefined();

    // Requirements loaded
    await waitFor(() => {
      expect(screen.getByText(/Department Teaching Requirements/i)).toBeDefined();
      expect(screen.getAllByText('CS601').length).toBeGreaterThan(0);
      expect(screen.getByText('CS602')).toBeDefined();
      expect(screen.getByText(/65 students/i)).toBeDefined();
    });

    // Check proposal grid and controls
    expect(screen.getByText(/Check Collisions/i)).toBeDefined();
    expect(screen.getByText(/Timetable Proposal Sem 6 Div A/i)).toBeDefined();
  });

  it('renders Faculty Scheduling Preferences button and Coordination Banner in Faculty Timetable', async () => {
    render(
      <MemoryRouter>
        <AppProvider>
          <FacultyTimetable />
        </AppProvider>
      </MemoryRouter>
    );

    // Verify "My Scheduling Preferences" button
    const prefBtn = screen.getByLabelText(/My Scheduling Preferences/i);
    expect(prefBtn).toBeDefined();

    // Verify coordination proposals banner
    await waitFor(() => {
      expect(screen.getByText(/Timetable Proposals Awaiting Faculty Coordination/i)).toBeDefined();
      expect(screen.getByText(/Compiler Design/i)).toBeDefined();
    });

    // Open preferences dialog
    fireEvent.click(prefBtn);
    expect(screen.getByText(/My Scheduling Preferences & Workload Constraints/i)).toBeDefined();
    expect(screen.getByText(/Maximum Daily Teaching Hours/i)).toBeDefined();
  });
});
