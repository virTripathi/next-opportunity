// Service worker for Next-Opportunity Browser Companion (Manifest V3)
import {
  AiSuggestRequest,
  AiSuggestResponse,
  AutofillProfileBundle,
  AutofillProposalItem,
  AutofillSuggestionOrigin,
  BatchSaveApplicationAnswersInput,
  BindOutreachTargetRequest,
  ExtensionJobDetectionResult,
  ExtensionIngestResponse,
  ExtensionProfileDetectionResult,
  ExtractedJobData,
  ExtractedProfileData,
  FillExecutionReport,
  FillFieldInstruction,
  JobContextBreadcrumb,
  JobFormGateResult,
  OutreachTargetRecord,
  PendingSubmitSavePayload,
  ResolveProfileResponse,
  UpdateOutreachTargetRequest,
} from '@next-opportunity/shared-types';

import { DEFAULT_API_URL, DEFAULT_EXTENSION_KEY } from '../utils/config';

export type TabPipelineStatus =
  'idle' | 'detecting' | 'detected' | 'not_job' | 'ranking' | 'completed' | 'error';

export interface TabAutofillState {
  gate: JobFormGateResult | null;
  proposals: AutofillProposalItem[];
  lastReport: FillExecutionReport | null;
  canUndo: boolean;
  scannedAt?: number;
  lastAiMeta?: { provider: string; model: string } | null;
  pendingSaveAnswers?: PendingSubmitSavePayload | null;
}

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
  autofill?: TabAutofillState;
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

const tabStateWriteLocks = new Map<number, Promise<void>>();

export async function setTabState(tabId: number, state: Partial<TabSessionState>): Promise<void> {
  const storage = getSessionStorage();
  if (!storage) return;

  const previous = tabStateWriteLocks.get(tabId) ?? Promise.resolve();
  const nextWrite = previous
    .catch(() => undefined)
    .then(async () => {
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

      await new Promise<void>((resolve) => {
        storage.set({ [key]: updated }, () => resolve());
      });
    });

  tabStateWriteLocks.set(tabId, nextWrite);
  return nextWrite;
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
    const storage = getSessionStorage();
    storage?.remove([`form_frames_${tabId}`, `job_breadcrumb_${tabId}`]);
  });
}

const BREADCRUMB_TTL_MS = 60 * 60 * 1000;
const CROSS_TAB_BREADCRUMB_TTL_MS = 5 * 60 * 1000;

async function saveJobBreadcrumb(tabId: number, job: ExtractedJobData): Promise<void> {
  const storage = getSessionStorage();
  if (!storage) return;
  const breadcrumb: JobContextBreadcrumb = {
    title: job.title,
    company: job.company,
    canonicalUrl: job.canonicalUrl,
    applyUrl: job.applyUrl ?? null,
    description: job.description ?? null,
    capturedAt: Date.now(),
  };
  await new Promise<void>((resolve) => {
    storage.set(
      {
        [`job_breadcrumb_${tabId}`]: breadcrumb,
        latest_job_breadcrumb: breadcrumb,
      },
      () => resolve(),
    );
  });
}

async function hasActiveJobBreadcrumb(tabId: number): Promise<boolean> {
  const storage = getSessionStorage();
  if (!storage) return false;
  return new Promise((resolve) => {
    storage.get([`job_breadcrumb_${tabId}`, 'latest_job_breadcrumb'], (res) => {
      const tabCandidate: JobContextBreadcrumb | undefined = res?.[`job_breadcrumb_${tabId}`];
      if (tabCandidate) {
        resolve(Date.now() - tabCandidate.capturedAt <= BREADCRUMB_TTL_MS);
        return;
      }
      const globalCandidate: JobContextBreadcrumb | undefined = res?.latest_job_breadcrumb;
      if (globalCandidate) {
        resolve(Date.now() - globalCandidate.capturedAt <= CROSS_TAB_BREADCRUMB_TTL_MS);
        return;
      }
      resolve(false);
    });
  });
}

async function registerFormFrame(tabId: number, frameId: number): Promise<void> {
  const storage = getSessionStorage();
  if (!storage) return;
  const key = `form_frames_${tabId}`;
  const existing = await new Promise<number[]>((resolve) => {
    storage.get([key], (res) => resolve(Array.isArray(res?.[key]) ? res[key] : [0]));
  });
  if (!existing.includes(frameId)) {
    const next = [...existing, frameId];
    await new Promise<void>((resolve) => storage.set({ [key]: next }, () => resolve()));
  }
}

