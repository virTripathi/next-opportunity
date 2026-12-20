import { HttpClientError, HttpClientService } from '../common/http/http-client.service';
import { HttpException, HttpStatus, ServiceUnavailableException } from '@nestjs/common';
import { ByokController } from './byok.controller';
import { RequestContext } from '../common/context/request-context';
import { ByokKeyInvalidException, ByokKeyRequiredException } from '../common/errors';
import { LlmHarness } from './harness/llm-harness.interface';
import { LlmQuotaExceededError } from './harness/llm-quota-exceeded.error';

describe('ByokController', () => {
  const get = jest.fn();
  let controller: ByokController;
  let mockHarness: jest.Mocked<LlmHarness>;

  beforeEach(() => {
    mockHarness = {
      providerName: 'gemini',
      modelName: 'gemini-2.5-flash',
      generateStructured: jest.fn().mockResolvedValue({ ok: true }),
    } as unknown as jest.Mocked<LlmHarness>;
    controller = new ByokController(mockHarness, { get } as unknown as HttpClientService);
  });

  const verifyGemini = () =>
    RequestContext.run(
      {
        traceId: 'verify-gemini',
        source: 'http',
        byokCredentials: { provider: 'gemini', apiKey: 'new-key', model: 'gemini-2.5-flash' },
      },
      () => controller.verifyKey(),
    );

  it('checks Gemini model metadata without generating content', async () => {
    get.mockResolvedValueOnce({
      data: { name: 'models/gemini-2.5-flash', supportedGenerationMethods: ['generateContent'] },
    });
    await expect(verifyGemini()).resolves.toMatchObject({ valid: true, model: 'gemini-2.5-flash' });
    expect(get).toHaveBeenCalledWith(
      'https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash',
      expect.objectContaining({ headers: { 'x-goog-api-key': 'new-key' } }),
    );
    expect(mockHarness.generateStructured).not.toHaveBeenCalled();
  });

  it('rejects missing generation support', async () => {
    get.mockResolvedValueOnce({
      data: { name: 'models/embedding', supportedGenerationMethods: ['embedContent'] },
    });
    await expect(verifyGemini()).rejects.toBeInstanceOf(ServiceUnavailableException);
  });

  it.each([
    [400, 'API key not valid. Please pass a valid API key.', 422],
    [400, 'Unsupported model', 400],
    [404, 'Model not found', 404],
    [429, 'Quota exceeded', 429],
    [500, 'Provider unavailable', 503],
  ] as const)('maps Gemini %i %s to %i', async (status, message, expected) => {
    get.mockRejectedValueOnce(
      new HttpClientError('request failed', status, '', JSON.stringify({ error: { message } })),
    );
    await expect(verifyGemini()).rejects.toMatchObject({
      status: expected,
      message: expect.stringContaining(message),
    });
  });

  it('rejects with ByokKeyRequiredException (428) when no BYOK header is present', async () => {
    await RequestContext.run({ traceId: 'verify-1', source: 'http' }, async () => {
      await expect(controller.verifyKey()).rejects.toBeInstanceOf(ByokKeyRequiredException);
    });
    expect(mockHarness.generateStructured).not.toHaveBeenCalled();
  });

  it('verifies valid BYOK credentials via minimal structured ping', async () => {
    const res = await RequestContext.run(
      {
        traceId: 'verify-2',
        source: 'http',
        byokCredentials: { provider: 'openai', apiKey: 'sk-valid-key', model: 'gpt-4o-mini' },
      },
      () => controller.verifyKey(),
    );

    expect(res).toEqual({
      valid: true,
      provider: 'openai',
      model: 'gpt-4o-mini',
    });
    expect(mockHarness.generateStructured).toHaveBeenCalledWith(
      expect.objectContaining({
        maxTokens: expect.any(Number),
      }),
    );
    expect(mockHarness.generateStructured.mock.calls[0][0].maxTokens).toBeGreaterThanOrEqual(256);
    expect(mockHarness.generateStructured).toHaveBeenCalledTimes(1);
  });

  it('rethrows ByokKeyInvalidException (422) when upstream rejects credentials', async () => {
    mockHarness.generateStructured.mockRejectedValueOnce(
      new ByokKeyInvalidException('OpenAI', 'Invalid API key'),
    );

    await RequestContext.run(
      {
        traceId: 'verify-3',
        source: 'http',
        byokCredentials: { provider: 'openai', apiKey: 'sk-bad-key' },
      },
      async () => {
        await expect(controller.verifyKey()).rejects.toBeInstanceOf(ByokKeyInvalidException);
      },
    );
  });

  it('maps LlmQuotaExceededError to 429 and upstream errors to 503', async () => {
    mockHarness.generateStructured.mockRejectedValueOnce(
      new LlmQuotaExceededError('Quota exceeded', 'openai', 'gpt-4o-mini', new Date(), 1000),
    );

    await RequestContext.run(
      {
        traceId: 'verify-4',
        source: 'http',
        byokCredentials: { provider: 'openai', apiKey: 'sk-no-billing' },
      },
      async () => {
        try {
          await controller.verifyKey();
          fail('Expected HttpException');
        } catch (err) {
          expect(err).toBeInstanceOf(HttpException);
          expect((err as HttpException).getStatus()).toBe(HttpStatus.TOO_MANY_REQUESTS);
        }
      },
    );

    mockHarness.generateStructured.mockRejectedValueOnce(new Error('Ollama connection refused'));
    await RequestContext.run(
      {
        traceId: 'verify-5',
        source: 'http',
        byokCredentials: { provider: 'ollama', apiKey: '' },
      },
      async () => {
        await expect(controller.verifyKey()).rejects.toBeInstanceOf(ServiceUnavailableException);
      },
    );
  });
});
