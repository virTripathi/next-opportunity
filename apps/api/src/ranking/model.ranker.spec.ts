import { Test, TestingModule } from '@nestjs/testing';
import { ConfigService } from '@nestjs/config';
import { ModelRanker } from './model.ranker';
import { BaselineRanker } from './baseline.ranker';
import { DeterministicScorerService } from './funnel/deterministic-scorer.service';
import { LlmQuotaExceededError } from './harness/llm-quota-exceeded.error';
import { LlmHarness } from './harness/llm-harness.interface';
import { NormalizedJob, SearchPreferences } from '@runglane/shared-types';

describe('ModelRanker', () => {
  let modelRanker: ModelRanker;
  let mockHarness: jest.Mocked<LlmHarness>;
  let mockBaselineRanker: jest.Mocked<BaselineRanker>;
  let mockConfig: Record<string, unknown>;

  const mockJob: NormalizedJob = {
    sourceId: 'arbeitnow',
    sourceJobId: '101',
    canonicalUrl: 'https://example.com/job/101',
    company: 'NextGen Tech',
    title: 'Senior Backend Engineer',
    description: 'Looking for TypeScript, Node.js, and NestJS experience.',
    location: 'Remote',
    workMode: 'remote',
    employmentType: 'full_time',
    seniority: 'senior',
    postedAt: new Date(),
  };

  const mockPreferences: SearchPreferences<Date> = {
    id: 'pref-1',
    name: 'default',
    targetTitles: ['Backend Engineer'],
    skills: ['TypeScript', 'Node.js', 'NestJS'],
    locations: ['Remote'],
    workModes: ['remote'],
    seniority: ['senior'],
    excludedCompanies: [],
    excludedKeywords: [],
    createdAt: new Date(),
    updatedAt: new Date(),
  };

  beforeEach(async () => {
    mockConfig = {
      RANKING_FALLBACK_TO_BASELINE: false,
    };

    mockHarness = {
      providerName: 'gemini',
      modelName: 'gemini-2.0-flash',
      generateStructured: jest.fn(),
    } as unknown as jest.Mocked<LlmHarness>;

    mockBaselineRanker = {
      rank: jest.fn().mockResolvedValue({
        score: 0.65,
        explanation: 'Baseline score',
        matchedSkills: ['typescript'],
        missingSkills: [],
        rankingVersion: 'baseline-1.0',
      }),
    } as unknown as jest.Mocked<BaselineRanker>;

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        ModelRanker,
        DeterministicScorerService,
        { provide: LlmHarness, useValue: mockHarness },
        { provide: BaselineRanker, useValue: mockBaselineRanker },
        {
          provide: ConfigService,
          useValue: {
            get: jest.fn((key: string) => mockConfig[key]),
          },
        },
      ],
    }).compile();

    modelRanker = module.get<ModelRanker>(ModelRanker);
  });

  it('blends deterministic and LLM scores without a one-way Math.min ceiling', async () => {
    mockHarness.generateStructured.mockResolvedValueOnce({
      score: 0.92,
      verdict: 'PRIORITIZE',
      explanation: 'Exceptional match with candidate backend skills.',
      matchedSkills: ['TypeScript', 'Node.js', 'NestJS'],
      missingSkills: [],
    });

    const result = await modelRanker.rank(mockJob, mockPreferences);

    // Without candidate experience years, experience & compensation are excluded (renormalized det = 1.0).
    // Blended: 0.35 * 1.0 + 0.65 * 0.92 = 0.948
    expect(result.score).toBeGreaterThan(0.92);
    expect(result.score).toBeCloseTo(0.948, 3);
    expect(result.explanation).toBe('Exceptional match with candidate backend skills.');
    expect(result.matchedSkills).toEqual(['TypeScript', 'Node.js', 'NestJS']);
    expect(result.rankingVersion).toBe('gemini-gemini-2.0-flash');
  });

  it('should clamp scores that exceed boundaries [0.0, 1.0]', async () => {
    mockHarness.generateStructured.mockResolvedValueOnce({
      score: 1.5,
      explanation: 'Exceeded range score',
      matchedSkills: [],
      missingSkills: [],
    });

    const result = await modelRanker.rank(mockJob, mockPreferences, { totalExperienceYears: 5 });
    expect(result.score).toBe(1.0);
  });

  it('should gracefully fall back to BaselineRanker when model call fails and fallback is enabled', async () => {
    mockConfig.RANKING_FALLBACK_TO_BASELINE = true;
    mockHarness.generateStructured.mockRejectedValueOnce(
      new Error('Gemini API 429: Resource Exhausted'),
    );

    const result = await modelRanker.rank(mockJob, mockPreferences);

    expect(mockBaselineRanker.rank).toHaveBeenCalledWith(mockJob, mockPreferences, undefined);
    expect(result.score).toBe(0.65);
    expect(result.explanation).toContain('[Fallback: Gemini API 429: Resource Exhausted]');
    expect(result.rankingVersion).toBe('baseline-1.0-fallback');
  });

  it('should rethrow error when model call fails and fallback is disabled', async () => {
    mockConfig.RANKING_FALLBACK_TO_BASELINE = false;

    mockHarness.generateStructured.mockRejectedValueOnce(new Error('Connection refused to Ollama'));

    await expect(modelRanker.rank(mockJob, mockPreferences)).rejects.toThrow(
      'Connection refused to Ollama',
    );
    expect(mockBaselineRanker.rank).not.toHaveBeenCalled();
  });

  it('should rethrow LlmQuotaExceededError without falling back to BaselineRanker even if fallback is enabled', async () => {
    mockConfig.RANKING_FALLBACK_TO_BASELINE = true;

    const quotaErr = new LlmQuotaExceededError(
      'Daily limit exceeded',
      'gemini',
      'gemini-2.0-flash',
      new Date(Date.now() + 50000),
      50000,
    );
    mockHarness.generateStructured.mockRejectedValueOnce(quotaErr);

    await expect(modelRanker.rank(mockJob, mockPreferences)).rejects.toThrow(LlmQuotaExceededError);
    expect(mockBaselineRanker.rank).not.toHaveBeenCalled();
  });

  it('caps calibrated score when LLM returns SKIP verdict with a low mismatch score', async () => {
    const mismatchJob: NormalizedJob = {
      ...mockJob,
      title: 'IT-Berater DATEV',
      description: 'Tax firm consulting in Berlin.',
      seniority: null,
    };
    const emptyPrefs: SearchPreferences<Date> = {
      ...mockPreferences,
      targetTitles: [],
      skills: [],
      workModes: [],
      seniority: [],
    };
    mockHarness.generateStructured.mockResolvedValueOnce({
      score: 0.12,
      verdict: 'SKIP',
      explanation: 'Complete role and skill mismatch.',
      matchedSkills: [],
      missingSkills: ['DATEV'],
    });

    const result = await modelRanker.rank(mismatchJob, emptyPrefs);

    expect(result.verdict).toBe('SKIP');
    expect(result.score).toBeLessThanOrEqual(0.35);
  });

  it('strips LLM-hallucinated skills not in JD, removes CV skills from missingSkills, and respects lower LLM feasibility scores', async () => {
    const aisiJob: NormalizedJob = {
      ...mockJob,
      company: 'Aisi',
      title: 'Software Engineer - Science of Evaluation',
      description:
        'Build maintainable Python systems and sandboxes on AWS, Kubernetes, Docker, and Linux. Hybrid working in London. BPSS security clearance required.',
      location: 'London',
      workMode: 'hybrid',
      seniority: null,
    };
    const polyglotPrefs: SearchPreferences<Date> = {
      ...mockPreferences,
      targetTitles: ['Software Engineer'],
      skills: ['TypeScript', 'Node.js', 'PHP', 'Laravel', 'CakePHP', 'AWS', 'Docker', 'Linux'],
      workModes: ['remote'],
      seniority: ['senior'],
    };

    mockHarness.generateStructured.mockResolvedValueOnce({
      score: 0.42,
      verdict: 'SKIP',
      explanation: 'Strong AWS/Docker overlap, but misses Python/Kubernetes and UK clearance.',
      matchedSkills: ['TypeScript', 'Node.js', 'AWS', 'Docker'],
      missingSkills: ['Python', 'PyTorch', 'LangChain', 'Kubernetes', 'typescript', 'cakephp'],
    });

    const result = await modelRanker.rank(aisiJob, polyglotPrefs, {
      totalExperienceYears: 6,
      openToRelocation: false,
      needsVisaSponsorship: true,
    });

    expect(result.score).toBeLessThanOrEqual(0.42);
    expect(result.verdict).toBe('SKIP');
    expect(result.matchedSkills).toEqual(expect.arrayContaining(['AWS', 'Docker', 'Linux']));
    expect(result.matchedSkills).not.toContain('TypeScript');
    expect(result.missingSkills).toEqual(expect.arrayContaining(['Python', 'Kubernetes']));
    expect(result.missingSkills).not.toContain('PyTorch');
    expect(result.missingSkills).not.toContain('LangChain');
    expect(result.missingSkills).not.toContain('cakephp');
    expect(result.missingSkills).not.toContain('typescript');
    expect(result.reportData).toBeNull();
  });

  it('includes structured reportData when finalScore >= 0.60 and omits it below 0.60', async () => {
    const sampleReport = {
      headline: 'Strong backend overlap with remote flexibility.',
      blockers: [],
      roleOverview: {
        summary: 'Backend platform team.',
        location: 'Remote',
        workArrangement: 'Remote',
        compensation: null,
      },
      dimensions: [{ name: 'Skills Fit', score: 8.5, summary: 'Matches TypeScript and Node.js.' }],
      strongestMatches: ['Built TypeScript services'],
      gapsAndRisks: [],
      compensationTakeaway: null,
      talkingPoints: ['Highlight distributed backend work'],
      nextSteps: ['Submit CV directly'],
    };

    mockHarness.generateStructured.mockResolvedValueOnce({
      score: 0.9,
      verdict: 'PRIORITIZE',
      explanation: 'Strong fit.',
      matchedSkills: ['TypeScript'],
      missingSkills: [],
      reportData: sampleReport,
    });

    const highResult = await modelRanker.rank(mockJob, mockPreferences);
    expect(highResult.reportData).toEqual(sampleReport);

    mockHarness.generateStructured.mockResolvedValueOnce({
      score: 0.45,
      verdict: 'SKIP',
      explanation: 'Low fit.',
      matchedSkills: [],
      missingSkills: [],
      reportData: sampleReport,
    });

    const lowResult = await modelRanker.rank(mockJob, mockPreferences);
    expect(lowResult.reportData).toBeNull();
  });

  it('passes responseSchema, cacheableContext, and skips reportData schema during background worker runs', async () => {
    const { RequestContext } = await import('../common/context/request-context');
    mockHarness.generateStructured.mockResolvedValueOnce({
      score: 0.88,
      verdict: 'PRIORITIZE',
      explanation: 'Strong match.',
      matchedSkills: ['TypeScript'],
      missingSkills: [],
    });

    await RequestContext.run({ traceId: 'worker-1', source: 'worker' }, () =>
      modelRanker.rank(mockJob, mockPreferences, { name: 'Ada', cvText: 'TypeScript engineer' }),
    );

    const call = mockHarness.generateStructured.mock.calls[0][0];
    expect(call.schemaName).toBe('job_ranking_core');
    expect(call.responseSchema).toBeDefined();
    expect((call.responseSchema as any).properties.reportData).toBeUndefined();
    expect(call.cacheableContext).toContain('Ada');
    expect(call.userPrompt).not.toContain('candidateProfile');
  });
});
