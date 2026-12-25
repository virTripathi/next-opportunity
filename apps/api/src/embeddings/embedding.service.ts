import * as crypto from 'node:crypto';
import { Injectable, Logger, Optional } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { ByokProvider } from '@runglane/shared-types';
import { RequestContext } from '../common/context/request-context';
import { HttpClientService } from '../common/http/http-client.service';
import { DataRedactor } from '../common/logger/data-redactor';
import { AppConfig } from '../config/configuration';

export const EMBEDDING_DIMENSIONS = 768;

export interface EmbeddingResult {
  values: number[];
  model: string;
  provider: ByokProvider;
}

interface ResolvedEmbeddingTarget {
  provider: 'gemini' | 'openai' | 'ollama';
  model: string;
  apiKey?: string;
  baseUrl?: string;
  allowPrivateNetwork: boolean;
}

const DEFAULT_EMBEDDING_MODELS: Record<'gemini' | 'openai' | 'ollama', string> = {
  gemini: 'gemini-embedding-001',
  openai: 'text-embedding-3-small',
  ollama: 'nomic-embed-text',
};

/**
 * Generates L2-normalized 768-dim embeddings across Gemini, OpenAI, and Ollama.
 * Key policy:
 * - HTTP requests use BYOK credentials only (never the server key).
 * - Background workers use server env configuration only.
 * - Anthropic has no native embedding API and returns null cleanly.
 */
@Injectable()
export class EmbeddingService {
  private readonly logger = new Logger(EmbeddingService.name);
  private readonly httpClient: HttpClientService;

  constructor(
    private readonly configService: ConfigService<AppConfig, true>,
    @Optional() httpClient?: HttpClientService,
  ) {
    this.httpClient = httpClient ?? new HttpClientService();
  }

  static hashText(text: string): string {
    return crypto.createHash('sha256').update(text.trim()).digest('hex');
  }

  static normalizeL2(values: number[]): number[] {
    let sumSq = 0;
    for (const v of values) {
      if (!Number.isFinite(v)) {
        throw new Error('Embedding response contained non-finite numeric values.');
      }
      sumSq += v * v;
    }
    const norm = Math.sqrt(sumSq);
    if (norm === 0) return values;
    return values.map((v) => v / norm);
  }

  getActiveModelKey(): string | null {
    const target = this.resolveTarget();
    return target ? `${target.provider}:${target.model}` : null;
  }

  async embedText(rawText: string): Promise<EmbeddingResult | null> {
    const text = rawText.trim().slice(0, 8000);
    if (!text) return null;

    const target = this.resolveTarget();
    if (!target) return null;

    const startMs = Date.now();
    try {
      const rawValues =
        target.provider === 'gemini'
          ? await this.embedWithGemini(target, text)
          : target.provider === 'openai'
            ? await this.embedWithOpenAi(target, text)
            : await this.embedWithOllama(target, text);

      if (rawValues.length !== EMBEDDING_DIMENSIONS) {
        this.logger.warn(
          `Expected ${EMBEDDING_DIMENSIONS}-dim embedding from ${target.provider}:${target.model}, received ${rawValues.length}; skipping vector write.`,
        );
        return null;
      }

      const values = EmbeddingService.normalizeL2(rawValues);
      this.logger.log(
        JSON.stringify({
          event: 'embedding_usage',
          provider: target.provider,
          model: target.model,
          dimensions: values.length,
          latencyMs: Date.now() - startMs,
        }),
      );
      return { values, model: `${target.provider}:${target.model}`, provider: target.provider };
    } catch (err: unknown) {
      const msg = DataRedactor.redactString(err instanceof Error ? err.message : String(err));
      const cleanMsg =
        target.apiKey && target.apiKey.length >= 4
          ? msg.split(target.apiKey).join('[REDACTED_API_KEY]')
          : msg;
      this.logger.warn(
        `Embedding generation skipped (${target.provider}:${target.model}): ${cleanMsg}`,
      );
      return null;
    }
  }

  private resolveTarget(): ResolvedEmbeddingTarget | null {
    const byok = RequestContext.getByokCredentials();
    if (byok) {
      if (byok.provider === 'anthropic') {
        return null;
      }
      const appEdition = this.configService.get('APP_EDITION', { infer: true });
      const serverOllamaUrl = this.configService.get('OLLAMA_BASE_URL', { infer: true });
      return {
        provider: byok.provider,
        model: DEFAULT_EMBEDDING_MODELS[byok.provider],
        apiKey: byok.apiKey || undefined,
        baseUrl: byok.provider === 'ollama' ? byok.baseUrl || serverOllamaUrl : undefined,
        allowPrivateNetwork: byok.provider === 'ollama' && appEdition !== 'pro',
      };
    }

    if (RequestContext.getSource() === 'http') {
      // Never use server keys on interactive HTTP requests
      return null;
    }

    const serverProvider = this.configService.get('RANKING_PROVIDER', { infer: true });
    if (serverProvider === 'gemini') {
      const apiKey = this.configService.get('GEMINI_API_KEY', { infer: true });
      if (!apiKey) return null;
      return {
        provider: 'gemini',
        model: DEFAULT_EMBEDDING_MODELS.gemini,
        apiKey,
        allowPrivateNetwork: false,
      };
    }
    if (serverProvider === 'ollama') {
      return {
        provider: 'ollama',
        model: DEFAULT_EMBEDDING_MODELS.ollama,
        baseUrl: this.configService.get('OLLAMA_BASE_URL', { infer: true }),
        allowPrivateNetwork: true,
      };
    }

    return null;
  }

  private async embedWithGemini(target: ResolvedEmbeddingTarget, text: string): Promise<number[]> {
    const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(target.model)}:embedContent`;
    const res = await this.httpClient.post<{ embedding?: { values?: number[] } }>(
      endpoint,
      {
        model: `models/${target.model}`,
        content: { parts: [{ text }] },
        outputDimensionality: EMBEDDING_DIMENSIONS,
      },
      {
        serviceName: 'GeminiEmbedding',
        headers: {
          'Content-Type': 'application/json',
          'x-goog-api-key': target.apiKey!,
        },
        timeoutMs: 15000,
        maxRetries: 1,
      },
    );
    return res.data.embedding?.values ?? [];
  }

  private async embedWithOpenAi(target: ResolvedEmbeddingTarget, text: string): Promise<number[]> {
    const res = await this.httpClient.post<{ data?: Array<{ embedding?: number[] }> }>(
      'https://api.openai.com/v1/embeddings',
      {
        model: target.model,
        input: text,
        dimensions: EMBEDDING_DIMENSIONS,
      },
      {
        serviceName: 'OpenAiEmbedding',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${target.apiKey!}`,
        },
        timeoutMs: 15000,
        maxRetries: 1,
      },
    );
    return res.data.data?.[0]?.embedding ?? [];
  }

  private async embedWithOllama(target: ResolvedEmbeddingTarget, text: string): Promise<number[]> {
    const root = (target.baseUrl || 'http://127.0.0.1:11434').replace(/\/+$/, '');
    const res = await this.httpClient.post<{ embeddings?: number[][]; embedding?: number[] }>(
      `${root}/api/embed`,
      { model: target.model, input: text },
      {
        serviceName: 'OllamaEmbedding',
        headers: { 'Content-Type': 'application/json' },
        allowPrivateNetwork: target.allowPrivateNetwork,
        timeoutMs: 15000,
        maxRetries: 1,
      },
    );
    return res.data.embeddings?.[0] ?? res.data.embedding ?? [];
  }
}
