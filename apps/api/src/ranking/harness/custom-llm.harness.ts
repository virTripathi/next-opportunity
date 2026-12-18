import { Injectable, Logger, Optional } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { AppConfig } from '../../config/configuration';
import { LlmCompletionRequest, LlmHarness } from './llm-harness.interface';
import { HttpClientService } from '../../common/http/http-client.service';
import { LlmQuotaExceededError, parseQuotaExceeded } from './llm-quota-exceeded.error';
import { resolveRankingVerdict } from '../verdict.util';

/**
 * CustomLlmHarness — zero-dependency LLM orchestration harness using HttpClientService.
 *
 * Direct support for:
 * - Google Gemini: via v1beta generateContent API with responseMimeType="application/json"
 * - Ollama: via native /api/chat with format="json"
 *
 * Guarantees:
 * - Structured outputs validated against provided Zod schema
 * - API keys are never exposed in log output or exception messages
 * - Configurable request timeout and retry backoff
 */
@Injectable()
export class CustomLlmHarness implements LlmHarness {
  private readonly logger = new Logger(CustomLlmHarness.name);
  private readonly httpClient: HttpClientService;

  constructor(
    private readonly configService: ConfigService<AppConfig, true>,
    @Optional() httpClient?: HttpClientService,
  ) {
    this.httpClient = httpClient ?? new HttpClientService();
  }

  get providerName(): string {
    return this.configService.get('RANKING_PROVIDER', { infer: true });
  }

  get modelName(): string {
    const provider = this.providerName;
    if (provider === 'gemini') {
      return this.configService.get('GEMINI_MODEL', { infer: true });
    }
    if (provider === 'ollama') {
      return this.configService.get('OLLAMA_MODEL', { infer: true });
    }
    return 'unknown';
  }

  async generateStructured<T>(request: LlmCompletionRequest<T>): Promise<T> {
    const provider = this.providerName;

    if (provider === 'gemini') {
      return this.callGemini<T>(request);
    }
    if (provider === 'ollama') {
      return this.callOllama<T>(request);
    }

    throw new Error(`Unsupported LLM provider for CustomLlmHarness: "${provider}"`);
  }

