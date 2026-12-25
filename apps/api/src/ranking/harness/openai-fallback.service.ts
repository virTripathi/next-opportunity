import { Injectable, Logger, ServiceUnavailableException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { AppConfig } from '../../config/configuration';
import { PrismaService } from '../../storage/prisma.service';
import { HttpClientError, HttpClientService } from '../../common/http/http-client.service';
import { LLM_PROVIDER_STRATEGIES, ProviderInvokeParams } from './llm-provider-strategies';
import {
  getNextUtcMidnight,
  LlmQuotaExceededError,
  parseQuotaExceeded,
} from './llm-quota-exceeded.error';

@Injectable()
export class OpenAiFallbackService {
  private readonly logger = new Logger(OpenAiFallbackService.name);
  private retryGeminiAt = 0;
  private probing = false;

  constructor(
    private readonly config: ConfigService<AppConfig, true>,
    private readonly db: PrismaService,
  ) {}

  async canProcessOutreach(userId?: string) {
    if (!userId) return false;
    const user = await this.db.user.findUnique({
      where: { id: userId },
      select: { outreachOpenAiConsentAt: true, isActive: true },
    });
    return Boolean(user?.isActive && user.outreachOpenAiConsentAt);
  }

  private async getGeminiCooldownUntil(): Promise<number> {
    if (typeof this.db.llmProviderState?.findUnique === 'function') {
      const state = await this.db.llmProviderState.findUnique({
        where: { provider: 'gemini' },
        select: { cooldownUntil: true },
      });
      if (state) {
        this.retryGeminiAt = Math.max(this.retryGeminiAt, state.cooldownUntil.getTime());
      }
    }
    return this.retryGeminiAt;
  }

  private async setGeminiCooldownUntil(timestampMs: number): Promise<void> {
    this.retryGeminiAt = timestampMs;
    if (typeof this.db.llmProviderState?.upsert === 'function') {
      const cooldownUntil = new Date(timestampMs);
      await this.db.llmProviderState.upsert({
        where: { provider: 'gemini' },
        create: { provider: 'gemini', cooldownUntil },
        update: { cooldownUntil },
      });
    }
  }

  async invoke<T>(client: HttpClientService, params: ProviderInvokeParams<T>) {
    const longForm =
      params.request.purpose === 'cv' ||
      params.request.purpose === 'tailoring' ||
      params.request.purpose === 'report' ||
      params.request.purpose === 'translation';
    const budget = Math.min(longForm ? 60000 : 30000, params.timeoutMs);
    const deadline = Date.now() + budget;
    let reason = 'Gemini in cooldown';
    const cooldownUntil = await this.getGeminiCooldownUntil();

    if (Date.now() >= cooldownUntil && !this.probing) {
      const probe = cooldownUntil > 0;
      if (probe) this.probing = true;
      try {
        const text = await LLM_PROVIDER_STRATEGIES.gemini.invoke(client, {
          ...params,
          maxRetries: 0,
          timeoutMs: Math.floor(budget / 2),
        });
        if (cooldownUntil > 0) {
          await this.setGeminiCooldownUntil(0);
        } else {
          this.retryGeminiAt = 0;
        }
        return { text, provider: 'gemini', model: params.model };
      } catch (error) {
        if (
          !(error instanceof HttpClientError) ||
          ![0, 429, 500, 502, 503, 504].includes(error.status)
        )
          throw error;
        reason = 'Gemini ' + (error.status || error.statusText);
        const quota = error.status === 429 ? parseQuotaExceeded(error.message) : null;
        await this.setGeminiCooldownUntil(quota?.resetAt.getTime() ?? Date.now() + 60000);
      } finally {
        if (probe) this.probing = false;
      }
    }

    const model = this.config.get('OPENAI_FALLBACK_MODEL', { infer: true });
    const limit = this.config.get('OPENAI_FALLBACK_DAILY_LIMIT', { infer: true });
    const day = new Date().toISOString().slice(0, 10);
    const reserved = await this.db.$executeRaw`
     INSERT INTO "OpenAiFallbackUsage" ("day","attempts") VALUES (${day},1)
     ON CONFLICT ("day") DO UPDATE SET "attempts"="OpenAiFallbackUsage"."attempts"+1
     WHERE "OpenAiFallbackUsage"."attempts" < ${limit}`;
    if (!reserved) {
      throw this.defer(
        reason + '; daily OpenAI fallback limit reached',
        model,
        getNextUtcMidnight(),
      );
    }
    const timeoutMs = Math.min(Math.floor(budget / 2), deadline - Date.now());
    if (timeoutMs <= 0)
      throw new ServiceUnavailableException(reason + '; AI request deadline exceeded');
    this.logger.warn(reason + '; attempting OpenAI ' + model);
    try {
      const text = await LLM_PROVIDER_STRATEGIES.openai.invoke(client, {
        request: {
          ...params.request,
          serviceTier: 'default',
          maxTokens: params.request.maxTokens ?? (longForm ? 8192 : 4096),
        },
        apiKey: this.config.get('OPENAI_API_KEY', { infer: true }),
        model,
        timeoutMs,
        maxRetries: 0,
      });
      return { text, provider: 'openai', model };
    } catch (error) {
      const message =
        reason + '; OpenAI ' + (error instanceof Error ? error.message : String(error));
      if (error instanceof HttpClientError && error.status === 429) {
        throw this.defer(
          reason + '; OpenAI HTTP 429',
          model,
          parseQuotaExceeded(error.message)?.resetAt ?? new Date(Date.now() + 60000),
        );
      }
      throw new ServiceUnavailableException(message);
    }
  }

  private defer(message: string, model: string, reset: Date) {
    const retryAt = new Date(Math.min(reset.getTime(), this.retryGeminiAt || Date.now() + 60000));
    return new LlmQuotaExceededError(
      message,
      'openai',
      model,
      retryAt,
      Math.max(1000, retryAt.getTime() - Date.now()),
    );
  }
}
