import type {
  AiSuggestRequest,
  AiSuggestResponse,
  AutofillProfileBundle,
  AutofillProposalItem,
  AutofillSuggestionOrigin,
  BatchSaveApplicationAnswersInput,
  FillExecutionReport,
  FillFieldInstruction,
  JobFormGateResult,
  PendingSubmitSavePayload,
} from '@runglane/shared-types';
import { authorizedExtensionFetch, hasStoredAuthToken } from './auth-session.service';
import {
  discoverTabFrameIds,
  getJobBreadcrumb,
  getSessionStorage,
  getTabState,
  hasActiveJobBreadcrumb,
  mutateTabState,
  sendMessageToFrame,
  sendMessageToFrameWithOutcome,
  setTabState,
  storageGet,
  storageRemove,
  storageSet,
  type TabAutofillState,
} from './tab-state.store';

const TRUSTED_ATS_HOST_SUFFIXES = [
  'myworkdayjobs.com',
  'greenhouse.io',
  'bamboohr.com',
  'zohorecruit.com',
  'zohorecruit.in',
  'zohorecruit.eu',
  'zohorecruit.com.au',
  'zohorecruit.jp',
  'zohorecruit.cn',
  'careers-page.com',
  'jobs.lever.co',
  'jobs.ashbyhq.com',
  'icims.com',
  'smartrecruiters.com',
  'oraclecloud.com',
  'taleo.net',
  'successfactors.com',
  'successfactors.eu',
] as const;

function isTrustedAtsHostname(hostname: string): boolean {
  const normalized = hostname.toLowerCase().replace(/\.+$/, '');
  return TRUSTED_ATS_HOST_SUFFIXES.some(
    (suffix) => normalized === suffix || normalized.endsWith(`.${suffix}`),
  );
}

function resolveOriginSafe(rawUrl?: string): string | null {
  if (!rawUrl) return null;
  try {
    const parsed = new URL(rawUrl);
    return parsed.origin && parsed.origin !== 'null' ? parsed.origin : null;
  } catch {
    return null;
  }
}

function isTrustedFrameForPiiDispatch(
  frameId: number,
  frameOrigin: string | undefined,
  topOrigin: string | null,
): boolean {
  if (frameId === 0) return true;
  const resolvedFrameOrigin = resolveOriginSafe(frameOrigin);
  if (!resolvedFrameOrigin) return false;
  if (topOrigin && resolvedFrameOrigin === topOrigin) return true;
  try {
    const hostname = new URL(resolvedFrameOrigin).hostname.toLowerCase();
    return isTrustedAtsHostname(hostname);
  } catch {
    return false;
  }
}

export async function clearCachedAutofillBundle(): Promise<void> {
  const session = getSessionStorage();
  if (session) {
    await storageRemove(session, ['autofill_profile_bundle']);
  }
}

/**
 * Fetches extended autofill profile bundle strictly via Bearer JWT
 * (never falls back to x-extension-key).
 */
export async function fetchAutofillProfileBundle(
  forceRefresh = false,
): Promise<AutofillProfileBundle<string>> {
  const session = getSessionStorage();
  if (!forceRefresh && session) {
    const res = await storageGet(session, ['autofill_profile_bundle']);
    if (res?.autofill_profile_bundle) {
      return res.autofill_profile_bundle as AutofillProfileBundle<string>;
    }
  }

  const bundle = await authorizedExtensionFetch<AutofillProfileBundle<string>>(
    '/autofill/profile-bundle',
    {},
    { strictJwt: true, requireAuth: true },
  );
  if (session) {
    await storageSet(session, { autofill_profile_bundle: bundle });
  }
  return bundle;
}

async function fetchAutofillResumeFile(
  documentId: string,
): Promise<{ fileName: string; mimeType: string; base64: string }> {
  return authorizedExtensionFetch<{ fileName: string; mimeType: string; base64: string }>(
    `/autofill/resumes/${encodeURIComponent(documentId)}/file`,
    {},
    { strictJwt: true, requireAuth: true },
  );
}

