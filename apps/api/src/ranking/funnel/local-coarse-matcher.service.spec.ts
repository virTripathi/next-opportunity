import { LocalCoarseMatcher } from './local-coarse-matcher.service';
import { ConfigService } from '@nestjs/config';
import { NormalizedJob, SearchPreferences } from '@next-opportunity/shared-types';

describe('LocalCoarseMatcher', () => {
  let matcher: LocalCoarseMatcher;
  let configMock: { get: jest.Mock };

  beforeEach(() => {
    configMock = {
      get: jest.fn((key: string) => {
        switch (key) {
          case 'RANKING_WEIGHT_SKILLS':
            return 0.45;
          case 'RANKING_WEIGHT_TITLE':
            return 0.3;
          case 'RANKING_WEIGHT_SENIORITY':
            return 0.15;
          case 'RANKING_WEIGHT_WORK_MODE':
            return 0.1;
          case 'RANKING_COARSE_THRESHOLD':
            return 0.35;
          case 'RANKING_MAX_LLM_CANDIDATES':
            return 15;
          default:
            return undefined;
        }
      }),
    };

    matcher = new LocalCoarseMatcher(configMock as unknown as ConfigService<any, true>);
  });

  const matchingJob: NormalizedJob = {
    sourceId: 'arbeitnow',
    sourceJobId: 'job-1',
    canonicalUrl: 'https://example.com/job/1',
    company: 'TechCorp',
    title: 'Senior Backend Engineer',
    description: 'We require strong TypeScript, Node.js, and PostgreSQL expertise.',
    location: 'Remote',
    workMode: 'remote',
    employmentType: 'full_time',
    seniority: 'senior',
    postedAt: new Date(),
  };

  const preferences: SearchPreferences<Date> = {
    id: 'pref-1',
    name: 'default',
    targetTitles: ['Senior Backend Engineer'],
    skills: ['typescript', 'node.js', 'postgresql'],
    locations: [],
    workModes: ['remote'],
    seniority: ['senior'],
    excludedCompanies: [],
    excludedKeywords: [],
    createdAt: new Date(),
    updatedAt: new Date(),
  };

  it('should normalize weights properly so sum equals 1.0', () => {
    const sum =
      matcher.weightSkills + matcher.weightTitle + matcher.weightSeniority + matcher.weightWorkMode;
    expect(sum).toBeCloseTo(1.0, 5);
  });

  it('should score high for exact skill and title matches', () => {
    const res = matcher.score(matchingJob, preferences);
    expect(res.coarseScore).toBeGreaterThanOrEqual(0.85);
    expect(res.isEligibleForLlm).toBe(true);
    expect(res.matchedSkills.length).toBe(3);
    expect(res.missingSkills.length).toBe(0);
  });

  it('should score below threshold and set isEligibleForLlm to false for completely irrelevant jobs', () => {
    const irrelevantJob: NormalizedJob = {
      ...matchingJob,
      title: 'Junior Graphic Designer',
      description: 'Must have Figma and Adobe Photoshop skills.',
      seniority: 'entry',
      workMode: 'onsite',
    };

    const res = matcher.score(irrelevantJob, preferences);
    expect(res.coarseScore).toBeLessThan(0.35);
    expect(res.isEligibleForLlm).toBe(false);
    expect(res.matchedSkills.length).toBe(0);
    expect(res.missingSkills).toEqual(['Figma', 'Adobe Photoshop']);
  });

  it('does not inflate coarseScore above threshold when preferences have empty skills and targetTitles', () => {
    const emptyPrefs: SearchPreferences<Date> = {
      ...preferences,
      targetTitles: [],
      skills: [],
      workModes: [],
      seniority: [],
    };
    const unrelatedJob: NormalizedJob = {
      ...matchingJob,
      title: 'IT-Berater DATEV',
      description: 'Steuerkanzleien und Digitalisierung',
      seniority: null,
      workMode: 'remote',
    };

    const res = matcher.score(unrelatedJob, emptyPrefs);
    expect(res.coarseScore).toBeLessThan(0.35);
    expect(res.isEligibleForLlm).toBe(false);
  });
});
