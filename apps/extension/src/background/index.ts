import { restrictLocalStorage } from '../utils/trusted-storage';
// Service worker for runglane Browser Companion (Manifest V3)
import {
  BYOK_HEADER_NAME,
  encodeByokHeader,
  type ByokVerifyResponse,
  type ExtensionJobDetectionResult,
  type ExtensionProfileDetectionResult,
  type ExtensionReadinessStatus,
  type OnboardingReadiness,
} from '@runglane/shared-types';
import { getWebBaseUrl } from '../utils/config';
import {
  deleteExtensionByokVault,
  getExtensionByokStatus,
  lockExtensionByokVault,
  saveAndUnlockExtensionByok,
  saveDeviceBoundExtensionByok,
  syncExtensionByokFromWeb,
  unlockExtensionByok,
} from './byok-vault.service';
import {
  authorizedExtensionFetch,
  exchangeExtensionCode,
  ExtensionApiError,
  hasStoredAuthToken,
  logoutSession,
  readLocalAuthStorage,
} from './auth-session.service';
import {
  clearCachedAutofillBundle,
  handleCaptureFormSubmission,
  handleDismissPendingAnswers,
  handleExecuteTabAutofill,
  handleLoadTabFieldOptions,
  handleSaveSubmittedAnswers,
  handleScanTabAutofill,
  handleSuggestTabAutofillAi,
  handleUndoTabAutofill,
} from './autofill-relay.service';
import {
  handleCheckStatus,
  handleGetFeedbackConfig,
  handleIngestAndRank,
  handleReportMissedJob,
  handleSubmitFeedback,
} from './jobs-relay.service';
import {
  handleBindTarget,
  handleResolveProfile,
  handleUpdateTarget,
} from './outreach-relay.service';
import {
  handleDownloadTailoredPdf,
  handleGenerateTailoredMaterial,
  handleLoadTailoredMaterials,
} from './tailoring-relay.service';
import {
  clearAllSessionState,
  clearFormFrames,
  clearTabNavigationArtifacts,
  clearTabState,
  getTabState,
  registerFormFrame,
  saveJobBreadcrumb,
  setTabState,
} from './tab-state.store';

export type {
  TabAutofillState,
  TabPipelineStatus,
  TabSessionState,
  TabTailoredMaterialsState,
  TailoredMaterialSlotState,
  TailoredMaterialStatus,
} from './tab-state.store';
export { clearTabState, getTabState, setTabState } from './tab-state.store';

if (typeof chrome !== 'undefined' && chrome.storage?.local) {
  void restrictLocalStorage().catch(async (error) => {
    console.error('Unable to restrict extension storage', error);
    await chrome.storage.local.remove(['accessToken', 'refreshToken']);
  });
}

const CONTENT_SCRIPT_MESSAGES = new Set([
  'JOB_PAGE_UPDATED',
  'PROFILE_PAGE_UPDATED',
  'REGISTER_FORM_FRAME',
  'FORM_SUBMISSION_CAPTURED',
]);

const UI_PRIVILEGED_MESSAGES = new Set([
  'GET_TAB_STATE',
  'SET_TAB_DETECTION',
  'CHECK_JOB_STATUS',
  'START_INGEST_AND_RANK',
  'SCAN_TAB_AUTOFILL',
  'EXECUTE_TAB_AUTOFILL',
  'LOAD_TAB_FIELD_OPTIONS',
  'UNDO_TAB_AUTOFILL',
  'SUGGEST_TAB_AUTOFILL_AI',
  'SAVE_SUBMITTED_ANSWERS',
  'DISMISS_PENDING_ANSWERS',
  'CLEAR_AUTOFILL_CACHE',
  'RESET_ACCOUNT_SESSION',
  'RESOLVE_OUTREACH_PROFILE',
  'BIND_OUTREACH_TARGET',
  'UPDATE_OUTREACH_TARGET',
  'REPORT_MISSED_JOB',
  'SUBMIT_JOB_FEEDBACK',
  'GET_FEEDBACK_CONFIG',
  'LOAD_TAILORED_MATERIALS',
  'GENERATE_TAILORED_MATERIAL',
  'DOWNLOAD_TAILORED_PDF',
  'BYOK_GET_STATUS',
  'BYOK_SAVE_AND_UNLOCK',
  'BYOK_SAVE_DEVICE_AND_UNLOCK',
  'BYOK_VERIFY_KEY',
  'BYOK_UNLOCK',
  'BYOK_LOCK',
  'BYOK_DELETE',
  'GET_READINESS_STATUS',
  'LOGOUT',
]);

