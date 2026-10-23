import { describe, it, expect, vi, beforeEach } from 'vitest';
import {
  authApi,
  auditApi,
  academicsApi,
  roomsApi,
  facultyApi,
  correctionsApi,
  timetableApi,
} from '../lib/api';

describe('Phase 3 — Full-Stack API Contract Verification', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it('SEC-AUTH: authApi.getCurrentUser correctly unwraps { success: true, user } envelope', async () => {
    const mockUser = {
      id: 2,
      email: 'hod.it@college.edu',
      full_name: 'Dr. V. M. Deshmukh',
      role: 'HOD',
      department: 1,
      is_active: true,
    };
    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      new Response(JSON.stringify({ success: true, user: mockUser }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      })
    );

    const res = await authApi.getCurrentUser();
    expect(res.ok).toBe(true);
    expect(res.data).not.toBeNull();
    expect(res.data?.email).toBe('hod.it@college.edu');
    expect(res.data?.role).toBe('HOD');
  });

  it('GAP-1: auditApi.getAuditEntries correctly targets /audit/logs/', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      new Response(JSON.stringify({ count: 1, results: [] }), { status: 200, headers: { 'Content-Type': 'application/json' } })
    );

    const res = await auditApi.getAuditEntries({ page: '1' });
    expect(res.ok).toBe(true);
    expect(fetchSpy).toHaveBeenCalledTimes(1);
    const calledUrl = fetchSpy.mock.calls[0][0] as string;
    expect(calledUrl).toContain('/audit/logs/');
    expect(calledUrl).not.toBe('/api/v1/audit/?page=1');
  });

  it('GAP-12: academicsApi.getSubjects queries /academics/subjects/', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      new Response(JSON.stringify({ count: 1, results: [{ id: 1, code: 'CS601', name: 'ML' }] }), { status: 200, headers: { 'Content-Type': 'application/json' } })
    );

    const res = await academicsApi.getSubjects();
    expect(res.ok).toBe(true);
    const calledUrl = fetchSpy.mock.calls[0][0] as string;
    expect(calledUrl).toContain('/academics/subjects/');
  });

  it('GAP-12: academicsApi.getAcademicYears queries /academics/academic-years/', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      new Response(JSON.stringify({ count: 1, results: [{ id: 1, label: '2026-27', is_current: true }] }), { status: 200, headers: { 'Content-Type': 'application/json' } })
    );

    const res = await academicsApi.getAcademicYears();
    expect(res.ok).toBe(true);
    const calledUrl = fetchSpy.mock.calls[0][0] as string;
    expect(calledUrl).toContain('/academics/academic-years/');
  });

  it('GAP-12: roomsApi.getRooms queries /rooms/rooms/', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      new Response(JSON.stringify({ count: 1, results: [{ id: 1, name: 'Room 206', room_number: '206' }] }), { status: 200, headers: { 'Content-Type': 'application/json' } })
    );

    const res = await roomsApi.getRooms();
    expect(res.ok).toBe(true);
    const calledUrl = fetchSpy.mock.calls[0][0] as string;
    expect(calledUrl).toContain('/rooms/rooms/');
  });

  it('GAP-12: facultyApi.getFaculty queries /auth/users/?role=FACULTY', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      new Response(JSON.stringify({ count: 1, results: [{ id: 2, full_name: 'Prof. S. Patil', email: 's.patil@gcoek.ac.in' }] }), { status: 200, headers: { 'Content-Type': 'application/json' } })
    );

    const res = await facultyApi.getFaculty();
    expect(res.ok).toBe(true);
    const calledUrl = fetchSpy.mock.calls[0][0] as string;
    expect(calledUrl).toContain('/auth/users/');
    expect(calledUrl).toContain('role=FACULTY');
  });

  it('GAP-3 & GAP-10: correctionsApi.reviewCorrection issues POST with approved and remarks payload', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      new Response(JSON.stringify({ success: true, message: 'Approved' }), { status: 200, headers: { 'Content-Type': 'application/json' } })
    );

    const res = await correctionsApi.reviewCorrection(42, { approved: true, remarks: 'Verified lab attendance' });
    expect(res.ok).toBe(true);
    const [calledUrl, options] = fetchSpy.mock.calls[0];
    expect(calledUrl).toContain('/corrections/requests/42/review/');
    expect(options?.method).toBe('POST');
    const body = JSON.parse(options?.body as string);
    expect(body.approved).toBe(true);
    expect(body.remarks).toBe('Verified lab attendance');
  });

  it('GAP-2: timetableApi.createSlot submits structured slot attributes', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      new Response(JSON.stringify({ id: 99, success: true }), { status: 201, headers: { 'Content-Type': 'application/json' } })
    );

    const res = await timetableApi.createSlot({
      academic_year: 1,
      division: 3,
      subject: 4,
      faculty: 2,
      room: 5,
      day_of_week: 1,
      start_time: '09:00:00',
      end_time: '10:00:00',
      session_type: 'THEORY',
    });
    expect(res.ok).toBe(true);
    const [calledUrl, options] = fetchSpy.mock.calls[0];
    expect(calledUrl).toContain('/timetable/slots/');
    expect(options?.method).toBe('POST');
    const body = JSON.parse(options?.body as string);
    expect(body.division).toBe(3);
    expect(body.subject).toBe(4);
    expect(body.faculty).toBe(2);
    expect(body.room).toBe(5);
  });
});
