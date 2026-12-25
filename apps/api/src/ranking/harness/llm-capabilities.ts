import {
  BYOK_PROVIDER_CATALOG,
  BYOK_TASK_TIER_MODELS,
  type ByokProvider,
} from '@runglane/shared-types';
import type { LlmPurpose, LlmThinkingLevel } from './llm-harness.interface';

export type ThinkingMode = 'level' | 'budget' | 'none';

export interface ModelCapabilities {
  thinkingMode: ThinkingMode;
  supportsTemperature: boolean;
  usesResponsesApi: boolean;
  supportsPromptCaching: boolean;
  supportsServiceTierFlex: boolean;
  supportsStrictSchemaStopReason: boolean;
}

const FAST_TIER_PURPOSES = new Set<LlmPurpose>([
  'ranking',
  'cv',
  'outreach',
  'translation',
  'autofill',
  'verify',
]);

const CURATED_MODELS_BY_PROVIDER: Record<ByokProvider, Set<string>> = {
  gemini: new Set(BYOK_PROVIDER_CATALOG.gemini.models.map((m) => m.id)),
  openai: new Set(BYOK_PROVIDER_CATALOG.openai.models.map((m) => m.id)),
  anthropic: new Set(BYOK_PROVIDER_CATALOG.anthropic.models.map((m) => m.id)),
  ollama: new Set(BYOK_PROVIDER_CATALOG.ollama.models.map((m) => m.id)),
};

/**
 * Resolves declarative provider/model capabilities so strategies avoid
 * scattering hardcoded model-name conditionals.
 */
export function resolveModelCapabilities(provider: ByokProvider, model: string): ModelCapabilities {
  const normalized = model.toLowerCase();

  if (provider === 'gemini') {
    const isGemini3OrNewer = /^gemini-(?:[3-9]|\d{2,})/.test(normalized);
    const isGemini25 = normalized.startsWith('gemini-2.5');
    return {
      thinkingMode: isGemini3OrNewer ? 'level' : isGemini25 ? 'budget' : 'none',
      supportsTemperature: true,
      usesResponsesApi: false,
      supportsPromptCaching: true,
      supportsServiceTierFlex: false,
      supportsStrictSchemaStopReason: false,
    };
  }

  if (provider === 'openai') {
    const isReasoningSeries = /^gpt-(?:5|6|[7-9])|^o[1-9]/.test(normalized);
    return {
      thinkingMode: isReasoningSeries ? 'level' : 'none',
      supportsTemperature: !isReasoningSeries,
      usesResponsesApi: true,
      supportsPromptCaching: true,
      supportsServiceTierFlex: isReasoningSeries,
      supportsStrictSchemaStopReason: false,
    };
  }

  if (provider === 'anthropic') {
    const isClaude56OrNewer = /claude-(?:opus|sonnet)-(?:5-(?:[6-9]|\d{2,})|[6-9])/.test(
      normalized,
    );
    return {
      thinkingMode: 'none',
      supportsTemperature: true,
      usesResponsesApi: false,
      supportsPromptCaching: true,
      supportsServiceTierFlex: false,
      supportsStrictSchemaStopReason: isClaude56OrNewer,
    };
  }

  return {
    thinkingMode: 'none',
    supportsTemperature: true,
    usesResponsesApi: false,
    supportsPromptCaching: false,
    supportsServiceTierFlex: false,
    supportsStrictSchemaStopReason: false,
  };
}

/**
 * Single-key task-tier routing:
 * If the user picked a curated catalog model, lightweight purposes automatically
 * route to the provider's low-cost fast model. Custom model IDs are always preserved.
 */
export function resolveModelForPurpose(
  provider: ByokProvider,
  selectedModel: string,
  purpose?: LlmPurpose,
): string {
  if (!purpose || provider === 'ollama' || !FAST_TIER_PURPOSES.has(purpose)) {
    return selectedModel;
  }
  const curated = CURATED_MODELS_BY_PROVIDER[provider];
  if (!curated.has(selectedModel)) {
    return selectedModel;
  }
  return BYOK_TASK_TIER_MODELS[provider].fast;
}

export function resolveDefaultThinkingLevel(
  purpose?: LlmPurpose,
  explicit?: LlmThinkingLevel,
): LlmThinkingLevel | undefined {
  if (explicit) return explicit;
  if (!purpose) return undefined;
  if (purpose === 'verify' || purpose === 'outreach' || purpose === 'translation') {
    return 'minimal';
  }
  if (purpose === 'ranking' || purpose === 'cv' || purpose === 'autofill') {
    return 'minimal';
  }
  return 'low';
}

export function estimateOllamaNumCtx(
  systemPrompt: string,
  userPrompt: string,
  maxTokens = 2048,
): number {
  const approxInputTokens = Math.ceil((systemPrompt.length + userPrompt.length) / 3.5);
  const desired = approxInputTokens + maxTokens + 512;
  const rounded = Math.ceil(desired / 1024) * 1024;
  return Math.max(4096, Math.min(32768, rounded));
}
