import { Test, TestingModule } from '@nestjs/testing';
import { ConfigService } from '@nestjs/config';
import { DocumentIntelligenceService } from './document-intelligence.service';
import { HeuristicExtractorService } from './heuristic-extractor.service';
import { LlmExtractorService } from './llm-extractor.service';
import { ReconciliationService } from './reconciliation.service';
import { LlmQuotaExceededError } from '../../ranking/harness/llm-quota-exceeded.error';
import { RawExtractedData } from '@nextop/shared-types';

describe('DocumentIntelligenceService', () => {
  let service: DocumentIntelligenceService;
  let mockHeuristic: jest.Mocked<HeuristicExtractorService>;
  let mockLlm: jest.Mocked<LlmExtractorService>;
  let mockConfig: Record<string, unknown>;

  const heuristicData: RawExtractedData = {
    headline: 'Senior Backend Engineer',
    bioSummary: 'Heuristic summary.',
    skills: [{ name: 'TypeScript', category: 'language', years: 5 }],
    targetTitles: ['Senior Backend Engineer'],
    inferredSeniority: ['senior'],
    inferredWorkModes: ['remote'],
    experiences: [],
  };

  const llmData: RawExtractedData = {
    headline: 'Staff Backend Engineer | Distributed Systems',
    bioSummary: 'LLM rich summary.',
    skills: [
      { name: 'TypeScript', category: 'language', years: 6 },
      { name: 'Go', category: 'language', years: 4 },
    ],
    targetTitles: ['Staff Backend Engineer', 'Principal Architect'],
    inferredSeniority: ['lead', 'senior'],
    inferredWorkModes: ['remote'],
    experiences: [],
  };

  beforeEach(async () => {
    mockConfig = {
      RANKING_PROVIDER: 'gemini',
    };

    mockHeuristic = {
      extract: jest.fn().mockReturnValue(heuristicData),
    } as unknown as jest.Mocked<HeuristicExtractorService>;

    mockLlm = {
      extract: jest.fn().mockResolvedValue(llmData),
      modelName: 'gemini-gemini-2.0-flash',
    } as unknown as jest.Mocked<LlmExtractorService>;

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        DocumentIntelligenceService,
        ReconciliationService,
        { provide: HeuristicExtractorService, useValue: mockHeuristic },
        { provide: LlmExtractorService, useValue: mockLlm },
        {
          provide: ConfigService,
          useValue: {
            get: jest.fn((key: string) => mockConfig[key]),
          },
        },
      ],
    }).compile();

    service = module.get<DocumentIntelligenceService>(DocumentIntelligenceService);
  });

  it('should use Tier 2 LLM extractor when provider is gemini and succeeds', async () => {
    const result = await service.extract('CV text...');

    expect(mockHeuristic.extract).toHaveBeenCalledWith('CV text...');
    expect(mockLlm.extract).toHaveBeenCalledWith('CV text...', heuristicData, expect.any(Function));
    expect(result.modelUsed).toBe('gemini-gemini-2.0-flash');
    expect(result.data.skills.map((s) => s.name)).toEqual(['TypeScript', 'Go']);
    expect(result.data.headline).toBe('Staff Backend Engineer | Distributed Systems');
  });

  it('reports OpenAI when it extracted the CV and propagates a failed sponsored operation', async () => {
    mockConfig.OPENAI_FALLBACK_ENABLED = true;
    mockLlm.extract.mockImplementationOnce(async (_text, _seed, report) => {
      report?.('openai', 'gpt-6-luna');
      return llmData;
    });
    expect((await service.extract('CV')).modelUsed).toBe('openai-gpt-6-luna');
    mockLlm.extract.mockRejectedValueOnce(new Error('Both providers unavailable'));
    await expect(service.extract('CV')).rejects.toThrow('Both providers unavailable');
  });

  it('should gracefully fall back to Tier 1 heuristic when LLM extraction fails', async () => {
    mockLlm.extract.mockRejectedValueOnce(new Error('Network offline or rate limited'));

    const result = await service.extract('CV text...');

    expect(mockHeuristic.extract).toHaveBeenCalledWith('CV text...');
    expect(mockLlm.extract).toHaveBeenCalled();
    expect(result.modelUsed).toBe('heuristic-tier1-fallback');
    expect(result.data.skills.map((s) => s.name)).toEqual(['TypeScript']);
  });

  it('should bypass Tier 2 when provider is baseline', async () => {
    mockConfig.RANKING_PROVIDER = 'baseline';

    const result = await service.extract('CV text...');

    expect(mockHeuristic.extract).toHaveBeenCalledWith('CV text...');
    expect(mockLlm.extract).not.toHaveBeenCalled();
    expect(result.modelUsed).toBe('heuristic-tier1');
    expect(result.data).toEqual(heuristicData);
  });

  it('should extract and reconcile into a DocumentExtractionResult', async () => {
    const context = {
      profile: { skills: [{ name: 'TypeScript' }] },
      preferences: { skills: ['TypeScript'] },
    };

    const extractionResult = await service.extractAndReconcile('CV text...', context, {
      documentId: 'doc-456',
      documentTitle: 'Senior_Resume.pdf',
    });

    expect(extractionResult.documentId).toBe('doc-456');
    expect(extractionResult.documentTitle).toBe('Senior_Resume.pdf');
    expect(extractionResult.diff.skillsExisting).toContain('TypeScript');
    expect(extractionResult.diff.skillsToAdd.map((s) => s.name)).toContain('Go');
  });

  it('rethrows LlmQuotaExceededError instead of silently falling back to Tier 1 heuristics', async () => {
    mockLlm.extract.mockRejectedValueOnce(
      new LlmQuotaExceededError('Quota exceeded', 'gemini', 'gemini-2.0-flash', new Date(), 60000),
    );

    await expect(service.extract('CV text...')).rejects.toBeInstanceOf(LlmQuotaExceededError);
  });
});
