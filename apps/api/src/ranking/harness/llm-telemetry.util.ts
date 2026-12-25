import { Logger } from '@nestjs/common';
import type { ByokProvider } from '@runglane/shared-types';
import type { LlmPurpose } from './llm-harness.interface';

export interface LlmUsageMetrics {
  provider: ByokProvider;
  model: string;
  purpose?: LlmPurpose;
  latencyMs: number;
  promptTokens?: number;
  cachedTokens?: number;
  thinkingTokens?: number;
  outputTokens?: number;
  totalTokens?: number;
  cacheHit?: boolean;
  serviceTier?: 'default' | 'flex';
}

const telemetryLogger = new Logger('LlmTelemetry');

export function logLlmUsage(metrics: LlmUsageMetrics): void {
  const cacheHit =
    typeof metrics.cachedTokens === 'number' ? metrics.cachedTokens > 0 : metrics.cacheHit;
  telemetryLogger.log(
    JSON.stringify({
      event: 'llm_usage',
      provider: metrics.provider,
      model: metrics.model,
      purpose: metrics.purpose ?? 'unspecified',
      latencyMs: metrics.latencyMs,
      ...(metrics.promptTokens !== undefined ? { promptTokens: metrics.promptTokens } : {}),
      ...(metrics.cachedTokens !== undefined ? { cachedTokens: metrics.cachedTokens } : {}),
      ...(metrics.thinkingTokens !== undefined ? { thinkingTokens: metrics.thinkingTokens } : {}),
      ...(metrics.outputTokens !== undefined ? { outputTokens: metrics.outputTokens } : {}),
      ...(metrics.totalTokens !== undefined ? { totalTokens: metrics.totalTokens } : {}),
      ...(cacheHit !== undefined ? { cacheHit } : {}),
      ...(metrics.serviceTier ? { serviceTier: metrics.serviceTier } : {}),
    }),
  );
}
