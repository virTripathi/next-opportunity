import { BoardFeeds } from './board-feeds';
import { JobBoard } from '@prisma/client';
import { HttpClientError, HttpClientService } from '../../common/http/http-client.service';
import { BoardApi } from './board-api';
import { BoardWorker } from './board-worker';
import { candidate, extractBoards } from './board-discovery';
import { RankingService } from '../../ranking/ranking.service';

const board: JobBoard = {
  ...candidate('lever', 'company', 'eu')!,
  company: null,
  missing: 0,
  lastError: null,
  nextCheck: new Date(),
  verifiedAt: null,
};
const get = jest.fn();
const api = new BoardApi({ get } as unknown as HttpClientService);

describe('board discovery', () => {
  it('extracts HTML-encoded HN links, regional and embedded boards without following arbitrary URLs', () => {
    const result = [
      ...extractBoards(`<a href="https:&#x2F;&#x2F;jobs.ashbyhq.com&#x2F;prowork.ai&#x2F;abc">apply</a>
  https://jobs.eu.lever.co/company/123 https://job-boards.greenhouse.io/org/jobs/123
  https://boards.greenhouse.io/embed/job_app?for=example&amp;token=123
  https://jobs.lever.co.fake.invalid/other https://jobs.lever.co@fake.invalid/foo`),
    ];
    expect(result.map((b) => b?.id)).toEqual([
      'ashby:global:prowork.ai',
      'lever:eu:company',
      'greenhouse:global:org',
      'greenhouse:global:example',
    ]);
    expect(candidate('lever', '../other')).toBeNull();
  });
  it('normalizes regional Lever posts and uses local ranking', async () => {
    get.mockResolvedValueOnce({
      data: [
        {
          id: 'one',
          text: 'Engineer',
          hostedUrl: 'https://jobs.eu.lever.co/company/one',
          applyUrl: 'https://jobs.eu.lever.co/company/one/apply',
          categories: { location: 'Paris' },
          createdAt: 1000,
          workplaceType: 'hybrid',
        },
      ],
    });
    const [job] = await api.fetch(board);
    expect(get).toHaveBeenCalledWith('https://api.eu.lever.co/v0/postings/company?mode=json');
    expect(job).toMatchObject({
      sourceJobId: 'one',
      location: 'Paris',
      postedAt: '1970-01-01T00:00:01.000Z',
      workMode: 'hybrid',
    });
    const remote = { rank: jest.fn() };
    const local = {
      rank: jest.fn().mockResolvedValue({
        score: 0.5,
        explanation: 'local',
        rankingVersion: 'baseline',
        matchedSkills: [],
        missingSkills: [],
      }),
    };
    const ranking = new RankingService(remote as never, undefined, undefined, local as never);
    await ranking.rankJob(job, {} as never);
    expect(remote.rank).not.toHaveBeenCalled();
    expect(local.rank).toHaveBeenCalled();
  });
  it('strips Greenhouse markup and never uses the update time as publication time', async () => {
    get.mockResolvedValueOnce({
      data: {
        jobs: [
          {
            id: 42,
            title: 'Engineer',
            content: '&lt;p&gt;Build software&lt;/p&gt;',
            company_name: 'Company',
            absolute_url: 'https://example.org/jobs/42',
            updated_at: '2026-01-01',
          },
        ],
      },
    });
    expect(await api.fetch({ ...board, sourceId: 'greenhouse' })).toMatchObject([
      { sourceJobId: '42', description: 'Build software', postedAt: null, company: 'Company' },
    ]);
  });
  it('excludes unlisted Ashby positions and rejects malformed responses', async () => {
    get.mockResolvedValueOnce({
      data: {
        jobs: [
          { isListed: false },
          {
            isListed: true,
            isRemote: null,
            id: '1',
            title: 'Engineer',
            jobUrl: 'https://example.org/1',
            applyUrl: 'https://example.org/apply',
          },
        ],
      },
    });
    const ashby = { ...board, sourceId: 'ashby' };
    expect(await api.fetch(ashby)).toMatchObject([{ sourceJobId: '1', workMode: null }]);
    get.mockResolvedValueOnce({ data: 'invalid' });
    await expect(api.fetch(ashby)).rejects.toThrow();
  });
});

