export interface InjectDraftResult {
  injected: boolean;
  location: string;
  error?: string;
}

const COMPOSER_SELECTORS: Array<{ location: string; selector: string }> = [
  { location: 'linkedin_connect_note', selector: 'textarea[name="message"]' },
  { location: 'linkedin_connect_note', selector: 'textarea#custom-message' },
  { location: 'linkedin_connect_note', selector: '.send-invite textarea' },
  { location: 'linkedin_connect_note', selector: 'textarea[aria-label*="note" i]' },
  {
    location: 'linkedin_message',
    selector: '.msg-form__contenteditable[contenteditable="true"]',
  },
  {
    location: 'linkedin_message',
    selector: 'div[role="textbox"][aria-label*="message" i]',
  },
  {
    location: 'x_dm',
    selector: '[data-testid="dmComposerTextInput"][contenteditable="true"]',
  },
  {
    location: 'x_dm',
    selector: 'textarea[data-testid="dmComposerTextInput"]',
  },
];

/**
 * Inserts draft text into an already-open LinkedIn or X message composer on
 * explicit user action. Never clicks Send or mutates page UI outside the input.
 */
export function injectDraftIntoComposer(document: Document, text: string): InjectDraftResult {
  const win = document.defaultView;

  for (const entry of COMPOSER_SELECTORS) {
    const el = document.querySelector(entry.selector) as HTMLElement | null;
    if (!el) continue;

    const tag = el.tagName?.toUpperCase();
    if (tag === 'TEXTAREA' || tag === 'INPUT') {
      const inputEl = el as HTMLTextAreaElement | HTMLInputElement;
      const proto =
        tag === 'TEXTAREA'
          ? (win?.HTMLTextAreaElement ?? HTMLTextAreaElement).prototype
          : (win?.HTMLInputElement ?? HTMLInputElement).prototype;
      const setter = Object.getOwnPropertyDescriptor(proto, 'value')?.set;
      if (setter) {
        setter.call(inputEl, text);
      } else {
        inputEl.value = text;
      }
      inputEl.focus?.();
      const EventCtor = win?.Event ?? Event;
      inputEl.dispatchEvent(new EventCtor('input', { bubbles: true }));
      inputEl.dispatchEvent(new EventCtor('change', { bubbles: true }));
      return { injected: true, location: entry.location };
    }

    if (el.isContentEditable || el.getAttribute('contenteditable') === 'true') {
      el.focus?.();
      const selection = document.getSelection?.();
      if (selection) {
        const range = document.createRange();
        range.selectNodeContents(el);
        selection.removeAllRanges();
        selection.addRange(range);
      }
      const inserted =
        typeof document.execCommand === 'function'
          ? document.execCommand('insertText', false, text)
          : false;
      if (!inserted) {
        el.textContent = text;
      }
      const InputEventCtor = win?.InputEvent ?? win?.Event ?? Event;
      el.dispatchEvent(
        new InputEventCtor('input', {
          bubbles: true,
          cancelable: true,
        }),
      );
      return { injected: true, location: entry.location };
    }
  }

  return {
    injected: false,
    location: 'none',
    error:
      'No open Connect note or Message box detected on this page. Open the composer first or use Copy.',
  };
}
