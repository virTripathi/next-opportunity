import type {
  ApiResponse,
  ApplicationAnswerItem,
  AuthStatusResponse,
  AutofillProfileBundle,
  ExtensionHandoffCodeResponse,
  CandidateAutofillProfileData,
  CandidateCertificationItem,
  CandidateEducationItem,
  CandidateExperience,
  CandidateLanguageItem,
  CandidateProfile,
  DocumentExtractionResult,
  UserDocument,
  RankedJobRecord,
  SearchPreferences,
  RankingWeights,
  SearchRunSummary,
  AuthUser,
  ApplyExtractionRequest,
  ApplyExtractionResponse,
  JobApplicationRecord,
  JobDetailResponse,
  JobWorkspaceSummary,
  TrackApplicationDto,
  UpdateApplicationDto,
  TailoredPitchResponse,
  OutreachQueueResponse,
  OutreachJobRunResult,
  OutreachTargetRecord,
  UpdateOutreachTargetRequest,
} from '@next-opportunity/shared-types';

const API_BASE = (import.meta.env.VITE_API_URL || '').replace(/\/+$/, '');

class ApiClient {
  private token: string | null = null;
  private refreshToken: string | null = null;
  private onUnauthorizedCallback: (() => void) | null = null;
  private refreshPromise: Promise<{
    accessToken: string;
    refreshToken?: string;
    user?: AuthUser;
  }> | null = null;

  constructor() {
    // Purge legacy persisted tokens from localStorage to prevent XSS token exfiltration
    try {
      localStorage.removeItem('no_access_token');
      localStorage.removeItem('no_refresh_token');
    } catch {
      // Ignore storage unavailable errors
    }
  }

  setToken(token: string | null) {
    this.token = token;
  }

  setRefreshToken(token: string | null) {
    this.refreshToken = token;
  }

  getToken(): string | null {
    return this.token;
  }

  getRefreshToken(): string | null {
    return this.refreshToken;
  }

  setOnUnauthorized(callback: () => void) {
    this.onUnauthorizedCallback = callback;
  }

  private async request<T>(
    endpoint: string,
    options: RequestInit = {},
    allowRefreshRetry = true,
  ): Promise<T> {
    const headers: Record<string, string> = {
      Accept: 'application/json',
      ...(options.headers as Record<string, string>),
    };

    if (this.token) {
      headers['Authorization'] = `Bearer ${this.token}`;
    }

    if (!(options.body instanceof FormData) && !headers['Content-Type']) {
      headers['Content-Type'] = 'application/json';
    }

    const res = await fetch(`${API_BASE}${endpoint}`, {
      ...options,
      headers,
      credentials: 'include',
    });

    const data: ApiResponse<T> = await res.json().catch(() => ({
      success: false,
      statusCode: res.status,
      traceId: null,
      timestamp: new Date().toISOString(),
      error: 'NetworkError',
      message: 'Failed to parse JSON response',
      data: null,
    }));

    // Handle 401 Unauthorized
    if (res.status === 401) {
      // Single-flight refresh supports both HttpOnly refresh_token cookie and in-memory refreshToken
      if (
        allowRefreshRetry &&
        !endpoint.includes('/auth/refresh') &&
        !endpoint.includes('/auth/login')
      ) {
        try {
          const refreshed = await this.refreshTokens();
          if (refreshed?.accessToken) {
            // Retry the original request once with the new access token
            return this.request<T>(endpoint, options, false);
          }
        } catch {
          // Fall through to session clear
        }
      }

      // If refresh failed or not available, clear auth session immediately
      this.setToken(null);
      this.setRefreshToken(null);
      localStorage.removeItem('no_user');

      if (this.onUnauthorizedCallback) {
        this.onUnauthorizedCallback();
      }
      window.dispatchEvent(new CustomEvent('auth:unauthorized'));

      const errorMsg =
        data.message || 'Authentication credentials missing or expired. Please sign in again.';
      throw new Error(errorMsg);
    }

    if (!res.ok || !data.success) {
      const errorMsg = data.message || `Request failed with HTTP ${res.status}`;
      throw new Error(errorMsg);
    }

    return data.data as T;
  }

