import { useState, useCallback } from 'react';
import type { Role, AuditRole } from '../../types';
import { authApi, clearAuth, getCurrentUser } from '../../lib/api';
import { clearOfflineDatabase } from '../../lib/offlineStorage';

export const ROLE_KEY = 'ams.role';
export const AUDIT_ROLE: Record<Role, AuditRole> = {
  faculty: 'Faculty',
  hod: 'HOD',
  admin: 'Admin',
  principal: 'Principal',
  office: 'Institute Office',
  platform: 'Platform Admin',
};

export const normalizeRole = (roleStr?: string | null): Role | null => {
  if (!roleStr) return null;
  const r = roleStr.toLowerCase().trim();
  if (r === 'faculty' || r === 'hod' || r === 'admin' || r === 'principal') return r as Role;
  if (r === 'office' || r === 'institute_office') return 'office';
  if (r === 'platform' || r === 'platform_admin') return 'platform';
  return null;
};

export const readRole = (_allowDemoSeed: boolean = false): Role | null => {
  try {
    const user = getCurrentUser();
    if (user && user.role) {
      return normalizeRole(user.role);
    }
    return null;
  } catch {
    return null;
  }
};

export function useAuthSlice(allowDemoSeed: boolean = false) {
  const [role, setRole] = useState<Role | null>(() => readRole(allowDemoSeed));

  const signIn = useCallback((r: Role | string) => {
    const normalized = normalizeRole(r) || (r as Role);
    setRole(normalized);
    try {
      localStorage.setItem(ROLE_KEY, normalized);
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