describe('discovery feeds', () => {
  it.each([
    [true, 12],
    [false, 1],
  ] as const)('scans historical=%s threads', async (initial, count) => {
    const capture = jest.fn();
    const hits = Array.from({ length: 14 }, (_, i) => ({
      objectID: String(i),
      title: 'Ask HN: Who is hiring?',
    }));
    const http = {
      get: jest
        .fn()
        .mockResolvedValueOnce({ data: { hits } })
        .mockResolvedValue({
          data: { children: [{ text: '<a href="https://jobs.lever.co/org">Apply</a>' }] },
        }),
    };
    await new BoardFeeds(http as never, { capture } as never).hiringThreads(initial);
    expect(capture).toHaveBeenCalledTimes(count);
    expect(capture).toHaveBeenCalledWith(['<a href="https://jobs.lever.co/org">Apply</a>']);
  });
  it('uses the latest dated snapshot and deduplicates company identifiers', async () => {
    const register = jest.fn();
    const entry = { platform: 'lever', companySlug: 'example', company: 'Example' };
    const http = {
      get: jest
        .fn()
        .mockResolvedValueOnce({
          data: [{ name: 'jobs-2026-10-01.json' }, { name: 'jobs-2026-08-01.json' }],
        })
        .mockResolvedValueOnce({ data: [entry, entry, { ...entry, platform: 'unsupported' }] }),
    };
    await new BoardFeeds(http as never, { register } as never).publicList();
    expect(http.get).toHaveBeenLastCalledWith(expect.stringContaining('/jobs-2026-10-01.json'));
    expect(register).toHaveBeenCalledWith([candidate('lever', 'example', 'global', 'Example')]);
  });
});

describe('board maintenance', () => {
  const update = jest.fn();
  const updateMany = jest.fn();
  const fetch = jest.fn();
  const worker = new BoardWorker(
    { jobBoard: { update, updateMany } } as never,
    {} as never,
    {} as never,
    { fetch } as never,
  );
  beforeEach(() => {
    jest.clearAllMocks();
    updateMany.mockResolvedValue({ count: 1 });
  });
  it('skips a board claimed by another worker', async () => {
    updateMany.mockResolvedValueOnce({ count: 0 });
    await worker.refresh(board);
    expect(fetch).not.toHaveBeenCalled();
  });
  it.each([
    [429, 0, 1],
    [500, 1, 1],
    [404, 1, 1],
    [404, 3, 720],
  ])('handles HTTP %i with missing count %i', async (status, missing, hours) => {
    const before = Date.now();
    fetch.mockRejectedValueOnce(new HttpClientError('provider error', status, ''));
    await worker.refresh({ ...board, missing: missing - (status === 404 ? 1 : 0) });
    const { data } = update.mock.calls[0][0];
    expect(data.missing).toBe(missing);
    expect(data.lastError).toBe('provider error');
    expect(!!data.postings).toBe(missing >= 3);
    expect(data.nextCheck.getTime() - before).toBeGreaterThanOrEqual(hours * 3600000);
  });
  it.each([
    [[], 168],
    [[{ sourceJobId: '1', title: 'Engineer' }], 12],
  ] as const)(
    'replaces successful snapshots and resets missing counts for %j',
    async (jobs, hours) => {
      const before = Date.now();
      fetch.mockResolvedValueOnce(jobs);
      await worker.refresh({ ...board, missing: 3 });
      const { data } = update.mock.calls[0][0];
      expect(data).toMatchObject({ missing: 0, lastError: null, postings: { deleteMany: {} } });
      expect(data.postings.createMany.data).toHaveLength(jobs.length);
      expect(data.nextCheck.getTime() - before).toBeGreaterThanOrEqual(hours * 3600000);
    },
  );
});
