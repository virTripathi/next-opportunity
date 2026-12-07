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
  pausedUntil?: Date | null;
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

  /** Pull the next batch of tasks ready to run (nextRunAt <= now), optionally scoped to one user */
  abstract dequeue(batchSize: number, userId?: string): Promise<RankingTask[]>;

  /** Mark a task as failed and schedule a retry with exponential backoff if attempts < maxRetries */
  abstract retry(task: RankingTask, error: Error): Promise<void>;

  /** Mark a task as completed successfully and remove from in-flight */
  abstract complete(task: RankingTask): Promise<void>;

  /** Defer an in-flight task to a future timestamp without consuming a retry attempt */
  abstract defer(task: RankingTask, runAt: Date, reason?: string): Promise<void>;

  /** Pause queue dequeueing until the specified timestamp (e.g. daily quota replenishment) */
  abstract pauseUntil(date: Date, reason?: string): void;

  /** Check if the queue is currently in a paused state */
  abstract isPaused(): boolean;

  /** Get the timestamp until which the queue is paused, or null if active */
  abstract getPausedUntil(): Date | null;

  /** Get metrics on pending, in-flight, and dead-letter tasks */
  abstract getStatus(): Promise<QueueStatus>;

  /** Check if a job ID (optionally scoped to a user) is currently already queued or in-flight */
  abstract isQueued(jobId: string, userId?: string): boolean;
}
