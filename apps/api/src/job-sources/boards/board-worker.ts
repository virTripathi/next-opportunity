import { Injectable, Logger, OnApplicationBootstrap, OnModuleDestroy } from '@nestjs/common';
import { JobBoard } from '@prisma/client';
import { PrismaService } from '../../storage/prisma.service';
import { HttpClientError } from '../../common/http/http-client.service';
import { BoardDiscovery } from './board-discovery';
import { BoardFeeds } from './board-feeds';
import { BoardApi } from './board-api';

const hour = 3600000,
  day = 24 * hour;
const after = (ms: number) => new Date(Date.now() + ms);
const reason = (error: unknown) =>
  (error instanceof Error ? error.message : String(error)).slice(0, 500);

@Injectable()
export class BoardWorker implements OnApplicationBootstrap, OnModuleDestroy {
  private logger = new Logger(BoardWorker.name);
  private timer?: NodeJS.Timeout;
  private stopped = false;
  constructor(
    private db: PrismaService,
    private discovery: BoardDiscovery,
    private feeds: BoardFeeds,
    private api: BoardApi,
  ) {}

  onApplicationBootstrap() {
    if (process.env.NODE_ENV === 'test' || !this.discovery.enabled.length) return;
    this.schedule(0);
  }
  onModuleDestroy() {
    this.stopped = true;
    clearTimeout(this.timer);
  }
  private schedule(delay: number) {
    if (this.stopped) return;
    this.timer = setTimeout(() => {
      this.tick()
        .catch((e) => this.logger.error(reason(e)))
        .finally(() => this.schedule(60000));
    }, delay);
    this.timer.unref();
  }

  async tick() {
    await Promise.all([
      this.runFeed('public-list', () => this.feeds.publicList()),
      this.runFeed('hn', (initial) => this.feeds.hiringThreads(initial)),
    ]);
    const due = await this.db.jobBoard.findMany({
      where: { sourceId: { in: this.discovery.enabled }, nextCheck: { lte: new Date() } },
      orderBy: [{ nextCheck: 'asc' }, { id: 'asc' }],
      take: 30,
    });
    for (const board of due) {
      if (this.stopped) break;
      await this.refresh(board);
    }
  }

  private async runFeed(feed: string, run: (initial: boolean) => Promise<void>) {
    const table = this.db.boardDiscoveryRun;
    const row = await table.upsert({ where: { feed }, create: { feed }, update: { feed } });
    if (row.nextCheck > new Date()) return;
    const claim = await table.updateMany({
      where: { feed, nextCheck: row.nextCheck },
      data: { nextCheck: after(30 * 60000) },
    });
    if (!claim.count) return;
    try {
      await run(!row.lastSuccess);
      await table.update({
        where: { feed },
        data: { lastSuccess: new Date(), nextCheck: after(day), lastError: null },
      });
    } catch (error) {
      this.logger.error(feed + ': ' + reason(error));
      await table.update({
        where: { feed },
        data: { lastError: reason(error), nextCheck: after(hour) },
      });
    }
  }

  async refresh(board: JobBoard) {
    const { id, nextCheck } = board;
    const lease = after(10 * 60000);
    const claim = await this.db.jobBoard.updateMany({
      where: { id, nextCheck },
      data: { nextCheck: lease },
    });
    if (!claim.count) return;
    try {
      const jobs = await this.api.fetch(board);
      await this.db.jobBoard.update({
        where: { id, nextCheck: lease },
        data: {
          verifiedAt: new Date(),
          missing: 0,
          lastError: null,
          nextCheck: after(jobs.length ? 12 * hour : 7 * day),
          postings: {
            deleteMany: {},
            createMany: {
              data: jobs.map((job) => ({
                sourceJobId: job.sourceJobId,
                title: job.title,
                postedAt: job.postedAt,
                payload: { ...job },
              })),
            },
          },
        },
      });
    } catch (error) {
      const missing =
        error instanceof HttpClientError && error.status === 404
          ? board.missing + 1
          : board.missing;
      this.logger.error(id + ': ' + reason(error));
      await this.db.jobBoard.update({
        where: { id, nextCheck: lease },
        data: {
          missing,
          lastError: reason(error),
          nextCheck: after(missing >= 3 ? 30 * day : hour),
          ...(missing >= 3 ? { postings: { deleteMany: {} } } : {}),
        },
      });
    }
  }
}
