import { detectJobPage } from './detector';
import { extractDomSnapshotFromDocument } from '../utils/dom-snapshot';

export { extractDomSnapshotFromDocument as captureDomSnapshot };

// Listen for messages from popup or background service worker
if (typeof chrome !== 'undefined' && chrome.runtime && chrome.runtime.onMessage) {
  chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
    if (message?.type === 'CHECK_PAGE') {
      try {
        const result = detectJobPage(document, window.location.href);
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
