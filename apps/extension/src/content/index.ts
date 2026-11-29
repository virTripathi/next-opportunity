import { detectJobPage } from './detector';
import { detectProfilePage } from './profile-detector';
import { injectDraftIntoComposer } from './injector';
import { attachSendClickObserver } from './send-observer';
import { extractDomSnapshotFromDocument } from '../utils/dom-snapshot';

export { extractDomSnapshotFromDocument as captureDomSnapshot };

let lastJobSig: string | null = null;
let lastProfileSig: string | null = null;
let changeDebounceTimer: any = null;

function computeJobSignature(result: ReturnType<typeof detectJobPage>): string {
  if (!result.isJobPage || !result.job) return 'NOT_JOB';
  const j = result.job;
  return `${j.sourceJobId || ''}|${j.canonicalUrl}|${j.title}|${j.company}`;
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
    const result = detectJobPage(document, currentUrl);
    const newSig = computeJobSignature(result);

    if (newSig !== lastJobSig) {
      lastJobSig = newSig;
      chrome.runtime.sendMessage({
        type: 'JOB_PAGE_UPDATED',
        data: result,
        url: currentUrl,
      });
    }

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
    } else if (message?.type === 'CAPTURE_DOM_SNAPSHOT') {
      try {
        const snapshot = extractDomSnapshotFromDocument();
        sendResponse({ success: true, data: snapshot });
      } catch (err: any) {
        sendResponse({
          success: false,
          error: err.message || 'Failed to capture DOM snapshot',
        });
      }
    } else if (message?.type === 'INJECT_OUTREACH_DRAFT') {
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
    }
    return true;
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
    'click',
    (e) => {
      const target = e.target as HTMLElement | null;
      if (!target) return;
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
    { passive: true },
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
