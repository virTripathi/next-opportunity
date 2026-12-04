// Service worker for Next-Opportunity Browser Companion (Manifest V3)
import {
  BindOutreachTargetRequest,
  ExtensionJobDetectionResult,
  ExtensionIngestResponse,
  ExtensionProfileDetectionResult,
  ExtractedJobData,
  ExtractedProfileData,
  OutreachTargetRecord,
  ResolveProfileResponse,
  UpdateOutreachTargetRequest,
} from '@next-opportunity/shared-types';

import { DEFAULT_API_URL, DEFAULT_EXTENSION_KEY } from '../utils/config';

export type TabPipelineStatus =
  'idle' | 'detecting' | 'detected' | 'not_job' | 'ranking' | 'completed' | 'error';

export interface TabSessionState {
  tabId: number;
  url?: string;
  status: TabPipelineStatus;
  detection: ExtensionJobDetectionResult | null;
  profileDetection?: ExtensionProfileDetectionResult | null;
  outreachResolve?: ResolveProfileResponse | null;
  outreachError?: string | null;
  saveResult: ExtensionIngestResponse | null;
  isFromDb?: boolean;
  error: string | null;
  updatedAt: number;
  quotaExceeded?: boolean;
  quotaResetAt?: string | null;
}

async function getExtensionHeaders(
  extraHeaders: Record<string, string> = {},
): Promise<Record<string, string>> {
  let stored: { accessToken?: string; extensionApiKey?: string } = {};
  if (typeof chrome !== 'undefined' && chrome.storage && chrome.storage.local) {
    stored = await chrome.storage.local.get(['accessToken', 'extensionApiKey']);
  }
  const extensionKey = (stored.extensionApiKey || DEFAULT_EXTENSION_KEY || '').trim();
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...(extensionKey ? { 'x-extension-key': extensionKey } : {}),
    ...extraHeaders,
  };
  if (stored.accessToken && !headers['Authorization']) {
    headers['Authorization'] = `Bearer ${stored.accessToken.trim()}`;
  }
  return headers;
}

function getSessionStorage() {
  if (typeof chrome !== 'undefined' && chrome.storage) {
    return chrome.storage.session || chrome.storage.local;
  }
  return null;
}

export async function getTabState(tabId: number): Promise<TabSessionState | null> {
  const storage = getSessionStorage();
  if (!storage) return null;
  const key = `tab_state_${tabId}`;
  return new Promise((resolve) => {
    storage.get([key], (res) => {
      resolve(res?.[key] || null);
    });
  });
}

export async function setTabState(tabId: number, state: Partial<TabSessionState>): Promise<void> {
  const storage = getSessionStorage();
  if (!storage) return;
  const key = `tab_state_${tabId}`;
  const existing = (await getTabState(tabId)) || {
    tabId,
    status: 'idle',
    detection: null,
    saveResult: null,
    error: null,
    updatedAt: Date.now(),
  };

  const updated: TabSessionState = {
    ...existing,
    ...state,
    tabId,
    updatedAt: Date.now(),
  };

  return new Promise((resolve) => {
    storage.set({ [key]: updated }, () => resolve());
  });
}

export async function clearTabState(tabId: number): Promise<void> {
  const storage = getSessionStorage();
  if (!storage) return;
  const key = `tab_state_${tabId}`;
  return new Promise((resolve) => {
    storage.remove([key], () => resolve());
  });
}

if (typeof chrome !== 'undefined' && chrome.sidePanel && chrome.sidePanel.setPanelBehavior) {
  chrome.sidePanel
    .setPanelBehavior({ openPanelOnActionClick: true })
    .catch((err) => console.warn('Side panel setPanelBehavior not supported or failed:', err));
}

if (typeof chrome !== 'undefined' && chrome.runtime && chrome.runtime.onInstalled) {
  chrome.runtime.onInstalled.addListener(async () => {
    const current = await chrome.storage.local.get(['apiUrl', 'extensionApiKey']);
    if (!current.apiUrl) {
      await chrome.storage.local.set({ apiUrl: DEFAULT_API_URL });
    }
    if (!current.extensionApiKey && DEFAULT_EXTENSION_KEY) {
      await chrome.storage.local.set({ extensionApiKey: DEFAULT_EXTENSION_KEY });
    }
  });
}

if (typeof chrome !== 'undefined' && chrome.tabs && chrome.tabs.onRemoved) {
  chrome.tabs.onRemoved.addListener((tabId) => {
    clearTabState(tabId);
  });
}

