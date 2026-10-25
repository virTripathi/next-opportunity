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
      job: {
        findMany: jest.fn(),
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
