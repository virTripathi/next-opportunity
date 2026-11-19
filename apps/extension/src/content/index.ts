import { detectJobPage } from './detector';
import { extractDomSnapshotFromDocument } from '../utils/dom-snapshot';

export { extractDomSnapshotFromDocument as captureDomSnapshot };

let lastJobSig: string | null = null;
let changeDebounceTimer: any = null;

function computeJobSignature(result: ReturnType<typeof detectJobPage>): string {
  if (!result.isJobPage || !result.job) return 'NOT_JOB';
  const j = result.job;
  return `${j.sourceJobId || ''}|${j.canonicalUrl}|${j.title}|${j.company}`;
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
        const result = detectJobPage(document, window.location.href);
        lastJobSig = computeJobSignature(result);
        sendResponse({ success: true, data: result });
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
    }
    return true; // Keep message channel open for async response
  });
}

// Setup SPA navigation and DOM mutation listeners for active page updates (LinkedIn, Greenhouse, etc.)
if (typeof window !== 'undefined' && typeof document !== 'undefined') {
  // 1. Initial check when content script loads
  scheduleJobCheck(400);

  // 2. Listen for browser back/forward and hash changes
  window.addEventListener('popstate', () => scheduleJobCheck(150), { passive: true });
  window.addEventListener('hashchange', () => scheduleJobCheck(150), { passive: true });

  // 3. Wrap history methods to catch in-page SPA pushState / replaceState navigation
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

  // 4. Click delegation for job card selection in split-view lists (e.g. LinkedIn search results)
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

  // 5. Observe DOM mutations when SPA replaces or updates the job details view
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