async function discoverTabFrameIds(tabId: number): Promise<number[]> {
  const frameIds = new Set<number>([0]);
  const storage = getSessionStorage();
  if (storage) {
    const storedFrames = await new Promise<number[]>((resolve) => {
      storage.get([`form_frames_${tabId}`], (res) =>
        resolve(Array.isArray(res?.[`form_frames_${tabId}`]) ? res[`form_frames_${tabId}`] : []),
      );
    });
    for (const id of storedFrames) frameIds.add(id);
  }

  if (chrome.scripting?.executeScript) {
    try {
      const results = await chrome.scripting.executeScript({
        target: { tabId, allFrames: true },
        func: () => true,
      });
      for (const r of results) {
        if (typeof r.frameId === 'number') {
          frameIds.add(r.frameId);
        }
      }
    } catch {
      // Fall back to registered frames if host scripting is restricted on an iframe
    }
  }

  return Array.from(frameIds);
}

async function requestAutofillApiJson<T = any>(path: string, init: RequestInit = {}): Promise<T> {
  const stored = await chrome.storage.local.get(['apiUrl', 'accessToken', 'refreshToken']);
  const apiUrl = (stored.apiUrl || DEFAULT_API_URL).replace(/\/$/, '');
  let accessToken = stored.accessToken as string | undefined;
  const refreshToken = stored.refreshToken as string | undefined;

  if (!accessToken) {
    throw new Error('Authentication required. Please sign in to load your autofill profile.');
  }

  const sendWithBearer = (token: string) =>
    fetch(`${apiUrl}${path}`, {
      ...init,
      headers: {
        'Content-Type': 'application/json',
        ...(init.headers || {}),
        Authorization: `Bearer ${token.trim()}`,
      },
    });

  let res = await sendWithBearer(accessToken);
  if (res.status === 401 && refreshToken) {
    const refreshed = await refreshTokens(apiUrl, refreshToken);
    if (refreshed?.accessToken) {
      accessToken = refreshed.accessToken;
      res = await sendWithBearer(accessToken);
    }
  }

  const json = await res.json().catch(() => null);
  if (!res.ok) {
    const msg = json?.message || json?.error || `Autofill API request failed (HTTP ${res.status})`;
    throw new Error(typeof msg === 'string' ? msg : JSON.stringify(msg));
  }

  return (json?.data || json) as T;
}

/**
 * Fetches extended autofill profile bundle strictly via Bearer JWT
 * (never falls back to x-extension-key).
 */
async function fetchAutofillProfileBundle(
  forceRefresh = false,
): Promise<AutofillProfileBundle<string>> {
  const session = getSessionStorage();
  if (!forceRefresh && session) {
    const cached = await new Promise<AutofillProfileBundle<string> | null>((resolve) => {
      session.get(['autofill_profile_bundle'], (res) =>
        resolve(res?.autofill_profile_bundle || null),
      );
    });
    if (cached) return cached;
  }

  const bundle = await requestAutofillApiJson<AutofillProfileBundle<string>>(
    '/autofill/profile-bundle',
  );
  if (session) {
    await new Promise<void>((resolve) =>
      session.set({ autofill_profile_bundle: bundle }, () => resolve()),
    );
  }
  return bundle;
}

async function fetchAutofillResumeFile(
  documentId: string,
): Promise<{ fileName: string; mimeType: string; base64: string }> {
  return requestAutofillApiJson<{ fileName: string; mimeType: string; base64: string }>(
    `/autofill/resumes/${encodeURIComponent(documentId)}/file`,
  );
}

interface FrameMessageOutcome<T> {
  data: T | null;
  error?: string;
}

async function sendFrameMessageOnce<T = any>(
  tabId: number,
  frameId: number,
  message: Record<string, unknown>,
): Promise<FrameMessageOutcome<T>> {
  return new Promise((resolve) => {
    try {
      chrome.tabs.sendMessage(tabId, message, { frameId }, (res) => {
        const lastErr = chrome.runtime.lastError?.message;
        if (lastErr) {
          resolve({ data: null, error: lastErr });
          return;
        }
        if (!res?.success) {
          resolve({ data: null, error: res?.error || 'Frame script failed to respond' });
          return;
        }
        resolve({ data: res.data as T });
      });
    } catch (err) {
      resolve({
        data: null,
        error: err instanceof Error ? err.message : String(err || 'Failed to message frame'),
      });
    }
  });
}

async function ensureFrameContentScript(tabId: number, frameId: number): Promise<boolean> {
  if (!chrome.scripting?.executeScript) return false;
  try {
    await chrome.scripting.executeScript({
      target: { tabId, frameIds: [frameId] },
      files: ['content.js'],
    });
    return true;
  } catch {
    return false;
  }
}

