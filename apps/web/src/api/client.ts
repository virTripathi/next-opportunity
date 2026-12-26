import {
  BYOK_ERROR_CODE,
  BYOK_HEADER_NAME,
  encodeByokHeader,
  normalizeNetworkFetchError,
} from '@runglane/shared-types';
import type {
  ApiErrorResponse,
  ApiResponse,
  ApiSuccessResponse,
  ApiValidationIssue,
  ApplicationAnswerItem,
  AuthStatusResponse,
  AutofillProfileBundle,
  ByokCredentials,
  ByokVerifyResponse,
  ExtensionHandoffCodeResponse,
  CandidateAutofillProfileData,
  CandidateCertificationItem,
  CandidateEducationItem,
  CandidateExperience,
  CandidateLanguageItem,
  CandidateProfile,
  CountryOption,
  DocumentExtractionResult,
  LocationOption,
  OnboardingReadiness,
  UserDocument,
  RankedJobRecord,
  RankedJobsFacets,
  RankedJobsFilters,
  RankedJobsPage,
  SearchPreferences,
  RankingWeights,
  SearchRunSummary,
  AuthUser,
  RegisterRequest,
  TokenResponse,
  VerificationPending,
  VerifyEmailRequest,
  ApplyExtractionRequest,
  ApplyExtractionResponse,
  JobApplicationRecord,
  JobDetailResponse,
  JobNoteRecord,
  JobTranslationResponse,
  CreateJobNoteDto,
  UpdateJobNoteDto,
  TrackApplicationDto,
  UpdateApplicationDto,
  TailoredPitchResponse,
  TailoredCoverLetterResponse,
  TailoredResumeResponse,
  OutreachQueueResponse,
  OutreachJobRunResult,
  OutreachTargetRecord,
  UpdateOutreachTargetRequest,
} from '@runglane/shared-types';
import { byokVaultStore } from '../crypto/byok-vault.store';

const API_BASE = (import.meta.env.VITE_API_URL || '').replace(/\/+$/, '');

export class ApiClientError extends Error {
  statusCode?: number;
  errorCode?: string;
  issues?: ApiValidationIssue[];

  constructor(
    message: string,
    statusCode?: number,
    issues?: ApiValidationIssue[],
    errorCode?: string,
  ) {
    super(message);
    this.name = 'ApiClientError';
    this.statusCode = statusCode;
    this.errorCode = errorCode;
    this.issues = issues;
  }
}

function formatApiErrorMessage(data: Partial<ApiErrorResponse> | null, status: number): string {
  const base = data?.message || `Request failed with HTTP ${status}`;
  if (!Array.isArray(data?.issues) || data.issues.length === 0) {
    return base;
  }
  const details = data.issues
    .map((issue) => (issue.path ? `${issue.path}: ${issue.message}` : issue.message))
    .join('; ');
  return details ? `${base} (${details})` : base;
}

async function apiFetch(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
  try {
    return await fetch(input, init);
  } catch (err) {
    throw normalizeNetworkFetchError(err);
  }
}

class ApiClient {
  private token: string | null = null;
  private refreshToken: string | null = null;
  private onUnauthorizedCallback: (() => void) | null = null;
  private onByokRequiredCallback: (() => Promise<boolean>) | null = null;
  private byokPromptPromise: Promise<boolean> | null = null;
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

  setOnByokRequired(callback: (() => Promise<boolean>) | null) {
    this.onByokRequiredCallback = callback;
  }

  private async promptForByokUnlock(): Promise<boolean> {
    if (!this.onByokRequiredCallback) {
      return false;
    }
    if (!this.byokPromptPromise) {
      this.byokPromptPromise = this.onByokRequiredCallback().finally(() => {
        this.byokPromptPromise = null;
      });
    }
    return this.byokPromptPromise;
  }

  private async handleUnauthorizedResponse(
    endpoint: string,
    allowRefreshRetry: boolean,
  ): Promise<boolean> {
    if (
      allowRefreshRetry &&
      !endpoint.includes('/auth/refresh') &&
      !endpoint.includes('/auth/login')
    ) {
      try {
        const refreshed = await this.refreshTokens();
        if (refreshed?.accessToken) {
          return true;
        }
      } catch {
        // Fall through to session clear
      }
    }

    this.setToken(null);
    this.setRefreshToken(null);
    byokVaultStore.lockVault();
    localStorage.removeItem('no_user');

    if (this.onUnauthorizedCallback) {
      this.onUnauthorizedCallback();
    }
    window.dispatchEvent(new CustomEvent('auth:unauthorized'));
    return false;
  }

