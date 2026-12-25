import {
  BYOK_ERROR_CODE,
  type ExtensionIngestResponse,
  type ExtractedJobData,
} from '@runglane/shared-types';
import { getApiBaseUrl } from '../utils/config';
import {
  authorizedExtensionFetch,
  ExtensionApiError,
  fetchWithTimeout,
  hasStoredAuthToken,
} from './auth-session.service';
import { setTabState } from './tab-state.store';

export async function handleIngestAndRank(
  tabId: number,
  job: ExtractedJobData,
  forceRerank?: boolean,
): Promise<ExtensionIngestResponse> {
  await setTabState(tabId, { status: 'ranking', error: null });

  const payload = {
    sourceJobId: job.sourceJobId || null,
    canonicalUrl: job.canonicalUrl,
    applyUrl: job.applyUrl || null,
    title: job.title,
    company: job.company,
    description: job.description || null,
    location: job.location || null,
    workMode: job.workMode || null,
    employmentType: job.employmentType || null,
    seniority: job.seniority || null,
    rawSalary: job.rawSalary || null,
    postedAt: job.postedAt || null,
    forceRerank: Boolean(forceRerank),
  };

  let ingestResponse: ExtensionIngestResponse;
  try {
    ingestResponse = await authorizedExtensionFetch<ExtensionIngestResponse>(
      '/jobs/user-ingest',
      {
        method: 'POST',
        body: JSON.stringify(payload),
      },
      { requireAuth: true },
    );
  } catch (err) {
    const errMsg = err instanceof Error ? err.message : String(err || 'Failed to reach API');
    const isByokRequired =
      err instanceof ExtensionApiError &&
      (err.statusCode === 428 || err.errorCode === BYOK_ERROR_CODE.KEY_REQUIRED);
    await setTabState(tabId, { status: 'error', error: errMsg, byokRequired: isByokRequired });
    throw err instanceof Error ? err : new Error(errMsg);
  }

  if (ingestResponse.rankingError) {
    const isQuota =
      Boolean(ingestResponse.quotaExceeded) ||
      /quota exceeded|RESOURCE_EXHAUSTED|exceeded your current quota/i.test(
        ingestResponse.rankingError,
      );
    const quotaResetAt = ingestResponse.quotaResetAt || null;

    if (isQuota && typeof chrome !== 'undefined' && chrome.storage?.local?.set) {
      await chrome.storage.local.set({
        rankingQuotaResetAt: quotaResetAt || new Date(Date.now() + 86400000).toISOString(),
      });
    }

    await setTabState(tabId, {
      status: 'error',
      saveResult: ingestResponse,
      isFromDb: false,
      error: ingestResponse.rankingError,
      quotaExceeded: isQuota,
      quotaResetAt,
    });
  } else {
    await setTabState(tabId, {
      status: 'completed',
      saveResult: ingestResponse,
      isFromDb: ingestResponse.message?.includes('already ranked') || false,
      error: null,
      quotaExceeded: false,
      quotaResetAt: null,
    });
  }

  return ingestResponse;
}

export async function handleCheckStatus(
  tabId: number,
  job: ExtractedJobData,
): Promise<{ exists: boolean; saveResult?: ExtensionIngestResponse | null }> {
  if (!(await hasStoredAuthToken())) {
    return { exists: false };
  }

  const params = new URLSearchParams();
  if (job.canonicalUrl) params.set('url', job.canonicalUrl);
  if (job.sourceJobId) params.set('sourceJobId', job.sourceJobId);
  if (job.company) params.set('company', job.company);
  if (job.title) params.set('title', job.title);

  const payload = await authorizedExtensionFetch<{
    exists: boolean;
    job: Omit<ExtensionIngestResponse['job'], 'isNew'> | null;
    latestScore: ExtensionIngestResponse['ranking'] | null;
    rankingPausedUntil?: string | null;
  }>(`/jobs/lookup?${params.toString()}`, {}, { requireAuth: true });
  if (typeof payload?.exists !== 'boolean' || (payload.exists && !payload.job)) {
    throw new Error('Invalid job lookup response');
  }

  const quotaResetAt = payload?.rankingPausedUntil || null;
  const isQuota = Boolean(quotaResetAt && new Date(quotaResetAt).getTime() > Date.now());
  if (isQuota && typeof chrome !== 'undefined' && chrome.storage?.local?.set) {
    await chrome.storage.local.set({ rankingQuotaResetAt: quotaResetAt });
  }

  if (payload.exists && payload.job && payload.latestScore) {
    const isFallbackScore =
      payload.latestScore.rankingVersion?.includes('fallback') ||
      payload.latestScore.explanation?.startsWith('[Fallback:');

    if (!isFallbackScore) {
      const saveResult: ExtensionIngestResponse = {
        success: true,
        job: { ...payload.job, isNew: false },
        ranking: payload.latestScore,
        message: 'Job retrieved from database (already ranked)',
        quotaExceeded: isQuota,
        quotaResetAt,
      };

      await setTabState(tabId, {
        status: 'completed',
        saveResult,
        isFromDb: true,
        error: null,
        quotaExceeded: isQuota,
        quotaResetAt,
      });

      return { exists: true, saveResult };
    }
  }

  await setTabState(tabId, {
    status: 'detected',
    saveResult: null,
    isFromDb: false,
    error: null,
    quotaExceeded: isQuota,
    quotaResetAt,
  });
  return { exists: false };
}

export async function handleReportMissedJob(payload: {
  url: string;
  title?: string;
  message?: string;
  domSnapshot?: string | Record<string, unknown>;
  metadata?: Record<string, unknown>;
}): Promise<{ success: boolean; message: string }> {
  return authorizedExtensionFetch(
    '/jobs/missed-job',
    {
      method: 'POST',
      body: JSON.stringify(payload),
    },
    { requireAuth: true },
  );
}

export async function handleSubmitFeedback(payload: {
  jobId: string;
  feedback: string;
  pageMarkdown: string;
  domSnapshot?: any;
}): Promise<{ success: boolean; message: string }> {
  return authorizedExtensionFetch(
    '/jobs/feedback',
    {
      method: 'POST',
      body: JSON.stringify(payload),
    },
    { requireAuth: true },
  );
}

export async function handleGetFeedbackConfig(): Promise<{ enabled: boolean }> {
  const res = await fetchWithTimeout(
    `${getApiBaseUrl()}/jobs/feedback-config`,
    { credentials: 'omit' },
    10000,
  );
  const body = await res.text();
  if (!res.ok) {
    throw new Error(`Feedback configuration failed (HTTP ${res.status}): ${body}`);
  }
  const data = JSON.parse(body);
  const enabled = data?.data?.enabled ?? data?.enabled;
  if (typeof enabled !== 'boolean') throw new Error('Invalid feedback configuration response');
  return { enabled };
}