export async function handleScanTabAutofill(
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

  // First run local zero-token gate across frames BEFORE fetching PII bundle
  const gateChecks = await Promise.all(
    frameIds.map(async (frameId) => ({
      frameId,
      outcome: await sendMessageToFrameWithOutcome<{
        gate: JobFormGateResult;
        frameOrigin?: string;
      }>(tabId, frameId, {
        type: 'SCAN_APPLICATION_FORM',
        frameId,
        bundle: null,
        hasJobBreadcrumb: hasBreadcrumb,
        manualOverride: Boolean(effectiveManualOverride && frameId === 0),
      }),
    })),
  );

  const topOrigin = resolveOriginSafe(activeTabUrl || existing?.url);
  const positiveGates = gateChecks.filter((g) => {
    const gate = g.outcome.data?.gate;
    if (!gate?.isJobApplicationForm) return false;
    return isTrustedFrameForPiiDispatch(g.frameId, g.outcome.data?.frameOrigin, topOrigin);
  });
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
      authRequired: false,
    };
    await setTabState(tabId, {
      url: activeTabUrl || existing?.url,
      autofill: nextState,
    });
    return nextState;
  }

  let preGateBest: JobFormGateResult | null = null;
  for (const g of positiveGates) {
    const gate = g.outcome.data?.gate;
    if (gate && (!preGateBest || gate.score > preGateBest.score)) {
      preGateBest = gate;
    }
  }

  if (!(await hasStoredAuthToken())) {
    const unauthState: TabAutofillState = {
      gate: preGateBest,
      proposals: [],
      lastReport: null,
      canUndo: false,
      scannedAt: Date.now(),
      lastAiMeta: null,
      pendingSaveAnswers: existing?.autofill?.pendingSaveAnswers ?? null,
      authRequired: true,
    };
    await setTabState(tabId, {
      url: activeTabUrl || existing?.url,
      autofill: unauthState,
    });
    return unauthState;
  }

  let bundle: AutofillProfileBundle<string>;
  try {
    bundle = await fetchAutofillProfileBundle(Boolean(options.refreshProfile));
  } catch (err) {
    if (!(await hasStoredAuthToken())) {
      const expiredState: TabAutofillState = {
        gate: preGateBest,
        proposals: [],
        lastReport: null,
        canUndo: false,
        scannedAt: Date.now(),
        lastAiMeta: null,
        pendingSaveAnswers: existing?.autofill?.pendingSaveAnswers ?? null,
        authRequired: true,
      };
      await setTabState(tabId, {
        url: activeTabUrl || existing?.url,
        autofill: expiredState,
      });
      return expiredState;
    }
    throw err;
  }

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
    authRequired: false,
  };
  await setTabState(tabId, {
    url: activeTabUrl || existing?.url,
    autofill: nextState,
  });
  return nextState;
}

export async function handleLoadTabFieldOptions(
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
    await mutateTabState(tabId, (existing) => {
      if (!existing.autofill?.proposals) return null;
      return {
        autofill: {
          ...existing.autofill,
          proposals: existing.autofill.proposals.map((p) =>
            p.fieldKey === fieldKey ? { ...p, options } : p,
          ),
        },
      };
    });
  }

  return { options };
}

export async function handleExecuteTabAutofill(
  tabId: number,
  instructions: FillFieldInstruction[],
): Promise<FillExecutionReport> {
  const aggregate: FillExecutionReport = { filled: [], skipped: [], failed: [] };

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

  await mutateTabState(tabId, (existing) => ({
    autofill: {
      gate: existing.autofill?.gate ?? null,
      proposals: existing.autofill?.proposals ?? [],
      lastReport: aggregate,
      canUndo: aggregate.filled.length > 0,
      scannedAt: existing.autofill?.scannedAt,
      lastAiMeta: existing.autofill?.lastAiMeta ?? null,
      pendingSaveAnswers: existing.autofill?.pendingSaveAnswers ?? null,
      authRequired: existing.autofill?.authRequired ?? false,
    },
  }));

  return aggregate;
}