if (typeof chrome !== 'undefined' && chrome.sidePanel && chrome.sidePanel.setPanelBehavior) {
  chrome.sidePanel
    .setPanelBehavior({ openPanelOnActionClick: true })
    .catch((err) => console.warn('Side panel setPanelBehavior not supported or failed:', err));
}

if (typeof chrome !== 'undefined' && chrome.runtime && chrome.runtime.onInstalled) {
  chrome.runtime.onInstalled.addListener(async (details) => {
    if (chrome.storage?.local?.remove) {
      await chrome.storage.local.remove(['apiUrl', 'extensionApiKey']);
    }
    if (details?.reason === 'install' && chrome.storage?.local?.set) {
      await chrome.storage.local.set({ extensionFirstRunPending: true });
    }
  });
}

if (typeof chrome !== 'undefined' && chrome.tabs && chrome.tabs.onRemoved) {
  chrome.tabs.onRemoved.addListener((tabId) => {
    void clearTabState(tabId);
    void clearTabNavigationArtifacts(tabId);
  });
}

if (typeof chrome !== 'undefined' && chrome.tabs && chrome.tabs.onUpdated) {
  chrome.tabs.onUpdated.addListener((tabId, changeInfo) => {
    if (changeInfo.url) {
      void clearFormFrames(tabId);
    }
  });
}

function formatErrorMessage(err: unknown, fallback: string): string {
  if (err && typeof err === 'object' && 'issues' in err && Array.isArray((err as any).issues)) {
    const firstMsg = (err as { issues: Array<{ message?: string }> }).issues
      .map((i) => i.message)
      .filter(Boolean)
      .join('; ');
    if (firstMsg) return firstMsg;
  }
  return err instanceof Error && err.message ? err.message : String(err || fallback);
}

function reply(sendResponse: (response?: any) => void, payload: unknown): void {
  try {
    sendResponse(payload);
  } catch {
    // Ignore errors when sender port closed before response
  }
}

function getErrorCode(err: unknown): string | undefined {
  return err instanceof ExtensionApiError ? err.errorCode : undefined;
}

const inFlightFormFrameSyncs = new Map<number, Promise<void>>();

async function syncRegisteredFormFrame(
  tabId: number,
  frameUrl: string | undefined,
  gate: { isJobApplicationForm?: boolean; isAuthWall?: boolean } | undefined,
): Promise<void> {
  if (!gate?.isJobApplicationForm && !gate?.isAuthWall) return;
  if (inFlightFormFrameSyncs.has(tabId)) return;

  const existing = await getTabState(tabId);
  const existingBaseUrl = existing?.url?.split('#')[0] || '';
  const nextBaseUrl = frameUrl?.split('#')[0] || '';
  const sameUrl = Boolean(existingBaseUrl && nextBaseUrl && existingBaseUrl === nextBaseUrl);
  const alreadyDetected = Boolean(
    existing?.autofill?.gate?.isJobApplicationForm || existing?.autofill?.gate?.isAuthWall,
  );
  if (alreadyDetected && (sameUrl || !nextBaseUrl)) {
    return;
  }

  const syncPromise = handleScanTabAutofill(tabId)
    .then(() => undefined)
    .catch(() => undefined)
    .finally(() => {
      inFlightFormFrameSyncs.delete(tabId);
    });
  inFlightFormFrameSyncs.set(tabId, syncPromise);
  await syncPromise;
}

