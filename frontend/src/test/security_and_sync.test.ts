import { describe, it, expect, vi, beforeEach } from 'vitest';
import { authApi, clearAuth, getStoredUser } from '../lib/api';
import { executeSyncOperation } from '../store/slices/syncSlice';
import type { PendingAttendanceOperation } from '../lib/offlineStorage';
import * as offlineStorage from '../lib/offlineStorage';

describe('SEC-01-FE & SYNC-01-FE Security and Synchronization Resilience', () => {
  beforeEach(() => {
    localStorage.clear();
    vi.restoreAllMocks();
  });

  it('SEC-01-FE: verifyOtp delivers session authentication via HttpOnly cookies without storing raw bearer token in localStorage', async () => {
    const mockUser = {
      id: 4,
      email: 's.patil@gcoek.ac.in',
      full_name: 'Prof. S. R. Patil',
      role: 'FACULTY' as const,
      department: 1,
      is_active: true,
    };

    // Mock fetch response for /auth/otp/verify/
    globalThis.fetch = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        success: true,
        token: 'sensitive-raw-bearer-token-64char-hex',
        user: mockUser,
      }),
    } as unknown as Response);

    const res = await authApi.verifyOtp('s.patil@gcoek.ac.in', '123456');

    expect(res.ok).toBe(true);
    // User object is stored for frontend state hydration
    expect(getStoredUser()).toEqual(mockUser);
    // Raw bearer token MUST NOT be persisted in localStorage (SEC-01-FE)
    expect(localStorage.getItem('ams.auth.token')).toBeNull();
  });

  it('SEC-01-FE: clearAuth removes stored user and any legacy tokens upon sign out', () => {
    localStorage.setItem('ams.auth.token', 'legacy-test-token');
    localStorage.setItem('ams.auth.user', JSON.stringify({ id: 1, email: 'test@gcoek.ac.in' }));

    clearAuth();

    expect(localStorage.getItem('ams.auth.token')).toBeNull();
    expect(localStorage.getItem('ams.auth.user')).toBeNull();
  });

  it('SYNC-01-FE: executeSyncOperation handles HTTP 403 / PERMISSION_DENIED as non-retryable AUTH failure', async () => {
    const op: PendingAttendanceOperation = {
      operationId: 'op-terminal-auth-fail-1234',
      sessionId: '42',
      userEmail: 's.patil@gcoek.ac.in',
      userId: 4,
      classKey: 'TY-A',
      subject: 'CS501',
      mode: 'MODE_1_ALL_PRESENT',
      records: [{ student_id: 101, status: 'PRESENT' }],
      structured_topic: 'Operating Systems Scheduling',
      finalize: true,
      unmarkedCount: 0,
      marksSnapshot: { '2026BTECS00001': 'present' },
      status: 'pending',
      createdAt: new Date().toISOString(),
      retryCount: 0,
    };

    // Mock updateOperation and deleteOperation
    const updatedOps: Record<string, any>[] = [];
    let deleteCalled = false;

    vi.spyOn(offlineStorage, 'updateOperation').mockImplementation(async (id, patch) => {
      updatedOps.push({ id, ...patch });
    });
    vi.spyOn(offlineStorage, 'deleteOperation').mockImplementation(async () => {
      deleteCalled = true;
    });

    // Mock syncApi.syncAttendance to return HTTP 403 / PERMISSION_DENIED
    globalThis.fetch = vi.fn().mockResolvedValue({
      ok: false,
      status: 403,
      statusText: 'Forbidden',
      json: async () => ({
        success: false,
        error: {
          code: 'PERMISSION_DENIED',
          message: 'Faculty can only record attendance for their own sessions.',
        },
      }),
    } as unknown as Response);

    const patchedSessions: any[] = [];
    const patchSession = (id: string, fn: any) => {
      patchedSessions.push(fn({ id, syncStatus: 'pending' }));
    };
    const stamp = () => '2026-10-22T12:00:00';

    const result = await executeSyncOperation(op, patchSession, stamp);

    // Sync operation should report failure
    expect(result).toBe(false);

    // Draft MUST NOT be deleted from IndexedDB
    expect(deleteCalled).toBe(false);

    // Operation must be updated with status: 'failed' and lastErrorCategory: 'AUTH'
    const finalUpdate = updatedOps[updatedOps.length - 1];
    expect(finalUpdate.status).toBe('failed');
    expect(finalUpdate.lastErrorCategory).toBe('AUTH');
    expect(finalUpdate.lastErrorMessage).toContain('Faculty can only record attendance');

    // retryCount must NOT be incremented (stays 0)
    expect(finalUpdate.retryCount).toBeUndefined();

    // Session UI state must reflect failure and error message
    const lastSessionPatch = patchedSessions[patchedSessions.length - 1];
    expect(lastSessionPatch.syncStatus).toBe('failed');
    expect(lastSessionPatch.syncError).toContain('Faculty can only record attendance');
  });
});
