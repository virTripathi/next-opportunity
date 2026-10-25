import { ReconciliationService } from './reconciliation.service';
import { RawExtractedData } from '@next-opportunity/shared-types';

describe('ReconciliationService', () => {
  let service: ReconciliationService;

  beforeEach(() => {
    service = new ReconciliationService();
  });

  const extractedData: RawExtractedData = {
    headline: 'Senior Backend Engineer',
    bioSummary: 'Experienced backend developer.',
    skills: [
      { name: 'TypeScript', category: 'language', years: 5, level: 'expert' },
      { name: 'Go', category: 'language', years: 3, level: 'advanced' },
      { name: 'Kubernetes', category: 'cloud_devops', years: 2, level: 'intermediate' },
    ],
    targetTitles: ['Senior Backend Engineer', 'Cloud Architect'],
    inferredSeniority: ['senior', 'lead'],
    inferredWorkModes: ['remote', 'hybrid'],
    experiences: [],
  };

  it('should calculate additions and existing matches for skills', () => {
    const context = {
      profile: {
        skills: [{ name: 'TypeScript', years: 4, level: 'advanced' }],
        targetTitles: ['Senior Backend Engineer'],
        targetSeniority: ['senior'],
        targetWorkModes: ['remote'],
      },
      preferences: {
        skills: ['TypeScript'],
        targetTitles: ['Senior Backend Engineer'],
        seniority: ['senior'],
        workModes: ['remote'],
      },
    };

    const diff = service.computeDiff(extractedData, context);

    expect(diff.skillsExisting).toContain('TypeScript');
    expect(diff.skillsToAdd.map((s) => s.name)).toEqual(['Go', 'Kubernetes']);

    expect(diff.titlesExisting).toContain('Senior Backend Engineer');
    expect(diff.titlesToAdd).toEqual(['Cloud Architect']);

    expect(diff.suggestedSeniority).toEqual(['lead']);
    expect(diff.suggestedWorkModes).toEqual(['hybrid']);
  });

  it('should handle case-insensitive skill and title comparisons', () => {
    const context = {
      profile: {
        skills: [{ name: 'typescript' }],
        targetTitles: ['senior backend engineer'],
      },
    };

    const diff = service.computeDiff(extractedData, context);

    expect(diff.skillsExisting).toContain('TypeScript');
    expect(diff.skillsToAdd.find((s) => s.name === 'TypeScript')).toBeUndefined();

    expect(diff.titlesExisting).toContain('Senior Backend Engineer');
    expect(diff.titlesToAdd.find((t) => t === 'Senior Backend Engineer')).toBeUndefined();
  });

  it('should assemble a complete DocumentExtractionResult', () => {
    const context = {
      profile: { skills: [] },
      preferences: { skills: [] },
    };

    const diff = service.computeDiff(extractedData, context);
    const result = service.buildResult(extractedData, diff, {
      documentId: 'doc-123',
      documentTitle: 'Resume.pdf',
      modelUsed: 'gemini-2.0-flash',
    });

    expect(result.documentId).toBe('doc-123');
    expect(result.documentTitle).toBe('Resume.pdf');
    expect(result.modelUsed).toBe('gemini-2.0-flash');
    expect(result.extractedAt).toBeDefined();
    expect(result.skills).toHaveLength(3);
    expect(result.diff.skillsToAdd).toHaveLength(3);
  });
});