async function sendMessageToFrameWithOutcome<T = any>(
  tabId: number,
  frameId: number,
  message: Record<string, unknown>,
): Promise<FrameMessageOutcome<T>> {
  const first = await sendFrameMessageOnce<T>(tabId, frameId, message);
  if (first.data !== null) return first;

  const isMissingReceiver =
    !first.error ||
    /receiving end does not exist|could not establish connection/i.test(first.error);

  if (isMissingReceiver && (await ensureFrameContentScript(tabId, frameId))) {
    return sendFrameMessageOnce<T>(tabId, frameId, message);
  }

  return first;
}

async function sendMessageToFrame<T = any>(
  tabId: number,
  frameId: number,
  message: Record<string, unknown>,
): Promise<T | null> {
  const outcome = await sendMessageToFrameWithOutcome<T>(tabId, frameId, message);
  return outcome.data;
}

async function handleScanTabAutofill(
  tabId: number,
  options: { manualOverride?: boolean; refreshProfile?: boolean } = {},
): Promise<TabAutofillState> {
  if (!tabId) {
    throw new Error('No active browser tab available for autofill scanning.');
  }

  const existing = await getTabState(tabId);
  const activeTabUrl =
    typeof chrome !== 'undefined' && chrome.tabs?.get
      ? await chrome.tabs
          .get(tabId)
          .then((t) => t?.url || '')
          .catch(() => '')
      : '';
  const samePageOverride = Boolean(
    existing?.autofill?.gate?.manualOverride &&
    existing?.url &&
    (!activeTabUrl || existing.url.split('#')[0] === activeTabUrl.split('#')[0]),
  );
  const effectiveManualOverride = Boolean(options.manualOverride || samePageOverride);

  const hasBreadcrumb = await hasActiveJobBreadcrumb(tabId);
  const frameIds = await discoverTabFrameIds(tabId);

  // First run local zero-token gate across frames BEFORE fetching PII bundle if not needed
  const gateChecks = await Promise.all(
    frameIds.map(async (frameId) => ({
      frameId,
      outcome: await sendMessageToFrameWithOutcome<{ gate: JobFormGateResult }>(tabId, frameId, {
        type: 'SCAN_APPLICATION_FORM',
        frameId,
        bundle: null,
        hasJobBreadcrumb: hasBreadcrumb,
        manualOverride: Boolean(effectiveManualOverride && frameId === 0),
      }),
    })),
  );

  const positiveGates = gateChecks.filter((g) => g.outcome.data?.gate?.isJobApplicationForm);
  const authGate =
    gateChecks.find((g) => g.outcome.data?.gate?.isAuthWall)?.outcome.data?.gate ?? null;

  if (positiveGates.length === 0) {
    const topFrame = gateChecks.find((g) => g.frameId === 0);
    if (topFrame && !topFrame.outcome.data && topFrame.outcome.error) {
      throw new Error(
        `Unable to scan webpage (${topFrame.outcome.error}). Try refreshing the page.`,
      );
    }

    const primaryGate = authGate ||
      topFrame?.outcome.data?.gate || {
        isJobApplicationForm: false,
        isAuthWall: false,
        score: 0,
        atsPlatform: 'generic' as const,
        reasons: ['No job application form detected on this page'],
      };
    const nextState: TabAutofillState = {
      gate: primaryGate,
      proposals: [],
      lastReport: null,
      canUndo: false,
      scannedAt: Date.now(),
      lastAiMeta: null,
      pendingSaveAnswers: existing?.autofill?.pendingSaveAnswers ?? null,
    };
    await setTabState(tabId, {
      url: activeTabUrl || existing?.url,
      autofill: nextState,
    });
    return nextState;
  }

  // Only fetch PII profile bundle strictly after Gate passes
  const bundle = await fetchAutofillProfileBundle(Boolean(options.refreshProfile));

  const fullScans = await Promise.all(
    positiveGates.map((g) =>
      sendMessageToFrameWithOutcome<{ gate: JobFormGateResult; proposals: AutofillProposalItem[] }>(
        tabId,
        g.frameId,
        {
          type: 'SCAN_APPLICATION_FORM',
          frameId: g.frameId,
          bundle,
          hasJobBreadcrumb: hasBreadcrumb,
          manualOverride: Boolean(effectiveManualOverride && g.frameId === 0),
        },
      ),
    ),
  );

  const proposals: AutofillProposalItem[] = [];
  let bestGate: JobFormGateResult | null = null;
  for (const outcome of fullScans) {
    const scan = outcome.data;
    if (!scan) continue;
    if (!bestGate || scan.gate.score > bestGate.score) {
      bestGate = scan.gate;
    }
    proposals.push(...scan.proposals);
  }

  if (!bestGate) {
    const firstErr = fullScans.find((s) => s.error)?.error;
    throw new Error(firstErr || 'Application form frame disconnected during scan.');
  }

  const nextState: TabAutofillState = {
    gate: bestGate,
    proposals,
    lastReport: existing?.autofill?.lastReport ?? null,
    canUndo: existing?.autofill?.canUndo ?? false,
    scannedAt: Date.now(),
    lastAiMeta: null,
    pendingSaveAnswers: existing?.autofill?.pendingSaveAnswers ?? null,
  };
  await setTabState(tabId, {
    url: activeTabUrl || existing?.url,
    autofill: nextState,
  });
  return nextState;
}

