import { Injectable } from '@nestjs/common';
import { PrismaService } from '../storage/prisma.service';
import { JobRepository, FindJobsOptions, FindRankedJobsOptions } from './jobs.repository';
import {
  NormalizedJob,
  JobRecord,
  RankedJobRecord,
  JobDetailResponse,
  JobWorkspaceSummary,
  ApplicationStatus,
} from '@next-opportunity/shared-types';
import { buildDeduplicationKey, toJobRecord } from './job-deduplication';
import {
  extractSalaryFromText,
  inferSeniority,
  inferWorkMode,
  stripHtml,
} from '../common/text-utils';
import { RankingResult } from '../ranking/contracts/ranking-provider';
import { resolveRankingVerdict } from '../ranking/verdict.util';

/**
 * Prisma-backed implementation of JobRepository.
 * Handles upsert-by-deduplication-key and updates lastSeenAt on re-discovery.
 */
@Injectable()
export class PrismaJobRepository implements JobRepository {
  constructor(private readonly prisma: PrismaService) {}

  async upsertJob(job: NormalizedJob): Promise<{ record: JobRecord; isNew: boolean }> {
    const cleanDescription = job.description ? stripHtml(job.description) : null;
    const resolvedWorkMode =
      job.workMode ?? inferWorkMode(job.location, job.title, undefined, cleanDescription);
    const resolvedSeniority = job.seniority ?? inferSeniority(job.title, cleanDescription);
    const resolvedSalary = job.rawSalary ?? extractSalaryFromText(cleanDescription);

    const normalizedInput: NormalizedJob = {
      ...job,
      description: cleanDescription,
      workMode: resolvedWorkMode,
      seniority: resolvedSeniority,
      rawSalary: resolvedSalary,
    };

    const deduplicationKey = buildDeduplicationKey(normalizedInput);

    const existing = await this.prisma.job.findUnique({
      where: { deduplicationKey },
    });

    if (existing) {
      // Update lastSeenAt and backfill/clean description and missing metadata
      const updated = await this.prisma.job.update({
        where: { deduplicationKey },
        data: {
          lastSeenAt: new Date(),
          ...(normalizedInput.applyUrl ? { applyUrl: normalizedInput.applyUrl } : {}),
          ...(normalizedInput.description ? { description: normalizedInput.description } : {}),
          ...(normalizedInput.rawSalary ? { rawSalary: normalizedInput.rawSalary } : {}),
          ...(!existing.workMode && normalizedInput.workMode
            ? { workMode: normalizedInput.workMode }
            : {}),
          ...(!existing.seniority && normalizedInput.seniority
            ? { seniority: normalizedInput.seniority }
            : {}),
        },
      });
      return { record: toJobRecord(updated), isNew: false };
    }

    const created = await this.prisma.job.create({
      data: {
        sourceId: normalizedInput.sourceId,
        sourceJobId: normalizedInput.sourceJobId,
        ownerUserId: normalizedInput.ownerUserId ?? null,
        deduplicationKey,
        canonicalUrl: normalizedInput.canonicalUrl,
        applyUrl: normalizedInput.applyUrl ?? null,
        rawSalary: normalizedInput.rawSalary ?? null,
        company: normalizedInput.company,
        title: normalizedInput.title,
        description: normalizedInput.description,
        location: normalizedInput.location,
        workMode: normalizedInput.workMode,
        employmentType: normalizedInput.employmentType,
        seniority: normalizedInput.seniority,
        postedAt: normalizedInput.postedAt,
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
      take: Math.max(1, Math.min(limit, 200)), // Hard cap to prevent accidental full-table dumps
      skip: Math.max(0, offset),
      orderBy: { firstSeenAt: 'desc' },
    });
    return rows.map(toJobRecord);
  }

  async findUnranked(limit: number, userId?: string): Promise<JobRecord[]> {
    const capped = Math.max(1, Math.min(limit, 100));
    const rows = await this.prisma.job.findMany({
      where: userId
        ? {
            OR: [{ ownerUserId: userId }, { ownerUserId: null }],
            scores: { none: { userId } },
          }
        : {
            scores: { none: {} },
          },
      take: capped,
      orderBy: { firstSeenAt: 'desc' },
    });
    return rows.map(toJobRecord);
  }

  async findScoredJobIdsForUser(jobIds: string[], userId?: string): Promise<Set<string>> {
    if (jobIds.length === 0) {
      return new Set();
    }
    const rows = await this.prisma.jobScore.findMany({
      where: {
        jobId: { in: jobIds },
        userId: userId ?? null,
      },
      select: { jobId: true },
    });
    return new Set(rows.map((r) => r.jobId));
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
      verdict: result.verdict ?? resolveRankingVerdict(result.score),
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
    const cappedLimit = Math.max(1, Math.min(limit, 100));
    const safeOffset = Math.max(0, offset);

    const rows = await this.prisma.jobScore.findMany({
      where: {
        ...(userId ? { userId } : {}),
        job: {
          OR: [{ ownerUserId: null }, ...(userId ? [{ ownerUserId: userId }] : [])],
        },
      },
      include: {
        job: true,
      },
      orderBy: [{ scoredAt: 'desc' }, { score: 'desc' }],
      take: Math.min(Math.max((safeOffset + cappedLimit) * 3, 200), 1000),
    });

    const latestByJob = new Map<string, (typeof rows)[number]>();
    for (const row of rows) {
      const prev = latestByJob.get(row.jobId);
      if (!prev || new Date(row.scoredAt).getTime() > new Date(prev.scoredAt).getTime()) {
        latestByJob.set(row.jobId, row);
      }
    }

    let deduped = Array.from(latestByJob.values());
    if (minScore !== undefined) {
      deduped = deduped.filter((row) => row.score >= minScore);
    }
    deduped.sort((a, b) => b.score - a.score || b.scoredAt.getTime() - a.scoredAt.getTime());

    return deduped
      .slice(safeOffset, safeOffset + cappedLimit)
      .map((row) => this.mapScoreRowToRankedRecord(row, toJobRecord(row.job)));
  }

  async findDetailById(id: string, userId: string): Promise<JobDetailResponse | null> {
    const jobRow = await this.prisma.job.findFirst({
      where: {
        id,
        OR: [{ ownerUserId: userId }, { ownerUserId: null }],
      },
    });
    if (!jobRow) {
      return null;
    }

    const jobRecord = toJobRecord(jobRow);

    const [scoreRow, appRow, dossierDocs] = await Promise.all([
      this.prisma.jobScore.findFirst({
        where: { jobId: id, userId },
        orderBy: { scoredAt: 'desc' },
      }),
      this.prisma.jobApplication.findUnique({
        where: { userId_jobId: { userId, jobId: id } },
      }),
      this.prisma.userDocument.findMany({
        where: { userId, type: 'workspace_dossier' },
        orderBy: { updatedAt: 'desc' },
      }),
    ]);

    const matchedWorkspaceDoc = dossierDocs.find((doc) => {
      try {
        const meta = JSON.parse(doc.storageMetadata || '{}') as { jobId?: string };
        return meta.jobId === id;
      } catch {
        return false;
      }
    });

    let workspace: JobWorkspaceSummary | null = null;
    if (matchedWorkspaceDoc) {
      let files: JobWorkspaceSummary['files'] = undefined;
      try {
        const meta = JSON.parse(matchedWorkspaceDoc.storageMetadata || '{}') as {
          files?: JobWorkspaceSummary['files'];
        };
        files = meta.files;
      } catch {
        files = undefined;
      }
      workspace = {
        status: 'created',
        storageProvider: matchedWorkspaceDoc.storageProvider,
        folderName: matchedWorkspaceDoc.title,
        webViewUrl: matchedWorkspaceDoc.webViewUrl ?? null,
        files,
      };
    }

    return {
      job: jobRecord,
      ranking: scoreRow ? this.mapScoreRowToRankedRecord(scoreRow, jobRecord) : null,
      application: appRow
        ? {
            id: appRow.id,
            userId: appRow.userId,
            jobId: appRow.jobId,
            status: appRow.status as ApplicationStatus,
            appliedAt: appRow.appliedAt,
            notes: appRow.notes,
            createdAt: appRow.createdAt,
            updatedAt: appRow.updatedAt,
            job: jobRecord,
          }
        : null,
      workspace,
    };
  }

  private mapScoreRowToRankedRecord(
    row: {
      id: string;
      jobId: string;
      userId: string | null;
      score: number;
      coarseScore: number | null;
      verdict: string | null;
      explanation: string;
      matchedSkills: string;
      missingSkills: string;
      suggestedFilename: string | null;
      reportMarkdown: string | null;
      reportStorageProvider: string | null;
      reportStorageKey: string | null;
      reportWebViewUrl: string | null;
      breakdown: string | null;
      rankingVersion: string;
      scoredAt: Date;
    },
    jobRecord: JobRecord,
  ): RankedJobRecord {
    return {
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
      job: jobRecord,
    };
  }

  async count(): Promise<number> {
    return this.prisma.job.count();
  }
}