async function resolveTabJobContext(tabId: number): Promise<AiSuggestRequest['jobContext']> {
  const tabState = await getTabState(tabId);
  const breadcrumb = await getJobBreadcrumb(tabId);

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

export async function handleSuggestTabAutofillAi(
  tabId: number,
  request: {
    fields: AiSuggestRequest['fields'];
    resumeId?: string;
  },
): Promise<{ suggestions: AiSuggestResponse['suggestions']; provider: string; model: string }> {
  const jobContext = await resolveTabJobContext(tabId);
  const aiRes = await authorizedExtensionFetch<AiSuggestResponse>(
    '/autofill/ai-suggest',
    {
      method: 'POST',
      body: JSON.stringify({
        fields: request.fields,
        jobContext,
        resumeId: request.resumeId,
      }),
    },
    { strictJwt: true, requireAuth: true },
  );

  const suggestionMap = new Map(aiRes.suggestions.map((s) => [s.fieldKey, s]));
  const existing = await getTabState(tabId);
  const currentProposals = existing?.autofill?.proposals ?? [];
  const originsByFrame = new Map<number, Record<string, AutofillSuggestionOrigin>>();

  for (const p of currentProposals) {
    const sug = suggestionMap.get(p.fieldKey);
    if (!sug || sug.status !== 'answered' || !sug.value.trim()) {
      continue;
    }
    const frameRec = originsByFrame.get(p.frameId) || {};
    frameRec[p.fieldKey] = 'ai_draft';
    originsByFrame.set(p.frameId, frameRec);
  }

  await Promise.all(
    Array.from(originsByFrame.entries()).map(([frameId, origins]) =>
      sendMessageToFrame(tabId, frameId, {
        type: 'MARK_PROPOSAL_ORIGINS',
        origins,
      }).catch(() => null),
    ),
  );

  await mutateTabState(tabId, (existing) => {
    if (!existing.autofill) return null;
    const updated = existing.autofill.proposals.map((p) => {
      const sug = suggestionMap.get(p.fieldKey);
      if (!sug || sug.status !== 'answered' || !sug.value.trim()) {
        return p;
      }
      const clampedValue =
        p.maxLength && p.maxLength > 0 ? sug.value.slice(0, p.maxLength) : sug.value;
      return {
        ...p,
        proposedValue: clampedValue,
        confidenceTier: sug.confidence,
        sourceLabel: sug.confidence === 'HIGH' ? 'AI Suggestion (CV)' : 'AI Draft — Review',
        suggestionOrigin: 'ai_draft' as const,
        aiReason: sug.reason,
        selectedForFill: true,
      };
    });
    return {
      autofill: {
        ...existing.autofill,
        proposals: updated,
        lastAiMeta: { provider: aiRes.provider, model: aiRes.model },
      },
    };
  });

  return aiRes;
}

export async function handleCaptureFormSubmission(
  tabId: number,
  payload: PendingSubmitSavePayload,
): Promise<void> {
  if (!payload?.answers?.length) return;

  const jobContext = await resolveTabJobContext(tabId);
  await mutateTabState(tabId, (existing) => {
    const mergedMap = new Map<string, PendingSubmitSavePayload['answers'][number]>();
    for (const prev of existing.autofill?.pendingSaveAnswers?.answers || []) {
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

    return {
      autofill: {
        gate: existing.autofill?.gate ?? null,
        proposals: existing.autofill?.proposals ?? [],
        lastReport: existing.autofill?.lastReport ?? null,
        canUndo: existing.autofill?.canUndo ?? false,
        scannedAt: existing.autofill?.scannedAt,
        lastAiMeta: existing.autofill?.lastAiMeta ?? null,
        pendingSaveAnswers: nextPending,
        authRequired: existing.autofill?.authRequired ?? false,
      },
    };
  });
}

export async function handleSaveSubmittedAnswers(
  tabId: number,
  payload: BatchSaveApplicationAnswersInput,
): Promise<{ savedCount: number }> {
  const res = await authorizedExtensionFetch<{ savedCount: number }>(
    '/autofill/answers/batch',
    {
      method: 'POST',
      body: JSON.stringify(payload),
    },
    { strictJwt: true, requireAuth: true },
  );

  await mutateTabState(tabId, (existing) => {
    if (!existing.autofill) return null;
    return {
      autofill: {
        ...existing.autofill,
        pendingSaveAnswers: null,
      },
    };
  });

  await clearCachedAutofillBundle();
  await fetchAutofillProfileBundle(true).catch(() => null);

  return res;
}

export async function handleDismissPendingAnswers(tabId: number): Promise<void> {
  await mutateTabState(tabId, (existing) => {
    if (!existing.autofill) return null;
    return {
      autofill: {
        ...existing.autofill,
        pendingSaveAnswers: null,
      },
    };
  });
}

export async function handleUndoTabAutofill(tabId: number): Promise<{ restored: number }> {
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

  await mutateTabState(tabId, (existing) => {
    if (!existing.autofill) return null;
    return {
      autofill: {
        ...existing.autofill,
        canUndo: false,
      },
    };
  });
  return { restored };
}
