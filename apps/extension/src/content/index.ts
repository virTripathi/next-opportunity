import { detectJobPage } from './detector';
import { detectProfilePage } from './profile-detector';
import { injectDraftIntoComposer } from './injector';
import { attachSendClickObserver } from './send-observer';
import { extractDomSnapshotFromDocument } from '../utils/dom-snapshot';
import {
  applyFrameAutofillAsync,
  collectFrameSubmittedAnswers,
  hasScannedAutofillControls,
  loadFrameFieldOptions,
  markFrameProposalOrigins,
  scanFrameForAutofill,
  undoFrameAutofill,
} from './autofill/autofill-controller';
import { isSubmitActionButton } from './autofill/submit-capture';
import { detectJobApplicationForm } from './autofill/form-gate';

export { extractDomSnapshotFromDocument as captureDomSnapshot };

let lastJobSig: string | null = null;
let lastGateSig: string | null = null;
let lastProfileSig: string | null = null;
let lastSubmitCaptureAt = 0;
let changeDebounceTimer: any = null;

function dispatchFormSubmitCapture(formEl?: HTMLFormElement | null): void {
  if (typeof chrome === 'undefined' || !chrome.runtime || !chrome.runtime.id) return;
  if (!hasScannedAutofillControls()) return;
  if (formEl && typeof formEl.checkValidity === 'function' && !formEl.checkValidity()) {
    return;
  }

  const now = Date.now();
  if (now - lastSubmitCaptureAt < 1500) {
    return;
  }

  const answers = collectFrameSubmittedAnswers();
  if (answers.length === 0) return;

  lastSubmitCaptureAt = now;
  const pageDet = window === window.top ? detectJobPage(document, window.location.href) : null;

  chrome.runtime.sendMessage(
    {
      type: 'FORM_SUBMISSION_CAPTURED',
      payload: {
        answers,
        jobUrl: window.location.href,
        jobTitle: pageDet?.job?.title || document.title || undefined,
        company: pageDet?.job?.company || undefined,
        capturedAt: now,
      },
    },
    () => {
      void chrome.runtime.lastError;
    },
  );
}

export function computeJobSignature(result: ReturnType<typeof detectJobPage>): string {
  if (!result.isJobPage || !result.job) return 'NOT_JOB';
  const j = result.job;
  const desc = (j.description || '').trim();
  const descHead = desc.slice(0, 80);
  const descTail = desc.length > 80 ? desc.slice(-40) : '';
  return `${j.sourceJobId || ''}|${j.canonicalUrl}|${j.applyUrl || ''}|${j.title}|${j.company}|${desc.length}:${descHead}:${descTail}`;
}

function computeProfileSignature(result: ReturnType<typeof detectProfilePage>): string {
  if (!result.isProfilePage || !result.profile) return 'NOT_PROFILE';
  const p = result.profile;
  return `${p.platform}|${p.profileUrl}|${p.fullName}|${p.company || ''}|${p.connectionDegree || ''}`;
}

export function notifyJobIfChanged(): void {
  if (typeof chrome === 'undefined' || !chrome.runtime || !chrome.runtime.id) {
    return;
  }

  try {
    const currentUrl = window.location.href;

    // Top-frame job-posting detection
    if (window === window.top) {
      const result = detectJobPage(document, currentUrl);
      const newSig = computeJobSignature(result);

      if (newSig !== lastJobSig) {
        lastJobSig = newSig;
        chrome.runtime.sendMessage(
          {
            type: 'JOB_PAGE_UPDATED',
            data: result,
            url: currentUrl,
          },
          () => {
            void chrome.runtime.lastError;
          },
        );
      }
    }

    // Zero-token local job-application form gate across top + iframes
    const gate = detectJobApplicationForm(document, currentUrl);
    const gateSig = `${currentUrl}|${gate.isJobApplicationForm}|${gate.isAuthWall}|${gate.atsPlatform}|${gate.score}`;
    if (gateSig !== lastGateSig) {
      lastGateSig = gateSig;
      if (gate.isJobApplicationForm || gate.isAuthWall) {
        chrome.runtime.sendMessage(
          {
            type: 'REGISTER_FORM_FRAME',
            url: currentUrl,
            gate,
          },
          () => {
            void chrome.runtime.lastError;
          },
        );
      }
    }

    // Top-frame profile detection
    if (window === window.top) {
      const profileResult = detectProfilePage(document, currentUrl);
      const newProfileSig = computeProfileSignature(profileResult);
      if (newProfileSig !== lastProfileSig) {
        lastProfileSig = newProfileSig;
        chrome.runtime.sendMessage({
          type: 'PROFILE_PAGE_UPDATED',
          data: profileResult,
          url: currentUrl,
        });
      }
    }
  } catch {
    // Avoid unhandled errors in content script
  }
}

function scheduleJobCheck(delay = 250): void {
  if (changeDebounceTimer) {
    clearTimeout(changeDebounceTimer);
  }
  changeDebounceTimer = setTimeout(() => {
    notifyJobIfChanged();
  }, delay);
}

