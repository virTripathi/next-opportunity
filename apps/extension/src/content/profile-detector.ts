import {
  ConnectionDegree,
  ExtensionProfileDetectionResult,
  ExtractedProfileData,
} from '@next-opportunity/shared-types';

const X_SYSTEM_SEGMENTS = new Set([
  'home',
  'explore',
  'notifications',
  'messages',
  'search',
  'settings',
  'i',
  'compose',
  'login',
  'signup',
  'tos',
  'privacy',
]);

export function detectProfilePage(
  document: Document,
  pageUrl: string,
): ExtensionProfileDetectionResult {
  if (!pageUrl) {
    return { isProfilePage: false, profile: null };
  }

  try {
    const parsed = new URL(pageUrl);
    const host = parsed.hostname
      .toLowerCase()
      .replace(/^www\./, '')
      .replace(/^m\./, '');

    if (host.includes('linkedin.com')) {
      const liMatch = parsed.pathname.match(/^\/in\/([a-zA-Z0-9_-]+)/i);
      if (liMatch) {
        return {
          isProfilePage: true,
          profile: extractLinkedInProfile(document, liMatch[1].toLowerCase()),
        };
      }
    }

    if (host === 'x.com' || host === 'twitter.com') {
      const parts = parsed.pathname.split('/').filter(Boolean);
      const handle = parts[0]?.toLowerCase();
      if (handle && !X_SYSTEM_SEGMENTS.has(handle) && parts.length <= 2) {
        if (
          parts.length === 1 ||
          ['with_replies', 'highlights', 'media', 'likes'].includes(parts[1])
        ) {
          return {
            isProfilePage: true,
            profile: extractXProfile(document, handle),
          };
        }
      }
    }
  } catch {
    return { isProfilePage: false, profile: null };
  }

  return { isProfilePage: false, profile: null };
}

function extractLinkedInProfile(document: Document, handle: string): ExtractedProfileData {
  const profileUrl = `https://www.linkedin.com/in/${handle}`;

  const h1 =
    document.querySelector('main h1') ||
    document.querySelector('.pv-text-details__left-panel h1') ||
    document.querySelector('h1');

  let fullName = h1?.textContent?.trim() || '';
  if (!fullName && document.title) {
    const cleaned = document.title.replace(/^\(\d+\+?\)\s*/, '').trim();
    fullName = cleaned.split('|')[0]?.trim() || handle;
  }

  const topCard =
    h1?.closest('section') ||
    document.querySelector('.pv-top-card') ||
    document.querySelector('main');

  const headlineEl =
    topCard?.querySelector('.text-body-medium.break-words') ||
    topCard?.querySelector('[data-generated-suggestion-target]') ||
    topCard?.querySelector('.pv-text-details__left-panel .text-body-medium');

  const headline = headlineEl?.textContent?.trim() || null;

  let company: string | null = null;
  const currentCompanyBtn = topCard?.querySelector('button[aria-label*="Current company" i]');
  if (currentCompanyBtn) {
    const label = currentCompanyBtn.getAttribute('aria-label') || '';
    const match = label.match(/Current company:\s*([^.]+)/i);
    company = match?.[1]?.trim() || currentCompanyBtn.textContent?.trim() || null;
  }

  if (!company) {
    const expSection =
      document.querySelector('#experience')?.closest('section') ||
      document.querySelector('section[data-view-name="profile-card"]');
    const expCompanyEl = expSection?.querySelector('a[href*="/company/"] span[aria-hidden="true"]');
    const txt = expCompanyEl?.textContent?.trim();
    if (txt) company = txt;
  }

  if (!company && headline) {
    const atMatch = headline.match(/\b(?:at|@)\s+([^|•·,\n]+)$/i);
    if (atMatch) {
      company = atMatch[1].trim();
    }
  }

  const distText = (
    topCard?.querySelector('.dist-value')?.textContent ||
    topCard?.querySelector('.distance-badge')?.textContent ||
    topCard?.querySelector('[aria-label*="degree connection" i]')?.getAttribute('aria-label') ||
    topCard?.querySelector('.pvs-profile-actions')?.textContent ||
    ''
  ).toLowerCase();

  const buttons = Array.from(topCard?.querySelectorAll('button, a') ?? []);
  const buttonTexts = buttons.map((b) =>
    `${b.getAttribute('aria-label') || ''} ${b.textContent || ''}`.toLowerCase().trim(),
  );

  const hasConnectButton = buttonTexts.some(
    (t) => t === 'connect' || t.startsWith('invite ') || t.includes('connect with'),
  );
  const hasMessageButton = buttonTexts.some((t) => t === 'message' || t.startsWith('message '));
  const isPending = buttonTexts.some((t) => t === 'pending' || t.startsWith('pending'));

  let connectionDegree: ConnectionDegree = 'unknown';
  if (distText.includes('1st') || (hasMessageButton && !hasConnectButton && !isPending)) {
    connectionDegree = '1st';
  } else if (isPending) {
    connectionDegree = 'pending';
  } else if (distText.includes('2nd')) {
    connectionDegree = '2nd';
  } else if (distText.includes('3rd')) {
    connectionDegree = '3rd';
  }

  return {
    platform: 'linkedin',
    profileUrl,
    externalHandle: handle,
    fullName: fullName || handle,
    headline,
    company,
    connectionDegree,
    hasConnectButton,
    hasMessageButton,
  };
}

function extractXProfile(document: Document, handle: string): ExtractedProfileData {
  const profileUrl = `https://x.com/${handle}`;
  const userNameEl = document.querySelector('[data-testid="UserName"]');
  const rawName = userNameEl?.querySelector('span')?.textContent?.trim() || '';
  const bio =
    document.querySelector('[data-testid="UserDescription"]')?.textContent?.trim() || null;

  let company: string | null = null;
  if (bio) {
    const atMention = bio.match(/(?:@|\bat\s+)([A-Za-z0-9_.-]{2,40})/i);
    if (atMention) company = atMention[1];
  }

  const hasMessageButton = Boolean(document.querySelector('[data-testid="sendDMFromProfile"]'));

  return {
    platform: 'x',
    profileUrl,
    externalHandle: handle,
    fullName: rawName || handle,
    headline: bio,
    company,
    connectionDegree: 'unknown',
    hasConnectButton: false,
    hasMessageButton,
  };
}
