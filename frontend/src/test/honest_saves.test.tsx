import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { ToastProvider } from '../components/Toast';
import { AppProvider, nearestPeriod } from '../store/AppStore';
import TimetableSetup from '../pages/admin/TimetableSetup';
import Students from '../pages/admin/Students';
import { academicsApi, facultyApi, orThrow, roomsApi, studentsApi, timetableApi } from '../lib/api';

const ok = (data: unknown) => ({ ok: true, error: null, data }) as never;
const refused = (message: string) => ({ ok: false, data: null, error: { code: 'X', message } }) as never;
const list = (...results: unknown[]) => ok({ count: results.length, results });

const show = (page: React.ReactNode) =>
  render(<MemoryRouter><ToastProvider><AppProvider>{page}</AppProvider></ToastProvider></MemoryRouter>);

beforeEach(() => {
  vi.restoreAllMocks();
  vi.spyOn(academicsApi, 'getDivisions').mockResolvedValue(list({ id: 41, name: 'TY-A', code: '', semester: 7 }));
  vi.spyOn(academicsApi, 'getSubjects').mockResolvedValue(
    list({ id: 51, code: 'CS5', name: 'Nets', semester: 7, subject_type: 'LAB' }, { id: 52, code: 'ME1', name: 'Other', semester: 8, subject_type: 'THEORY' }));
  vi.spyOn(academicsApi, 'getAcademicYears').mockResolvedValue(list({ id: 61, name: '2026-2027', is_current: true, end_date: '2027-05-31' }));
  vi.spyOn(roomsApi, 'getRooms').mockResolvedValue(list({ id: 71, name: 'Lab 3' }));
  vi.spyOn(facultyApi, 'getFaculty').mockImplementation(async (p) => (p?.role ? list() : list({ id: 81, full_name: 'T One' })));
});

describe('timetable setup', () => {
  const fill = async () => {
    show(<TimetableSetup />);
    await screen.findByRole('option', { name: /CS5/ });
    fireEvent.change(screen.getByLabelText(/Subject/), { target: { value: '51' } });
    fireEvent.change(screen.getByLabelText(/Teacher/), { target: { value: '81' } });
    fireEvent.change(screen.getByLabelText(/Room/), { target: { value: '71' } });
    fireEvent.change(screen.getByLabelText(/Batch/), { target: { value: 'a1' } });
  };

  it('sends the chosen records and offers only the subjects of that class', async () => {
    const create = vi.spyOn(timetableApi, 'createSlot').mockResolvedValue(ok({ id: 9 }));
    await fill();
    expect(screen.queryByRole('option', { name: /ME1/ })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Check and save' }));
    await waitFor(() => expect(create).toHaveBeenCalledWith(expect.objectContaining({
      academic_year: 61, division: 41, subject: 51, faculty: 81, room: 71, session_type: 'LAB', batch: 'A1',
    })));
    await screen.findByText('Slot saved.');
  });

  it('shows the clash, never success, and overrides only with a reason', async () => {
    const create = vi.spyOn(timetableApi, 'createSlot').mockResolvedValue(refused('Room Lab 3 is already booked.'));
    await fill();
    fireEvent.click(screen.getByRole('button', { name: 'Check and save' }));
    await screen.findByText(/already booked/);
    expect(screen.queryByText('Slot saved.')).toBeNull();
    const force = screen.getByRole('button', { name: 'Save despite clash' }) as HTMLButtonElement;
    expect(force.disabled).toBe(true);
    fireEvent.change(screen.getByLabelText(/Save anyway/), { target: { value: 'Joint lecture' } });
    fireEvent.click(force);
    await waitFor(() => expect(create).toHaveBeenLastCalledWith(
      expect.objectContaining({ override_conflicts: true, override_reason: 'Joint lecture' })));
  });
});

describe('student import', () => {
  it('checks the file first and reports a failed import', async () => {
    const send = vi.spyOn(studentsApi, 'importFile').mockResolvedValueOnce(ok({ data: {
      total_rows: 2, would_import: 1, would_update: 0, errors: 1, error_details: [{ row: 3, error: "Division 'X' does not exist." }],
    } })).mockResolvedValueOnce(refused('Server is busy.'));
    const { container } = show(<Students />);
    fireEvent.click((await screen.findAllByRole('button', { name: /import/i }))[0]);
    const file = new File(['prn'], 's.csv');
    fireEvent.change(await waitFor(() => (container.ownerDocument.querySelector('input[type=file]') as HTMLInputElement)), { target: { files: [file] } });
    await screen.findByText(/Division 'X' does not exist/);
    expect(send).toHaveBeenLastCalledWith(file, { dryRun: true });
    fireEvent.click(screen.getByRole('button', { name: 'Import 1 students' }));
    await screen.findByText('Server is busy.');
    expect(screen.queryByText(/students added/)).toBeNull();
  });
});

describe('server refusals', () => {
  it('names the field at fault and can be turned into an exception', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({
      error: { code: 'VALIDATION_ERROR', message: 'An error occurred.', details: { reason: ['This field may not be blank.'] } },
    }), { status: 400 })));
    await expect(orThrow(timetableApi.saveMyPreferences({}))).rejects.toThrow('Reason: This field may not be blank.');
    vi.unstubAllGlobals();
  });
});

it('places lectures at the closest standard period', () => {
  expect(['08:00', '09:15', '12:30', '14:00', '16:15:00'].map(nearestPeriod)).toEqual([0, 0, 3, 4, 5]);
});
