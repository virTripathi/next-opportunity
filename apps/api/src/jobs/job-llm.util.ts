import { Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { AppConfig } from '../config/configuration';
import { LlmHarness } from '../ranking/harness/llm-harness.interface';
import {
  invokeLlmWithHttpErrors,
  resolveActiveLlmProviderOrThrow,
} from '../common/llm/llm-error.util';

/**
 * Ensures an active AI provider is available (BYOK on live HTTP requests, or server config otherwise).
 */
export function resolveActiveLlmProvider(
  harness: LlmHarness,
  configService?: ConfigService<AppConfig, true>,
): string {
  return resolveActiveLlmProviderOrThrow(harness, configService, 'This AI feature');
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
  return invokeLlmWithHttpErrors(logger, provider, operation, invoke);
}
