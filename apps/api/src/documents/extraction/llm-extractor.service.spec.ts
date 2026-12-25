import { Test, TestingModule } from '@nestjs/testing';
import { LlmExtractorService } from './llm-extractor.service';
import { LlmHarness } from '../../ranking/harness/llm-harness.interface';
import { RawExtractedData } from '@runglane/shared-types';

describe('LlmExtractorService', () => {
  let service: LlmExtractorService;
  let mockHarness: jest.Mocked<LlmHarness>;

  const mockExtractedData: RawExtractedData = {
    headline: 'Staff Backend Engineer | Cloud Systems',
    bioSummary: 'Staff engineer with 8 years building scalable services.',
    skills: [
      {
        name: 'TypeScript',
        category: 'language',
        years: 6,
        contextSnippet: 'Used TypeScript for all production services.',
      },
      {
        name: 'PostgreSQL',
        category: 'database',
        years: 5,
      },
    ],
    targetTitles: ['Staff Backend Engineer', 'Principal Architect'],
    inferredSeniority: ['lead', 'senior'],
    inferredWorkModes: ['remote'],
    experiences: [
      {
        title: 'Staff Backend Engineer',
        company: 'CloudScale',
        startDate: '2022-01',
        endDate: null,
        isCurrent: true,
        skills: ['TypeScript', 'PostgreSQL'],
        summary: 'Led backend architecture.',
      },
    ],
  };

  it.each(['Fluent', 'fluent', ' FLUENT '])('normalizes language level %s', async (proficiency) => {
    mockHarness.generateStructured.mockResolvedValueOnce({
      ...mockExtractedData,
      languages: [{ language: 'English', proficiency }],
    });
    expect((await service.extract('English')).languages?.[0].proficiency).toBe('fluent');
  });
  it('rejects unsupported proficiency levels', async () => {
    mockHarness.generateStructured.mockResolvedValueOnce({
      ...mockExtractedData,
      languages: [{ language: 'English', proficiency: 'unknown' }],
    });
    await expect(service.extract('English')).rejects.toThrow(/proficiency/);
  });

  beforeEach(async () => {
    mockHarness = {
      providerName: 'gemini',
      modelName: 'gemini-2.0-flash',
      generateStructured: jest.fn().mockResolvedValue(mockExtractedData),
    } as unknown as jest.Mocked<LlmHarness>;

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        LlmExtractorService,
        {
          provide: LlmHarness,
          useValue: mockHarness,
        },
      ],
    }).compile();

    service = module.get<LlmExtractorService>(LlmExtractorService);
  });

  it('should call harness.generateStructured with correct prompts and schema', async () => {
    const text = 'Experienced software engineer resume...';
    const result = await service.extract(text);

    expect(mockHarness.generateStructured).toHaveBeenCalledTimes(1);
    const callArgs = mockHarness.generateStructured.mock.calls[0][0];

    expect(callArgs.systemPrompt).toContain('expert technical recruiter');
    expect(callArgs.userPrompt).toContain(text);
    expect(callArgs.temperature).toBe(0.1);
    expect(callArgs.responseSchema).toBeDefined();

    expect(result).toEqual(mockExtractedData);
    expect(service.modelName).toBe('gemini-gemini-2.0-flash');
  });

  it('should include heuristic seeds in user prompt when provided', async () => {
    const seed: RawExtractedData = {
      skills: [{ name: 'Go', category: 'language', years: 4 }],
      targetTitles: ['Staff Engineer'],
      inferredSeniority: ['lead'],
      inferredWorkModes: ['remote'],
      experiences: [],
    };

    await service.extract('Resume content', seed);

    const callArgs = mockHarness.generateStructured.mock.calls[0][0];
    expect(callArgs.userPrompt).toContain('Detected keyword signals: Go');
  });

  it('should propagate errors if harness fails', async () => {
    mockHarness.generateStructured.mockRejectedValueOnce(new Error('Gemini quota exceeded'));

    await expect(service.extract('Resume text')).rejects.toThrow('Gemini quota exceeded');
  });
});
