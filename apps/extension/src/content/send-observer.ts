import { ExtractedProfileData } from '@next-opportunity/shared-types';
import { detectProfilePage } from './profile-detector';

export interface ObservedSendEvent {
  kind: 'connect_sent' | 'referral_sent';
  profile: ExtractedProfileData;
}

/**
 * Passively observes real human Send clicks inside LinkedIn invite-note modals,
 * LinkedIn message drawers, and X DM composers without injecting DOM elements.
 */
export function attachSendClickObserver(
  document: Document,
  onObserved: (event: ObservedSendEvent) => void,
): () => void {
  const handler = (event: Event) => {
    const target = event.target as HTMLElement | null;
    if (!target) return;

    const btn = target.closest('button, [role="button"]') as HTMLElement | null;
    if (!btn) return;

    const btnText = (btn.textContent || '').trim().toLowerCase();
    const aria = (btn.getAttribute('aria-label') || '').trim().toLowerCase();
    const testId = btn.getAttribute('data-testid') || '';

    const inInviteModal = Boolean(
      btn.closest('[role="dialog"], .artdeco-modal, .send-invite'),
    );
    const isLinkedInConnectSend =
      inInviteModal &&
      (btnText === 'send' ||
        btnText === 'send invitation' ||
        btnText === 'send without a note' ||
        aria.includes('send invitation') ||
        aria.includes('send now'));

    const isLinkedInMessageSend =
      Boolean(btn.closest('.msg-form, .msg-overlay-conversation-bubble')) &&
      (btn.classList.contains('msg-form__send-button') ||
        btnText === 'send' ||
        btn.getAttribute('type') === 'submit');

    const isXDmSend = testId === 'dmComposerSendButton';

    if (!isLinkedInConnectSend && !isLinkedInMessageSend && !isXDmSend) {
      return;
    }

    const detected = detectProfilePage(document, window.location.href);
    if (!detected.isProfilePage || !detected.profile) {
      return;
    }

    onObserved({
      kind: isLinkedInConnectSend ? 'connect_sent' : 'referral_sent',
      profile: detected.profile,
    });
  };

  document.addEventListener('click', handler, { capture: true, passive: true });
  return () => document.removeEventListener('click', handler, { capture: true });
}
