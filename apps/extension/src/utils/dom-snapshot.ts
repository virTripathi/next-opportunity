import { MissedJobDomSnapshot } from '@next-opportunity/shared-types';

/**
 * Self-contained DOM extraction function.
 * Must not reference outer scope so it can be serialized and executed
 * by chrome.scripting.executeScript in any tab context.
 */
export function extractDomSnapshotFromDocument(): MissedJobDomSnapshot {
  const clone = document.documentElement.cloneNode(true) as HTMLElement;
  clone
    .querySelectorAll(
      'script:not([type="application/ld+json"]), style, svg, img, iframe, noscript, canvas, video, audio, input[type="password"], input[type="hidden"]',
    )
    .forEach((el) => el.remove());

  clone.querySelectorAll('input').forEach((el) => {
    el.removeAttribute('value');
  });
  clone.querySelectorAll('textarea').forEach((el) => {
    el.textContent = '';
  });
  clone.querySelectorAll('option[selected]').forEach((el) => {
    el.removeAttribute('selected');
  });
  clone.querySelectorAll('*').forEach((el) => {
    for (const attr of Array.from(el.attributes)) {
      const attrName = attr.name.toLowerCase();
      const attrVal = attr.value || '';
      if (
        (attrName.startsWith('data-') &&
          /token|secret|auth|csrf|session|key|jwt|nonce/i.test(attrName)) ||
        /^eyJ[a-zA-Z0-9_-]+\.[a-zA-Z0-9_-]+\.[a-zA-Z0-9_-]+$/.test(attrVal.trim()) ||
        /^Bearer\s+/i.test(attrVal.trim())
      ) {
        el.removeAttribute(attr.name);
      }
    }
  });

  const jsonLdScripts: string[] = [];
  document.querySelectorAll('script[type="application/ld+json"]').forEach((s) => {
    if (s.textContent?.trim()) {
      jsonLdScripts.push(s.textContent.trim());
    }
  });

  const headings = Array.from(document.querySelectorAll('h1, h2, h3'))
    .map((h) => (h.textContent || '').trim())
    .filter((t) => t.length > 0)
    .slice(0, 15);

  return {
    htmlSnippet: clone.outerHTML.slice(0, 80000),
    pageTitle: document.title || '',
    pageUrl: window.location.href,
    detectedHeadings: headings,
    jsonLdScripts,
    capturedAt: new Date().toISOString(),
  };
}

/**
 * Robust snapshot capture for extension UI (SidePanel / Popup).
 * 1. Primary: chrome.scripting.executeScript (works without prior content-script injection).
 * 2. Fallback: chrome.tabs.sendMessage (CAPTURE_DOM_SNAPSHOT).
 */
export async function captureTabDomSnapshot(
  targetTabId?: number,
): Promise<MissedJobDomSnapshot | undefined> {
  if (typeof chrome === 'undefined') return undefined;

  let tabId = targetTabId;
  if (!tabId && chrome.tabs) {
    try {
      const [tab] = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
      tabId = tab?.id;
      if (!tabId) {
        const [fallback] = await chrome.tabs.query({ active: true, currentWindow: true });
        tabId = fallback?.id;
      }
    } catch {
      // Ignore tab query failure
    }
  }

  if (!tabId) return undefined;

  // 1. Primary: executeScript runs directly inside the target tab
  if (chrome.scripting?.executeScript) {
    try {
      const results = await chrome.scripting.executeScript({
        target: { tabId },
        func: extractDomSnapshotFromDocument,
      });
      if (results && results[0]?.result) {
        return results[0].result as MissedJobDomSnapshot;
      }
    } catch {
      // If scripting is restricted or blocked on this URL, fall through to tabs.sendMessage
    }
  }

  // 2. Fallback: message existing content script
  if (chrome.tabs?.sendMessage) {
    try {
      const res = await new Promise<any>((resolve) => {
        chrome.tabs.sendMessage(tabId, { type: 'CAPTURE_DOM_SNAPSHOT' }, (response) => {
          if (chrome.runtime.lastError) {
            resolve(undefined);
          } else {
            resolve(response);
          }
        });
      });
      if (res?.success && res.data) {
        return res.data;
      }
    } catch {
      return undefined;
    }
  }

  return undefined;
}