  private async requestBinary(
    endpoint: string,
    defaultFileName: string,
    allowRefreshRetry = true,
  ): Promise<{ blob: Blob; fileName: string }> {
    const headers: Record<string, string> = {
      Accept: 'application/pdf, application/json',
    };

    if (this.token) {
      headers['Authorization'] = `Bearer ${this.token}`;
    }

    const res = await apiFetch(`${API_BASE}${endpoint}`, {
      method: 'GET',
      headers,
      credentials: 'include',
    });

    if (res.status === 401) {
      const refreshed = await this.handleUnauthorizedResponse(endpoint, allowRefreshRetry);
      if (refreshed) {
        return this.requestBinary(endpoint, defaultFileName, false);
      }
      throw new ApiClientError(
        'Authentication credentials missing or expired. Please sign in again.',
        401,
      );
    }

    if (!res.ok) {
      const rawText = await res.text().catch(() => '');
      let errorData: Partial<ApiErrorResponse> | null = null;
      if (rawText) {
        try {
          errorData = JSON.parse(rawText) as Partial<ApiErrorResponse>;
        } catch {
          errorData = null;
        }
      }
      throw new ApiClientError(formatApiErrorMessage(errorData, res.status), res.status);
    }

    const disposition = res.headers.get('content-disposition') ?? '';
    const match = disposition.match(/filename="?([^";\n]+)"?/i);
    const fileName = match?.[1]?.trim() || defaultFileName;
    const blob = await res.blob();
    return { blob, fileName };
  }

  private async requestEnvelope<T>(
    endpoint: string,
    options: RequestInit = {},
    allowRefreshRetry = true,
    allowByokRetry = true,
  ): Promise<ApiSuccessResponse<T>> {
    const headers: Record<string, string> = {
      Accept: 'application/json',
      ...(options.headers as Record<string, string>),
    };

    if (this.token) {
      headers['Authorization'] = `Bearer ${this.token}`;
      const unlockedByok = byokVaultStore.getUnlockedCredentials();
      if (unlockedByok && !headers[BYOK_HEADER_NAME] && !endpoint.startsWith('/auth/')) {
        headers[BYOK_HEADER_NAME] = encodeByokHeader(unlockedByok);
      }
    }

    if (!(options.body instanceof FormData) && !headers['Content-Type']) {
      headers['Content-Type'] = 'application/json';
    }

    const res = await apiFetch(`${API_BASE}${endpoint}`, {
      ...options,
      headers,
      credentials: 'include',
    });

    if (res.status === 204 || res.status === 205) {
      return {
        success: true,
        statusCode: res.status,
        traceId: null,
        timestamp: new Date().toISOString(),
        data: undefined as T,
      };
    }

    const rawText = await res.text().catch(() => '');
    let parsedData: ApiResponse<T> | null = null;
    if (rawText) {
      try {
        parsedData = JSON.parse(rawText) as ApiResponse<T>;
      } catch {
        parsedData = null;
      }
    }

    const data: ApiResponse<T> = parsedData ?? {
      success: false,
      statusCode: res.status,
      traceId: null,
      timestamp: new Date().toISOString(),
      error: 'NetworkError',
      message: rawText ? 'Failed to parse JSON response' : `Request failed with HTTP ${res.status}`,
      data: null,
    };

    if (res.status === 401 && endpoint === '/auth/login')
      throw new ApiClientError(data.message, 401);
    // Handle 401 Unauthorized
    if (res.status === 401) {
      const refreshed = await this.handleUnauthorizedResponse(endpoint, allowRefreshRetry);
      if (refreshed) {
        return this.requestEnvelope<T>(endpoint, options, false, allowByokRetry);
      }

      const errorMsg =
        data.message || 'Authentication credentials missing or expired. Please sign in again.';
      throw new ApiClientError(errorMsg, res.status, 'issues' in data ? data.issues : undefined);
    }

    if (!res.ok || !data.success) {
      const errorData = data.success === false ? (data as ApiErrorResponse) : null;
      if (
        allowByokRetry &&
        (res.status === 428 || errorData?.error === BYOK_ERROR_CODE.KEY_REQUIRED)
      ) {
        const unlocked = await this.promptForByokUnlock();
        if (unlocked) {
          return this.requestEnvelope<T>(endpoint, options, allowRefreshRetry, false);
        }
      }
      throw new ApiClientError(
        formatApiErrorMessage(errorData, res.status),
        res.status,
        errorData?.issues,
        errorData?.error,
      );
    }

    return data;
  }

  private async request<T>(
    endpoint: string,
    options: RequestInit = {},
    allowRefreshRetry = true,
    allowByokRetry = true,
  ): Promise<T> {
    const envelope = await this.requestEnvelope<T>(
      endpoint,
      options,
      allowRefreshRetry,
      allowByokRetry,
    );
    return envelope.data as T;
  }

  async refreshTokens(): Promise<{ accessToken: string; refreshToken?: string; user?: AuthUser }> {
    if (this.refreshPromise) {
      return this.refreshPromise;
    }

    this.refreshPromise = (async () => {
      const res = await apiFetch(`${API_BASE}/auth/refresh`, {
        method: 'POST',
        headers: {
          Accept: 'application/json',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(this.refreshToken ? { refreshToken: this.refreshToken } : {}),
        credentials: 'include',
      });

      const data = await res.json().catch(() => null);
      if (!res.ok || !data?.success || !data?.data?.accessToken) {
        throw new Error(
          (data && typeof data.message === 'string' && data.message) ||
            'Could not refresh access token',
        );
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
    const res = await apiFetch(`${API_BASE}/health`, {
      headers: { Accept: 'application/json' },
      credentials: 'include',
    });
    const data = await res.json().catch(() => null);
    if (!res.ok || !data || data.status !== 'ok') {
      throw new Error(data?.message || `Health check failed with HTTP ${res.status}`);
    }
    return data;
  }

  // Auth Endpoints
  async getAuthStatus(): Promise<AuthStatusResponse> {
    return this.request<AuthStatusResponse>('/auth/status');
  }

  async register(payload: RegisterRequest) {
    const result = await this.request<TokenResponse | VerificationPending>('/auth/register', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
    if ('verificationRequired' in result) return result;
    return this.acceptSession(result);
  }

  async verifyEmail(payload: VerifyEmailRequest) {
    return this.acceptSession(
      await this.request<TokenResponse>('/auth/verify-email', {
        method: 'POST',
        body: JSON.stringify(payload),
      }),
    );
  }

  resendVerification(email: string, binding: string) {
    return this.request<{ message: string }>('/auth/resend-verification', {
      method: 'POST',
      body: JSON.stringify({ email, binding }),
    });
  }

  private acceptSession(result: TokenResponse) {
    this.setToken(result.accessToken);
    this.setRefreshToken(result.refreshToken ?? null);
    return result;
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
      const res = await apiFetch(`${API_BASE}/auth/logout`, {
        method: 'POST',
        headers: {
          Accept: 'application/json',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(tokenForLogout ? { refreshToken: tokenForLogout } : {}),
        credentials: 'include',
      });
      if (!res.ok) {
        const errData = await res.json().catch(() => null);
        throw new Error(
          (errData && typeof errData.message === 'string' && errData.message) ||
            `Failed to terminate server session (HTTP ${res.status})`,
        );
      }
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

  // Location Directory Endpoints
  async getCountries(): Promise<CountryOption[]> {
    return this.request<CountryOption[]>('/locations/countries');
  }

  async searchLocations(query: string, limit = 15): Promise<LocationOption[]> {
    const trimmed = query.trim();
    if (!trimmed) return [];
    const params = new URLSearchParams({
      q: trimmed,
      limit: String(limit),
    });
    return this.request<LocationOption[]>(`/locations/search?${params.toString()}`);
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

  async uploadDocument(
    file: File,
    title: string,
    storageProvider: string = 'local',
    options?: { skipAutoSync?: boolean },
  ): Promise<any> {
    const formData = new FormData();
    formData.append('file', file);
    formData.append('title', title);
    formData.append('storageProvider', storageProvider);
    formData.append('type', 'cv');
    formData.append('isPrimary', 'true');
    if (options?.skipAutoSync) {
      formData.append('skipAutoSync', 'true');
    }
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

  async extractDocument(
    documentId: string,
    options?: { autoApply?: boolean; syncAutofill?: boolean },
  ): Promise<DocumentExtractionResult> {
    const params = new URLSearchParams();
    if (options?.autoApply) params.set('autoApply', 'true');
    if (options?.syncAutofill) params.set('syncAutofill', 'true');
    const qs = params.toString() ? `?${params.toString()}` : '';
    return this.request<DocumentExtractionResult>(
      `/documents/${encodeURIComponent(documentId)}/extract${qs}`,
      {
        method: 'POST',
      },
    );
  }

  async verifyByokKey(credentials: ByokCredentials): Promise<ByokVerifyResponse> {
    return this.request<ByokVerifyResponse>(
      '/ai/verify-key',
      {
        method: 'POST',
        headers: {
          [BYOK_HEADER_NAME]: encodeByokHeader(credentials),
        },
      },
      true,
      false,
    );
  }

  async getOnboardingReadiness(): Promise<OnboardingReadiness> {
    return this.request<OnboardingReadiness>('/profile/readiness');
  }

  async applyExtraction(
    documentId: string,
    payload: ApplyExtractionRequest,
  ): Promise<ApplyExtractionResponse> {
    return this.request<ApplyExtractionResponse>(
      `/documents/${encodeURIComponent(documentId)}/apply-extraction`,
      {
        method: 'POST',
        body: JSON.stringify(payload),
      },
    );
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

  async getJobDetail(jobId: string): Promise<JobDetailResponse> {
    return this.request<JobDetailResponse>(`/search/jobs/${encodeURIComponent(jobId)}/detail`);
  }

  async rerankJob(jobId: string): Promise<JobDetailResponse> {
    return this.request<JobDetailResponse>(`/search/jobs/${encodeURIComponent(jobId)}/rerank`, {
      method: 'POST',
    });
  }

  async generateJobReport(jobId: string): Promise<JobDetailResponse> {
    return this.request<JobDetailResponse>(`/search/jobs/${encodeURIComponent(jobId)}/report`, {
      method: 'POST',
    });
  }

  // Job Search & Ranking Endpoints
  async getRankedJobs(
    options?: RankedJobsFilters & {
      limit?: number;
      offset?: number;
    },
  ): Promise<RankedJobsPage> {
    const params = new URLSearchParams();
    if (options?.minScore !== undefined) params.append('minScore', options.minScore.toString());
    if (options?.workModes && options.workModes.length > 0) {
      params.append('workModes', options.workModes.join(','));
    }
    if (options?.seniority && options.seniority.length > 0) {
      params.append('seniority', options.seniority.join(','));
    }
    if (options?.postedWithin) params.append('postedWithin', options.postedWithin);
    if (options?.confirmedSponsorOnly) params.append('confirmedSponsorOnly', 'true');
    if (options?.limit !== undefined) params.append('limit', options.limit.toString());
    if (options?.offset !== undefined) params.append('offset', options.offset.toString());
    const query = params.toString() ? `?${params.toString()}` : '';
    const envelope = await this.requestEnvelope<RankedJobRecord[]>(`/search/ranked${query}`);
    const items = envelope.data;
    const meta = envelope.meta;
    if (!Array.isArray(items) || typeof meta?.total !== 'number' || !Number.isFinite(meta.total)) {
      throw new Error('Server returned an invalid ranked jobs response without total metadata.');
    }
    const limit = typeof meta.limit === 'number' ? meta.limit : (options?.limit ?? items.length);
    const offset = typeof meta.offset === 'number' ? meta.offset : (options?.offset ?? 0);
    const hasMore =
      typeof meta.hasMore === 'boolean' ? meta.hasMore : offset + items.length < meta.total;
    return {
      items,
      total: meta.total,
      limit,
      offset,
      hasMore,
    };
  }

  async getRankedJobFacets(): Promise<RankedJobsFacets> {
    return this.request<RankedJobsFacets>('/search/ranked/facets');
  }

  async triggerSearchRun(preferencesId?: string): Promise<SearchRunSummary> {
    return this.request<SearchRunSummary>('/search/run', {
      method: 'POST',
      body: JSON.stringify(preferencesId ? { preferencesId } : {}),
    });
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
    return this.request<JobApplicationRecord>(`/jobs/applications/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    });
  }

  async removeBookmark(id: string) {
    return this.request<{ success: boolean }>(
      `/jobs/applications/${encodeURIComponent(id)}/bookmark`,
      { method: 'DELETE' },
    );
  }

  async deleteApplication(id: string): Promise<{ success: boolean }> {
    return this.request<{ success: boolean }>(`/jobs/applications/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    });
  }

  // Role Translation, Multi-Note, Pitch, Cover Letter & Tailored Resume Endpoints
  async translateJob(jobId: string, targetLang: 'en' = 'en'): Promise<JobTranslationResponse> {
    return this.request<JobTranslationResponse>(`/jobs/${encodeURIComponent(jobId)}/translate`, {
      method: 'POST',
      body: JSON.stringify({ targetLang }),
    });
  }

  async listJobNotes(jobId: string): Promise<JobNoteRecord[]> {
    return this.request<JobNoteRecord[]>(`/jobs/${encodeURIComponent(jobId)}/notes`);
  }

  async createJobNote(jobId: string, payload: CreateJobNoteDto): Promise<JobNoteRecord> {
    return this.request<JobNoteRecord>(`/jobs/${encodeURIComponent(jobId)}/notes`, {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  }

  async updateJobNote(
    jobId: string,
    noteId: string,
    payload: UpdateJobNoteDto,
  ): Promise<JobNoteRecord> {
    return this.request<JobNoteRecord>(
      `/jobs/${encodeURIComponent(jobId)}/notes/${encodeURIComponent(noteId)}`,
      {
        method: 'PATCH',
        body: JSON.stringify(payload),
      },
    );
  }

  async deleteJobNote(jobId: string, noteId: string): Promise<{ success: boolean }> {
    return this.request<{ success: boolean }>(
      `/jobs/${encodeURIComponent(jobId)}/notes/${encodeURIComponent(noteId)}`,
      {
        method: 'DELETE',
      },
    );
  }

  async tailorPitch(jobId: string): Promise<TailoredPitchResponse> {
    return this.request<TailoredPitchResponse>(`/jobs/${encodeURIComponent(jobId)}/tailor-pitch`, {
      method: 'POST',
    });
  }

  async generateCoverLetter(
    jobId: string,
    options?: { regenerate?: boolean },
  ): Promise<TailoredCoverLetterResponse> {
    return this.request<TailoredCoverLetterResponse>(
      `/jobs/${encodeURIComponent(jobId)}/cover-letter`,
      {
        method: 'POST',
        body: JSON.stringify({ regenerate: Boolean(options?.regenerate) }),
      },
    );
  }

  async downloadCoverLetterPdf(jobId: string): Promise<{ blob: Blob; fileName: string }> {
    return this.requestBinary(
      `/jobs/${encodeURIComponent(jobId)}/cover-letter/pdf`,
      'cover-letter.pdf',
    );
  }

  async generateTailoredResume(
    jobId: string,
    options?: { regenerate?: boolean },
  ): Promise<TailoredResumeResponse> {
    return this.request<TailoredResumeResponse>(
      `/jobs/${encodeURIComponent(jobId)}/tailored-resume`,
      {
        method: 'POST',
        body: JSON.stringify({ regenerate: Boolean(options?.regenerate) }),
      },
    );
  }

  async downloadTailoredResumePdf(jobId: string): Promise<{ blob: Blob; fileName: string }> {
    return this.requestBinary(
      `/jobs/${encodeURIComponent(jobId)}/tailored-resume/pdf`,
      'tailored-resume.pdf',
    );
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
    await this.request<void>(`/autofill/education/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    });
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
    await this.request<void>(`/autofill/certifications/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    });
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
    await this.request<void>(`/autofill/languages/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    });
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
  async setOutreachOpenAiConsent(allowed: boolean): Promise<{ allowed: boolean }> {
    return this.request<{ allowed: boolean }>('/outreach/openai-consent', {
      method: 'PATCH',
      body: JSON.stringify({ allowed }),
    });
  }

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
