import type {
  FillExecutionReport,
  FillFieldInstruction,
  FillFieldOutcome,
  ScannedFieldOption,
} from '@next-opportunity/shared-types';
import { escapeCssIdentifier, getElementView } from './dom-compat';
import {
  extractMenuOptionElements,
  extractMenuOptions,
  extractNativeSelectOptions,
  findAssociatedMenuContainers,
  findFabricSelectElement,
  snapshotVisibleMenus,
} from './listbox-helper';

interface UndoEntry {
  element: HTMLElement;
  controlKind: FillFieldInstruction['controlKind'];
  previousValue: string;
  previousChecked?: boolean;
}

const VALUE_SYNONYMS: Record<string, string[]> = {
  india: ['in', 'ind', '+91'],
  'united states': ['us', 'usa', 'united states of america', '+1'],
  'united kingdom': ['gb', 'uk', 'great britain', '+44'],
  canada: ['ca', 'can'],
  germany: ['de', 'deu', 'deutschland'],
  yes: ['true', '1', 'y'],
  no: ['false', '0', 'n'],
};

let lastUndoStack: UndoEntry[] = [];

function setNativeControlValue(
  el: HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement,
  value: string,
): void {
  const previousVal = el.value;
  const view = getElementView(el);
  const tag = el.tagName.toLowerCase();
  const proto =
    tag === 'textarea'
      ? view.HTMLTextAreaElement?.prototype
      : tag === 'select'
        ? view.HTMLSelectElement?.prototype
        : view.HTMLInputElement?.prototype;

  const descriptor = proto ? Object.getOwnPropertyDescriptor(proto, 'value') : undefined;
  if (descriptor?.set) {
    descriptor.set.call(el, value);
  } else {
    el.value = value;
  }

  // Prime React's internal value tracker with a differing prior value so both
  // non-empty fills and clearing back to '' trigger synthetic onChange handlers.
  const tracker = (el as unknown as { _valueTracker?: { setValue: (v: string) => void } })
    ._valueTracker;
  if (tracker?.setValue) {
    const markerValue =
      previousVal !== value ? previousVal : value === '' ? '__autofill_reset__' : '';
    tracker.setValue(markerValue);
  }
}

function dispatchStandardEvents(el: HTMLElement, value?: string): void {
  const view = getElementView(el);
  const FocusEv = view.FocusEvent || view.Event;
  const InputEv = view.InputEvent;
  const Ev = view.Event;

  el.dispatchEvent(new FocusEv('focus', { bubbles: true }));
  if (typeof InputEv !== 'undefined') {
    el.dispatchEvent(
      new InputEv('beforeinput', {
        bubbles: true,
        cancelable: true,
        inputType: 'insertText',
        data: value ?? null,
      }),
    );
  }
  el.dispatchEvent(new Ev('input', { bubbles: true }));
  el.dispatchEvent(new Ev('change', { bubbles: true }));
  el.dispatchEvent(new FocusEv('blur', { bubbles: true }));
}

function normalizeToken(val: string): string {
  return val.trim().toLowerCase().replace(/\s+/g, ' ');
}

function buildValueAliases(target: string): Set<string> {
  const normTarget = normalizeToken(target);
  const aliases = new Set<string>([normTarget]);
  for (const [canonical, list] of Object.entries(VALUE_SYNONYMS)) {
    if (canonical === normTarget || list.includes(normTarget)) {
      aliases.add(canonical);
      for (const alias of list) aliases.add(alias);
    }
  }
  return aliases;
}

function matchesTokenBoundary(haystack: string, candidate: string): boolean {
  if (!haystack || !candidate) return false;
  if (haystack === candidate) return true;
  if (candidate.length < 2) return false;
  const escaped = candidate.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return new RegExp(`(^|[^\\p{L}\\p{N}])${escaped}([^\\p{L}\\p{N}]|$)`, 'iu').test(haystack);
}

