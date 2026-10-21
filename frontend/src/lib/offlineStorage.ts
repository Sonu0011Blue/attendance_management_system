/**
 * Durable Client-Side Offline Storage for AMS using Native IndexedDB.
 *
 * Guarantees that un-synced attendance marks survive page refreshes, tab closures,
 * and browser restarts without relying on transient React memory or insecure localStorage.
 */

export type SyncStatus = 'pending' | 'syncing' | 'synced' | 'failed' | 'conflict';
export type SyncErrorCategory = 'NETWORK' | 'AUTH' | 'CONFLICT' | 'VALIDATION' | 'SERVER' | 'UNKNOWN';

export interface AttendanceRecordPayload {
  student_id: number;
  status: 'PRESENT' | 'ABSENT';
}

export interface PendingAttendanceOperation {
  operationId: string;                    // Stable RFC4122 UUID generated once per submission
  sessionId: string;                      // Backend / Local session ID
  userEmail?: string;                     // Authoritative institutional email of faculty who marked this
  userId?: number;                        // Authoritative backend user ID
  classKey: string;
  batch?: string;
  subject: string;
  mode: 'MODE_1_ALL_PRESENT' | 'MODE_2_ALL_ABSENT';
  records: AttendanceRecordPayload[];
  structured_topic: string;
  finalize: boolean;
  unmarkedCount: number;
  marksSnapshot: Record<string, 'present' | 'absent' | 'unmarked'>; // For exact UI roster restoration
  status: SyncStatus;
  createdAt: string;                      // ISO 8601
  lastAttemptAt?: string;                 // ISO 8601
  retryCount: number;
  lastErrorCategory?: SyncErrorCategory;
  lastErrorMessage?: string;
  conflictDetails?: Record<string, any>;
}

const DB_NAME = 'AMS_OFFLINE_DB';
const DB_VERSION = 1;
const QUEUE_STORE = 'attendance_queue';

/**
 * Generate a cryptographically strong RFC4122 UUID v4.
 */
export function generateOperationId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
    const bytes = new Uint8Array(16);
    crypto.getRandomValues(bytes);
    bytes[6] = (bytes[6] & 0x0f) | 0x40; // RFC4122 v4
    bytes[8] = (bytes[8] & 0x3f) | 0x80;
    return [...bytes]
      .map((b, i) => (i === 4 || i === 6 || i === 8 || i === 10 ? '-' : '') + b.toString(16).padStart(2, '0'))
      .join('');
  }
  // Deterministic fallback for environments without Web Crypto
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    const v = c === 'x' ? r : (r & 0x3) | 0x8;
    return v.toString(16);
  });
}

/**
 * Open or upgrade the IndexedDB database.
 */
export function openOfflineDatabase(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof window === 'undefined' || !window.indexedDB) {
      return reject(new Error('IndexedDB is not supported in this browser environment.'));
    }

    const request = window.indexedDB.open(DB_NAME, DB_VERSION);

    request.onupgradeneeded = (event) => {
      const db = (event.target as IDBOpenDBRequest).result;
      if (!db.objectStoreNames.contains(QUEUE_STORE)) {
        const store = db.createObjectStore(QUEUE_STORE, { keyPath: 'operationId' });
        store.createIndex('sessionId', 'sessionId', { unique: false });
        store.createIndex('status', 'status', { unique: false });
        store.createIndex('createdAt', 'createdAt', { unique: false });
      }
    };

    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error || new Error('Failed to open IndexedDB.'));
  });
}

/**
 * Persist an offline attendance submission into IndexedDB.
 * Must succeed before the UI presents "Saved offline".
 */
export async function savePendingOperation(op: PendingAttendanceOperation): Promise<void> {
  const db = await openOfflineDatabase();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(QUEUE_STORE, 'readwrite');
    const store = tx.objectStore(QUEUE_STORE);
    const request = store.put(op);

    request.onsuccess = () => resolve();
    request.onerror = () => reject(request.error || new Error('IndexedDB put failed.'));
  });
}

/**
 * Retrieve all pending or failed attendance submissions from the queue.
 * Optionally isolates queries to the currently authenticated user's email,
 * preventing cross-user data leakage on shared computers.
 */
export async function getAllPendingOperations(userEmail?: string): Promise<PendingAttendanceOperation[]> {
  const db = await openOfflineDatabase();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(QUEUE_STORE, 'readonly');
    const store = tx.objectStore(QUEUE_STORE);
    const request = store.getAll();

    request.onsuccess = () => {
      let ops = (request.result as PendingAttendanceOperation[]) || [];
      // Filter out operations that are fully synced
      ops = ops.filter((o) => o.status !== 'synced');
      // If userEmail is provided, enforce user isolation on shared terminals
      if (userEmail) {
        ops = ops.filter((o) => !o.userEmail || o.userEmail === userEmail);
      }
      resolve(ops);
    };
    request.onerror = () => reject(request.error || new Error('IndexedDB getAll failed.'));
  });
}

