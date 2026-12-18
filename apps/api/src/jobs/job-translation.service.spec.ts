import {
  BadRequestException,
  ForbiddenException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { JobTranslationService, hashJobDescription } from './job-translation.service';

describe('JobTranslationService', () => {
  let prisma: any;
  let llmHarness: any;
  let configService: any;
  let service: JobTranslationService;

  beforeEach(() => {
    prisma = {
      job: { findUnique: jest.fn() },
      jobTranslation: { findUnique: jest.fn(), upsert: jest.fn() },
    };
    llmHarness = {
      providerName: 'gemini',
      modelName: 'gemini-2.0-flash',
      generateStructured: jest.fn(),
    };
    configService = {
      get: jest.fn((key: string) => (key === 'RANKING_PROVIDER' ? 'gemini' : undefined)),
    };
    service = new JobTranslationService(prisma, llmHarness, configService);
  });

  it('translates German description via LlmHarness and caches in PostgreSQL', async () => {
    const desc = 'Entwicklung von Treibern und Testsystemen mit NI LabVIEW.';
    prisma.job.findUnique.mockResolvedValue({
      id: 'job-1',
      title: 'Software Engineer',
      company: 'jember GmbH',
      description: desc,
      ownerUserId: 'user-1',
    });
    prisma.jobTranslation.findUnique.mockResolvedValue(null);
    llmHarness.generateStructured.mockResolvedValue({
      detectedLanguage: 'de',
      translatedDescription: 'Development of drivers and test systems using NI LabVIEW.',
    });
    prisma.jobTranslation.upsert.mockResolvedValue({
      jobId: 'job-1',
      targetLang: 'en',
      detectedLang: 'de',
      translatedText: 'Development of drivers and test systems using NI LabVIEW.',
      provider: 'gemini',
      model: 'gemini-2.0-flash',
    });

    const result = await service.translateDescription('job-1', 'user-1', 'en');

    expect(result.cached).toBe(false);
    expect(result.detectedLanguage).toBe('de');
    expect(result.translatedDescription).toContain('NI LabVIEW');
    expect(llmHarness.generateStructured).toHaveBeenCalledTimes(1);
    expect(prisma.jobTranslation.upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { jobId_targetLang: { jobId: 'job-1', targetLang: 'en' } },
      }),
    );
  });

  it('returns cached translation with zero LLM calls when sourceHash matches', async () => {
    const desc = 'Entwicklung von Treibern';
    prisma.job.findUnique.mockResolvedValue({
      id: 'job-1',
      title: 'Engineer',
      company: 'jember GmbH',
      description: desc,
      ownerUserId: null,
    });
    prisma.jobTranslation.findUnique.mockResolvedValue({
      jobId: 'job-1',
      targetLang: 'en',
      sourceHash: hashJobDescription(desc),
      detectedLang: 'de',
      translatedText: 'Driver development',
      provider: 'ollama',
      model: 'llama3.2',
    });

    const result = await service.translateDescription('job-1', 'user-1', 'en');

    expect(result.cached).toBe(true);
    expect(result.translatedDescription).toBe('Driver development');
    expect(result.provider).toBe('ollama');
    expect(llmHarness.generateStructured).not.toHaveBeenCalled();
  });

  it('re-translates when job description changes and sourceHash mismatches', async () => {
    prisma.job.findUnique.mockResolvedValue({
      id: 'job-1',
      title: 'Engineer',
      company: 'jember GmbH',
      description: 'Updated German description',
      ownerUserId: 'user-1',
    });
    prisma.jobTranslation.findUnique.mockResolvedValue({
      jobId: 'job-1',
      targetLang: 'en',
      sourceHash: hashJobDescription('Old German description'),
      detectedLang: 'de',
      translatedText: 'Old English text',
      provider: 'gemini',
      model: 'gemini-2.0-flash',
    });
    llmHarness.generateStructured.mockResolvedValue({
      detectedLanguage: 'de',
      translatedDescription: 'Updated English text',
    });
    prisma.jobTranslation.upsert.mockResolvedValue({
      jobId: 'job-1',
      targetLang: 'en',
      detectedLang: 'de',
      translatedText: 'Updated English text',
      provider: 'gemini',
      model: 'gemini-2.0-flash',
    });

    const result = await service.translateDescription('job-1', 'user-1', 'en');

    expect(result.cached).toBe(false);
    expect(result.translatedDescription).toBe('Updated English text');
    expect(llmHarness.generateStructured).toHaveBeenCalledTimes(1);
  });

  it('rejects translation when RANKING_PROVIDER is baseline', async () => {
    configService.get.mockReturnValue('baseline');
    prisma.job.findUnique.mockResolvedValue({
      id: 'job-1',
      title: 'Engineer',
      company: 'jember GmbH',
      description: 'Text',
      ownerUserId: 'user-1',
    });
    prisma.jobTranslation.findUnique.mockResolvedValue(null);

    await expect(service.translateDescription('job-1', 'user-1', 'en')).rejects.toThrow(
      ServiceUnavailableException,
    );
  });

  it('rejects missing descriptions and unowned private jobs', async () => {
    prisma.job.findUnique.mockResolvedValueOnce({
      id: 'job-empty',
      description: '   ',
      ownerUserId: 'user-1',
    });
    await expect(service.translateDescription('job-empty', 'user-1')).rejects.toThrow(
      BadRequestException,
    );

    prisma.job.findUnique.mockResolvedValueOnce({
      id: 'job-private',
      description: 'Secret',
      ownerUserId: 'other-user',
    });
    await expect(service.translateDescription('job-private', 'user-1')).rejects.toThrow(
      ForbiddenException,
    );
  });
});
