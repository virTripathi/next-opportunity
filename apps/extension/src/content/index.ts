import { detectJobPage } from './detector';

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
    }
    return true; // Keep message channel open for async response
  });
}
