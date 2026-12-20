import { z } from 'zod';

/**
 * Parameters for a structured LLM completion request.
 */
export interface LlmCompletionRequest<T> {
  systemPrompt: string;
  userPrompt: string;
  schema: z.ZodType<T, z.ZodTypeDef, any>;
  purpose?: 'ranking' | 'cv' | 'outreach' | 'translation' | 'tailoring' | 'autofill';
  onProvider?: (provider: string, model: string) => void;
  temperature?: number;
  maxTokens?: number;
  responseSchema?: Record<string, unknown>;
}

/**
 * Abstract interface for LLM harnesses.
 * Both the custom HTTP implementation and future harnesses (e.g. Vercel AI SDK)
 * implement this contract.
 */
export abstract class LlmHarness {
  /**
   * Generates a validated structured object conforming to the given Zod schema.
   */
  abstract generateStructured<T>(request: LlmCompletionRequest<T>): Promise<T>;

  /** Name of the active provider (e.g. 'gemini' | 'ollama') */
  abstract get providerName(): string;

  /** Name of the active model (e.g. 'gemini-2.0-flash' | 'llama3.2') */
  abstract get modelName(): string;
}

/** Capture attribution per completion, even when several calls run concurrently. */
export function completionSource(harness: LlmHarness) {
  const source = { provider: harness.providerName, model: harness.modelName };
  const onProvider = (provider: string, model: string) =>
    Object.assign(source, { provider, model });
  return { source, onProvider };
}