async function handleLoadTabFieldOptions(
  tabId: number,
  frameId: number,
  fieldKey: string,
): Promise<{ options: Array<{ value: string; label: string }> }> {
  const outcome = await sendMessageToFrameWithOutcome<{
    options: Array<{ value: string; label: string }>;
  }>(tabId, frameId, {
    type: 'LOAD_FIELD_OPTIONS',
    fieldKey,
  });

  if (!outcome.data) {
    throw new Error(outcome.error || 'Failed to load options from form control.');
  }

  const options = outcome.data.options || [];
  if (options.length > 0) {
    const existing = await getTabState(tabId);
    if (existing?.autofill?.proposals) {
      await setTabState(tabId, {
        autofill: {
          ...existing.autofill,
          proposals: existing.autofill.proposals.map((p) =>
            p.fieldKey === fieldKey ? { ...p, options } : p,
          ),
        },
      });
    }
  }

  return { options };
}

async function handleExecuteTabAutofill(
  tabId: number,
  instructions: FillFieldInstruction[],
): Promise<FillExecutionReport> {
  const aggregate: FillExecutionReport = { filled: [], skipped: [], failed: [] };

  // Hydrate binary CV payloads cleanly for selected file inputs
  const filePayloads = new Map<string, { fileName: string; mimeType: string; base64: string }>();
  const fileErrors = new Map<string, string>();
  const docIds = Array.from(
    new Set(
      instructions
        .filter((i) => i.controlKind === 'file')
        .map((i) => i.documentId || i.value)
        .filter(Boolean),
    ),
  );
  await Promise.all(
    docIds.map(async (docId) => {
      try {
        filePayloads.set(docId, await fetchAutofillResumeFile(docId));
      } catch (err) {
        fileErrors.set(
          docId,
          err instanceof Error ? err.message : String(err || 'Failed to download resume file'),
        );
      }
    }),
  );

  const hydratedInstructions: FillFieldInstruction[] = [];
  for (const instr of instructions) {
    if (instr.controlKind === 'file' && !instr.filePayload) {
      const targetDocId = instr.documentId || instr.value;
      const payload = targetDocId ? filePayloads.get(targetDocId) : undefined;
      if (!payload) {
        aggregate.failed.push({
          fieldKey: instr.fieldKey,
          label: instr.fieldKey,
          status: 'failed',
          reason:
            (targetDocId && fileErrors.get(targetDocId)) ||
            'No uploaded resume selected for attachment',
        });
        continue;
      }
      hydratedInstructions.push({ ...instr, filePayload: payload });
    } else {
      hydratedInstructions.push(instr);
    }
  }

  const byFrame = new Map<number, FillFieldInstruction[]>();
  for (const instr of hydratedInstructions) {
    const arr = byFrame.get(instr.frameId) || [];
    arr.push(instr);
    byFrame.set(instr.frameId, arr);
  }

  for (const [frameId, frameInstrs] of byFrame.entries()) {
    const res = await sendMessageToFrame<FillExecutionReport>(tabId, frameId, {
      type: 'EXECUTE_AUTOFILL',
      instructions: frameInstrs,
    });
    if (res) {
      aggregate.filled.push(...res.filled);
      aggregate.skipped.push(...res.skipped);
      aggregate.failed.push(...res.failed);
    } else {
      for (const item of frameInstrs) {
        aggregate.failed.push({
          fieldKey: item.fieldKey,
          label: item.fieldKey,
          status: 'failed',
          reason: `Frame ${frameId} unreachable`,
        });
      }
    }
  }

  const existing = await getTabState(tabId);
  const existingOriginMap = new Map<string, AutofillSuggestionOrigin>();
  for (const p of existing?.autofill?.proposals || []) {
    if (p.suggestionOrigin) {
      existingOriginMap.set(p.fieldKey, p.suggestionOrigin);
    }
  }
  const originsByFrame = new Map<number, Record<string, AutofillSuggestionOrigin>>();
  for (const instr of hydratedInstructions) {
    const existingOrigin = existingOriginMap.get(instr.fieldKey);
    const resolvedOrigin: AutofillSuggestionOrigin = existingOrigin || 'user';
    const frameRec = originsByFrame.get(instr.frameId) || {};
    frameRec[instr.fieldKey] = resolvedOrigin;
    originsByFrame.set(instr.frameId, frameRec);
  }
  await Promise.all(
    Array.from(originsByFrame.entries()).map(([frameId, origins]) =>
      sendMessageToFrame(tabId, frameId, {
        type: 'MARK_PROPOSAL_ORIGINS',
        origins,
      }).catch(() => null),
    ),
  );

  await setTabState(tabId, {
    autofill: {
      gate: existing?.autofill?.gate ?? null,
      proposals: existing?.autofill?.proposals ?? [],
      lastReport: aggregate,
      canUndo: aggregate.filled.length > 0,
      scannedAt: existing?.autofill?.scannedAt,
      lastAiMeta: existing?.autofill?.lastAiMeta ?? null,
      pendingSaveAnswers: existing?.autofill?.pendingSaveAnswers ?? null,
    },
  });

  return aggregate;
}

