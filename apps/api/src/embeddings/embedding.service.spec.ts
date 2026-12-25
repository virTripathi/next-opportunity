import { ConfigService } from '@nestjs/config';
import { RequestContext } from '../common/context/request-context';
import { HttpClientService } from '../common/http/http-client.service';
import { EMBEDDING_DIMENSIONS, EmbeddingService } from './embedding.service';

describe('EmbeddingService', () => {
  const mockConfigValues: Record<string, unknown> = {
    RANKING_PROVIDER: 'gemini',
    GEMINI_API_KEY: 'server-gemini-secret-key',
    OLLAMA_BASE_URL: 'http://127.0.0.1:11434',
    APP_EDITION: 'pro',
  };
  const config = {
    get: jest.fn((key: string) => mockConfigValues[key]),
  } as unknown as ConfigService<any, true>;

  const unitVector = Array.from({ length: EMBEDDING_DIMENSIONS }, (_, i) =>
    i === 0 ? 3 : i === 1 ? 4 : 0,
  );

  it('never uses server key during HTTP requests without BYOK', async () => {
    const post = jest.fn();
    const svc = new EmbeddingService(config, { post } as unknown as HttpClientService);

    const res = await RequestContext.run({ traceId: 'http-no-key', source: 'http' }, () =>
      svc.embedText('Senior backend engineer'),
    );

    expect(res).toBeNull();
    expect(post).not.toHaveBeenCalled();
  });

  it('uses OpenAI BYOK embedding endpoint on HTTP and L2-normalizes 768-dim output', async () => {
    const post = jest.fn().mockResolvedValueOnce({
      data: { data: [{ embedding: unitVector }] },
    });
    const svc = new EmbeddingService(config, { post } as unknown as HttpClientService);

    const res = await RequestContext.run(
      {
        traceId: 'http-openai-emb',
        source: 'http',
        byokCredentials: { provider: 'openai', apiKey: 'sk-user-emb-key' },
      },
      () => svc.embedText('Years of distributed systems experience?'),
    );

    expect(post).toHaveBeenCalledWith(
      'https://api.openai.com/v1/embeddings',
      expect.objectContaining({ model: 'text-embedding-3-small', dimensions: 768 }),
      expect.objectContaining({
        headers: expect.objectContaining({ Authorization: 'Bearer sk-user-emb-key' }),
      }),
    );
    expect(res?.model).toBe('openai:text-embedding-3-small');
    expect(res?.values[0]).toBeCloseTo(0.6);
    expect(res?.values[1]).toBeCloseTo(0.8);
  });

  it('returns null cleanly for Anthropic BYOK (no native embedding API)', async () => {
    const post = jest.fn();
    const svc = new EmbeddingService(config, { post } as unknown as HttpClientService);

    const res = await RequestContext.run(
      {
        traceId: 'http-anthropic',
        source: 'http',
        byokCredentials: { provider: 'anthropic', apiKey: 'sk-ant-123456' },
      },
      () => svc.embedText('Test'),
    );

    expect(res).toBeNull();
    expect(post).not.toHaveBeenCalled();
  });

  it('uses server Gemini key in worker context and rejects wrong dimensionality', async () => {
    const post = jest
      .fn()
      .mockResolvedValueOnce({ data: { embedding: { values: unitVector } } })
      .mockResolvedValueOnce({ data: { embedding: { values: [0.1, 0.2] } } });
    const svc = new EmbeddingService(config, { post } as unknown as HttpClientService);

    const ok = await RequestContext.run({ traceId: 'worker-emb', source: 'worker' }, () =>
      svc.embedText('Platform Engineer'),
    );
    expect(ok?.model).toBe('gemini:gemini-embedding-001');
    expect(post).toHaveBeenCalledWith(
      'https://generativelanguage.googleapis.com/v1beta/models/gemini-embedding-001:embedContent',
      expect.objectContaining({ outputDimensionality: 768 }),
      expect.objectContaining({
        headers: expect.objectContaining({ 'x-goog-api-key': 'server-gemini-secret-key' }),
      }),
    );

    const bad = await RequestContext.run({ traceId: 'worker-emb-bad', source: 'worker' }, () =>
      svc.embedText('Platform Engineer'),
    );
    expect(bad).toBeNull();
  });
});
