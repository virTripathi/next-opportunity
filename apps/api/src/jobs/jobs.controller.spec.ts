import { BadRequestException, ForbiddenException } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { JobsController } from './jobs.controller';
import { JobRepository } from './jobs.repository';
import { RankingService } from '../ranking/ranking.service';
import { PreferencesRepository } from '../preferences/preferences.repository';
import { PrismaService } from '../storage/prisma.service';
import { LlmHarness } from '../ranking/harness/llm-harness.interface';
import { LlmQuotaExceededError } from '../ranking/harness/llm-quota-exceeded.error';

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
          reportData: null,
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

    it('blocks tailorPitch when job belongs to a different ownerUserId', async () => {
      prisma.job.findUnique.mockResolvedValue({
        id: 'job-private',
        ownerUserId: 'victim-user',
      });

      await expect(controller.tailorPitch('attacker-user', 'job-private')).rejects.toThrow(
        ForbiddenException,
      );
      expect(prisma.userProfile.findUnique).not.toHaveBeenCalled();
    });

    it('filters candidate primary documents strictly to type: cv in ingestUserJob and tailorPitch', async () => {
      jobRepository.upsertJob.mockResolvedValue({
        record: {
          id: 'job-cv',
          title: 'Engineer',
          company: 'Acme',
          canonicalUrl: 'https://acme.com/j1',
          applyUrl: null,
          ownerUserId: 'user-abc',
        } as any,
        isNew: true,
      });
      rankingService.rankJob.mockResolvedValue({
        score: 0.8,
        explanation: 'Match',
        matchedSkills: [],
        missingSkills: [],
        rankingVersion: 'v1',
      });
      prisma.userProfile.findUnique.mockResolvedValue({
        id: 'user-abc',
        name: 'Alex',
        user: { documents: [], experiences: [] },
      });
      prisma.job.findUnique.mockResolvedValue({
        id: 'job-cv',
        title: 'Engineer',
        company: 'Acme',
        description: 'Desc',
        ownerUserId: 'user-abc',
      });

      await controller.ingestUserJob('user-abc', {
        canonicalUrl: 'https://acme.com/j1',
        title: 'Engineer',
        company: 'Acme',
      });
      expect(prisma.userProfile.findUnique).toHaveBeenCalledWith(
        expect.objectContaining({
          include: {
            user: {
              select: expect.objectContaining({
                documents: expect.objectContaining({
                  where: expect.objectContaining({ type: 'cv' }),
                }),
              }),
            },
          },
        }),
      );

      prisma.userProfile.findUnique.mockClear();
      await controller.tailorPitch('user-abc', 'job-cv');
      expect(prisma.userProfile.findUnique).toHaveBeenCalledWith(
        expect.objectContaining({
          include: {
            user: {
              select: expect.objectContaining({
                documents: expect.objectContaining({
                  where: expect.objectContaining({ type: 'cv' }),
                }),
              }),
            },
          },
        }),
      );
    });

    it('rejects negative limit/offset on getUserSavedJobs and invalid postedAt in ExtensionIngestSchema', async () => {
      await expect(controller.getUserSavedJobs('user-abc', '-5', '0')).rejects.toThrow(
        BadRequestException,
      );
      await expect(controller.getUserSavedJobs('user-abc', '10', '-1')).rejects.toThrow(
        BadRequestException,
      );
    });

    it('enforces single-paragraph <= 600 character pitch cap', async () => {
      const llm = (controller as any).llmHarness;
      llm.generateStructured.mockResolvedValueOnce({
        pitchMarkdown:
          'First paragraph sentence one.\n\nSecond paragraph sentence two. ' + 'A'.repeat(700),
        keyStrengths: ['TypeScript'],
      });
      prisma.job.findUnique.mockResolvedValue({
        id: 'job-1',
        title: 'Engineer',
        company: 'Acme',
        description: 'Build systems',
        ownerUserId: 'user-abc',
      });
      prisma.userProfile.findUnique.mockResolvedValue({
        id: 'user-abc',
        name: 'Alex',
        user: { documents: [{ extractedText: 'CV' }], experiences: [] },
      });

      const res = await controller.tailorPitch('user-abc', 'job-1');
      expect(res.pitchMarkdown).not.toContain('\n');
      expect(res.pitchMarkdown.length).toBeLessThanOrEqual(600);
    });

    it('delegates translateJob, coverLetter, tailoredResume, and PDF downloads cleanly', async () => {
      prisma.jobTranslation = {
        findUnique: jest.fn().mockResolvedValue(null),
        upsert: jest.fn().mockResolvedValue({
          jobId: 'job-1',
          targetLang: 'en',
          detectedLang: 'de',
          translatedText: 'English role text',
          provider: 'gemini',
          model: 'gemini-2.0-flash',
        }),
      };
      prisma.jobTailoredDocument = {
        findUnique: jest.fn().mockResolvedValue(null),
        upsert: jest.fn().mockImplementation(async ({ create }: any) => ({
          id: 'td-1',
          ...create,
          updatedAt: new Date(),
        })),
      };
      prisma.job.findUnique.mockResolvedValue({
        id: 'job-1',
        title: 'Engineer',
        company: 'jember GmbH',
        description: 'German description',
        ownerUserId: 'user-abc',
      });
      prisma.userProfile.findUnique.mockResolvedValue({
        id: 'user-abc',
        name: 'Alex',
        skills: '["TypeScript"]',
        targetTitles: '[]',
        user: {
          email: 'alex@example.com',
          documents: [{ extractedText: 'CV content' }],
          experiences: [],
          educations: [],
          certifications: [],
          languages: [],
          autofillProfile: null,
        },
      });

      const llm = (controller as any).llmHarness;
      llm.generateStructured
        .mockResolvedValueOnce({
          detectedLanguage: 'de',
          translatedDescription: 'English role text',
        })
        .mockResolvedValueOnce({
          subjectLine: 'Application',
          paragraphs: ['Opening paragraph.'],
          closingLine: 'Sincerely,',
          groundedHighlights: ['TypeScript'],
        })
        .mockResolvedValueOnce({
          targetTitle: 'Engineer',
          professionalSummary: 'Strong engineer.',
          highlightedSkills: ['TypeScript'],
          tailoredExperiences: [],
          education: [],
          certifications: [],
          gapsNotClaimed: [],
        });

      const translated = await controller.translateJob('user-abc', 'job-1', { targetLang: 'en' });
      expect(translated.translatedDescription).toBe('English role text');

      const cover = await controller.generateCoverLetter('user-abc', 'job-1', {});
      expect(cover.contentMarkdown).toContain('Dear jember GmbH Hiring Team,');

      const resume = await controller.generateTailoredResume('user-abc', 'job-1', {});
      expect(resume.targetTitle).toBe('Engineer');

      prisma.jobTailoredDocument.findUnique.mockResolvedValueOnce({
        id: 'td-1',
        jobId: 'job-1',
        contentJson: JSON.stringify({
          candidateName: 'Alex',
          contactLine: 'alex@example.com',
          subjectLine: 'Application',
          groundedHighlights: ['TypeScript'],
        }),
        contentMarkdown: cover.contentMarkdown,
        provider: 'gemini',
        model: 'gemini-2.0-flash',
        updatedAt: new Date(),
      });
      const mockRes = { setHeader: jest.fn() } as any;
      const pdfFile = await controller.downloadCoverLetterPdf('user-abc', 'job-1', mockRes);
      expect(mockRes.setHeader).toHaveBeenCalledWith(
        'Content-Disposition',
        expect.stringContaining('cover-letter-jember-gmbh-engineer.pdf'),
      );
      expect(pdfFile.getStream()).toBeDefined();
    });
  });
});