function findBestOptionMatch<T>(
  items: T[],
  target: string,
  extractTokens: (item: T) => { value: string; label: string },
): T | null {
  const normTarget = normalizeToken(target);
  const aliases = buildValueAliases(target);

  for (const item of items) {
    const { value, label } = extractTokens(item);
    if (aliases.has(label) || (value && aliases.has(value))) {
      return item;
    }
  }

  const boundaryAliases = Array.from(aliases).filter((a) => a.length >= 2);
  for (const item of items) {
    const { label } = extractTokens(item);
    if (!label) continue;
    if (
      boundaryAliases.some((alias) => matchesTokenBoundary(label, alias)) ||
      (label.length >= 3 && matchesTokenBoundary(normTarget, label))
    ) {
      return item;
    }
  }

  return null;
}

function matchSelectOption(select: HTMLSelectElement, target: string): HTMLOptionElement | null {
  const options = Array.from(select.options).filter((o) => !o.disabled && o.value !== '');
  return findBestOptionMatch(options, target, (opt) => ({
    value: normalizeToken(opt.value),
    label: normalizeToken(opt.textContent || opt.label),
  }));
}

function findMatchingRadio(container: HTMLElement, target: string): HTMLInputElement | null {
  const isSingleRadio =
    container.tagName.toLowerCase() === 'input' &&
    container.getAttribute('type')?.toLowerCase() === 'radio';
  const radios = isSingleRadio
    ? [container as HTMLInputElement]
    : (Array.from(container.querySelectorAll('input[type="radio"]')) as HTMLInputElement[]);

  const aliases = buildValueAliases(target);

  for (const r of radios) {
    const rVal = normalizeToken(r.value);
    const id = r.getAttribute('id');
    const explicitLabel = id
      ? normalizeToken(
          r.ownerDocument.querySelector(`label[for="${escapeCssIdentifier(id, r.ownerDocument)}"]`)
            ?.textContent || '',
        )
      : '';
    const parentLabel = normalizeToken(r.closest('label')?.textContent || '');
    const aria = normalizeToken(r.getAttribute('aria-label') || '');

    if (
      aliases.has(rVal) ||
      aliases.has(explicitLabel) ||
      aliases.has(parentLabel) ||
      aliases.has(aria)
    ) {
      return r;
    }
  }

  return null;
}

