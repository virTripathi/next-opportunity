import { HttpException, HttpStatus, Logger, ServiceUnavailableException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { AppConfig } from '../config/configuration';
import { RequestContext } from '../common/context/request-context';
import { ByokKeyRequiredException } from '../common/errors';
import { LlmHarness } from '../ranking/harness/llm-harness.interface';
import { LlmQuotaExceededError } from '../ranking/harness/llm-quota-exceeded.error';

/**
 * Ensures an active AI provider is available (BYOK on live HTTP requests, or server config otherwise).
 */
export function resolveActiveLlmProvider(
  harness: LlmHarness,
  configService?: ConfigService<AppConfig, true>,
): string {
  const byok = RequestContext.getByokCredentials();
  if (byok) {
    return byok.provider;
  }

  if (RequestContext.getSource() === 'http') {
    throw new ByokKeyRequiredException();
  }

  const configured = configService?.get('RANKING_PROVIDER', { infer: true });
  const provider = configured ?? harness.providerName;

  if (provider !== 'gemini' && provider !== 'ollama') {
    throw new ServiceUnavailableException(
      `This AI feature requires Gemini or Ollama to be configured (RANKING_PROVIDER is currently "${provider}").`,
    );
  }

  return provider;
}

/**
 * Invokes an LLM operation and maps quota / provider failures to explicit HTTP exceptions
 * without swallowing or masking real errors.
 */
export async function invokeJobLlm<T>(
  logger: Logger,
  provider: string,
  operation: string,
  invoke: () => Promise<T>,
): Promise<T> {
  try {
    return await invoke();
  } catch (err: unknown) {
    if (err instanceof HttpException) {
      throw err;
    }
    if (err instanceof LlmQuotaExceededError) {
      throw new HttpException(err.message, HttpStatus.TOO_MANY_REQUESTS);
    }
    const detail = err instanceof Error ? err.message : String(err);
    logger.warn(`${operation} failed (${provider}): ${detail}`);
    throw new ServiceUnavailableException(`${operation} failed (${provider}): ${detail}`);
  }
}
