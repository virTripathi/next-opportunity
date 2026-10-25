import { Injectable, Logger, Optional } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { AppConfig } from '../../config/configuration';
import { LlmCompletionRequest, LlmHarness } from './llm-harness.interface';
import { HttpClientService } from '../../common/http/http-client.service';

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
    const timeoutMs = this.configService.get('LLM_TIMEOUT_MS', { infer: true });

    if (!apiKey) {
      throw new Error('GEMINI_API_KEY is not configured');
    }

    const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`;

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
      const res = await this.httpClient.post<{
        candidates?: Array<{
          content?: {
            parts?: Array<{ text?: string }>;
          };
        }>;
      }>(endpoint, payload, {
        serviceName: 'Gemini',
        headers: { 'Content-Type': 'application/json' },
        timeoutMs,
        maxRetries: 1,
      });

      const json = res.data;
      const rawText = json.candidates?.[0]?.content?.parts?.[0]?.text;
      if (!rawText) {
        throw new Error('Gemini API response did not contain text content in candidates');
      }

      responseText = rawText;
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      this.logger.error(`<-- [Gemini] Request failed: ${this.sanitize(msg, apiKey)}`);
      throw new Error(`Gemini invocation failed: ${this.sanitize(msg, apiKey)}`);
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
    const timeoutMs = this.configService.get('LLM_TIMEOUT_MS', { infer: true });

    const endpoint = `${baseUrl}/api/chat`;

    const payload = {
      model,
      stream: false,
      format: 'json',
      options: {
        temperature: request.temperature ?? 0.2,
      },
      messages: [
        { role: 'system', content: request.systemPrompt },
        { role: 'user', content: request.userPrompt },
      ],
    };

    let responseText: string;

    try {
      const res = await this.httpClient.post<{
        message?: { content?: string };
      }>(endpoint, payload, {
        serviceName: 'Ollama',
        headers: { 'Content-Type': 'application/json' },
        timeoutMs,
        maxRetries: 1,
      });

      const json = res.data;
      const rawText = json.message?.content;
      if (!rawText) {
        throw new Error('Ollama API response did not contain message content');
      }
      responseText = rawText;
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      this.logger.error(`<-- [Ollama] Request failed: ${msg}`);
      throw new Error(`Ollama invocation failed: ${msg}`);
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
      parsed = JSON.parse(sanitizedJson);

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
    } catch (parseErr: unknown) {
      this.logger.error(`Failed to parse LLM JSON output. Full text was:\n${rawText}`);
      const msg = parseErr instanceof Error ? parseErr.message : String(parseErr);
      throw new Error(
        `Failed to parse LLM JSON output: ${msg}. Output was: ${rawText.slice(0, 200)}`,
      );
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
}
