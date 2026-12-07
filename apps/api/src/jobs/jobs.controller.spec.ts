import { ForbiddenException, UnauthorizedException } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { ConfigService } from '@nestjs/config';
import { JobsController } from './jobs.controller';
import { JobRepository } from './jobs.repository';
import { RankingService } from '../ranking/ranking.service';
import { PreferencesRepository } from '../preferences/preferences.repository';
import { PrismaService } from '../storage/prisma.service';
import { DocumentsService } from '../documents/documents.service';
import { LlmHarness } from '../ranking/harness/llm-harness.interface';
import { LlmQuotaExceededError } from '../ranking/harness/llm-quota-exceeded.error';

jest.mock('./slack.util', () => {
  const actual = jest.requireActual('./slack.util');
  return {
    ...actual,
    notifyMissedJob: jest.fn().mockResolvedValue(undefined),
    notifyJobFeedback: jest.fn().mockResolvedValue(undefined),
  };
});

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
        findUnique: jest.fn(),
        findFirst: jest.fn(),
      },
      jobScore: {
        findFirst: jest.fn().mockResolvedValue(null),
        deleteMany: jest.fn().mockResolvedValue({ count: 0 }),
      },
      job: {
        findMany: jest.fn(),
        findFirst: jest.fn(),
        findUnique: jest.fn(),
      },
      user: {
        findUnique: jest.fn(),
      },
      jobFeedback: {
        create: jest.fn(),
      },
      jobApplication: {
        findMany: jest.fn(),
        findUnique: jest.fn(),
        upsert: jest.fn(),
        update: jest.fn(),
        delete: jest.fn(),
      },
      missedJobReport: {
        create: jest.fn(),
        findUnique: jest.fn(),
      },
    };

    const documentsService = {
      saveCareerStrategyReport: jest.fn().mockResolvedValue({
        storageProvider: 'local',
        storageKey: 'mock-key.md',
        webViewUrl: 'file:///data/mock-key.md',
      }),
    };

    const mockLlmHarness = {
      generateStructured: jest.fn().mockResolvedValue({
        pitchMarkdown: 'Tailored 2-paragraph pitch',
        keyStrengths: ['TypeScript', 'Distributed Systems'],
      }),
      providerName: 'gemini',
      modelName: 'gemini-2.0-flash',
    };

    const module: TestingModule = await Test.createTestingModule({
      controllers: [JobsController],
      providers: [
        { provide: JobRepository, useValue: jobRepository },
        { provide: RankingService, useValue: rankingService },
        { provide: PreferencesRepository, useValue: preferencesRepository },
        { provide: PrismaService, useValue: prisma },
        { provide: DocumentsService, useValue: documentsService },
        { provide: LlmHarness, useValue: mockLlmHarness },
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

      prisma.userProfile.findUnique.mockResolvedValue({
        id: 'user-abc',
        headline: 'Senior Fullstack Engineer',
        bio: 'Passionate builder',
        user: {
          documents: [{ extractedText: '10 years experience with TypeScript and NestJS' }],
          experiences: [{ notes: 'Led core backend platform' }],
        },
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
        rankingError: null,
        message: 'Job saved and ranked successfully',
      });
    });

    it('should return rankingError and not save score when rankingService fails', async () => {
      prisma.userProfile.findUnique.mockResolvedValue(null);
      jobRepository.upsertJob.mockResolvedValue({
        record: {
          id: 'job-err-1',
          title: 'Associate - Full Stack Developer',
          company: 'Bain & Company',
          canonicalUrl: 'https://bain.com/careers/107186',
          applyUrl: null,
          ownerUserId: 'user-abc',
        } as any,
        isNew: true,
      });

      rankingService.rankJob.mockRejectedValueOnce(
        new Error(
          'Gemini request failed (503): This model is currently experiencing high demand. Spikes in demand are usually temporary. Please try again later.',
        ),
      );

      const response = await controller.ingestUserJob('user-abc', {
        canonicalUrl: 'https://bain.com/careers/107186',
        title: 'Associate - Full Stack Developer',
        company: 'Bain & Company',
      });

      expect(response.success).toBe(false);
      expect(response.ranking).toBeNull();
      expect(response.rankingError).toBe(
        'Gemini request failed (503): This model is currently experiencing high demand. Spikes in demand are usually temporary. Please try again later.',
      );
      expect(response.message).toContain('AI ranking failed');
      expect(jobRepository.saveScore).not.toHaveBeenCalled();
    });

    it('should return quotaExceeded: true when LlmQuotaExceededError is thrown', async () => {
      const resetAt = new Date(Date.now() + 54000000);
      jobRepository.upsertJob.mockResolvedValueOnce({
        record: {
          id: 'job-quota',
          title: 'Staff Engineer',
          company: 'Acme',
          canonicalUrl: 'https://example.com/job',
          applyUrl: null,
          ownerUserId: 'user-abc',
        } as any,
        isNew: true,
      });

      rankingService.rankJob.mockRejectedValueOnce(
        new LlmQuotaExceededError(
          'Gemini quota exceeded',
          'gemini',
          'gemini-3.5-flash-lite',
          resetAt,
          54000000,
        ),
      );

      const response = await controller.ingestUserJob('user-abc', {
        canonicalUrl: 'https://example.com/job',
        title: 'Staff Engineer',
        company: 'Acme',
      });

      expect(response.success).toBe(false);
      expect(response.ranking).toBeNull();
      expect(response.quotaExceeded).toBe(true);
      expect(response.quotaResetAt).toBe(resetAt.toISOString());
      expect(response.message).toContain('Daily AI ranking quota reached');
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

    it('should not false-match another job whose URL shares the queried URL prefix', async () => {
      prisma.job.findFirst
        .mockResolvedValueOnce(null) // dedup key miss
        .mockResolvedValueOnce(null); // exact canonicalUrl miss
      prisma.job.findMany.mockResolvedValueOnce([
        {
          id: 'job-longer',
          title: 'Other Role',
          company: 'Acme',
          canonicalUrl: 'https://acme.com/jobs/1234',
          applyUrl: null,
          ownerUserId: 'user-abc',
          scores: [],
        },
      ]);

      const res = await controller.lookupJob('user-abc', 'https://acme.com/jobs/12');
      expect(res.exists).toBe(false);
      expect(res.job).toBeNull();
      expect(prisma.job.findFirst).toHaveBeenLastCalledWith(
        expect.objectContaining({
          where: expect.not.objectContaining({
            canonicalUrl: expect.objectContaining({ contains: expect.anything() }),
          }),
        }),
      );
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

  describe('getFeedbackConfig', () => {
    const originalSlackUrl = process.env.SLACK_WEBHOOK_URL;

    afterEach(() => {
      process.env.SLACK_WEBHOOK_URL = originalSlackUrl;
    });

    it('should return enabled: false when SLACK_WEBHOOK_URL is unset', () => {
      delete process.env.SLACK_WEBHOOK_URL;
      const res = controller.getFeedbackConfig();
      expect(res.enabled).toBe(false);
    });

    it('should return enabled: true when SLACK_WEBHOOK_URL is set', () => {
      process.env.SLACK_WEBHOOK_URL = 'https://hooks.slack.com/services/mock/webhook';
      const res = controller.getFeedbackConfig();
      expect(res.enabled).toBe(true);
    });
  });

  describe('reportMissedJob', () => {
    const originalSlackUrl = process.env.SLACK_WEBHOOK_URL;

    beforeEach(() => {
      process.env.SLACK_WEBHOOK_URL = 'https://hooks.slack.com/services/mock/webhook';
      prisma.missedJobReport = {
        create: jest.fn().mockResolvedValue({ id: 'report-123' }),
      };
    });

    afterEach(() => {
      process.env.SLACK_WEBHOOK_URL = originalSlackUrl;
    });

    it('should throw BadRequestException if Slack webhook is not configured', async () => {
      delete process.env.SLACK_WEBHOOK_URL;
      await expect(
        controller.reportMissedJob({
          url: 'https://careers.example.com/job/42',
        }),
      ).rejects.toThrow(
        'Reporting missed jobs is disabled because Slack integration is not configured',
      );
    });

    it('should log and process missed job report successfully when Slack is configured', async () => {
      const res = await controller.reportMissedJob(
        {
          url: 'https://careers.example.com/job/42',
          title: 'Senior Systems Engineer',
          message: 'Apply button is in an iframe',
          metadata: { reasons: ['No apply button'], confidence: 20 },
        },
        'user-123',
        'tester@example.com',
      );

      expect(res.success).toBe(true);
      expect(res.message).toContain('notified');
    });

    it('should reject invalid url with validation error', async () => {
      await expect(
        controller.reportMissedJob({
          url: 'not-a-valid-url',
        }),
      ).rejects.toThrow();
    });
  });

  describe('submitJobFeedback', () => {
    const originalSlackUrl = process.env.SLACK_WEBHOOK_URL;

    beforeEach(() => {
      process.env.SLACK_WEBHOOK_URL = 'https://hooks.slack.com/services/mock/webhook';
    });

    afterEach(() => {
      process.env.SLACK_WEBHOOK_URL = originalSlackUrl;
    });

    it('should throw BadRequestException if Slack webhook is not configured', async () => {
      delete process.env.SLACK_WEBHOOK_URL;
      await expect(
        controller.submitJobFeedback('user-abc', 'user@example.com', {
          jobId: 'job-123',
          feedback: 'Score too low',
          pageMarkdown: '# Markdown',
        }),
      ).rejects.toThrow('Feedback is disabled because Slack integration is not configured');
    });

    it('should save feedback in sqlite schema and return success when Slack is configured', async () => {
      prisma.job.findUnique.mockResolvedValue({
        id: 'job-123',
        title: 'Backend Engineer',
        company: 'Stripe',
        canonicalUrl: 'https://stripe.com/jobs/123',
      });
      prisma.jobFeedback.create.mockResolvedValue({
        id: 'feedback-1',
        userId: 'user-abc',
        jobId: 'job-123',
        feedback: 'Score too low',
        pageMarkdown: '# Backend Engineer',
      });

      const res = await controller.submitJobFeedback('user-abc', 'user@example.com', {
        jobId: 'job-123',
        feedback: 'Score was too low for my experience',
        pageMarkdown: '# Backend Engineer at Stripe\n\nJob details...',
      });

      expect(res.success).toBe(true);
      expect(prisma.jobFeedback.create).toHaveBeenCalledWith({
        data: {
          userId: 'user-abc',
          jobId: 'job-123',
          feedback: 'Score was too low for my experience',
          pageMarkdown: '# Backend Engineer at Stripe\n\nJob details...',
          domSnapshot: null,
        },
      });
    });

    it('should save domSnapshot when provided in feedback', async () => {
      prisma.job.findUnique.mockResolvedValue({
        id: 'job-123',
        title: 'Backend Engineer',
        company: 'Stripe',
        canonicalUrl: 'https://stripe.com/jobs/123',
      });
      prisma.jobFeedback.create.mockResolvedValue({
        id: 'feedback-2',
        userId: 'user-abc',
        jobId: 'job-123',
        feedback: 'Score was accurate',
        pageMarkdown: '# Backend Engineer',
      });

      const res = await controller.submitJobFeedback('user-abc', 'user@example.com', {
        jobId: 'job-123',
        feedback: 'Score was accurate',
        pageMarkdown: '# Backend Engineer at Stripe\n\nJob details...',
        domSnapshot: {
          htmlSnippet: '<main>Job content</main>',
          pageUrl: 'https://stripe.com/jobs/123',
          detectedHeadings: ['Responsibilities'],
          capturedAt: '2026-11-06T00:00:00.000Z',
        },
      });

      expect(res.success).toBe(true);
      expect(prisma.jobFeedback.create).toHaveBeenCalledWith({
        data: {
          userId: 'user-abc',
          jobId: 'job-123',
          feedback: 'Score was accurate',
          pageMarkdown: '# Backend Engineer at Stripe\n\nJob details...',
          domSnapshot: JSON.stringify({
            htmlSnippet: '<main>Job content</main>',
            pageUrl: 'https://stripe.com/jobs/123',
            detectedHeadings: ['Responsibilities'],
            capturedAt: '2026-11-06T00:00:00.000Z',
          }),
        },
      });
    });

    it('should reject empty feedback with validation error', async () => {
      await expect(
        controller.submitJobFeedback('user-abc', 'user@example.com', {
          jobId: 'job-123',
          feedback: '',
          pageMarkdown: '# Markdown',
        }),
      ).rejects.toThrow();
    });

    it('should throw NotFoundException when jobId does not exist instead of hitting FK error', async () => {
      prisma.job.findUnique.mockResolvedValue(null);

      await expect(
        controller.submitJobFeedback('user-abc', 'user@example.com', {
          jobId: 'missing-job-id',
          feedback: 'Could not rank',
          pageMarkdown: '# Markdown',
        }),
      ).rejects.toThrow('Job with ID "missing-job-id" not found');
      expect(prisma.jobFeedback.create).not.toHaveBeenCalled();
    });
  });

  describe('Application Tracking (CORE-002)', () => {
    it('should list tracked applications for user', async () => {
      const mockApps = [
        { id: 'app-1', userId: 'user-abc', jobId: 'job-1', status: 'SAVED', job: {} },
      ];
      prisma.jobApplication.findMany.mockResolvedValue(mockApps);

      const res = await controller.getApplications('user-abc', 'SAVED');

      expect(res).toEqual(mockApps);
      expect(prisma.jobApplication.findMany).toHaveBeenCalledWith({
        where: { userId: 'user-abc', status: 'SAVED' },
        include: { job: true },
        orderBy: { updatedAt: 'desc' },
      });
    });

    it('should track application and upsert record', async () => {
      prisma.job.findUnique.mockResolvedValue({ id: 'job-1', title: 'Engineer' });
      prisma.jobApplication.upsert.mockResolvedValue({
        id: 'app-1',
        userId: 'user-abc',
        jobId: 'job-1',
        status: 'APPLIED',
      });

      const res = await controller.trackApplication('user-abc', {
        jobId: 'job-1',
        status: 'APPLIED',
        notes: 'Applied on website',
      });

      expect(res.status).toBe('APPLIED');
      expect(prisma.jobApplication.upsert).toHaveBeenCalled();
    });

    it('supports VIEWED status without downgrading existing APPLIED applications', async () => {
      prisma.job.findUnique.mockResolvedValue({ id: 'job-1', title: 'Engineer' });
      const appliedApp = {
        id: 'app-1',
        userId: 'user-abc',
        jobId: 'job-1',
        status: 'APPLIED',
        appliedAt: new Date('2026-12-01T10:00:00Z'),
        job: { id: 'job-1', title: 'Engineer' },
      };
      prisma.jobApplication.findUnique.mockResolvedValue(appliedApp);

      const res = await controller.trackApplication('user-abc', {
        jobId: 'job-1',
        status: 'VIEWED' as any,
      });

      expect(res.status).toBe('APPLIED');
      expect(prisma.jobApplication.upsert).not.toHaveBeenCalled();
    });

    it('should update tracked application status and notes', async () => {
      prisma.jobApplication.findUnique.mockResolvedValue({
        id: 'app-1',
        userId: 'user-abc',
        jobId: 'job-1',
        status: 'SAVED',
      });
      prisma.jobApplication.update.mockResolvedValue({
        id: 'app-1',
        userId: 'user-abc',
        jobId: 'job-1',
        status: 'INTERVIEWING',
      });

      const res = await controller.updateApplication('user-abc', 'app-1', {
        status: 'INTERVIEWING',
        notes: 'Screen call scheduled',
      });

      expect(res.status).toBe('INTERVIEWING');
    });

    it('should delete tracked application', async () => {
      prisma.jobApplication.findUnique.mockResolvedValue({
        id: 'app-1',
        userId: 'user-abc',
      });
      prisma.jobApplication.delete.mockResolvedValue({ id: 'app-1' });

      const res = await controller.deleteApplication('user-abc', 'app-1');

      expect(res.success).toBe(true);
      expect(prisma.jobApplication.delete).toHaveBeenCalledWith({ where: { id: 'app-1' } });
    });
  });

  describe('AI Tailored Pitch Engine (CORE-003)', () => {
    it('should synthesize tailored pitch using LlmHarness', async () => {
      prisma.job.findUnique.mockResolvedValue({
        id: 'job-1',
        title: 'Principal Backend Architect',
        company: 'Stripe',
        description: 'Lead next generation payments engine',
      });

      prisma.userProfile.findUnique.mockResolvedValue({
        id: 'user-abc',
        name: 'Alex Developer',
        headline: 'Staff Engineer',
        user: {
          documents: [{ extractedText: 'Extracted CV text with 12 years backend engineering' }],
          experiences: [{ notes: 'Reduced latency by 40%' }],
        },
      });

      const res = await controller.tailorPitch('user-abc', 'job-1');

      expect(res.jobId).toBe('job-1');
      expect(res.pitchMarkdown).toBe('Tailored 2-paragraph pitch');
      expect(res.keyStrengths).toEqual(['TypeScript', 'Distributed Systems']);
    });
  });

  describe('Security & Switch Contract', () => {
    it('blocks submitJobFeedback when job belongs to a different ownerUserId', async () => {
      prisma.job.findUnique.mockResolvedValue({
        id: 'job-private',
        ownerUserId: 'victim-user',
        title: 'Secret Role',
        company: 'Acme',
        canonicalUrl: 'https://acme.com/jobs/1',
      });

      await expect(
        controller.submitJobFeedback('attacker-user', 'attacker@example.com', {
          jobId: 'job-private',
          feedback: 'Trying to access',
          pageMarkdown: '# Content',
        }),
      ).rejects.toThrow(ForbiddenException);
    });

    it('blocks trackApplication when job belongs to a different ownerUserId', async () => {
      prisma.job.findUnique.mockResolvedValue({
        id: 'job-private',
        ownerUserId: 'victim-user',
      });

      await expect(
        controller.trackApplication('attacker-user', {
          jobId: 'job-private',
          status: 'SAVED',
        }),
      ).rejects.toThrow(ForbiddenException);
    });

    it('blocks tailorPitch when job belongs to a different ownerUserId', async () => {
      prisma.job.findUnique.mockResolvedValue({
        id: 'job-private',
        ownerUserId: 'victim-user',
      });

      await expect(controller.tailorPitch('attacker-user', 'job-private')).rejects.toThrow(
        ForbiddenException,
      );
    });

    it('exposes GET /jobs/missed-job/:id guarded by Switch API key or admin role', async () => {
      const configMock = {
        get: jest.fn((key: string) =>
          key === 'SWITCH_API_KEY' ? 'switch-secret-key-32-chars!' : undefined,
        ),
      } as unknown as ConfigService<any, true>;

      const mod = await Test.createTestingModule({
        controllers: [JobsController],
        providers: [
          { provide: JobRepository, useValue: jobRepository },
          { provide: RankingService, useValue: rankingService },
          { provide: PreferencesRepository, useValue: preferencesRepository },
          { provide: PrismaService, useValue: prisma },
          { provide: DocumentsService, useValue: { saveCareerStrategyReport: jest.fn() } },
          { provide: LlmHarness, useValue: { generateStructured: jest.fn() } },
          { provide: ConfigService, useValue: configMock },
        ],
      }).compile();
      const ctrl = mod.get(JobsController);

      prisma.missedJobReport.findUnique.mockResolvedValue({
        id: 'report-1',
        url: 'https://jobs.acme.com/123',
        domain: 'jobs.acme.com',
        title: 'Backend Engineer',
        message: 'Missed salary',
        domSnapshot: JSON.stringify({
          htmlSnippet: '<main>Hi</main>',
          pageUrl: 'https://jobs.acme.com/123',
        }),
        status: 'REPORTED',
        createdAt: new Date('2026-12-01T00:00:00Z'),
      });

      await expect(
        (ctrl as any).getMissedJobReport('report-1', undefined, undefined),
      ).rejects.toThrow(UnauthorizedException);

      await expect(
        (ctrl as any).getMissedJobReport('report-1', 'wrong-key', { id: 'u1', role: 'user' }),
      ).rejects.toThrow(ForbiddenException);

      const report = await (ctrl as any).getMissedJobReport(
        'report-1',
        'switch-secret-key-32-chars!',
        undefined,
      );
      expect(report.id).toBe('report-1');
      expect(report.domSnapshot).toEqual({
        htmlSnippet: '<main>Hi</main>',
        pageUrl: 'https://jobs.acme.com/123',
      });
    });
  });
});