async function resolveTabJobContext(tabId: number): Promise<AiSuggestRequest['jobContext']> {
  const tabState = await getTabState(tabId);
  const storage = getSessionStorage();
  const breadcrumb = storage
    ? await new Promise<JobContextBreadcrumb | null>((resolve) => {
        storage.get([`job_breadcrumb_${tabId}`, 'latest_job_breadcrumb'], (res) => {
          resolve(res?.[`job_breadcrumb_${tabId}`] || res?.latest_job_breadcrumb || null);
        });
      })
    : null;

  const detectedJob = tabState?.detection?.job;
  const atsPlatform = tabState?.autofill?.gate?.atsPlatform;

  if (detectedJob) {
    return {
      title: detectedJob.title,
      company: detectedJob.company,
      url: detectedJob.applyUrl || detectedJob.canonicalUrl,
      description: detectedJob.description || undefined,
      atsPlatform,
    };
  }

  if (breadcrumb) {
    return {
      title: breadcrumb.title,
      company: breadcrumb.company,
      url: breadcrumb.applyUrl || breadcrumb.canonicalUrl,
      description: breadcrumb.description || undefined,
      atsPlatform,
    };
  }

  return {
    url: tabState?.url,
    atsPlatform,
  };
}

async function handleSuggestTabAutofillAi(
  tabId: number,
  request: {
    fields: AiSuggestRequest['fields'];
    resumeId?: string;
  },
): Promise<{ suggestions: AiSuggestResponse['suggestions']; provider: string; model: string }> {
  const jobContext = await resolveTabJobContext(tabId);
  const aiRes = await requestAutofillApiJson<AiSuggestResponse>('/autofill/ai-suggest', {
    method: 'POST',
    body: JSON.stringify({
      fields: request.fields,
      jobContext,
      resumeId: request.resumeId,
    }),
  });

  const suggestionMap = new Map(aiRes.suggestions.map((s) => [s.fieldKey, s]));
  const existing = await getTabState(tabId);
  const currentProposals = existing?.autofill?.proposals ?? [];
  const originsByFrame = new Map<number, Record<string, AutofillSuggestionOrigin>>();

  const updatedProposals: AutofillProposalItem[] = currentProposals.map((p) => {
    const sug = suggestionMap.get(p.fieldKey);
    if (!sug || sug.status !== 'answered' || !sug.value.trim()) {
      return p;
    }
    const frameRec = originsByFrame.get(p.frameId) || {};
    frameRec[p.fieldKey] = 'ai_draft';
    originsByFrame.set(p.frameId, frameRec);
    return {
      ...p,
      proposedValue: sug.value,
      confidenceTier: sug.confidence,
      sourceLabel: sug.confidence === 'HIGH' ? 'AI Suggestion (CV)' : 'AI Draft — Review',
      suggestionOrigin: 'ai_draft' as const,
      aiReason: sug.reason,
      selectedForFill: true,
    };
  });

  await Promise.all(
    Array.from(originsByFrame.entries()).map(([frameId, origins]) =>
      sendMessageToFrame(tabId, frameId, {
        type: 'MARK_PROPOSAL_ORIGINS',
        origins,
      }).catch(() => null),
    ),
  );

  if (existing?.autofill) {
    await setTabState(tabId, {
      autofill: {
        ...existing.autofill,
        proposals: updatedProposals,
        lastAiMeta: { provider: aiRes.provider, model: aiRes.model },
      },
    });
  }

  return aiRes;
}

