import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../storage/prisma.service';
import { JobRepository, FindJobsOptions, FindRankedJobsOptions } from './jobs.repository';
import {
  NormalizedJob,
  JobRecord,
  RankedJobRecord,
  RankedJobsFacets,
  RankedJobsPage,
  JobDetailResponse,
  JobFeasibilityAssessment,
  JobReportData,
  ApplicationStatus,
  JobTranslationResponse,
  TailoredCoverLetterResponse,
  TailoredResumeResponse,
  CONFIRMED_SPONSORSHIP_STATUSES,
  PostedWithinWindow,
} from '@runglane/shared-types';
import { hashJobDescription } from './job-translation.service';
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
      reportData: result.reportData ? JSON.stringify(result.reportData) : null,
      feasibilityData: result.feasibility ? JSON.stringify(result.feasibility) : null,
      ...(result.inputHash !== undefined ? { inputHash: result.inputHash } : {}),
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

  private static readonly POSTED_WITHIN_MS: Record<PostedWithinWindow, number> = {
    '24h': 24 * 60 * 60 * 1000,
    '7d': 7 * 24 * 60 * 60 * 1000,
    '30d': 30 * 24 * 60 * 60 * 1000,
  };

  private buildRankedUserFilter(userId?: string): Prisma.Sql {
    return userId
      ? Prisma.sql`js."userId" = ${userId} AND (j."ownerUserId" IS NULL OR j."ownerUserId" = ${userId})`
      : Prisma.sql`j."ownerUserId" IS NULL`;
  }

  private buildConfirmedSponsorPredicate(): Prisma.Sql {
    return Prisma.sql`
      CASE
        WHEN "feasibilityData" IS NOT NULL AND left("feasibilityData", 1) = '{'
        THEN ("feasibilityData"::jsonb -> 'sponsorship' ->> 'status') IN (${Prisma.join([...CONFIRMED_SPONSORSHIP_STATUSES])})
        ELSE false
      END
    `;
  }

  async findRanked(options: FindRankedJobsOptions = {}): Promise<RankedJobsPage> {
    const {
      userId,
      minScore,
      workModes,
      seniority,
      postedWithin,
      confirmedSponsorOnly,
      limit = 50,
      offset = 0,
    } = options;
    const cappedLimit = Math.max(1, Math.min(limit, 100));
    const safeOffset = Math.max(0, offset);

    const userFilter = this.buildRankedUserFilter(userId);

    const filterConditions: Prisma.Sql[] = [];
    if (minScore !== undefined) {
      filterConditions.push(Prisma.sql`"score" >= ${minScore}::double precision`);
    }
    if (workModes && workModes.length > 0) {
      filterConditions.push(Prisma.sql`"workMode" IN (${Prisma.join(workModes)})`);
    }
    if (seniority && seniority.length > 0) {
      filterConditions.push(Prisma.sql`"seniority" IN (${Prisma.join(seniority)})`);
    }
    if (postedWithin) {
      const cutoff = new Date(Date.now() - PrismaJobRepository.POSTED_WITHIN_MS[postedWithin]);
      filterConditions.push(Prisma.sql`"postedAt" >= ${cutoff}`);
    }
    if (confirmedSponsorOnly) {
      filterConditions.push(this.buildConfirmedSponsorPredicate());
    }
    const whereFiltered =
      filterConditions.length > 0
        ? Prisma.sql`WHERE ${Prisma.join(filterConditions, ' AND ')}`
        : Prisma.empty;

    const [summary] = await this.prisma.$queryRaw<Array<{ total: number; ids: string[] }>>`
      WITH latest AS (
        SELECT DISTINCT ON (js."jobId")
          js."id",
          js."score",
          js."scoredAt",
          js."feasibilityData",
          j."postedAt",
          j."workMode",
          j."seniority"
        FROM "JobScore" js
        INNER JOIN "Job" j ON j."id" = js."jobId"
        WHERE ${userFilter}
        ORDER BY js."jobId", js."scoredAt" DESC, js."id" DESC
      ),
      filtered AS (
        SELECT * FROM latest
        ${whereFiltered}
      )
      SELECT
        (SELECT COUNT(*)::int FROM filtered) AS "total",
        COALESCE(
          (
            SELECT json_agg(
              sub."id"
              ORDER BY sub."score" DESC, sub."postedAt" DESC NULLS LAST, sub."scoredAt" DESC, sub."id" DESC
            )
            FROM (
              SELECT "id", "score", "postedAt", "scoredAt"
              FROM filtered
              ORDER BY "score" DESC, "postedAt" DESC NULLS LAST, "scoredAt" DESC, "id" DESC
              LIMIT ${cappedLimit}
              OFFSET ${safeOffset}
            ) sub
          ),
          '[]'::json
        ) AS "ids"
    `;

    const total = Number(summary?.total ?? 0);
    const ids = Array.isArray(summary?.ids) ? summary.ids : [];
    if (ids.length === 0) {
      return {
        items: [],
        total,
        limit: cappedLimit,
        offset: safeOffset,
        hasMore: false,
      };
    }

    const rows = await this.prisma.jobScore.findMany({
      where: { id: { in: ids } },
      include: { job: true },
    });
    const rowsById = new Map(rows.map((row) => [row.id, row]));
    const items = ids
      .map((id) => rowsById.get(id))
      .filter((row): row is (typeof rows)[number] => Boolean(row))
      .map((row) => this.mapScoreRowToRankedRecord(row, toJobRecord(row.job)));

    return {
      items,
      total,
      limit: cappedLimit,
      offset: safeOffset,
      hasMore: safeOffset + ids.length < total,
    };
  }

  async getRankedFacets(userId?: string): Promise<RankedJobsFacets> {
    const now = Date.now();
    const userFilter = this.buildRankedUserFilter(userId);
    const confirmedSponsorSql = this.buildConfirmedSponsorPredicate();
    const cutoff24h = new Date(now - PrismaJobRepository.POSTED_WITHIN_MS['24h']);
    const cutoff7d = new Date(now - PrismaJobRepository.POSTED_WITHIN_MS['7d']);
    const cutoff30d = new Date(now - PrismaJobRepository.POSTED_WITHIN_MS['30d']);

    const [row] = await this.prisma.$queryRaw<
      Array<{
        total: number;
        score6: number;
        score7: number;
        score8: number;
        score9: number;
        wmRemote: number;
        wmHybrid: number;
        wmOnsite: number;
        senEntry: number;
        senMid: number;
        senSenior: number;
        senLead: number;
        posted24h: number;
        posted7d: number;
        posted30d: number;
        confirmedSponsor: number;
      }>
    >`
      WITH latest AS (
        SELECT DISTINCT ON (js."jobId")
          js."id",
          js."score",
          js."feasibilityData",
          j."postedAt",
          j."workMode",
          j."seniority"
        FROM "JobScore" js
        INNER JOIN "Job" j ON j."id" = js."jobId"
        WHERE ${userFilter}
        ORDER BY js."jobId", js."scoredAt" DESC, js."id" DESC
      )
      SELECT
        COUNT(*)::int AS "total",
        COUNT(*) FILTER (WHERE "score" >= 0.6)::int AS "score6",
        COUNT(*) FILTER (WHERE "score" >= 0.7)::int AS "score7",
        COUNT(*) FILTER (WHERE "score" >= 0.8)::int AS "score8",
        COUNT(*) FILTER (WHERE "score" >= 0.9)::int AS "score9",
        COUNT(*) FILTER (WHERE "workMode" = 'remote')::int AS "wmRemote",
        COUNT(*) FILTER (WHERE "workMode" = 'hybrid')::int AS "wmHybrid",
        COUNT(*) FILTER (WHERE "workMode" = 'onsite')::int AS "wmOnsite",
        COUNT(*) FILTER (WHERE "seniority" = 'entry')::int AS "senEntry",
        COUNT(*) FILTER (WHERE "seniority" = 'mid')::int AS "senMid",
        COUNT(*) FILTER (WHERE "seniority" = 'senior')::int AS "senSenior",
        COUNT(*) FILTER (WHERE "seniority" = 'lead')::int AS "senLead",
        COUNT(*) FILTER (WHERE "postedAt" >= ${cutoff24h})::int AS "posted24h",
        COUNT(*) FILTER (WHERE "postedAt" >= ${cutoff7d})::int AS "posted7d",
        COUNT(*) FILTER (WHERE "postedAt" >= ${cutoff30d})::int AS "posted30d",
        COUNT(*) FILTER (WHERE ${confirmedSponsorSql})::int AS "confirmedSponsor"
      FROM latest
    `;

    return {
      total: Number(row?.total ?? 0),
      minScore: {
        '0.6': Number(row?.score6 ?? 0),
        '0.7': Number(row?.score7 ?? 0),
        '0.8': Number(row?.score8 ?? 0),
        '0.9': Number(row?.score9 ?? 0),
      },
      workModes: {
        remote: Number(row?.wmRemote ?? 0),
        hybrid: Number(row?.wmHybrid ?? 0),
        onsite: Number(row?.wmOnsite ?? 0),
      },
      seniority: {
        entry: Number(row?.senEntry ?? 0),
        mid: Number(row?.senMid ?? 0),
        senior: Number(row?.senSenior ?? 0),
        lead: Number(row?.senLead ?? 0),
      },
      postedWithin: {
        '24h': Number(row?.posted24h ?? 0),
        '7d': Number(row?.posted7d ?? 0),
        '30d': Number(row?.posted30d ?? 0),
      },
      confirmedSponsor: Number(row?.confirmedSponsor ?? 0),
    };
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

    const [scoreRow, appRow, noteRows, translationRow, tailoredRows] = await Promise.all([
      this.prisma.jobScore.findFirst({
        where: { jobId: id, userId },
        orderBy: { scoredAt: 'desc' },
      }),
      this.prisma.jobApplication.findUnique({
        where: { userId_jobId: { userId, jobId: id } },
      }),
      typeof this.prisma.jobNote?.findMany === 'function'
        ? this.prisma.jobNote.findMany({
            where: { userId, jobId: id },
            orderBy: { createdAt: 'desc' },
          })
        : Promise.resolve([]),
      typeof this.prisma.jobTranslation?.findUnique === 'function'
        ? this.prisma.jobTranslation.findUnique({
            where: { jobId_targetLang: { jobId: id, targetLang: 'en' } },
          })
        : Promise.resolve(null),
      typeof this.prisma.jobTailoredDocument?.findMany === 'function'
        ? this.prisma.jobTailoredDocument.findMany({
            where: { userId, jobId: id, language: 'en' },
          })
        : Promise.resolve([]),
    ]);

    let cachedTranslation: JobTranslationResponse | null = null;
    if (translationRow && jobRow.description?.trim()) {
      const currentHash = hashJobDescription(jobRow.description);
      if (translationRow.sourceHash === currentHash) {
        cachedTranslation = {
          jobId: id,
          targetLang: translationRow.targetLang,
          detectedLanguage: translationRow.detectedLang ?? null,
          translatedDescription: translationRow.translatedText,
          cached: true,
          provider: translationRow.provider,
          model: translationRow.model,
        };
      }
    }

    const coverRow = tailoredRows.find((r) => r.kind === 'cover_letter');
    const resumeRow = tailoredRows.find((r) => r.kind === 'tailored_resume');

    const coverMeta = coverRow
      ? this.parseJsonSafe<{ subjectLine?: string | null; groundedHighlights?: string[] }>(
          coverRow.contentJson,
        )
      : null;

    const resumeMeta = resumeRow
      ? this.parseJsonSafe<{
          candidateName?: string;
          contactLine?: string | null;
          targetTitle?: string;
          professionalSummary?: string;
          highlightedSkills?: string[];
          tailoredExperiences?: TailoredResumeResponse['tailoredExperiences'];
          openSource?: TailoredResumeResponse['openSource'];
          projects?: TailoredResumeResponse['projects'];
          education?: string[];
          certifications?: string[];
          languages?: string[];
          gapsNotClaimed?: string[];
        }>(resumeRow.contentJson)
      : null;

    const cachedCoverLetter: TailoredCoverLetterResponse | null = coverRow
      ? {
          id: coverRow.id,
          jobId: coverRow.jobId,
          language: 'en',
          subjectLine: coverMeta?.subjectLine ?? null,
          contentMarkdown: coverRow.contentMarkdown,
          groundedHighlights: Array.isArray(coverMeta?.groundedHighlights)
            ? coverMeta.groundedHighlights
            : [],
          provider: coverRow.provider,
          model: coverRow.model,
          cached: true,
          updatedAt: coverRow.updatedAt,
        }
      : null;

    const cachedTailoredResume: TailoredResumeResponse | null = resumeRow
      ? {
          id: resumeRow.id,
          jobId: resumeRow.jobId,
          language: 'en',
          candidateName: resumeMeta?.candidateName ?? 'Candidate',
          contactLine: resumeMeta?.contactLine ?? null,
          targetTitle: resumeMeta?.targetTitle ?? 'Tailored Resume',
          professionalSummary: resumeMeta?.professionalSummary ?? '',
          highlightedSkills: Array.isArray(resumeMeta?.highlightedSkills)
            ? resumeMeta.highlightedSkills
            : [],
          tailoredExperiences: Array.isArray(resumeMeta?.tailoredExperiences)
            ? resumeMeta.tailoredExperiences
            : [],
          openSource: Array.isArray(resumeMeta?.openSource) ? resumeMeta.openSource : [],
          projects: Array.isArray(resumeMeta?.projects) ? resumeMeta.projects : [],
          education: Array.isArray(resumeMeta?.education) ? resumeMeta.education : [],
          certifications: Array.isArray(resumeMeta?.certifications)
            ? resumeMeta.certifications
            : [],
          languages: Array.isArray(resumeMeta?.languages) ? resumeMeta.languages : [],
          gapsNotClaimed: Array.isArray(resumeMeta?.gapsNotClaimed)
            ? resumeMeta.gapsNotClaimed
            : [],
          contentMarkdown: resumeRow.contentMarkdown,
          provider: resumeRow.provider,
          model: resumeRow.model,
          cached: true,
          updatedAt: resumeRow.updatedAt,
        }
      : null;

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
            notes: noteRows[0]?.content ?? appRow.notes,
            notesList: noteRows,
            createdAt: appRow.createdAt,
            updatedAt: appRow.updatedAt,
            job: jobRecord,
          }
        : null,
      notes: noteRows,
      cachedTranslation,
      tailoredDocuments: {
        coverLetter: cachedCoverLetter,
        tailoredResume: cachedTailoredResume,
      },
    };
  }

  private parseJsonSafe<T>(raw: string | null): T | null {
    if (!raw) return null;
    try {
      return JSON.parse(raw) as T;
    } catch {
      return null;
    }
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
      reportData: string | null;
      feasibilityData?: string | null;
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
      reportData: this.parseJsonSafe<JobReportData>(row.reportData),
      feasibility: this.parseJsonSafe<JobFeasibilityAssessment>(row.feasibilityData ?? null),
      breakdown: this.parseJsonSafe(row.breakdown),
      rankingVersion: row.rankingVersion,
      scoredAt: row.scoredAt,
      job: jobRecord,
    };
  }

  async count(): Promise<number> {
    return this.prisma.job.count();
  }
}
