/**
 * Authoritative Django REST Framework API Client for AMS Frontend.
 * Maps client state mutations to backend REST endpoints (/api/v1/).
 */

const API_BASE = import.meta.env.VITE_API_URL || '/api/v1';
const TOKEN_KEY = 'ams.auth.token';
const USER_KEY = 'ams.auth.user';

export interface ApiUser {
  id: number;
  email: string;
  full_name: string;
  role: 'FACULTY' | 'HOD' | 'ADMIN';
  department: number | null;
  phone_number?: string;
  is_active: boolean;
}

export interface ApiError {
  code: string;
  message: string;
  details?: Record<string, unknown>;
}

export function getToken(): string | null {
  try {
    return localStorage.getItem(TOKEN_KEY);
  } catch {
    return null;
  }
}

export function setToken(token: string): void {
  try {
    localStorage.setItem(TOKEN_KEY, token);
  } catch {
    // LocalStorage quota or access blocked
  }
}

export function clearAuth(): void {
  try {
    localStorage.removeItem(TOKEN_KEY);
    localStorage.removeItem(USER_KEY);
  } catch {
    // LocalStorage quota or access blocked
  }
}

export function getStoredUser(): ApiUser | null {
  try {
    const raw = localStorage.getItem(USER_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

export const getCurrentUser = getStoredUser;

export function setStoredUser(user: ApiUser): void {
  try {
    localStorage.setItem(USER_KEY, JSON.stringify(user));
  } catch {
    // LocalStorage quota or access blocked
  }
}

async function apiRequest<T>(
  endpoint: string,
  options: RequestInit = {}
): Promise<{ data: T | null; error: ApiError | null; ok: boolean }> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...(options.headers as Record<string, string>),
  };

  // Cross-Backend CSRF: Extract either Django 'csrftoken' or PHP/Laravel 'XSRF-TOKEN' from cookies
  if (typeof document !== 'undefined' && document.cookie) {
    const djangoCsrf = document.cookie.match(/(^|;)\s*csrftoken\s*=\s*([^;]+)/);
    const laravelCsrf = document.cookie.match(/(^|;)\s*XSRF-TOKEN\s*=\s*([^;]+)/);
    const tokenVal = djangoCsrf?.[2] || laravelCsrf?.[2];
    if (tokenVal) {
      const decoded = decodeURIComponent(tokenVal);
      if (!headers['X-CSRFToken']) headers['X-CSRFToken'] = decoded;
      if (!headers['X-XSRF-TOKEN']) headers['X-XSRF-TOKEN'] = decoded;
    }
  }

  const url = `${API_BASE}${endpoint.startsWith('/') ? endpoint : `/${endpoint}`}`;

  try {
    const res = await fetch(url, {
      ...options,
      credentials: options.credentials || 'include',
      headers,
    });
    const json = await res.json().catch(() => null);

    if (!res.ok) {
      const errMessage =
        json?.error?.message ||
        json?.detail ||
        json?.message ||
        `HTTP ${res.status}: ${res.statusText}`;
      const errCode = json?.error?.code || `HTTP_${res.status}`;
      return {
        data: null,
        error: { code: errCode, message: errMessage, details: json },
        ok: false,
      };
    }

    return { data: json as T, error: null, ok: true };
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'Network error or backend unreachable';
    return {
      data: null,
      error: { code: 'NETWORK_ERROR', message },
      ok: false,
    };
  }
}

// ============================================================================
// 1. Authentication Endpoints (/api/v1/auth/)
// ============================================================================
export const authApi = {
  async requestOtp(email: string) {
    return apiRequest<{ success: boolean; message: string; expires_in_seconds: number }>(
      '/auth/otp/request/',
      {
        method: 'POST',
        body: JSON.stringify({ email: email.trim().toLowerCase() }),
      }
    );
  },

  async verifyOtp(email: string, otp: string) {
    const res = await apiRequest<{
      success: boolean;
      token: string;
      user: ApiUser;
    }>('/auth/otp/verify/', {
      method: 'POST',
      body: JSON.stringify({ email: email.trim().toLowerCase(), otp: otp.trim() }),
    });

    if (res.ok) {
      // SEC-01: Session authentication is delivered purely via HttpOnly ams_token cookie.
      // Raw token is never persisted into localStorage to prevent XSS exfiltration.
      if (res.data?.user) {
        setStoredUser(res.data.user);
      }
    }
    return res;
  },

  async getCurrentUser() {
    return apiRequest<ApiUser>('/auth/me/');
  },

  async logout(): Promise<{ ok: boolean; error?: string }> {
    let serverOk = false;
    let errorMsg: string | undefined;
    try {
      const res = await apiRequest<{ success: boolean }>('/auth/logout/', { method: 'POST' });
      serverOk = res.ok;
      if (!res.ok) {
        errorMsg = res.error?.message || 'Server token revocation failed.';
      }
    } catch (e: any) {
      errorMsg = e?.message || 'Network error during server logout.';
    } finally {
      clearAuth();
    }
    return { ok: serverOk, error: errorMsg };
  },
};

// ============================================================================
// 2. Attendance & Roster Endpoints (/api/v1/attendance/)
// ============================================================================
export interface BackendRosterStudent {
  student_id: number;
  prn?: string;
  roll_number: string;
  classroom_display: string;
  last_4_prn: string;
  full_name: string;
  status: 'PRESENT' | 'ABSENT';
  is_recorded: boolean;
}

export interface BackendSessionRosterResponse {
  success: boolean;
  session: {
    id: number;
    session_date: string;
    start_time: string;
    end_time: string;
    subject_code: string;
    subject_name: string;
    division_name: string;
    faculty_name: string;
    room_name: string;
    session_type: 'THEORY' | 'LAB';
    status: 'SCHEDULED' | 'CONDUCTED' | 'CANCELLED';
    state: 'DRAFT' | 'FINALIZED' | 'INCOMPLETE_RECORDS';
    mode: 'MODE_1_ALL_PRESENT' | 'MODE_2_ALL_ABSENT';
    topic: {
      structured_topic?: string;
      free_text_notes?: string;
    };
  };
  total_students: number;
  roster: BackendRosterStudent[];
}

export interface SubmitAttendancePayload {
  mode?: 'MODE_1_ALL_PRESENT' | 'MODE_2_ALL_ABSENT';
  records: Array<{ student_id: number; status: 'PRESENT' | 'ABSENT' }>;
  finalize?: boolean;
  structured_topic?: string;
  free_text_notes?: string;
}

export const attendanceApi = {
  async getSessionRoster(sessionId: number | string) {
    return apiRequest<BackendSessionRosterResponse>(`/attendance/sessions/${sessionId}/roster/`);
  },

  async submitAttendance(sessionId: number | string, payload: SubmitAttendancePayload) {
    return apiRequest<{
      success: boolean;
      state?: string;
      total_marked?: number;
      unmarked_count?: number;
      code?: string;
      message?: string;
    }>(`/attendance/sessions/${sessionId}/submit/`, {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  async getStudentMetrics(studentId: number | string, subjectId?: number) {
    const qs = subjectId ? `?subject_id=${subjectId}` : '';
    return apiRequest<{
      success: boolean;
      metrics: {
        student_id: number;
        roll_number: string;
        classroom_display: string;
        full_name: string;
        total_conducted: number;
        total_attended: number;
        total_absent: number;
        overall_percentage: number;
        theory_percentage: number;
        lab_percentage: number;
        is_deficient: boolean;
        statutory_threshold: number;
      };
    }>(`/attendance/students/${studentId}/metrics/${qs}`);
  },

  async getDivisionSummary(divisionId: number | string, subjectId?: number) {
    const qs = subjectId ? `?subject_id=${subjectId}` : '';
    return apiRequest<{
      success: boolean;
      division_id: number;
      total_students: number;
      deficient_students_count: number;
      students: Array<Record<string, unknown>>;
    }>(`/attendance/divisions/${divisionId}/summary/${qs}`);
  },
};

// ============================================================================
// 3. Timetable & Session Endpoints (/api/v1/timetable/)
// ============================================================================
export const timetableApi = {
  async getSessions(params: Record<string, string> = {}) {
    const qs = new URLSearchParams(params).toString();
    return apiRequest<{
      count: number;
      next: string | null;
      previous: string | null;
      results: Array<{
        id: number;
        session_date: string;
        start_time: string;
        end_time: string;
        subject: number;
        subject_code: string;
        subject_name: string;
        division: number;
        division_name: string;
        faculty: number;
        faculty_name: string;
        room: number;
        room_name: string;
        session_type: 'THEORY' | 'LAB';
        status: 'SCHEDULED' | 'CONDUCTED' | 'CANCELLED';
        topic_log?: {
          structured_topic: string;
          free_text_notes: string;
        } | null;
        session_state: string;
      }>;
    }>(`/timetable/sessions/${qs ? `?${qs}` : ''}`);
  },

  async getSlots(params: Record<string, string> = {}) {
    const qs = new URLSearchParams(params).toString();
    return apiRequest<{ count: number; results: Array<Record<string, unknown>> }>(
      `/timetable/slots/${qs ? `?${qs}` : ''}`
    );
  },

  async cancelSession(sessionId: number | string, reason: string) {
    return apiRequest<{ success: boolean; message: string; session: Record<string, unknown> }>(
      `/timetable/sessions/${sessionId}/cancel/`,
      {
        method: 'POST',
        body: JSON.stringify({ reason }),
      }
    );
  },

  async createSlot(payload: {
    academic_year: number;
    division: number;
    subject: number;
    faculty: number;
    room: number;
    day_of_week: number;
    start_time: string;
    end_time: string;
    session_type: 'THEORY' | 'LAB';
    override_reason?: string;
  }) {
    return apiRequest('/timetable/slots/', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },
};

// ============================================================================
// 4. Corrections Endpoints (/api/v1/corrections/)
// ============================================================================
export const correctionsApi = {
  async requestCorrection(payload: {
    attendance_record_id?: number;
    session_id?: number;
    student_id?: number;
    new_status: 'PRESENT' | 'ABSENT';
    reason: string;
  }) {
    return apiRequest<{
      success: boolean;
      message: string;
      correction: {
        id: number;
        attendance_record: number;
        student_display: string;
        old_status: string;
        new_status: string;
        reason: string;
        status: 'AUTO_APPLIED' | 'PENDING' | 'APPROVED' | 'REJECTED';
        requested_by_name: string;
        created_at: string;
      };
    }>('/corrections/request/', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  async getRequests(params: Record<string, string> = {}) {
    const qs = new URLSearchParams(params).toString();
    return apiRequest<{
      count: number;
      results: Array<{
        id: number;
        attendance_record: number;
        student_display: string;
        old_status: string;
        new_status: string;
        reason: string;
        status: 'AUTO_APPLIED' | 'PENDING' | 'APPROVED' | 'REJECTED';
        requested_by_name: string;
        reviewed_by_name?: string;
        created_at: string;
      }>;
    }>(`/corrections/requests/${qs ? `?${qs}` : ''}`);
  },

  async reviewCorrection(id: number | string, payload: { approved: boolean; remarks?: string }) {
    return apiRequest<{
      success: boolean;
      message: string;
      correction: Record<string, unknown>;
    }>(`/corrections/requests/${id}/review/`, {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },
};

// ============================================================================
// 5. Offline Synchronization (/api/v1/sync/)
// ============================================================================
export const syncApi = {
  async syncAttendance(payload: {
    idempotency_key: string;
    session_id: number;
    records: Array<{ student_id: number; status: 'PRESENT' | 'ABSENT' }>;
    structured_topic?: string;
    free_text_notes?: string;
    mode?: 'MODE_1_ALL_PRESENT' | 'MODE_2_ALL_ABSENT';
    finalize?: boolean;
  }) {
    return apiRequest<{
      success: boolean;
      state: string;
      total_marked: number;
      unmarked_count: number;
    }>('/sync/attendance/', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },
};

// ============================================================================
// 6. Student Roster & Import Endpoints (/api/v1/students/)
// ============================================================================
export const studentsApi = {
  async getStudents(params: Record<string, string> = {}) {
    const qs = new URLSearchParams(params).toString();
    return apiRequest<{
      count: number;
      results: Array<{
        id: number;
        roll_number: string;
        classroom_display: string;
        last_4_prn: string;
        full_name: string;
        status: string;
        division: number;
        division_name: string;
      }>;
    }>(`/students/records/${qs ? `?${qs}` : ''}`);
  },

  async importFile(file: File, divisionId?: number) {
    const formData = new FormData();
    formData.append('file', file);
    if (divisionId) {
      formData.append('division_id', String(divisionId));
    }

    const headers: Record<string, string> = {};
    if (typeof document !== 'undefined' && document.cookie) {
      const djangoCsrf = document.cookie.match(/(^|;)\s*csrftoken\s*=\s*([^;]+)/);
      const laravelCsrf = document.cookie.match(/(^|;)\s*XSRF-TOKEN\s*=\s*([^;]+)/);
      const tokenVal = djangoCsrf?.[2] || laravelCsrf?.[2];
      if (tokenVal) {
        const decoded = decodeURIComponent(tokenVal);
        if (!headers['X-CSRFToken']) headers['X-CSRFToken'] = decoded;
        if (!headers['X-XSRF-TOKEN']) headers['X-XSRF-TOKEN'] = decoded;
      }
    }

    try {
      const res = await fetch(`${API_BASE}/students/import/`, {
        method: 'POST',
        credentials: 'include',
        headers,
        body: formData,
      });
      const json = await res.json().catch(() => null);
      if (!res.ok) {
        return {
          data: null,
          error: {
            code: json?.error?.code || `HTTP_${res.status}`,
            message: json?.error?.message || 'Import failed.',
          },
          ok: false,
        };
      }
      return { data: json, error: null, ok: true };
    } catch (err: unknown) {
      return {
        data: null,
        error: {
          code: 'NETWORK_ERROR',
          message: err instanceof Error ? err.message : 'Network error during upload',
        },
        ok: false,
      };
    }
  },
};

// ============================================================================
// 7. Reports Endpoints (/api/v1/reports/)
// ============================================================================
export const reportsApi = {
  getMonthlyPdfUrl(params: { division: number; subject: number; month: number; year: number }): string {
    const qs = new URLSearchParams({
      division: String(params.division),
      subject: String(params.subject),
      month: String(params.month),
      year: String(params.year),
    }).toString();
    return `${API_BASE}/reports/monthly/pdf/?${qs}`;
  },

  getMonthlyDocxUrl(params: { division: number; subject: number; month: number; year: number }): string {
    const qs = new URLSearchParams({
      division: String(params.division),
      subject: String(params.subject),
      month: String(params.month),
      year: String(params.year),
    }).toString();
    return `${API_BASE}/reports/monthly/docx/?${qs}`;
  },

  getDeficiencyCsvUrl(params: { division: number; subject: number }): string {
    const qs = new URLSearchParams({
      division: String(params.division),
      subject: String(params.subject),
    }).toString();
    return `${API_BASE}/reports/deficiency/csv/?${qs}`;
  },
};
