import { NormalizedJob, JobRecord } from '../common/types';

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

  abstract count(): Promise<number>;
}

export interface FindJobsOptions {
  limit?: number;
  offset?: number;
  sourceId?: string;
}
