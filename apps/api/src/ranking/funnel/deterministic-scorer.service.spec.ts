import { DeterministicScorerService } from './deterministic-scorer.service';
import { NormalizedJob, SearchPreferences } from '@runglane/shared-types';

describe('DeterministicScorerService', () => {
  let scorer: DeterministicScorerService;

  beforeEach(() => {
    scorer = new DeterministicScorerService();
  });

  const baseJob: NormalizedJob = {
    sourceId: 'fixture',
    sourceJobId: '1',
    canonicalUrl: 'https://example.com/job/1',
    company: 'Acme Corp',
    title: 'Senior Backend Engineer',
    description:
      'We are looking for a Senior Backend Engineer with 4 to 6 years of experience in TypeScript and PostgreSQL.',
    location: 'Remote',
    workMode: 'remote',
    employmentType: 'full_time',
    seniority: 'senior',
    postedAt: new Date(),
  };

  const basePreferences: SearchPreferences<Date> = {
    id: 'pref-1',
    name: 'default',
    targetTitles: ['Backend Engineer', 'Senior Backend Engineer'],
    skills: ['TypeScript', 'PostgreSQL', 'Docker'],
    locations: ['Remote'],
    workModes: ['remote'],
    seniority: ['senior'],
    excludedCompanies: [],
    excludedKeywords: [],
    rankingWeights: {
      experience: 0.5, // 50% weight for experience as in user example
      skills: 0.25,
      title: 0.15,
      workMode: 0.1,
      compensation: 0.0,
    },
  };

  it('correctly scores candidate with 3 years when job requires 4 to 6 years (user scenario)', () => {
    const result = scorer.evaluate(baseJob, basePreferences, {
      totalExperienceYears: 3,
    });

    // Required min is 4. Candidate has 3. Ratio is 3 / 4 = 0.75 (contribution 0.50 * 0.75 = 0.375)
    // Skills match: TypeScript and PostgreSQL both requested by JD and both held -> 2/2 = 1.0 (contribution 0.25 * 1.0 = 0.25)
    // Title match: 'Senior Backend Engineer' exact match -> 1.0 (contribution 0.15 * 1.0 = 0.15)
    // WorkMode: 'remote' exact match -> 1.0 (contribution 0.10 * 1.0 = 0.10)
    // Total expected: 0.375 + 0.25 + 0.15 + 0.10 = 0.875
    expect(result.finalScore).toBeCloseTo(0.875, 2);
    expect(result.matchedSkills).toEqual(['TypeScript', 'PostgreSQL']);
    expect(result.missingSkills).toEqual([]);
    expect(result.explanation).toContain('Experience: 75%');
    expect(result.explanation).toContain('[weight: 50%]');
  });

  it('never leaks unrelated candidate CV skills like CakePHP/Laravel into missingSkills for a Python role', () => {
    const pythonJob: NormalizedJob = {
      ...baseJob,
      title: 'Software Engineer - Science of Evaluation',
      description: 'Write maintainable Python software on AWS, Kubernetes, Docker, and Linux.',
      seniority: null,
      workMode: null,
    };
    const polyglotPrefs: SearchPreferences<Date> = {
      ...basePreferences,
      skills: ['TypeScript', 'PHP', 'Laravel', 'CakePHP', 'AWS', 'Docker', 'Linux'],
    };

    const result = scorer.evaluate(pythonJob, polyglotPrefs);

    expect(result.matchedSkills).toEqual(expect.arrayContaining(['AWS', 'Docker', 'Linux']));
    expect(result.missingSkills).toEqual(expect.arrayContaining(['Python', 'Kubernetes']));
    expect(result.missingSkills).not.toContain('cakephp');
    expect(result.missingSkills).not.toContain('laravel');
    expect(result.missingSkills).not.toContain('typescript');
  });

  it('gives 1.0 experience score when candidate meets or exceeds required years', () => {
    const result = scorer.evaluate(baseJob, basePreferences, {
      totalExperienceYears: 5,
    });

    expect(result.breakdown.experienceScore).toBe(1.0);
    expect(result.explanation).toContain('Experience: 100%');
  });

  it('extracts required years from "5+ years" pattern', () => {
    const jobWithPlusYears: NormalizedJob = {
      ...baseJob,
      description: 'Must have 5+ years of software engineering experience.',
    };
    const req = scorer.extractRequiredYears(jobWithPlusYears);
    expect(req).toEqual({ minYears: 5, maxYears: 8 });
  });

  it('falls back to seniority tag when no numeric years are present in description', () => {
    const jobNoYears: NormalizedJob = {
      ...baseJob,
      description: 'Exciting backend role working with microservices.',
      seniority: 'mid',
    };
    const req = scorer.extractRequiredYears(jobNoYears);
    expect(req).toEqual({ minYears: 3, maxYears: 5 });
  });

  it('normalizes arbitrary user weights to sum to 1.0', () => {
    const customPreferences: SearchPreferences<Date> = {
      ...basePreferences,
      rankingWeights: {
        experience: 2,
        skills: 1,
        title: 1,
        workMode: 0,
        compensation: 0,
      },
    };

    const result = scorer.evaluate(baseJob, customPreferences, { totalExperienceYears: 4 });
    expect(result.breakdown.appliedWeights.experience).toBe(0.5);
    expect(result.breakdown.appliedWeights.skills).toBe(0.25);
    expect(result.breakdown.appliedWeights.title).toBe(0.25);
  });

  it('falls back to candidateContext skills and titles when preferences are empty and caps mismatched jobs below 0.40', () => {
    const emptyPrefs: SearchPreferences<Date> = {
      ...basePreferences,
      targetTitles: [],
      skills: [],
      workModes: [],
      seniority: [],
    };
    const mismatchJob: NormalizedJob = {
      ...baseJob,
      title: 'IT-Berater DATEV (m/w/d)',
      description: 'Steuerkanzleien beraten und Prozesse digitalisieren.',
      seniority: null,
      workMode: 'remote',
    };

    const result = scorer.evaluate(mismatchJob, emptyPrefs, {
      skillsWithYears: [
        { name: 'TypeScript', years: 5 },
        { name: 'NestJS', years: 4 },
      ],
      targetTitles: ['Senior Software Engineer'],
    });

    expect(result.breakdown.skillsScore).toBe(0);
    expect(result.breakdown.titleScore).toBe(0);
    expect(result.finalScore).toBeLessThanOrEqual(0.35);
  });

  it('does not award inflated score when both skills and targetTitles are empty', () => {
    const emptyPrefs: SearchPreferences<Date> = {
      ...basePreferences,
      targetTitles: [],
      skills: [],
      workModes: [],
      seniority: [],
    };
    const noReqJob: NormalizedJob = {
      ...baseJob,
      title: 'Industriekaufmann/-frau',
      description: 'Rechnungswesen und ERP.',
      seniority: null,
      workMode: null,
    };

    const result = scorer.evaluate(noReqJob, emptyPrefs);
    expect(result.finalScore).toBeLessThanOrEqual(0.35);
  });

  it('scores same-currency LPA, annualized monthly pay, and treats cross-currency as unknown (null)', () => {
    expect(scorer.scoreCompensation('₹35 LPA', '2,800,000 INR')).toBe(1.0);
    expect(scorer.scoreCompensation('2,800,000 INR', '4,000,000 INR')).toBe(0.7);
    expect(scorer.scoreCompensation('₹2,80,000 per month', '3,000,000 INR')).toBe(1.0);
    expect(scorer.scoreCompensation('₹1,50,000 per month', '3,000,000 INR')).toBe(0.6);
    expect(scorer.scoreCompensation('$150,000', '2,800,000 INR')).toBeNull();
    expect(scorer.scoreCompensation('$145,000', '140000 - 180000 USD')).toBe(1.0);
  });

  it('ignores company age and team tenure when extracting required years', () => {
    const companyAgeJob: NormalizedJob = {
      ...baseJob,
      seniority: null,
      description:
        'We are a 15-year-old company with over 12 years of history. Join our team with 3+ years of software engineering experience.',
    };
    expect(scorer.extractRequiredYears(companyAgeJob)).toEqual({ minYears: 3, maxYears: 6 });

    const onlyAgeJob: NormalizedJob = {
      ...baseJob,
      seniority: null,
      description: 'We are a 10-year-old company building SaaS products.',
    };
    expect(scorer.extractRequiredYears(onlyAgeJob)).toBeNull();
  });

  it('renormalizes weights over known dimensions instead of assigning fake 1.0 to missing fields', () => {
    const vagueJob: NormalizedJob = {
      ...baseJob,
      description: 'Looking for TypeScript and PostgreSQL.',
      location: null,
      seniority: null,
      workMode: null,
      rawSalary: undefined,
    };
    const result = scorer.evaluate(vagueJob, basePreferences, { totalExperienceYears: 4 });
    expect(result.breakdown.experienceScore).toBeNull();
    expect(result.breakdown.workModeScore).toBeNull();
    expect(result.breakdown.compensationScore).toBeNull();
    expect(result.breakdown.unknownDimensions).toEqual(
      expect.arrayContaining(['experience', 'workMode', 'compensation']),
    );
    expect(result.breakdown.appliedWeights.experience).toBe(0);
    const weightSum =
      result.breakdown.appliedWeights.skills + result.breakdown.appliedWeights.title;
    expect(weightSum).toBeCloseTo(1.0, 3);
  });

  it('caps title overlap when unrelated roles share only generic nouns like Engineer', () => {
    expect(scorer.scoreTitle('Mechanical Engineer', ['Backend Engineer'])).toBeLessThanOrEqual(
      0.15,
    );
    expect(
      scorer.scoreTitle('Data Center Operations Engineer', ['Full Stack Engineer']),
    ).toBeLessThanOrEqual(0.15);
    expect(scorer.scoreTitle('Full-Stack Software Engineer', ['Full Stack Engineer'])).toBe(1.0);
  });
});
