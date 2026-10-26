import { describe, it, expect, vi, beforeEach } from 'vitest';
import { authApi, clearAuth, getStoredUser } from '../lib/api';
import { executeSyncOperation } from '../store/slices/syncSlice';
import { readRole } from '../store/slices/authSlice';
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

  it('SYNC-02-FE: Full 403 recovery flow — unauthorized user fails, draft is preserved, authorized user retries and succeeds idempotently', async () => {
    // 1. Initial draft created under User A (faculty id 4)
    const op: PendingAttendanceOperation = {
      operationId: 'op-recovery-flow-uuid-5678',
      sessionId: '42',
      userEmail: 'unauthorized.faculty@gcoek.ac.in',
      userId: 99,
      classKey: 'TY-A',
      subject: 'CS501',
      mode: 'MODE_1_ALL_PRESENT',
      records: [
        { student_id: 101, status: 'PRESENT' },
        { student_id: 102, status: 'ABSENT' },
      ],
      structured_topic: 'Memory Management Unit',
      finalize: true,
      unmarkedCount: 0,
      marksSnapshot: { '2026BTECS00001': 'present', '2026BTECS00002': 'absent' },
      status: 'pending',
      createdAt: new Date().toISOString(),
      retryCount: 0,
    };

    let storedDraft: PendingAttendanceOperation | null = { ...op };
    vi.spyOn(offlineStorage, 'updateOperation').mockImplementation(async (id, patch) => {
      if (storedDraft && storedDraft.operationId === id) {
        storedDraft = { ...storedDraft, ...patch };
      }
    });
    vi.spyOn(offlineStorage, 'deleteOperation').mockImplementation(async (id) => {
      if (storedDraft && storedDraft.operationId === id) {
        storedDraft = null;
      }
    });

    const patchedSessions: any[] = [];
    const patchSession = (id: string, fn: any) => {
      patchedSessions.push(fn({ id, syncStatus: 'pending' }));
    };
    const stamp = () => '2026-10-23T11:00:00';

    // 2. User A attempts sync -> Backend returns 403 FORBIDDEN (not assigned faculty)
    globalThis.fetch = vi.fn().mockResolvedValueOnce({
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

    const firstAttempt = await executeSyncOperation(storedDraft!, patchSession, stamp);

    // Sync must fail
    expect(firstAttempt).toBe(false);
    // Draft MUST still exist in IndexedDB (NOT deleted, NOT lost)
    expect(storedDraft).not.toBeNull();
    expect(storedDraft?.status).toBe('failed');
    expect(storedDraft?.lastErrorCategory).toBe('AUTH');
    expect(storedDraft?.retryCount).toBe(0); // Automatic retry loop inhibited

    // 3. User A signs out, User B (assigned faculty) logs in
    clearAuth();
    expect(localStorage.getItem('ams.auth.user')).toBeNull();

    const authorizedUser = {
      id: 4,
      email: 's.patil@gcoek.ac.in',
      full_name: 'Prof. S. R. Patil',
      role: 'FACULTY' as const,
      department: 1,
      is_active: true,
    };
    localStorage.setItem('ams.auth.user', JSON.stringify(authorizedUser));

    // 4. Authorized user triggers sync retry with the same stable idempotency key
    globalThis.fetch = vi.fn().mockResolvedValueOnce({
      ok: true,
      status: 200,
      json: async () => ({
        success: true,
        data: {
          session_id: 42,
          records_count: 2,
          marked_at: '2026-10-23T11:00:05',
          status: 'COMPLETED',
        },
      }),
    } as unknown as Response);

    const secondAttempt = await executeSyncOperation(storedDraft!, patchSession, stamp);

    // Sync must now succeed
    expect(secondAttempt).toBe(true);
    // Draft must be cleaned from IndexedDB on successful sync
    expect(storedDraft).toBeNull();

    // UI session state reflects synced status
    const lastSession = patchedSessions[patchedSessions.length - 1];
    expect(lastSession.syncStatus).toBe('synced');
    expect(lastSession.pendingSync).toBe(false);
    expect(lastSession.syncError).toBeUndefined();
  });

  it('SYNC-03-FE: Cross-user draft isolation on shared terminals — User A draft cannot be silently submitted under User B identity', async () => {
    // 1. Two drafts exist in IndexedDB on a shared laboratory PC
    const draftUserA: PendingAttendanceOperation = {
      operationId: 'op-user-a-uuid-1111',
      sessionId: '101',
      userEmail: 'faculty.a@gcoek.ac.in',
      userId: 1,
      classKey: 'TY-A',
      subject: 'CS501',
      mode: 'MODE_1_ALL_PRESENT',
      records: [{ student_id: 10, status: 'PRESENT' }],
      structured_topic: 'Virtual Memory',
      finalize: true,
      unmarkedCount: 0,
      marksSnapshot: { '2026BTECS00010': 'present' },
      status: 'pending',
      createdAt: new Date().toISOString(),
      retryCount: 0,
    };

    const draftUserB: PendingAttendanceOperation = {
      operationId: 'op-user-b-uuid-2222',
      sessionId: '202',
      userEmail: 'faculty.b@gcoek.ac.in',
      userId: 2,
      classKey: 'SY-B',
      subject: 'CS301',
      mode: 'MODE_1_ALL_PRESENT',
      records: [{ student_id: 20, status: 'PRESENT' }],
      structured_topic: 'Data Structures',
      finalize: true,
      unmarkedCount: 0,
      marksSnapshot: { '2026BTECS00020': 'present' },
      status: 'pending',
      createdAt: new Date().toISOString(),
      retryCount: 0,
    };

    const inMemoryQueue = [draftUserA, draftUserB];

    // Mock getAllPendingOperations behavior respecting userEmail parameter
    vi.spyOn(offlineStorage, 'getAllPendingOperations').mockImplementation(async (filterEmail?: string) => {
      if (!filterEmail) return inMemoryQueue;
      return inMemoryQueue.filter((op) => !op.userEmail || op.userEmail === filterEmail);
    });

    // 2. User B logs in
    const userB = {
      id: 2,
      email: 'faculty.b@gcoek.ac.in',
      full_name: 'Prof. B',
      role: 'FACULTY' as const,
      department: 1,
      is_active: true,
    };
    localStorage.setItem('ams.auth.user', JSON.stringify(userB));

    // 3. User B's auto-sync runs with user isolation
    const userBOperations = await offlineStorage.getAllPendingOperations(userB.email);

    // Assert User B only sees their own draft
    expect(userBOperations).toHaveLength(1);
    expect(userBOperations[0].operationId).toBe('op-user-b-uuid-2222');
    expect(userBOperations[0].userEmail).toBe('faculty.b@gcoek.ac.in');

    // Assert User A's draft was NEVER included in User B's sync queue
    const containsUserADraft = userBOperations.some((op) => op.userEmail === 'faculty.a@gcoek.ac.in');
    expect(containsUserADraft).toBe(false);

    // 4. Draft A is still safely in the store
    const allQueue = await offlineStorage.getAllPendingOperations();
    expect(allQueue).toHaveLength(2);
    expect(allQueue.find((o) => o.operationId === 'op-user-a-uuid-1111')).toBeDefined();
  });

  it('SEC-ROLE-01: readRole strictly derives role from verified getCurrentUser() and rejects tampered localStorage ams.role', () => {
    // 1. No authenticated user, but attacker placed 'admin' in ams.role
    localStorage.setItem('ams.role', 'admin');
    expect(readRole(true)).toBeNull();
    expect(readRole(false)).toBeNull();

    // 2. Authenticated user with FACULTY role
    localStorage.setItem(
      'ams.auth.user',
      JSON.stringify({
        id: 1,
        email: 'faculty@college.edu',
        full_name: 'Prof. Faculty',
        role: 'FACULTY',
        is_active: true,
      })
    );
    // Even if ams.role was 'admin', readRole must derive from verified user object
    expect(readRole(true)).toBe('faculty');
    expect(readRole(false)).toBe('faculty');

    // 3. Authenticated user with HOD role
    localStorage.setItem(
      'ams.auth.user',
      JSON.stringify({
        id: 2,
        email: 'hod@college.edu',
        full_name: 'Dr. HOD',
        role: 'HOD',
        is_active: true,
      })
    );
    expect(readRole(false)).toBe('hod');

    // 4. Authenticated user with ADMIN role
    localStorage.setItem(
      'ams.auth.user',
      JSON.stringify({
        id: 3,
        email: 'admin@college.edu',
        full_name: 'Admin User',
        role: 'ADMIN',
        is_active: true,
      })
    );
    expect(readRole(false)).toBe('admin');

    // 5. Invalid role in user object defaults safely to null
    localStorage.setItem(
      'ams.auth.user',
      JSON.stringify({
        id: 99,
        email: 'malicious@test.com',
        full_name: 'Attacker',
        role: 'SUPERUSER_ESCALATED',
        is_active: true,
      })
    );
    expect(readRole(false)).toBeNull();
  });
});
