import { FixtureConnector } from '../connectors/fixture.connector';
import { StoredPreferences } from '../../preferences/preferences.repository';

const mockPreferences: StoredPreferences = {
  id: 'pref-1',
  name: 'default',
  targetTitles: ['engineer'],
  skills: ['typescript', 'node'],
  locations: [],
  workModes: ['remote'],
  seniority: ['senior'],
  excludedCompanies: [],
  excludedKeywords: [],
  createdAt: new Date(),
  updatedAt: new Date(),
};

describe('FixtureConnector', () => {
  let connector: FixtureConnector;

  beforeEach(() => {
    connector = new FixtureConnector();
  });

  it('should have sourceId "fixture"', () => {
    expect(connector.sourceId).toBe('fixture');
  });

  it('should return an array of normalized jobs', async () => {
    const jobs = await connector.fetchJobs(mockPreferences);
    expect(Array.isArray(jobs)).toBe(true);
    expect(jobs.length).toBeGreaterThan(0);
  });

  it('should return jobs with required fields', async () => {
    const jobs = await connector.fetchJobs(mockPreferences);
    for (const job of jobs) {
      expect(job.sourceId).toBe('fixture');
      expect(typeof job.canonicalUrl).toBe('string');
      expect(job.canonicalUrl.length).toBeGreaterThan(0);
      expect(typeof job.company).toBe('string');
      expect(typeof job.title).toBe('string');
    }
  });

  it('should allow null for optional fields', async () => {
    const jobs = await connector.fetchJobs(mockPreferences);
    // Some fixture jobs have null description and seniority — that is intentional
    const hasNullDescription = jobs.some((j) => j.description === null);
    const hasNullSeniority = jobs.some((j) => j.seniority === null);
    expect(hasNullDescription).toBe(true);
    expect(hasNullSeniority).toBe(true);
  });

  it('should return deterministic results across invocations', async () => {
    const run1 = await connector.fetchJobs(mockPreferences);
    const run2 = await connector.fetchJobs(mockPreferences);
    expect(run1.map((j) => j.sourceJobId)).toEqual(run2.map((j) => j.sourceJobId));
  });

  it('should have all jobs with sourceId matching the connector sourceId', async () => {
    const jobs = await connector.fetchJobs(mockPreferences);
    expect(jobs.every((j) => j.sourceId === connector.sourceId)).toBe(true);
  });
});
