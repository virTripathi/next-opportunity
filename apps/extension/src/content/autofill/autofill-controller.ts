import type {
  AutofillProfileBundle,
  AutofillProposalItem,
  AutofillSuggestionOrigin,
  FillExecutionReport,
  FillFieldInstruction,
  JobFormGateResult,
  PendingSubmittedAnswerCandidate,
  ScannedFieldOption,
  ScannedFormField,
} from '@next-opportunity/shared-types';
import { detectJobApplicationForm, type FormGateOptions } from './form-gate';
import { scanDocumentFormFields } from './dom-scanner';
import { buildDeterministicProposals, classifyScannedFields } from './field-classifier';
import {
  executeAutofill,
  executeAutofillAsync,
  probeComboboxOptions,
  undoLastAutofill,
} from './framework-actuator';
import { extractSubmittableAnswers } from './submit-capture';

export interface FrameAutofillScanOutput {
  gate: JobFormGateResult;
  fields: ScannedFormField[];
  proposals: AutofillProposalItem[];
}

let cachedElementMap = new Map<string, HTMLElement>();
let cachedLabelMap = new Map<string, string>();
let cachedFieldMetaMap = new Map<string, ScannedFormField>();
let cachedOriginMap = new Map<string, AutofillSuggestionOrigin>();
let lastScanBaseUrl = '';

export function scanFrameForAutofill(
  doc: Document,
  pageUrl: string,
  frameId: number,
  bundle: AutofillProfileBundle<Date | string> | null,
  options: FormGateOptions = {},
): FrameAutofillScanOutput {
  const baseUrl = pageUrl.split('#')[0];
  if (baseUrl !== lastScanBaseUrl) {
    cachedOriginMap = new Map();
    lastScanBaseUrl = baseUrl;
  }

  const gate = detectJobApplicationForm(doc, pageUrl, options);

  if (!gate.isJobApplicationForm) {
    cachedElementMap = new Map();
    cachedLabelMap = new Map();
    cachedFieldMetaMap = new Map();
    cachedOriginMap = new Map();
    return { gate, fields: [], proposals: [] };
  }

  const scan = scanDocumentFormFields(doc, frameId);
  const classified = classifyScannedFields(scan.fields);

  cachedElementMap = scan.elementMap;
  cachedLabelMap = new Map(classified.map((f) => [f.fieldKey, f.label]));
  cachedFieldMetaMap = new Map(classified.map((f) => [f.fieldKey, f]));

  const proposals = bundle ? buildDeterministicProposals(classified, bundle) : [];
  for (const p of proposals) {
    if (p.suggestionOrigin) {
      cachedOriginMap.set(p.fieldKey, p.suggestionOrigin);
    }
  }
  return { gate, fields: classified, proposals };
}

export function markFrameProposalOrigins(origins: Record<string, AutofillSuggestionOrigin>): void {
  for (const [key, origin] of Object.entries(origins)) {
    cachedOriginMap.set(key, origin);
  }
}

export function collectFrameSubmittedAnswers(): PendingSubmittedAnswerCandidate[] {
  if (cachedElementMap.size === 0 || cachedFieldMetaMap.size === 0) {
    return [];
  }
  return extractSubmittableAnswers(cachedElementMap, cachedFieldMetaMap, cachedOriginMap);
}

export function hasScannedAutofillControls(): boolean {
  return cachedElementMap.size > 0;
}

export function applyFrameAutofill(instructions: FillFieldInstruction[]): FillExecutionReport {
  return executeAutofill(instructions, cachedElementMap, cachedLabelMap);
}

export function applyFrameAutofillAsync(
  instructions: FillFieldInstruction[],
): Promise<FillExecutionReport> {
  return executeAutofillAsync(instructions, cachedElementMap, cachedLabelMap);
}

export async function loadFrameFieldOptions(fieldKey: string): Promise<ScannedFieldOption[]> {
  const el = cachedElementMap.get(fieldKey);
  if (!el) return [];
  return probeComboboxOptions(el);
}

export function undoFrameAutofill(): number {
  return undoLastAutofill();
}
