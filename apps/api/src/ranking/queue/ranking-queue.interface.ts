/**
 * Represents a queued ranking job task.
 */
export interface RankingTask {
  id: string;
  jobId: string;
  userId?: string;
  preferencesId?: string;
  coarseScore?: number;
  traceId?: string;
  attempt: number;
  maxRetries: number;
  createdAt: Date;
  nextRunAt: Date;
}

export interface QueueStatus {
  pending: number;
  inFlight: number;
  deadLetter: number;
}

/**
 * Abstract interface for the ranking background queue.
 *
 * Designed to decouple the ranking worker from any specific broker.
 * Implementations can be:
 * - InternalRankingQueue (in-memory with exponential backoff retries)
 * - Future: BullMqRankingQueue (Redis), RabbitMqRankingQueue, SQS, etc.
 */
export abstract class RankingQueue {
  /** Enqueue a single job ID for ranking */
  abstract enqueue(
    jobId: string,
    preferencesId?: string,
    traceId?: string,
    userId?: string,
    coarseScore?: number,
  ): Promise<void>;

  /** Enqueue a batch of job IDs for ranking */
  abstract enqueueBatch(
    jobIds: string[],
    preferencesId?: string,
    traceId?: string,
    userId?: string,
  ): Promise<void>;

  /** Pull the next batch of tasks ready to run (nextRunAt <= now) */
  abstract dequeue(batchSize: number): Promise<RankingTask[]>;

  /** Mark a task as failed and schedule a retry with exponential backoff if attempts < maxRetries */
  abstract retry(task: RankingTask, error: Error): Promise<void>;

  /** Mark a task as completed successfully and remove from in-flight */
  abstract complete(task: RankingTask): Promise<void>;

  /** Get metrics on pending, in-flight, and dead-letter tasks */
  abstract getStatus(): Promise<QueueStatus>;

  /** Check if a job ID is currently already queued or in-flight */
  abstract isQueued(jobId: string): boolean;
}