async function refreshTokens(
  apiUrl: string,
  currRefreshToken: string,
): Promise<{ accessToken: string; refreshToken?: string } | null> {
  try {
    const res = await fetch(`${apiUrl.replace(/\/$/, '')}/auth/refresh`, {
      method: 'POST',
      headers: await getExtensionHeaders(),
      body: JSON.stringify({ refreshToken: currRefreshToken }),
    });

    if (!res.ok) return null;

    const data = await res.json();
    const payload = data.data || data;
    if (payload.accessToken) {
      await chrome.storage.local.set({
        accessToken: payload.accessToken,
        ...(payload.refreshToken ? { refreshToken: payload.refreshToken } : {}),
      });
      return payload;
    }
    return null;
  } catch {
    return null;
  }
}

async function authorizedExtensionFetch<T>(path: string, init: RequestInit = {}): Promise<T> {
  const stored = await chrome.storage.local.get(['apiUrl', 'accessToken', 'refreshToken']);
  const apiUrl = (stored.apiUrl || DEFAULT_API_URL).replace(/\/$/, '');
  let accessToken = stored.accessToken as string | undefined;
  const refreshToken = stored.refreshToken as string | undefined;

  const doFetch = async (token?: string) =>
    fetch(`${apiUrl}${path}`, {
      ...init,
      headers: await getExtensionHeaders(token ? { Authorization: `Bearer ${token.trim()}` } : {}),
    });

  let res = await doFetch(accessToken);

  if (res.status === 401 && refreshToken) {
    const refreshed = await refreshTokens(apiUrl, refreshToken);
    if (refreshed?.accessToken) {
      accessToken = refreshed.accessToken;
      res = await doFetch(accessToken);
    } else {
      throw new Error('Your session has expired. Please sign in again.');
    }
  }

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const errorMsg = data?.message || data?.error || `Server returned HTTP ${res.status}`;
    throw new Error(typeof errorMsg === 'string' ? errorMsg : JSON.stringify(errorMsg));
  }

  return (data.data ?? data) as T;
}

async function handleIngestAndRank(
  tabId: number,
  job: ExtractedJobData,
  forceRerank?: boolean,
): Promise<ExtensionIngestResponse> {
  await setTabState(tabId, { status: 'ranking', error: null });

  const stored = await chrome.storage.local.get(['apiUrl', 'accessToken', 'refreshToken']);
  const apiUrl = (stored.apiUrl || DEFAULT_API_URL).replace(/\/$/, '');
  let accessToken = stored.accessToken;
  const refreshToken = stored.refreshToken;

  if (!accessToken) {
    const err = 'Authentication required. Please sign in to rank jobs.';
    await setTabState(tabId, { status: 'error', error: err });
    throw new Error(err);
  }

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

  let res = await fetch(`${apiUrl}/jobs/user-ingest`, {
    method: 'POST',
    headers: await getExtensionHeaders({
      Authorization: `Bearer ${accessToken.trim()}`,
    }),
    body: JSON.stringify(payload),
  });

  if (res.status === 401 && refreshToken) {
    const refreshed = await refreshTokens(apiUrl, refreshToken);
    if (refreshed?.accessToken) {
      accessToken = refreshed.accessToken;
      res = await fetch(`${apiUrl}/jobs/user-ingest`, {
        method: 'POST',
        headers: await getExtensionHeaders({
          Authorization: `Bearer ${accessToken.trim()}`,
        }),
        body: JSON.stringify(payload),
      });
    } else {
      const err = 'Your session has expired. Please sign in again.';
      await setTabState(tabId, { status: 'error', error: err });
      throw new Error(err);
    }
  }

  const data = await res.json();
  if (!res.ok) {
    const errorMsg = data?.message || data?.error || `Server returned HTTP ${res.status}`;
    const formattedError = typeof errorMsg === 'string' ? errorMsg : JSON.stringify(errorMsg);
    await setTabState(tabId, { status: 'error', error: formattedError });
    throw new Error(formattedError);
  }

  const ingestResponse: ExtensionIngestResponse = data.data || data;
  if (ingestResponse.rankingError) {
    const isQuota =
      Boolean(ingestResponse.quotaExceeded) ||
      /quota exceeded|RESOURCE_EXHAUSTED|exceeded your current quota/i.test(
        ingestResponse.rankingError,
      );
    const quotaResetAt = ingestResponse.quotaResetAt || null;

    if (isQuota && typeof chrome !== 'undefined' && chrome.storage?.local) {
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
      isFromDb: data?.message?.includes('already ranked') || false,
      error: null,
      quotaExceeded: false,
      quotaResetAt: null,
    });
  }

  return ingestResponse;
}

