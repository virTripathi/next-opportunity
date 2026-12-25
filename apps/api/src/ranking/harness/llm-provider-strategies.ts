import { HttpException, HttpStatus, Logger } from '@nestjs/common';
import { ByokKeyInvalidException } from '../../common/errors';
import type { ByokProvider } from '@runglane/shared-types';
import { HttpClientError, HttpClientService } from '../../common/http/http-client.service';
import { normalizeJsonSchema, toStrictJsonSchema } from './json-schema.util';
import {
  estimateOllamaNumCtx,
  resolveDefaultThinkingLevel,
  resolveModelCapabilities,
} from './llm-capabilities';
import { LlmCompletionRequest } from './llm-harness.interface';
import { logLlmUsage } from './llm-telemetry.util';

export { normalizeJsonSchema, toStrictJsonSchema };

export interface ProviderInvokeParams<T> {
  request: LlmCompletionRequest<T>;
  model: string;
  apiKey?: string;
  baseUrl?: string;
  allowPrivateNetwork?: boolean;
  timeoutMs: number;
  maxRetries: number;
}

export interface LlmProviderStrategy {
  readonly provider: ByokProvider;
  readonly displayName: string;
  invoke<T>(httpClient: HttpClientService, params: ProviderInvokeParams<T>): Promise<string>;
}

const GEMINI_ROOT = 'https://generativelanguage.googleapis.com';

const GEMINI_THINKING_BUDGETS = {
  minimal: 0,
  low: 1024,
  medium: 4096,
  high: 8192,
} as const;

export async function verifyGeminiModel(
  http: HttpClientService,
  apiKey: string,
  model: string,
): Promise<void> {
  try {
    const { data } = await http.get<{ name?: string; supportedGenerationMethods?: string[] }>(
      `${GEMINI_ROOT}/v1beta/models/${encodeURIComponent(model)}`,
      { serviceName: 'Gemini', headers: { 'x-goog-api-key': apiKey }, maxRetries: 0 },
    );
    if (!data?.name || !data.supportedGenerationMethods?.includes('generateContent')) {
      throw new Error('Gemini model metadata did not confirm generateContent support.');
    }
  } catch (err) {
    if (!(err instanceof HttpClientError)) throw err;
    let detail = err.message;
    if (err.responseBody) {
      try {
        detail = JSON.parse(err.responseBody).error?.message || detail;
      } catch {
        // Keep the original HTTP error for non-JSON responses.
      }
    }
    detail = detail.split(apiKey).join('[REDACTED]');
    if (isAuthRejectionError(err, 'gemini')) throw new ByokKeyInvalidException('Gemini', detail);
    if (err.status === 429) throw new HttpException(detail, HttpStatus.TOO_MANY_REQUESTS);
    if (err.status === 404 || err.status === 400) throw new HttpException(detail, err.status);
    throw new Error(detail);
  }
}

function buildCombinedUserText(userPrompt: string, cacheableContext?: string): string {
  return cacheableContext ? `${cacheableContext}\n\n${userPrompt}` : userPrompt;
}

