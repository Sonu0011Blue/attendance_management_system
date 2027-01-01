import type { PendingAttendanceOperation } from '../../lib/offlineStorage';
import {
  updateOperation,
  deleteOperation,
} from '../../lib/offlineStorage';
import { syncApi } from '../../lib/api';
import type { LectureSession } from '../../types';

export async function executeSyncOperation(
  op: PendingAttendanceOperation,
  patchSession: (id: string, fn: (prev: LectureSession) => LectureSession) => void,
  stamp: () => string
): Promise<boolean> {
  try {
    await updateOperation(op.operationId, { status: 'syncing', lastAttemptAt: stamp() });
    patchSession(op.sessionId, (x) => ({ ...x, syncStatus: 'syncing' }));

    const numericSessionId = Number(op.sessionId);
    if (!numericSessionId || isNaN(numericSessionId) || numericSessionId <= 0) {
      await updateOperation(op.operationId, {
        status: 'failed',
        lastErrorCategory: 'VALIDATION',
        lastErrorMessage: `Invalid backend session ID "${op.sessionId}". Server requires an authoritative integer session ID.`,
      });
      patchSession(op.sessionId, (x) => ({
        ...x,
        pendingSync: true,
        syncStatus: 'failed',
        syncError: `Invalid session ID "${op.sessionId}".`,
      }));
      return false;
    }

    const res = await syncApi.syncAttendance({
      idempotency_key: op.operationId,
      session_id: numericSessionId,
      records: op.records,
      structured_topic: op.structured_topic,
      finalize: op.finalize,
      mode: op.mode,
    });

    if (res.ok && res.data && res.data.success) {
      await deleteOperation(op.operationId);
      // Reflect the authoritative server state (e.g. FINALIZED) instead of the local draft state.
      const serverState = String(res.data.state || '').toUpperCase();
      const serverRecord: LectureSession['record'] | undefined =
        serverState === 'FINALIZED' ? 'finalized'
        : serverState === 'REVIEWED' ? 'reviewed'
        : serverState === 'INCOMPLETE_RECORDS' ? 'incomplete'
        : serverState ? 'draft'
        : undefined;
      patchSession(op.sessionId, (x) => ({
        ...x,
        ...(serverRecord ? { record: serverRecord } : {}),
        pendingSync: false,
        syncStatus: 'synced',
        syncError: undefined,
        draftSavedAt: stamp(),
      }));
      return true;
    }

    const err = res.error;
    const errCode = err?.code || '';
    const errDetails = (err?.details as Record<string, any>)?.error?.details || {};
    const errMsg = err?.message || 'Sync failed.';

    if (errCode === 'SYNC_CONFLICT' || errCode === 'HTTP_409') {
      await updateOperation(op.operationId, {
        status: 'conflict',
        lastErrorCategory: 'CONFLICT',
        lastErrorMessage: errMsg,
        conflictDetails: errDetails,
      });
      patchSession(op.sessionId, (x) => ({
        ...x,
        pendingSync: true,
        syncStatus: 'conflict',
        syncError: errMsg,
        conflictDetails: errDetails,
      }));
    } else if (errCode === 'PERMISSION_DENIED' || errCode === 'HTTP_403') {
      // SYNC-01-FE: Terminal authorization failure (e.g. session reallocated or faculty unauthorized).
      // Stop infinite background retries, preserve the draft in IndexedDB, and alert the faculty.
      const authErrMsg = errMsg || 'Permission denied: Not authorized to submit attendance for this session.';
      await updateOperation(op.operationId, {
        status: 'failed',
        lastErrorCategory: 'AUTH',
        lastErrorMessage: authErrMsg,
      });
      patchSession(op.sessionId, (x) => ({
        ...x,
        pendingSync: true,
        syncStatus: 'failed',
        syncError: authErrMsg,
      }));
    } else if (errCode === 'HTTP_401') {
      await updateOperation(op.operationId, {
        status: 'failed',
        lastErrorCategory: 'AUTH',
        lastErrorMessage: 'Authentication token expired. Please re-authenticate.',
      });
      patchSession(op.sessionId, (x) => ({
        ...x,
        pendingSync: true,
        syncStatus: 'failed',
        syncError: 'Authentication expired.',
      }));
    } else {
      await updateOperation(op.operationId, {
        status: 'failed',
        lastErrorCategory: 'NETWORK',
        lastErrorMessage: errMsg,
        retryCount: op.retryCount + 1,
      });
      patchSession(op.sessionId, (x) => ({
        ...x,
        pendingSync: true,
        syncStatus: 'failed',
        syncError: errMsg,
      }));
    }
    return false;
  } catch (unexpectedErr: any) {
    await updateOperation(op.operationId, {
      status: 'failed',
      lastErrorCategory: 'NETWORK',
      lastErrorMessage: unexpectedErr?.message || 'Network unreachable',
      retryCount: op.retryCount + 1,
    });
    patchSession(op.sessionId, (x) => ({
      ...x,
      pendingSync: true,
      syncStatus: 'failed',
      syncError: unexpectedErr?.message || 'Network unreachable',
    }));
    return false;
  }
}
