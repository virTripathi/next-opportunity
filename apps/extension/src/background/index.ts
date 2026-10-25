// Service worker for Next-Opportunity Browser Companion (Manifest V3)

chrome.runtime.onInstalled.addListener(async () => {
  // Set default settings
  const current = await chrome.storage.local.get(['apiUrl', 'authToken']);
  if (!current.apiUrl) {
    await chrome.storage.local.set({ apiUrl: 'http://localhost:3000' });
  }
});

// Relay messages if needed or listen for badge updates
chrome.runtime.onMessage.addListener((request, _sender, sendResponse) => {
  if (request.type === 'PING') {
    sendResponse({ status: 'PONG' });
  }
  return true;
});
