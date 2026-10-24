import { Injectable } from '@nestjs/common';
import { PrismaService } from '../storage/prisma.service';
import { JobRepository, FindJobsOptions } from './jobs.repository';
import { NormalizedJob, JobRecord } from '../common/types';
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
        data: { lastSeenAt: new Date() },
      });
      return { record: toJobRecord(updated), isNew: false };
    }

    const created = await this.prisma.job.create({
      data: {
        sourceId: job.sourceId,
        sourceJobId: job.sourceJobId,
        deduplicationKey,
        canonicalUrl: job.canonicalUrl,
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

  async findById(id: string): Promise<JobRecord | null> {
    const row = await this.prisma.job.findUnique({ where: { id } });
    return row ? toJobRecord(row) : null;
  }

  async findAll(options: FindJobsOptions = {}): Promise<JobRecord[]> {
    const { limit = 50, offset = 0, sourceId } = options;
    const rows = await this.prisma.job.findMany({
      where: sourceId ? { sourceId } : undefined,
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

  async saveScore(jobId: string, result: RankingResult): Promise<void> {
    await this.prisma.jobScore.create({
      data: {
        jobId,
        score: result.score,
        explanation: result.explanation,
        matchedSkills: JSON.stringify(result.matchedSkills),
        missingSkills: JSON.stringify(result.missingSkills),
        rankingVersion: result.rankingVersion,
      },
    });
  }

  async count(): Promise<number> {
    return this.prisma.job.count();
  }
}