  /**
   * Calls Google Gemini REST API.
   * Documentation: https://ai.google.dev/api/generate-content
   */
  private async callGemini<T>(request: LlmCompletionRequest<T>): Promise<T> {
    const apiKey = this.configService.get('GEMINI_API_KEY', { infer: true });
    const model = this.modelName;
    const timeoutMs = Number(this.configService.get('LLM_TIMEOUT_MS', { infer: true }) ?? 120000);

    if (!apiKey) {
      throw new Error('GEMINI_API_KEY is not configured');
    }

    const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`;

    const payload = {
      system_instruction: {
        parts: [{ text: request.systemPrompt }],
      },
      contents: [
        {
          role: 'user',
          parts: [{ text: request.userPrompt }],
        },
      ],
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

    let responseText: string;

    try {
      const maxRetries = Number(
        this.configService.get('RANKING_MAX_RETRIES', { infer: true }) ?? 3,
      );
      const res = await this.httpClient.post<{
        candidates?: Array<{
          content?: {
            parts?: Array<{ text?: string }>;
          };
        }>;
      }>(endpoint, payload, {
        serviceName: 'Gemini',
        headers: { 'Content-Type': 'application/json', 'x-goog-api-key': apiKey },
        timeoutMs,
        maxRetries,
        initialDelayMs: 1500,
        maxDelayMs: 10000,
      });

      const json = res.data;
      const rawText = json.candidates?.[0]?.content?.parts?.[0]?.text;
      if (!rawText) {
        throw new Error('Gemini API response did not contain text content in candidates');
      }

      responseText = rawText;
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      const cleanError = this.formatLlmError('Gemini', msg, apiKey);
      this.logger.error(`<-- [Gemini] Request failed: ${cleanError}`);

      const quotaInfo = parseQuotaExceeded(cleanError);
      if (quotaInfo) {
        throw new LlmQuotaExceededError(
          cleanError,
          'gemini',
          model,
          quotaInfo.resetAt,
          quotaInfo.retryAfterMs,
        );
      }

      throw new Error(cleanError);
    }

    return this.parseAndValidate(responseText, request);
  }

  /**
   * Calls local Ollama chat API.
   * Documentation: https://github.com/ollama/ollama/blob/main/docs/api.md#generate-a-chat-completion
   */
  private async callOllama<T>(request: LlmCompletionRequest<T>): Promise<T> {
    const baseUrl = this.configService.get('OLLAMA_BASE_URL', { infer: true }).replace(/\/+$/, '');
    const model = this.modelName;
    const timeoutMs = Number(this.configService.get('LLM_TIMEOUT_MS', { infer: true }) ?? 120000);

    const endpoint = `${baseUrl}/api/chat`;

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
      format = this.normalizeJsonSchema(request.responseSchema);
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

    let responseText: string;

    try {
      const maxRetries = Number(
        this.configService.get('RANKING_MAX_RETRIES', { infer: true }) ?? 3,
      );
      const res = await this.httpClient.post<{
        message?: { content?: string; thinking?: string };
      }>(endpoint, payload, {
        serviceName: 'Ollama',
        headers: { 'Content-Type': 'application/json' },
        allowPrivateNetwork: true,
        timeoutMs,
        maxRetries,
        initialDelayMs: 1500,
        maxDelayMs: 10000,
      });

      let json = res.data;
      if (typeof json === 'string') {
        try {
          json = JSON.parse(json);
        } catch {
          // keep as string
        }
      }
      let rawText = json?.message?.content ?? (json as any)?.response;
      if (!rawText && json?.message?.thinking) {
        const thinking = json.message.thinking;
        const jsonMatch = thinking.match(/\{[\s\S]*\}/);
        if (jsonMatch) rawText = jsonMatch[0];
      }
      if (!rawText && typeof json === 'string') {
        rawText = json;
      }
      if (!rawText) {
        throw new Error('Ollama API response did not contain message content');
      }
      responseText = rawText;
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      const cleanError = this.formatLlmError('Ollama', msg);
      this.logger.error(`<-- [Ollama] Request failed: ${cleanError}`);

      const quotaInfo = parseQuotaExceeded(cleanError);
      if (quotaInfo) {
        throw new LlmQuotaExceededError(
          cleanError,
          'ollama',
          model,
          quotaInfo.resetAt,
          quotaInfo.retryAfterMs,
        );
      }

      throw new Error(cleanError);
    }

    return this.parseAndValidate(responseText, request);
  }

  /**
   * Parses JSON string and validates against the schema.
   */
  private parseAndValidate<T>(rawText: string, request: LlmCompletionRequest<T>): T {
    let parsed: unknown;
    try {
      // Clean possible markdown code fences if model included them despite json mode
      const sanitizedJson = rawText
        .trim()
        .replace(/^```json\s*/i, '')
        .replace(/^```\s*/, '')
        .replace(/```$/, '')
        .trim();
      try {
        parsed = JSON.parse(sanitizedJson);
      } catch (firstErr) {
        // Attempt clean repair for invalid escapes (e.g. malformed \u sequences) and truncated JSON
        try {
          let repaired = sanitizedJson.replace(
            /\\(u[0-9a-fA-F]{4}|["\\/bfnrt]|[\s\S])/g,
            (match, esc: string) => {
              if (esc.length === 1 && '"\\/bfnrt'.includes(esc)) return match;
              if (esc.length === 5 && esc[0] === 'u') return match;
              return `\\\\${esc}`;
            },
          );
          if ((repaired.match(/"/g) || []).length % 2 !== 0) {
            repaired += '"';
          }
          const openBrackets = (repaired.match(/\[/g) || []).length;
          const closeBrackets = (repaired.match(/\]/g) || []).length;
          for (let i = 0; i < openBrackets - closeBrackets; i++) repaired += ']';
          const openBraces = (repaired.match(/\{/g) || []).length;
          const closeBraces = (repaired.match(/\}/g) || []).length;
          for (let i = 0; i < openBraces - closeBraces; i++) repaired += '}';
          parsed = JSON.parse(repaired);
        } catch {
          throw firstErr;
        }
      }

      // Handle common LLM wrapper objects (e.g. { evaluation: { score, explanation } }, { extraction: { ... } })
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

      // Handle common synonym field names (e.g. justification -> explanation)
      if (
        parsed &&
        typeof parsed === 'object' &&
        !('explanation' in parsed) &&
        ('justification' in parsed || 'reason' in parsed || 'summary' in parsed)
      ) {
        const obj = parsed as Record<string, unknown>;
        obj.explanation = obj.justification ?? obj.reason ?? obj.summary;
      }

      // Normalize score scale and fields if model returned variations
      if (parsed && typeof parsed === 'object') {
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

        // Normalize verdict
        if (typeof obj.verdict === 'string') {
          obj.verdict = obj.verdict.toUpperCase().trim();
        }
        if (!obj.verdict || !['APPLY', 'PRIORITIZE', 'SKIP'].includes(obj.verdict as string)) {
          const s = typeof obj.score === 'number' ? obj.score : 0;
          obj.verdict = resolveRankingVerdict(s);
        }

        // Ensure array fields
        if (!Array.isArray(obj.matchedSkills)) {
          obj.matchedSkills = Array.isArray(obj.skills) ? obj.skills : [];
        }
        if (!Array.isArray(obj.missingSkills)) {
          obj.missingSkills = [];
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

  /**
   * Sanitizes sensitive tokens (e.g. API keys) from error strings.
   */
  private sanitize(text: string, secret?: string): string {
    if (!secret || secret.length < 4) return text;
    return text.split(secret).join('[REDACTED_API_KEY]');
  }

  /**
   * Formats LLM/HTTP client error messages into human-readable sentences
   * without raw nested JSON error objects.
   */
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

  /**
   * Normalizes uppercase JSON Schema type names (e.g. Gemini style STRING, OBJECT)
   * to standard lowercase types (e.g. string, object) expected by Ollama.
   */
  private normalizeJsonSchema(schema: Record<string, unknown>): Record<string, unknown> {
    const clone = JSON.parse(JSON.stringify(schema));
    const walk = (node: any) => {
      if (!node || typeof node !== 'object') return;
      if (typeof node.type === 'string') {
        node.type = node.type.toLowerCase();
      }
      if (node.properties && typeof node.properties === 'object') {
        for (const key of Object.keys(node.properties)) {
          walk(node.properties[key]);
        }
      }
      if (node.items && typeof node.items === 'object') {
        walk(node.items);
      }
    };
    walk(clone);
    return clone;
  }
}
