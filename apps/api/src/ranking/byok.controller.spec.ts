import { HttpException, HttpStatus, ServiceUnavailableException } from '@nestjs/common';
import { ByokController } from './byok.controller';
import { RequestContext } from '../common/context/request-context';
import { ByokKeyInvalidException, ByokKeyRequiredException } from '../common/errors';
import { LlmHarness } from './harness/llm-harness.interface';
import { LlmQuotaExceededError } from './harness/llm-quota-exceeded.error';

describe('ByokController', () => {
  let controller: ByokController;
  let mockHarness: jest.Mocked<LlmHarness>;

  beforeEach(() => {
    mockHarness = {
      providerName: 'gemini',
      modelName: 'gemini-2.5-flash',
      generateStructured: jest.fn().mockResolvedValue({ ok: true }),
    } as unknown as jest.Mocked<LlmHarness>;
    controller = new ByokController(mockHarness);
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