async function handleCaptureFormSubmission(
  tabId: number,
  payload: PendingSubmitSavePayload,
): Promise<void> {
  if (!payload?.answers?.length) return;

  const existing = await getTabState(tabId);
  const jobContext = await resolveTabJobContext(tabId);
  const mergedMap = new Map<string, PendingSubmitSavePayload['answers'][number]>();

  for (const prev of existing?.autofill?.pendingSaveAnswers?.answers || []) {
    mergedMap.set(prev.questionText.trim().toLowerCase(), prev);
  }
  for (const next of payload.answers) {
    mergedMap.set(next.questionText.trim().toLowerCase(), next);
  }

  const nextPending: PendingSubmitSavePayload = {
    answers: Array.from(mergedMap.values()),
    jobUrl: payload.jobUrl || jobContext?.url,
    jobTitle: payload.jobTitle || jobContext?.title,
    company: payload.company || jobContext?.company,
    capturedAt: Date.now(),
  };

  await setTabState(tabId, {
    autofill: {
      gate: existing?.autofill?.gate ?? null,
      proposals: existing?.autofill?.proposals ?? [],
      lastReport: existing?.autofill?.lastReport ?? null,
      canUndo: existing?.autofill?.canUndo ?? false,
      scannedAt: existing?.autofill?.scannedAt,
      lastAiMeta: existing?.autofill?.lastAiMeta ?? null,
      pendingSaveAnswers: nextPending,
    },
  });
}

async function handleSaveSubmittedAnswers(
  tabId: number,
  payload: BatchSaveApplicationAnswersInput,
): Promise<{ savedCount: number }> {
  const res = await requestAutofillApiJson<{ savedCount: number }>('/autofill/answers/batch', {
    method: 'POST',
    body: JSON.stringify(payload),
  });

  const existing = await getTabState(tabId);
  if (existing?.autofill) {
    await setTabState(tabId, {
      autofill: {
        ...existing.autofill,
        pendingSaveAnswers: null,
      },
    });
  }

  const session = getSessionStorage();
  session?.remove(['autofill_profile_bundle']);
  await fetchAutofillProfileBundle(true).catch(() => null);

  return res;
}

async function handleDismissPendingAnswers(tabId: number): Promise<void> {
  const existing = await getTabState(tabId);
  if (existing?.autofill) {
    await setTabState(tabId, {
      autofill: {
        ...existing.autofill,
        pendingSaveAnswers: null,
      },
    });
  }
}

