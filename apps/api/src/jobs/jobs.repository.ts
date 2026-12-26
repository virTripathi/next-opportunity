import {
  NormalizedJob,
  JobRecord,
  RankedJobsFacets,
  RankedJobsFilters,
  RankedJobsPage,
  JobDetailResponse,
} from '@runglane/shared-types';
import { RankingResult } from '../ranking/contracts/ranking-provider';

/**
 * Contract for the jobs persistence layer.
 */
export abstract class JobRepository {
  /**
   * Upsert a job by its deduplication key.
   * Returns the job record and whether it was newly created.
   */
  abstract upsertJob(job: NormalizedJob): Promise<{ record: JobRecord; isNew: boolean }>;

  abstract findById(id: string, userId?: string): Promise<JobRecord | null>;

  abstract findDetailById(id: string, userId: string): Promise<JobDetailResponse | null>;

  abstract findAll(options?: FindJobsOptions): Promise<JobRecord[]>;

  abstract findUnranked(limit: number, userId?: string): Promise<JobRecord[]>;

  abstract saveScore(
    jobId: string,
    result: RankingResult,
    userId?: string,
    coarseScore?: number,
  ): Promise<void>;

  abstract findScoredJobIdsForUser?(jobIds: string[], userId?: string): Promise<Set<string>>;

  abstract findRanked(options?: FindRankedJobsOptions): Promise<RankedJobsPage>;

  abstract getRankedFacets(userId?: string): Promise<RankedJobsFacets>;

  abstract count(): Promise<number>;
}

export interface FindJobsOptions {
  limit?: number;
  offset?: number;
  sourceId?: string;
  userId?: string;
}

export interface FindRankedJobsOptions extends RankedJobsFilters {
  userId?: string;
  limit?: number;
  offset?: number;
}
