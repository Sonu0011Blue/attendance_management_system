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
  role: 'FACULTY' | 'HOD' | 'ADMIN' | 'PRINCIPAL' | 'INSTITUTE_OFFICE' | 'PLATFORM_ADMIN';
  department: number | null;
  institution?: number | null;
  institution_name?: string;
  institution_code?: string;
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
  const isFormData = typeof FormData !== 'undefined' && options.body instanceof FormData;
  const headers: Record<string, string> = {
    ...(isFormData ? {} : { 'Content-Type': 'application/json' }),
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

  // Institutional Multi-Tenancy Context & Bearer Token Authentication
  if (typeof localStorage !== 'undefined') {
    const activeInst = localStorage.getItem('ams.active_institution');
    if (activeInst && !headers['X-Institution-Context']) {
      headers['X-Institution-Context'] = activeInst;
    }
    const token = localStorage.getItem('ams.auth.token');
    if (token && !headers['Authorization']) {
      headers['Authorization'] = `Bearer ${token}`;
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
        fieldErrors(json?.error?.details) ||
        json?.error?.message ||
        (typeof json?.error === 'string' && json.error) ||
        json?.detail ||
        json?.message ||
        fieldErrors(json) ||
        `HTTP ${res.status}: ${res.statusText}`;
      const errCode = json?.error?.code || `HTTP_${res.status}`;

      if (res.status === 401) {
        try {
          localStorage.removeItem('ams.auth.token');
        } catch {
          // LocalStorage quota or access blocked
        }
      }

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

/** "Reason: This field may not be blank." from the server's per-field errors, instead of a generic failure text. */
function fieldErrors(details: unknown): string {
  if (!details || typeof details !== 'object' || Array.isArray(details)) return '';
  return Object.entries(details as Record<string, unknown>)
    .filter(([, value]) => Array.isArray(value) && value.length > 0 && value.every((v) => typeof v === 'string'))
    .map(([field, value]) => {
      const text = (value as string[]).join(' ');
      const label = field.replace(/_/g, ' ');
      return field === 'non_field_errors' ? text : `${label.charAt(0).toUpperCase()}${label.slice(1)}: ${text}`;
    })
    .join(' ');
}

/**
 * apiRequest reports a refusal in its result and never throws. Callers that rely on try/catch must wrap the call in
 * this, or they will announce success for something the server rejected.
 */
export async function orThrow<T>(request: Promise<{ data: T | null; error: ApiError | null; ok: boolean }>): Promise<T> {
  const res = await request;
  if (!res.ok) throw new Error(res.error?.message || 'The server did not accept this request.');
  return res.data as T;
}

/**
 * List endpoints return at most 200 rows per page. Screens that need the whole list must follow every page:
 * reading only the first one silently drops rows (sessions are sorted oldest first, so today's lectures go missing).
 * With `latestPages`, very long lists keep the first page plus the most recent ones.
 */
async function fetchAllPages<T extends { results?: unknown[] }>(path: string, params: Record<string, string> = {}, latestPages = Infinity) {
  const load = (page: number) =>
    apiRequest<T & { total_pages?: number }>(`${path}?${new URLSearchParams({ ...params, page_size: '200', page: String(page) })}`);
  const first = await load(1);
  const total = first.data?.total_pages ?? 1;
  if (!first.ok || !first.data?.results || total <= 1) return first;

  const results = [...first.data.results];
  const start = Math.max(2, total - latestPages + 1);
  for (let page = start; page <= total; page += 4) {
    const batch = await Promise.all(Array.from({ length: Math.min(4, total - page + 1) }, (_, i) => load(page + i)));
    for (const res of batch) {
      if (!res.ok || !res.data?.results) return res;
      results.push(...res.data.results);
    }
  }
  return { ...first, data: { ...first.data, results } };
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

  async disable(params: { code?: string; recovery_code?: string; recovery_ticket?: string }) {
    return apiRequest<{ success: boolean; message: string }>('/auth/mfa/disable/', {
      method: 'POST',
      body: JSON.stringify(params),
    });
  },

  async replaceStart(params: { current_code?: string; recovery_code?: string; recovery_ticket?: string }) {
    return apiRequest<{
      success: boolean;
      secret: string;
      provisioning_uri: string;
      expires_in_seconds: number;
      message: string;
    }>('/auth/mfa/replace/start/', {
      method: 'POST',
      body: JSON.stringify(params),
    });
  },

  async requestRecoveryOtp() {
    return apiRequest<{ success: boolean; message: string }>('/auth/mfa/recovery/request-otp/', {
      method: 'POST',
    });
  },

  async verifyRecoveryOtp(otp: string) {
    return apiRequest<{ success: boolean; ticket: string; message: string }>('/auth/mfa/recovery/verify-otp/', {
      method: 'POST',
      body: JSON.stringify({ otp: otp.trim() }),
    });
  },

  async requestLoginRecovery(mfa_ticket: string) {
    return apiRequest<{ success: boolean; message: string }>('/auth/mfa/challenge/recovery/request/', {
      method: 'POST',
      body: JSON.stringify({ mfa_ticket }),
    });
  },

  async verifyLoginRecovery(params: { mfa_ticket: string; otp: string }) {
    const res = await apiRequest<{
      success: boolean;
      token: string;
      user: ApiUser;
      message: string;
    }>('/auth/mfa/challenge/recovery/verify/', {
      method: 'POST',
      body: JSON.stringify(params),
    });

    if (res.ok && res.data?.user) {
      setStoredUser(res.data.user);
    }
    return res;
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
// 1c. User Profile & Security Endpoints (/api/v1/auth/profile/)
// ============================================================================
export interface UserProfileData {
  id: number;
  email: string;
  full_name: string;
  role: string;
  phone_number: string;
  department: number | null;
  department_details?: { id: number; name: string; code: string } | null;
  institution: number | null;
  institution_details?: {
    id: number;
    name: string;
    code: string;
    short_name: string;
    app_display_name: string;
    status_badge: string;
    logo_url?: string | null;
  } | null;
  is_active: boolean;
  email_verified: boolean;
  has_usable_password: boolean;
  last_password_changed_at: string | null;
  last_login: string | null;
  created_at: string;
  mfa_enabled: boolean;
}

export interface SecurityActivityLog {
  id: string;
  action_type: string;
  entity_name: string;
  reason: string;
  client_ip: string;
  created_at: string;
}

export const profileApi = {
  async getProfile() {
    return apiRequest<{
      success: boolean;
      profile: UserProfileData;
      security_activity: SecurityActivityLog[];
    }>('/auth/profile/');
  },

  async updateProfile(data: { full_name?: string; phone_number?: string }) {
    return apiRequest<{
      success: boolean;
      message: string;
      profile: UserProfileData;
    }>('/auth/profile/', {
      method: 'PATCH',
      body: JSON.stringify(data),
    });
  },

  async requestPasswordOtp() {
    return apiRequest<{
      success: boolean;
      message: string;
    }>('/auth/profile/password/request-otp/', {
      method: 'POST',
    });
  },

  async verifyPasswordOtp(otp: string) {
    return apiRequest<{
      success: boolean;
      ticket: string;
      message: string;
    }>('/auth/profile/password/verify-otp/', {
      method: 'POST',
      body: JSON.stringify({ otp: otp.trim() }),
    });
  },

  async confirmPasswordChange(payload: {
    ticket?: string;
    otp?: string;
    new_password: string;
    confirm_password: string;
  }) {
    return apiRequest<{
      success: boolean;
      message: string;
    }>('/auth/profile/password/change/', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },
};

// ============================================================================
// 1d. In-App Notifications Endpoints (/api/v1/notifications/)
// ============================================================================
export type NotificationCategory =
  | 'ACTION_REQUIRED'
  | 'ATTENDANCE'
  | 'CORRECTION'
  | 'TIMETABLE'
  | 'IMPORT_JOB'
  | 'SYNC'
  | 'SYSTEM';

export type NotificationSeverity = 'CRITICAL' | 'WARNING' | 'INFO';

export interface AppNotificationItem {
  id: number;
  category: NotificationCategory;
  severity: NotificationSeverity;
  title: string;
  description: string;
  context_label: string;
  resource_type: string;
  resource_id: string;
  action_url: string;
  action_label: string;
  is_read: boolean;
  read_at: string | null;
  is_resolved: boolean;
  resolved_at: string | null;
  created_at: string;
  created_at_formatted: string;
}

export interface NotificationListResponse {
  success: boolean;
  unread_count: number;
  action_required_count: number;
  total_count: number;
  notifications: AppNotificationItem[];
}

export const notificationsApi = {
  async list(params?: { filter?: 'all' | 'unread'; category?: string }) {
    const query = new URLSearchParams();
    if (params?.filter) query.set('filter', params.filter);
    if (params?.category) query.set('category', params.category);
    const qs = query.toString();
    return apiRequest<NotificationListResponse>(`/notifications/${qs ? `?${qs}` : ''}`);
  },

  async markRead(id: number | string) {
    return apiRequest<{ success: boolean; message: string; notification_id: number }>(
      `/notifications/${id}/read/`,
      { method: 'POST' }
    );
  },

  async markAllRead() {
    return apiRequest<{ success: boolean; message: string; marked_count: number }>(
      '/notifications/read-all/',
      { method: 'POST' }
    );
  },

  async getStudentInterventionContext(studentId: number) {
    return apiRequest<StudentInterventionContext>(
      `/notifications/intervention/student-context/?student_id=${studentId}`
    );
  },

  async sendIntervention(payload: SendInterventionPayload) {
    return apiRequest<{ success: boolean; message: string; intervention: AttendanceInterventionRecord }>(
      '/notifications/intervention/send/',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      }
    );
  },

  async sendBulkIntervention(payload: BulkSendInterventionPayload) {
    return apiRequest<BulkSendInterventionResponse>(
      '/notifications/intervention/bulk-send/',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      }
    );
  },

  async getInterventionHistory(params?: {
    student_id?: number;
    recipient_type?: string;
    status?: string;
    search?: string;
  }) {
    const query = new URLSearchParams();
    if (params?.student_id) query.set('student_id', params.student_id.toString());
    if (params?.recipient_type) query.set('recipient_type', params.recipient_type);
    if (params?.status) query.set('status', params.status);
    if (params?.search) query.set('search', params.search);
    const qs = query.toString();
    return apiRequest<{ success: boolean; total_count: number; interventions: AttendanceInterventionRecord[] }>(
      `/notifications/intervention/history/${qs ? `?${qs}` : ''}`
    );
  },
};

export interface InterventionContact {
  type: string;
  name: string;
  email: string | null;
  phone?: string;
  available: boolean;
  label: string;
  description: string;
  missing_reason?: string | null;
  subject_id?: number;
  subject_name?: string;
  subject_code?: string;
}

export interface InterventionTemplate {
  id: string;
  name: string;
  default_recipient: string;
  subject: string;
  body: string;
}

export interface AttendanceInterventionRecord {
  id: number;
  student: number;
  student_id: number;
  student_roll: string;
  student_name: string;
  student_last_4_prn: string;
  initiated_by?: number;
  initiated_by_name?: string;
  initiated_by_role?: string;
  recipient_type: string;
  recipient_name: string;
  recipient_email: string;
  template_type: string;
  subject_line: string;
  message_body: string;
  attendance_percentage: number;
  lectures_conducted: number;
  lectures_attended: number;
  statutory_threshold: number;
  subject?: number | null;
  subject_name?: string | null;
  subject_code?: string | null;
  status: 'ACCEPTED_BY_PROVIDER' | 'QUEUED' | 'DELIVERED' | 'FAILED';
  is_simulated?: boolean;
  error_message?: string;
  sent_at?: string | null;
  created_at: string;
}

export interface StudentInterventionContext {
  success: boolean;
  student: {
    id: number;
    full_name: string;
    roll_number: string;
    prn: string;
    last_4_prn: string;
    classroom_display: string;
    division_name: string;
    department_name: string;
    department_code: string;
    program_name: string;
    academic_year: string;
    batch: string;
  };
  attendance: {
    total_conducted: number;
    total_attended: number;
    total_absent: number;
    overall_percentage: number;
    statutory_threshold: number;
    is_deficient: boolean;
    recovery_lectures_needed: number;
    gap_percentage: number;
    is_provisional: boolean;
    provisional_note?: string | null;
  };
  subjects: Array<{
    subject_id: number;
    subject_name: string;
    subject_code: string;
    subject_type: string;
    conducted: number;
    attended: number;
    absent: number;
    percentage: number;
    is_deficient: boolean;
    recovery_lectures: number;
    teacher_name: string;
    teacher_email: string | null;
    has_teacher_contact: boolean;
  }>;
  contacts: {
    student: InterventionContact;
    parent: InterventionContact;
    teachers: InterventionContact[];
    class_coordinator: InterventionContact;
    hod: InterventionContact;
    admin: InterventionContact;
  };
  templates: Record<string, InterventionTemplate>;
  prior_interventions: AttendanceInterventionRecord[];
}

export interface SendInterventionPayload {
  student_id: number;
  recipient_type: string;
  recipient_name: string;
  recipient_email: string;
  template_type: string;
  subject_line: string;
  message_body: string;
  subject_id?: number | null;
}

export interface BulkSendInterventionPayload {
  student_ids: number[];
  recipient_category: 'PARENT' | 'STUDENT';
  template_type: string;
  custom_subject?: string;
  custom_body?: string;
}

export interface BulkSendInterventionResponse {
  success: boolean;
  summary: {
    total_requested: number;
    sent_count: number;
    skipped_missing_count: number;
    failed_count: number;
  };
  sent: Array<{
    intervention_id: number;
    student_id: number;
    student_name: string;
    recipient_email: string;
  }>;
  skipped_missing: Array<{
    student_id: number;
    full_name: string;
    roll_number: string;
    last_4_prn: string;
    division_name: string;
    reason: string;
  }>;
  failed: Array<{
    student_id: number;
    student_name: string;
    recipient_email: string;
    error: string;
  }>;
}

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
  batch?: string;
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
    state: 'DRAFT' | 'FINALIZED' | 'INCOMPLETE_RECORDS' | 'REVIEWED';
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

  async reconcileSession(sessionId: number | string) {
    return apiRequest<{
      success: boolean;
      session_id: number;
      status: string;
      is_finalized: boolean;
      mode: string;
      total_students: number;
      recorded_count: number;
      present_count: number;
      absent_count: number;
      unmarked_count: number;
      last_updated_at: string;
      finalized_at: string | null;
    }>(`/attendance/sessions/${sessionId}/reconcile/`);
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

  async getDivisionSummary(divisionId: number | string, subjectId?: number, threshold?: number) {
    const params = new URLSearchParams();
    if (subjectId) params.append('subject_id', String(subjectId));
    if (threshold !== undefined) params.append('threshold', String(threshold));
    const qs = params.toString() ? `?${params.toString()}` : '';
    return apiRequest<{
      success: boolean;
      division_id: number;
      total_students: number;
      deficient_students_count: number;
      students: Array<Record<string, unknown>>;
    }>(`/attendance/divisions/${divisionId}/summary/${qs}`);
  },

  async getHistory(params: Record<string, string | number> = {}) {
    const qs = new URLSearchParams(
      Object.entries(params).reduce((acc, [k, v]) => {
        if (v !== undefined && v !== null && v !== '') acc[k] = String(v);
        return acc;
      }, {} as Record<string, string>)
    ).toString();
    return apiRequest<AttendanceHistoryResponse>(`/attendance/history/${qs ? `?${qs}` : ''}`);
  },

  async getHistoryOptions() {
    return apiRequest<{ success: boolean; filter_options: AvailableFilters }>(`/attendance/history/options/`);
  },
};

export interface FilterOptionItem {
  id: number | string;
  name: string;
  code?: string;
  is_current?: boolean;
  semester_number?: number;
  term_type?: string;
  academic_year_id?: number;
  semester_id?: number;
  subject_type?: string;
}

export interface AvailableFilters {
  academic_years: FilterOptionItem[];
  semesters: FilterOptionItem[];
  subjects: Array<{ id: number; code: string; name: string; subject_type?: string }>;
  divisions: Array<{ id: number; name: string; semester_id?: number }>;
  date_presets: Array<{ key: string; label: string }>;
  completion_options: Array<{ key: string; label: string }>;
  sort_options: Array<{ key: string; label: string }>;
}

export interface AttendanceHistoryStats {
  total_sessions: number;
  concluded_sessions: number;
  all_count: number;
  incomplete_count: number;
  draft_count: number;
  reviewed_count: number;
  finalized_count: number;
  gross_turnout_percentage: number;
  total_present_marks: number;
  total_recorded_marks: number;
  recorded_sessions_count: number;
  finalization_rate: number;
  review_window_hours: number;
  statutory_threshold: number;
  department_name: string;
  institution_name: string;
  faculty_name: string;
  academic_term: string;
}

export interface AttendanceHistoryItem {
  id: number;
  session_date: string;
  start_time: string;
  end_time: string;
  period: number;
  subject_id: number;
  subject_code: string;
  subject_name: string;
  division_id: number;
  division_name: string;
  class_key: string;
  batch: string;
  room_id: number;
  room_name: string;
  session_type: 'THEORY' | 'LAB';
  status: 'SCHEDULED' | 'CONDUCTED' | 'CANCELLED';
  lifecycle_state: 'finalized' | 'reviewed' | 'incomplete' | 'draft';
  raw_state: 'FINALIZED' | 'REVIEWED' | 'INCOMPLETE_RECORDS' | 'DRAFT';
  completion_status?: 'complete' | 'partial' | 'unmarked';
  topic?: {
    structured_topic: string;
    free_text_notes: string;
  } | null;
  attendance: {
    present_count: number;
    absent_count: number;
    unmarked_count: number;
    total_enrolled: number;
    attendance_percentage: number;
  };
  is_frozen: boolean;
  can_edit: boolean;
}

export interface AttendanceHistoryResponse {
  success: boolean;
  stats: AttendanceHistoryStats;
  available_filters?: AvailableFilters;
  pagination: {
    count: number;
    page: number;
    page_size: number;
    total_pages: number;
  };
  results: AttendanceHistoryItem[];
}

// ============================================================================
// Collaborative Timetable Planning Interfaces
// ============================================================================
export interface AssignedTeacherItem {
  assignment_id: number;
  faculty_id: number;
  faculty_name: string;
  faculty_email: string;
  assignment_type: string;
  batch?: string | null;
  is_primary: boolean;
  current_weekly_hours: number;
  has_preferences: boolean;
  preferred_days: number[];
  unavailable_slots_count: number;
}

export interface SubjectRequirementItem {
  subject_id: number;
  code: string;
  name: string;
  subject_type: string;
  weekly_theory_hours: number;
  weekly_lab_hours: number;
  assigned_teachers: AssignedTeacherItem[];
}

export interface TeachingRequirementsResponse {
  department: { id: number; name: string; code: string };
  semester: { id: number; number: number; term_type: string };
  academic_year: { id: number; name: string };
  division?: { id: number; name: string } | null;
  estimated_enrollment: number;
  standard_batches: string[];
  subjects: SubjectRequirementItem[];
  total_weekly_theory_hours_required: number;
  total_weekly_lab_hours_required: number;
}

export interface FacultySchedulingPreference {
  id?: number;
  faculty?: number;
  faculty_name?: string;
  faculty_email?: string;
  academic_year?: number;
  academic_year_name?: string;
  preferred_days: number[];
  preferred_time_blocks: Array<{ day_of_week?: number; start_time: string; end_time: string; weight?: number }>;
  unavailable_slots: Array<{ day_of_week: number; start_time: string; end_time: string; reason: string }>;
  lab_preferences: Record<string, any>;
  max_hours_per_day: number;
  notes: string;
  created_at?: string;
  updated_at?: string;
}

export interface ProposedSlotItem {
  id: string;
  day_of_week: number;
  start_time: string;
  end_time: string;
  subject_id: number;
  subject_code?: string;
  subject_name?: string;
  faculty_id: number;
  faculty_name?: string;
  room_id: number;
  room_name?: string;
  session_type: 'THEORY' | 'LAB';
  batch?: string;
}

export interface FacultyResponseEntry {
  status: 'ACCEPTED' | 'PREFER_ALTERNATIVE' | 'CONFLICT_REPORTED';
  comment?: string;
  preferred_slots?: string[];
  faculty_name?: string;
  timestamp?: string;
}

export interface DepartmentTimetableProposalItem {
  id: number;
  title: string;
  department: number;
  department_name?: string;
  department_code?: string;
  academic_year: number;
  academic_year_name?: string;
  semester: number;
  semester_number?: number;
  division?: number | null;
  division_name?: string | null;
  status:
    | 'DEPARTMENT_DRAFT'
    | 'ROOM_VALIDATION'
    | 'FACULTY_COORDINATION'
    | 'DEPARTMENT_FINALIZATION'
    | 'INSTITUTIONAL_REVIEW'
    | 'PUBLISHED'
    | 'NEEDS_REVISION'
    | 'CONFLICT_DETECTED'
    | 'REJECTED'
    | 'WITHDRAWN';
  version: number;
  proposed_slots: ProposedSlotItem[];
  faculty_responses: Record<string, FacultyResponseEntry>;
  room_validation_results: {
    is_feasible?: boolean;
    evaluated_at?: string;
    total_slots_evaluated?: number;
    issues?: Array<{
      slot_id: string;
      room_id: number;
      type: string;
      message: string;
      capacity?: number;
      enrollment?: number;
    }>;
    summary?: string;
  };
  history: Array<{
    action: string;
    from_status?: string;
    to_status?: string;
    actor_id?: number;
    actor_name?: string;
    timestamp: string;
    notes?: string;
  }>;
  revision_notes?: string;
  created_by?: number;
  created_by_name?: string;
  reviewed_by?: number | null;
  reviewed_by_name?: string | null;
  reviewed_at?: string | null;
  published_by?: number | null;
  published_by_name?: string | null;
  published_at?: string | null;
  created_at?: string;
  updated_at?: string;
  comments?: Array<{
    id: number;
    author: number;
    author_name: string;
    author_role: string;
    comment: string;
    action_type: string;
    created_at: string;
  }>;
}

export interface RoomAvailabilityItem {
  id: number;
  name: string;
  room_type: string;
  capacity: number;
  building: string;
  floor: number;
  facilities: string[];
  is_available: boolean;
  reason?: string;
  warning?: string;
  capacity_deficit?: number;
  occupation_details?: {
    type: string;
    subject_code?: string;
    subject_name?: string;
    division_name?: string;
    department_code?: string;
    faculty_name?: string;
    timing?: string;
    message?: string;
  };
}

export interface RoomAvailabilityResponse {
  total_rooms: number;
  available_count: number;
  occupied_count: number;
  capacity_shortage_count: number;
  available_rooms: RoomAvailabilityItem[];
  occupied_rooms: RoomAvailabilityItem[];
  capacity_shortage_rooms: RoomAvailabilityItem[];
}

export interface RoomUtilizationItem {
  id: number;
  name: string;
  room_type: string;
  capacity: number;
  building: string;
  floor: number;
  facilities: string[];
  weekly_slots_assigned: number;
  utilization_percentage: number;
  department_shares: Record<string, number>;
  is_shared_cross_dept: boolean;
}

export interface RoomDashboardResponse {
  total_rooms: number;
  usable_rooms: number;
  classrooms_count: number;
  laboratories_count: number;
  average_utilization_percent: number;
  rooms: RoomUtilizationItem[];
}

// ============================================================================
// 3. Timetable & Session Endpoints (/api/v1/timetable/)
// ============================================================================
export const timetableApi = {
  async getSessions(params: Record<string, string> = {}) {
    return fetchAllPages<{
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
        batch?: string;
        department_id?: number;
        department_code?: string;
        department_name?: string;
        program_name?: string;
        program_code?: string;
        academic_year_level?: string;
        academic_year_name?: string;
        semester_number?: number;
        academic_term?: string;
        assignment?: number;
      }>;
    }>('/timetable/sessions/', params, 10);
  },

  async getSlots(params: Record<string, string> = {}) {
    return fetchAllPages<{ count: number; results: Array<Record<string, unknown>> }>('/timetable/slots/', params);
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
    batch?: string;
    override_conflicts?: boolean;
    override_reason?: string;
  }) {
    return apiRequest<{ id: number }>('/timetable/slots/', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  /** Creates the dated lectures for a period from the weekly timetable. Safe to repeat. */
  async generateSessions(payload: { start_date: string; end_date: string }) {
    return apiRequest<{ created: number; existing: number; clashes: number; holidays: number }>('/timetable/slots/generate-sessions/', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  async getChangeRequests(params: Record<string, string> = {}) {
    const qs = new URLSearchParams(params).toString();
    return apiRequest<{
      count?: number;
      results?: TimetableChangeRequestItem[];
    } | TimetableChangeRequestItem[]>(`/timetable/change-requests/${qs ? `?${qs}` : ''}`);
  },

  async getChangeRequest(id: number | string) {
    return apiRequest<TimetableChangeRequestItem>(`/timetable/change-requests/${id}/`);
  },

  async createChangeRequest(payload: FormData | Record<string, unknown>) {
    return apiRequest<TimetableChangeRequestItem>('/timetable/change-requests/', {
      method: 'POST',
      body: payload instanceof FormData ? payload : JSON.stringify(payload),
    });
  },

  async getConflicts(requestId: number | string) {
    return apiRequest<{
      request_id: number;
      change_type: 'TEMPORARY' | 'PERMANENT';
      has_conflicts: boolean;
      conflicts_count: number;
      conflicts: Array<{ type: string; message: string; conflicting_session_id?: number }>;
    }>(`/timetable/change-requests/${requestId}/conflicts/`);
  },

  async suggestAlternativeSlots(payload: {
    session_id?: number;
    division_id?: number;
    faculty_id?: number;
    subject_id?: number;
    session_type?: string;
    duration_minutes?: number;
    target_date?: string;
    target_week_start?: string;
    preferred_days?: number[];
    preferred_room_id?: number;
    max_suggestions?: number;
  }) {
    return apiRequest<{
      success: boolean;
      total_evaluated: number;
      feasible_count: number;
      recommendations: SlotRecommendation[];
      message: string;
    }>('/timetable/change-requests/suggest-slots/', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  async reviewChangeRequest(
    id: number | string,
    payload: { decision: 'APPROVED' | 'REJECTED' | 'MORE_INFO_REQUIRED'; comments?: string; implement_now?: boolean }
  ) {
    return apiRequest<{ success: boolean; message: string; data: TimetableChangeRequestItem }>(
      `/timetable/change-requests/${id}/review/`,
      {
        method: 'POST',
        body: JSON.stringify(payload),
      }
    );
  },

  async implementChangeRequest(id: number | string) {
    return apiRequest<{ success: boolean; message: string; data: TimetableChangeRequestItem }>(
      `/timetable/change-requests/${id}/implement/`,
      {
        method: 'POST',
      }
    );
  },

  async withdrawChangeRequest(id: number | string, reason?: string) {
    return apiRequest<{ success: boolean; message: string; data: TimetableChangeRequestItem }>(
      `/timetable/change-requests/${id}/withdraw/`,
      {
        method: 'POST',
        body: JSON.stringify({ reason }),
      }
    );
  },

  async clarifyChangeRequest(id: number | string, response: string) {
    return apiRequest<{ success: boolean; message: string; data: TimetableChangeRequestItem }>(
      `/timetable/change-requests/${id}/clarify/`,
      {
        method: 'POST',
        body: JSON.stringify({ response }),
      }
    );
  },

  async addChangeRequestComment(id: number | string, comment: string, is_internal = false) {
    return apiRequest<{ success: boolean; comment: Record<string, unknown> }>(
      `/timetable/change-requests/${id}/comment/`,
      {
        method: 'POST',
        body: JSON.stringify({ comment, is_internal }),
      }
    );
  },

  // Collaborative Timetable Planning Methods
  async getTeachingRequirements(params: { department_id: number; semester_id: number; division_id?: number }) {
    const qs = new URLSearchParams({
      department_id: String(params.department_id),
      semester_id: String(params.semester_id),
      ...(params.division_id ? { division_id: String(params.division_id) } : {}),
    }).toString();
    return apiRequest<TeachingRequirementsResponse>(`/timetable/teaching-requirements/?${qs}`);
  },

  async getMyPreferences(academicYearId?: number) {
    const qs = academicYearId ? `?academic_year_id=${academicYearId}` : '';
    return apiRequest<{ success: boolean; data: FacultySchedulingPreference }>(`/timetable/preferences/me/${qs}`);
  },

  async saveMyPreferences(data: Partial<FacultySchedulingPreference>) {
    return apiRequest<{ success: boolean; message: string; data: FacultySchedulingPreference }>(
      '/timetable/preferences/me/',
      {
        method: 'POST',
        body: JSON.stringify(data),
      }
    );
  },

  async getProposals(params: Record<string, string | number> = {}) {
    const strParams: Record<string, string> = {};
    for (const [k, v] of Object.entries(params)) {
      if (v !== undefined && v !== null && v !== '') strParams[k] = String(v);
    }
    const qs = new URLSearchParams(strParams).toString();
    return apiRequest<{ count: number; results: DepartmentTimetableProposalItem[] }>(
      `/timetable/proposals/${qs ? `?${qs}` : ''}`
    );
  },

  async getProposal(id: number | string) {
    return apiRequest<DepartmentTimetableProposalItem>(`/timetable/proposals/${id}/`);
  },

  async createProposal(data: Partial<DepartmentTimetableProposalItem>) {
    return apiRequest<DepartmentTimetableProposalItem>('/timetable/proposals/', {
      method: 'POST',
      body: JSON.stringify(data),
    });
  },

  async updateProposal(id: number | string, data: Partial<DepartmentTimetableProposalItem>) {
    const headers: Record<string, string> = {};
    if (data.version !== undefined && data.version !== null) {
      headers['If-Match'] = String(data.version);
    }
    return apiRequest<DepartmentTimetableProposalItem>(`/timetable/proposals/${id}/`, {
      method: 'PATCH',
      headers,
      body: JSON.stringify(data),
    });
  },

  async detectProposalConflicts(id: number | string) {
    return apiRequest<{
      success: boolean;
      report: {
        has_conflicts: boolean;
        has_hard_conflicts: boolean;
        total_conflicts: number;
        hard_conflicts_count: number;
        conflicts: Array<{ slot_ref: string; type: string; severity: string; message: string }>;
      };
    }>(`/timetable/proposals/${id}/detect_conflicts/`);
  },

  async submitProposalRoomValidation(id: number | string) {
    return apiRequest<{ success: boolean; message: string; data: DepartmentTimetableProposalItem }>(
      `/timetable/proposals/${id}/submit_room_validation/`,
      { method: 'POST' }
    );
  },

  async validateProposalRooms(id: number | string, payload: { is_approved: boolean; comments?: string; issues?: any[] }) {
    return apiRequest<{ success: boolean; message: string; data: DepartmentTimetableProposalItem }>(
      `/timetable/proposals/${id}/validate_rooms/`,
      {
        method: 'POST',
        body: JSON.stringify(payload),
      }
    );
  },

  async sendProposalFacultyCoordination(id: number | string) {
    return apiRequest<{ success: boolean; message: string; data: DepartmentTimetableProposalItem }>(
      `/timetable/proposals/${id}/send_faculty_coordination/`,
      { method: 'POST' }
    );
  },

  async facultyRespondProposal(
    id: number | string,
    payload: { slot_id: string; status: 'ACCEPTED' | 'PREFER_ALTERNATIVE' | 'CONFLICT_REPORTED'; comment?: string; preferred_slots?: string[] }
  ) {
    return apiRequest<{ success: boolean; message: string; data: DepartmentTimetableProposalItem }>(
      `/timetable/proposals/${id}/faculty_respond/`,
      {
        method: 'POST',
        body: JSON.stringify(payload),
      }
    );
  },

  async finalizeProposal(id: number | string) {
    return apiRequest<{ success: boolean; message: string; data: DepartmentTimetableProposalItem }>(
      `/timetable/proposals/${id}/finalize_department/`,
      { method: 'POST' }
    );
  },

  async submitInstitutionalReview(id: number | string) {
    return apiRequest<{ success: boolean; message: string; data: DepartmentTimetableProposalItem }>(
      `/timetable/proposals/${id}/submit_institutional_review/`,
      { method: 'POST' }
    );
  },

  async publishProposal(id: number | string) {
    return apiRequest<{ success: boolean; message: string; data: DepartmentTimetableProposalItem }>(
      `/timetable/proposals/${id}/publish/`,
      { method: 'POST' }
    );
  },

  async getProposalComments(id: number | string) {
    return apiRequest<Array<{
      id: number;
      author: number;
      author_name: string;
      author_role: string;
      comment: string;
      action_type: string;
      created_at: string;
    }>>(`/timetable/proposals/${id}/comments/`);
  },

  async addProposalComment(id: number | string, payload: { comment: string; action_type?: string }) {
    return apiRequest<{
      id: number;
      author: number;
      author_name: string;
      author_role: string;
      comment: string;
      action_type: string;
      created_at: string;
    }>(`/timetable/proposals/${id}/comments/`, {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },
};

export interface TimetableChangeRequestItem {
  id: number;
  requester: number;
  requester_name: string;
  requester_email: string;
  department?: number;
  department_name?: string;
  subject: number;
  subject_code: string;
  subject_name: string;
  division: number;
  division_name: string;
  batch?: string;
  change_type?: 'TEMPORARY' | 'PERMANENT';
  request_type: 'CHANGE_SLOT' | 'SUGGEST_ALTERNATIVE';
  change_target: 'TIME' | 'DAY' | 'ROOM' | 'FACULTY' | 'RESCHEDULE_SESSION' | 'RECURRING_SLOT' | 'OTHER';
  urgency: 'NORMAL' | 'URGENT';
  status: 'DRAFT' | 'SUBMITTED' | 'UNDER_REVIEW' | 'MORE_INFO_REQUIRED' | 'APPROVED' | 'REJECTED' | 'WITHDRAWN' | 'IMPLEMENTED' | 'FAILED';
  effective_date?: string | null;
  end_date?: string | null;
  recurrence_pattern?: 'WEEKLY' | 'BIWEEKLY' | 'CUSTOM';
  supporting_document?: string | null;
  failure_reason?: string;
  affected_future_sessions_count?: number;
  approved_by?: number | null;
  approved_by_name?: string | null;
  approved_at?: string | null;
  session?: number | null;
  slot?: number | null;
  current_date?: string | null;
  current_day_of_week?: number | null;
  current_start_time: string;
  current_end_time: string;
  current_room: number;
  current_room_name: string;
  current_faculty: number;
  current_faculty_name: string;
  proposed_date?: string | null;
  proposed_day_of_week?: number | null;
  proposed_start_time?: string | null;
  proposed_end_time?: string | null;
  proposed_room?: number | null;
  proposed_room_name?: string | null;
  proposed_faculty?: number | null;
  proposed_faculty_name?: string | null;
  alternative_slot_recommendation?: Record<string, unknown>;
  conflict_audit_data?: Array<{ type: string; message: string; conflicting_session_id?: number }>;
  reason: string;
  notes?: string;
  reviewed_by?: number | null;
  reviewed_by_name?: string | null;
  reviewed_at?: string | null;
  reviewer_decision?: string;
  reviewer_comments?: string;
  clarification_response?: string;
  implemented_by?: number | null;
  implemented_by_name?: string | null;
  implemented_at?: string | null;
  implemented_session?: number | null;
  comments?: Array<{
    id: number;
    author: number;
    author_name: string;
    author_role: string;
    comment: string;
    is_internal: boolean;
    created_at: string;
  }>;
  created_at: string;
  updated_at: string;
}

export interface SlotRecommendation {
  date: string;
  day_of_week: number;
  day_name: string;
  start_time: string;
  end_time: string;
  duration_minutes: number;
  period_label: string;
  room: {
    id: number;
    name: string;
    code: string;
    capacity: number;
    room_type: string;
  };
  is_original_room: boolean;
  score: number;
  rationale: string;
}

// ============================================================================
// 4. Corrections Endpoints (/api/v1/corrections/)
// ============================================================================
export interface ApiCorrectionAttachment {
  id: number;
  original_filename: string;
  file_size: number;
  content_type: string;
  description: string;
  sha256_hash: string;
  is_supplementary: boolean;
  uploaded_at: string;
  preview_url: string;
  download_url: string;
}

export interface ApiCorrectionItem {
  id: number;
  attendance_record: number;
  session_id?: number;
  student_display: string;
  student_prn?: string;
  student_roll?: string;
  old_status: string;
  new_status: string;
  reason: string;
  status: 'AUTO_APPLIED' | 'PENDING' | 'INFO_REQUESTED' | 'APPROVED' | 'REJECTED';
  requested_by_name: string;
  reviewed_by_name?: string;
  review_remarks?: string;
  department_name?: string;
  subject_name?: string;
  attachments_count: number;
  attachments: ApiCorrectionAttachment[];
  info_request_note?: string;
  info_requested_at?: string;
  faculty_response_note?: string;
  faculty_responded_at?: string;
  created_at: string;
  updated_at?: string;
}

export const correctionsApi = {
  async requestCorrection(payload: FormData | {
    attendance_record_id?: number;
    session_id?: number;
    student_id?: number;
    new_status: 'PRESENT' | 'ABSENT';
    reason: string;
    files?: File[];
  }) {
    const isFormData = typeof FormData !== 'undefined' && payload instanceof FormData;
    return apiRequest<{
      success: boolean;
      message: string;
      correction: ApiCorrectionItem;
    }>('/corrections/request/', {
      method: 'POST',
      body: isFormData ? payload : JSON.stringify(payload),
    });
  },

  async getRequests(params: Record<string, string> = {}) {
    const qs = new URLSearchParams(params).toString();
    return apiRequest<{
      count: number;
      results: ApiCorrectionItem[];
    }>(`/corrections/requests/${qs ? `?${qs}` : ''}`);
  },

  async reviewCorrection(id: number | string, payload: {
    action?: 'APPROVE' | 'REJECT' | 'REQUEST_INFO';
    approved?: boolean;
    remarks?: string;
  }) {
    return apiRequest<{
      success: boolean;
      message: string;
      correction: ApiCorrectionItem;
    }>(`/corrections/requests/${id}/review/`, {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  async respondToInquiry(id: number | string, payload: FormData | { response_note: string }) {
    const isFormData = typeof FormData !== 'undefined' && payload instanceof FormData;
    return apiRequest<{
      success: boolean;
      message: string;
      correction: ApiCorrectionItem;
    }>(`/corrections/requests/${id}/respond/`, {
      method: 'POST',
      body: isFormData ? payload : JSON.stringify(payload),
    });
  },

  async uploadAttachments(id: number | string, payload: FormData) {
    return apiRequest<{
      success: boolean;
      attachments: ApiCorrectionAttachment[];
    }>(`/corrections/requests/${id}/attachments/`, {
      method: 'POST',
      body: payload,
    });
  },

  getAttachmentPreviewUrl(id: number | string) {
    return `${API_BASE}/corrections/attachments/${id}/preview/`;
  },

  getAttachmentDownloadUrl(id: number | string) {
    return `${API_BASE}/corrections/attachments/${id}/download/`;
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
export interface StudentSummaryItem {
  id: number;
  roll_number: string;
  classroom_display: string;
  last_4_prn: string;
  prn?: string;
  full_name: string;
  status: string;
  division: number;
  division_name: string;
  department_name?: string;
  department_code?: string;
  program_name?: string;
  semester_number?: number;
  academic_year_name?: string;
  batch?: string;
  attendance_summary?: {
    overall_percentage: number;
    total_conducted: number;
    total_attended: number;
    total_absent: number;
    statutory_threshold: number;
    is_deficient: boolean;
    risk_category: 'COMPLIANT' | 'WARNING' | 'DEFAULTER' | 'NEUTRAL';
  };
}

export interface StudentProfileData {
  success: boolean;
  student: {
    id: number;
    roll_number: string;
    prn: string;
    full_prn?: string | null;
    last_4_prn: string;
    classroom_display: string;
    full_name: string;
    official_email: string;
    parent_name: string;
    parent_email: string;
    parent_phone: string;
    division_id: number;
    division_name: string;
    batch: string;
    status: string;
    department_id?: number;
    department_name?: string;
    department_code?: string;
    program_id?: number;
    program_name?: string;
    program_code?: string;
    semester_id?: number;
    semester_number?: number;
    term_type?: string;
    academic_year_id?: number;
    academic_year_name?: string;
  };
  overall_metrics: {
    total_scheduled: number;
    total_conducted: number;
    total_attended: number;
    total_absent: number;
    total_unmarked: number;
    overall_percentage: number;
    theory_conducted: number;
    theory_attended: number;
    theory_percentage: number;
    lab_conducted: number;
    lab_attended: number;
    lab_percentage: number;
    statutory_threshold: number;
    warning_threshold: number;
    is_deficient: boolean;
    risk_category: 'COMPLIANT' | 'WARNING' | 'DEFAULTER' | 'NEUTRAL';
    consecutive_needed_for_75: number;
    buffer_can_miss: number;
  };
  subject_breakdown: Array<{
    subject_id: number;
    subject_code: string;
    subject_name: string;
    subject_type: string;
    faculty_name: string;
    faculty_email: string;
    total_scheduled: number;
    total_conducted: number;
    attended: number;
    absent: number;
    unmarked: number;
    attendance_percentage: number;
    is_deficient: boolean;
    risk_category: 'COMPLIANT' | 'WARNING' | 'DEFAULTER' | 'NEUTRAL';
    last_attended_date: string | null;
    last_missed_date: string | null;
    recent_sessions: Array<{
      session_date: string;
      status: string;
      session_type: string;
    }>;
  }>;
  weekly_trends: Array<{
    week_label: string;
    start_date: string;
    conducted: number;
    attended: number;
    percentage: number;
  }>;
  enrollment_history: Array<{
    id: number;
    academic_year: string;
    division_id: number;
    division_name: string;
    start_date: string;
    end_date: string | null;
    is_current: boolean;
  }>;
  corrections_summary: Array<{
    id: number;
    session_id: number;
    session_date: string;
    subject_code: string;
    subject_name: string;
    original_status: string;
    new_status: string;
    reason: string;
    status: string;
    requested_by_name: string;
    reviewed_by_name: string | null;
    reviewed_at: string | null;
    created_at: string;
  }>;
  audit_events: Array<{
    id: string;
    action_type: string;
    actor_name: string;
    reason: string;
    timestamp: string;
  }>;
}

export interface StudentTimelineResponse {
  success: boolean;
  student_id: number;
  summary: {
    total_sessions: number;
    present_count: number;
    absent_count: number;
    unmarked_count: number;
    cancelled_count: number;
  };
  pagination: {
    count: number;
    page: number;
    page_size: number;
    total_pages: number;
    has_next: boolean;
    has_previous: boolean;
  };
  results: Array<{
    session_id: number;
    session_date: string;
    start_time: string;
    end_time: string;
    duration_minutes: number;
    session_type: 'THEORY' | 'LAB';
    batch: string;
    subject_id: number;
    subject_code: string;
    subject_name: string;
    faculty_name: string;
    room_name: string;
    session_status: 'SCHEDULED' | 'CONDUCTED' | 'CANCELLED';
    cancellation_reason: string;
    lifecycle_state: string;
    student_status: 'PRESENT' | 'ABSENT' | 'UNMARKED' | 'CANCELLED';
    marked_by_name: string | null;
    marked_at: string | null;
    correction: {
      id: number;
      status: string;
      original_status: string;
      new_status: string;
      reason: string;
      reviewed_by: string | null;
      reviewed_at: string | null;
    } | null;
  }>;
}

export interface StudentFilterOptions {
  success: boolean;
  academic_years: Array<{ id: number; name: string; is_current: boolean }>;
  departments: Array<{ id: number; code: string; name: string }>;
  programs: Array<{ id: number; code: string; name: string; department_id: number }>;
  semesters: Array<{ id: number; semester_number: number; term_type: string; is_current: boolean; program_id: number; academic_year_id: number }>;
  divisions: Array<{ id: number; name: string; semester_id: number }>;
  batches: string[];
  statuses: string[];
  risk_categories: Array<{ value: string; label: string }>;
}

export const studentsApi = {
  async getStudents(params: Record<string, string | number> = {}) {
    const qs = new URLSearchParams(
      Object.entries(params).reduce((acc, [k, v]) => {
        if (v !== undefined && v !== null && v !== '') acc[k] = String(v);
        return acc;
      }, {} as Record<string, string>)
    ).toString();
    return apiRequest<{
      count: number;
      results: Array<StudentSummaryItem>;
    }>(`/students/records/${qs ? `?${qs}` : ''}`);
  },

  async getAllStudents() {
    return fetchAllPages<{ count: number; results: StudentSummaryItem[] }>('/students/records/');
  },

  async getFilterOptions() {
    return apiRequest<StudentFilterOptions>(`/students/filter-options/`);
  },

  async getStudentProfile(studentId: number | string) {
    return apiRequest<StudentProfileData>(`/students/${studentId}/profile/`);
  },

  async getStudentTimeline(studentId: number | string, params: Record<string, string | number> = {}) {
    const qs = new URLSearchParams(
      Object.entries(params).reduce((acc, [k, v]) => {
        if (v !== undefined && v !== null && v !== '') acc[k] = String(v);
        return acc;
      }, {} as Record<string, string>)
    ).toString();
    return apiRequest<StudentTimelineResponse>(`/students/${studentId}/timeline/${qs ? `?${qs}` : ''}`);
  },

  getExportUrl(studentId: number | string, format: 'pdf' | 'csv' = 'pdf') {
    return `${API_BASE}/students/${studentId}/export/?format=${format}`;
  },

  /** With dryRun the server checks the file and reports what would happen, without saving. */
  async importFile(file: File, { divisionId, dryRun = false }: { divisionId?: number; dryRun?: boolean } = {}) {
    const formData = new FormData();
    formData.append('file', file);
    if (divisionId) {
      formData.append('division_id', String(divisionId));
    }
    if (dryRun) formData.append('dry_run', 'true');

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

  async getGuardianContacts(studentId?: number) {
    const qs = studentId ? `?student=${studentId}` : '';
    return apiRequest<{
      count?: number;
      results?: Array<{
        id: number;
        student: number;
        relationship: string;
        full_name: string;
        email: string;
        phone: string;
        is_primary: boolean;
        is_verified: boolean;
        consent_given: boolean;
      }>;
    } | Array<{
      id: number;
      student: number;
      relationship: string;
      full_name: string;
      email: string;
      phone: string;
      is_primary: boolean;
      is_verified: boolean;
      consent_given: boolean;
    }>>(`/students/guardian-contacts/${qs}`);
  },

  async createGuardianContact(payload: {
    student: number;
    relationship: string;
    full_name: string;
    email: string;
    phone?: string;
    is_primary?: boolean;
    consent_given?: boolean;
  }) {
    return apiRequest<Record<string, unknown>>('/students/guardian-contacts/', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  async verifyGuardianContact(id: number) {
    return apiRequest<Record<string, unknown>>(`/students/guardian-contacts/${id}/verify/`, {
      method: 'POST',
      body: JSON.stringify({}),
    });
  },

  async deleteGuardianContact(id: number) {
    return apiRequest<void>(`/students/guardian-contacts/${id}/`, {
      method: 'DELETE',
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
        last_4_prn?: string;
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
        has_parent_email?: boolean;
        parent_email?: string | null;
        parent_name?: string;
        official_email?: string;
        interventions_count?: number;
        last_intervention_at?: string | null;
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

  async getDepartmentSummary(params: {
    department_id?: number | string;
    year?: string;
    semester_id?: number | string;
    semester_ids?: string;
    academic_year_ids?: string;
    subject_ids?: string;
    division_id?: number | string;
    division_ids?: string;
    faculty_ids?: string;
    start_date?: string;
    end_date?: string;
    session_status?: string;
    threshold?: number;
  } = {}) {
    const qs = new URLSearchParams(
      Object.entries(params).reduce((acc, [k, v]) => {
        if (v !== undefined && v !== null && v !== '') acc[k] = String(v);
        return acc;
      }, {} as Record<string, string>)
    ).toString();
    return apiRequest<DepartmentSummaryResponse>(`/reports/department-summary/${qs ? `?${qs}` : ''}`);
  },

  async getDepartmentFilters(params: { department_id?: number | string } = {}) {
    const qs = new URLSearchParams(
      Object.entries(params).reduce((acc, [k, v]) => {
        if (v !== undefined && v !== null && v !== '') acc[k] = String(v);
        return acc;
      }, {} as Record<string, string>)
    ).toString();
    return apiRequest<DepartmentFiltersResponse>(`/reports/department-filters/${qs ? `?${qs}` : ''}`);
  },

  async getDepartmentSubjectAnalytics(params: {
    department_id?: number | string;
    subject_ids?: string;
    academic_year_ids?: string;
    semester_ids?: string;
    division_ids?: string;
    faculty_ids?: string;
    start_date?: string;
    end_date?: string;
    threshold?: number;
  } = {}) {
    const qs = new URLSearchParams(
      Object.entries(params).reduce((acc, [k, v]) => {
        if (v !== undefined && v !== null && v !== '') acc[k] = String(v);
        return acc;
      }, {} as Record<string, string>)
    ).toString();
    return apiRequest<DepartmentSubjectAnalyticsResponse>(`/reports/department-subject-analytics/${qs ? `?${qs}` : ''}`);
  },

  async getDepartmentYearComparison(params: {
    department_id?: number | string;
    academic_year_ids?: string;
    subject_ids?: string;
    threshold?: number;
  } = {}) {
    const qs = new URLSearchParams(
      Object.entries(params).reduce((acc, [k, v]) => {
        if (v !== undefined && v !== null && v !== '') acc[k] = String(v);
        return acc;
      }, {} as Record<string, string>)
    ).toString();
    return apiRequest<DepartmentYearComparisonResponse>(`/reports/department-year-comparison/${qs ? `?${qs}` : ''}`);
  },

  async sendSessionReminder(sessionId: number | string) {
    return apiRequest<{
      success: boolean;
      message: string;
    }>(`/reports/incomplete-sessions/${sessionId}/remind/`, {
      method: 'POST',
    });
  },

  async getExecutiveAnalytics(params: Record<string, string | number | undefined> = {}) {
    const qs = new URLSearchParams(
      Object.entries(params).reduce((acc, [k, v]) => {
        if (v !== undefined && v !== null && v !== '') acc[k] = String(v);
        return acc;
      }, {} as Record<string, string>)
    ).toString();
    return apiRequest<ExecutiveAnalyticsResponse>(`/reports/executive-analytics/${qs ? `?${qs}` : ''}`);
  },

  getExecutiveExportUrl(params: {
    format: 'csv' | 'pdf' | 'docx';
    scope?: 'current_view' | 'institutional';
    [key: string]: string | number | boolean | undefined;
  }): string {
    const qs = new URLSearchParams(
      Object.entries(params).reduce((acc, [k, v]) => {
        if (v !== undefined && v !== null && v !== '') acc[k] = String(v);
        return acc;
      }, {} as Record<string, string>)
    ).toString();
    return `${API_BASE}/reports/executive-export/${qs ? `?${qs}` : ''}`;
  },

  async downloadExecutiveExport(params: {
    format: 'csv' | 'pdf' | 'docx';
    scope?: 'current_view' | 'institutional';
    include_visualizations?: boolean;
    charts?: string | string[];
    [key: string]: string | number | boolean | string[] | undefined;
  }, filename?: string): Promise<boolean> {
    const url = this.getExecutiveExportUrl(params as any);
    const headers: Record<string, string> = {};
    if (typeof localStorage !== 'undefined') {
      const activeInst = localStorage.getItem('ams.active_institution');
      if (activeInst) headers['X-Institution-Context'] = activeInst;
      const token = localStorage.getItem('ams.auth.token');
      if (token) headers['Authorization'] = `Bearer ${token}`;
    }
    const res = await fetch(url, {
      method: 'GET',
      credentials: 'include',
      headers,
    });
    if (!res.ok) {
      throw new Error(`Failed to export report: HTTP ${res.status}`);
    }
    const blob = await res.blob();
    const blobUrl = window.URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = blobUrl;
    const defaultFilename = `Attendance_Report_${params.scope === 'institutional' ? 'Institutional' : 'Filtered'}.${params.format}`;
    a.download = filename || defaultFilename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    window.URL.revokeObjectURL(blobUrl);
    return true;
  },

  async getStatutoryFilters() {
    return apiRequest<StatutoryFiltersResponse>('/reports/statutory-filters/');
  },

  async getStatutoryReport(params: Record<string, string | number | boolean | undefined>) {
    const qs = new URLSearchParams(
      Object.entries(params).reduce((acc, [k, v]) => {
        if (v !== undefined && v !== null && v !== '') acc[k] = String(v);
        return acc;
      }, {} as Record<string, string>)
    ).toString();
    return apiRequest<StatutoryReportDataResponse>(`/reports/statutory-report/${qs ? `?${qs}` : ''}`);
  },

  getStatutoryExportUrl(params: {
    format: 'csv' | 'pdf' | 'docx';
    include_visualizations?: boolean;
    charts?: string | string[];
    [key: string]: string | number | boolean | string[] | undefined;
  }): string {
    const qs = new URLSearchParams(
      Object.entries(params).reduce((acc, [k, v]) => {
        if (v !== undefined && v !== null && v !== '') acc[k] = String(v);
        return acc;
      }, {} as Record<string, string>)
    ).toString();
    return `${API_BASE}/reports/statutory-export/${qs ? `?${qs}` : ''}`;
  },

  async downloadStatutoryExport(params: {
    format: 'csv' | 'pdf' | 'docx';
    include_visualizations?: boolean;
    charts?: string | string[];
    [key: string]: string | number | boolean | string[] | undefined;
  }, filename?: string): Promise<boolean> {
    const url = this.getStatutoryExportUrl(params);
    const headers: Record<string, string> = {};
    if (typeof localStorage !== 'undefined') {
      const activeInst = localStorage.getItem('ams.active_institution');
      if (activeInst) headers['X-Institution-Context'] = activeInst;
      const token = localStorage.getItem('ams.auth.token');
      if (token) headers['Authorization'] = `Bearer ${token}`;
    }
    const res = await fetch(url, {
      method: 'GET',
      credentials: 'include',
      headers,
    });
    if (!res.ok) {
      throw new Error(`Failed to export statutory report: HTTP ${res.status}`);
    }
    const blob = await res.blob();
    const blobUrl = window.URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = blobUrl;
    const defaultFilename = `Statutory_Report_${params.report_type || 'Report'}.${params.format}`;
    a.download = filename || defaultFilename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    window.URL.revokeObjectURL(blobUrl);
    return true;
  },
};

export interface StatutoryFiltersResponse {
  success: boolean;
  data: {
    departments: Array<{ id: number; name: string; code: string }>;
    programs: Array<{ id: number; name: string; code: string; department_id: number }>;
    academic_years: Array<{ id: number; name: string; is_current: boolean }>;
    semesters: Array<{ id: number; semester_number: number; name: string; program_id: number; academic_year_id: number }>;
    divisions: Array<{
      id: number;
      name: string;
      semester_id: number;
      semester_number: number | null;
      department_id: number | null;
      department_code: string | null;
      academic_year_id: number | null;
      label: string;
    }>;
    subjects: Array<{
      id: number;
      name: string;
      code: string;
      department_id: number;
      semester_id: number | null;
      department_code: string | null;
    }>;
    term_start: string;
    term_end: string;
    default_threshold: number;
    is_hod_locked: boolean;
    locked_department_id: number | null;
  };
}

export interface StatutoryReportDataResponse {
  success: boolean;
  data: {
    report_type: 'subject' | 'student' | 'defaulter';
    title: string;
    subtitle: string;
    institution_name: string;
    institution_sub?: string;
    department_name: string;
    metadata: Array<{ label: string; value: string }>;
    head: string[];
    numeric_from: number;
    rows: Array<{ cells: string[]; low: boolean }>;
    summary: Array<{ label: string; value: string; red?: boolean }>;
    kpis: {
      turnout_percentage: number;
      scholars_tracked: number;
      critical_defaulters: number;
      compliance_status: 'COMPLIANT' | 'DEFICIENT';
    };
    signatures: Array<{ name: string; role: string }>;
    empty_reason: string | null;
    file_base: string;
    statutory_threshold: number;
    include_visualizations?: boolean;
    selected_charts?: string[];
    visualizations?: {
      department_comparison?: Array<{
        id: number;
        name: string;
        code: string;
        student_count: number;
        average_attendance: number;
        defaulters_count: number;
        defaulter_percentage: number;
        sessions_conducted: number;
      }>;
      attendance_trend?: Array<{
        period: string;
        label: string;
        attendance_pct: number;
        conducted_sessions: number;
      }>;
      subject_comparison?: Array<{
        id: number;
        code: string;
        name: string;
        department_code: string;
        average_attendance: number;
        sessions_conducted: number;
        faculty_name: string;
        student_count: number;
      }>;
      defaulter_distribution?: Array<{
        bracket: string;
        count: number;
        percentage: number;
        status: string;
        color?: string;
      }>;
    } | null;
  };
}


export interface ExecutiveAnalyticsResponse {
  success: boolean;
  metrics: {
    total_students: number;
    overall_attendance_percentage: number;
    total_defaulters: number;
    defaulter_rate: number;
    sessions_conducted: number;
    sessions_scheduled: number;
    sessions_incomplete: number;
    sessions_cancelled: number;
    total_departments: number;
    total_faculty: number;
    statutory_threshold: number;
    completion_rate: number;
  };
  filters_available: {
    departments: Array<{ id: number; name: string; code: string }>;
    academic_years: Array<{ id: number; name: string; is_current: boolean }>;
    semesters: Array<{ id: number; number: number; term: string; year_id: number }>;
    subjects: Array<{ id: number; code: string; name: string; department_id: number }>;
  };
  active_filters: {
    department_id: number | null;
    department_name: string;
    academic_year_id: number | null;
    academic_year_name: string;
    semester_id: number | null;
    semester_number: string;
    subject_id: number | null;
    subject_name: string;
    date_from: string | null;
    date_to: string | null;
    threshold: number;
  };
  visualizations: {
    attendance_trend: Array<{
      period: string;
      label: string;
      attendance_pct: number;
      conducted_sessions: number;
    }>;
    department_comparison: Array<{
      id: number;
      name: string;
      code: string;
      average_attendance: number;
      student_count: number;
      sessions_conducted: number;
      defaulters_count: number;
      defaulter_percentage: number;
    }>;
    subject_comparison: Array<{
      id: number;
      name: string;
      code: string;
      department_code: string;
      average_attendance: number;
      sessions_conducted: number;
      faculty_name: string;
      student_count: number;
    }>;
    at_risk_overview: Array<{
      department_id: number;
      department_name: string;
      department_code: string;
      defaulters_count: number;
      total_students: number;
      defaulter_rate: number;
    }>;
    attendance_completion: {
      conducted: number;
      scheduled: number;
      incomplete: number;
      cancelled: number;
      completion_rate: number;
    };
    multi_year_analysis: Array<{
      academic_year: string;
      average_attendance: number;
      sessions_count: number;
      is_comparable: boolean;
    }>;
  };
}

export interface DepartmentFiltersResponse {
  success: boolean;
  department: {
    id: number;
    name: string;
    code: string;
  };
  filters: {
    academic_years: Array<{
      id: number;
      name: string;
      is_current: boolean;
      start_date: string | null;
      end_date: string | null;
    }>;
    semesters: Array<{
      id: number;
      semester_number: number;
      term_type: string;
      academic_year_id: number;
      academic_year_name: string;
      is_current: boolean;
      label: string;
    }>;
    programs: Array<{
      id: number;
      name: string;
      code: string;
    }>;
    years_of_study: Array<{
      key: string;
      label: string;
    }>;
    divisions: Array<{
      id: number;
      name: string;
      code: string;
      semester_id: number;
      semester_number: number;
      year_key: string;
      class_key: string;
      label: string;
    }>;
    subjects: Array<{
      id: number;
      name: string;
      code: string;
      subject_type: string;
      semester_id: number;
      semester_number: number;
      year_key: string;
      label: string;
    }>;
    faculty: Array<{
      id: number;
      full_name: string;
      email: string;
    }>;
    session_statuses: Array<{
      key: string;
      label: string;
    }>;
  };
}

export interface DepartmentSubjectAnalyticsItem {
  id: number;
  name: string;
  code: string;
  subject_type: string;
  semester_number: number;
  year_key: string;
  assigned_faculty: string[];
  enrolled_students: number;
  sessions_conducted: number;
  sessions_scheduled: number;
  sessions_cancelled: number;
  total_sessions: number;
  completion_rate: number;
  present_count: number;
  absent_count: number;
  total_marks: number;
  attendance_pct: number;
  is_below_threshold: boolean;
  defaulters_count: number;
  defaulters_pct: number;
  weekly_trend: Array<{
    week: string;
    attendance_pct: number;
    sessions_count: number;
  }>;
}

export interface DepartmentSubjectAnalyticsResponse {
  success: boolean;
  department: {
    id: number;
    name: string;
    code: string;
  };
  threshold: number;
  subjects: DepartmentSubjectAnalyticsItem[];
  comparison_summary: {
    total_subjects_analyzed: number;
    average_attendance_pct: number;
    best_performing: {
      code: string;
      name: string;
      pct: number;
    } | null;
    lowest_performing: {
      code: string;
      name: string;
      pct: number;
    } | null;
  };
}

export interface DepartmentYearComparisonPeriod {
  academic_year_id: number;
  academic_year_name: string;
  is_current: boolean;
  start_date: string | null;
  end_date: string | null;
  conducted_sessions: number;
  total_students: number;
  total_marks: number;
  attendance_pct: number;
  defaulters_count: number;
  defaulters_pct: number;
  subjects: Array<{
    subject_id: number;
    code: string;
    name: string;
    attendance_pct: number;
    conducted_sessions: number;
  }>;
  has_records: boolean;
}

export interface DepartmentYearComparisonResponse {
  success: boolean;
  department: {
    id: number;
    name: string;
    code: string;
  };
  threshold: number;
  has_historical_data: boolean;
  cohort_comparison_notice: string;
  periods: DepartmentYearComparisonPeriod[];
  deltas: {
    current_period: string;
    comparison_period: string;
    abs_pct_change: number;
    defaulters_delta: number;
    sessions_delta: number;
    improved_subjects: Array<{ code: string; name: string; delta: number }>;
    declined_subjects: Array<{ code: string; name: string; delta: number }>;
  } | null;
}

export interface DepartmentSummaryResponse {
  success: boolean;
  department: {
    id: number;
    name: string;
    code: string;
  };
  threshold: number;
  metrics: {
    cumulative_avg: number;
    total_students: number;
    defaulters_count: number;
    incomplete_sessions_count: number;
    pending_corrections_count: number;
    pending_timetable_requests_count: number;
    mom_change: number | null;
  };
  divisions: Array<{
    id: number;
    name: string;
    code: string;
    semester_number: number;
    year_key: string;
    class_key: string;
    label: string;
    short: string;
    student_count: number;
    avg_pct: number;
    defaulters_count: number;
  }>;
  defaulters: Array<{
    id: number;
    prn: string;
    roll_number: string;
    name: string;
    division_id: number;
    division_name: string;
    division_code: string;
    semester_number: number;
    year_key: string;
    class_key: string;
    attendance_pct: number;
    attended: number;
    conducted: number;
    is_deficient: boolean;
    subject_breakdown: Array<{
      subject_id: number;
      subject_name: string;
      subject_code: string;
      percentage: number;
      attended: number;
      conducted: number;
    }>;
  }>;
  action_items: {
    pending_corrections: Array<{
      id: number;
      student_name: string;
      roll_number: string;
      subject_name: string;
      faculty_name: string;
      reason: string;
      created_at: string;
    }>;
    worst_division: {
      id: number;
      label: string;
      short: string;
      avg_pct: number;
      defaulters_count: number;
      is_below_threshold: boolean;
    } | null;
    incomplete_by_faculty: Array<{
      faculty_id: number;
      faculty_name: string;
      count: number;
    }>;
    pending_timetable_requests: Array<{
      id: number;
      request_type: string;
      faculty_name: string;
      subject_name: string;
      reason: string;
      created_at: string;
    }>;
  };
}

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
    return fetchAllPages<{
      count: number;
      results: Array<{
        id: number;
        name: string;
        code: string;
        semester: number;
        semester_info?: string;
      }>;
    }>('/academics/divisions/', params);
  },

  async getSubjects(params: Record<string, string> = {}) {
    return fetchAllPages<{
      count: number;
      results: Array<{ id: number; code: string; name: string; semester: number; subject_type: string }>;
    }>('/academics/subjects/', params);
  },

  async getAcademicYears(params: Record<string, string> = {}) {
    return fetchAllPages<{
      count: number;
      results: Array<{ id: number; name: string; is_current: boolean; end_date: string }>;
    }>('/academics/academic-years/', params);
  },

  async getFacultyAdvisers(params: Record<string, string> = {}) {
    const qs = new URLSearchParams(params).toString();
    return apiRequest<{
      count?: number;
      results?: Array<{
        id: number;
        faculty: number;
        faculty_name?: string;
        division: number;
        division_name?: string;
        effective_from: string;
        effective_to: string | null;
        is_active: boolean;
      }>;
    }>(`/academics/faculty-advisers/${qs ? `?${qs}` : ''}`);
  },

  async createFacultyAdviser(payload: { faculty: number; division: number; effective_from: string; effective_to?: string; is_active?: boolean }) {
    return apiRequest<Record<string, unknown>>('/academics/faculty-advisers/', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  async deleteFacultyAdviser(id: number) {
    return apiRequest<void>(`/academics/faculty-advisers/${id}/`, { method: 'DELETE' });
  },

  async getTimeSlots(params: Record<string, string> = {}) {
    return fetchAllPages<{
      count?: number;
      results?: Array<{
        id: number;
        label: string;
        slot_number: number;
        start_time: string;
        end_time: string;
        is_break: boolean;
        is_active: boolean;
      }>;
    }>('/academics/time-slots/', params);
  },

  async createTimeSlot(payload: {
    label: string;
    slot_number: number;
    start_time: string;
    end_time: string;
    is_break?: boolean;
  }) {
    return apiRequest<Record<string, unknown>>('/academics/time-slots/', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  async deleteTimeSlot(id: number) {
    return apiRequest<void>(`/academics/time-slots/${id}/`, { method: 'DELETE' });
  },

  async getCalendarEvents(params: Record<string, string> = {}) {
    const qs = new URLSearchParams(params).toString();
    return apiRequest<{
      count?: number;
      results?: Array<{
        id: number;
        title: string;
        event_type: string;
        start_date: string;
        end_date: string;
        is_working_day: boolean;
        academic_year?: number | null;
      }>;
    }>(`/academics/calendar-events/${qs ? `?${qs}` : ''}`);
  },

  async createCalendarEvent(payload: {
    title: string;
    event_type: string;
    start_date: string;
    end_date: string;
    is_working_day?: boolean;
    academic_year?: number | null;
  }) {
    return apiRequest<Record<string, unknown>>('/academics/calendar-events/', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  async deleteCalendarEvent(id: number) {
    return apiRequest<void>(`/academics/calendar-events/${id}/`, { method: 'DELETE' });
  },
};

// ============================================================================
// 10. Rooms Endpoints (/api/v1/rooms/)
// ============================================================================
export const roomsApi = {
  async getRooms(params: Record<string, string> = {}) {
    return fetchAllPages<{
      count: number;
      results: Array<{
        id: number;
        name: string;
        room_number: string;
        capacity: number;
        room_type: string;
      }>;
    }>('/rooms/rooms/', params);
  },

  async getRoomAvailability(params: {
    day_of_week?: number;
    start_time?: string;
    end_time?: string;
    session_date?: string;
    room_type?: string;
    min_capacity?: number;
  }) {
    const q = new URLSearchParams();
    if (params.day_of_week !== undefined) q.append('day_of_week', String(params.day_of_week));
    if (params.start_time) q.append('start_time', params.start_time);
    if (params.end_time) q.append('end_time', params.end_time);
    if (params.session_date) q.append('session_date', params.session_date);
    if (params.room_type) q.append('room_type', params.room_type);
    if (params.min_capacity !== undefined) q.append('min_capacity', String(params.min_capacity));
    return apiRequest<RoomAvailabilityResponse>(`/rooms/rooms/availability/${q.toString() ? `?${q.toString()}` : ''}`);
  },

  async getRoomDashboard() {
    return apiRequest<RoomDashboardResponse>('/rooms/rooms/dashboard/');
  },

  async validateProposalRooms(proposedSlots: ProposedSlotItem[]) {
    return apiRequest<{
      total_slots_evaluated: number;
      feasible_count: number;
      issues_count: number;
      is_feasible: boolean;
      issues: Array<{
        slot_id: string;
        room_id: number;
        type: string;
        message: string;
        capacity?: number;
        enrollment?: number;
      }>;
    }>('/rooms/rooms/validate_proposal_rooms/', {
      method: 'POST',
      body: JSON.stringify({ proposed_slots: proposedSlots }),
    });
  },
};

// ============================================================================
// 11. Faculty Endpoints (/api/v1/faculty/)
// ============================================================================
export const facultyApi = {
  async getFaculty(params: Record<string, string> = {}) {
    return fetchAllPages<{
      count: number;
      results: Array<{
        id: number;
        full_name: string;
        email: string;
        department: number | null;
      }>;
    }>('/auth/users/', { role: 'FACULTY', ...params });
  },
};

// ============================================================================
// 12. Operations & Administration Endpoints (/api/v1/operations/)
// ============================================================================
export interface DataImportJob {
  id: number;
  source_filename: string;
  file_hash: string;
  dataset_type: 'STUDENTS' | 'FACULTY' | 'SUBJECTS' | 'DEPARTMENTS' | 'DIVISIONS' | 'TIMETABLE';
  uploaded_by: { id: number; full_name: string; email: string; role: string } | null;
  status: 'QUEUED' | 'EXTRACTED' | 'VALIDATED' | 'AWAITING_CONFIRMATION' | 'IMPORTING' | 'COMPLETED' | 'COMPLETED_WITH_WARNINGS' | 'FAILED' | 'CANCELLED';
  import_policy: 'CREATE_ONLY' | 'UPDATE_EXISTING' | 'SKIP_DUPLICATES' | 'REJECT_CONFLICTS';
  total_rows: number;
  valid_rows: number;
  invalid_rows: number;
  imported_rows: number;
  skipped_rows: number;
  failed_rows: number;
  column_mapping: Record<string, string>;
  extracted_data: Array<Record<string, any>>;
  validation_errors: Array<{ row_index: number; errors: string[]; row_data: Record<string, any> }>;
  execution_log: Array<{ timestamp: string; level: string; message: string }>;
  created_at: string;
  updated_at: string;
  completed_at: string | null;
}

export interface AdminOverviewData {
  system_status: string;
  active_database: string;
  /** null when the protected baseline file is not present in this environment. */
  baseline_verified: boolean | null;
  counts: {
    users: Record<string, number>;
    students_total: number;
    students_active: number;
    faculty_count: number;
    departments: number;
    divisions: number;
    subjects: number;
    rooms: number;
    timetable_slots: number;
    sessions_conducted: number;
    attendance_records: number;
  };
  jobs: {
    total_imports: number;
    active_jobs: number;
    recent_jobs: DataImportJob[];
    failed_jobs: number;
  };
  alerts: Array<{
    id: string;
    type: 'info' | 'warning' | 'critical';
    title: string;
    message: string;
    timestamp: string;
  }>;
}

export interface DataQualityAnomaly {
  code: string;
  severity: 'INFO' | 'WARNING' | 'HIGH' | 'CRITICAL';
  title: string;
  description: string;
  affected_count: number;
  sample?: Array<Record<string, any>>;
}

export interface DataQualityReport {
  status: 'HEALTHY' | 'ATTENTION_NEEDED' | 'CRITICAL';
  summary: Record<string, any>;
  anomalies: DataQualityAnomaly[];
  generated_at: string;
}

export interface DatabaseBackupRecord {
  id: number;
  filename: string;
  sha256_hash: string;
  size_bytes: number;
  created_by: { id: number; full_name: string; email: string } | null;
  notes: string;
  is_verified: boolean;
  created_at: string;
}

export interface UserManagementItem {
  id: number;
  email: string;
  full_name: string;
  role: 'FACULTY' | 'HOD' | 'ADMIN' | 'PRINCIPAL' | 'INSTITUTE_OFFICE';
  department: { id: number; name: string; code: string } | null;
  phone_number: string;
  is_active: boolean;
  is_staff: boolean;
  mfa_enabled: boolean;
  last_login: string | null;
  created_at: string;
}

export const operationsApi = {
  async getOverview() {
    return apiRequest<{ success: boolean; data: AdminOverviewData }>('/operations/overview/');
  },

  async uploadFile(file: File, datasetType: string, importPolicy = 'UPDATE_EXISTING') {
    const formData = new FormData();
    formData.append('file', file);
    formData.append('dataset_type', datasetType);
    formData.append('import_policy', importPolicy);

    return apiRequest<{
      success: boolean;
      job_id: number;
      message: string;
      preview: {
        total_rows: number;
        valid_rows: number;
        invalid_rows: number;
        new_records: number;
        updated_records: number;
        duplicates_in_file: number;
        validation_errors: Array<{ row_index: number; errors: string[]; row_data: Record<string, any> }>;
        sample_rows: Array<Record<string, any>>;
      };
      column_mapping: Record<string, string>;
    }>('/operations/upload/', {
      method: 'POST',
      body: formData,
    });
  },

  async getExtractionReview(jobId: number) {
    return apiRequest<{
      success: boolean;
      job: DataImportJob;
      preview: {
        total_rows: number;
        valid_rows: number;
        invalid_rows: number;
        new_records: number;
        updated_records: number;
        duplicates_in_file: number;
        validation_errors: Array<{ row_index: number; errors: string[]; row_data: Record<string, any> }>;
        sample_rows: Array<Record<string, any>>;
      };
    }>(`/operations/extract-review/${jobId}/`);
  },

  async updateExtractionReview(
    jobId: number,
    data: {
      extracted_data?: Array<Record<string, any>>;
      column_mapping?: Record<string, string>;
      import_policy?: string;
    }
  ) {
    return apiRequest<{
      success: boolean;
      job: DataImportJob;
      preview: any;
      message: string;
    }>(`/operations/extract-review/${jobId}/`, {
      method: 'POST',
      body: JSON.stringify(data),
    });
  },

  async confirmImport(
    jobId: number,
    data: {
      approved_rows?: Array<Record<string, any>>;
      import_policy?: string;
    } = {}
  ) {
    return apiRequest<{
      success: boolean;
      job_id: number;
      status: string;
      result: {
        imported: number;
        skipped: number;
        errors: number;
        dataset_type: string;
      };
      message: string;
    }>(`/operations/confirm-import/${jobId}/`, {
      method: 'POST',
      body: JSON.stringify(data),
    });
  },

  async getJobs(params: Record<string, string> = {}) {
    const qs = new URLSearchParams(params).toString();
    return apiRequest<{
      count: number;
      results: DataImportJob[];
    }>(`/operations/jobs/${qs ? `?${qs}` : ''}`);
  },

  async getJobDetail(jobId: number) {
    return apiRequest<DataImportJob>(`/operations/jobs/${jobId}/`);
  },

  async getDataQuality() {
    return apiRequest<{
      success: boolean;
      data: DataQualityReport;
    }>('/operations/data-quality/');
  },

  async getUsers(params: Record<string, string> = {}) {
    const qs = new URLSearchParams(params).toString();
    return apiRequest<{
      count: number;
      results: UserManagementItem[];
    }>(`/operations/users/${qs ? `?${qs}` : ''}`);
  },

  async updateUserRole(userId: number, role: string, reason = '') {
    return apiRequest<{
      success: boolean;
      user_id: number;
      old_role: string;
      new_role: string;
      message: string;
    }>(`/operations/users/${userId}/role/`, {
      method: 'POST',
      body: JSON.stringify({ role, reason }),
    });
  },

  async updateUserStatus(userId: number, isActive: boolean, reason = '') {
    return apiRequest<{
      success: boolean;
      user_id: number;
      is_active: boolean;
      message: string;
    }>(`/operations/users/${userId}/status/`, {
      method: 'POST',
      body: JSON.stringify({ is_active: isActive, reason }),
    });
  },

  async getAcademicConfig() {
    return apiRequest<{
      success: boolean;
      data: {
        academic_years: any[];
        departments: any[];
        semesters: any[];
        divisions: any[];
        subjects: any[];
        statutory_threshold: number;
        correction_window_hours: number;
      };
    }>('/operations/academic-config/');
  },

  async getBackups() {
    return apiRequest<{
      count: number;
      results: DatabaseBackupRecord[];
    }>('/operations/backups/');
  },

  async createBackup(note = '') {
    return apiRequest<{
      success: boolean;
      backup: DatabaseBackupRecord;
      message: string;
    }>('/operations/backups/', {
      method: 'POST',
      body: JSON.stringify({ note }),
    });
  },

  async verifyBackups() {
    return apiRequest<{
      success: boolean;
      baseline_verified: boolean;
      baseline_hash: string;
      verified_backups_count: number;
      tampered_backups_count: number;
      latest_backup_at: string | null;
    }>('/operations/backups/verify/', {
      method: 'POST',
    });
  },

  async getIncidents(params?: { status?: string; severity?: string; component?: string; limit?: number }) {
    const sp = new URLSearchParams();
    if (params?.status) sp.set('status', params.status);
    if (params?.severity) sp.set('severity', params.severity);
    if (params?.component) sp.set('component', params.component);
    if (params?.limit) sp.set('limit', String(params.limit));
    const qs = sp.toString() ? `?${sp.toString()}` : '';
    return apiRequest<{
      success: boolean;
      count: number;
      incidents: Array<{
        incident_id: string;
        severity: string;
        status: string;
        component: string;
        error_code: string;
        summary: string;
        sanitized_message: string;
        traceback_summary: string;
        correlation_id: string;
        user_context: string;
        occurrence_count: number;
        notes: string;
        created_at: string;
        updated_at: string;
        resolved_at: string | null;
        resolved_by: string | null;
      }>;
    }>(`/operations/incidents/${qs}`);
  },

  async updateIncident(incidentId: string, data: { status?: string; notes?: string }) {
    return apiRequest<{
      success: boolean;
      incident: {
        incident_id: string;
        status: string;
        severity: string;
        notes: string;
        resolved_at: string | null;
        resolved_by: string | null;
        updated_at: string;
      };
    }>(`/operations/incidents/${incidentId}/`, {
      method: 'PATCH',
      body: JSON.stringify(data),
    });
  },
};

// ============================================================================
// 12. Multi-Tenancy & Institutional Management Endpoints (/api/v1/institutions/)
// ============================================================================

export interface InstitutionPublicConfig {
  id: number;
  name: string;
  code: string;
  slug: string;
  short_name?: string;
  app_display_name?: string;
  status_badge?: string;
  active_department?: string;
  semester_type?: string;
  semester_number?: string;
  academic_year?: string;
  session_start_date?: string;
  session_end_date?: string;
  footer_text?: string;
  logo_url: string;
  brand_color: string;
  contact_email: string;
  contact_phone: string;
  website: string;
  default_attendance_status?: 'PRESENT' | 'UNMARKED' | 'ABSENT';
  statutory_attendance_threshold: number | string;
  faculty_correction_window_hours: number;
  academic_calendar_type: string;
  status: string;
}

export interface InstitutionSettings {
  id: number;
  name: string;
  code: string;
  slug: string;
  short_name: string;
  app_display_name?: string;
  status_badge?: string;
  active_department: string;
  semester_type: 'Odd' | 'Even' | 'Annual';
  semester_number: string;
  academic_year: string;
  session_start_date: string | null;
  session_end_date: string | null;
  footer_text: string;
  logo_url: string;
  brand_color: string;
  contact_email: string;
  contact_phone: string;
  address: string;
  website: string;
  default_attendance_status: 'PRESENT' | 'UNMARKED' | 'ABSENT';
  statutory_attendance_threshold: number;
  faculty_correction_window_hours: number;
  academic_calendar_type: string;
  status: string;
  updated_at: string;
}

export interface Institution {
  id: number;
  name: string;
  code: string;
  slug: string;
  status: 'PENDING' | 'ACTIVE' | 'SUSPENDED' | 'ARCHIVED';
  contact_email: string;
  contact_phone: string;
  address: string;
  website: string;
  logo_url: string;
  brand_color: string;
  statutory_attendance_threshold: number;
  faculty_correction_window_hours: number;
  academic_calendar_type: string;
  settings: Record<string, any>;
  users_count: number;
  students_count: number;
  departments_count: number;
  created_at: string;
  updated_at: string;
}

export interface PlatformOverview {
  total_institutions: number;
  active_institutions: number;
  suspended_institutions: number;
  total_users: number;
  total_students: number;
  total_sessions: number;
  system_status: string;
}

export const institutionsApi = {
  async getPublicConfig() {
    return apiRequest<InstitutionPublicConfig>('/institutions/public/current/');
  },

  async getSettings() {
    return apiRequest<{
      success: boolean;
      settings: InstitutionSettings;
    }>('/institutions/settings/');
  },

  async updateSettings(data: Partial<InstitutionSettings>) {
    return apiRequest<{
      success: boolean;
      message: string;
      settings: InstitutionSettings;
    }>('/institutions/settings/', {
      method: 'PATCH',
      body: JSON.stringify(data),
    });
  },

  async uploadLogo(file: File) {
    const formData = new FormData();
    formData.append('logo', file);
    return apiRequest<{
      success: boolean;
      message: string;
      logo_url: string;
    }>('/institutions/logo/', {
      method: 'POST',
      body: formData,
    });
  },

  async removeLogo() {
    return apiRequest<{
      success: boolean;
      message: string;
      logo_url: string;
    }>('/institutions/logo/', {
      method: 'DELETE',
    });
  },

  async getInstitutions() {
    return apiRequest<Institution[]>('/institutions/');
  },

  async getInstitution(id: number) {
    return apiRequest<Institution>(`/institutions/${id}/`);
  },

  async getPlatformOverview() {
    return apiRequest<PlatformOverview>('/institutions/platform/overview/');
  },

  async onboardInstitution(payload: {
    name: string;
    code: string;
    slug: string;
    contact_email?: string;
    contact_phone?: string;
    address?: string;
    website?: string;
    brand_color?: string;
    logo_url?: string;
    statutory_attendance_threshold?: number;
    faculty_correction_window_hours?: number;
    admin_full_name: string;
    admin_email: string;
    admin_password?: string;
    departments?: Array<{ name: string; code: string; description?: string }>;
    academic_year_name?: string;
  }) {
    return apiRequest<{
      success: boolean;
      message: string;
      institution: Institution;
      admin_account: {
        id: number;
        email: string;
        full_name: string;
        role: string;
      };
      academic_year: {
        id: number;
        name: string;
      };
      departments_count: number;
    }>('/institutions/onboard/', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  async toggleStatus(id: number, status: 'ACTIVE' | 'SUSPENDED', reason?: string) {
    return apiRequest<{
      success: boolean;
      institution_id: number;
      old_status: string;
      new_status: string;
    }>(`/institutions/${id}/status/`, {
      method: 'POST',
      body: JSON.stringify({ status, reason }),
    });
  },
};

// ==========================================
// ACADEMIC ESCALATIONS & STUDENT INTERVENTIONS
// ==========================================

export interface EscalationComment {
  id: number;
  author: number;
  author_name: string;
  author_email: string;
  author_role: string;
  comment_type: string;
  comment_type_display: string;
  message: string;
  is_internal: boolean;
  created_at: string;
}

export interface EscalationAttachment {
  id: number;
  original_filename: string;
  file_url: string;
  file_size: number;
  mime_type: string;
  description: string;
  is_confidential: boolean;
  uploaded_by_name: string;
  created_at: string;
}

export interface EscalationDirective {
  id: number;
  issued_by: number;
  issued_by_name: string;
  assigned_to: number;
  assigned_to_name: string;
  assigned_role: string;
  action_type: string;
  action_type_display: string;
  directive_text: string;
  deadline: string | null;
  status: 'PENDING' | 'IN_PROGRESS' | 'COMPLETED' | 'OVERDUE' | 'CANCELLED';
  status_display: string;
  is_overdue: boolean;
  completion_notes: string;
  completed_at: string | null;
  created_at: string;
}

export interface EscalationAuditLog {
  id: number;
  actor: number | null;
  actor_name: string;
  actor_role: string;
  action: string;
  from_status: string;
  to_status: string;
  details: string;
  created_at: string;
}

export interface EscalationCaseSummary {
  id: number;
  reference_number: string;
  student: number;
  student_name: string;
  student_roll: string;
  last_4_prn: string;
  department: number;
  department_name: string;
  department_code: string;
  division: number | null;
  division_name: string;
  subject: number | null;
  subject_code: string;
  subject_name: string;
  initiator: number;
  initiator_name: string;
  initiator_role: string;
  current_owner: number | null;
  current_owner_name: string;
  current_role: string;
  concern_category: string;
  concern_category_display: string;
  severity: 'LOW' | 'MEDIUM' | 'HIGH' | 'URGENT';
  severity_display: string;
  status: string;
  status_display: string;
  title: string;
  attendance_percentage: number | null;
  lectures_conducted: number;
  lectures_attended: number;
  is_confidential: boolean;
  is_overdue: boolean;
  deadline: string | null;
  pending_directives_count: number;
  created_at: string;
  updated_at: string;
}

export interface EscalationCaseDetail extends EscalationCaseSummary {
  description: string;
  actions_attempted: string;
  recommended_action: string;
  evidence_summary: string;
  resolution_notes: string;
  resolution_outcome: string;
  resolved_at: string | null;
  resolved_by: number | null;
  resolved_by_name: string;
  comments: EscalationComment[];
  attachments: EscalationAttachment[];
  directives: EscalationDirective[];
  audit_logs: EscalationAuditLog[];
}

export interface EscalationDashboardStats {
  total_cases: number;
  total_active_cases?: number;
  my_cases: number;
  assigned_to_me: number;
  awaiting_action: number;
  overdue_cases: number;
  resolved_cases: number;
  urgent_cases: number;
  high_priority_cases: number;
  urgent_high_cases?: number;
  pending_directives: number;
  directives_cases_count?: number;
  categories: Array<{ concern_category: string; count: number }>;
}

export interface EligibleStudent {
  id: number;
  full_name: string;
  roll_number: string;
  last_4_prn: string;
  department_id: number | null;
  department_name: string;
  division_id: number | null;
  division_name: string;
}

export interface CreateEscalationPayload {
  student_id: number;
  subject_id?: number | null;
  division_id?: number | null;
  concern_category: string;
  severity: 'LOW' | 'MEDIUM' | 'HIGH' | 'URGENT';
  title: string;
  description: string;
  actions_attempted?: string;
  recommended_action?: string;
  intended_recipient_role?: 'TEACHER' | 'FACULTY_ADVISER' | 'HOD' | 'PRINCIPAL';
  is_confidential?: boolean;
  attendance_percentage?: number | null;
  lectures_conducted?: number;
  lectures_attended?: number;
  evidence_summary?: string;
}

export interface TransitionCasePayload {
  new_status: string;
  reason?: string;
  reassign_to_id?: number | null;
  reassign_role?: string | null;
  directive_text?: string;
  action_type?: string;
  deadline_days?: number | null;
  resolution_outcome?: string;
}

export const escalationsApi = {
  async getCases(params?: {
    view_type?: string;
    severity?: string;
    status?: string;
    category?: string;
    department_id?: number;
    search?: string;
  }) {
    const q = new URLSearchParams();
    if (params?.view_type) q.append('view_type', params.view_type);
    if (params?.severity) q.append('severity', params.severity);
    if (params?.status) q.append('status', params.status);
    if (params?.category) q.append('category', params.category);
    if (params?.department_id) q.append('department_id', String(params.department_id));
    if (params?.search) q.append('search', params.search);
    const endpoint = `/escalations/cases/${q.toString() ? `?${q.toString()}` : ''}`;
    return apiRequest<EscalationCaseSummary[]>(endpoint);
  },

  async getCase(id: number) {
    return apiRequest<EscalationCaseDetail>(`/escalations/cases/${id}/`);
  },

  async createCase(payload: CreateEscalationPayload) {
    return apiRequest<EscalationCaseDetail>('/escalations/cases/', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  async transitionCase(id: number, payload: TransitionCasePayload) {
    return apiRequest<EscalationCaseDetail>(`/escalations/cases/${id}/transition/`, {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  async addComment(
    id: number,
    payload: { message: string; comment_type?: string; is_internal?: boolean }
  ) {
    return apiRequest<EscalationComment>(`/escalations/cases/${id}/comments/`, {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  async uploadAttachment(id: number, formData: FormData) {
    return apiRequest<EscalationAttachment>(`/escalations/cases/${id}/attachments/`, {
      method: 'POST',
      body: formData,
    });
  },

  async completeDirective(directiveId: number, completionNotes: string) {
    return apiRequest<EscalationDirective>(`/escalations/directives/${directiveId}/complete/`, {
      method: 'POST',
      body: JSON.stringify({ completion_notes: completionNotes }),
    });
  },

  async getDashboardStats() {
    return apiRequest<EscalationDashboardStats>('/escalations/dashboard-stats/');
  },

  async getEligibleStudents(params?: { search?: string; limit?: number }) {
    const q = new URLSearchParams();
    if (params?.search) q.append('search', params.search);
    if (params?.limit) q.append('limit', String(params.limit));
    const endpoint = `/escalations/eligible-students/${q.toString() ? `?${q.toString()}` : ''}`;
    return apiRequest<EligibleStudent[]>(endpoint);
  },
};
