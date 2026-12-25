import { Test, TestingModule } from '@nestjs/testing';
import { ConfigService } from '@nestjs/config';
import { InternalRankingQueue } from './internal-ranking.queue';
import { RankingTask } from './ranking-queue.interface';

describe('InternalRankingQueue', () => {
  let queue: InternalRankingQueue;
  let mockConfig: Record<string, unknown>;

  beforeEach(async () => {
    mockConfig = {
      RANKING_MAX_RETRIES: 2,
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        InternalRankingQueue,
        {
          provide: ConfigService,
          useValue: {
            get: jest.fn((key: string) => mockConfig[key]),
          },
        },
      ],
    }).compile();

    queue = module.get<InternalRankingQueue>(InternalRankingQueue);
  });

  it('should enqueue and dequeue tasks', async () => {
    await queue.enqueue('job-1');
    await queue.enqueue('job-2');

    expect(queue.isQueued('job-1')).toBe(true);
    expect(queue.isQueued('job-2')).toBe(true);

    const status = await queue.getStatus();
    expect(status.pending).toBe(2);

    const tasks = await queue.dequeue(5);
    expect(tasks).toHaveLength(2);
    expect(tasks[0].jobId).toBe('job-1');
    expect(tasks[1].jobId).toBe('job-2');

    const statusAfter = await queue.getStatus();
    expect(statusAfter.pending).toBe(0);
    expect(statusAfter.inFlight).toBe(2);
  });

  it('should prevent duplicate enqueues for the same jobId', async () => {
    await queue.enqueue('job-dup');
    await queue.enqueue('job-dup');

    const status = await queue.getStatus();
    expect(status.pending).toBe(1);
  });

  it('should retry failed tasks with exponential backoff', async () => {
    await queue.enqueue('job-fail');
    const [task] = await queue.dequeue(1);

    await queue.retry(task, new Error('Temporary API error'));

    const status = await queue.getStatus();
    expect(status.inFlight).toBe(0);
    expect(status.pending).toBe(1);

    // Immediately attempting to dequeue should return 0 because backoff has not expired yet
    const readyNow = await queue.dequeue(1);
    expect(readyNow).toHaveLength(0);
  });

  it('should move task to dead letter after max retries exceeded', async () => {
    await queue.enqueue('job-dead');
    const [task] = await queue.dequeue(1);

    // attempt 1
    await queue.retry(task, new Error('Error 1'));
    type QueueInternal = { pendingTasks: RankingTask[] };
    const [task2] = (queue as unknown as QueueInternal).pendingTasks;
    task2.nextRunAt = new Date(Date.now() - 1000);
    const [retried1] = await queue.dequeue(1);

    // attempt 2
    await queue.retry(retried1, new Error('Error 2'));
    const [task3] = (queue as unknown as QueueInternal).pendingTasks;
    task3.nextRunAt = new Date(Date.now() - 1000);
    const [retried2] = await queue.dequeue(1);

    // attempt 3 -> should exceed maxRetries (2)
    await queue.retry(retried2, new Error('Error 3'));

    const status = await queue.getStatus();
    expect(status.deadLetter).toBe(1);
    expect(status.pending).toBe(0);
    expect(queue.isQueued('job-dead')).toBe(false);
  });

  it('should complete task cleanly and clear in-flight status', async () => {
    await queue.enqueue('job-done');
    const [task] = await queue.dequeue(1);

    await queue.complete(task);

    const status = await queue.getStatus();
    expect(status.inFlight).toBe(0);
    expect(status.pending).toBe(0);
    expect(queue.isQueued('job-done')).toBe(false);
  });

  it('should defer task without incrementing retry attempt count', async () => {
    await queue.enqueue('job-defer');
    const [task] = await queue.dequeue(1);
    expect(task.attempt).toBe(0);

    const runAt = new Date(Date.now() + 3600000); // 1 hour from now
    await queue.defer(task, runAt, 'Quota exceeded');

    const status = await queue.getStatus();
    expect(status.inFlight).toBe(0);
    expect(status.pending).toBe(1);
    expect(status.deadLetter).toBe(0);
    expect(queue.isQueued('job-defer')).toBe(true);

    type QueueInternal = { pendingTasks: RankingTask[] };
    const [deferred] = (queue as unknown as QueueInternal).pendingTasks;
    expect(deferred.attempt).toBe(0); // must NOT increment attempt count
    expect(deferred.nextRunAt).toEqual(runAt);

    // Immediate dequeue must not return deferred task
    const ready = await queue.dequeue(1);
    expect(ready).toHaveLength(0);
  });

  it('should pause queue until specified timestamp and resume after expiry', async () => {
    await queue.enqueue('job-1');
    const pauseExpiry = new Date(Date.now() + 5000);
    queue.pauseUntil(pauseExpiry, 'Rate limited');

    expect(queue.isPaused()).toBe(true);
    const status = await queue.getStatus();
    expect(status.pausedUntil).toEqual(pauseExpiry);

    // When paused, dequeue returns 0 tasks
    const tasksWhilePaused = await queue.dequeue(5);
    expect(tasksWhilePaused).toHaveLength(0);

    // After pause timestamp has passed
    queue.pauseUntil(new Date(Date.now() - 1000));
    expect(queue.isPaused()).toBe(false);

    const tasksAfterResume = await queue.dequeue(5);
    expect(tasksAfterResume).toHaveLength(1);
    expect(tasksAfterResume[0].jobId).toBe('job-1');
  });

  it('should key queue membership per (jobId, userId) and support user-scoped dequeue', async () => {
    await queue.enqueue('shared-job', 'pref-a', 'trace-a', 'user-a', 0.8);
    await queue.enqueue('shared-job', 'pref-b', 'trace-b', 'user-b', 0.7);

    expect(queue.isQueued('shared-job', 'user-a')).toBe(true);
    expect(queue.isQueued('shared-job', 'user-b')).toBe(true);
    expect((await queue.getStatus()).pending).toBe(2);

    // Duplicate for same user is still skipped
    await queue.enqueue('shared-job', 'pref-b', 'trace-b2', 'user-b', 0.7);
    expect((await queue.getStatus()).pending).toBe(2);

    const userBTasks = await queue.dequeue(5, 'user-b');
    expect(userBTasks).toHaveLength(1);
    expect(userBTasks[0].userId).toBe('user-b');
    expect(userBTasks[0].preferencesId).toBe('pref-b');
    expect((await queue.getStatus()).pending).toBe(1);
    expect((await queue.getStatus()).inFlight).toBe(1);

    await queue.complete(userBTasks[0]);
    expect(queue.isQueued('shared-job', 'user-b')).toBe(false);
    expect(queue.isQueued('shared-job', 'user-a')).toBe(true);
  });

  it('dequeues highest coarseScore tasks first and breaks ties by creation order', async () => {
    await queue.enqueue('job-low', 'pref-1', 't-1', 'user-1', 0.42);
    await queue.enqueue('job-high', 'pref-1', 't-2', 'user-1', 0.91);
    await queue.enqueue('job-mid', 'pref-1', 't-3', 'user-1', 0.68);

    const tasks = await queue.dequeue(3);
    expect(tasks.map((t) => t.jobId)).toEqual(['job-high', 'job-mid', 'job-low']);
  });

  it('prevents infinite re-enqueueing of permanently dead-lettered (jobId, userId) tasks', async () => {
    await queue.enqueue('job-perm-fail', 'pref-1', 'trace-1', 'user-1');
    type QueueInternal = { pendingTasks: RankingTask[] };

    // Exhaust retries (maxRetries = 2 -> 3 failures)
    for (let i = 0; i < 3; i++) {
      const [task] = await queue.dequeue(1, 'user-1');
      await queue.retry(task, new Error(`Permanent boom ${i}`));
      const pending = (queue as unknown as QueueInternal).pendingTasks[0];
      if (pending) {
        pending.nextRunAt = new Date(Date.now() - 1000);
      }
    }

    expect(queue.isQueued('job-perm-fail', 'user-1')).toBe(false);
    expect((await queue.getStatus()).deadLetter).toBe(1);

    // Worker scan trying to enqueue the same unranked job for the same user must be skipped
    await queue.enqueue('job-perm-fail', 'pref-1', 'trace-2', 'user-1');
    expect((await queue.getStatus()).pending).toBe(0);
    expect(queue.isQueued('job-perm-fail', 'user-1')).toBe(false);
  });
});
