import { HttpException, Logger, ServiceUnavailableException } from '@nestjs/common';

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
