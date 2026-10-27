import { Test, TestingModule } from '@nestjs/testing';
import { JobsController } from './jobs.controller';
import { JobRepository } from './jobs.repository';
import { RankingService } from '../ranking/ranking.service';
import { PreferencesRepository } from '../preferences/preferences.repository';
import { PrismaService } from '../storage/prisma.service';
import { DocumentsService } from '../documents/documents.service';

describe('JobsController', () => {
  let controller: JobsController;
  let jobRepository: jest.Mocked<JobRepository>;
  let rankingService: jest.Mocked<RankingService>;
  let preferencesRepository: jest.Mocked<PreferencesRepository>;
  let prisma: any;

  beforeEach(async () => {
    jobRepository = {
      upsertJob: jest.fn(),
      saveScore: jest.fn(),
      findById: jest.fn(),
      findAll: jest.fn(),
      findUnranked: jest.fn(),
      findRanked: jest.fn(),
      count: jest.fn(),
    } as any;

    rankingService = {
      rankJob: jest.fn(),
    } as any;

    preferencesRepository = {
      findOrCreateForUser: jest.fn(),
      findOrCreateDefault: jest.fn(),
      findDefault: jest.fn(),
      findById: jest.fn(),
      create: jest.fn(),
      update: jest.fn(),
    } as any;

    prisma = {
      userProfile: {
        findFirst: jest.fn(),
      },
      jobScore: {
        findFirst: jest.fn().mockResolvedValue(null),
      },
      job: {
        findMany: jest.fn(),
        findFirst: jest.fn(),
      },
    };

    const documentsService = {
      saveCareerStrategyReport: jest.fn().mockResolvedValue({
        storageProvider: 'local',
        storageKey: 'mock-key.md',
        webViewUrl: 'file:///data/mock-key.md',
      }),
    };

    const module: TestingModule = await Test.createTestingModule({
      controllers: [JobsController],
      providers: [
        { provide: JobRepository, useValue: jobRepository },
        { provide: RankingService, useValue: rankingService },
        { provide: PreferencesRepository, useValue: preferencesRepository },
        { provide: PrismaService, useValue: prisma },
        { provide: DocumentsService, useValue: documentsService },
      ],
    }).compile();

    controller = module.get<JobsController>(JobsController);
  });

  it('should be defined', () => {
    expect(controller).toBeDefined();
  });

  describe('ingestUserJob', () => {
    it('should upsert job with ownerUserId, rank it against candidate profile, and return response', async () => {
      const mockRecord: any = {
        id: 'job-123',
        title: 'Staff Software Engineer',
        company: 'Stripe',
        canonicalUrl: 'https://stripe.com/jobs/123',
        applyUrl: 'https://boards.greenhouse.io/stripe/123',
        ownerUserId: 'user-abc',
      };

      jobRepository.upsertJob.mockResolvedValue({ record: mockRecord, isNew: true });
      (preferencesRepository.findOrCreateForUser as jest.Mock).mockResolvedValue({
        id: 'pref-1',
        name: 'Default',
        userId: 'user-abc',
        targetTitles: ['Staff Software Engineer'],
        skills: ['TypeScript', 'NestJS'],
        locations: ['Remote'],
        workModes: ['remote'],
        seniority: ['senior'],
        excludedCompanies: [],
        excludedKeywords: [],
      });

      prisma.userProfile.findFirst.mockResolvedValue({
        id: 'profile-1',
        userId: 'user-abc',
        headline: 'Senior Fullstack Engineer',
        bio: 'Passionate builder',
        documents: [{ extractedText: '10 years experience with TypeScript and NestJS' }],
        experiences: [{ notes: 'Led core backend platform' }],
      });

      rankingService.rankJob.mockResolvedValue({
        score: 0.91,
        explanation: 'Strong skill alignment with TypeScript and backend systems',
        matchedSkills: ['TypeScript', 'NestJS'],
        missingSkills: [],
        rankingVersion: 'model-1.0',
      });

      const response = await controller.ingestUserJob('user-abc', {
        canonicalUrl: 'https://stripe.com/jobs/123',
        applyUrl: 'https://boards.greenhouse.io/stripe/123',
        title: 'Staff Software Engineer',
        company: 'Stripe',
        description: 'Lead payment infrastructure engineering',
        location: 'Remote',
        workMode: 'remote',
      });

      expect(jobRepository.upsertJob).toHaveBeenCalledWith(
        expect.objectContaining({
          ownerUserId: 'user-abc',
          canonicalUrl: 'https://stripe.com/jobs/123',
          company: 'Stripe',
          title: 'Staff Software Engineer',
        }),
      );

      expect(rankingService.rankJob).toHaveBeenCalledWith(
        expect.objectContaining({
          ownerUserId: 'user-abc',
        }),
        expect.anything(),
        expect.objectContaining({
          userId: 'user-abc',
          headline: 'Senior Fullstack Engineer',
        }),
      );

      expect(jobRepository.saveScore).toHaveBeenCalledWith(
        'job-123',
        expect.objectContaining({ score: 0.91 }),
        'user-abc',
      );

      expect(response).toEqual({
        success: true,
        job: {
          id: 'job-123',
          title: 'Staff Software Engineer',
          company: 'Stripe',
          canonicalUrl: 'https://stripe.com/jobs/123',
          applyUrl: 'https://boards.greenhouse.io/stripe/123',
          ownerUserId: 'user-abc',
          isNew: true,
        },
        ranking: {
          score: 0.91,
          verdict: null,
          explanation: 'Strong skill alignment with TypeScript and backend systems',
          matchedSkills: ['TypeScript', 'NestJS'],
          missingSkills: [],
          suggestedFilename: null,
          reportMarkdown: null,
          reportStorageKey: null,
          reportStorageProvider: null,
          reportWebViewUrl: null,
          rankingVersion: 'model-1.0',
        },
        message: 'Job saved and ranked successfully',
      });
    });

    it('should throw validation error if URL is invalid', async () => {
      await expect(
        controller.ingestUserJob('user-abc', {
          canonicalUrl: 'not-a-valid-url',
          title: 'Engineer',
          company: 'Acme',
        }),
      ).rejects.toThrow();
    });

    it('should return cached score from database and skip ranking when score already exists', async () => {
      jobRepository.upsertJob.mockResolvedValue({
        record: {
          id: 'job-already-ranked',
          title: 'Senior Engineer',
          company: 'Acme',
          canonicalUrl: 'https://example.com/jobs/99',
          applyUrl: null,
          ownerUserId: 'user-abc',
        } as any,
        isNew: false,
      });

      prisma.jobScore.findFirst.mockResolvedValue({
        id: 'score-1',
        jobId: 'job-already-ranked',
        userId: 'user-abc',
        score: 0.88,
        verdict: 'APPLY',
        explanation: 'Previously ranked candidate fit',
        matchedSkills: '["TypeScript"]',
        missingSkills: '[]',
        rankingVersion: 'model-1.0',
        scoredAt: new Date(),
      });

      const response = await controller.ingestUserJob('user-abc', {
        canonicalUrl: 'https://example.com/jobs/99',
        title: 'Senior Engineer',
        company: 'Acme',
      });

      expect(rankingService.rankJob).not.toHaveBeenCalled();
      expect(response.success).toBe(true);
      expect(response.message).toBe('Job retrieved from database (already ranked)');
      expect(response.ranking?.score).toBe(0.88);
      expect(response.ranking?.verdict).toBe('APPLY');
    });

    it('should re-rank job when forceRerank is true even if score exists', async () => {
      jobRepository.upsertJob.mockResolvedValue({
        record: {
          id: 'job-force-rerank',
          title: 'Senior Engineer',
          company: 'Acme',
          canonicalUrl: 'https://example.com/jobs/99',
          applyUrl: null,
          ownerUserId: 'user-abc',
        } as any,
        isNew: false,
      });

      prisma.jobScore.findFirst.mockResolvedValue({
        id: 'score-1',
        score: 0.7,
        matchedSkills: '[]',
        missingSkills: '[]',
        rankingVersion: 'v1',
      });

      rankingService.rankJob.mockResolvedValue({
        score: 0.95,
        explanation: 'Freshly evaluated score',
        matchedSkills: ['TypeScript', 'GraphQL'],
        missingSkills: [],
        rankingVersion: 'model-2.0',
      });

      const response = await controller.ingestUserJob('user-abc', {
        canonicalUrl: 'https://example.com/jobs/99',
        title: 'Senior Engineer',
        company: 'Acme',
        forceRerank: true,
      });

      expect(rankingService.rankJob).toHaveBeenCalled();
      expect(response.ranking?.score).toBe(0.95);
      expect(response.message).toBe('Job updated and re-ranked successfully');
    });
  });

  describe('lookupJob', () => {
    it('should return exists: true with job and latest score when found', async () => {
      prisma.job.findFirst.mockResolvedValue({
        id: 'job-123',
        title: 'Lead Engineer',
        company: 'Vercel',
        canonicalUrl: 'https://vercel.com/careers/123',
        applyUrl: null,
        ownerUserId: 'user-abc',
        scores: [
          {
            score: 0.93,
            verdict: 'PRIORITIZE',
            explanation: 'Superb match',
            matchedSkills: '["Next.js", "React"]',
            missingSkills: '[]',
            rankingVersion: 'v1',
            scoredAt: new Date(),
          },
        ],
      });

      const res = await controller.lookupJob('user-abc', 'https://vercel.com/careers/123');
      expect(res.exists).toBe(true);
      expect(res.job?.id).toBe('job-123');
      expect(res.latestScore?.score).toBe(0.93);
      expect(res.latestScore?.matchedSkills).toEqual(['Next.js', 'React']);
    });

    it('should return exists: false when not found', async () => {
      prisma.job.findFirst.mockResolvedValue(null);
      prisma.job.findMany.mockResolvedValue([]);

      const res = await controller.lookupJob('user-abc', 'https://notfound.com/jobs/1');
      expect(res.exists).toBe(false);
      expect(res.job).toBeNull();
      expect(res.latestScore).toBeNull();
    });
  });

  describe('getUserSavedJobs', () => {
    it('should return list of saved jobs with latest score', async () => {
      prisma.job.findMany.mockResolvedValue([
        {
          id: 'job-1',
          title: 'Backend Engineer',
          company: 'Acme',
          ownerUserId: 'user-abc',
          scores: [
            {
              score: 0.85,
              explanation: 'Good fit',
              matchedSkills: '["Node.js"]',
              missingSkills: '[]',
              rankingVersion: 'v1',
              scoredAt: new Date('2026-10-25T12:00:00Z'),
            },
          ],
        },
      ]);

      const result = await controller.getUserSavedJobs('user-abc', '10', '0');
      expect(result).toHaveLength(1);
      expect(result[0].id).toBe('job-1');
      expect(result[0].latestScore?.score).toBe(0.85);
      expect(result[0].latestScore?.matchedSkills).toEqual(['Node.js']);
    });
  });
});
