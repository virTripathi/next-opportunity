import type {
  AutofillSuggestionOrigin,
  CanonicalFieldSlot,
  PendingSubmittedAnswerCandidate,
  ScannedFormField,
} from '@next-opportunity/shared-types';
import { escapeCssIdentifier } from './dom-compat';

const PROFILE_IDENTITY_SLOTS = new Set<CanonicalFieldSlot>([
  'firstName',
  'middleName',
  'lastName',
  'fullName',
  'preferredName',
  'email',
  'mobilePhone',
  'homePhone',
  'addressLine1',
  'addressLine2',
  'postalCode',
  'linkedinUrl',
  'githubUrl',
  'portfolioUrl',
  'resumeFile',
]);

function readLiveControlValue(
  el: HTMLElement,
  field: ScannedFormField,
): string {
  const tag = el.tagName.toLowerCase();

  if (field.controlKind === 'select' && tag === 'select') {
    const select = el as HTMLSelectElement;
    const selected = select.selectedOptions?.[0];
    const text = (selected?.textContent || select.value || '').trim();
    return /^[-–—]+$/.test(text) || /^select$/i.test(text) ? '' : text;
  }

  if (field.controlKind === 'radio') {
    const radios =
      tag === 'input'
        ? [el as HTMLInputElement]
        : (Array.from(el.querySelectorAll('input[type="radio"]')) as HTMLInputElement[]);
    const checked = radios.find((r) => r.checked);
    if (!checked) return '';
    const id = checked.getAttribute('id');
    const explicitLabel = id
      ? el.ownerDocument?.querySelector(`label[for="${escapeCssIdentifier(id, el.ownerDocument)}"]`)
          ?.textContent
      : '';
    return (explicitLabel || checked.closest('label')?.textContent || checked.value || '').trim();
  }

  if (field.controlKind === 'checkbox' && tag === 'input') {
    return (el as HTMLInputElement).checked ? 'Yes' : '';
  }

  if (field.controlKind === 'custom_combobox') {
    const raw = (el as HTMLInputElement).value ?? el.textContent ?? '';
    const trimmed = raw.replace(/\s+/g, ' ').trim();
    return /^[-–—]+$/.test(trimmed) || /^(select|choose)\b/i.test(trimmed) ? '' : trimmed;
  }

  if (tag === 'input' || tag === 'textarea') {
    return ((el as HTMLInputElement | HTMLTextAreaElement).value || '').trim();
  }

  if (el.getAttribute('contenteditable') === 'true') {
    return (el.textContent || '').trim();
  }

  return '';
}

export function extractSubmittableAnswers(
  elementMap: Map<string, HTMLElement>,
  fieldMetaMap: Map<string, ScannedFormField>,
  originMap: Map<string, AutofillSuggestionOrigin>,
): PendingSubmittedAnswerCandidate[] {
  const candidates: PendingSubmittedAnswerCandidate[] = [];

  for (const [fieldKey, field] of fieldMetaMap.entries()) {
    if (
      field.safetyCategory === 'legal_declaration' ||
      field.safetyCategory === 'sensitive_blocked' ||
      field.controlKind === 'file' ||
      field.inputType === 'password'
    ) {
      continue;
    }

    const origin = originMap.get(fieldKey);
    const isIdentitySlot =
      field.canonicalSlot !== null && PROFILE_IDENTITY_SLOTS.has(field.canonicalSlot);

    // Save non-identity custom/open-ended questions OR any field populated via AI / Q&A / manual edits
    if (isIdentitySlot && origin !== 'ai_draft') {
      continue;
    }

    const el = elementMap.get(fieldKey);
    if (!el) continue;

    const liveValue = readLiveControlValue(el, field);
    if (!liveValue) continue;

    const questionText =
      field.sectionTitle && /^\s*salary\s*$/i.test(field.label)
        ? `${field.sectionTitle} (${field.label})`
        : field.label;

    const source: PendingSubmittedAnswerCandidate['source'] =
      origin === 'ai_draft'
        ? 'ai_draft'
        : origin === 'saved_answer'
          ? 'saved_answer'
          : 'manual';

    // Capture if custom unresolved question OR answered by AI OR reused from saved Q&A bank
    if (field.canonicalSlot === null || origin === 'ai_draft' || origin === 'saved_answer' || origin === 'user') {
      candidates.push({
        fieldKey,
        questionText,
        answerText: liveValue,
        canonicalSlot: field.canonicalSlot,
        controlKind: field.controlKind,
        source,
      });
    }
  }

  return candidates;
}

export function isSubmitActionButton(el: HTMLElement): boolean {
  const buttonEl = el.closest('button, input[type="submit"], input[type="button"], [role="button"]') as
    | HTMLElement
    | null;
  if (!buttonEl) return false;

  const type = (buttonEl.getAttribute('type') || '').toLowerCase();
  const label = (
    buttonEl.textContent ||
    (buttonEl as HTMLInputElement).value ||
    buttonEl.getAttribute('aria-label') ||
    ''
  )
    .replace(/\s+/g, ' ')
    .trim();

  if (/\b(next|continue|back|previous|cancel|clear|save\s+draft|upload|browse|search)\b/i.test(label)) {
    return false;
  }

  if (type === 'submit') {
    return true;
  }

  return /\b(submit(\s+application)?|apply(\s+now)?|send\s+application|complete\s+application|finish\s+application)\b/i.test(
    label,
  );
}
