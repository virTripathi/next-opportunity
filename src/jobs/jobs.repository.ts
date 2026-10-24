import { NormalizedJob, JobRecord } from '../common/types';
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

  abstract findById(id: string): Promise<JobRecord | null>;

  abstract findAll(options?: FindJobsOptions): Promise<JobRecord[]>;

  abstract findUnranked(limit: number): Promise<JobRecord[]>;

  abstract saveScore(jobId: string, result: RankingResult): Promise<void>;

  abstract count(): Promise<number>;
}

export interface FindJobsOptions {
  limit?: number;
  offset?: number;
  sourceId?: string;
}