function matchMenuOptionElement(optionEls: HTMLElement[], target: string): HTMLElement | null {
  return findBestOptionMatch(optionEls, target, (opt) => ({
    value: normalizeToken(opt.getAttribute('data-value') || opt.getAttribute('value') || ''),
    label: normalizeToken(opt.textContent || opt.getAttribute('aria-label') || ''),
  }));
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function triggerComboboxOpen(el: HTMLElement): void {
  const view = getElementView(el);
  const MouseEv = view.MouseEvent || view.Event;
  const KeyEv = view.KeyboardEvent || view.Event;
  const antSelector = el.closest('.ant-select-selector') as HTMLElement | null;
  const clickTarget = antSelector || el;

  el.focus?.();
  clickTarget.dispatchEvent(new MouseEv('mousedown', { bubbles: true, cancelable: true }));
  clickTarget.dispatchEvent(new MouseEv('mouseup', { bubbles: true, cancelable: true }));
  clickTarget.click();
  if (el.tagName.toLowerCase() === 'input') {
    el.dispatchEvent(new KeyEv('keydown', { key: 'ArrowDown', bubbles: true, cancelable: true }));
  }
}

function closeComboboxMenu(el: HTMLElement): void {
  const view = getElementView(el);
  const KeyEv = view.KeyboardEvent || view.Event;
  el.dispatchEvent(new KeyEv('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
  el.ownerDocument?.dispatchEvent(
    new KeyEv('keydown', { key: 'Escape', bubbles: true, cancelable: true }),
  );
  if (el.getAttribute('aria-expanded') === 'true') {
    el.click();
  }
  el.blur?.();
}

export async function probeComboboxOptions(el: HTMLElement): Promise<ScannedFieldOption[]> {
  const tag = el.tagName.toLowerCase();
  if (tag === 'select') {
    return extractNativeSelectOptions(el as HTMLSelectElement);
  }

  const fabricSelect = findFabricSelectElement(el);
  if (fabricSelect) {
    const existing = extractNativeSelectOptions(fabricSelect);
    if (existing.length > 1) {
      return existing;
    }
  }

  const doc = el.ownerDocument;
  const staticOptions = extractMenuOptions(findAssociatedMenuContainers(el, doc));
  if (staticOptions.length > 0) {
    return staticOptions;
  }

  const preExisting = snapshotVisibleMenus(doc);
  try {
    triggerComboboxOpen(el);
    for (let attempt = 0; attempt < 6; attempt++) {
      const options = extractMenuOptions(findAssociatedMenuContainers(el, doc, preExisting));
      if (options.length > 0) {
        return options;
      }
      await sleep(45);
    }
    return [];
  } finally {
    closeComboboxMenu(el);
  }
}

function decodeBase64ToBytes(rawBase64: string): Uint8Array {
  const trimmed = rawBase64.trim().replace(/^data:[^;,]+;base64,/i, '');
  const normalized = trimmed.replace(/\s+/g, '').replace(/-/g, '+').replace(/_/g, '/');
  if (!normalized || !/^[A-Za-z0-9+/]*={0,2}$/.test(normalized)) {
    throw new Error('Malformed base64 content');
  }
  const padLen = (4 - (normalized.length % 4)) % 4;
  const padded = `${normalized}${'='.repeat(padLen)}`;
  const binary = atob(padded);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

function executeSyncInstruction(
  instr: FillFieldInstruction,
  el: HTMLElement,
  label: string,
  nextUndo: UndoEntry[],
): FillFieldOutcome {
  const tag = el.tagName.toLowerCase();
  const Ev = getElementView(el).Event;

  if (instr.controlKind === 'select' && tag === 'select') {
    const selectEl = el as HTMLSelectElement;
    const match = matchSelectOption(selectEl, instr.value);
    if (!match) {
      return {
        fieldKey: instr.fieldKey,
        label,
        status: 'skipped',
        reason: `No option matched "${instr.value}"`,
      };
    }

    nextUndo.push({ element: selectEl, controlKind: 'select', previousValue: selectEl.value });
    setNativeControlValue(selectEl, match.value);
    dispatchStandardEvents(selectEl, match.value);

    return selectEl.value === match.value
      ? { fieldKey: instr.fieldKey, label, status: 'filled' }
      : { fieldKey: instr.fieldKey, label, status: 'failed', reason: 'Select value reverted' };
  }

  if (instr.controlKind === 'radio') {
    const radio = findMatchingRadio(el, instr.value);
    if (!radio) {
      return {
        fieldKey: instr.fieldKey,
        label,
        status: 'skipped',
        reason: `No radio option matched "${instr.value}"`,
      };
    }

    const radioGroup = Array.from(
      radio.ownerDocument.querySelectorAll(
        `input[type="radio"][name="${escapeCssIdentifier(radio.name, radio.ownerDocument)}"]`,
      ),
    ) as HTMLInputElement[];
    const prevChecked = radioGroup.find((r) => r.checked);
    nextUndo.push({
      element: prevChecked || radio,
      controlKind: 'radio',
      previousValue: prevChecked?.value || '',
      previousChecked: Boolean(prevChecked),
    });

    radio.click();
    radio.dispatchEvent(new Ev('change', { bubbles: true }));

    return radio.checked
      ? { fieldKey: instr.fieldKey, label, status: 'filled' }
      : { fieldKey: instr.fieldKey, label, status: 'failed', reason: 'Radio selection rejected' };
  }

  if (instr.controlKind === 'checkbox' && tag === 'input') {
    const cb = el as HTMLInputElement;
    const desired = instr.checked ?? ['yes', 'true', '1'].includes(normalizeToken(instr.value));
    nextUndo.push({
      element: cb,
      controlKind: 'checkbox',
      previousValue: String(cb.checked),
      previousChecked: cb.checked,
    });

    if (cb.checked !== desired) {
      cb.click();
      cb.dispatchEvent(new Ev('change', { bubbles: true }));
    }

    return cb.checked === desired
      ? { fieldKey: instr.fieldKey, label, status: 'filled' }
      : { fieldKey: instr.fieldKey, label, status: 'failed', reason: 'Checkbox state unchanged' };
  }

  if (instr.controlKind === 'file' && tag === 'input') {
    const fileInput = el as HTMLInputElement;
    if (!instr.filePayload?.base64) {
      return {
        fieldKey: instr.fieldKey,
        label,
        status: 'failed',
        reason: 'Missing resume file payload for upload',
      };
    }

    const view = getElementView(fileInput);
    const DtCtor =
      (view as unknown as { DataTransfer?: typeof DataTransfer }).DataTransfer ??
      (typeof DataTransfer !== 'undefined' ? DataTransfer : undefined);
    const FileCtor =
      (view as unknown as { File?: typeof File }).File ??
      (typeof File !== 'undefined' ? File : undefined);

    if (!DtCtor || !FileCtor) {
      return {
        fieldKey: instr.fieldKey,
        label,
        status: 'failed',
        reason: 'Browser DataTransfer API unavailable in frame',
      };
    }

    try {
      const bytes = decodeBase64ToBytes(instr.filePayload.base64);
      const blobPart = bytes.buffer.slice(
        bytes.byteOffset,
        bytes.byteOffset + bytes.byteLength,
      ) as ArrayBuffer;
      const fileObj = new FileCtor([blobPart], instr.filePayload.fileName, {
        type: instr.filePayload.mimeType || 'application/pdf',
      });
      const dt = new DtCtor();
      dt.items.add(fileObj);

      nextUndo.push({
        element: fileInput,
        controlKind: 'file',
        previousValue: '',
      });

      fileInput.files = dt.files;
      fileInput.dispatchEvent(new Ev('input', { bubbles: true }));
      fileInput.dispatchEvent(new Ev('change', { bubbles: true }));

      return fileInput.files && fileInput.files.length > 0
        ? { fieldKey: instr.fieldKey, label, status: 'filled' }
        : {
            fieldKey: instr.fieldKey,
            label,
            status: 'failed',
            reason: 'File attachment did not persist',
          };
    } catch (err) {
      return {
        fieldKey: instr.fieldKey,
        label,
        status: 'failed',
        reason:
          err instanceof Error
            ? `Invalid resume file payload: ${err.message}`
            : 'Invalid resume file payload',
      };
    }
  }

  if (tag === 'input' || tag === 'textarea') {
    const textEl = el as HTMLInputElement | HTMLTextAreaElement;
    nextUndo.push({ element: textEl, controlKind: instr.controlKind, previousValue: textEl.value });
    setNativeControlValue(textEl, instr.value);
    dispatchStandardEvents(textEl, instr.value);

    return textEl.value === instr.value
      ? { fieldKey: instr.fieldKey, label, status: 'filled' }
      : {
          fieldKey: instr.fieldKey,
          label,
          status: 'failed',
          reason: 'Input value did not persist after framework events',
        };
  }

  return {
    fieldKey: instr.fieldKey,
    label,
    status: 'skipped',
    reason: `Unsupported control kind (${instr.controlKind})`,
  };
}

async function fillCustomCombobox(
  instr: FillFieldInstruction,
  el: HTMLElement,
  label: string,
  nextUndo: UndoEntry[],
): Promise<FillFieldOutcome> {
  const doc = el.ownerDocument;
  const view = getElementView(el);
  const MouseEv = view.MouseEvent || view.Event;
  const tag = el.tagName.toLowerCase();
  const antDisplay =
    tag === 'input'
      ? (el
          .closest('.ant-select-selector')
          ?.querySelector('.ant-select-selection-item')
          ?.textContent?.trim() ?? '')
      : '';
  const prevValue =
    tag === 'input' ? (el as HTMLInputElement).value || antDisplay : (el.textContent || '').trim();

  const preExisting = snapshotVisibleMenus(doc);
  triggerComboboxOpen(el);

  let matchedOption: HTMLElement | null = null;
  for (let attempt = 0; attempt < 5; attempt++) {
    const optionEls = extractMenuOptionElements(findAssociatedMenuContainers(el, doc, preExisting));
    matchedOption = matchMenuOptionElement(optionEls, instr.value);
    if (matchedOption) break;
    await sleep(45);
  }

  if (!matchedOption && tag === 'input') {
    const inputEl = el as HTMLInputElement;
    setNativeControlValue(inputEl, instr.value);
    inputEl.dispatchEvent(new view.Event('input', { bubbles: true }));
    for (let attempt = 0; attempt < 4; attempt++) {
      await sleep(50);
      const optionEls = extractMenuOptionElements(
        findAssociatedMenuContainers(el, doc, preExisting),
      );
      matchedOption = matchMenuOptionElement(optionEls, instr.value);
      if (matchedOption) break;
    }
  }

  if (!matchedOption) {
    closeComboboxMenu(el);
    return {
      fieldKey: instr.fieldKey,
      label,
      status: 'skipped',
      reason: `No option matched "${instr.value}"`,
    };
  }

  nextUndo.push({
    element: el,
    controlKind: instr.controlKind,
    previousValue: prevValue,
  });

  matchedOption.dispatchEvent(new MouseEv('mousedown', { bubbles: true, cancelable: true }));
  matchedOption.dispatchEvent(new MouseEv('mouseup', { bubbles: true, cancelable: true }));
  matchedOption.click();

  return { fieldKey: instr.fieldKey, label, status: 'filled' };
}

export function executeAutofill(
  instructions: FillFieldInstruction[],
  elementMap: Map<string, HTMLElement>,
  labelLookup: Map<string, string>,
): FillExecutionReport {
  const filled: FillFieldOutcome[] = [];
  const skipped: FillFieldOutcome[] = [];
  const failed: FillFieldOutcome[] = [];
  const nextUndo: UndoEntry[] = [];

  for (const instr of instructions) {
    const label = labelLookup.get(instr.fieldKey) || instr.fieldKey;
    if (
      instr.safetyCategory === 'legal_declaration' ||
      instr.safetyCategory === 'sensitive_blocked'
    ) {
      skipped.push({
        fieldKey: instr.fieldKey,
        label,
        status: 'skipped',
        reason: 'Safety policy gate',
      });
      continue;
    }

    const el = elementMap.get(instr.fieldKey);
    if (!el) {
      failed.push({
        fieldKey: instr.fieldKey,
        label,
        status: 'failed',
        reason: 'Element no longer in DOM',
      });
      continue;
    }

    const outcome = executeSyncInstruction(instr, el, label, nextUndo);
    if (outcome.status === 'filled') filled.push(outcome);
    else if (outcome.status === 'skipped') skipped.push(outcome);
    else failed.push(outcome);
  }

  if (nextUndo.length > 0) {
    lastUndoStack = nextUndo;
  }

  return { filled, skipped, failed };
}

export async function executeAutofillAsync(
  instructions: FillFieldInstruction[],
  elementMap: Map<string, HTMLElement>,
  labelLookup: Map<string, string>,
): Promise<FillExecutionReport> {
  const filled: FillFieldOutcome[] = [];
  const skipped: FillFieldOutcome[] = [];
  const failed: FillFieldOutcome[] = [];
  const nextUndo: UndoEntry[] = [];

  for (const instr of instructions) {
    const label = labelLookup.get(instr.fieldKey) || instr.fieldKey;
    if (
      instr.safetyCategory === 'legal_declaration' ||
      instr.safetyCategory === 'sensitive_blocked'
    ) {
      skipped.push({
        fieldKey: instr.fieldKey,
        label,
        status: 'skipped',
        reason: 'Safety policy gate',
      });
      continue;
    }

    const el = elementMap.get(instr.fieldKey);
    if (!el) {
      failed.push({
        fieldKey: instr.fieldKey,
        label,
        status: 'failed',
        reason: 'Element no longer in DOM',
      });
      continue;
    }

    const outcome =
      instr.controlKind === 'custom_combobox'
        ? await fillCustomCombobox(instr, el, label, nextUndo)
        : executeSyncInstruction(instr, el, label, nextUndo);

    if (outcome.status === 'filled') filled.push(outcome);
    else if (outcome.status === 'skipped') skipped.push(outcome);
    else failed.push(outcome);
  }

  if (nextUndo.length > 0) {
    lastUndoStack = nextUndo;
  }

  return { filled, skipped, failed };
}

export function undoLastAutofill(): number {
  let restored = 0;
  for (const entry of lastUndoStack) {
    if (!entry.element.isConnected) continue;
    const tag = entry.element.tagName.toLowerCase();
    const Ev = getElementView(entry.element).Event;

    if (entry.controlKind === 'checkbox' && tag === 'input') {
      const cb = entry.element as HTMLInputElement;
      if (cb.checked !== Boolean(entry.previousChecked)) {
        cb.click();
        cb.dispatchEvent(new Ev('change', { bubbles: true }));
      }
      restored++;
    } else if (entry.controlKind === 'radio' && tag === 'input') {
      const radio = entry.element as HTMLInputElement;
      if (entry.previousChecked) {
        radio.click();
        radio.dispatchEvent(new Ev('change', { bubbles: true }));
      } else {
        radio.checked = false;
        radio.dispatchEvent(new Ev('change', { bubbles: true }));
      }
      restored++;
    } else if (entry.controlKind === 'file' && tag === 'input') {
      const fileInput = entry.element as HTMLInputElement;
      fileInput.value = '';
      fileInput.dispatchEvent(new Ev('change', { bubbles: true }));
      restored++;
    } else if (entry.controlKind === 'custom_combobox') {
      const fabricSelect = findFabricSelectElement(entry.element);
      if (fabricSelect) {
        setNativeControlValue(fabricSelect, entry.previousValue);
        dispatchStandardEvents(fabricSelect, entry.previousValue);
        restored++;
        continue;
      }

      if (tag === 'input' || tag === 'textarea' || tag === 'select') {
        const formEl = entry.element as HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement;
        setNativeControlValue(formEl, entry.previousValue);
        dispatchStandardEvents(formEl, entry.previousValue);
      }

      const doc = entry.element.ownerDocument;
      if (entry.previousValue) {
        const preExisting = snapshotVisibleMenus(doc);
        triggerComboboxOpen(entry.element);
        const optionEls = extractMenuOptionElements(
          findAssociatedMenuContainers(entry.element, doc, preExisting),
        );
        const prevOption = matchMenuOptionElement(optionEls, entry.previousValue);
        if (prevOption) {
          const MouseEv = getElementView(prevOption).MouseEvent || Ev;
          prevOption.dispatchEvent(new MouseEv('mousedown', { bubbles: true, cancelable: true }));
          prevOption.dispatchEvent(new MouseEv('mouseup', { bubbles: true, cancelable: true }));
          prevOption.click();
        } else {
          closeComboboxMenu(entry.element);
          const displayTarget =
            entry.element.querySelector('.ant-select-selection-item, span') ||
            (entry.element.children.length === 0 ? entry.element : null);
          if (displayTarget) {
            displayTarget.textContent = entry.previousValue;
          }
          entry.element.dispatchEvent(new Ev('change', { bubbles: true }));
        }
      } else {
        const clearBtn = entry.element
          .closest('.ant-select, [class*="select"]')
          ?.querySelector('.ant-select-clear, [aria-label*="clear" i]') as HTMLElement | null;
        if (clearBtn) {
          clearBtn.click();
        } else {
          const displayTarget = tag !== 'input' ? entry.element.querySelector('span') : null;
          if (displayTarget) {
            displayTarget.textContent = '';
          }
        }
        closeComboboxMenu(entry.element);
        entry.element.dispatchEvent(new Ev('change', { bubbles: true }));
      }
      restored++;
    } else if (tag === 'input' || tag === 'textarea' || tag === 'select') {
      const formEl = entry.element as HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement;
      setNativeControlValue(formEl, entry.previousValue);
      dispatchStandardEvents(formEl, entry.previousValue);
      restored++;
    }
  }
  lastUndoStack = [];
  return restored;
}
