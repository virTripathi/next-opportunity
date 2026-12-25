import { z } from 'zod';

export type LlmPurpose =
  'ranking' | 'report' | 'cv' | 'outreach' | 'translation' | 'tailoring' | 'autofill' | 'verify';

export type LlmThinkingLevel = 'minimal' | 'low' | 'medium' | 'high';

/**
 * Parameters for a structured LLM completion request.
 */
export interface LlmCompletionRequest<T> {
  systemPrompt: string;
  userPrompt: string;
  schema: z.ZodType<T, z.ZodTypeDef, any>;
  purpose?: LlmPurpose;
  onProvider?: (provider: string, model: string) => void;
  temperature?: number;
  maxTokens?: number;
  responseSchema?: Record<string, unknown>;
  schemaName?: string;
  thinkingLevel?: LlmThinkingLevel;
  serviceTier?: 'default' | 'flex';
  /** Optional static user context block placed before dynamic payload for prefix caching. */
  cacheableContext?: string;
}

/**
 * Abstract interface for LLM harnesses.
 * Both the custom HTTP implementation and future harnesses implement this contract.
 */
export abstract class LlmHarness {
  /**
   * Generates a validated structured object conforming to the given Zod schema.
   */
  abstract generateStructured<T>(request: LlmCompletionRequest<T>): Promise<T>;

  /** Name of the active provider (e.g. 'gemini' | 'ollama') */
  abstract get providerName(): string;

  /** Name of the active model (e.g. 'gemini-3.5-flash-lite' | 'llama3.2') */
  abstract get modelName(): string;
}

/** Capture attribution per completion, even when several calls run concurrently. */
export function completionSource(harness: LlmHarness) {
  const source = { provider: harness.providerName, model: harness.modelName };
  const onProvider = (provider: string, model: string) =>
    Object.assign(source, { provider, model });
  return { source, onProvider };
}
