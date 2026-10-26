/**
 * Authoritative Django REST Framework API Client for AMS Frontend.
 * Maps client state mutations to backend REST endpoints (/api/v1/).
 */

const API_BASE = import.meta.env.VITE_API_URL || '/api/v1';
const USER_KEY = 'ams.auth.user';

export interface ApiUser {
  id: number;
  email: string;
  full_name: string;
  role: 'FACULTY' | 'HOD' | 'ADMIN' | 'PRINCIPAL' | 'INSTITUTE_OFFICE';
  department: number | null;
  phone_number?: string;
  is_active: boolean;
}

export interface ApiError {
  code: string;
  message: string;
  details?: Record<string, unknown>;
}

export function clearAuth(): void {
  try {
    localStorage.removeItem(USER_KEY);
    // Remove any stale legacy token if present from prior versions
    localStorage.removeItem('ams.auth.token');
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

  async startAuthenticatorLogin(email: string, password: string) {
    return apiRequest<{
      success: boolean;
      mfa_required?: boolean;
      mfa_ticket?: string;
      message?: string;
    }>('/auth/authenticator/start/', {
      method: 'POST',
      body: JSON.stringify({ email: email.trim().toLowerCase(), password }),
    });
  },

  async verifyOtp(email: string, otp: string) {
    const res = await apiRequest<{
      success: boolean;
      mfa_required?: boolean;
      mfa_ticket?: string;
      message?: string;
      token?: string;
      user?: ApiUser;
    }>('/auth/otp/verify/', {
      method: 'POST',
      body: JSON.stringify({ email: email.trim().toLowerCase(), otp: otp.trim() }),
    });

    if (res.ok) {
      // SEC-01: Session authentication is delivered purely via HttpOnly ams_token cookie.
      // Raw token is never persisted into localStorage to prevent XSS exfiltration.
      if (!res.data?.mfa_required && res.data?.user) {
        setStoredUser(res.data.user);
      }
    }
    return res;
  },

  async getCurrentUser() {
    const res = await apiRequest<{ success?: boolean; user?: ApiUser } | ApiUser>('/auth/me/');
    if (res.ok && res.data) {
      const user = (res.data as any).user || res.data;
      return { data: user as ApiUser, error: null, ok: true };
    }
    return { data: null, error: res.error, ok: false };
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
// 1b. Authenticator MFA Endpoints (/api/v1/auth/mfa/) (RFC 6238 TOTP)
// ============================================================================
export const mfaApi = {
  async getStatus() {
    return apiRequest<{
      success: boolean;
      is_enabled: boolean;
      has_pending: boolean;
      recovery_codes_remaining: number;
    }>('/auth/mfa/status/');
  },

  async startEnroll() {
    return apiRequest<{
      success: boolean;
      secret: string;
      provisioning_uri: string;
      expires_in_seconds: number;
    }>('/auth/mfa/enroll/start/', { method: 'POST' });
  },

  async confirmEnroll(code: string) {
    return apiRequest<{
      success: boolean;
      message: string;
      recovery_codes: string[];
    }>('/auth/mfa/enroll/confirm/', {
      method: 'POST',
      body: JSON.stringify({ code: code.trim() }),
    });
  },

  async cancelEnroll() {
    return apiRequest<{ success: boolean; message: string }>('/auth/mfa/enroll/cancel/', {
      method: 'POST',
    });
  },

  async disable(params: { code?: string; recovery_code?: string }) {
    return apiRequest<{ success: boolean; message: string }>('/auth/mfa/disable/', {
      method: 'POST',
      body: JSON.stringify(params),
    });
  },

  async verifyLogin(params: { mfa_ticket: string; code?: string; recovery_code?: string }) {
    const res = await apiRequest<{
      success: boolean;
      token: string;
      user: ApiUser;
    }>('/auth/mfa/verify/', {
      method: 'POST',
      body: JSON.stringify(params),
    });

    if (res.ok && res.data?.user) {
      setStoredUser(res.data.user);
    }
    return res;
  },

  async getDevCode(email: string) {
    return apiRequest<{
      success: boolean;
      email: string;
      code: string;
    }>('/auth/mfa/dev-code/', {
      method: 'POST',
      body: JSON.stringify({ email: email.trim().toLowerCase() }),
    });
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
    is_new?: boolean;
    recorded_count?: number;
    enrolled_count?: number;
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

  async initializeSession(sessionId: number | string, mode: 'MODE_1_ALL_PRESENT' | 'MODE_2_ALL_ABSENT' = 'MODE_1_ALL_PRESENT') {
    return apiRequest<{
      success: boolean;
      data?: {
        session_id: number;
        total_enrolled: number;
        initialized_count: number;
        existing_count: number;
        is_new: boolean;
      };
    }>(`/attendance/sessions/${sessionId}/initialize/`, {
      method: 'POST',
      body: JSON.stringify({ mode }),
    });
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

  async updateStatus(studentIdOrPrn: number | string, status: string, reason?: string) {
    return apiRequest<{
      id: number;
      prn: string;
      status: string;
    }>(`/students/records/${studentIdOrPrn}/`, {
      method: 'PATCH',
      body: JSON.stringify({ status: status.toUpperCase(), reason }),
    });
  },
};

// ============================================================================
// 7. Reports Endpoints (/api/v1/reports/)
// ============================================================================
export const reportsApi = {
  getMonthlyPdfUrl(params: { division: number; subject?: number; month?: number; year?: number }): string {
    const qsObj: Record<string, string> = {
      division: String(params.division),
      division_id: String(params.division),
    };
    if (params.subject) {
      qsObj.subject = String(params.subject);
      qsObj.subject_id = String(params.subject);
    }
    if (params.month) qsObj.month = String(params.month);
    if (params.year) qsObj.year = String(params.year);
    const qs = new URLSearchParams(qsObj).toString();
    return `${API_BASE}/reports/monthly/pdf/?${qs}`;
  },

  getMonthlyDocxUrl(params: { division: number; subject?: number; month?: number; year?: number }): string {
    const qsObj: Record<string, string> = {
      division: String(params.division),
      division_id: String(params.division),
    };
    if (params.subject) {
      qsObj.subject = String(params.subject);
      qsObj.subject_id = String(params.subject);
    }
    if (params.month) qsObj.month = String(params.month);
    if (params.year) qsObj.year = String(params.year);
    const qs = new URLSearchParams(qsObj).toString();
    return `${API_BASE}/reports/monthly/docx/?${qs}`;
  },

  getMonthlyCsvUrl(params: { division: number; subject?: number; month?: number; year?: number }): string {
    const qsObj: Record<string, string> = {
      division: String(params.division),
      division_id: String(params.division),
    };
    if (params.subject) {
      qsObj.subject = String(params.subject);
      qsObj.subject_id = String(params.subject);
    }
    if (params.month) qsObj.month = String(params.month);
    if (params.year) qsObj.year = String(params.year);
    const qs = new URLSearchParams(qsObj).toString();
    return `${API_BASE}/reports/monthly/csv/?${qs}`;
  },

  getDeficiencyCsvUrl(params: { division?: number; subject?: number; threshold?: number }): string {
    const qsObj: Record<string, string> = {};
    if (params.division) {
      qsObj.division = String(params.division);
      qsObj.division_id = String(params.division);
    }
    if (params.subject) {
      qsObj.subject = String(params.subject);
      qsObj.subject_id = String(params.subject);
    }
    if (params.threshold) {
      qsObj.threshold = String(params.threshold);
    }
    const qs = new URLSearchParams(qsObj).toString();
    return `${API_BASE}/reports/deficiency/csv/?${qs}`;
  },

  async downloadReport(url: string, filename: string): Promise<boolean> {
    const res = await fetch(url, {
      method: 'GET',
      credentials: 'include',
    });
    if (!res.ok) {
      throw new Error(`Failed to download report: HTTP ${res.status}`);
    }
    const blob = await res.blob();
    const blobUrl = window.URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = blobUrl;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    window.URL.revokeObjectURL(blobUrl);
    return true;
  },

  async getInstitutionSummary() {
    return apiRequest<{
      success: boolean;
      metrics: {
        total_students: number;
        overall_attendance_percentage: number;
        total_defaulters: number;
        total_departments: number;
        total_faculty: number;
        sessions_today: number;
        conducted_today: number;
        pending_today: number;
        incomplete_past_sessions: number;
      };
      departments: Array<{
        id: number;
        name: string;
        code: string;
        total_students: number;
        average_attendance: number;
        defaulters_count: number;
        faculty_count: number;
        sessions_conducted: number;
      }>;
      defaulters: Array<{
        student_id: number;
        prn: string;
        roll_number: string;
        full_name: string;
        department_id: number;
        department_name: string;
        department_code: string;
        division_name: string;
        attendance_pct: number;
        total_conducted: number;
        total_attended: number;
        is_deficient: boolean;
      }>;
      recent_activity: Array<{
        id: string;
        action_type: string;
        entity_name: string;
        entity_id: string;
        actor_name: string;
        actor_role: string;
        reason: string;
        timestamp: string;
      }>;
    }>('/reports/institution-summary/');
  },

  async getIncompleteSessions() {
    return apiRequest<{
      success: boolean;
      total_incomplete: number;
      sessions: Array<{
        id: number;
        session_date: string;
        start_time: string;
        end_time: string;
        subject_code: string;
        subject_name: string;
        division_name: string;
        department_name: string;
        department_code: string;
        faculty_id: number | null;
        faculty_name: string;
        faculty_email: string;
        room_name: string;
        session_type: string;
        days_overdue: number;
        status: string;
      }>;
    }>('/reports/incomplete-sessions/');
  },

  async sendSessionReminder(sessionId: number) {
    return apiRequest<{
      success: boolean;
      message: string;
    }>(`/reports/incomplete-sessions/${sessionId}/remind/`, {
      method: 'POST',
    });
  },
};

// ============================================================================
// 8. Audit Trail Endpoints (/api/v1/audit/)
// ============================================================================
export const auditApi = {
  async getAuditEntries(params: Record<string, string> = {}) {
    const qs = new URLSearchParams(params).toString();
    return apiRequest<{
      count: number;
      next: string | null;
      previous: string | null;
      results: Array<{
        id: number;
        actor: number | null;
        actor_name: string;
        actor_email: string;
        action_type: string;
        entity_name: string;
        entity_id: string;
        old_values: Record<string, unknown>;
        new_values: Record<string, unknown>;
        reason: string;
        client_ip: string;
        created_at: string;
      }>;
    }>(`/audit/logs/${qs ? `?${qs}` : ''}`);
  },
};

// ============================================================================
// 9. Academic Master Data Endpoints (/api/v1/academics/)
// ============================================================================
export const academicsApi = {
  async getDepartments(params: Record<string, string> = {}) {
    const qs = new URLSearchParams(params).toString();
    return apiRequest<{
      count: number;
      results: Array<{ id: number; name: string; code: string }>;
    }>(`/academics/departments/${qs ? `?${qs}` : ''}`);
  },

  async getDivisions(params: Record<string, string> = {}) {
    const qs = new URLSearchParams(params).toString();
    return apiRequest<{
      count: number;
      results: Array<{
        id: number;
        name: string;
        code: string;
        semester: number;
        semester_info?: string;
      }>;
    }>(`/academics/divisions/${qs ? `?${qs}` : ''}`);
  },

  async getSubjects(params: Record<string, string> = {}) {
    const qs = new URLSearchParams(params).toString();
    return apiRequest<{
      count: number;
      results: Array<{ id: number; code: string; name: string; semester: number; subject_type: string }>;
    }>(`/academics/subjects/${qs ? `?${qs}` : ''}`);
  },

  async getAcademicYears(params: Record<string, string> = {}) {
    const qs = new URLSearchParams(params).toString();
    return apiRequest<{
      count: number;
      results: Array<{ id: number; label: string; is_current: boolean }>;
    }>(`/academics/academic-years/${qs ? `?${qs}` : ''}`);
  },
};

// ============================================================================
// 10. Rooms Endpoints (/api/v1/rooms/)
// ============================================================================
export const roomsApi = {
  async getRooms(params: Record<string, string> = {}) {
    const qs = new URLSearchParams(params).toString();
    return apiRequest<{
      count: number;
      results: Array<{
        id: number;
        name: string;
        room_number: string;
        capacity: number;
        room_type: string;
      }>;
    }>(`/rooms/rooms/${qs ? `?${qs}` : ''}`);
  },
};

// ============================================================================
// 11. Faculty Endpoints (/api/v1/faculty/)
// ============================================================================
export const facultyApi = {
  async getFaculty(params: Record<string, string> = {}) {
    const qs = new URLSearchParams({ role: 'FACULTY', ...params }).toString();
    return apiRequest<{
      count: number;
      results: Array<{
        id: number;
        full_name: string;
        email: string;
        department: number | null;
      }>;
    }>(`/auth/users/?${qs}`);
  },
};
