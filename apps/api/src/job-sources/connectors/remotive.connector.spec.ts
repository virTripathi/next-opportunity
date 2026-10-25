import { RemotiveConnector } from './remotive.connector';
import { StoredPreferences } from '../../preferences/preferences.repository';

const mockPreferences: StoredPreferences = {
  id: 'pref-1',
  name: 'default',
  targetTitles: ['Backend Engineer'],
  skills: ['Python'],
  locations: [],
  workModes: ['remote'],
  seniority: ['senior'],
  excludedCompanies: [],
  excludedKeywords: [],
  createdAt: new Date(),
  updatedAt: new Date(),
};

describe('RemotiveConnector', () => {
  let connector: RemotiveConnector;
  let originalFetch: typeof global.fetch;

  beforeEach(() => {
    connector = new RemotiveConnector();
    originalFetch = global.fetch;
  });

  afterEach(() => {
    global.fetch = originalFetch;
  });

  it('should have sourceId "remotive"', () => {
    expect(connector.sourceId).toBe('remotive');
  });

  it('should successfully normalize remote jobs from Remotive API', async () => {
    const mockApiResponse = {
      'job-count': 1,
      jobs: [
        {
          id: 98765,
          url: 'https://remotive.com/remote-jobs/software-dev/senior-dev-98765',
          title: 'Senior Python Engineer',
          company_name: 'Zapier',
          category: 'software-dev',
          tags: ['python', 'django', 'aws'],
          job_type: 'full_time',
          publication_date: '2026-10-15T12:00:00Z',
          candidate_required_location: 'Worldwide',
          salary: '$120,000 - $150,000',
          description: '<p>Looking for a <strong>Senior</strong> Python backend engineer.</p>',
        },
      ],
    };

    global.fetch = jest.fn().mockResolvedValue({
      ok: true,
      json: jest.fn().mockResolvedValue(mockApiResponse),
    } as any);

    const jobs = await connector.fetchJobs(mockPreferences);

    expect(jobs.length).toBe(1);
    expect(jobs[0].sourceId).toBe('remotive');
    expect(jobs[0].sourceJobId).toBe('98765');
    expect(jobs[0].company).toBe('Zapier');
    expect(jobs[0].title).toBe('Senior Python Engineer');
    expect(jobs[0].workMode).toBe('remote');
    expect(jobs[0].seniority).toBe('senior');
    expect(jobs[0].location).toBe('Worldwide');
  });

  it('should return empty array gracefully on HTTP failure', async () => {
    global.fetch = jest.fn().mockResolvedValue({
      ok: false,
      status: 429,
      statusText: 'Too Many Requests',
    } as any);

    const jobs = await connector.fetchJobs(mockPreferences);
    expect(jobs).toEqual([]);
  });
});
