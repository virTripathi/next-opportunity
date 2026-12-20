import { HttpException, HttpStatus, Logger } from '@nestjs/common';
import { ByokKeyInvalidException } from '../../common/errors';
import type { ByokProvider } from '@nextop/shared-types';
import { HttpClientError, HttpClientService } from '../../common/http/http-client.service';
import { LlmCompletionRequest } from './llm-harness.interface';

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

export function normalizeJsonSchema(schema: Record<string, unknown>): Record<string, unknown> {
  const clone = JSON.parse(JSON.stringify(schema));
  const walk = (node: Record<string, unknown> | null | undefined) => {
    if (!node || typeof node !== 'object') return;
    if (typeof node.type === 'string') {
      node.type = node.type.toLowerCase();
    }
    if (node.properties && typeof node.properties === 'object') {
      for (const val of Object.values(node.properties as Record<string, Record<string, unknown>>)) {
        walk(val);
      }
    }
    if (node.items && typeof node.items === 'object') {
      walk(node.items as Record<string, unknown>);
    }
  };
  walk(clone);
  return clone;
}

const GEMINI_ROOT = 'https://generativelanguage.googleapis.com';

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

const GEMINI_STRATEGY: LlmProviderStrategy = {
  provider: 'gemini',
  displayName: 'Gemini',
  async invoke(httpClient, { request, model, apiKey, baseUrl, timeoutMs, maxRetries }) {
    if (!apiKey) {
      throw new Error('GEMINI_API_KEY is not configured');
    }
    const root = (baseUrl || GEMINI_ROOT).replace(/\/+$/, '');
    const endpoint = `${root}/v1beta/models/${encodeURIComponent(model)}:generateContent`;

    const payload = {
      system_instruction: { parts: [{ text: request.systemPrompt }] },
      contents: [{ role: 'user', parts: [{ text: request.userPrompt }] }],
      generationConfig: {
        temperature: request.temperature ?? 0.2,
        ...(request.maxTokens ? { maxOutputTokens: request.maxTokens } : {}),
        responseMimeType: 'application/json',
        ...(request.responseSchema
          ? { responseSchema: request.responseSchema }
          : request.userPrompt.includes('Candidate:') &&
              request.userPrompt.includes('Job Description:')
            ? {
                responseSchema: {
                  type: 'OBJECT',
                  properties: {
                    score: { type: 'NUMBER', description: 'Relevance score between 0.0 and 1.0' },
                    explanation: { type: 'STRING', description: 'Brief explanation for the score' },
                    matchedSkills: { type: 'ARRAY', items: { type: 'STRING' } },
                    missingSkills: { type: 'ARRAY', items: { type: 'STRING' } },
                  },
                  required: ['score', 'explanation', 'matchedSkills', 'missingSkills'],
                },
              }
            : {}),
      },
    };

    const res = await httpClient.post<{
      promptFeedback?: { blockReason?: string };
      usageMetadata?: {
        promptTokenCount?: number;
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

    const parts = res.data.candidates?.[0]?.content?.parts ?? [];
    const rawText = parts
      .filter((part) => part.thought !== true && typeof part.text === 'string' && part.text.trim())
      .map((part) => part.text as string)
      .join('');
    if (!rawText) {
      const usage = res.data.usageMetadata;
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
    const endpoint = `${root}/chat/completions`;
    const shape = request.responseSchema
      ? '\nUse this JSON shape: ' + JSON.stringify(normalizeJsonSchema(request.responseSchema))
      : '';

    const payload = {
      model,
      ...(model === 'gpt-6-luna'
        ? {
            reasoning_effort: 'none',
            ...(request.maxTokens ? { max_completion_tokens: request.maxTokens } : {}),
          }
        : {
            temperature: request.temperature ?? 0.2,
            ...(request.maxTokens ? { max_tokens: request.maxTokens } : {}),
          }),
      response_format: { type: 'json_object' },
      messages: [
        {
          role: 'system',
          content: `${request.systemPrompt}\nRespond strictly with valid JSON.${shape}`,
        },
        { role: 'user', content: request.userPrompt },
      ],
    };

    const res = await httpClient.post<{
      choices?: Array<{ message?: { content?: string } }>;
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

    const rawText = res.data.choices?.[0]?.message?.content;
    if (!rawText) {
      throw new Error('OpenAI API response did not contain message content');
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

    const payload = {
      model,
      max_tokens: request.maxTokens ?? 4096,
      temperature: request.temperature ?? 0.2,
      system: `${request.systemPrompt}\nRespond strictly with valid JSON matching the requested schema without markdown fences or prose.`,
      messages: [{ role: 'user', content: request.userPrompt }],
    };

    const res = await httpClient.post<{
      content?: Array<{ type?: string; text?: string }>;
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

    const rankingSchema = {
      type: 'object',
      properties: {
        score: { type: 'number', description: 'Relevance score between 0.0 and 1.0' },
        verdict: { type: 'string', enum: ['APPLY', 'PRIORITIZE', 'SKIP'] },
        explanation: { type: 'string' },
        matchedSkills: { type: 'array', items: { type: 'string' } },
        missingSkills: { type: 'array', items: { type: 'string' } },
        reportData: {
          type: 'object',
          properties: {
            headline: { type: 'string' },
            blockers: {
              type: 'array',
              items: {
                type: 'object',
                properties: {
                  label: { type: 'string' },
                  detail: { type: 'string' },
                  severity: { type: 'string', enum: ['high', 'medium'] },
                },
              },
            },
            roleOverview: {
              type: 'object',
              properties: {
                summary: { type: 'string' },
                location: { type: 'string' },
                workArrangement: { type: 'string' },
                compensation: { type: 'string' },
              },
            },
            dimensions: {
              type: 'array',
              items: {
                type: 'object',
                properties: {
                  name: { type: 'string' },
                  score: { type: 'number' },
                  summary: { type: 'string' },
                },
              },
            },
            strongestMatches: { type: 'array', items: { type: 'string' } },
            gapsAndRisks: { type: 'array', items: { type: 'string' } },
            compensationTakeaway: { type: 'string' },
            talkingPoints: { type: 'array', items: { type: 'string' } },
            nextSteps: { type: 'array', items: { type: 'string' } },
          },
        },
      },
      required: ['score', 'verdict', 'explanation', 'matchedSkills', 'missingSkills'],
    };

    const pitchSchema = {
      type: 'object',
      properties: {
        pitchMarkdown: { type: 'string' },
        keyStrengths: { type: 'array', items: { type: 'string' } },
      },
      required: ['pitchMarkdown', 'keyStrengths'],
    };

    let format: string | Record<string, unknown> = 'json';
    if (request.responseSchema) {
      format = normalizeJsonSchema(request.responseSchema);
    } else if (
      request.systemPrompt.includes('evaluator') ||
      request.systemPrompt.includes('ranking') ||
      request.userPrompt.includes('candidatePreferences')
    ) {
      format = rankingSchema;
    } else if (request.systemPrompt.includes('pitch') || request.userPrompt.includes('pitch')) {
      format = pitchSchema;
    }

    const payload = {
      model,
      stream: false,
      think: false,
      format,
      options: {
        temperature: request.temperature ?? 0.1,
        num_predict: request.maxTokens ?? 2048,
        num_ctx: 8192,
      },
      messages: [
        { role: 'system', content: request.systemPrompt },
        { role: 'user', content: request.userPrompt },
      ],
    };

    const res = await httpClient.post<{
      message?: { content?: string; thinking?: string };
      response?: string;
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
    const obj = json as { message?: { content?: string; thinking?: string }; response?: string };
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