// Listen for messages from popup, side panel, or background service worker
if (typeof chrome !== 'undefined' && chrome.runtime && chrome.runtime.onMessage) {
  chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
    if (message?.type === 'CHECK_PAGE') {
      try {
        const currentUrl = window.location.href;
        const result = detectJobPage(document, currentUrl);
        const profileDetection = detectProfilePage(document, currentUrl);
        lastJobSig = computeJobSignature(result);
        lastProfileSig = computeProfileSignature(profileDetection);
        sendResponse({
          success: true,
          data: result,
          profileDetection,
        });
      } catch (err: any) {
        sendResponse({
          success: false,
          error: err.message || 'Failed to analyze page',
        });
      }
      return false;
    }

    if (message?.type === 'CAPTURE_DOM_SNAPSHOT') {
      try {
        const snapshot = extractDomSnapshotFromDocument();
        sendResponse({ success: true, data: snapshot });
      } catch (err: any) {
        sendResponse({
          success: false,
          error: err.message || 'Failed to capture DOM snapshot',
        });
      }
      return false;
    }

    if (message?.type === 'SCAN_APPLICATION_FORM') {
      try {
        const output = scanFrameForAutofill(
          document,
          window.location.href,
          message.frameId ?? 0,
          message.bundle ?? null,
          {
            hasJobBreadcrumb: Boolean(message.hasJobBreadcrumb),
            manualOverride: Boolean(message.manualOverride),
          },
        );
        sendResponse({
          success: true,
          data: {
            ...output,
            frameOrigin: window.location.origin,
          },
        });
      } catch (err: any) {
        sendResponse({
          success: false,
          error: err.message || 'Failed to scan application form',
        });
      }
      return false;
    }

    if (message?.type === 'EXECUTE_AUTOFILL') {
      applyFrameAutofillAsync(message.instructions || [])
        .then((report) => sendResponse({ success: true, data: report }))
        .catch((err: any) =>
          sendResponse({
            success: false,
            error: err?.message || 'Failed to execute autofill',
          }),
        );
      return true;
    }

    if (message?.type === 'LOAD_FIELD_OPTIONS') {
      loadFrameFieldOptions(String(message.fieldKey || ''))
        .then((options) => sendResponse({ success: true, data: { options } }))
        .catch((err: any) =>
          sendResponse({
            success: false,
            error: err?.message || 'Failed to load field options',
          }),
        );
      return true;
    }

    if (message?.type === 'UNDO_AUTOFILL') {
      try {
        const restored = undoFrameAutofill();
        sendResponse({ success: true, data: { restored } });
      } catch (err: any) {
        sendResponse({
          success: false,
          error: err.message || 'Failed to undo autofill',
        });
      }
      return false;
    }

    if (message?.type === 'MARK_PROPOSAL_ORIGINS') {
      try {
        markFrameProposalOrigins(message.origins || {});
        sendResponse({ success: true });
      } catch (err: any) {
        sendResponse({
          success: false,
          error: err.message || 'Failed to update proposal origins',
        });
      }
      return false;
    }

    if (message?.type === 'INJECT_OUTREACH_DRAFT') {
      try {
        const text = typeof message.text === 'string' ? message.text : '';
        const res = injectDraftIntoComposer(document, text);
        sendResponse({ success: res.injected, data: res, error: res.error });
      } catch (err: any) {
        sendResponse({
          success: false,
          error: err.message || 'Failed to insert draft into composer',
        });
      }
      return false;
    }

    return false;
  });
}

// Setup SPA navigation, passive Send-click detection, and DOM mutation observers
if (typeof window !== 'undefined' && typeof document !== 'undefined') {
  scheduleJobCheck(400);

  attachSendClickObserver(document, (observed) => {
    if (typeof chrome !== 'undefined' && chrome.runtime && chrome.runtime.id) {
      chrome.runtime.sendMessage({
        type: 'OUTREACH_SEND_OBSERVED',
        kind: observed.kind,
        profile: observed.profile,
        url: window.location.href,
      });
    }
  });
  window.addEventListener('popstate', () => scheduleJobCheck(150), { passive: true });
  window.addEventListener('hashchange', () => scheduleJobCheck(150), { passive: true });

  try {
    const originalPushState = history.pushState;
    if (originalPushState) {
      history.pushState = function (...args) {
        const res = originalPushState.apply(this, args);
        scheduleJobCheck(150);
        return res;
      };
    }

    const originalReplaceState = history.replaceState;
    if (originalReplaceState) {
      history.replaceState = function (...args) {
        const res = originalReplaceState.apply(this, args);
        scheduleJobCheck(150);
        return res;
      };
    }
  } catch {
    // Sandbox or strict environment fallback
  }

  document.addEventListener(
    'submit',
    (e) => {
      const formEl = (e.target as HTMLFormElement | null) || null;
      dispatchFormSubmitCapture(formEl);
    },
    true,
  );
  document.addEventListener(
    'click',
    (e) => {
      const target = e.target as HTMLElement | null;
      if (!target) return;
      if (isSubmitActionButton(target)) {
        const formEl = target.closest('form');
        dispatchFormSubmitCapture(formEl);
      }
      if (
        target.closest(
          '[data-occludable-job-id], [data-job-id], .job-card-container, a[href*="/jobs/view/"], .jobs-search-results__list-item',
        )
      ) {
        scheduleJobCheck(100);
        setTimeout(() => scheduleJobCheck(400), 400);
        setTimeout(() => scheduleJobCheck(900), 900);
      }
    },
    true,
  );

  if (typeof MutationObserver !== 'undefined' && document.body) {
    const observer = new MutationObserver(() => {
      scheduleJobCheck(300);
    });
    observer.observe(document.body, {
      childList: true,
      subtree: true,
    });
  }
}
