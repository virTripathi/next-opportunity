import { NormalizedJob, SearchPreferences } from '@runglane/shared-types';
import { RequestContext } from '../common/context/request-context';
import { BaselineRanker } from './baseline.ranker';
import { RankingProvider, RankingResult } from './contracts/ranking-provider';
import { ModelRanker } from './model.ranker';
import { RankingService } from './ranking.service';

describe('RankingService board-source BYOK policy', () => {
  const boardJob: NormalizedJob = {
    sourceId: 'greenhouse',
    sourceJobId: 'gh-1',
    canonicalUrl: 'https://boards.greenhouse.io/acme/jobs/1',
    company: 'Acme',
    title: 'Senior Backend Engineer',
    description: 'TypeScript and PostgreSQL',
    location: 'Remote',
    workMode: 'remote',
    employmentType: 'full_time',
    seniority: 'senior',
    postedAt: new Date(),
  };

  const prefs: SearchPreferences<Date> = {
    id: 'p1',
    name: 'default',
    targetTitles: ['Backend Engineer'],
    skills: ['TypeScript'],
    locations: ['Remote'],
    workModes: ['remote'],
    seniority: ['senior'],
    excludedCompanies: [],
    excludedKeywords: [],
  };

  const makeScore = (rankingVersion: string): RankingResult => ({
    score: 0.8,
    explanation: `scored by ${rankingVersion}`,
    matchedSkills: ['TypeScript'],
    missingSkills: [],
    rankingVersion,
  });

  it('keeps board jobs on BaselineRanker in background/default calls even if BYOK exists', async () => {
    const modelRanker = { rank: jest.fn().mockResolvedValue(makeScore('openai-gpt-6-luna')) };
    const baseline = { rank: jest.fn().mockResolvedValue(makeScore('baseline-2.0')) };
    const svc = new RankingService(
      modelRanker as unknown as RankingProvider,
      undefined,
      modelRanker as unknown as ModelRanker,
      baseline as unknown as BaselineRanker,
    );

    const res = await RequestContext.run(
      {
        traceId: 'worker-board',
        source: 'worker',
        byokCredentials: { provider: 'openai', apiKey: 'sk-test' },
      },
      () => svc.rankJob(boardJob, prefs),
    );
    expect(res.rankingVersion).toBe('baseline-2.0');
    expect(modelRanker.rank).not.toHaveBeenCalled();

    // Even allowBoardAi is ignored outside interactive HTTP context
    const workerRes = await RequestContext.run(
      { traceId: 'worker-board-2', source: 'worker' },
      () => svc.rankJob(boardJob, prefs, undefined, { allowBoardAi: true }),
    );
    expect(workerRes.rankingVersion).toBe('baseline-2.0');
    expect(modelRanker.rank).not.toHaveBeenCalled();
  });

  it('uses ModelRanker for board jobs when explicitly requested via allowBoardAi in HTTP context', async () => {
    const modelRanker = { rank: jest.fn().mockResolvedValue(makeScore('gemini-3.5-flash-lite')) };
    const baseline = { rank: jest.fn().mockResolvedValue(makeScore('baseline-2.0')) };
    const svc = new RankingService(
      modelRanker as unknown as RankingProvider,
      undefined,
      modelRanker as unknown as ModelRanker,
      baseline as unknown as BaselineRanker,
    );

    const res = await RequestContext.run(
      {
        traceId: 'http-board-eval',
        source: 'http',
        byokCredentials: { provider: 'gemini', apiKey: 'AIzaUserKey' },
      },
      () => svc.rankJob(boardJob, prefs, undefined, { allowBoardAi: true }),
    );
    expect(res.rankingVersion).toBe('gemini-3.5-flash-lite');
    expect(baseline.rank).not.toHaveBeenCalled();
  });
});