async function handleUndoTabAutofill(tabId: number): Promise<{ restored: number }> {
  const frameIds = await discoverTabFrameIds(tabId);
  let restored = 0;
  for (const frameId of frameIds) {
    const res = await sendMessageToFrame<{ restored: number }>(tabId, frameId, {
      type: 'UNDO_AUTOFILL',
    });
    if (res?.restored) {
      restored += res.restored;
    }
  }

  const existing = await getTabState(tabId);
  if (existing?.autofill) {
    await setTabState(tabId, {
      autofill: {
        ...existing.autofill,
        canUndo: false,
      },
    });
  }
  return { restored };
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

  let res: Response;
  try {
    res = await fetch(`${apiUrl}/jobs/user-ingest`, {
      method: 'POST',
      headers: await getExtensionHeaders({
        Authorization: `Bearer ${accessToken.trim()}`,
      }),
      body: JSON.stringify(payload),
    });

    // Handle 401 Unauthorized via token rotation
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
  } catch (err) {
    const errMsg = err instanceof Error ? err.message : String(err || 'Failed to reach API');
    await setTabState(tabId, { status: 'error', error: errMsg });
    throw err instanceof Error ? err : new Error(errMsg);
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

function formatErrorMessage(err: unknown, fallback: string): string {
  return err instanceof Error && err.message ? err.message : String(err || fallback);
}

// Relay messages from Side Panel, Popup, or Content Scripts
export function handleRuntimeMessage(
  request: any,
  _sender: chrome.runtime.MessageSender,
  sendResponse: (response?: any) => void,
): boolean {
  if (!request || typeof request.type !== 'string') {
    return false;
  }
  if (request.type === 'PING') {
    sendResponse({ status: 'PONG' });
    return false;
  }

  if (request.type === 'GET_TAB_STATE') {
    getTabState(request.tabId)
      .then((state) => sendResponse({ success: true, data: state }))
      .catch((err) =>
        sendResponse({
          success: false,
          error: formatErrorMessage(err, 'Failed to load tab state'),
        }),
      );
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
        if (request.detection?.isJobPage && incomingJob) {
          await saveJobBreadcrumb(request.tabId, incomingJob);
        }

        if (profileDetection?.isProfilePage && profileDetection.profile) {
          await handleResolveProfile(request.tabId, profileDetection.profile);
        }
      })
      .then(() => {
        sendResponse({ success: true });
      })
      .catch((err) =>
        sendResponse({
          success: false,
          error: formatErrorMessage(err, 'Failed to save tab detection'),
        }),
      );
    return true;
  }

  if (request.type === 'JOB_PAGE_UPDATED') {
    const tabId = _sender.tab?.id;
    if (!tabId) {
      sendResponse({ success: true });
      return false;
    }

    const detection: ExtensionJobDetectionResult = request.data;
    const job = detection?.job;
    const isJob = Boolean(detection?.isJobPage && job);

    getTabState(tabId)
      .then(async (existing) => {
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

        if (isJob && job) {
          await saveJobBreadcrumb(tabId, job);
          if (!keepSaveResult) {
            try {
              await handleCheckStatus(tabId, job);
            } catch (lookupErr) {
              console.warn(
                '[next-opportunity] Background job lookup skipped (API unreachable):',
                formatErrorMessage(lookupErr, 'Network error'),
              );
            }
          }
        }
      })
      .then(() => sendResponse({ success: true }))
      .catch((err) =>
        sendResponse({
          success: false,
          error: formatErrorMessage(err, 'Failed to process job page update'),
        }),
      );
    return true;
  }

  if (request.type === 'REGISTER_FORM_FRAME') {
    const tabId = _sender.tab?.id;
    const frameId = _sender.frameId ?? 0;
    if (tabId) {
      registerFormFrame(tabId, frameId)
        .then(() => sendResponse({ success: true }))
        .catch((err) =>
          sendResponse({
            success: false,
            error: formatErrorMessage(err, 'Failed to register form frame'),
          }),
        );
      return true;
    }
    sendResponse({ success: true });
    return false;
  }

  if (request.type === 'SCAN_TAB_AUTOFILL') {
    handleScanTabAutofill(request.tabId, {
      manualOverride: request.manualOverride,
      refreshProfile: request.refreshProfile,
    })
      .then((res) => sendResponse({ success: true, data: res }))
      .catch((err) =>
        sendResponse({
          success: false,
          error:
            err instanceof Error ? err.message : String(err || 'Failed to scan application form'),
        }),
      );
    return true;
  }

  if (request.type === 'EXECUTE_TAB_AUTOFILL') {
    handleExecuteTabAutofill(request.tabId, request.instructions || [])
      .then((res) => sendResponse({ success: true, data: res }))
      .catch((err) =>
        sendResponse({
          success: false,
          error: err instanceof Error ? err.message : String(err || 'Failed to execute autofill'),
        }),
      );
    return true;
  }

  if (request.type === 'LOAD_TAB_FIELD_OPTIONS') {
    handleLoadTabFieldOptions(request.tabId, request.frameId ?? 0, request.fieldKey)
      .then((res) => sendResponse({ success: true, data: res }))
      .catch((err) =>
        sendResponse({
          success: false,
          error: err instanceof Error ? err.message : String(err || 'Failed to load field options'),
        }),
      );
    return true;
  }

  if (request.type === 'UNDO_TAB_AUTOFILL') {
    handleUndoTabAutofill(request.tabId)
      .then((res) => sendResponse({ success: true, data: res }))
      .catch((err) =>
        sendResponse({
          success: false,
          error: err instanceof Error ? err.message : String(err || 'Failed to undo autofill'),
        }),
      );
    return true;
  }

  if (request.type === 'SUGGEST_TAB_AUTOFILL_AI') {
    handleSuggestTabAutofillAi(request.tabId, {
      fields: request.fields || [],
      resumeId: request.resumeId,
    })
      .then((res) => sendResponse({ success: true, data: res }))
      .catch((err) =>
        sendResponse({
          success: false,
          error: formatErrorMessage(err, 'Failed to generate AI field suggestions'),
        }),
      );
    return true;
  }

  if (request.type === 'FORM_SUBMISSION_CAPTURED') {
    const tabId = _sender.tab?.id ?? request.tabId;
    if (tabId) {
      handleCaptureFormSubmission(tabId, request.payload)
        .then(() => sendResponse({ success: true }))
        .catch((err) =>
          sendResponse({
            success: false,
            error: formatErrorMessage(err, 'Failed to capture submitted answers'),
          }),
        );
      return true;
    }
    sendResponse({ success: true });
    return false;
  }

  if (request.type === 'SAVE_SUBMITTED_ANSWERS') {
    handleSaveSubmittedAnswers(request.tabId, request.payload)
      .then((res) => sendResponse({ success: true, data: res }))
      .catch((err) =>
        sendResponse({
          success: false,
          error: formatErrorMessage(err, 'Failed to save submitted answers'),
        }),
      );
    return true;
  }

  if (request.type === 'DISMISS_PENDING_ANSWERS') {
    handleDismissPendingAnswers(request.tabId)
      .then(() => sendResponse({ success: true }))
      .catch((err) =>
        sendResponse({
          success: false,
          error: formatErrorMessage(err, 'Failed to dismiss pending answers'),
        }),
      );
    return true;
  }

  if (request.type === 'CLEAR_AUTOFILL_CACHE') {
    const session = getSessionStorage();
    session?.remove(['autofill_profile_bundle']);
    sendResponse({ success: true });
    return false;
  }

  if (request.type === 'PROFILE_PAGE_UPDATED') {
    const tabId = _sender.tab?.id;
    if (tabId) {
      const profileDetection = request.data as ExtensionProfileDetectionResult;
      setTabState(tabId, {
        url: request.url || _sender.tab?.url,
        profileDetection,
        ...(!profileDetection?.isProfilePage ? { outreachResolve: null, outreachError: null } : {}),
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
      .catch((err) =>
        sendResponse({
          success: false,
          error: formatErrorMessage(err, 'Failed to resolve profile'),
        }),
      );
    return true;
  }

  if (request.type === 'BIND_OUTREACH_TARGET') {
    handleBindTarget(request.tabId, request.payload)
      .then((res) => sendResponse({ success: true, data: res }))
      .catch((err) =>
        sendResponse({
          success: false,
          error: formatErrorMessage(err, 'Failed to bind outreach target'),
        }),
      );
    return true;
  }

  if (request.type === 'UPDATE_OUTREACH_TARGET') {
    handleUpdateTarget(request.tabId, request.targetId, request.payload)
      .then((res) => sendResponse({ success: true, data: res }))
      .catch((err) =>
        sendResponse({
          success: false,
          error: formatErrorMessage(err, 'Failed to update outreach target'),
        }),
      );
    return true;
  }

  if (request.type === 'OUTREACH_SEND_OBSERVED') {
    const tabId = _sender.tab?.id || request.tabId;
    if (tabId && request.profile) {
      handleObservedSend(tabId, request.kind, request.profile)
        .then((res) => sendResponse({ success: true, data: res }))
        .catch((err) =>
          sendResponse({
            success: false,
            error: formatErrorMessage(err, 'Failed to record send observation'),
          }),
        );
    } else {
      sendResponse({ success: false, error: 'Missing tab or profile context' });
    }
    return true;
  }

  if (request.type === 'CHECK_JOB_STATUS') {
    handleCheckStatus(request.tabId, request.job)
      .then((res) => sendResponse({ success: true, data: res }))
      .catch((err) =>
        sendResponse({
          success: false,
          error: formatErrorMessage(err, 'Failed to check job status'),
        }),
      );
    return true;
  }

  if (request.type === 'START_INGEST_AND_RANK') {
    handleIngestAndRank(request.tabId, request.job, request.forceRerank)
      .then((res) => sendResponse({ success: true, data: res }))
      .catch((err) =>
        sendResponse({
          success: false,
          error: formatErrorMessage(err, 'Failed to rank job'),
        }),
      );
    return true;
  }

  if (request.type === 'REPORT_MISSED_JOB') {
    handleReportMissedJob(request.payload)
      .then((res) => sendResponse({ success: true, data: res }))
      .catch((err) =>
        sendResponse({
          success: false,
          error: formatErrorMessage(err, 'Failed to submit report'),
        }),
      );
    return true;
  }

  if (request.type === 'SUBMIT_JOB_FEEDBACK') {
    handleSubmitFeedback(request.payload)
      .then((res) => sendResponse({ success: true, data: res }))
      .catch((err) =>
        sendResponse({
          success: false,
          error: formatErrorMessage(err, 'Failed to submit feedback'),
        }),
      );
    return true;
  }

  if (request.type === 'GET_FEEDBACK_CONFIG') {
    handleGetFeedbackConfig()
      .then((res) => sendResponse({ success: true, data: res }))
      .catch(() => sendResponse({ success: true, data: { enabled: false } }));
    return true;
  }

  return false;
}

if (typeof chrome !== 'undefined' && chrome.runtime && chrome.runtime.onMessage) {
  chrome.runtime.onMessage.addListener(handleRuntimeMessage);
}