// Relay messages from Side Panel or Content Scripts with strict MV3 sender boundaries
export function handleRuntimeMessage(
  request: any,
  _sender: chrome.runtime.MessageSender,
  sendResponse: (response?: any) => void,
): boolean {
  if (!request || typeof request.type !== 'string') {
    return false;
  }

  const runtimeId = typeof chrome !== 'undefined' ? chrome.runtime?.id : undefined;
  if (runtimeId && _sender?.id && _sender.id !== runtimeId) {
    return false;
  }

  if (request.type === 'PING') {
    sendResponse({ status: 'PONG' });
    return false;
  }

  if (UI_PRIVILEGED_MESSAGES.has(request.type) && _sender?.tab) {
    sendResponse({ success: false, error: 'Unauthorized sender context' });
    return false;
  }

  if (CONTENT_SCRIPT_MESSAGES.has(request.type) && !_sender?.tab?.id) {
    sendResponse({ success: false, error: 'Missing content-script tab context' });
    return false;
  }

  if (request.type === 'BYOK_GET_STATUS') {
    getExtensionByokStatus()
      .then((res) => sendResponse({ success: true, data: res }))
      .catch((err) =>
        sendResponse({
          success: false,
          error: formatErrorMessage(err, 'Failed to read API key status'),
        }),
      );
    return true;
  }

  if (request.type === 'BYOK_SAVE_AND_UNLOCK') {
    hasStoredAuthToken()
      .then((authed) => {
        if (!authed) {
          throw new Error('Sign in before saving a browser AI key.');
        }
        return saveAndUnlockExtensionByok(request.credentials, request.passphrase);
      })
      .then((res) => sendResponse({ success: true, data: res }))
      .catch((err) =>
        sendResponse({
          success: false,
          error: formatErrorMessage(err, 'Failed to encrypt API key'),
        }),
      );
    return true;
  }

  if (request.type === 'BYOK_SAVE_DEVICE_AND_UNLOCK') {
    hasStoredAuthToken()
      .then((authed) => {
        if (!authed) {
          throw new Error('Sign in before saving a browser AI key.');
        }
        return saveDeviceBoundExtensionByok(request.credentials);
      })
      .then((res) => sendResponse({ success: true, data: res }))
      .catch((err) =>
        sendResponse({
          success: false,
          error: formatErrorMessage(err, 'Failed to store encrypted API key'),
        }),
      );
    return true;
  }

  if (request.type === 'BYOK_VERIFY_KEY') {
    Promise.resolve()
      .then(() =>
        authorizedExtensionFetch<ByokVerifyResponse>(
          '/ai/verify-key',
          {
            method: 'POST',
            headers: {
              [BYOK_HEADER_NAME]: encodeByokHeader(request.credentials),
            },
          },
          { requireAuth: true },
        ),
      )
      .then((res) => reply(sendResponse, { success: true, data: res }))
      .catch((err) =>
        reply(sendResponse, {
          success: false,
          error: formatErrorMessage(err, 'API key verification failed'),
          errorCode: getErrorCode(err),
        }),
      );
    return true;
  }

  if (request.type === 'GET_READINESS_STATUS') {
    (async (): Promise<ExtensionReadinessStatus> => {
      const [localRes, byok] = await Promise.all([
        readLocalAuthStorage(),
        getExtensionByokStatus(),
      ]);
      const hasAuth = Boolean(localRes.accessToken?.trim() || localRes.refreshToken?.trim());
      const storedUser =
        hasAuth && localRes.userId && localRes.userEmail
          ? { id: localRes.userId, email: localRes.userEmail }
          : null;
      let readiness: OnboardingReadiness | null = null;
      if (hasAuth) {
        readiness = await authorizedExtensionFetch<OnboardingReadiness>(
          '/profile/readiness',
          { method: 'GET' },
          { requireAuth: true },
        ).catch(() => null);
      }
      return {
        authenticated: Boolean(hasAuth && storedUser),
        user: storedUser,
        readiness,
        byok,
      };
    })()
      .then((res) => reply(sendResponse, { success: true, data: res }))
      .catch((err) =>
        reply(sendResponse, {
          success: false,
          error: formatErrorMessage(err, 'Failed to load onboarding readiness'),
        }),
      );
    return true;
  }

  if (request.type === 'BYOK_UNLOCK') {
    unlockExtensionByok(request.passphrase)
      .then((res) => sendResponse({ success: true, data: res }))
      .catch((err) =>
        sendResponse({
          success: false,
          error: formatErrorMessage(err, 'Incorrect passphrase'),
        }),
      );
    return true;
  }

  if (request.type === 'BYOK_LOCK') {
    lockExtensionByokVault()
      .then((res) => sendResponse({ success: true, data: res }))
      .catch((err) =>
        sendResponse({
          success: false,
          error: formatErrorMessage(err, 'Failed to lock API key'),
        }),
      );
    return true;
  }

  if (request.type === 'BYOK_DELETE') {
    deleteExtensionByokVault()
      .then((res) => sendResponse({ success: true, data: res }))
      .catch((err) =>
        sendResponse({
          success: false,
          error: formatErrorMessage(err, 'Failed to delete API key'),
        }),
      );
    return true;
  }

  if (request.type === 'LOGOUT') {
    logoutSession()
      .then(() => sendResponse({ success: true }))
      .catch((err) =>
        sendResponse({
          success: false,
          error: formatErrorMessage(err, 'Failed to sign out cleanly'),
        }),
      );
    return true;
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
          tailoredMaterials: keepSaveResult ? (existing?.tailoredMaterials ?? null) : null,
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
    if ((_sender.frameId ?? 0) !== 0) {
      sendResponse({ success: false, error: 'Subframe cannot mutate top-level job detection' });
      return false;
    }
    const tabId = _sender.tab!.id!;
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
          tailoredMaterials: keepSaveResult ? (existing?.tailoredMaterials ?? null) : null,
          error: null,
        });

        if (isJob && job) {
          await saveJobBreadcrumb(tabId, job);
          if (!keepSaveResult) {
            try {
              await handleCheckStatus(tabId, job);
            } catch (lookupErr) {
              console.warn(
                '[runglane] Background job lookup failed:',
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
    const tabId = _sender.tab!.id!;
    const frameId = _sender.frameId ?? 0;
    registerFormFrame(tabId, frameId)
      .then(() => {
        sendResponse({ success: true });
        void syncRegisteredFormFrame(tabId, request.url, request.gate);
      })
      .catch((err) =>
        sendResponse({
          success: false,
          error: formatErrorMessage(err, 'Failed to register form frame'),
        }),
      );
    return true;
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
          error: formatErrorMessage(err, 'Failed to scan application form'),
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
          error: formatErrorMessage(err, 'Failed to execute autofill'),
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
          error: formatErrorMessage(err, 'Failed to load field options'),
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
          error: formatErrorMessage(err, 'Failed to undo autofill'),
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
          errorCode: getErrorCode(err),
        }),
      );
    return true;
  }

  if (request.type === 'FORM_SUBMISSION_CAPTURED') {
    const tabId = _sender.tab!.id!;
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
    clearCachedAutofillBundle()
      .then(() => sendResponse({ success: true }))
      .catch((err) =>
        sendResponse({
          success: false,
          error: formatErrorMessage(err, 'Failed to clear autofill cache'),
        }),
      );
    return true;
  }

  if (request.type === 'RESET_ACCOUNT_SESSION') {
    Promise.all([
      clearCachedAutofillBundle(),
      lockExtensionByokVault(),
      typeof chrome !== 'undefined' && chrome.storage?.local?.remove
        ? chrome.storage.local.remove(['rankingQuotaResetAt'])
        : Promise.resolve(),
      request.clearAllTabs ? clearAllSessionState() : Promise.resolve(),
    ])
      .then(() => sendResponse({ success: true }))
      .catch((err) =>
        sendResponse({
          success: false,
          error: formatErrorMessage(err, 'Failed to reset account session'),
        }),
      );
    return true;
  }

  if (request.type === 'PROFILE_PAGE_UPDATED') {
    if ((_sender.frameId ?? 0) !== 0) {
      sendResponse({ success: false, error: 'Subframe cannot mutate top-level profile detection' });
      return false;
    }
    const tabId = _sender.tab!.id!;
    const profileDetection = request.data as ExtensionProfileDetectionResult;
    setTabState(tabId, {
      url: request.url || _sender.tab?.url,
      profileDetection,
      ...(!profileDetection?.isProfilePage ? { outreachResolve: null, outreachError: null } : {}),
    })
      .then(async () => {
        if (profileDetection?.isProfilePage && profileDetection.profile) {
          await handleResolveProfile(tabId, profileDetection.profile);
        }
      })
      .then(() => sendResponse({ success: true }))
      .catch((err) =>
        sendResponse({
          success: false,
          error: formatErrorMessage(err, 'Failed to update profile context'),
        }),
      );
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
          errorCode: getErrorCode(err),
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
      .catch((err) =>
        sendResponse({
          success: false,
          error: formatErrorMessage(err, 'Failed to load feedback configuration'),
        }),
      );
    return true;
  }

  if (request.type === 'LOAD_TAILORED_MATERIALS') {
    handleLoadTailoredMaterials(request.tabId, request.jobId)
      .then((res) => sendResponse({ success: true, data: res }))
      .catch((err) =>
        sendResponse({
          success: false,
          error: formatErrorMessage(err, 'Failed to load saved application materials'),
          errorCode: getErrorCode(err),
        }),
      );
    return true;
  }

  if (request.type === 'GENERATE_TAILORED_MATERIAL') {
    handleGenerateTailoredMaterial(request.tabId, request.jobId, request.materialKey, {
      regenerate: request.regenerate,
      input: request.input,
    })
      .then((res) => sendResponse({ success: true, data: res }))
      .catch((err) =>
        sendResponse({
          success: false,
          error: formatErrorMessage(err, 'Failed to generate application material'),
          errorCode: getErrorCode(err),
        }),
      );
    return true;
  }

  if (request.type === 'DOWNLOAD_TAILORED_PDF') {
    handleDownloadTailoredPdf(request.jobId, request.materialKey)
      .then((res) => sendResponse({ success: true, data: res }))
      .catch((err) =>
        sendResponse({
          success: false,
          error: formatErrorMessage(err, 'Failed to download PDF'),
          errorCode: getErrorCode(err),
        }),
      );
    return true;
  }

  return false;
}