/**
 * Find an existing pending operation by session ID.
 */
export async function getOperationBySession(sessionId: string): Promise<PendingAttendanceOperation | undefined> {
  const db = await openOfflineDatabase();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(QUEUE_STORE, 'readonly');
    const store = tx.objectStore(QUEUE_STORE);
    const index = store.index('sessionId');
    const request = index.getAll(sessionId);

    request.onsuccess = () => {
      const ops = (request.result as PendingAttendanceOperation[]) || [];
      const active = ops.find((o) => o.status !== 'synced');
      resolve(active);
    };
    request.onerror = () => reject(request.error || new Error('IndexedDB index query failed.'));
  });
}

/**
 * Update the state of an existing operation in the queue.
 */
export async function updateOperation(
  operationId: string,
  updates: Partial<PendingAttendanceOperation>
): Promise<void> {
  const db = await openOfflineDatabase();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(QUEUE_STORE, 'readwrite');
    const store = tx.objectStore(QUEUE_STORE);
    const getReq = store.get(operationId);

    getReq.onsuccess = () => {
      const existing = getReq.result as PendingAttendanceOperation | undefined;
      if (!existing) {
        return reject(new Error(`Operation ${operationId} not found in IndexedDB.`));
      }
      const updated = { ...existing, ...updates };
      const putReq = store.put(updated);
      putReq.onsuccess = () => resolve();
      putReq.onerror = () => reject(putReq.error || new Error('Failed to update operation in IndexedDB.'));
    };
    getReq.onerror = () => reject(getReq.error || new Error('Failed to get operation from IndexedDB.'));
  });
}

/**
 * Delete a synchronized operation from IndexedDB.
 */
export async function deleteOperation(operationId: string): Promise<void> {
  const db = await openOfflineDatabase();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(QUEUE_STORE, 'readwrite');
    const store = tx.objectStore(QUEUE_STORE);
    const request = store.delete(operationId);

    request.onsuccess = () => resolve();
    request.onerror = () => reject(request.error || new Error('Failed to delete operation from IndexedDB.'));
  });
}

/**
 * Clear records from the offline attendance queue in IndexedDB.
 * If userEmail is provided, selectively clears only that user's records,
 * preserving any other offline work on this device.
 */
export async function clearOfflineDatabase(userEmail?: string): Promise<void> {
  const db = await openOfflineDatabase();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(QUEUE_STORE, 'readwrite');
    const store = tx.objectStore(QUEUE_STORE);

    if (!userEmail) {
      const request = store.clear();
      request.onsuccess = () => resolve();
      request.onerror = () => reject(request.error || new Error('Failed to clear IndexedDB attendance queue.'));
      return;
    }

    const getReq = store.getAll();
    getReq.onsuccess = () => {
      const ops = (getReq.result as PendingAttendanceOperation[]) || [];
      for (const op of ops) {
        if (!op.userEmail || op.userEmail === userEmail) {
          store.delete(op.operationId);
        }
      }
      tx.oncomplete = () => resolve();
    };
    getReq.onerror = () => reject(getReq.error || new Error('Failed to query IndexedDB during selective clear.'));
  });
}

// Concurrency Guard to prevent race conditions during background sync
let _syncLock = false;

export function acquireSyncLock(): boolean {
  if (_syncLock) return false;
  _syncLock = true;
  return true;
}

export function releaseSyncLock(): void {
  _syncLock = false;
}

/**
 * Cross-tab Web Locks API concurrency guard (TASK-P2-07).
 * Prevents multiple browser tabs from simultaneously executing the offline sync queue.
 * Gracefully falls back to in-memory lock if Web Locks API is unavailable.
 */
export async function withSyncLock<T>(fn: () => Promise<T>): Promise<T | null> {
  if (typeof navigator !== 'undefined' && 'locks' in navigator && typeof navigator.locks?.request === 'function') {
    try {
      return await navigator.locks.request('ams_offline_sync', { ifAvailable: true }, async (lock) => {
        if (!lock) {
          return null; // Another tab is currently synchronizing
        }
        return await fn();
      });
    } catch {
      // Fallback if locks API fails in unsupported context
    }
  }

  if (!acquireSyncLock()) {
    return null;
  }
  try {
    return await fn();
  } finally {
    releaseSyncLock();
  }
}
