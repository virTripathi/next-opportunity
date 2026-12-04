import type { ScannedFieldOption } from '@next-opportunity/shared-types';
import { escapeCssIdentifier, isElementNode } from './dom-compat';

const MENU_CONTAINER_SELECTOR =
  '[role="listbox"], [role="menu"], ul.fab-MenuList, .select__menu-list, .ant-select-dropdown:not(.ant-select-dropdown-hidden), [data-automation-id="activeListContainer"], [data-radix-select-viewport], [data-radix-popper-content-wrapper], [data-headlessui-state="open"]';

const DIFF_MENU_FALLBACK_SELECTOR =
  '[role="listbox"], [role="menu"], .ant-select-dropdown:not(.ant-select-dropdown-hidden), ul, [data-radix-popper-content-wrapper], [class*="dropdown" i], [class*="menu" i], [class*="popover" i]';

const STRICT_MENU_OPTION_SELECTOR =
  '[role="option"], .ant-select-item-option, [data-automation-id*="promptOption"], [role="menuitem"], .fab-MenuOption, .select__option, li[data-value]';

const FALLBACK_MENU_OPTION_SELECTOR = 'li button, li, button';

const PLACEHOLDER_OPTION_REGEX = /^[-–—]*\s*(select|choose|none)\s*[-–—]*$/i;

function normalizeOptionText(raw?: string | null): string {
  return (raw || '').replace(/\s+/g, ' ').trim();
}

export function snapshotVisibleMenus(doc: Document): Set<Element> {
  return new Set(Array.from(doc.querySelectorAll(DIFF_MENU_FALLBACK_SELECTOR)));
}

export function findAssociatedMenuContainers(
  trigger: HTMLElement,
  doc: Document,
  preExistingMenus?: Set<Element>,
): HTMLElement[] {
  const containers: HTMLElement[] = [];
  const seen = new Set<Element>();

  const add = (candidate: Element | null | undefined) => {
    if (!candidate || !isElementNode(candidate)) return;
    const antDropdown = candidate.closest('.ant-select-dropdown');
    const resolved =
      antDropdown && !antDropdown.classList.contains('ant-select-dropdown-hidden')
        ? antDropdown
        : candidate;
    if (seen.has(resolved)) return;
    if (
      resolved.classList.contains('iti__country-list') &&
      !trigger.closest('.iti__country-container')
    ) {
      return;
    }
    seen.add(resolved);
    containers.push(resolved as HTMLElement);
  };

  const refAttrs = [
    trigger.getAttribute('aria-controls'),
    trigger.getAttribute('aria-owns'),
    trigger.getAttribute('data-menu-id'),
  ]
    .filter(Boolean)
    .flatMap((v) => String(v).split(/\s+/));

  for (const id of refAttrs) {
    add(doc.getElementById(id));
  }

  const triggerId = trigger.getAttribute('id');
  if (triggerId && triggerId.endsWith('-input')) {
    add(doc.getElementById(triggerId.replace(/-input$/, '-listbox')));
  }

  const selectContainer = trigger.closest('.select__control')?.parentElement;
  if (selectContainer) {
    selectContainer
      .querySelectorAll<HTMLElement>('.select__menu-list, [role="listbox"]')
      .forEach((m) => add(m));
  }

  if (preExistingMenus) {
    for (const candidate of Array.from(
      doc.querySelectorAll<HTMLElement>(MENU_CONTAINER_SELECTOR),
    )) {
      if (!preExistingMenus.has(candidate)) {
        add(candidate);
      }
    }
    if (containers.length === 0) {
      const searchScopes: Array<Element | Document> = [
        trigger.closest('form, [role="form"], [role="dialog"]') || doc,
        doc,
      ];
      for (const scope of searchScopes) {
        for (const candidate of Array.from(
          scope.querySelectorAll<HTMLElement>(DIFF_MENU_FALLBACK_SELECTOR),
        )) {
          if (preExistingMenus.has(candidate) || candidate.contains(trigger)) continue;
          const items = candidate.querySelectorAll(
            'li, button, [role="option"], [role="menuitem"]',
          );
          if (items.length >= 2 && items.length <= 250) {
            add(candidate);
          }
        }
        if (containers.length > 0) break;
      }
    }
  }

  return containers;
}

