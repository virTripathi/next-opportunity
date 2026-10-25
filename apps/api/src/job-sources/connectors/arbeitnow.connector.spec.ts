import { ArbeitnowConnector } from './arbeitnow.connector';
import { StoredPreferences } from '../../preferences/preferences.repository';

const mockPreferences: StoredPreferences = {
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

describe('ArbeitnowConnector', () => {
  let connector: ArbeitnowConnector;
  let originalFetch: typeof global.fetch;

  beforeEach(() => {
    connector = new ArbeitnowConnector();
    originalFetch = global.fetch;
  });

  afterEach(() => {
    global.fetch = originalFetch;
  });

  it('should have sourceId "arbeitnow"', () => {
    expect(connector.sourceId).toBe('arbeitnow');
  });

  it('should successfully normalize jobs from API payload', async () => {
    const mockApiResponse = {
      data: [
        {
          slug: 'senior-backend-engineer-1',
          company_name: 'Acme Cloud',
          title: 'Senior Backend Engineer',
          description:
            '<p>Join our team building scalable APIs in <strong>TypeScript</strong>.</p>',
          remote: true,
          url: 'https://www.arbeitnow.com/view/senior-backend-engineer-1',
          tags: ['Node.js', 'TypeScript'],
          job_types: ['Full Time'],
          location: 'Berlin, Germany',
          created_at: 1705000000,
        },
      ],
    };

    global.fetch = jest.fn().mockResolvedValue({
      ok: true,
      json: jest.fn().mockResolvedValue(mockApiResponse),
    } as any);

    const jobs = await connector.fetchJobs(mockPreferences);

    expect(jobs.length).toBe(1);
    expect(jobs[0].sourceId).toBe('arbeitnow');
    expect(jobs[0].sourceJobId).toBe('senior-backend-engineer-1');
    expect(jobs[0].company).toBe('Acme Cloud');
    expect(jobs[0].title).toBe('Senior Backend Engineer');
    expect(jobs[0].workMode).toBe('remote');
    expect(jobs[0].seniority).toBe('senior');
    expect(jobs[0].description).toBe('Join our team building scalable APIs in TypeScript.');
  });

  it('should return empty array gracefully if API fails', async () => {
    global.fetch = jest.fn().mockResolvedValue({
      ok: false,
      status: 500,
      statusText: 'Internal Server Error',
    } as any);

    const jobs = await connector.fetchJobs(mockPreferences);
    expect(jobs).toEqual([]);
  });

  it('should return empty array on network exception', async () => {
    global.fetch = jest.fn().mockRejectedValue(new Error('Network offline'));

    const jobs = await connector.fetchJobs(mockPreferences);
    expect(jobs).toEqual([]);
  });
});