const GEMINI_STRATEGY: LlmProviderStrategy = {
  provider: 'gemini',
  displayName: 'Gemini',
  async invoke(httpClient, { request, model, apiKey, baseUrl, timeoutMs, maxRetries }) {
    if (!apiKey) {
      throw new Error('GEMINI_API_KEY is not configured');
    }
    const root = (baseUrl || GEMINI_ROOT).replace(/\/+$/, '');
    const endpoint = `${root}/v1beta/models/${encodeURIComponent(model)}:generateContent`;
    const caps = resolveModelCapabilities('gemini', model);
    const thinkingLevel = resolveDefaultThinkingLevel(request.purpose, request.thinkingLevel);

    const thinkingConfig =
      thinkingLevel && caps.thinkingMode === 'level'
        ? { thinkingLevel: thinkingLevel.toUpperCase() }
        : thinkingLevel && caps.thinkingMode === 'budget'
          ? { thinkingBudget: GEMINI_THINKING_BUDGETS[thinkingLevel] }
          : undefined;

    const payload = {
      system_instruction: { parts: [{ text: request.systemPrompt }] },
      contents: [
        {
          role: 'user',
          parts: [
            ...(request.cacheableContext ? [{ text: request.cacheableContext }] : []),
            { text: request.userPrompt },
          ],
        },
      ],
      generationConfig: {
        temperature: request.temperature ?? 0.2,
        ...(request.maxTokens ? { maxOutputTokens: request.maxTokens } : {}),
        ...(thinkingConfig ? { thinkingConfig } : {}),
        responseMimeType: 'application/json',
        ...(request.responseSchema
          ? { responseJsonSchema: normalizeJsonSchema(request.responseSchema) }
          : {}),
      },
    };

    const startMs = Date.now();
    const res = await httpClient.post<{
      promptFeedback?: { blockReason?: string };
      usageMetadata?: {
        promptTokenCount?: number;
        cachedContentTokenCount?: number;
        candidatesTokenCount?: number;
        thoughtsTokenCount?: number;
        totalTokenCount?: number;
      };
      candidates?: Array<{
        finishReason?: string;
        content?: { parts?: Array<{ text?: string; thought?: boolean }> };
      }>;
    }>(endpoint, payload, {
      serviceName: 'Gemini',
      headers: { 'Content-Type': 'application/json', 'x-goog-api-key': apiKey },
      timeoutMs,
      maxRetries,
      initialDelayMs: 1500,
      maxDelayMs: 10000,
    });

    const usage = res.data.usageMetadata;
    logLlmUsage({
      provider: 'gemini',
      model,
      purpose: request.purpose,
      latencyMs: Date.now() - startMs,
      promptTokens: usage?.promptTokenCount,
      cachedTokens: usage?.cachedContentTokenCount,
      thinkingTokens: usage?.thoughtsTokenCount,
      outputTokens: usage?.candidatesTokenCount,
      totalTokens: usage?.totalTokenCount,
    });

    const parts = res.data.candidates?.[0]?.content?.parts ?? [];
    const rawText = parts
      .filter((part) => part.thought !== true && typeof part.text === 'string' && part.text.trim())
      .map((part) => part.text as string)
      .join('');
    if (!rawText) {
      Logger.warn(
        JSON.stringify({
          finishReason: res.data.candidates?.[0]?.finishReason,
          blockReason: res.data.promptFeedback?.blockReason,
          promptTokenCount: usage?.promptTokenCount,
          candidatesTokenCount: usage?.candidatesTokenCount,
          thoughtsTokenCount: usage?.thoughtsTokenCount,
          totalTokenCount: usage?.totalTokenCount,
        }),
        'Gemini',
      );
      throw new Error('Gemini API response did not contain text content in candidates');
    }
    return rawText;
  },
};

