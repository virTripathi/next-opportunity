import { Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { AppConfig } from '../../config/configuration';
import { RequestContext } from '../../common/context/request-context';
import { invokeLlmWithHttpErrors } from '../../common/llm/llm-error.util';
import { LlmHarness } from '../../ranking/harness/llm-harness.interface';

/**
 * Resolves the active LLM provider for outreach operations (BYOK when unlocked in HTTP,
 * or server provider in worker/configured environments), or null for deterministic fallback.
 */
export function resolveOutreachLlmProvider(
  configService: ConfigService<AppConfig, true>,
  llmHarness?: LlmHarness,
): string | null {
  if (!llmHarness) {
    return null;
  }
  const byok = RequestContext.getByokCredentials();
  if (byok) {
    return byok.provider;
  }
  const configured = configService.get('RANKING_PROVIDER', { infer: true });
  return configured === 'gemini' || configured === 'ollama' ? configured : null;
}

/**
 * Translates raw LLM harness / HTTP / schema validation failures into explicit HTTP exceptions
 * (429 / 503) without swallowing errors or fabricating fallback outputs.
 */
export async function invokeOutreachStructuredLlm<T>(
  logger: Logger,
  provider: string,
  operation: string,
  invoke: () => Promise<T>,
): Promise<T> {
  return invokeLlmWithHttpErrors(logger, provider, operation, invoke);
}
