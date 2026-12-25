import { Injectable } from '@nestjs/common';
import { PrismaService } from '../storage/prisma.service';
import { EMBEDDING_DIMENSIONS } from './embedding.service';

export interface HybridSimilarJobRow {
  id: string;
  title: string;
  company: string;
  location: string | null;
  workMode: string | null;
  canonicalUrl: string;
  rrfScore: number;
  lexicalRank: number | null;
  semanticRank: number | null;
}

export interface RelevantAnswerRow {
  id: string;
  questionText: string;
  answerText: string;
  similarity: number;
}

function formatHalfVecLiteral(values: number[]): string {
  if (values.length !== EMBEDDING_DIMENSIONS) {
    throw new Error(`Expected ${EMBEDDING_DIMENSIONS} embedding dimensions, got ${values.length}`);
  }
  for (const v of values) {
    if (!Number.isFinite(v)) {
      throw new Error('Embedding vector contains non-finite value');
    }
  }
  return `[${values.join(',')}]`;
}

/**
 * Raw SQL repository for pgvector (halfvec(768) HNSW) and PostgreSQL tsvector GIN
 * hybrid retrieval using Reciprocal Rank Fusion (k = 60).
 */
@Injectable()
export class HybridSearchRepository {
  constructor(private readonly prisma: PrismaService) {}

  async getJobEmbeddingHash(jobId: string): Promise<string | null> {
    if (typeof this.prisma.$queryRaw !== 'function') return null;
    const rows = await this.prisma.$queryRaw<Array<{ embeddingHash: string | null }>>`
      SELECT "embeddingHash" FROM "Job" WHERE "id" = ${jobId} LIMIT 1
    `;
    return rows[0]?.embeddingHash ?? null;
  }

  async storeJobEmbedding(
    jobId: string,
    values: number[],
    model: string,
    hash: string,
  ): Promise<void> {
    if (typeof this.prisma.$executeRaw !== 'function') return;
    const literal = formatHalfVecLiteral(values);
    await this.prisma.$executeRaw`
      UPDATE "Job"
      SET "embedding" = ${literal}::halfvec(768),
          "embeddingModel" = ${model},
          "embeddingHash" = ${hash}
      WHERE "id" = ${jobId}
    `;
  }

  async storeAnswerEmbedding(
    answerId: string,
    values: number[],
    model: string,
    hash: string,
  ): Promise<void> {
    if (typeof this.prisma.$executeRaw !== 'function') return;
    const literal = formatHalfVecLiteral(values);
    await this.prisma.$executeRaw`
      UPDATE "ApplicationAnswer"
      SET "embedding" = ${literal}::halfvec(768),
          "embeddingModel" = ${model},
          "embeddingHash" = ${hash}
      WHERE "id" = ${answerId}
    `;
  }

