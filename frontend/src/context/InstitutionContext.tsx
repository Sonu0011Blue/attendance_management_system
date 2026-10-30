import React, { createContext, useContext, useEffect, useState, useCallback, useMemo } from 'react';
import { institutionsApi, type InstitutionPublicConfig, type Institution, getCurrentUser } from '../lib/api';

interface InstitutionContextValue {
  institution: InstitutionPublicConfig | null;
  loading: boolean;
  error: string | null;
  activeContextCode: string | null;
  availableInstitutions: Institution[];
  isPlatformAdmin: boolean;
  switchInstitution: (code: string | null) => Promise<void>;
  refreshInstitution: () => Promise<void>;

  // Derived institutional branding & academic accessors
  institutionName: string;
  shortName: string;
  appDisplayName: string;
  statusBadge: string;
  statutoryAttendanceThreshold: number;
  defaultAttendanceStatus: 'PRESENT' | 'UNMARKED' | 'ABSENT';
  department: string;
  semesterType: string;
  semesterNumber: string;
  academicYear: string;
  termLabel: string;
  footerText: string;
  logoUrl: string;
}

const InstitutionContext = createContext<InstitutionContextValue | undefined>(undefined);

const ACTIVE_INST_KEY = 'ams.active_institution';

export const InstitutionProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [institution, setInstitution] = useState<InstitutionPublicConfig | null>(null);
  const [availableInstitutions, setAvailableInstitutions] = useState<Institution[]>([]);
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);

  const [activeContextCode, setActiveContextCode] = useState<string | null>(() => {
    try {
      return localStorage.getItem(ACTIVE_INST_KEY);
    } catch {
      return null;
    }
  });

  const currentUser = getCurrentUser();
  const isPlatformAdmin = currentUser?.role === 'PLATFORM_ADMIN';

  const applyBranding = useCallback((config: InstitutionPublicConfig) => {
    if (typeof document !== 'undefined') {
      const displayTitle = config.app_display_name || (config.short_name ? `${config.short_name} AMS` : 'GCOEK AMS');
      if (config.name) {
        document.title = `${config.name} | ${displayTitle}`;
      } else {
        document.title = `${displayTitle} — College Attendance Management System`;
      }
      if (config.brand_color) {
        document.documentElement.style.setProperty('--color-brand-primary', config.brand_color);
      }
    }
  }, []);

  const refreshInstitution = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await institutionsApi.getPublicConfig();
      if (res.ok && res.data) {
        setInstitution(res.data);
        applyBranding(res.data);
      } else {
        setError(res.error?.message || 'Failed to load institutional profile');
      }

      if (isPlatformAdmin) {
        const listRes = await institutionsApi.getInstitutions();
        if (listRes.ok && listRes.data) {
          setAvailableInstitutions(listRes.data);
        }
      }
    } catch (err: any) {
      setError(err?.message || 'Network error fetching institution');
    } finally {
      setLoading(false);
    }
  }, [applyBranding, isPlatformAdmin]);

  const switchInstitution = useCallback(async (code: string | null) => {
    try {
      if (code) {
        localStorage.setItem(ACTIVE_INST_KEY, code);
      } else {
        localStorage.removeItem(ACTIVE_INST_KEY);
      }
      setActiveContextCode(code);
    } catch {
      /* ignore storage failure */
    }
    // Re-fetch public config under the new tenant context header
    await refreshInstitution();
  }, [refreshInstitution]);

  useEffect(() => {
    refreshInstitution();
  }, [refreshInstitution]);

  const value = useMemo<InstitutionContextValue>(() => {
    const institutionName = institution?.name || 'Government College of Engineering, Kolhapur';
    const shortName = institution?.short_name || institution?.code || 'GCOE';
    const appDisplayName = institution?.app_display_name || (shortName ? `${shortName} AMS` : 'GCOEK AMS');
    const statusBadge = institution?.status_badge || 'AUTONOMOUS';
    const statutoryAttendanceThreshold = Number(institution?.statutory_attendance_threshold || 75);
    const defaultAttendanceStatus = (institution?.default_attendance_status as any) || 'PRESENT';
    const department = institution?.active_department || 'Computer Science & Engineering';
    const semesterType = institution?.semester_type || 'Odd';
    const semesterNumber = institution?.semester_number || 'Sem V';
    const academicYear = institution?.academic_year || '2026–27';
    const termLabel = `${semesterType} semester ${academicYear}`.trim();
    const footerText =
      institution?.footer_text ||
      `${institutionName} • Affiliated to Dr. Babasaheb Ambedkar Technological University`;
    const logoUrl = institution?.logo_url || '';

    return {
      institution,
      loading,
      error,
      activeContextCode,
      availableInstitutions,
      isPlatformAdmin,
      switchInstitution,
      refreshInstitution,
      institutionName,
      shortName,
      appDisplayName,
      statusBadge,
      statutoryAttendanceThreshold,
      defaultAttendanceStatus,
      department,
      semesterType,
      semesterNumber,
      academicYear,
      termLabel,
      footerText,
      logoUrl,
    };
  }, [
    institution,
    loading,
    error,
    activeContextCode,
    availableInstitutions,
    isPlatformAdmin,
    switchInstitution,
    refreshInstitution,
  ]);

  return (
    <InstitutionContext.Provider value={value}>
      {children}
    </InstitutionContext.Provider>
  );
};

const FALLBACK_INSTITUTION_CONTEXT: InstitutionContextValue = {
  institution: null,
  loading: false,
  error: null,
  activeContextCode: 'GCOEK',
  availableInstitutions: [],
  isPlatformAdmin: false,
  switchInstitution: async () => {},
  refreshInstitution: async () => {},
  institutionName: 'Government College of Engineering, Kolhapur',
  shortName: 'GCOE',
  appDisplayName: 'GCOEK AMS',
  statusBadge: 'AUTONOMOUS',
  statutoryAttendanceThreshold: 75,
  defaultAttendanceStatus: 'PRESENT',
  department: 'Computer Science & Engineering',
  semesterType: 'Odd',
  semesterNumber: 'Sem V',
  academicYear: '2026–27',
  termLabel: 'Odd semester 2026–27',
  footerText: 'Government College of Engineering, Kolhapur • Affiliated to Dr. Babasaheb Ambedkar Technological University',
  logoUrl: '',
};

export const useInstitution = (): InstitutionContextValue => {
  const ctx = useContext(InstitutionContext);
  if (!ctx) {
    return FALLBACK_INSTITUTION_CONTEXT;
  }
  return ctx;
};
