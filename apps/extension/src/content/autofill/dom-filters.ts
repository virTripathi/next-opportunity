import { escapeCssIdentifier } from './dom-compat';

export const NON_APP_CHROME_SELECTOR =
  'nav, footer, [role="navigation"], [role="search"], [role="banner"], [role="contentinfo"]';

const NON_APP_CHROME_ROLES = new Set(['navigation', 'search', 'banner', 'contentinfo']);

export const SEARCH_OR_UI_CONTROL_REGEX =
  /^(search|filter|sort|select\s+(your\s+)?(preferred\s+)?language|choose\s+(your\s+)?language)\b|\b(search\s+associated|search\s+(for\s+)?(a\s+)?(jobs?|people|companies|members|keywords?)|global\s+search)\b/i;

export function isNonApplicationChrome(el: Element): boolean {
  let current: Element | null = el;
  while (current) {
    const tag = current.tagName.toLowerCase();
    const role = (current.getAttribute('role') || '').toLowerCase();
    if (tag === 'nav' || NON_APP_CHROME_ROLES.has(role)) {
      return true;
    }
    if (
      (tag === 'header' || tag === 'footer') &&
      !current.closest(
        '[role="dialog"], form#application-form, form#application_form, form#job-application-form, form.application--form',
      )
    ) {
      return true;
    }
    current = current.parentElement;
  }
  return false;
}

export function isSearchOrUiControl(
  el: Element,
  document: Document,
  resolvedLabel?: string,
): boolean {
  const tag = el.tagName.toLowerCase();
  const type = (el.getAttribute('type') || '').toLowerCase();
  const role = (el.getAttribute('role') || '').toLowerCase();
  const isSelectCombobox =
    role === 'combobox' ||
    el.classList.contains('ant-select-selection-search-input') ||
    Boolean(el.closest('.ant-select, .select__control'));
  if ((type === 'search' && !isSelectCombobox) || role === 'searchbox') {
    return true;
  }
  if (tag === 'textarea') {
    return false;
  }

  let labelText = resolvedLabel || '';
  if (!labelText) {
    const id = el.getAttribute('id');
    if (id) {
      labelText =
        document.querySelector(`label[for="${escapeCssIdentifier(id, document)}"]`)?.textContent ||
        '';
    }
  }

  const hint =
    `${el.getAttribute('aria-label') || ''} ${el.getAttribute('placeholder') || ''} ${el.getAttribute('name') || ''} ${labelText}`
      .replace(/\s+/g, ' ')
      .trim();

  if (SEARCH_OR_UI_CONTROL_REGEX.test(hint)) {
    return true;
  }
  return labelText ? SEARCH_OR_UI_CONTROL_REGEX.test(labelText.replace(/\s+/g, ' ').trim()) : false;
}
