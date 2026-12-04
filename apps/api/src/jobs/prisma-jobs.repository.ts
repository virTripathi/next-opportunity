import { Injectable } from '@nestjs/common';
import { PrismaService } from '../storage/prisma.service';
import { JobRepository, FindJobsOptions, FindRankedJobsOptions } from './jobs.repository';
import { NormalizedJob, JobRecord, RankedJobRecord } from '@next-opportunity/shared-types';
import { buildDeduplicationKey, toJobRecord } from './job-deduplication';
import { RankingResult } from '../ranking/contracts/ranking-provider';

/**
 * Prisma-backed implementation of JobRepository.
 * Handles upsert-by-deduplication-key and updates lastSeenAt on re-discovery.
 */
@Injectable()
export class PrismaJobRepository implements JobRepository {
  constructor(private readonly prisma: PrismaService) {}

  async upsertJob(job: NormalizedJob): Promise<{ record: JobRecord; isNew: boolean }> {
    const deduplicationKey = buildDeduplicationKey(job);

    const existing = await this.prisma.job.findUnique({
      where: { deduplicationKey },
    });

    if (existing) {
      // Update lastSeenAt to indicate the job is still active
      const updated = await this.prisma.job.update({
        where: { deduplicationKey },
        data: {
          lastSeenAt: new Date(),
          ...(job.applyUrl ? { applyUrl: job.applyUrl } : {}),
          ...(job.description ? { description: job.description } : {}),
          ...(job.rawSalary ? { rawSalary: job.rawSalary } : {}),
        },
      });
      return { record: toJobRecord(updated), isNew: false };
    }

    const created = await this.prisma.job.create({
      data: {
        sourceId: job.sourceId,
        sourceJobId: job.sourceJobId,
        ownerUserId: job.ownerUserId ?? null,
        deduplicationKey,
        canonicalUrl: job.canonicalUrl,
        applyUrl: job.applyUrl ?? null,
        rawSalary: job.rawSalary ?? null,
        company: job.company,
        title: job.title,
        description: job.description,
        location: job.location,
        workMode: job.workMode,
        employmentType: job.employmentType,
        seniority: job.seniority,
        postedAt: job.postedAt,
      },
    });

    return { record: toJobRecord(created), isNew: true };
  }

  async findById(id: string, userId?: string): Promise<JobRecord | null> {
    const row = userId
      ? await this.prisma.job.findFirst({
          where: {
            id,
            OR: [{ ownerUserId: userId }, { ownerUserId: null }],
          },
        })
      : await this.prisma.job.findUnique({ where: { id } });
    return row ? toJobRecord(row) : null;
  }

  async findAll(options: FindJobsOptions = {}): Promise<JobRecord[]> {
    const { limit = 50, offset = 0, sourceId, userId } = options;
    const where: Record<string, unknown> = {};
    if (sourceId) {
      where.sourceId = sourceId;
    }
    if (userId) {
      where.OR = [{ ownerUserId: userId }, { ownerUserId: null }];
    }
    const rows = await this.prisma.job.findMany({
      where: Object.keys(where).length > 0 ? where : undefined,
      take: Math.min(limit, 200), // Hard cap to prevent accidental full-table dumps
      skip: offset,
      orderBy: { firstSeenAt: 'desc' },
    });
    return rows.map(toJobRecord);
  }

  async findUnranked(limit: number): Promise<JobRecord[]> {
    const rows = await this.prisma.job.findMany({
      where: {
        scores: {
          none: {},
        },
      },
      take: Math.min(limit, 100),
      orderBy: { firstSeenAt: 'desc' },
    });
    return rows.map(toJobRecord);
  }

  async saveScore(
    jobId: string,
    result: RankingResult,
    userId?: string,
    coarseScore?: number,
  ): Promise<void> {
    const existing = await this.prisma.jobScore.findFirst({
      where: {
        jobId,
        userId: userId ?? null,
        rankingVersion: result.rankingVersion,
      },
    });

    const scoreData = {
      score: result.score,
      verdict:
        result.verdict ??
        (result.score >= 0.75 ? 'PRIORITIZE' : result.score >= 0.5 ? 'APPLY' : 'SKIP'),
      explanation: result.explanation,
      matchedSkills: JSON.stringify(result.matchedSkills),
      missingSkills: JSON.stringify(result.missingSkills),
      suggestedFilename: result.suggestedFilename ?? null,
      reportMarkdown: result.reportMarkdown ?? null,
      reportStorageProvider: result.reportStorageProvider ?? null,
      reportStorageKey: result.reportStorageKey ?? null,
      reportWebViewUrl: result.reportWebViewUrl ?? null,
      coarseScore: coarseScore ?? null,
      breakdown: result.breakdown ? JSON.stringify(result.breakdown) : null,
      scoredAt: new Date(),
    };

    if (existing) {
      await this.prisma.jobScore.update({
        where: { id: existing.id },
        data: scoreData,
      });
    } else {
      await this.prisma.jobScore.create({
        data: {
          jobId,
          userId: userId ?? null,
          rankingVersion: result.rankingVersion,
          ...scoreData,
        },
      });
    }
  }

  async findRanked(options: FindRankedJobsOptions = {}): Promise<RankedJobRecord[]> {
    const { userId, minScore, limit = 50, offset = 0 } = options;

    const rows = await this.prisma.jobScore.findMany({
      where: {
        ...(userId
          ? {
              OR: [{ userId }, { userId: null }],
            }
          : {}),
        ...(minScore !== undefined ? { score: { gte: minScore } } : {}),
        job: {
          OR: [{ ownerUserId: null }, ...(userId ? [{ ownerUserId: userId }] : [])],
        },
      },
      include: {
        job: true,
      },
      orderBy: { score: 'desc' },
      take: Math.min(limit, 100),
      skip: offset,
    });

    return rows.map((row) => ({
      id: row.id,
      jobId: row.jobId,
      userId: row.userId,
      score: row.score,
      coarseScore: row.coarseScore,
      verdict: row.verdict ?? null,
      explanation: row.explanation,
      matchedSkills: JSON.parse(row.matchedSkills || '[]'),
      missingSkills: JSON.parse(row.missingSkills || '[]'),
      suggestedFilename: row.suggestedFilename ?? null,
      reportMarkdown: row.reportMarkdown ?? null,
      reportStorageProvider: row.reportStorageProvider ?? null,
      reportStorageKey: row.reportStorageKey ?? null,
      reportWebViewUrl: row.reportWebViewUrl ?? null,
      breakdown: row.breakdown ? JSON.parse(row.breakdown) : null,
      rankingVersion: row.rankingVersion,
      scoredAt: row.scoredAt,
      job: toJobRecord(row.job),
    }));
  }

  async count(): Promise<number> {
    return this.prisma.job.count();
  }
}
