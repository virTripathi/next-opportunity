import { HttpException, Logger, ServiceUnavailableException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { AppConfig } from '../../config/configuration';
import { RequestContext } from '../../common/context/request-context';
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
 * Translates raw LLM harness / HTTP / schema validation failures into explicit 503
 * ServiceUnavailableException without swallowing errors or fabricating fallback outputs.
 */
export async function invokeOutreachStructuredLlm<T>(
  logger: Logger,
  provider: string,
  operation: string,
  invoke: () => Promise<T>,
): Promise<T> {
  try {
    return await invoke();
  } catch (err) {
    if (err instanceof HttpException) {
      throw err;
    }
    const detail = err instanceof Error ? err.message : String(err);
    logger.warn(`${operation} failed with provider "${provider}": ${detail}`);
    throw new ServiceUnavailableException(`${operation} failed (${provider}): ${detail}`);
  }
}
