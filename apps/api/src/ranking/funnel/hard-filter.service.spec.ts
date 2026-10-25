import { HardFilterService } from './hard-filter.service';
import { NormalizedJob } from '../../common/types';
import { StoredPreferences } from '../../preferences/preferences.repository';

describe('HardFilterService', () => {
  let service: HardFilterService;

  beforeEach(() => {
    service = new HardFilterService();
  });

  const baseJob: NormalizedJob = {
    sourceId: 'test',
    sourceJobId: 'job-1',
    canonicalUrl: 'https://example.com/job/1',
    company: 'Stripe',
    title: 'Senior Backend Engineer',
    description: 'Build robust payment APIs using Node.js and TypeScript.',
    location: 'Remote',
    workMode: 'remote',
    employmentType: 'full_time',
    seniority: 'senior',
    postedAt: new Date(),
  };

  const basePreferences: StoredPreferences = {
    id: 'pref-1',
    name: 'default',
    targetTitles: ['Backend Engineer'],
    skills: ['TypeScript', 'Node.js'],
    locations: [],
    workModes: ['remote'],
    seniority: ['senior'],
    excludedCompanies: [],
    excludedKeywords: [],
    createdAt: new Date(),
    updatedAt: new Date(),
  };

  it('should pass jobs matching criteria without exclusions', () => {
    const res = service.evaluate(baseJob, basePreferences);
    expect(res.passed).toBe(true);
  });

  it('should reject jobs from excluded companies (case-insensitive substring)', () => {
    const prefs: StoredPreferences = {
      ...basePreferences,
      excludedCompanies: ['stripe'],
    };
    const res = service.evaluate(baseJob, prefs);
    expect(res.passed).toBe(false);
    expect(res.reason).toContain('excluded companies list');
  });

  it('should reject jobs containing excluded keywords', () => {
    const prefs: StoredPreferences = {
      ...basePreferences,
      excludedKeywords: ['payment'],
    };
    const res = service.evaluate(baseJob, prefs);
    expect(res.passed).toBe(false);
    expect(res.reason).toContain('excluded keyword: "payment"');
  });

  it('should reject onsite jobs when candidate strictly wants remote', () => {
    const onsiteJob: NormalizedJob = {
      ...baseJob,
      workMode: 'onsite',
    };
    const strictRemotePrefs: StoredPreferences = {
      ...basePreferences,
      workModes: ['remote'],
    };
    const res = service.evaluate(onsiteJob, strictRemotePrefs);
    expect(res.passed).toBe(false);
    expect(res.reason).toContain('Strict remote preference vetoes onsite position');
  });

  it('should reject Lead/Staff role when candidate strictly wants entry level', () => {
    const leadJob: NormalizedJob = {
      ...baseJob,
      seniority: 'lead',
    };
    const entryPrefs: StoredPreferences = {
      ...basePreferences,
      seniority: ['entry'],
    };
    const res = service.evaluate(leadJob, entryPrefs);
    expect(res.passed).toBe(false);
    expect(res.reason).toContain('Entry-level preference vetoes Lead');
  });
});
