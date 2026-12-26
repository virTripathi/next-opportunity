import {
  BadRequestException,
  HttpException,
  HttpStatus,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { NotFoundError } from '../common/errors';
import { LlmQuotaExceededError } from '../ranking/harness/llm-quota-exceeded.error';
import { SearchController } from './search.controller';

describe('SearchController', () => {
  const mockSearchService: any = {
    runSearch: jest.fn(),
    getRecentRuns: jest.fn(),
  };

  const mockJobsService: any = {
    findRanked: jest.fn(),
    getRankedFacets: jest.fn(),
    findAll: jest.fn(),
    findById: jest.fn(),
    findDetailById: jest.fn(),
  };

  const mockRankingQueue: any = {
    getStatus: jest.fn(),
  };

  const mockRankingWorker: any = {
    processNextBatch: jest.fn(),
    processUserBatch: jest.fn(),
    rerankJob: jest.fn(),
  };

  let controller: SearchController;

  beforeEach(() => {
    jest.clearAllMocks();
    controller = new SearchController(
      mockSearchService,
      mockJobsService,
      mockRankingQueue,
      mockRankingWorker,
    );
  });

  it('scopes runSearch, getRecentRuns, getRankedJobs, getJobs, and getJobById to userId', async () => {
    await controller.runSearch('user-1', { preferencesId: 'pref-1' });
    expect(mockSearchService.runSearch).toHaveBeenCalledWith('pref-1', 'user-1');

    await controller.getRecentRuns('user-1', '5');
    expect(mockSearchService.getRecentRuns).toHaveBeenCalledWith(5, 'user-1');

    mockJobsService.findRanked.mockResolvedValueOnce({
      items: [{ id: 'score-1' }],
      total: 42,
      limit: 15,
      offset: 5,
      hasMore: true,
    });
    const rankedRes = await controller.getRankedJobs('user-1', '0.7', '15', '5');
    expect(mockJobsService.findRanked).toHaveBeenCalledWith({
      userId: 'user-1',
      minScore: 0.7,
      limit: 15,
      offset: 5,
    });
    expect(rankedRes).toEqual({
      data: [{ id: 'score-1' }],
      meta: {
        total: 42,
        limit: 15,
        offset: 5,
        hasMore: true,
      },
    });

    await controller.getJobs('user-1', '25', '10');
    expect(mockJobsService.findAll).toHaveBeenCalledWith({
      userId: 'user-1',
      limit: 25,
      offset: 10,
    });

    mockJobsService.findById.mockResolvedValue({ id: 'job-1' });
    expect(await controller.getJobById('job-1', 'user-1')).toEqual({ id: 'job-1' });
    expect(mockJobsService.findById).toHaveBeenCalledWith('job-1', 'user-1');
  });

  it('maps NotFoundError to NotFoundException in getJobById and delegates queue status/process', async () => {
    mockJobsService.findById.mockRejectedValue(new NotFoundError('Job', 'missing'));
    await expect(controller.getJobById('missing', 'user-1')).rejects.toThrow(NotFoundException);

    mockRankingQueue.getStatus.mockResolvedValue({ pending: 2, inFlight: 0, deadLetter: 0 });
    expect(await controller.getRankingStatus()).toEqual({
      pending: 2,
      inFlight: 0,
      deadLetter: 0,
    });

    mockRankingWorker.processNextBatch.mockResolvedValue(3);
    expect(await controller.processRankingBatch()).toEqual({ status: 'ok', processed: 3 });

    mockJobsService.findDetailById.mockResolvedValue({
      job: { id: 'job-1' },
      ranking: null,
      application: null,
    });
    expect(await controller.getJobDetail('job-1', 'user-1')).toEqual({
      job: { id: 'job-1' },
      ranking: null,
      application: null,
    });
    expect(mockJobsService.findDetailById).toHaveBeenCalledWith('job-1', 'user-1');
  });

  it('delegates rerankJob to worker and returns refreshed job detail, or throws NotFoundException', async () => {
    mockRankingWorker.rerankJob.mockResolvedValueOnce(true);
    mockJobsService.findDetailById.mockResolvedValueOnce({
      job: { id: 'job-1' },
      ranking: { score: 0.42 },
      application: null,
    });

    const refreshed = await controller.rerankJob('job-1', 'user-1');
    expect(mockRankingWorker.rerankJob).toHaveBeenCalledWith('job-1', 'user-1');
    expect(mockJobsService.findDetailById).toHaveBeenCalledWith('job-1', 'user-1');
    expect(refreshed.ranking?.score).toBe(0.42);

    mockRankingWorker.rerankJob.mockResolvedValueOnce(false);
    await expect(controller.rerankJob('missing', 'user-1')).rejects.toThrow(NotFoundException);
  });

  it('delegates processUserRankingBatch strictly to processUserBatch(userId)', async () => {
    mockRankingWorker.processUserBatch.mockResolvedValueOnce(4);

    const result = await controller.processUserRankingBatch('user-2');

    expect(mockRankingWorker.processUserBatch).toHaveBeenCalledWith('user-2');
    expect(mockRankingWorker.processNextBatch).not.toHaveBeenCalled();
    expect(result).toEqual({ status: 'ok', processed: 4 });
  });

  it('rejects negative limit/offset and out-of-range minScore with BadRequestException', async () => {
    await expect(controller.getRecentRuns('user-1', '-5')).rejects.toThrow(BadRequestException);
    await expect(controller.getRankedJobs('user-1', undefined, '-1', '0')).rejects.toThrow(
      BadRequestException,
    );
    await expect(controller.getRankedJobs('user-1', undefined, '20', '-10')).rejects.toThrow(
      BadRequestException,
    );
    await expect(controller.getRankedJobs('user-1', '1.5', '20', '0')).rejects.toThrow(
      BadRequestException,
    );
    await expect(
      controller.getRankedJobs('user-1', undefined, '20', '0', 'remote,invalid'),
    ).rejects.toThrow(BadRequestException);
    await expect(
      controller.getRankedJobs('user-1', undefined, '20', '0', undefined, 'principal'),
    ).rejects.toThrow(BadRequestException);
    await expect(
      controller.getRankedJobs('user-1', undefined, '20', '0', undefined, undefined, '90d'),
    ).rejects.toThrow(BadRequestException);
    await expect(
      controller.getRankedJobs(
        'user-1',
        undefined,
        '20',
        '0',
        undefined,
        undefined,
        undefined,
        'yes',
      ),
    ).rejects.toThrow(BadRequestException);
    await expect(controller.getJobs('user-1', '0', '0')).rejects.toThrow(BadRequestException);
    await expect(controller.getJobs('user-1', '20', '-1')).rejects.toThrow(BadRequestException);
  });

  it('parses and forwards combinable ranked job filters to jobsService.findRanked', async () => {
    mockJobsService.findRanked.mockResolvedValueOnce({
      items: [],
      total: 0,
      limit: 20,
      offset: 0,
      hasMore: false,
    });

    await controller.getRankedJobs(
      'user-1',
      '0.8',
      '20',
      '0',
      'remote,hybrid,remote',
      ['senior', 'lead'],
      '7d',
      'true',
    );

    expect(mockJobsService.findRanked).toHaveBeenCalledWith({
      userId: 'user-1',
      minScore: 0.8,
      workModes: ['remote', 'hybrid'],
      seniority: ['senior', 'lead'],
      postedWithin: '7d',
      confirmedSponsorOnly: true,
      limit: 20,
      offset: 0,
    });

    const sampleFacets = {
      total: 50,
      minScore: { '0.6': 20, '0.7': 10, '0.8': 4, '0.9': 0 },
      workModes: { remote: 12, hybrid: 5, onsite: 3 },
      seniority: { entry: 2, mid: 0, senior: 15, lead: 4 },
      postedWithin: { '24h': 0, '7d': 8, '30d': 35 },
      confirmedSponsor: 0,
    };
    mockJobsService.getRankedFacets.mockResolvedValueOnce(sampleFacets);
    expect(await controller.getRankedJobFacets('user-1')).toEqual(sampleFacets);
    expect(mockJobsService.getRankedFacets).toHaveBeenCalledWith('user-1');
  });

  it('maps LlmQuotaExceededError to 429 and upstream provider errors to 503 in rerankJob', async () => {
    mockRankingWorker.rerankJob.mockRejectedValueOnce(
      new LlmQuotaExceededError(
        'Daily quota exhausted',
        'gemini',
        'gemini-2.5-flash',
        new Date(),
        60000,
      ),
    );
    await controller.rerankJob('job-1', 'user-1').then(
      () => fail('Expected HttpException'),
      (err: unknown) => {
        expect(err).toBeInstanceOf(HttpException);
        expect((err as HttpException).getStatus()).toBe(HttpStatus.TOO_MANY_REQUESTS);
      },
    );

    mockRankingWorker.rerankJob.mockRejectedValueOnce(new Error('Provider connection refused'));
    await expect(controller.rerankJob('job-1', 'user-1')).rejects.toBeInstanceOf(
      ServiceUnavailableException,
    );
  });
});