if (typeof chrome !== 'undefined' && chrome.runtime && chrome.runtime.onMessage) {
  chrome.runtime.onMessage.addListener(handleRuntimeMessage);
}

function isAllowedExternalOrigin(senderOrigin?: string): boolean {
  if (!senderOrigin) return false;
  try {
    const exp = new URL(new URL(getWebBaseUrl()).origin);
    const act = new URL(new URL(senderOrigin).origin);
    if (act.origin === exp.origin) {
      return true;
    }
    // In local builds (loopback web URL), allow only explicit web ports on localhost / 127.0.0.1
    const loopbackHosts = new Set(['localhost', '127.0.0.1']);
    const allowedLocalPorts = new Set([exp.port || '80', '5173', '5174']);
    if (exp.protocol === 'http:' && loopbackHosts.has(exp.hostname)) {
      return (
        exp.protocol === act.protocol &&
        loopbackHosts.has(act.hostname) &&
        allowedLocalPorts.has(act.port || '80')
      );
    }
    return false;
  } catch {
    return false;
  }
}

/**
 * Handles external messages strictly from the pinned web application origin
 * (configured via manifest externally_connectable).
 */
export function handleExternalRuntimeMessage(
  request: any,
  sender: chrome.runtime.MessageSender,
  sendResponse: (response?: any) => void,
): boolean {
  if (!request || typeof request.type !== 'string') {
    return false;
  }

  const senderOrigin =
    sender?.origin ||
    (sender?.url
      ? (() => {
          try {
            return new URL(sender.url).origin;
          } catch {
            return '';
          }
        })()
      : '');

  if (!isAllowedExternalOrigin(senderOrigin)) {
    sendResponse({ success: false, error: 'Unauthorized web origin' });
    return false;
  }

  if (request.type === 'PING_EXTENSION') {
    const version =
      typeof chrome !== 'undefined' ? chrome.runtime?.getManifest?.()?.version || '1.0.0' : '1.0.0';
    sendResponse({ success: true, data: { installed: true, version } });
    return false;
  }

  if (request.type === 'CONNECT_EXTENSION_WITH_CODE') {
    if (typeof request.code !== 'string') {
      sendResponse({ success: false, error: 'Missing extension handoff code' });
      return false;
    }
    exchangeExtensionCode(request.code, senderOrigin)
      .then((user) => sendResponse({ success: true, data: user }))
      .catch((err) =>
        sendResponse({
          success: false,
          error: formatErrorMessage(err, 'Failed to connect extension'),
        }),
      );
    return true;
  }

  if (request.type === 'SYNC_EXTENSION_BYOK') {
    syncExtensionByokFromWeb(request.payload)
      .then((status) => sendResponse({ success: true, data: status }))
      .catch((err) =>
        sendResponse({
          success: false,
          error: formatErrorMessage(err, 'Failed to sync AI key to extension'),
        }),
      );
    return true;
  }

  return false;
}

if (typeof chrome !== 'undefined' && chrome.runtime && chrome.runtime.onMessageExternal) {
  chrome.runtime.onMessageExternal.addListener(handleExternalRuntimeMessage);
}