  async refreshTokens(): Promise<{ accessToken: string; refreshToken?: string; user?: AuthUser }> {
    if (this.refreshPromise) {
      return this.refreshPromise;
    }

    this.refreshPromise = (async () => {
      const res = await fetch(`${API_BASE}/auth/refresh`, {
        method: 'POST',
        headers: {
          Accept: 'application/json',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(this.refreshToken ? { refreshToken: this.refreshToken } : {}),
        credentials: 'include',
      });

      const data = await res.json();
      if (!res.ok || !data.success || !data.data?.accessToken) {
        throw new Error('Could not refresh access token');
      }

      this.setToken(data.data.accessToken);
      if (data.data.refreshToken) {
        this.setRefreshToken(data.data.refreshToken);
      }

      return data.data;
    })();

    try {
      return await this.refreshPromise;
    } finally {
      this.refreshPromise = null;
    }
  }

  async checkHealth(): Promise<{ status: string; info?: Record<string, unknown> }> {
    return this.request('/health');
  }

  // Auth Endpoints
  async getAuthStatus(): Promise<AuthStatusResponse> {
    return this.request<AuthStatusResponse>('/auth/status');
  }

  async register(payload: {
    email: string;
    password?: string;
    name?: string;
  }): Promise<{ user: AuthUser; accessToken: string; refreshToken?: string }> {
    const res = await this.request<{ user: AuthUser; accessToken: string; refreshToken?: string }>(
      '/auth/register',
      {
        method: 'POST',
        body: JSON.stringify(payload),
      },
    );
    if (res.accessToken) this.setToken(res.accessToken);
    if (res.refreshToken) this.setRefreshToken(res.refreshToken);
    return res;
  }

  async login(payload: {
    email: string;
    password?: string;
  }): Promise<{ user: AuthUser; accessToken: string; refreshToken?: string }> {
    const res = await this.request<{ user: AuthUser; accessToken: string; refreshToken?: string }>(
      '/auth/login',
      {
        method: 'POST',
        body: JSON.stringify(payload),
      },
    );
    if (res.accessToken) this.setToken(res.accessToken);
    if (res.refreshToken) this.setRefreshToken(res.refreshToken);
    return res;
  }

  async logout(): Promise<void> {
    const tokenForLogout = this.refreshToken;
    try {
      await fetch(`${API_BASE}/auth/logout`, {
        method: 'POST',
        headers: {
          Accept: 'application/json',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(tokenForLogout ? { refreshToken: tokenForLogout } : {}),
        credentials: 'include',
      });
    } catch {
      // Proceed to clear local session state even if logout network call fails
    } finally {
      this.setToken(null);
      this.setRefreshToken(null);
      try {
        localStorage.removeItem('no_user');
      } catch {
        // Ignore storage errors
      }
    }
  }

  // Search Preferences & Ranking Weights
  async getPreferences(): Promise<SearchPreferences> {
    return this.request<SearchPreferences>('/preferences');
  }

  async updatePreferences(
    payload: Partial<SearchPreferences> & { rankingWeights?: RankingWeights },
  ): Promise<SearchPreferences> {
    return this.request<SearchPreferences>('/preferences', {
      method: 'PUT',
      body: JSON.stringify(payload),
    });
  }

  // Profile Endpoints
  async getProfile(): Promise<CandidateProfile> {
    return this.request<CandidateProfile>('/profile');
  }

  async updateProfile(payload: Partial<CandidateProfile>): Promise<CandidateProfile> {
    return this.request<CandidateProfile>('/profile', {
      method: 'PUT',
      body: JSON.stringify(payload),
    });
  }

  // Document Intelligence Endpoints
  async getDocuments(): Promise<UserDocument[]> {
    return this.request<UserDocument[]>('/documents');
  }

  async setPrimaryDocument(id: string): Promise<UserDocument> {
    return this.request<UserDocument>(`/documents/${encodeURIComponent(id)}/primary`, {
      method: 'PATCH',
    });
  }

  async deleteDocument(id: string, deleteFromStorage = true): Promise<void> {
    await this.request<void>(
      `/documents/${encodeURIComponent(id)}?deleteFromStorage=${deleteFromStorage ? 'true' : 'false'}`,
      { method: 'DELETE' },
    );
  }

  async createExperience(payload: Partial<CandidateExperience>): Promise<CandidateExperience> {
    return this.request<CandidateExperience>('/profile/experiences', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  }

  async deleteExperience(id: string): Promise<void> {
    await this.request<void>(`/profile/experiences/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    });
  }

  async uploadDocument(file: File, title: string, storageProvider: string = 'local'): Promise<any> {
    const formData = new FormData();
    formData.append('file', file);
    formData.append('title', title);
    formData.append('storageProvider', storageProvider);
    formData.append('type', 'cv');
    formData.append('isPrimary', 'true');
    return this.request<any>('/documents/upload', {
      method: 'POST',
      body: formData,
    });
  }

  async parsePreview(text: string, title?: string): Promise<DocumentExtractionResult> {
    return this.request<DocumentExtractionResult>('/documents/parse-preview', {
      method: 'POST',
      body: JSON.stringify({ text, title }),
    });
  }

  async parsePreviewFile(file: File): Promise<DocumentExtractionResult> {
    const formData = new FormData();
    formData.append('file', file);
    return this.request<DocumentExtractionResult>('/documents/parse-preview', {
      method: 'POST',
      body: formData,
    });
  }

  async extractDocument(documentId: string): Promise<DocumentExtractionResult> {
    return this.request<DocumentExtractionResult>(`/documents/${documentId}/extract`, {
      method: 'POST',
    });
  }

  async applyExtraction(
    documentId: string,
    payload: ApplyExtractionRequest,
  ): Promise<ApplyExtractionResponse> {
    return this.request<ApplyExtractionResponse>(`/documents/${documentId}/apply-extraction`, {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  }

  // Google Drive & Cloud Storage Endpoints
  async getGoogleAuthUrl(returnUrl?: string): Promise<{ url: string }> {
    const params = returnUrl ? `?returnUrl=${encodeURIComponent(returnUrl)}` : '';
    return this.request<{ url: string }>(`/documents/google/auth-url${params}`);
  }

  async disconnectStorageAccount(provider: string): Promise<{ status?: string; message?: string }> {
    return this.request<{ status?: string; message?: string }>(
      `/documents/storage-accounts/${encodeURIComponent(provider)}`,
      {
        method: 'DELETE',
      },
    );
  }

  async getStorageAccounts(): Promise<any[]> {
    const res = await this.request<{ storageAccounts?: any[] } | any[]>(
      '/documents/storage-accounts',
    );
    if (Array.isArray(res)) return res;
    return (res as any)?.storageAccounts || [];
  }

  async createJobWorkspace(jobId: string): Promise<JobWorkspaceSummary> {
    return this.request<JobWorkspaceSummary>(`/documents/jobs/${jobId}/workspace`, {
      method: 'POST',
    });
  }

  async getJobDetail(jobId: string): Promise<JobDetailResponse> {
    return this.request<JobDetailResponse>(`/search/jobs/${encodeURIComponent(jobId)}/detail`);
  }

  async rerankJob(jobId: string): Promise<JobDetailResponse> {
    return this.request<JobDetailResponse>(`/search/jobs/${encodeURIComponent(jobId)}/rerank`, {
      method: 'POST',
    });
  }

  // Job Search & Ranking Endpoints
  async getRankedJobs(options?: {
    minScore?: number;
    limit?: number;
    offset?: number;
  }): Promise<RankedJobRecord[]> {
    const params = new URLSearchParams();
    if (options?.minScore !== undefined) params.append('minScore', options.minScore.toString());
    if (options?.limit !== undefined) params.append('limit', options.limit.toString());
    if (options?.offset !== undefined) params.append('offset', options.offset.toString());
    const query = params.toString() ? `?${params.toString()}` : '';
    return this.request<RankedJobRecord[]>(`/search/ranked${query}`);
  }

  async triggerSearchRun(preferencesId?: string): Promise<SearchRunSummary> {
    return this.request<SearchRunSummary>('/search/run', {
      method: 'POST',
      body: JSON.stringify(preferencesId ? { preferencesId } : {}),
    });
  }

  async getQueueStatus(): Promise<{
    pending: number;
    active: number;
    completed: number;
    failed: number;
  }> {
    return this.request<{ pending: number; active: number; completed: number; failed: number }>(
      '/search/ranking/status',
    );
  }

  async processQueue(): Promise<{ processed: number }> {
    return this.request<{ processed: number }>('/search/ranking/process', {
      method: 'POST',
    });
  }

  async processUserQueue(): Promise<{ status?: string; processed: number }> {
    return this.request<{ status?: string; processed: number }>('/search/ranking/process-user', {
      method: 'POST',
    });
  }

  // Job Application Tracking Endpoints (CORE-002)
  async getApplications(status?: string): Promise<JobApplicationRecord[]> {
    const params = status ? `?status=${encodeURIComponent(status)}` : '';
    return this.request<JobApplicationRecord[]>(`/jobs/applications${params}`);
  }

  async trackApplication(payload: TrackApplicationDto): Promise<JobApplicationRecord> {
    return this.request<JobApplicationRecord>('/jobs/applications', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  }

  async updateApplication(
    id: string,
    payload: UpdateApplicationDto,
  ): Promise<JobApplicationRecord> {
    return this.request<JobApplicationRecord>(`/jobs/applications/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    });
  }

  async deleteApplication(id: string): Promise<{ success: boolean }> {
    return this.request<{ success: boolean }>(`/jobs/applications/${id}`, {
      method: 'DELETE',
    });
  }

  // AI Tailored Pitch Engine (CORE-003)
  async tailorPitch(jobId: string): Promise<TailoredPitchResponse> {
    return this.request<TailoredPitchResponse>(`/jobs/${jobId}/tailor-pitch`, {
      method: 'POST',
    });
  }

  // Autofill Extended Profile & Credentials Endpoints
  async getAutofillProfileBundle(): Promise<AutofillProfileBundle> {
    return this.request<AutofillProfileBundle>('/autofill/profile-bundle');
  }

  async updateAutofillProfile(
    payload: CandidateAutofillProfileData,
  ): Promise<AutofillProfileBundle> {
    return this.request<AutofillProfileBundle>('/autofill/profile', {
      method: 'PUT',
      body: JSON.stringify(payload),
    });
  }

  async createEducation(
    payload: Omit<CandidateEducationItem, 'id' | 'userId'>,
  ): Promise<CandidateEducationItem> {
    return this.request<CandidateEducationItem>('/autofill/education', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  }

  async deleteEducation(id: string): Promise<void> {
    await this.request<void>(`/autofill/education/${id}`, { method: 'DELETE' });
  }

  async createCertification(
    payload: Omit<CandidateCertificationItem, 'id' | 'userId'>,
  ): Promise<CandidateCertificationItem> {
    return this.request<CandidateCertificationItem>('/autofill/certifications', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  }

  async deleteCertification(id: string): Promise<void> {
    await this.request<void>(`/autofill/certifications/${id}`, { method: 'DELETE' });
  }

  async createLanguage(
    payload: Omit<CandidateLanguageItem, 'id' | 'userId'>,
  ): Promise<CandidateLanguageItem> {
    return this.request<CandidateLanguageItem>('/autofill/languages', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  }

  async deleteLanguage(id: string): Promise<void> {
    await this.request<void>(`/autofill/languages/${id}`, { method: 'DELETE' });
  }

  async listApplicationAnswers(): Promise<ApplicationAnswerItem[]> {
    return this.request<ApplicationAnswerItem[]>('/autofill/answers');
  }

  async deleteApplicationAnswer(id: string): Promise<void> {
    await this.request<void>(`/autofill/answers/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    });
  }

  async syncAutofillFromCv(
    documentId?: string,
  ): Promise<{ syncReport: any; bundle: AutofillProfileBundle }> {
    return this.request<{ syncReport: any; bundle: AutofillProfileBundle }>(
      '/autofill/sync-from-cv',
      {
        method: 'POST',
        body: JSON.stringify(documentId ? { documentId } : {}),
      },
    );
  }

  // Two-Job Outreach Pipeline
  async getOutreachQueue(): Promise<OutreachQueueResponse> {
    return this.request<OutreachQueueResponse>('/outreach/queue');
  }

  async runMorningOutreach(): Promise<OutreachJobRunResult> {
    return this.request<OutreachJobRunResult>('/outreach/jobs/morning/run', {
      method: 'POST',
    });
  }

  async runEveningOutreach(): Promise<OutreachJobRunResult> {
    return this.request<OutreachJobRunResult>('/outreach/jobs/evening/run', {
      method: 'POST',
    });
  }

  async getGmailAuthUrl(returnUrl?: string): Promise<{ url: string }> {
    const query = returnUrl ? `?returnUrl=${encodeURIComponent(returnUrl)}` : '';
    return this.request<{ url: string }>(`/outreach/gmail/auth-url${query}`);
  }

  async disconnectGmail(): Promise<{ disconnected: boolean }> {
    return this.request<{ disconnected: boolean }>('/outreach/gmail', {
      method: 'DELETE',
    });
  }

  async updateOutreachTarget(
    id: string,
    payload: UpdateOutreachTargetRequest,
  ): Promise<OutreachTargetRecord> {
    return this.request<OutreachTargetRecord>(`/outreach/targets/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    });
  }

  async createExtensionHandoffCode(): Promise<ExtensionHandoffCodeResponse> {
    return this.request<ExtensionHandoffCodeResponse>('/auth/extension-handoff', {
      method: 'POST',
    });
  }
}

export const api = new ApiClient();