  async findHybridSimilarJobs(params: {
    userId: string;
    excludeJobId: string;
    queryText: string;
    queryVector: number[] | null;
    embeddingModel: string | null;
    limit?: number;
  }): Promise<{ mode: 'hybrid' | 'lexical'; items: HybridSimilarJobRow[] }> {
    const limit = Math.max(1, Math.min(params.limit ?? 10, 50));
    const fetchLimit = Math.max(limit * 3, 25);
    const rrfK = 60;

    if (params.queryVector && params.embeddingModel) {
      const literal = formatHalfVecLiteral(params.queryVector);
      const rows = await this.prisma.$queryRaw<
        Array<{
          id: string;
          title: string;
          company: string;
          location: string | null;
          workMode: string | null;
          canonicalUrl: string;
          rrfScore: number;
          lexicalRank: bigint | number | null;
          semanticRank: bigint | number | null;
        }>
      >`
        WITH lexical AS (
          SELECT j."id",
                 ROW_NUMBER() OVER (ORDER BY ts_rank_cd(j."searchVector", q.tsq) DESC) AS rank_lex
          FROM "Job" j,
               (SELECT plainto_tsquery('english', ${params.queryText}) AS tsq) q
          WHERE j."id" <> ${params.excludeJobId}
            AND (j."ownerUserId" IS NULL OR j."ownerUserId" = ${params.userId})
            AND j."searchVector" @@ q.tsq
          ORDER BY ts_rank_cd(j."searchVector", q.tsq) DESC
          LIMIT ${fetchLimit}
        ),
        semantic AS (
          SELECT j."id",
                 ROW_NUMBER() OVER (ORDER BY j."embedding" <=> ${literal}::halfvec(768) ASC) AS rank_sem
          FROM "Job" j
          WHERE j."id" <> ${params.excludeJobId}
            AND (j."ownerUserId" IS NULL OR j."ownerUserId" = ${params.userId})
            AND j."embedding" IS NOT NULL
            AND j."embeddingModel" = ${params.embeddingModel}
          ORDER BY j."embedding" <=> ${literal}::halfvec(768) ASC
          LIMIT ${fetchLimit}
        ),
        fused AS (
          SELECT COALESCE(l."id", s."id") AS id,
                 l.rank_lex,
                 s.rank_sem,
                 (COALESCE(1.0 / (${rrfK} + l.rank_lex), 0.0) +
                  COALESCE(1.0 / (${rrfK} + s.rank_sem), 0.0))::float8 AS rrf_score
          FROM lexical l
          FULL OUTER JOIN semantic s ON l."id" = s."id"
        )
        SELECT j."id", j."title", j."company", j."location", j."workMode", j."canonicalUrl",
               f.rrf_score AS "rrfScore",
               f.rank_lex AS "lexicalRank",
               f.rank_sem AS "semanticRank"
        FROM fused f
        JOIN "Job" j ON j."id" = f.id
        ORDER BY f.rrf_score DESC
        LIMIT ${limit}
      `;
      return {
        mode: 'hybrid',
        items: rows.map((r) => ({
          ...r,
          rrfScore: Number(r.rrfScore),
          lexicalRank: r.lexicalRank !== null ? Number(r.lexicalRank) : null,
          semanticRank: r.semanticRank !== null ? Number(r.semanticRank) : null,
        })),
      };
    }

    const rows = await this.prisma.$queryRaw<
      Array<{
        id: string;
        title: string;
        company: string;
        location: string | null;
        workMode: string | null;
        canonicalUrl: string;
        lexicalRank: bigint | number;
      }>
    >`
      SELECT j."id", j."title", j."company", j."location", j."workMode", j."canonicalUrl",
             ROW_NUMBER() OVER (ORDER BY ts_rank_cd(j."searchVector", q.tsq) DESC) AS "lexicalRank"
      FROM "Job" j,
           (SELECT plainto_tsquery('english', ${params.queryText}) AS tsq) q
      WHERE j."id" <> ${params.excludeJobId}
        AND (j."ownerUserId" IS NULL OR j."ownerUserId" = ${params.userId})
        AND j."searchVector" @@ q.tsq
      ORDER BY ts_rank_cd(j."searchVector", q.tsq) DESC
      LIMIT ${limit}
    `;
    return {
      mode: 'lexical',
      items: rows.map((r) => {
        const rank = Number(r.lexicalRank);
        return {
          id: r.id,
          title: r.title,
          company: r.company,
          location: r.location,
          workMode: r.workMode,
          canonicalUrl: r.canonicalUrl,
          rrfScore: Number((1 / (rrfK + rank)).toFixed(6)),
          lexicalRank: rank,
          semanticRank: null,
        };
      }),
    };
  }

  async findRelevantApplicationAnswers(params: {
    userId: string;
    queryVector: number[];
    embeddingModel: string;
    limit?: number;
    minSimilarity?: number;
  }): Promise<RelevantAnswerRow[]> {
    if (typeof this.prisma.$queryRaw !== 'function') return [];
    const literal = formatHalfVecLiteral(params.queryVector);
    const limit = Math.max(1, Math.min(params.limit ?? 8, 25));
    const minSimilarity = params.minSimilarity ?? 0.55;

    const rows = await this.prisma.$queryRaw<
      Array<{
        id: string;
        questionText: string;
        answerText: string;
        similarity: number;
      }>
    >`
      SELECT "id",
             "questionText",
             "answerText",
             (1.0 - ("embedding" <=> ${literal}::halfvec(768)))::float8 AS "similarity"
      FROM "ApplicationAnswer"
      WHERE "userId" = ${params.userId}
        AND "embedding" IS NOT NULL
        AND "embeddingModel" = ${params.embeddingModel}
        AND (1.0 - ("embedding" <=> ${literal}::halfvec(768))) >= ${minSimilarity}
      ORDER BY "embedding" <=> ${literal}::halfvec(768) ASC
      LIMIT ${limit}
    `;

    return rows.map((r) => ({ ...r, similarity: Number(r.similarity) }));
  }
}