async function handleCheckStatus(
  tabId: number,
  job: ExtractedJobData,
): Promise<{ exists: boolean; saveResult?: ExtensionIngestResponse | null }> {
  const stored = await chrome.storage.local.get(['apiUrl', 'accessToken', 'refreshToken']);
  const apiUrl = (stored.apiUrl || DEFAULT_API_URL).replace(/\/$/, '');
  let accessToken = stored.accessToken;
  const refreshToken = stored.refreshToken;

  if (!accessToken) {
    return { exists: false };
  }

  const params = new URLSearchParams();
  if (job.canonicalUrl) params.set('url', job.canonicalUrl);
  if (job.sourceJobId) params.set('sourceJobId', job.sourceJobId);
  if (job.company) params.set('company', job.company);
  if (job.title) params.set('title', job.title);

  let res = await fetch(`${apiUrl}/jobs/lookup?${params.toString()}`, {
    headers: await getExtensionHeaders({
      Authorization: `Bearer ${accessToken.trim()}`,
    }),
  });

  if (res.status === 401 && refreshToken) {
    const refreshed = await refreshTokens(apiUrl, refreshToken);
    if (refreshed?.accessToken) {
      accessToken = refreshed.accessToken;
      res = await fetch(`${apiUrl}/jobs/lookup?${params.toString()}`, {
        headers: await getExtensionHeaders({
          Authorization: `Bearer ${accessToken.trim()}`,
        }),
      });
    }
  }

  if (!res.ok) {
    await setTabState(tabId, {
      status: 'detected',
      saveResult: null,
      isFromDb: false,
      error: null,
    });
    return { exists: false };
  }

  const data = await res.json();
  const payload = data.data || data;

  const quotaResetAt = payload?.rankingPausedUntil || null;
  const isQuota = Boolean(quotaResetAt && new Date(quotaResetAt).getTime() > Date.now());
  if (isQuota && typeof chrome !== 'undefined' && chrome.storage?.local) {
    await chrome.storage.local.set({ rankingQuotaResetAt: quotaResetAt });
  }

  if (payload.exists && payload.latestScore) {
    const isFallbackScore =
      payload.latestScore.rankingVersion?.includes('fallback') ||
      payload.latestScore.explanation?.startsWith('[Fallback:');

    if (!isFallbackScore) {
      const saveResult: ExtensionIngestResponse = {
        success: true,
        job: payload.job,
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

async function handleResolveProfile(
  tabId: number,
  profile: ExtractedProfileData,
): Promise<ResolveProfileResponse | null> {
  try {
    const params = new URLSearchParams({
      profileUrl: profile.profileUrl,
      platform: profile.platform,
    });
    if (profile.fullName) params.set('fullName', profile.fullName);
    if (profile.headline) params.set('headline', profile.headline);
    if (profile.company) params.set('company', profile.company);
    if (profile.connectionDegree) params.set('connectionDegree', profile.connectionDegree);
    if (profile.hasConnectButton !== undefined) {
      params.set('hasConnectButton', String(profile.hasConnectButton));
    }
    if (profile.hasMessageButton !== undefined) {
      params.set('hasMessageButton', String(profile.hasMessageButton));
    }

    const resolved = await authorizedExtensionFetch<ResolveProfileResponse>(
      `/outreach/resolve?${params.toString()}`,
    );
    await setTabState(tabId, {
      outreachResolve: resolved,
      outreachError: null,
    });
    return resolved;
  } catch (err: any) {
    await setTabState(tabId, {
      outreachError: err.message || 'Failed to resolve outreach context',
    });
    return null;
  }
}

async function handleBindTarget(
  tabId: number,
  body: BindOutreachTargetRequest,
): Promise<OutreachTargetRecord> {
  const target = await authorizedExtensionFetch<OutreachTargetRecord>('/outreach/targets/bind', {
    method: 'POST',
    body: JSON.stringify(body),
  });

  const existingState = await getTabState(tabId);
  if (existingState?.profileDetection?.profile) {
    await handleResolveProfile(tabId, existingState.profileDetection.profile);
  }
  return target;
}

async function handleUpdateTarget(
  tabId: number,
  targetId: string,
  body: UpdateOutreachTargetRequest,
): Promise<OutreachTargetRecord> {
  const target = await authorizedExtensionFetch<OutreachTargetRecord>(
    `/outreach/targets/${encodeURIComponent(targetId)}`,
    {
      method: 'PATCH',
      body: JSON.stringify(body),
    },
  );

  const existingState = await getTabState(tabId);
  if (existingState?.profileDetection?.profile) {
    await handleResolveProfile(tabId, existingState.profileDetection.profile);
  }
  return target;
}

async function handleObservedSend(
  tabId: number,
  kind: 'connect_sent' | 'referral_sent',
  profile: ExtractedProfileData,
): Promise<OutreachTargetRecord> {
  const existingState = await getTabState(tabId);
  const resolved = existingState?.outreachResolve;

  const jobApplicationId =
    resolved?.target?.jobApplicationId ??
    (resolved?.matchedApplications?.length === 1
      ? resolved.matchedApplications[0].jobApplicationId
      : undefined);

  return handleBindTarget(tabId, {
    profileUrl: profile.profileUrl,
    platform: profile.platform,
    fullName: profile.fullName,
    headline: profile.headline,
    company: profile.company,
    externalHandle: profile.externalHandle,
    jobApplicationId,
    status: kind === 'connect_sent' ? 'CONNECT_SENT' : 'REFERRAL_SENT',
    connectionDegree: profile.connectionDegree,
  });
}

async function handleReportMissedJob(payload: {
  url: string;
  title?: string;
  message?: string;
  domSnapshot?: string | Record<string, unknown>;
  metadata?: Record<string, unknown>;
}): Promise<{ success: boolean; message: string }> {
  return authorizedExtensionFetch('/jobs/missed-job', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

async function handleSubmitFeedback(payload: {
  jobId: string;
  feedback: string;
  pageMarkdown: string;
  domSnapshot?: any;
}): Promise<{ success: boolean; message: string }> {
  return authorizedExtensionFetch('/jobs/feedback', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

async function handleGetFeedbackConfig(): Promise<{ enabled: boolean }> {
  try {
    const stored = await chrome.storage.local.get(['apiUrl']);
    const apiUrl = (stored.apiUrl || DEFAULT_API_URL).replace(/\/$/, '');
    const res = await fetch(`${apiUrl}/jobs/feedback-config`);
    if (res.ok) {
      const data = await res.json();
      return { enabled: Boolean(data?.data?.enabled ?? data?.enabled) };
    }
    return { enabled: false };
  } catch {
    return { enabled: false };
  }
}

if (typeof chrome !== 'undefined' && chrome.runtime && chrome.runtime.onMessage) {
  chrome.runtime.onMessage.addListener((request, _sender, sendResponse) => {
    if (request.type === 'PING') {
      sendResponse({ status: 'PONG' });
      return true;
    }

    if (request.type === 'GET_TAB_STATE') {
      getTabState(request.tabId).then((state) => {
        sendResponse({ success: true, data: state });
      });
      return true;
    }

    if (request.type === 'SET_TAB_DETECTION') {
      getTabState(request.tabId)
        .then(async (existing) => {
          const incomingJob = request.detection?.job;
          const isSameJob =
            Boolean(existing?.detection?.job?.canonicalUrl) &&
            existing?.detection?.job?.canonicalUrl === incomingJob?.canonicalUrl;
          const isSameSourceId =
            Boolean(existing?.detection?.job?.sourceJobId) &&
            existing?.detection?.job?.sourceJobId === incomingJob?.sourceJobId;
          const keepSaveResult = isSameJob || isSameSourceId;

          const profileDetection = request.profileDetection as
            ExtensionProfileDetectionResult | undefined;

          await setTabState(request.tabId, {
            url: request.url,
            detection: request.detection,
            ...(profileDetection !== undefined ? { profileDetection } : {}),
            ...(!profileDetection?.isProfilePage
              ? { outreachResolve: null, outreachError: null }
              : {}),
            status: request.detection?.isJobPage
              ? keepSaveResult && existing?.saveResult
                ? 'completed'
                : 'detected'
              : 'not_job',
            saveResult: keepSaveResult ? existing?.saveResult || null : null,
            isFromDb: keepSaveResult ? existing?.isFromDb || false : false,
            error: null,
          });

          if (profileDetection?.isProfilePage && profileDetection.profile) {
            await handleResolveProfile(request.tabId, profileDetection.profile);
          }
        })
        .then(() => {
          sendResponse({ success: true });
        });
      return true;
    }

    if (request.type === 'JOB_PAGE_UPDATED') {
      const tabId = _sender.tab?.id;
      if (tabId) {
        const detection: ExtensionJobDetectionResult = request.data;
        const job = detection?.job;
        const isJob = Boolean(detection?.isJobPage && job);

        getTabState(tabId).then(async (existing) => {
          const isSameJob =
            Boolean(existing?.detection?.job?.canonicalUrl) &&
            existing?.detection?.job?.canonicalUrl === job?.canonicalUrl;
          const isSameSourceId =
            Boolean(existing?.detection?.job?.sourceJobId) &&
            existing?.detection?.job?.sourceJobId === job?.sourceJobId;
          const keepSaveResult = isSameJob || isSameSourceId;

          await setTabState(tabId, {
            url: request.url || _sender.tab?.url,
            detection,
            status: isJob
              ? keepSaveResult && existing?.saveResult
                ? 'completed'
                : 'detected'
              : 'not_job',
            saveResult: keepSaveResult ? existing?.saveResult || null : null,
            isFromDb: keepSaveResult ? existing?.isFromDb || false : false,
            error: null,
          });

          if (isJob && job && !keepSaveResult) {
            await handleCheckStatus(tabId, job);
          }
        });
      }
      sendResponse({ success: true });
      return true;
    }

    if (request.type === 'PROFILE_PAGE_UPDATED') {
      const tabId = _sender.tab?.id;
      if (tabId) {
        const profileDetection = request.data as ExtensionProfileDetectionResult;
        setTabState(tabId, {
          url: request.url || _sender.tab?.url,
          profileDetection,
          ...(!profileDetection?.isProfilePage
            ? { outreachResolve: null, outreachError: null }
            : {}),
        }).then(async () => {
          if (profileDetection?.isProfilePage && profileDetection.profile) {
            await handleResolveProfile(tabId, profileDetection.profile);
          }
        });
      }
      sendResponse({ success: true });
      return true;
    }

    if (request.type === 'RESOLVE_OUTREACH_PROFILE') {
      handleResolveProfile(request.tabId, request.profile)
        .then((res) => sendResponse({ success: true, data: res }))
        .catch((err) => sendResponse({ success: false, error: err.message }));
      return true;
    }

    if (request.type === 'BIND_OUTREACH_TARGET') {
      handleBindTarget(request.tabId, request.payload)
        .then((res) => sendResponse({ success: true, data: res }))
        .catch((err) => sendResponse({ success: false, error: err.message }));
      return true;
    }

    if (request.type === 'UPDATE_OUTREACH_TARGET') {
      handleUpdateTarget(request.tabId, request.targetId, request.payload)
        .then((res) => sendResponse({ success: true, data: res }))
        .catch((err) => sendResponse({ success: false, error: err.message }));
      return true;
    }

    if (request.type === 'OUTREACH_SEND_OBSERVED') {
      const tabId = _sender.tab?.id || request.tabId;
      if (tabId && request.profile) {
        handleObservedSend(tabId, request.kind, request.profile)
          .then((res) => sendResponse({ success: true, data: res }))
          .catch((err) => sendResponse({ success: false, error: err.message }));
      } else {
        sendResponse({ success: false, error: 'Missing tab or profile context' });
      }
      return true;
    }

    if (request.type === 'CHECK_JOB_STATUS') {
      handleCheckStatus(request.tabId, request.job)
        .then((res) => sendResponse({ success: true, data: res }))
        .catch((err) => sendResponse({ success: false, error: err.message }));
      return true;
    }

    if (request.type === 'START_INGEST_AND_RANK') {
      handleIngestAndRank(request.tabId, request.job, request.forceRerank)
        .then((res) => sendResponse({ success: true, data: res }))
        .catch((err) => sendResponse({ success: false, error: err.message }));
      return true;
    }

    if (request.type === 'REPORT_MISSED_JOB') {
      handleReportMissedJob(request.payload)
        .then((res) => sendResponse({ success: true, data: res }))
        .catch((err) => sendResponse({ success: false, error: err.message }));
      return true;
    }

    if (request.type === 'SUBMIT_JOB_FEEDBACK') {
      handleSubmitFeedback(request.payload)
        .then((res) => sendResponse({ success: true, data: res }))
        .catch((err) => sendResponse({ success: false, error: err.message }));
      return true;
    }

    if (request.type === 'GET_FEEDBACK_CONFIG') {
      handleGetFeedbackConfig()
        .then((res) => sendResponse({ success: true, data: res }))
        .catch(() => sendResponse({ success: true, data: { enabled: false } }));
      return true;
    }

    return true;
  });
}
