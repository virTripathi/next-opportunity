import { z } from 'zod';
import { RequestContext } from '../../common/context/request-context';
import { HttpClientError } from '../../common/http/http-client.service';
import { CustomLlmHarness } from './custom-llm.harness';
import { OpenAiFallbackService } from './openai-fallback.service';
import { LlmQuotaExceededError } from './llm-quota-exceeded.error';

describe('server-funded ranking fallback', () => {
  const request = {
    purpose: 'ranking' as const,
    systemPrompt: 'rank',
    userPrompt: 'job',
    schema: z.object({ score: z.number() }),
    onProvider: jest.fn(),
  };
  const config: Record<string, unknown> = {
    RANKING_PROVIDER: 'gemini',
    GEMINI_MODEL: 'primary',
    GEMINI_API_KEY: 'primary-key',
    OPENAI_API_KEY: 'backup-key',
    OPENAI_FALLBACK_ENABLED: true,
    OPENAI_FALLBACK_MODEL: 'gpt-6-luna',
    OPENAI_FALLBACK_DAILY_LIMIT: 50,
  };
  const settings: any = { get: (key: string) => config[key] };
  const db: any = { $executeRaw: jest.fn(), user: { findUnique: jest.fn() } };
  const http: any = { post: jest.fn() };
  const success = { data: { output_text: '{"score":0.8}' } };
  const primary = { data: { candidates: [{ content: { parts: [{ text: '{"score":0.9}' }] } }] } };
  let harness: CustomLlmHarness;
  const run = () =>
    RequestContext.run({ source: 'worker', traceId: 'test', backgroundDomain: 'ranking' }, () =>
      harness.generateStructured(request),
    );
  beforeEach(() => {
    jest.resetAllMocks();
    db.$executeRaw.mockResolvedValue(1);
    harness = new CustomLlmHarness(
      settings,
      http,
      undefined,
      new OpenAiFallbackService(settings, db),
    );
  });
  afterEach(() => jest.useRealTimers());
  it('attributes fallback, skips unavailable Gemini and recovers', async () => {
    jest.useFakeTimers();
    http.post
      .mockRejectedValueOnce(new HttpClientError('unavailable', 503, 'Unavailable'))
      .mockResolvedValueOnce(success)
      .mockResolvedValueOnce(success)
      .mockResolvedValueOnce(primary);
    expect(await run()).toEqual({ score: 0.8 });
    expect(request.onProvider).toHaveBeenCalledWith('openai', 'gpt-6-luna');
    expect(http.post.mock.calls[1][1]).toMatchObject({
      reasoning: { effort: 'none' },
      max_output_tokens: 4096,
    });
    expect(http.post.mock.calls[1][2]).toMatchObject({ maxRetries: 0, timeoutMs: 15000 });
    await run();
    jest.advanceTimersByTime(61000);
    expect(await run()).toEqual({ score: 0.9 });
    expect(request.onProvider).toHaveBeenLastCalledWith('gemini', 'primary');
    expect(http.post).toHaveBeenCalledTimes(4);
    expect(db.$executeRaw).toHaveBeenCalledTimes(2);
  });
  it.each([0, 429, 500, 502, 504])('uses the backup for transient status %i', async (status) => {
    http.post
      .mockRejectedValueOnce(new HttpClientError('unavailable', status, 'NetworkError'))
      .mockResolvedValueOnce(success);
    expect(await run()).toEqual({ score: 0.8 });
    expect(db.$executeRaw).toHaveBeenCalledTimes(1);
  });
  it('defers if both providers are rate limited', async () => {
    http.post.mockRejectedValue(
      new HttpClientError('Quota exceeded. Please retry in 10s', 429, 'Limit'),
    );
    await expect(run()).rejects.toThrow(LlmQuotaExceededError);
    expect(http.post).toHaveBeenCalledTimes(2);
  });
  it.each([400, 401, 403, 404])('never switches on %i', async (status) => {
    http.post.mockRejectedValue(new HttpClientError('rejected', status, 'Rejected'));
    await expect(run()).rejects.toThrow('rejected');
    expect(http.post).toHaveBeenCalledTimes(1);
  });
  it('rejects malformed output without sending it elsewhere', async () => {
    http.post.mockResolvedValue({
      data: { candidates: [{ content: { parts: [{ text: '{}' }] } }] },
    });
    await expect(run()).rejects.toThrow();
    expect(db.$executeRaw).not.toHaveBeenCalled();
  });
  it('preserves both failures without exposing either key', async () => {
    http.post
      .mockRejectedValueOnce(new HttpClientError('primary-key', 503, 'Unavailable'))
      .mockRejectedValueOnce(new HttpClientError('backup-key', 502, 'Bad gateway'));
    await expect(run()).rejects.toThrow(/Gemini 503.*OpenAI.*REDACTED/);
    expect(request.onProvider).not.toHaveBeenCalled();
  });
  it('defers on fallback budget exhaustion', async () => {
    db.$executeRaw.mockResolvedValue(0);
    http.post.mockRejectedValue(new HttpClientError('rate limited', 429, 'Limit'));
    await expect(run()).rejects.toThrow(LlmQuotaExceededError);
    expect(http.post).toHaveBeenCalledTimes(1);
  });
  it('allows only the authorized server CV request and preserves its response shape', async () => {
    const cv = {
      ...request,
      purpose: 'cv' as const,
      responseSchema: { type: 'OBJECT', properties: { score: { type: 'NUMBER' } } },
    };
    const execute = (allowServerLlmFallback: boolean) =>
      RequestContext.run({ source: 'http', traceId: 'cv', allowServerLlmFallback }, () =>
        harness.generateStructured(cv),
      );
    await expect(execute(false)).rejects.toThrow();
    expect(http.post).not.toHaveBeenCalled();
    http.post
      .mockRejectedValueOnce(new HttpClientError('unavailable', 503, 'Unavailable'))
      .mockResolvedValueOnce(success);
    expect(await execute(true)).toEqual({ score: 0.8 });
    expect(http.post.mock.calls[1][1].text.format).toMatchObject({
      type: 'json_schema',
      strict: true,
      schema: {
        type: 'object',
        properties: { score: { type: ['number', 'null'] } },
        required: ['score'],
        additionalProperties: false,
      },
    });
    expect(request.onProvider).toHaveBeenCalledWith('openai', 'gpt-6-luna');
  });
  it.each(['translation', 'tailoring', 'autofill'] as const)(
    'supports authorized server %s without bypassing HTTP key requirements',
    async (purpose) => {
      const execute = () => harness.generateStructured({ ...request, purpose });
      await expect(
        RequestContext.run({ source: 'http', traceId: 'interactive' }, execute),
      ).rejects.toThrow();
      expect(http.post).not.toHaveBeenCalled();
      http.post
        .mockRejectedValueOnce(new HttpClientError('unavailable', 503, 'Unavailable'))
        .mockResolvedValueOnce(success);
      expect(await RequestContext.run({ source: 'system', traceId: 'server' }, execute)).toEqual({
        score: 0.8,
      });
    },
  );
  it('checks consent on each outreach call including cooldown and counts only one user quota per operation', async () => {
    const quota = { tryConsumeOutreachCall: jest.fn().mockResolvedValue(true) };
    const outreach = new CustomLlmHarness(
      settings,
      http,
      quota as any,
      new OpenAiFallbackService(settings, db),
    );
    const execute = () =>
      RequestContext.run(
        { source: 'worker', traceId: 'a', backgroundDomain: 'outreach', userId: 'u' },
        () => outreach.generateStructured({ ...request, purpose: 'outreach' }),
      );
    db.user.findUnique
      .mockResolvedValueOnce({ isActive: true, outreachOpenAiConsentAt: new Date() })
      .mockResolvedValue({ isActive: true, outreachOpenAiConsentAt: null });
    const down = new HttpClientError('unavailable', 503, 'Unavailable');
    http.post
      .mockRejectedValueOnce(down)
      .mockResolvedValueOnce(success)
      .mockRejectedValueOnce(down);
    expect(await execute()).toEqual({ score: 0.8 });
    await expect(execute()).rejects.toThrow('unavailable');
    expect(db.$executeRaw).toHaveBeenCalledTimes(1);
    expect(quota.tryConsumeOutreachCall).toHaveBeenCalledTimes(2);
    quota.tryConsumeOutreachCall.mockResolvedValue(false);
    await expect(execute()).rejects.toThrow(LlmQuotaExceededError);
    expect(http.post).toHaveBeenCalledTimes(3);
  });
  it('never reroutes unattributed outreach or BYOK', async () => {
    http.post.mockRejectedValue(new HttpClientError('unavailable', 503, 'Unavailable'));
    await expect(
      RequestContext.run({ source: 'worker', traceId: 'a', backgroundDomain: 'outreach' }, () =>
        harness.generateStructured(request),
      ),
    ).rejects.toThrow();
    await expect(
      RequestContext.run(
        {
          source: 'worker',
          traceId: 'a',
          backgroundDomain: 'ranking',
          byokCredentials: { provider: 'gemini', apiKey: 'personal', model: 'mine' },
        },
        () => harness.generateStructured(request),
      ),
    ).rejects.toThrow();
    expect(db.$executeRaw).not.toHaveBeenCalled();
    expect(http.post).toHaveBeenCalledTimes(2);
  });
});
