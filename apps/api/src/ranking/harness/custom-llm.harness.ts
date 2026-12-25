import { OpenAiFallbackService } from './openai-fallback.service';
import { Injectable, Logger, Optional, ServiceUnavailableException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { DEFAULT_BYOK_MODELS, type ByokProvider } from '@runglane/shared-types';
import { AppConfig } from '../../config/configuration';
import { RequestContext } from '../../common/context/request-context';
import { ByokKeyInvalidException, ByokKeyRequiredException } from '../../common/errors';
import { HttpClientService } from '../../common/http/http-client.service';
import { DataRedactor } from '../../common/logger/data-redactor';
import { BackgroundQuotaService } from '../../common/quota/background-quota.service';
import { resolveRankingVerdict } from '../verdict.util';
import { resolveModelForPurpose } from './llm-capabilities';
import { LlmCompletionRequest, LlmHarness } from './llm-harness.interface';
import { isAuthRejectionError, LLM_PROVIDER_STRATEGIES } from './llm-provider-strategies';
import {
  getNextUtcMidnight,
  LlmQuotaExceededError,
  parseQuotaExceeded,
} from './llm-quota-exceeded.error';

interface ResolvedInvocation {
  provider: ByokProvider;
  model: string;
  apiKey?: string;
  baseUrl?: string;
  allowPrivateNetwork: boolean;
  isByok: boolean;
}

/**
 * CustomLlmHarness — zero-dependency multi-provider LLM orchestration harness.
 *
 * Uses per-request browser BYOK credentials for authenticated HTTP requests
 * (failing fast with ByokKeyRequiredException if locked/missing) and server
 * environment configuration for background workers and unit test contexts.
 */
@Injectable()
export class CustomLlmHarness implements LlmHarness {
  private readonly logger = new Logger(CustomLlmHarness.name);
  private readonly httpClient: HttpClientService;

  constructor(
    private readonly configService: ConfigService<AppConfig, true>,
    @Optional() httpClient?: HttpClientService,
    @Optional() private readonly backgroundQuota?: BackgroundQuotaService,
    @Optional() private readonly fallback?: OpenAiFallbackService,
  ) {
    this.httpClient = httpClient ?? new HttpClientService();
  }

  get providerName(): string {
    const byok = RequestContext.getByokCredentials();
    if (byok) {
      return byok.provider;
    }
    return this.configService.get('RANKING_PROVIDER', { infer: true });
  }

  get modelName(): string {
    const byok = RequestContext.getByokCredentials();
    if (byok) {
      return byok.model || DEFAULT_BYOK_MODELS[byok.provider];
    }
    const provider = this.configService.get('RANKING_PROVIDER', { infer: true });
    if (provider === 'gemini') {
      return this.configService.get('GEMINI_MODEL', { infer: true });
    }
    if (provider === 'ollama') {
      return this.configService.get('OLLAMA_MODEL', { infer: true });
    }
    return 'unknown';
  }

  async generateStructured<T>(request: LlmCompletionRequest<T>): Promise<T> {
    const baseInvocation = this.resolveInvocation();
    const routedModel = resolveModelForPurpose(
      baseInvocation.provider,
      baseInvocation.model,
      request.purpose,
    );
    const serviceTier =
      request.serviceTier ??
      (baseInvocation.provider === 'openai' &&
      RequestContext.getSource() === 'worker' &&
      request.purpose === 'ranking'
        ? 'flex'
        : undefined);
    const invocation: ResolvedInvocation = {
      ...baseInvocation,
      model: routedModel,
    };
    const effectiveRequest: LlmCompletionRequest<T> = serviceTier
      ? { ...request, serviceTier }
      : request;
    if (
      !invocation.isByok &&
      RequestContext.getSource() === 'worker' &&
      RequestContext.getBackgroundDomain() === 'outreach' &&
      this.backgroundQuota
    ) {
      const userId = RequestContext.getUserId();
      if (userId) {
        const allowed = await this.backgroundQuota.tryConsumeOutreachCall(userId);
        if (!allowed) {
          const resetAt = getNextUtcMidnight();
          throw new LlmQuotaExceededError(
            'Daily background outreach AI call limit (50/day) reached for user.',
            invocation.provider,
            invocation.model,
            resetAt,
            Math.max(1000, resetAt.getTime() - Date.now()),
          );
        }
      }
    }
    const strategy = LLM_PROVIDER_STRATEGIES[invocation.provider];
    if (!strategy) {
      throw new Error(`Unsupported LLM provider for CustomLlmHarness: "${invocation.provider}"`);
    }

    const timeoutMs = Number(this.configService.get('LLM_TIMEOUT_MS', { infer: true }) ?? 120000);
    const maxRetries = Number(this.configService.get('RANKING_MAX_RETRIES', { infer: true }) ?? 3);

    if (
      effectiveRequest.purpose &&
      !invocation.isByok &&
      invocation.provider === 'gemini' &&
      this.configService.get('OPENAI_FALLBACK_ENABLED', { infer: true }) &&
      ((effectiveRequest.purpose !== 'outreach' &&
        RequestContext.getBackgroundDomain() !== 'outreach') ||
        (await this.fallback?.canProcessOutreach(RequestContext.getUserId())))
    ) {
      if (!this.fallback) throw new ServiceUnavailableException('OpenAI fallback service missing');
      try {
        const result = await this.fallback.invoke(this.httpClient, {
          request: effectiveRequest,
          model: invocation.model,
          apiKey: invocation.apiKey,
          timeoutMs,
          maxRetries: 0,
        });
        const parsed = this.parseAndValidate(result.text, effectiveRequest);
        effectiveRequest.onProvider?.(result.provider, result.model);
        return parsed;
      } catch (error) {
        if (error instanceof LlmQuotaExceededError) throw error;
        const message = error instanceof Error ? error.message : String(error);
        throw new ServiceUnavailableException(
          this.sanitize(
            this.sanitize(message, invocation.apiKey),
            this.configService.get('OPENAI_API_KEY', { infer: true }),
          ),
        );
      }
    }
    let responseText: string;
    try {
      responseText = await strategy.invoke(this.httpClient, {
        request: effectiveRequest,
        model: invocation.model,
        apiKey: invocation.apiKey,
        baseUrl: invocation.baseUrl,
        allowPrivateNetwork: invocation.allowPrivateNetwork,
        timeoutMs,
        maxRetries,
      });
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      const cleanError = this.formatLlmError(strategy.displayName, msg, invocation.apiKey);
      this.logger.error(`<-- [${strategy.displayName}] Request failed: ${cleanError}`);

      if (invocation.isByok && isAuthRejectionError(err, invocation.provider)) {
        throw new ByokKeyInvalidException(strategy.displayName, cleanError);
      }

      const quotaInfo = parseQuotaExceeded(cleanError);
      if (quotaInfo) {
        throw new LlmQuotaExceededError(
          cleanError,
          invocation.provider,
          invocation.model,
          quotaInfo.resetAt,
          quotaInfo.retryAfterMs,
        );
      }

      throw new Error(cleanError);
    }

    const parsed = this.parseAndValidate(responseText, effectiveRequest);
    effectiveRequest.onProvider?.(invocation.provider, invocation.model);
    return parsed;
  }

  private resolveInvocation(): ResolvedInvocation {
    const byok = RequestContext.getByokCredentials();
    if (byok) {
      const appEdition = this.configService.get('APP_EDITION', { infer: true });
      const serverOllamaUrl = this.configService.get('OLLAMA_BASE_URL', { infer: true });
      const effectiveBaseUrl =
        byok.provider === 'ollama' ? byok.baseUrl || serverOllamaUrl : undefined;
      // Only allow private-network Ollama BYOK targets in single-user Community Edition
      const allowPrivateNetwork = byok.provider === 'ollama' && appEdition !== 'pro';

      return {
        provider: byok.provider,
        model: byok.model || DEFAULT_BYOK_MODELS[byok.provider],
        apiKey: byok.apiKey || undefined,
        baseUrl: effectiveBaseUrl,
        allowPrivateNetwork,
        isByok: true,
      };
    }

    const store = RequestContext.getStore();
    if (store?.source === 'http' && !store?.allowServerLlmFallback) {
      throw new ByokKeyRequiredException();
    }

    const provider = this.configService.get('RANKING_PROVIDER', { infer: true });
    if (provider === 'gemini') {
      return {
        provider: 'gemini',
        model: this.configService.get('GEMINI_MODEL', { infer: true }),
        apiKey: this.configService.get('GEMINI_API_KEY', { infer: true }),
        allowPrivateNetwork: false,
        isByok: false,
      };
    }
    if (provider === 'ollama') {
      return {
        provider: 'ollama',
        model: this.configService.get('OLLAMA_MODEL', { infer: true }),
        baseUrl: this.configService.get('OLLAMA_BASE_URL', { infer: true }),
        allowPrivateNetwork: true,
        isByok: false,
      };
    }

    throw new Error(`Unsupported LLM provider for CustomLlmHarness: "${provider}"`);
  }

  /**
   * Parses JSON string (stripping fences/conversational preambles and repairing minor escape issues)
   * and validates against the schema.
   */
  private parseAndValidate<T>(rawText: string, request: LlmCompletionRequest<T>): T {
    let parsed: unknown;
    try {
      parsed = this.parseJsonWithRecovery(rawText);

      if (
        parsed &&
        typeof parsed === 'object' &&
        !('score' in parsed) &&
        !('skills' in parsed) &&
        ('evaluation' in parsed ||
          'result' in parsed ||
          'ranking' in parsed ||
          'extraction' in parsed ||
          'data' in parsed)
      ) {
        const wrapper =
          (parsed as Record<string, unknown>).evaluation ??
          (parsed as Record<string, unknown>).result ??
          (parsed as Record<string, unknown>).ranking ??
          (parsed as Record<string, unknown>).extraction ??
          (parsed as Record<string, unknown>).data;
        if (wrapper && typeof wrapper === 'object') {
          parsed = wrapper;
        }
      }

      if (
        parsed &&
        typeof parsed === 'object' &&
        !('explanation' in parsed) &&
        ('justification' in parsed || 'reason' in parsed || 'summary' in parsed)
      ) {
        const obj = parsed as Record<string, unknown>;
        obj.explanation = obj.justification ?? obj.reason ?? obj.summary;
      }

      if (
        parsed &&
        typeof parsed === 'object' &&
        (!request.purpose || request.purpose === 'ranking')
      ) {
        const obj = parsed as Record<string, unknown>;

        if (obj.score === undefined) {
          if (typeof obj.matchScore === 'number' || typeof obj.matchScore === 'string')
            obj.score = obj.matchScore;
          else if (typeof obj.rating === 'number' || typeof obj.rating === 'string')
            obj.score = obj.rating;
          else if (typeof obj.match_score === 'number' || typeof obj.match_score === 'string')
            obj.score = obj.match_score;
        }

        if (typeof obj.score === 'string') {
          const parsedNum = parseFloat(obj.score);
          if (!isNaN(parsedNum)) {
            obj.score = parsedNum;
          }
        }

        if (typeof obj.score === 'number') {
          if (obj.score > 1.0 && obj.score <= 10.0) {
            obj.score = obj.score / 10.0;
          } else if (obj.score > 10.0 && obj.score <= 100.0) {
            obj.score = obj.score / 100.0;
          }
        }

        if (typeof obj.verdict === 'string') {
          obj.verdict = obj.verdict.toUpperCase().trim();
        }
        if (
          'score' in obj &&
          (!obj.verdict || !['APPLY', 'PRIORITIZE', 'SKIP'].includes(obj.verdict as string))
        ) {
          const s = typeof obj.score === 'number' ? obj.score : 0;
          obj.verdict = resolveRankingVerdict(s);
        }

        if ('score' in obj) {
          if (!Array.isArray(obj.matchedSkills)) {
            obj.matchedSkills = Array.isArray(obj.skills) ? obj.skills : [];
          }
          if (!Array.isArray(obj.missingSkills)) {
            obj.missingSkills = [];
          }
        }
      }
    } catch (parseErr: unknown) {
      this.logger.error(`Failed to parse LLM JSON output. Full text was:\n${rawText}`);
      const msg = parseErr instanceof Error ? parseErr.message : String(parseErr);
      throw new Error(`Failed to parse LLM JSON output: ${msg}`);
    }

    const validation = request.schema.safeParse(parsed);
    if (!validation.success) {
      const issues = validation.error.issues
        .map((i) => `[${i.path.join('.')}] ${i.message}`)
        .join(', ');
      throw new Error(`LLM output did not conform to schema: ${issues}`);
    }

    return validation.data;
  }

  private parseJsonWithRecovery(rawText: string): unknown {
    const candidates = this.collectJsonCandidates(rawText);
    let primaryErr: unknown;

    for (const candidate of candidates) {
      try {
        return JSON.parse(candidate);
      } catch (err) {
        if (primaryErr === undefined) {
          primaryErr = err;
        }
        try {
          return JSON.parse(this.repairJsonSyntax(candidate));
        } catch {
          // Try next extracted candidate
        }
      }
    }

    throw primaryErr instanceof Error ? primaryErr : new Error('Invalid JSON payload');
  }

  private collectJsonCandidates(rawText: string): string[] {
    const trimmed = rawText.trim();
    const candidates: string[] = [];
    const seen = new Set<string>();
    const addCandidate = (value: string | null | undefined) => {
      const normalized = value?.trim();
      if (normalized && !seen.has(normalized)) {
        seen.add(normalized);
        candidates.push(normalized);
      }
    };

    const strippedOuterFence = trimmed
      .replace(/^```json\s*/i, '')
      .replace(/^```\s*/, '')
      .replace(/```$/, '')
      .trim();
    addCandidate(strippedOuterFence);

    const embeddedFence = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
    if (embeddedFence?.[1]) {
      addCandidate(embeddedFence[1]);
    }

    for (const container of this.extractJsonContainers(strippedOuterFence)) {
      addCandidate(container);
    }
    return candidates;
  }

  private extractJsonContainers(text: string): string[] {
    const containers: string[] = [];
    let cursor = 0;

    while (cursor < text.length && containers.length < 5) {
      const relIdx = text.slice(cursor).search(/[{\[]/);
      if (relIdx === -1) break;
      const startIdx = cursor + relIdx;

      const stack: string[] = [];
      let inString = false;
      let escaped = false;
      let endIdx = -1;

      for (let i = startIdx; i < text.length; i++) {
        const ch = text[i];
        if (inString) {
          if (escaped) {
            escaped = false;
          } else if (ch === '\\') {
            escaped = true;
          } else if (ch === '"') {
            inString = false;
          }
          continue;
        }

        if (ch === '"') {
          inString = true;
        } else if (ch === '{') {
          stack.push('}');
        } else if (ch === '[') {
          stack.push(']');
        } else if ((ch === '}' || ch === ']') && stack.length > 0) {
          const expected = stack.pop();
          if (expected === ch && stack.length === 0) {
            endIdx = i + 1;
            break;
          }
        }
      }

      if (endIdx !== -1) {
        containers.push(text.slice(startIdx, endIdx));
        cursor = endIdx;
      } else {
        containers.push(text.slice(startIdx));
        break;
      }
    }

    return containers;
  }

  private repairJsonSyntax(text: string): string {
    let repaired = text.replace(/\\(u[0-9a-fA-F]{4}|["\\/bfnrt]|[\s\S])/g, (match, esc: string) => {
      if (esc.length === 1 && '"\\/bfnrt'.includes(esc)) return match;
      if (esc.length === 5 && esc[0] === 'u') return match;
      return `\\\\${esc}`;
    });
    if ((repaired.match(/"/g) || []).length % 2 !== 0) {
      repaired += '"';
    }
    const openBrackets = (repaired.match(/\[/g) || []).length;
    const closeBrackets = (repaired.match(/\]/g) || []).length;
    for (let i = 0; i < openBrackets - closeBrackets; i++) repaired += ']';
    const openBraces = (repaired.match(/\{/g) || []).length;
    const closeBraces = (repaired.match(/\}/g) || []).length;
    for (let i = 0; i < openBraces - closeBraces; i++) repaired += '}';
    return repaired;
  }

  private sanitize(text: string, secret?: string): string {
    const redacted = DataRedactor.redactString(text);
    if (!secret || secret.length < 4) return redacted;
    return redacted.split(secret).join('[REDACTED_API_KEY]');
  }

  private formatLlmError(provider: string, rawMessage: string, apiKey?: string): string {
    const sanitized = this.sanitize(rawMessage, apiKey);
    try {
      const jsonMatch = sanitized.match(/\{[\s\S]*"error"[\s\S]*\}/);
      if (jsonMatch) {
        const parsed = JSON.parse(jsonMatch[0]);
        const errObj = parsed.error || parsed;
        const code = errObj.code || errObj.status;
        const msg = errObj.message || errObj.detail;
        if (msg) {
          return `${provider} request failed${code ? ` (${code})` : ''}: ${msg}`;
        }
      }
    } catch {
      // Ignore JSON parse failure and use fallback string formatting
    }

    const cleaned = sanitized
      .replace(new RegExp(`^\\[?${provider}\\]?\\s*`, 'i'), '')
      .replace(/^request failed(?:\s+with status\s+(\d+))?:\s*/i, (_m, code) =>
        code ? `request failed (${code}): ` : 'request failed: ',
      )
      .trim();

    return `${provider} request failed: ${cleaned}`;
  }
}
