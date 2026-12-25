import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { AppConfig } from '../../config/configuration';
import { QueueStatus, RankingQueue, RankingTask } from './ranking-queue.interface';
import { RequestContext } from '../../common/context/request-context';

/**
 * InternalRankingQueue — in-memory queue implementation with exponential backoff retries.
 *
 * Implements the RankingQueue interface so it can be swapped with Redis/BullMQ/SQS
 * in the future with zero changes to the consumer/worker logic.
 */
@Injectable()
export class InternalRankingQueue implements RankingQueue {
  private readonly logger = new Logger(InternalRankingQueue.name);

  private readonly pendingTasks: RankingTask[] = [];
  private readonly inFlightTasks = new Map<string, RankingTask>();
  private readonly deadLetterTasks: RankingTask[] = [];
  private readonly queuedKeys = new Set<string>();
  private readonly deadLetterKeys = new Set<string>();
  private pausedUntil: Date | null = null;

  private taskCounter = 0;

  constructor(private readonly configService: ConfigService<AppConfig, true>) {}

  private get maxRetries(): number {
    return this.configService.get('RANKING_MAX_RETRIES', { infer: true });
  }

  private getTaskKey(jobId: string, userId?: string): string {
    return `${jobId}::${userId ?? ''}`;
  }

  isQueued(jobId: string, userId?: string): boolean {
    return this.queuedKeys.has(this.getTaskKey(jobId, userId));
  }

  async enqueue(
    jobId: string,
    preferencesId?: string,
    traceId?: string,
    userId?: string,
    coarseScore?: number,
  ): Promise<void> {
    const key = this.getTaskKey(jobId, userId);
    if (this.queuedKeys.has(key) || this.deadLetterKeys.has(key)) {
      this.logger.debug(
        `Job "${jobId}" (user: ${userId ?? 'default'}) is already queued or dead-lettered; skipping enqueue.`,
      );
      return;
    }

    const effectiveTraceId =
      traceId || RequestContext.getTraceId() || RequestContext.generateTraceId('task');

    const task: RankingTask = {
      id: `task_${++this.taskCounter}_${Date.now()}`,
      jobId,
      userId,
      preferencesId,
      coarseScore,
      traceId: effectiveTraceId,
      attempt: 0,
      maxRetries: this.maxRetries,
      createdAt: new Date(),
      nextRunAt: new Date(),
    };

    this.pendingTasks.push(task);
    this.queuedKeys.add(key);
    this.logger.debug(
      `Enqueued ranking task ${task.id} for job "${jobId}" [traceId: ${effectiveTraceId}]`,
    );
  }

  async enqueueBatch(
    jobIds: string[],
    preferencesId?: string,
    traceId?: string,
    userId?: string,
  ): Promise<void> {
    for (const jobId of jobIds) {
      await this.enqueue(jobId, preferencesId, traceId, userId);
    }
  }

  pauseUntil(date: Date, reason?: string): void {
    this.pausedUntil = date;
    this.logger.warn(
      `Ranking queue paused until ${date.toISOString()}${reason ? `: ${reason}` : ''}`,
    );
  }

  isPaused(): boolean {
    if (!this.pausedUntil) return false;
    if (Date.now() >= this.pausedUntil.getTime()) {
      this.pausedUntil = null;
      return false;
    }
    return true;
  }

  getPausedUntil(): Date | null {
    if (!this.pausedUntil) return null;
    if (Date.now() >= this.pausedUntil.getTime()) {
      this.pausedUntil = null;
      return null;
    }
    return this.pausedUntil;
  }

  async defer(task: RankingTask, runAt: Date, reason?: string): Promise<void> {
    this.inFlightTasks.delete(task.id);
    const deferredTask: RankingTask = {
      ...task,
      nextRunAt: runAt,
    };
    this.pendingTasks.push(deferredTask);
    this.logger.warn(
      `Deferred ranking task ${task.id} (job "${task.jobId}") until ${runAt.toISOString()}${reason ? `: ${reason}` : ''}`,
    );
  }

  async dequeue(batchSize: number, userId?: string): Promise<RankingTask[]> {
    if (this.isPaused()) {
      return [];
    }

    const now = Date.now();
    const readyTasks: RankingTask[] = [];

    // Prioritize highest coarseScore candidates so daily quotas score the best matches first
    const eligibleIndices = this.pendingTasks
      .map((task, index) => ({ task, index }))
      .filter(({ task }) => {
        const matchesUser = userId === undefined || task.userId === userId;
        return matchesUser && task.nextRunAt.getTime() <= now;
      })
      .sort((a, b) => {
        const scoreDiff = (b.task.coarseScore ?? 0) - (a.task.coarseScore ?? 0);
        if (scoreDiff !== 0) return scoreDiff;
        return a.task.createdAt.getTime() - b.task.createdAt.getTime();
      })
      .slice(0, batchSize);

    const indicesToRemove = new Set(eligibleIndices.map((e) => e.index));
    for (const { task } of eligibleIndices) {
      this.inFlightTasks.set(task.id, task);
      readyTasks.push(task);
    }

    if (indicesToRemove.size > 0) {
      for (let i = this.pendingTasks.length - 1; i >= 0; i--) {
        if (indicesToRemove.has(i)) {
          this.pendingTasks.splice(i, 1);
        }
      }
    }

    return readyTasks;
  }

  async retry(task: RankingTask, error: Error): Promise<void> {
    this.inFlightTasks.delete(task.id);
    const nextAttempt = task.attempt + 1;

    if (nextAttempt <= task.maxRetries) {
      // Exponential backoff: base 1000ms * 2^(attempt) => 2s, 4s, 8s...
      const backoffMs = Math.min(60000, 1000 * Math.pow(2, nextAttempt));
      const nextRunAt = new Date(Date.now() + backoffMs);

      const retriedTask: RankingTask = {
        ...task,
        attempt: nextAttempt,
        nextRunAt,
      };

      this.pendingTasks.push(retriedTask);
      this.logger.warn(
        `Ranking task ${task.id} (job "${task.jobId}") failed (attempt ${nextAttempt}/${task.maxRetries}): ${error.message}. Retrying in ${backoffMs}ms.`,
      );
    } else {
      const key = this.getTaskKey(task.jobId, task.userId);
      this.deadLetterTasks.push(task);
      this.queuedKeys.delete(key);
      this.deadLetterKeys.add(key);
      this.logger.error(
        `Ranking task ${task.id} (job "${task.jobId}") failed permanently after ${task.maxRetries} retries: ${error.message}. Moved to dead-letter queue.`,
      );
    }
  }

  async complete(task: RankingTask): Promise<void> {
    this.inFlightTasks.delete(task.id);
    this.queuedKeys.delete(this.getTaskKey(task.jobId, task.userId));
    this.logger.debug(`Ranking task ${task.id} (job "${task.jobId}") completed successfully.`);
  }

  async getStatus(): Promise<QueueStatus> {
    return {
      pending: this.pendingTasks.length,
      inFlight: this.inFlightTasks.size,
      deadLetter: this.deadLetterTasks.length,
      pausedUntil: this.pausedUntil && this.isPaused() ? this.pausedUntil : null,
    };
  }
}