export function extractMenuOptionElements(containers: HTMLElement[]): HTMLElement[] {
  const options: HTMLElement[] = [];
  const seen = new Set<Element>();

  for (const container of containers) {
    let found = Array.from(container.querySelectorAll<HTMLElement>(STRICT_MENU_OPTION_SELECTOR));
    if (found.length === 0) {
      found = Array.from(container.querySelectorAll<HTMLElement>(FALLBACK_MENU_OPTION_SELECTOR));
    }
    if (found.length === 0) {
      found = Array.from(container.children).filter(
        (child): child is HTMLElement =>
          isElementNode(child) &&
          ['li', 'button', 'div', 'span'].includes(child.tagName.toLowerCase()),
      );
    }

    for (const item of found) {
      if (seen.has(item)) continue;
      if (item.getAttribute('aria-disabled') === 'true' || (item as HTMLButtonElement).disabled) {
        continue;
      }
      seen.add(item);
      options.push(item);
    }
  }

  return options;
}

export function extractMenuOptions(containers: HTMLElement[]): ScannedFieldOption[] {
  const optionEls = extractMenuOptionElements(containers);
  const results: ScannedFieldOption[] = [];
  const seenLabels = new Set<string>();

  for (const el of optionEls) {
    const label = normalizeOptionText(el.textContent || el.getAttribute('aria-label'));
    const rawValue = normalizeOptionText(el.getAttribute('data-value') || el.getAttribute('value'));
    const value = rawValue || label;

    if (!label || PLACEHOLDER_OPTION_REGEX.test(label)) continue;
    const dedupeKey = `${value.toLowerCase()}::${label.toLowerCase()}`;
    if (seenLabels.has(dedupeKey)) continue;
    seenLabels.add(dedupeKey);

    results.push({ value, label });
  }

  return results;
}

export function extractReactSelectDisplayValue(el: HTMLElement): string {
  const reactSingle = el
    .closest('.select__control')
    ?.querySelector<HTMLElement>('.select__single-value');
  if (reactSingle) {
    return normalizeOptionText(reactSingle.textContent);
  }

  const antSelection = el
    .closest('.ant-select-selector')
    ?.querySelector<HTMLElement>('.ant-select-selection-item');
  return normalizeOptionText(antSelection?.getAttribute('title') || antSelection?.textContent);
}

export function findFabricSelectElement(el: HTMLElement): HTMLSelectElement | null {
  const fabric = el
    .closest('[data-fabric-component="Select"]')
    ?.querySelector<HTMLSelectElement>('select');
  if (fabric) return fabric;

  if (el.tagName.toLowerCase() === 'button' || el.getAttribute('role') === 'button') {
    const parent = el.parentElement;
    if (
      parent &&
      !parent.matches('form, body, main, section') &&
      parent.querySelectorAll('select').length === 1
    ) {
      return (
        parent.querySelector<HTMLSelectElement>(
          'select[aria-hidden="true"], select.sr-only, select[tabindex="-1"]',
        ) ?? null
      );
    }
  }
  return null;
}

export function extractNativeSelectOptions(selectEl: HTMLSelectElement): ScannedFieldOption[] {
  return Array.from(selectEl.options)
    .filter((opt) => {
      if (opt.disabled || opt.value === '') return false;
      const text = normalizeOptionText(opt.textContent || opt.label);
      return text.length > 0 && !PLACEHOLDER_OPTION_REGEX.test(text);
    })
    .map((opt) => ({
      value: opt.value,
      label: normalizeOptionText(opt.textContent || opt.label),
    }));
}

export function escapeAttributeValue(value: string, doc: Document): string {
  return escapeCssIdentifier(value, doc);
}
