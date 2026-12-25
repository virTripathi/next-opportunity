import { Logger } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { ConfigService } from '@nestjs/config';
import { z } from 'zod';
import { RequestContext } from '../../common/context/request-context';
import { ByokKeyInvalidException, ByokKeyRequiredException } from '../../common/errors';
import { BackgroundQuotaService } from '../../common/quota/background-quota.service';
import { CustomLlmHarness } from './custom-llm.harness';
import { LlmQuotaExceededError } from './llm-quota-exceeded.error';

describe('CustomLlmHarness', () => {
  let harness: CustomLlmHarness;
  let mockConfig: Record<string, unknown>;
  const originalFetch = global.fetch;

  beforeEach(async () => {
    mockConfig = {
      RANKING_PROVIDER: 'gemini',
      GEMINI_API_KEY: 'test-secret-gemini-key',
      GEMINI_MODEL: 'gemini-2.0-flash',
      OLLAMA_BASE_URL: 'http://localhost:11434',
      OLLAMA_MODEL: 'llama3.2',
      LLM_TIMEOUT_MS: 5000,
      RANKING_MAX_RETRIES: 0,
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        CustomLlmHarness,
        {
          provide: ConfigService,
          useValue: {
            get: jest.fn((key: string) => mockConfig[key]),
          },
        },
      ],
    }).compile();

    harness = module.get<CustomLlmHarness>(CustomLlmHarness);
  });

  afterEach(() => {
    global.fetch = originalFetch;
    jest.restoreAllMocks();
  });

  const testSchema = z.object({
    score: z.number(),
    explanation: z.string(),
  });

  describe('Gemini integration', () => {
    it('logs only diagnostic fields for a Gemini response with no output', async () => {
      const warn = jest.spyOn(Logger, 'warn').mockImplementation(() => {});
      global.fetch = jest.fn().mockResolvedValue(
        Response.json({
          candidates: [
            {
              finishReason: 'MAX_TOKENS',
              content: { parts: [{ thought: true, text: 'private thought' }] },
            },
          ],
          usageMetadata: { totalTokenCount: 16 },
          promptFeedback: { blockReason: 'SAFETY' },
        }),
      );
      await expect(
        harness.generateStructured({
          systemPrompt: 'test',
          userPrompt: 'test',
          schema: testSchema,
        }),
      ).rejects.toThrow('did not contain text');
      expect(warn).toHaveBeenCalledWith(
        JSON.stringify({ finishReason: 'MAX_TOKENS', blockReason: 'SAFETY', totalTokenCount: 16 }),
        'Gemini',
      );
    });

    it('should correctly format request with x-goog-api-key header (not URL query) and parse structured JSON from Gemini', async () => {
      let interceptedUrl = '';
      let interceptedHeaders: HeadersInit | undefined;
      let interceptedBody: { generationConfig: { responseMimeType: string } } | undefined;

      global.fetch = jest.fn().mockImplementation(async (url: string, init: RequestInit) => {
        interceptedUrl = url;
        interceptedHeaders = init.headers;
        interceptedBody = JSON.parse(init.body as string);

        return {
          ok: true,
          json: async () => ({
            candidates: [
              {
                content: {
                  parts: [
                    {
                      text: JSON.stringify({
                        score: 0.88,
                        explanation: 'Strong skill alignment.',
                      }),
                    },
                  ],
                },
              },
            ],
          }),
        };
      });

      const result = await harness.generateStructured({
        systemPrompt: 'System test',
        userPrompt: 'User test',
        schema: testSchema,
      });

      expect(interceptedUrl).toContain('gemini-2.0-flash:generateContent');
      expect(interceptedUrl).not.toContain('test-secret-gemini-key');
      expect(interceptedUrl).not.toContain('?key=');
      expect((interceptedHeaders as Record<string, string>)?.['x-goog-api-key']).toBe(
        'test-secret-gemini-key',
      );
      expect(interceptedBody).toBeDefined();
      expect(interceptedBody?.generationConfig.responseMimeType).toBe('application/json');
      expect(result).toEqual({
        score: 0.88,
        explanation: 'Strong skill alignment.',
      });
    });

    it('ignores Gemini thought:true parts and parses prose/fence-wrapped JSON responses', async () => {
      global.fetch = jest
        .fn()
        .mockResolvedValueOnce({
          ok: true,
          json: async () => ({
            candidates: [
              {
                content: {
                  parts: [
                    { text: 'Here is the verification plan...', thought: true },
                    { text: '{"score": 0.92, "explanation": "Non-thought part used"}' },
                  ],
                },
              },
            ],
          }),
        })
        .mockResolvedValueOnce({
          ok: true,
          json: async () => ({
            candidates: [
              {
                content: {
                  parts: [
                    {
                      text: 'Here is the JSON output requested:\n```json\n{"score": 0.84, "explanation": "Extracted cleanly"}\n```',
                    },
                  ],
                },
              },
            ],
          }),
        });

      const first = await harness.generateStructured({
        systemPrompt: 'Sys',
        userPrompt: 'User',
        schema: testSchema,
      });
      expect(first).toEqual({
        score: 0.92,
        explanation: 'Non-thought part used',
      });

      const second = await harness.generateStructured({
        systemPrompt: 'Sys',
        userPrompt: 'User',
        schema: testSchema,
      });
      expect(second).toEqual({
        score: 0.84,
        explanation: 'Extracted cleanly',
      });
    });

    it('should sanitize API key from error messages if Gemini call fails', async () => {
      global.fetch = jest.fn().mockImplementation(async () => ({
        ok: false,
        status: 400,
        text: async () => 'Error with key test-secret-gemini-key: invalid argument',
      }));

      await expect(
        harness.generateStructured({
          systemPrompt: 'Sys',
          userPrompt: 'User',
          schema: testSchema,
        }),
      ).rejects.toThrowError(/\[REDACTED_API_KEY\]/);
    });

    it('should extract clean human-readable error when Gemini returns nested JSON error (e.g. 503)', async () => {
      global.fetch = jest.fn().mockImplementation(async () => ({
        ok: false,
        status: 503,
        text: async () =>
          JSON.stringify({
            error: {
              code: 503,
              message:
                'This model is currently experiencing high demand. Spikes in demand are usually temporary. Please try again later.',
              status: 'UNAVAILABLE',
            },
          }),
      }));

      await expect(
        harness.generateStructured({
          systemPrompt: 'Sys',
          userPrompt: 'User',
          schema: testSchema,
        }),
      ).rejects.toThrow(
        'Gemini request failed (503): This model is currently experiencing high demand. Spikes in demand are usually temporary. Please try again later.',
      );
    });

    it('should throw LlmQuotaExceededError on 429 Quota Exceeded and avoid retries', async () => {
      let fetchCallCount = 0;
      global.fetch = jest.fn().mockImplementation(async () => {
        fetchCallCount++;
        return {
          ok: false,
          status: 429,
          text: async () =>
            JSON.stringify({
              error: {
                code: 429,
                message:
                  'You exceeded your current quota, please check your plan and billing details. \n* Quota exceeded for metric: generativelanguage.googleapis.com/generate_content_free_tier_requests, limit: 500, model: gemini-2.0-flash, description: Generate content requests per day limit exceeded on Free Tier.\nPlease retry in 15h10m7.541237819s.',
                status: 'RESOURCE_EXHAUSTED',
              },
            }),
        };
      });

      let caughtError: unknown;
      try {
        await harness.generateStructured({
          systemPrompt: 'Sys',
          userPrompt: 'User',
          schema: testSchema,
        });
      } catch (err) {
        caughtError = err;
      }

      expect(caughtError).toBeInstanceOf(LlmQuotaExceededError);
      const quotaErr = caughtError as LlmQuotaExceededError;
      expect(quotaErr.provider).toBe('gemini');
      expect(quotaErr.model).toBe('gemini-2.0-flash');
      expect(quotaErr.retryAfterMs).toBe(54607541);
      // HttpClientService must NOT retry daily quota exhaustion
      expect(fetchCallCount).toBe(1);
    });
  });

  describe('Ollama integration', () => {
    beforeEach(() => {
      mockConfig.RANKING_PROVIDER = 'ollama';
    });

    it('should correctly format request and parse structured JSON from Ollama', async () => {
      let interceptedUrl = '';
      let interceptedBody: { model: string; format: string } | undefined;

      global.fetch = jest.fn().mockImplementation(async (url: string, init: RequestInit) => {
        interceptedUrl = url;
        interceptedBody = JSON.parse(init.body as string);

        return {
          ok: true,
          json: async () => ({
            message: {
              content: JSON.stringify({
                score: 0.75,
                explanation: 'Local model matched skills.',
              }),
            },
          }),
        };
      });

      const result = await harness.generateStructured({
        systemPrompt: 'Ollama system',
        userPrompt: 'Ollama user',
        schema: testSchema,
      });

      expect(interceptedUrl).toBe('http://localhost:11434/api/chat');
      expect(interceptedBody).toBeDefined();
      expect(interceptedBody?.model).toBe('llama3.2');
      expect(interceptedBody?.format).toBe('json');
      expect(result).toEqual({
        score: 0.75,
        explanation: 'Local model matched skills.',
      });
    });
  });

  describe('Schema validation', () => {
    it('should reject malformed JSON returned by LLM without leaking raw output snippet', async () => {
      global.fetch = jest.fn().mockImplementation(async () => ({
        ok: true,
        json: async () => ({
          candidates: [
            {
              content: {
                parts: [{ text: 'NOT VALID JSON' }],
              },
            },
          ],
        }),
      }));

      const err = await harness
        .generateStructured({
          systemPrompt: 'Sys',
          userPrompt: 'User',
          schema: testSchema,
        })
        .catch((e) => e);
      expect(err).toBeInstanceOf(Error);
      expect((err as Error).message).toMatch(/Failed to parse LLM JSON output/);
      expect((err as Error).message).not.toContain('Output was:');
    });

    it('should repair malformed unicode escapes and invalid backslash escapes in LLM JSON', async () => {
      const malformedJson =
        '{"score": 0.715, "explanation": "Salary \\u20.500 \\u2013 \\u20.4,500 with \\*bold\\* notes."}';

      global.fetch = jest.fn().mockImplementation(async () => ({
        ok: true,
        json: async () => ({
          candidates: [
            {
              content: {
                parts: [{ text: malformedJson }],
              },
            },
          ],
        }),
      }));

      const result = await harness.generateStructured({
        systemPrompt: 'Sys',
        userPrompt: 'User',
        schema: testSchema,
      });

      expect(result.score).toBe(0.715);
      expect(result.explanation).toContain('\\u20.500');
      expect(result.explanation).toContain('–');
      expect(result.explanation).toContain('\\*bold\\*');
    });

    it('should reject output that fails Zod schema validation', async () => {
      global.fetch = jest.fn().mockImplementation(async () => ({
        ok: true,
        json: async () => ({
          candidates: [
            {
              content: {
                parts: [{ text: JSON.stringify({ wrongField: 123 }) }],
              },
            },
          ],
        }),
      }));

      await expect(
        harness.generateStructured({
          systemPrompt: 'Sys',
          userPrompt: 'User',
          schema: testSchema,
        }),
      ).rejects.toThrow(/LLM output did not conform to schema/);
    });

    it('normalizes omitted verdict with score >= 0.75 (e.g. 0.78) to PRIORITIZE instead of 0.85 drift', async () => {
      const verdictSchema = testSchema.extend({
        verdict: testSchema.shape.explanation.optional(),
      });
      global.fetch = jest.fn().mockImplementation(async () => ({
        ok: true,
        json: async () => ({
          candidates: [
            {
              content: {
                parts: [
                  {
                    text: JSON.stringify({
                      score: 0.78,
                      explanation: 'Strong backend alignment.',
                    }),
                  },
                ],
              },
            },
          ],
        }),
      }));

      const result = await harness.generateStructured({
        systemPrompt: 'Sys',
        userPrompt: 'User',
        schema: verdictSchema,
      });

      expect(result.verdict).toBe('PRIORITIZE');
    });
  });

  describe('BYOK & worker quota enforcement', () => {
    it('fails fast with ByokKeyRequiredException in HTTP context when no browser BYOK key is unlocked', async () => {
      global.fetch = jest.fn();

      await RequestContext.run({ traceId: 'http-no-key', source: 'http' }, async () => {
        await expect(
          harness.generateStructured({
            systemPrompt: 'Sys',
            userPrompt: 'User',
            schema: testSchema,
          }),
        ).rejects.toBeInstanceOf(ByokKeyRequiredException);
      });

      expect(global.fetch).not.toHaveBeenCalled();
    });

    it('uses OpenAI and Anthropic BYOK credentials from RequestContext instead of server Gemini key', async () => {
      const captured: Array<{ url: string; headers: Record<string, string>; body: any }> = [];
      global.fetch = jest.fn().mockImplementation(async (url: string, init: RequestInit) => {
        captured.push({
          url,
          headers: init.headers as Record<string, string>,
          body: JSON.parse(init.body as string),
        });
        if (url.includes('api.openai.com')) {
          return {
            ok: true,
            json: async () => ({
              output_text: JSON.stringify({ score: 0.91, explanation: 'OpenAI BYOK ok' }),
            }),
          };
        }
        return {
          ok: true,
          json: async () => ({
            content: [
              {
                type: 'text',
                text: JSON.stringify({ score: 0.87, explanation: 'Anthropic BYOK ok' }),
              },
            ],
          }),
        };
      });

      await RequestContext.run(
        {
          traceId: 'http-openai',
          source: 'http',
          byokCredentials: {
            provider: 'openai',
            apiKey: 'sk-user-openai-key-1234567890',
            model: 'gpt-6-luna',
          },
        },
        async () => {
          const res = await harness.generateStructured({
            purpose: 'ranking',
            systemPrompt: 'Sys',
            userPrompt: 'User',
            schema: testSchema,
            responseSchema: {
              type: 'OBJECT',
              properties: { score: { type: 'NUMBER' }, explanation: { type: 'STRING' } },
              required: ['score', 'explanation'],
            },
          });
          expect(res.explanation).toBe('OpenAI BYOK ok');
          expect(harness.providerName).toBe('openai');
          expect(harness.modelName).toBe('gpt-6-luna');
        },
      );

      await RequestContext.run(
        {
          traceId: 'http-anthropic',
          source: 'http',
          byokCredentials: {
            provider: 'anthropic',
            apiKey: 'sk-ant-user-key-1234567890',
            model: 'claude-sonnet-5-6',
          },
        },
        async () => {
          const res = await harness.generateStructured({
            purpose: 'ranking',
            systemPrompt: 'Sys',
            userPrompt: 'User',
            schema: testSchema,
            responseSchema: {
              type: 'OBJECT',
              properties: { score: { type: 'NUMBER' }, explanation: { type: 'STRING' } },
              required: ['score', 'explanation'],
            },
          });
          expect(res.explanation).toBe('Anthropic BYOK ok');
        },
      );

      expect(captured[0].url).toBe('https://api.openai.com/v1/responses');
      expect(captured[0].headers['Authorization']).toBe('Bearer sk-user-openai-key-1234567890');
      expect(captured[0].body.text.format.type).toBe('json_schema');
      expect(captured[1].url).toBe('https://api.anthropic.com/v1/messages');
      expect(captured[1].headers['x-api-key']).toBe('sk-ant-user-key-1234567890');
      // Single-key task-tier routing routes lightweight 'ranking' from sonnet to haiku
      expect(captured[1].body.model).toBe('claude-haiku-5-5');
      expect(captured[1].body.output_config.format.type).toBe('json_schema');
      expect(captured[1].body.system[0].cache_control).toEqual({ type: 'ephemeral' });
    });

    it('uses service_tier flex for unattended OpenAI worker ranking and skips ranking mutation on non-ranking purposes', async () => {
      const capturedBodies: any[] = [];
      global.fetch = jest.fn().mockImplementation(async (_url: string, init: RequestInit) => {
        capturedBodies.push(JSON.parse(init.body as string));
        return {
          ok: true,
          json: async () => ({
            output_text: JSON.stringify({ ok: true }),
          }),
        };
      });

      await RequestContext.run(
        {
          traceId: 'worker-flex',
          source: 'worker',
          byokCredentials: {
            provider: 'openai',
            apiKey: 'sk-worker-key-1234567890',
            model: 'gpt-6-luna',
          },
        },
        async () => {
          const out = await harness.generateStructured({
            purpose: 'cv',
            systemPrompt: 'Extract',
            userPrompt: 'CV text',
            schema: z.record(z.unknown()),
          });
          expect(out).not.toHaveProperty('verdict');
          expect(out).not.toHaveProperty('matchedSkills');
        },
      );

      global.fetch = jest.fn().mockImplementation(async (_url: string, init: RequestInit) => {
        capturedBodies.push(JSON.parse(init.body as string));
        return {
          ok: true,
          json: async () => ({
            output_text: JSON.stringify({ score: 0.77, explanation: 'Good match' }),
          }),
        };
      });

      await RequestContext.run(
        {
          traceId: 'worker-flex-rank',
          source: 'worker',
          byokCredentials: {
            provider: 'openai',
            apiKey: 'sk-worker-key-1234567890',
            model: 'gpt-6-luna',
          },
        },
        async () => {
          await harness.generateStructured({
            purpose: 'ranking',
            systemPrompt: 'Rank',
            userPrompt: 'Job',
            schema: testSchema,
          });
        },
      );

      expect(capturedBodies[0].service_tier).toBeUndefined();
      expect(capturedBodies[1].service_tier).toBe('flex');
    });

    it('throws ByokKeyInvalidException (422) when upstream rejects BYOK key with 401', async () => {
      global.fetch = jest.fn().mockResolvedValue({
        ok: false,
        status: 401,
        text: async () => 'Invalid API key sk-user-bad-key-1234567890',
      });

      await RequestContext.run(
        {
          traceId: 'http-bad-key',
          source: 'http',
          byokCredentials: {
            provider: 'openai',
            apiKey: 'sk-user-bad-key-1234567890',
          },
        },
        async () => {
          await expect(
            harness.generateStructured({
              systemPrompt: 'Sys',
              userPrompt: 'User',
              schema: testSchema,
            }),
          ).rejects.toBeInstanceOf(ByokKeyInvalidException);
        },
      );
    });

    it('enforces outreach 50/day cap via BackgroundQuotaService in worker context', async () => {
      const mockQuota = {
        tryConsumeOutreachCall: jest.fn().mockResolvedValue(false),
      } as unknown as BackgroundQuotaService;

      const harnessWithQuota = new CustomLlmHarness(
        { get: jest.fn((key: string) => mockConfig[key]) } as unknown as ConfigService<any, true>,
        undefined,
        mockQuota,
      );
      global.fetch = jest.fn();

      await RequestContext.run(
        {
          traceId: 'outreach-worker-1',
          source: 'worker',
          userId: 'user-1',
          backgroundDomain: 'outreach',
        },
        async () => {
          await expect(
            harnessWithQuota.generateStructured({
              systemPrompt: 'Sys',
              userPrompt: 'User',
              schema: testSchema,
            }),
          ).rejects.toBeInstanceOf(LlmQuotaExceededError);
        },
      );

      expect(mockQuota.tryConsumeOutreachCall).toHaveBeenCalledWith('user-1');
      expect(global.fetch).not.toHaveBeenCalled();
    });

    it('blocks private/loopback BYOK ollama baseUrl (including server default or omitted) when APP_EDITION is pro', async () => {
      mockConfig.APP_EDITION = 'pro';
      global.fetch = jest.fn();

      for (const baseUrl of ['http://127.0.0.1:3000', 'http://127.0.0.1:11434', undefined]) {
        await RequestContext.run(
          {
            traceId: `byok-pro-ssrf-${baseUrl ?? 'default'}`,
            source: 'http',
            userId: 'user-1',
            byokCredentials: {
              provider: 'ollama',
              apiKey: '',
              ...(baseUrl ? { baseUrl } : {}),
            },
          },
          async () => {
            await expect(
              harness.generateStructured({
                systemPrompt: 'Sys',
                userPrompt: 'User',
                schema: testSchema,
              }),
            ).rejects.toThrow(/blocked|private-network|internal-host/i);
          },
        );
      }

      expect(global.fetch).not.toHaveBeenCalled();
    });
  });
});
