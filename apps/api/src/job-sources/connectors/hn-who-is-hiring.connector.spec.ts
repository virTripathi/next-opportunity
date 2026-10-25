import { HnWhoIsHiringConnector } from './hn-who-is-hiring.connector';
import { StoredPreferences } from '../../preferences/preferences.repository';

const mockPreferences: StoredPreferences = {
  id: 'pref-1',
  name: 'default',
  targetTitles: ['Backend Engineer'],
  skills: ['Go', 'Kubernetes'],
  locations: [],
  workModes: ['remote'],
  seniority: ['senior'],
  excludedCompanies: [],
  excludedKeywords: [],
  createdAt: new Date(),
  updatedAt: new Date(),
};

describe('HnWhoIsHiringConnector', () => {
  let connector: HnWhoIsHiringConnector;
  let originalFetch: typeof global.fetch;

  beforeEach(() => {
    connector = new HnWhoIsHiringConnector();
    originalFetch = global.fetch;
  });

  afterEach(() => {
    global.fetch = originalFetch;
  });

  it('should have sourceId "hn-who-is-hiring"', () => {
    expect(connector.sourceId).toBe('hn-who-is-hiring');
  });

  it('should discover monthly thread and parse structured comments', async () => {
    const mockStoryResponse = {
      hits: [
        {
          objectID: '41234567',
          title: 'Ask HN: Who is hiring? (October 2026)',
          created_at: '2026-10-01T15:00:00Z',
        },
      ],
    };

    const mockItemResponse = {
      id: 41234567,
      title: 'Ask HN: Who is hiring? (October 2026)',
      children: [
        {
          id: 41234568,
          author: 'founder_sam',
          text: 'Vercel | Senior Backend Engineer | San Francisco, CA | REMOTE | Full-Time<br>We build the modern web platform. Seeking Node.js and Go engineers.',
          created_at: '2026-10-01T16:00:00Z',
        },
        {
          id: 41234569,
          author: 'spammer',
          text: 'too short', // < 40 chars, should be filtered out
          created_at: '2026-10-01T16:05:00Z',
        },
      ],
    };

    global.fetch = jest
      .fn()
      .mockResolvedValueOnce({
        ok: true,
        json: jest.fn().mockResolvedValue(mockStoryResponse),
      } as any)
      .mockResolvedValueOnce({
        ok: true,
        json: jest.fn().mockResolvedValue(mockItemResponse),
      } as any);

    const jobs = await connector.fetchJobs(mockPreferences);

    expect(jobs.length).toBe(1);
    expect(jobs[0].sourceId).toBe('hn-who-is-hiring');
    expect(jobs[0].sourceJobId).toBe('41234568');
    expect(jobs[0].company).toBe('Vercel');
    expect(jobs[0].title).toBe('Senior Backend Engineer');
    expect(jobs[0].workMode).toBe('remote');
    expect(jobs[0].seniority).toBe('senior');
    expect(jobs[0].canonicalUrl).toBe('https://news.ycombinator.com/item?id=41234568');
  });

  it('should return empty array if no hiring story is found', async () => {
    global.fetch = jest.fn().mockResolvedValue({
      ok: true,
      json: jest.fn().mockResolvedValue({ hits: [] }),
    } as any);

    const jobs = await connector.fetchJobs(mockPreferences);
    expect(jobs).toEqual([]);
  });
});
