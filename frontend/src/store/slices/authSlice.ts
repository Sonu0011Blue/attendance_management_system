import { useState, useCallback } from 'react';
import type { Role, AuditRole } from '../../types';
import { authApi, clearAuth, getCurrentUser } from '../../lib/api';
import { clearOfflineDatabase } from '../../lib/offlineStorage';

export const ROLE_KEY = 'ams.role';
export const AUDIT_ROLE: Record<Role, AuditRole> = { faculty: 'Faculty', hod: 'HOD', admin: 'Admin' };

export const readRole = (allowDemoSeed: boolean = false): Role | null => {
  try {
    const token = localStorage.getItem('ams.auth.token');
    const user = getCurrentUser();
    if (user && user.role) {
      const r = user.role.toLowerCase() as Role;
      if (r === 'faculty' || r === 'hod' || r === 'admin') return r;
    }
    if (allowDemoSeed) {
      const r = localStorage.getItem(ROLE_KEY) as Role | null;
      return r === 'faculty' || r === 'hod' || r === 'admin' ? r : null;
    }
    if (!token) {
      return null;
    }
    return null;
  } catch {
    return null;
  }
};

export function useAuthSlice(allowDemoSeed: boolean = false) {
  const [role, setRole] = useState<Role | null>(() => readRole(allowDemoSeed));

  const signIn = useCallback((r: Role) => {
    setRole(r);
    try {
      localStorage.setItem(ROLE_KEY, r);
    } catch {
      /* storage unavailable */
    }
  }, []);

  const signOut = useCallback(async (options?: { discardUnsynced?: boolean }): Promise<{ serverRevoked: boolean; error?: string }> => {
    const user = getCurrentUser();
    const currentUserEmail = user?.email;
    let logoutResult: { ok: boolean; error?: string } = { ok: true };

    try {
      logoutResult = await authApi.logout();
    } catch (e: any) {
      clearAuth();
      logoutResult = { ok: false, error: e?.message || 'Network unreachable' };
    }

    if (options?.discardUnsynced) {
      try {
        await clearOfflineDatabase(currentUserEmail);
      } catch (e) {
        console.warn('Could not clear offline database:', e);
      }
    }

    setRole(null);
    try {
      localStorage.removeItem(ROLE_KEY);
    } catch {
      /* storage unavailable */
    }
    return { serverRevoked: logoutResult.ok, error: logoutResult.error };
  }, []);

  return { role, setRole, signIn, signOut };
}