const OPENAI_STRATEGY: LlmProviderStrategy = {
  provider: 'openai',
  displayName: 'OpenAI',
  async invoke(httpClient, { request, model, apiKey, baseUrl, timeoutMs, maxRetries }) {
    if (!apiKey) {
      throw new Error('OpenAI API key is not configured');
    }
    const root = (baseUrl || 'https://api.openai.com/v1').replace(/\/+$/, '');
    const endpoint = `${root}/responses`;
    const caps = resolveModelCapabilities('openai', model);
    const thinkingLevel = resolveDefaultThinkingLevel(request.purpose, request.thinkingLevel);
    const schemaName = (request.schemaName || request.purpose || 'response').replace(
      /[^a-zA-Z0-9_-]/g,
      '_',
    );
    const serviceTier =
      request.serviceTier === 'flex' && caps.supportsServiceTierFlex ? 'flex' : undefined;

    const payload = {
      model,
      instructions: `${request.systemPrompt}\nRespond strictly with valid JSON.`,
      input: [
        {
          role: 'user',
          content: buildCombinedUserText(request.userPrompt, request.cacheableContext),
        },
      ],
      ...(caps.thinkingMode === 'level'
        ? {
            reasoning: {
              effort: thinkingLevel === 'minimal' ? 'none' : (thinkingLevel ?? 'none'),
            },
          }
        : {}),
      ...(caps.supportsTemperature ? { temperature: request.temperature ?? 0.2 } : {}),
      ...(request.maxTokens ? { max_output_tokens: request.maxTokens } : {}),
      ...(serviceTier ? { service_tier: serviceTier } : {}),
      text: {
        format: request.responseSchema
          ? {
              type: 'json_schema',
              name: schemaName,
              strict: true,
              schema: toStrictJsonSchema(request.responseSchema),
            }
          : { type: 'json_object' },
      },
    };

    const startMs = Date.now();
    const res = await httpClient.post<{
      output_text?: string;
      output?: Array<{
        type?: string;
        content?: Array<{ type?: string; text?: string }>;
      }>;
      usage?: {
        input_tokens?: number;
        input_tokens_details?: { cached_tokens?: number };
        output_tokens?: number;
        output_tokens_details?: { reasoning_tokens?: number };
        total_tokens?: number;
      };
    }>(endpoint, payload, {
      serviceName: 'OpenAI',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${apiKey}`,
      },
      timeoutMs,
      maxRetries,
      initialDelayMs: 1500,
      maxDelayMs: 10000,
    });

    logLlmUsage({
      provider: 'openai',
      model,
      purpose: request.purpose,
      latencyMs: Date.now() - startMs,
      promptTokens: res.data.usage?.input_tokens,
      cachedTokens: res.data.usage?.input_tokens_details?.cached_tokens,
      thinkingTokens: res.data.usage?.output_tokens_details?.reasoning_tokens,
      outputTokens: res.data.usage?.output_tokens,
      totalTokens: res.data.usage?.total_tokens,
      serviceTier,
    });

    const rawText =
      res.data.output_text ??
      res.data.output
        ?.flatMap((item) => item.content ?? [])
        .filter((part) => part.type === 'output_text' && typeof part.text === 'string')
        .map((part) => part.text as string)
        .join('');
    if (!rawText) {
      throw new Error('OpenAI API response did not contain output text');
    }
    return rawText;
  },
};

const ANTHROPIC_STRATEGY: LlmProviderStrategy = {
  provider: 'anthropic',
  displayName: 'Anthropic',
  async invoke(httpClient, { request, model, apiKey, baseUrl, timeoutMs, maxRetries }) {
    if (!apiKey) {
      throw new Error('Anthropic API key is not configured');
    }
    const root = (baseUrl || 'https://api.anthropic.com/v1').replace(/\/+$/, '');
    const endpoint = `${root}/messages`;
    const caps = resolveModelCapabilities('anthropic', model);

    const userContent = request.cacheableContext
      ? [
          {
            type: 'text',
            text: request.cacheableContext,
            cache_control: { type: 'ephemeral' },
          },
          { type: 'text', text: request.userPrompt },
        ]
      : request.userPrompt;

    const payload = {
      model,
      max_tokens: request.maxTokens ?? 4096,
      temperature: request.temperature ?? 0.2,
      system: [
        {
          type: 'text',
          text: `${request.systemPrompt}\nRespond strictly with valid JSON matching the requested schema without markdown fences or prose.`,
          cache_control: { type: 'ephemeral' },
        },
      ],
      messages: [{ role: 'user', content: userContent }],
      ...(request.responseSchema
        ? {
            output_config: {
              format: {
                type: 'json_schema',
                schema: toStrictJsonSchema(request.responseSchema),
              },
            },
          }
        : {}),
    };

    const startMs = Date.now();
    const res = await httpClient.post<{
      stop_reason?: string;
      content?: Array<{ type?: string; text?: string }>;
      usage?: {
        input_tokens?: number;
        cache_read_input_tokens?: number;
        cache_creation_input_tokens?: number;
        output_tokens?: number;
      };
    }>(endpoint, payload, {
      serviceName: 'Anthropic',
      headers: {
        'Content-Type': 'application/json',
        'x-api-key': apiKey,
        'anthropic-version': '2023-06-01',
      },
      timeoutMs,
      maxRetries,
      initialDelayMs: 1500,
      maxDelayMs: 10000,
    });

    logLlmUsage({
      provider: 'anthropic',
      model,
      purpose: request.purpose,
      latencyMs: Date.now() - startMs,
      promptTokens: res.data.usage?.input_tokens,
      cachedTokens: res.data.usage?.cache_read_input_tokens,
      outputTokens: res.data.usage?.output_tokens,
    });

    if (
      caps.supportsStrictSchemaStopReason &&
      res.data.stop_reason === 'schema_enforcement_failed'
    ) {
      throw new Error('Anthropic could not satisfy the requested JSON schema.');
    }

    const rawText = res.data.content?.find((part) => part.type === 'text' && part.text)?.text;
    if (!rawText) {
      throw new Error('Anthropic API response did not contain text content');
    }
    return rawText;
  },
};

const OLLAMA_STRATEGY: LlmProviderStrategy = {
  provider: 'ollama',
  displayName: 'Ollama',
  async invoke(
    httpClient,
    { request, model, baseUrl, allowPrivateNetwork, timeoutMs, maxRetries },
  ) {
    const root = (baseUrl || 'http://127.0.0.1:11434').replace(/\/+$/, '');
    const endpoint = `${root}/api/chat`;
    const combinedUserPrompt = buildCombinedUserText(request.userPrompt, request.cacheableContext);
    const maxTokens = request.maxTokens ?? 2048;
    const format: string | Record<string, unknown> = request.responseSchema
      ? normalizeJsonSchema(request.responseSchema)
      : 'json';

    const payload = {
      model,
      stream: false,
      think: false,
      format,
      options: {
        temperature: request.temperature ?? 0.1,
        num_predict: maxTokens,
        num_ctx: estimateOllamaNumCtx(request.systemPrompt, combinedUserPrompt, maxTokens),
      },
      messages: [
        { role: 'system', content: request.systemPrompt },
        { role: 'user', content: combinedUserPrompt },
      ],
    };

    const startMs = Date.now();
    const res = await httpClient.post<{
      message?: { content?: string; thinking?: string };
      response?: string;
      prompt_eval_count?: number;
      eval_count?: number;
    }>(endpoint, payload, {
      serviceName: 'Ollama',
      headers: { 'Content-Type': 'application/json' },
      allowPrivateNetwork: allowPrivateNetwork === true,
      timeoutMs,
      maxRetries,
      initialDelayMs: 1500,
      maxDelayMs: 10000,
    });

    let json: unknown = res.data;
    if (typeof json === 'string') {
      try {
        json = JSON.parse(json);
      } catch {
        // Keep raw string
      }
    }
    const obj = json as {
      message?: { content?: string; thinking?: string };
      response?: string;
      prompt_eval_count?: number;
      eval_count?: number;
    };

    logLlmUsage({
      provider: 'ollama',
      model,
      purpose: request.purpose,
      latencyMs: Date.now() - startMs,
      promptTokens: obj?.prompt_eval_count,
      outputTokens: obj?.eval_count,
    });

    let rawText = obj?.message?.content ?? obj?.response;
    if (!rawText && obj?.message?.thinking) {
      const jsonMatch = obj.message.thinking.match(/\{[\s\S]*\}/);
      if (jsonMatch) rawText = jsonMatch[0];
    }
    if (!rawText && typeof json === 'string') {
      rawText = json;
    }
    if (!rawText) {
      throw new Error('Ollama API response did not contain message content');
    }
    return rawText;
  },
};

export const LLM_PROVIDER_STRATEGIES: Record<ByokProvider, LlmProviderStrategy> = {
  gemini: GEMINI_STRATEGY,
  openai: OPENAI_STRATEGY,
  anthropic: ANTHROPIC_STRATEGY,
  ollama: OLLAMA_STRATEGY,
};

export function isAuthRejectionError(err: unknown, provider?: ByokProvider): boolean {
  if (err instanceof HttpClientError) {
    if (provider === 'gemini' && err.status === 400) {
      return /API_KEY_INVALID|API key not valid|invalid API key/i.test(
        err.responseBody || err.message,
      );
    }
    return err.status === 401 || err.status === 403;
  }
  if (err instanceof Error) {
    return (
      /\b(401|403)\b/.test(err.message) &&
      /(unauthorized|invalid.*api.?key|forbidden)/i.test(err.message)
    );
  }
  return false;
}
