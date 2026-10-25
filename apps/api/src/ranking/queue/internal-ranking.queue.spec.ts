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
});
