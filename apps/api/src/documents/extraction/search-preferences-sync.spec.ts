import { HardFilterService } from '../../ranking/funnel/hard-filter.service';
import { LocalCoarseMatcher } from '../../ranking/funnel/local-coarse-matcher.service';
import { NormalizedJob } from '../../common/types';
import { StoredPreferences } from '../../preferences/preferences.repository';
import { ConfigService } from '@nestjs/config';

describe('Search Preferences Synchronization & Funnel Integration (NO-904)', () => {
  let hardFilter: HardFilterService;
  let coarseMatcher: LocalCoarseMatcher;

  beforeEach(() => {
    const mockConfig = {
      RANKING_WEIGHT_SKILLS: 0.45,
      RANKING_WEIGHT_TITLE: 0.25,
      RANKING_WEIGHT_SENIORITY: 0.15,
      RANKING_WEIGHT_WORK_MODE: 0.15,
      RANKING_COARSE_THRESHOLD: 0.4,
      RANKING_MAX_LLM_CANDIDATES: 10,
    };

    const configService = {
      get: jest.fn((key: string) => mockConfig[key as keyof typeof mockConfig]),
    } as unknown as ConfigService<any, true>;

    hardFilter = new HardFilterService();
    coarseMatcher = new LocalCoarseMatcher(configService);
  });

  it('should immediately feed approved extracted skills into Stage 2 Coarse Matcher', () => {
    // 1. Candidate's preferences BEFORE document intelligence extraction (empty/generic)
    const initialPreferences: StoredPreferences = {
      id: 'pref-1',
      userId: 'cand-1',
      name: 'default',
      targetTitles: [],
      skills: [],
      locations: [],
      workModes: ['remote'],
      seniority: ['senior'],
      excludedCompanies: [],
      excludedKeywords: [],
      createdAt: new Date(),
      updatedAt: new Date(),
    };

    const targetJob: NormalizedJob = {
      sourceId: 'remotive',
      sourceJobId: 'ext-101',
      title: 'Staff Backend Engineer',
      company: 'HighGrowth Tech',
      location: 'Remote',
      workMode: 'remote',
      employmentType: 'full_time',
      seniority: 'senior',
      canonicalUrl: 'https://example.com/jobs/101',
      description:
        'Looking for a Staff Backend Engineer proficient in TypeScript, NestJS, and Kafka event streaming.',
      postedAt: new Date(),
    };

    const unrelatedJob: NormalizedJob = {
      sourceId: 'arbeitnow',
      sourceJobId: 'ext-102',
      title: 'Junior WordPress Developer',
      company: 'Web Agency',
      location: 'Berlin',
      workMode: 'remote',
      employmentType: 'full_time',
      seniority: 'entry',
      canonicalUrl: 'https://example.com/jobs/102',
      description: 'Maintaining legacy WordPress and PHP websites.',
      postedAt: new Date(),
    };

    // Before syncing extracted skills:
    const scoreBefore = coarseMatcher.score(targetJob, initialPreferences);
    expect(scoreBefore.matchedSkills).toHaveLength(0);

    // 2. Candidate extracts CV and approves:
    // skills: ['TypeScript', 'NestJS', 'Kafka', 'Kubernetes'], targetTitles: ['Staff Backend Engineer']
    const approvedExtractedSkills = ['TypeScript', 'NestJS', 'Kafka', 'Kubernetes'];
    const approvedTargetTitles = ['Staff Backend Engineer'];

    // 3. Search preferences synchronized:
    const synchronizedPreferences: StoredPreferences = {
      ...initialPreferences,
      skills: [...initialPreferences.skills, ...approvedExtractedSkills],
      targetTitles: [...initialPreferences.targetTitles, ...approvedTargetTitles],
      updatedAt: new Date(),
    };

    // 4. Evaluate Stage 2 Coarse Matcher with synchronized preferences:
    const scoreAfter = coarseMatcher.score(targetJob, synchronizedPreferences);

    // The target job should now match TypeScript, NestJS, and Kafka!
    expect(scoreAfter.matchedSkills).toContain('typescript');
    expect(scoreAfter.matchedSkills).toContain('nestjs');
    expect(scoreAfter.matchedSkills).toContain('kafka');
    expect(scoreAfter.titleOverlapScore).toBeGreaterThan(0.8);
    expect(scoreAfter.coarseScore).toBeGreaterThan(0.6);
    expect(scoreAfter.isEligibleForLlm).toBe(true);

    // Unrelated job gets rejected/low score
    const unrelatedScore = coarseMatcher.score(unrelatedJob, synchronizedPreferences);
    expect(unrelatedScore.matchedSkills).toHaveLength(0);
    expect(unrelatedScore.isEligibleForLlm).toBe(false);
  });

  it('should immediately enforce approved work mode and exclusions in Stage 1 Hard Filter', () => {
    // Synchronized preferences with strict remote work mode and excluded company
    const synchronizedPreferences: StoredPreferences = {
      id: 'pref-2',
      userId: 'cand-2',
      name: 'default',
      targetTitles: ['Backend Engineer'],
      skills: ['TypeScript'],
      locations: [],
      workModes: ['remote'],
      seniority: ['senior'],
      excludedCompanies: ['BadCompany'],
      excludedKeywords: ['crypto'],
      createdAt: new Date(),
      updatedAt: new Date(),
    };

    const remoteJob: NormalizedJob = {
      sourceId: 'remotive',
      sourceJobId: 'rem-1',
      title: 'Senior Backend Engineer',
      company: 'GoodCorp',
      location: 'Remote',
      workMode: 'remote',
      employmentType: 'full_time',
      seniority: 'senior',
      canonicalUrl: 'https://example.com/1',
      description: 'TypeScript backend position.',
      postedAt: new Date(),
    };

    const onsiteJob: NormalizedJob = {
      ...remoteJob,
      workMode: 'onsite',
    };

    const excludedCompanyJob: NormalizedJob = {
      ...remoteJob,
      company: 'BadCompany Ltd',
    };

    const excludedKeywordJob: NormalizedJob = {
      ...remoteJob,
      description: 'Building high yield crypto trading engines.',
    };

    // Stage 1 Evaluations:
    expect(hardFilter.evaluate(remoteJob, synchronizedPreferences).passed).toBe(true);

    const onsiteResult = hardFilter.evaluate(onsiteJob, synchronizedPreferences);
    expect(onsiteResult.passed).toBe(false);
    expect(onsiteResult.reason).toContain('Strict remote preference vetoes onsite position');

    const companyResult = hardFilter.evaluate(excludedCompanyJob, synchronizedPreferences);
    expect(companyResult.passed).toBe(false);
    expect(companyResult.reason).toContain('in excluded companies list');

    const keywordResult = hardFilter.evaluate(excludedKeywordJob, synchronizedPreferences);
    expect(keywordResult.passed).toBe(false);
    expect(keywordResult.reason).toContain('excluded keyword: "crypto"');
  });
});
