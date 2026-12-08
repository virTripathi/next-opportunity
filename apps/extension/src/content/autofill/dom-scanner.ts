import type {
  FieldSafetyCategory,
  ScannedControlKind,
  ScannedFieldOption,
  ScannedFormField,
} from '@next-opportunity/shared-types';
import { escapeCssIdentifier, getElementView, isDocumentNode, isElementNode } from './dom-compat';
import { isNonApplicationChrome, isSearchOrUiControl } from './dom-filters';
import {
  extractMenuOptions,
  extractNativeSelectOptions,
  extractReactSelectDisplayValue,
  findAssociatedMenuContainers,
  findFabricSelectElement,
} from './listbox-helper';

export interface DomScanResult {
  fields: ScannedFormField[];
  elementMap: Map<string, HTMLElement>;
}

const SENSITIVE_BLOCK_REGEX =
  /\b(ssn|social security|national id|passport|driver'?s? licen[sc]e|tax id|pan card|aadhaar|bank account|routing number|credit card|cvv|password|pin|passcode|iban|otp|one[- ]?time[- ]?(?:pass)?code|verification code)\b/i;

const LEGAL_DECLARATION_REGEX =
  /\b(acknowledge|acknowledgement|certify|i agree|terms (and|&) conditions|privacy policy|declare|true and complete|false statements|electronic signature|consent to background|authorize verification)\b/i;

const EEO_DEMOGRAPHIC_REGEX =
  /\b(gender|sex\b|race|ethnicity|hispanic or latino|veteran|disability|self[- ]identify|equal employment|eeo)\b/i;

const LABEL_STOP_CONTAINERS =
  '[data-automation-id], .form-field, .application-field, .field, fieldset, li, tr, [role="group"], [role="radiogroup"]';

function resolveApplicationScanRoot(document: Document): Document | HTMLElement {
  const openDialogs = Array.from(
    document.querySelectorAll<HTMLElement>(
      '[role="dialog"][data-state="open"], [aria-modal="true"], dialog[open]',
    ),
  );
  for (const dialog of openDialogs) {
    if (dialog.querySelector('form')) {
      return dialog;
    }
  }

  const explicitForm = document.querySelector<HTMLElement>(
    'form#application-form, form#application_form, form#job-application-form, form.application--form',
  );
  if (explicitForm) {
    return explicitForm;
  }

  return document;
}

const ACTION_BUTTON_LABEL_REGEX =
  /^\s*(\+|add\b|remove\b|delete\b|clear\b|browse\b|upload\b|attach\b|choose\s+file\b|continue\b|next\b|previous\b|back\b|submit\b|apply\b|cancel\b|save\b|reset\b|edit\b|copy\b|view\b|search\b|close\b|show\b|hide\b|sign\s+in\b|log\s+in\b|toggle\b)/i;

function isComboboxOrDropdownTrigger(el: HTMLElement): boolean {
  const role = (el.getAttribute('role') || '').toLowerCase();
  return (
    role === 'combobox' ||
    el.getAttribute('aria-haspopup') === 'listbox' ||
    Boolean(el.closest('.ant-select-selector, .ant-select, .select__control'))
  );
}

function isTransparentSelectOverlay(el: HTMLElement): boolean {
  if (el.getAttribute('aria-hidden') === 'true') {
    return false;
  }
  const tag = el.tagName.toLowerCase();
  if (tag === 'select') {
    if (el.getAttribute('tabindex') === '-1') return false;
    const body = el.ownerDocument?.body;
    if (body && typeof body.getClientRects === 'function' && body.getClientRects().length > 0) {
      const rect = el.getBoundingClientRect();
      return rect.width >= 24 && rect.height >= 16;
    }
    return true;
  }
  if (tag === 'input' && isComboboxOrDropdownTrigger(el)) {
    return true;
  }
  return false;
}

function isElementVisible(el: HTMLElement): boolean {
  const view = getElementView(el);
  const allowTransparentSelect = isTransparentSelectOverlay(el);
  let current: HTMLElement | null = el;
  while (current) {
    if (
      current.hidden ||
      current.getAttribute('aria-hidden') === 'true' ||
      current.classList?.contains('iti__hide')
    ) {
      return false;
    }
    const inlineDisplay = current.style?.display;
    const inlineVis = current.style?.visibility;
    const inlineOpacity = current.style?.opacity;
    if (
      inlineDisplay === 'none' ||
      inlineVis === 'hidden' ||
      (inlineOpacity === '0' && !(allowTransparentSelect && current === el))
    ) {
      return false;
    }
    if (typeof view.getComputedStyle === 'function') {
      const computed = view.getComputedStyle(current);
      if (
        computed.display === 'none' ||
        computed.visibility === 'hidden' ||
        (computed.opacity === '0' && !(allowTransparentSelect && current === el))
      ) {
        return false;
      }
    }
    current = current.parentElement;
  }

  // In real browsers body has client rects; in jsdom layout is uncomputed (0 rects).
  const body = el.ownerDocument?.body;
  if (body && typeof body.getClientRects === 'function' && body.getClientRects().length > 0) {
    const measureEl =
      (isComboboxOrDropdownTrigger(el)
        ? (el.closest('.ant-select-selector, .ant-select, .select__control') as HTMLElement | null)
        : null) || el;
    const rect = measureEl.getBoundingClientRect();
    if (rect.width === 0 || rect.height === 0) {
      return false;
    }
  }

  return true;
}

function getParentCrossingShadow(node: Node): HTMLElement | null {
  if (node.parentElement) return node.parentElement;
  const root = node.getRootNode?.();
  if (root && root !== node && 'host' in root) {
    const host = (root as ShadowRoot).host;
    return isElementNode(host) ? (host as HTMLElement) : null;
  }
  return null;
}

function isInternalDropdownSearchInput(el: Element): boolean {
  if (
    el.closest(
      'lyte-drop-box, .lyteDropBox, .select2-search, .select2-dropdown, .chosen-search, .chosen-drop, [role="listbox"], [role="menu"]',
    )
  ) {
    return true;
  }
  const id = (el.getAttribute('id') || '').trim();
  if (
    id === 'inputId' &&
    Boolean(
      el.closest(
        'lyte-dropdown, [class*="dropdown" i], [class*="combobox" i], [class*="picklist" i]',
      ),
    )
  ) {
    return true;
  }
  return false;
}

function isCustomDropdownTrigger(el: Element, doc: Document): boolean {
  const tag = el.tagName.toLowerCase();
  const role = (el.getAttribute('role') || '').toLowerCase();
  if (tag !== 'button' && role !== 'button') {
    return false;
  }
  if ((el as HTMLButtonElement).disabled || el.getAttribute('aria-disabled') === 'true') {
    return false;
  }
  const type = (el.getAttribute('type') || '').toLowerCase();
  if (type === 'submit' || type === 'reset') {
    return false;
  }
  if (el.classList.contains('fab-SelectToggle__clearButton')) {
    return false;
  }

  const labelHint = (el.getAttribute('aria-label') || el.textContent || '')
    .replace(/\s+/g, ' ')
    .trim();
  if (ACTION_BUTTON_LABEL_REGEX.test(labelHint)) {
    return false;
  }

  const hasPopup = (el.getAttribute('aria-haspopup') || '').toLowerCase();
  if (hasPopup === 'listbox' || hasPopup === 'menu' || hasPopup === 'true') {
    return true;
  }

  if (
    el.hasAttribute('aria-expanded') &&
    Boolean(el.closest('form, [role="form"], [role="dialog"]'))
  ) {
    return true;
  }

  const id = el.getAttribute('id');
  if (id && doc.querySelector(`label[for="${escapeCssIdentifier(id, doc)}"]`)) {
    return true;
  }

  // Fallback for custom UI buttons without ARIA (e.g. Tailwind `<label>* Role</label><button>Value <svg/></button>`)
  if (labelHint.length > 0 && labelHint.length <= 60 && Boolean(el.querySelector('svg'))) {
    const wrapper = el.parentElement;
    const outerWrapper = wrapper?.parentElement;
    const scope =
      outerWrapper && outerWrapper.querySelectorAll('button, input, select, textarea').length <= 2
        ? outerWrapper
        : wrapper;
    if (
      scope &&
      !scope.querySelector('input:not([type="hidden"]), textarea, [role="combobox"]') &&
      Boolean(scope.querySelector('label, [class*="label" i]'))
    ) {
      return true;
    }
  }

  return false;
}

function collectControlElements(
  root: Document | HTMLElement | ShadowRoot,
  doc: Document,
): HTMLElement[] {
  const results: HTMLElement[] = [];
  const visited = new Set<Node>();

  const walk = (node: Document | ShadowRoot | Element) => {
    if (visited.has(node)) return;
    visited.add(node);

    const children = isDocumentNode(node)
      ? [node.documentElement].filter(Boolean)
      : Array.from(node.children);
    for (const child of children) {
      if (!isElementNode(child)) continue;

      if (isNonApplicationChrome(child)) {
        continue;
      }

      if (
        child.matches(
          'lyte-drop-box, .lyteDropBox, .select2-dropdown, .chosen-drop, [role="listbox"], [role="menu"]',
        )
      ) {
        continue;
      }

      const tag = child.tagName.toLowerCase();
      const role = (child.getAttribute('role') || '').toLowerCase();
      const isListboxToggle = isCustomDropdownTrigger(child, doc);
      const isControl =
        (tag === 'input' ||
          tag === 'textarea' ||
          tag === 'select' ||
          role === 'combobox' ||
          role === 'textbox' ||
          role === 'checkbox' ||
          isListboxToggle ||
          child.getAttribute('contenteditable') === 'true') &&
        !isInternalDropdownSearchInput(child) &&
        !isSearchOrUiControl(child, doc) &&
        !child.classList.contains('iti__selected-country') &&
        !child.classList.contains('g-recaptcha-response') &&
        child.getAttribute('name') !== 'g-recaptcha-response' &&
        !(
          isElementNode(child) &&
          (child as HTMLInputElement).readOnly &&
          !isComboboxOrDropdownTrigger(child as HTMLElement)
        ) &&
        !child.classList.contains('Mui-readOnly') &&
        child.getAttribute('aria-readonly') !== 'true';

      if (isControl) {
        results.push(child);
      }

      if (child.shadowRoot) {
        walk(child.shadowRoot);
      }
      walk(child);
    }
  };

  walk(root);
  return results;
}

function cleanText(raw?: string | null): string {
  return (raw || '').replace(/\*/g, ' ').replace(/\s+/g, ' ').trim();
}

function refineInlinePrefixLabel(
  el: HTMLElement,
  baseLabel: string,
  controlKind: ScannedControlKind,
  options?: ScannedFieldOption[],
  currentValue?: string,
): string {
  if (controlKind !== 'select' && controlKind !== 'custom_combobox') {
    return baseLabel;
  }

  const row = el.closest(LABEL_STOP_CONTAINERS) || getParentCrossingShadow(el)?.parentElement;
  const hasSiblingTextOrTelInput = Boolean(
    row?.querySelector('input[type="text"], input[type="tel"], input:not([type])'),
  );
  if (!hasSiblingTextOrTelInput) {
    return baseLabel;
  }

  const optText = (options || []).map((o) => `${o.value} ${o.label}`).join(' ');
  const combined = `${currentValue || ''} ${optText}`;
  if (
    /\+\d{1,4}/.test(combined) ||
    (/\b(phone|mobile|tel)\b/i.test(baseLabel) && (options?.length || 0) > 20)
  ) {
    return 'Phone Country Code';
  }
  if (
    /\b(mr\.?|mrs\.?|ms\.?|dr\.?|prof\.?)\b/i.test(combined) ||
    /\b(first.?name|name)\b/i.test(baseLabel)
  ) {
    return 'Salutation';
  }
  return baseLabel;
}

const LABEL_NOISE_REGEX =
  /^[-–—]*\s*(none|select|choose|select\s+the\s+attachment|no\s+file\s+(chosen|selected)|upload\s+file)\s*[-–—]*$|^(clear|browse|choose\s+file|\(\+\d+\)|\+\d+)$|\bcannot be empty\b|\bis required\b/i;

function isPlausibleLabelText(text: string): boolean {
  if (!text || text.length < 2 || text.length > 260) return false;
  return !LABEL_NOISE_REGEX.test(text);
}

function findLabelInAncestorChain(el: HTMLElement): string {
  const inputType = (el.getAttribute('type') || '').toLowerCase();
  const isCheckbox = el.tagName.toLowerCase() === 'input' && inputType === 'checkbox';
  let curr = getParentCrossingShadow(el);
  for (let depth = 0; depth < 6 && curr; depth++) {
    const tag = curr.tagName.toLowerCase();
    if (tag === 'form' || tag === 'body' || tag === 'html' || tag === 'main') {
      break;
    }

    const rowControls = curr.querySelectorAll(
      'input:not([type="hidden"]), select, textarea, [role="combobox"]',
    );
    if (rowControls.length > 3) {
      break;
    }

    if (isCheckbox) {
      const containerClone = curr.cloneNode(true) as HTMLElement;
      containerClone
        .querySelectorAll('input, select, textarea, button, [role="alert"]')
        .forEach((n) => n.remove());
      const checkboxTxt = cleanText(containerClone.textContent);
      if (isPlausibleLabelText(checkboxTxt)) {
        return checkboxTxt.slice(0, 500);
      }
    }

    const explicitLabels = Array.from(
      curr.querySelectorAll<HTMLElement>(
        'label, legend, [data-automation-id="formLabel"], .field-label, [class*="label" i]:not(input):not(select):not(textarea):not(button), crux-label, lyte-label',
      ),
    );
    for (const candidate of explicitLabels) {
      if (
        candidate.closest(
          '[role="alert"], [role="listbox"], [role="menu"], .error, [class*="error" i]',
        )
      ) {
        continue;
      }
      if (candidate.querySelector('input, select, textarea, button')) continue;
      const txt = cleanText(candidate.textContent);
      if (isPlausibleLabelText(txt)) {
        return txt.slice(0, 500);
      }
    }

    // Fallback: earlier sibling branches inside ancestor row (handles nested widgets without <label>)
    const interactiveOrMenuSelector =
      'input, select, textarea, button, [role="listbox"], [role="combobox"], [role="menu"]';
    for (const child of Array.from(curr.children)) {
      if (child === el || child.contains(el)) break;
      if (
        child.matches(interactiveOrMenuSelector) ||
        child.closest(
          '[role="alert"], [role="listbox"], [role="menu"], .error, [class*="error" i]',
        ) ||
        child.querySelector(interactiveOrMenuSelector)
      ) {
        continue;
      }
      const txt = cleanText(child.textContent);
      if (isPlausibleLabelText(txt)) {
        return txt.slice(0, 500);
      }
    }

    let sib = el.previousElementSibling as HTMLElement | null;
    while (sib) {
      if (
        !sib.matches(interactiveOrMenuSelector) &&
        !sib.closest(
          '[role="alert"], [role="listbox"], [role="menu"], .error, [class*="error" i]',
        ) &&
        !sib.querySelector(interactiveOrMenuSelector)
      ) {
        const txt = cleanText(sib.textContent);
        if (isPlausibleLabelText(txt)) {
          return txt.slice(0, 500);
        }
      }
      sib = sib.previousElementSibling as HTMLElement | null;
    }

    curr = getParentCrossingShadow(curr);
  }
  return '';
}

function resolveFieldLabel(el: HTMLElement, rootDoc: Document): string {
  const id = el.getAttribute('id');
  if (id) {
    const escaped = escapeCssIdentifier(id, rootDoc);
    const rootNode = el.getRootNode() as Document | ShadowRoot;
    const explicitLabel =
      (rootNode.querySelector?.(`label[for="${escaped}"]`) as HTMLElement | null) ||
      (rootDoc.querySelector(`label[for="${escaped}"]`) as HTMLElement | null);
    if (explicitLabel) {
      const txt = cleanText(explicitLabel.textContent);
      if (txt) return txt.slice(0, 500);
    }
  }

  const wrappingLabel = el.closest('label');
  if (wrappingLabel) {
    const clone = wrappingLabel.cloneNode(true) as HTMLElement;
    clone.querySelectorAll('input, select, textarea').forEach((n) => n.remove());
    const txt = cleanText(clone.textContent);
    if (txt) return txt.slice(0, 500);
  }

  const labelledBy = el.getAttribute('aria-labelledby');
  if (labelledBy) {
    const rootNode = el.getRootNode() as Document | ShadowRoot;
    const parts = labelledBy
      .split(/\s+/)
      .map(
        (refId) =>
          rootNode.getElementById?.(refId)?.textContent ||
          rootDoc.getElementById(refId)?.textContent ||
          '',
      )
      .map((s) => cleanText(s))
      .filter(Boolean);
    if (parts.length > 0) return parts.join(' ').slice(0, 500);
  }

  const ariaLabel = cleanText(el.getAttribute('aria-label'));
  if (ariaLabel) return ariaLabel.slice(0, 500);

  const fabricSelect = el
    .closest('[data-fabric-component="Select"]')
    ?.querySelector<HTMLSelectElement>('select[id]');
  if (fabricSelect?.id) {
    const companionLabel = rootDoc.querySelector(
      `label[for="${escapeCssIdentifier(fabricSelect.id, rootDoc)}"]`,
    );
    const txt = companionLabel?.textContent?.replace(/\s+/g, ' ').trim();
    if (txt) return txt;
  }

  const container = el.closest(LABEL_STOP_CONTAINERS);
  if (container) {
    const labelEl = container.querySelector(
      'label, legend, [data-automation-id="formLabel"], .field-label',
    );
    if (labelEl) {
      const txt = cleanText(labelEl.textContent);
      if (txt) return txt.slice(0, 500);
    }
  }

  const ancestorLabel = findLabelInAncestorChain(el);
  if (ancestorLabel) {
    return ancestorLabel;
  }

  const placeholder = cleanText(el.getAttribute('placeholder'));
  if (placeholder) return placeholder.slice(0, 500);

  const fallbackToken =
    el.getAttribute('data-automation-id') || el.getAttribute('name') || el.getAttribute('id') || '';
  return cleanText(fallbackToken.replace(/([a-z])([A-Z])/g, '$1 $2').replace(/[_-]+/g, ' ')).slice(
    0,
    500,
  );
}

function normalizeCompareText(value?: string): string {
  return (value || '')
    .replace(/[*?:.\s]+$/g, '')
    .trim()
    .toLowerCase();
}

function resolveSectionTitle(el: HTMLElement, ownLabel?: string): string | undefined {
  const fieldsetLegend = cleanText(el.closest('fieldset')?.querySelector('legend')?.textContent);
  if (fieldsetLegend) return fieldsetLegend;

  const section = el.closest('section, [data-automation-id$="Section"]');
  const heading = section?.querySelector('h1, h2, h3, h4');
  const headingText = cleanText(heading?.textContent);
  if (headingText) return headingText;

  // Check grouped question blocks (e.g. "What is your current/expected salary?" wrapping Salary/Currency/Frequency)
  const ownNorm = normalizeCompareText(ownLabel);
  let curr = getParentCrossingShadow(el);
  for (let depth = 0; depth < 5 && curr; depth++) {
    const tag = curr.tagName.toLowerCase();
    if (tag === 'form' || tag === 'body' || tag === 'html') break;
    const groupControls = curr.querySelectorAll(
      'input:not([type="hidden"]), select, textarea, [role="combobox"]',
    );
    if (groupControls.length >= 1 && groupControls.length <= 5) {
      const firstTextChild = Array.from(curr.children).find(
        (child) =>
          !child.contains(el) &&
          !child.matches('input, select, textarea, button, [role="combobox"]') &&
          !child.querySelector('input, select, textarea, [role="combobox"]'),
      );
      const groupTitle = cleanText(firstTextChild?.textContent);
      const groupNorm = normalizeCompareText(groupTitle);
      if (
        groupTitle &&
        groupTitle.length >= 4 &&
        groupTitle.length <= 180 &&
        (groupControls.length >= 2 ||
          (ownNorm.length > 0 && groupNorm !== ownNorm && groupNorm.length > ownNorm.length + 4))
      ) {
        return groupTitle;
      }
    }
    curr = getParentCrossingShadow(curr);
  }

  return undefined;
}

function determineSafetyCategory(
  label: string,
  controlKind: ScannedControlKind,
  sectionTitle?: string,
): FieldSafetyCategory {
  const combined = `${sectionTitle || ''} ${label}`.trim();
  if (SENSITIVE_BLOCK_REGEX.test(combined)) {
    return 'sensitive_blocked';
  }
  if (EEO_DEMOGRAPHIC_REGEX.test(combined)) {
    return 'eeo_demographic';
  }
  if (controlKind === 'checkbox' && LEGAL_DECLARATION_REGEX.test(combined)) {
    return 'legal_declaration';
  }
  if (
    LEGAL_DECLARATION_REGEX.test(combined) &&
    /\b(signature|full name|print name)\b/i.test(combined)
  ) {
    return 'legal_declaration';
  }
  return 'standard';
}

function getControlKind(el: HTMLElement, doc?: Document): ScannedControlKind {
  const tag = el.tagName.toLowerCase();
  const type = (el.getAttribute('type') || 'text').toLowerCase();
  const role = (el.getAttribute('role') || '').toLowerCase();

  if (tag === 'textarea') return 'textarea';
  if (tag === 'select') return 'select';
  if (
    role === 'combobox' ||
    el.getAttribute('aria-haspopup') === 'listbox' ||
    (doc
      ? isCustomDropdownTrigger(el, doc)
      : el.hasAttribute('aria-haspopup') || el.hasAttribute('aria-expanded'))
  ) {
    return 'custom_combobox';
  }
  if (tag === 'input') {
    if (type === 'email') return 'email';
    if (type === 'tel') return 'tel';
    if (type === 'number') return 'number';
    if (type === 'date' || type === 'month') return 'date';
    if (type === 'radio') return 'radio';
    if (type === 'checkbox') return 'checkbox';
    if (type === 'file') return 'file';
  }
  if (role === 'checkbox') return 'checkbox';
  return 'text';
}

function extractSelectOptions(selectEl: HTMLSelectElement): ScannedFieldOption[] {
  return extractNativeSelectOptions(selectEl);
}

export function scanDocumentFormFields(document: Document, frameId = 0): DomScanResult {
  const rawElements = collectControlElements(resolveApplicationScanRoot(document), document);
  const fields: ScannedFormField[] = [];
  const elementMap = new Map<string, HTMLElement>();
  const seenRadioGroups = new Set<string>();
  let idx = 0;

  for (const el of rawElements) {
    const tag = el.tagName.toLowerCase();
    const inputType = (
      el.getAttribute('type') || (tag === 'textarea' ? 'textarea' : tag)
    ).toLowerCase();

    if (
      tag === 'input' &&
      (inputType === 'hidden' ||
        inputType === 'submit' ||
        inputType === 'button' ||
        inputType === 'reset' ||
        inputType === 'password')
    ) {
      continue;
    }

    const autocompleteAttr = (el.getAttribute('autocomplete') || '').toLowerCase();
    if (/\b(current-password|new-password|one-time-code)\b/i.test(autocompleteAttr)) {
      continue;
    }

    if (
      (el as HTMLInputElement).disabled ||
      ((el as HTMLInputElement).readOnly && !isComboboxOrDropdownTrigger(el))
    ) {
      continue;
    }

    // File inputs are frequently visually hidden inside clickable dropzones; check the dropzone wrapper visibility
    if (inputType === 'file') {
      const uploadWrapper =
        (el.closest(
          '[data-fabric-component="FileUpload"], .attachment, .file-upload, .dropzone, label',
        ) as HTMLElement | null) || el.parentElement;
      if (uploadWrapper && !isElementVisible(uploadWrapper)) {
        continue;
      }
    } else if (!isElementVisible(el)) {
      continue;
    }

    if (tag === 'input' && inputType === 'radio') {
      const radioName = el.getAttribute('name') || `anon_radio_${idx}`;
      const groupKey = `${frameId}:radio:${radioName}`;
      if (seenRadioGroups.has(groupKey)) continue;
      seenRadioGroups.add(groupKey);

      const groupRadios = Array.from(
        document.querySelectorAll(
          `input[type="radio"][name="${escapeCssIdentifier(radioName, document)}"]`,
        ),
      ) as HTMLInputElement[];
      const effectiveGroup = groupRadios.length > 0 ? groupRadios : [el as HTMLInputElement];

      let groupContainer: HTMLElement | null = el.closest(
        '[role="radiogroup"], fieldset, .form-field, [data-automation-id]',
      ) as HTMLElement | null;
      if (!groupContainer && effectiveGroup.length > 1) {
        let ancestor: HTMLElement | null = el.parentElement;
        while (ancestor && !['FORM', 'BODY', 'HTML'].includes(ancestor.tagName)) {
          if (effectiveGroup.every((r) => ancestor!.contains(r))) {
            groupContainer = ancestor;
            break;
          }
          ancestor = ancestor.parentElement;
        }
      }

      const explicitQuestionCandidate = groupContainer
        ? Array.from(
            groupContainer.querySelectorAll<HTMLElement>(
              'legend, label.group-label, [data-automation-id="formLabel"], label, p, span, strong',
            ),
          ).find((cand) => {
            if (cand.querySelector('input[type="radio"]')) return false;
            if (cand.closest('[data-fabric-component="Radio"]')) return false;
            if (effectiveGroup.some((r) => cand.closest('label')?.contains(r))) return false;
            return Boolean(cleanText(cand.textContent));
          })
        : null;

      const questionLabel =
        cleanText(explicitQuestionCandidate?.textContent) ||
        cleanText(el.getAttribute('aria-label')) ||
        cleanText(radioName.replace(/[_-]+/g, ' '));

      const options: ScannedFieldOption[] = effectiveGroup.map((r) => ({
        value: r.value,
        label: resolveFieldLabel(r, document) || r.value,
      }));

      const checkedRadio = effectiveGroup.find((r) => r.checked);
      const fieldKey = `f${frameId}_field_${idx++}`;
      const sectionTitle = resolveSectionTitle(el, questionLabel);
      elementMap.set(fieldKey, groupContainer || el);

      fields.push({
        fieldKey,
        frameId,
        tagName: 'input',
        controlKind: 'radio',
        inputType: 'radio',
        name: radioName,
        id: el.getAttribute('id') || undefined,
        label: questionLabel,
        sectionTitle,
        required: effectiveGroup.some(
          (r) => r.required || r.getAttribute('aria-required') === 'true',
        ),
        currentValue: checkedRadio?.value || '',
        options,
        canonicalSlot: null,
        identificationConfidence: 0,
        safetyCategory: determineSafetyCategory(questionLabel, 'radio', sectionTitle),
      });
      continue;
    }

    const controlKind = getControlKind(el, document);
    const companionSelect = controlKind === 'custom_combobox' ? findFabricSelectElement(el) : null;
    const rawLabel = resolveFieldLabel(el, document);
    if (
      /please leave this (field )?blank|honeypot/i.test(rawLabel) ||
      isSearchOrUiControl(el, document, rawLabel)
    ) {
      continue;
    }
    const sectionTitle = resolveSectionTitle(el, rawLabel);
    const fieldKey = `f${frameId}_field_${idx++}`;
    elementMap.set(fieldKey, el);

    const maxLengthAttr = el.getAttribute('maxlength');
    const maxLength = maxLengthAttr ? parseInt(maxLengthAttr, 10) : null;
    const rawButtonText = tag === 'button' ? (el.textContent ?? '').trim() : '';
    const reactSelectValue =
      controlKind === 'custom_combobox' ? extractReactSelectDisplayValue(el) : '';
    const currentValue =
      controlKind === 'checkbox'
        ? String((el as HTMLInputElement).checked)
        : tag === 'button'
          ? /^[-–—]*\s*select\s*[-–—]*$/i.test(rawButtonText)
            ? ''
            : rawButtonText
          : reactSelectValue || ((el as HTMLInputElement).value ?? el.textContent ?? '').trim();

    let options: ScannedFieldOption[] | undefined;
    if (tag === 'select') {
      options = extractSelectOptions(el as HTMLSelectElement);
    } else if (controlKind === 'custom_combobox') {
      const companionOptions = companionSelect ? extractSelectOptions(companionSelect) : [];
      if (companionOptions.length > 0) {
        options = companionOptions;
      } else {
        const preRendered = extractMenuOptions(findAssociatedMenuContainers(el, document));
        if (preRendered.length > 0) {
          options = preRendered;
        }
      }
    }

    const label = refineInlinePrefixLabel(el, rawLabel, controlKind, options, currentValue);

    fields.push({
      fieldKey,
      frameId,
      tagName: tag,
      controlKind,
      inputType,
      name: el.getAttribute('name') || companionSelect?.getAttribute('name') || undefined,
      id: el.getAttribute('id') || undefined,
      autocomplete: el.getAttribute('autocomplete') || undefined,
      label,
      placeholder: el.getAttribute('placeholder') || undefined,
      sectionTitle,
      required:
        (el as HTMLInputElement).required ||
        companionSelect?.required ||
        el.getAttribute('aria-required') === 'true' ||
        el.getAttribute('required') !== null,
      currentValue,
      checked: controlKind === 'checkbox' ? (el as HTMLInputElement).checked : undefined,
      options,
      maxLength: maxLength && !Number.isNaN(maxLength) ? maxLength : null,
      canonicalSlot: null,
      identificationConfidence: 0,
      safetyCategory: determineSafetyCategory(label, controlKind, sectionTitle),
    });
  }

  return { fields, elementMap };
}
