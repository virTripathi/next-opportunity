import { NormalizedJob, SearchPreferences } from '@runglane/shared-types';
import { JobSourceConnector } from '../contracts/job-source-connector';
import { PrismaService } from '../../storage/prisma.service';
import { Provider } from '../boards/providers';
import { ConnectorError } from '../../common/errors';

export class BoardConnector implements JobSourceConnector {
  readonly displayName: string;
  constructor(
    readonly sourceId: Provider,
    private db: PrismaService,
  ) {
    this.displayName = { greenhouse: 'Greenhouse', lever: 'Lever', ashby: 'Ashby' }[sourceId];
  }
  async fetchJobs(preferences: SearchPreferences<Date>): Promise<NormalizedJob[]> {
    const sourceId = this.sourceId;
    const board = {
      sourceId,
      missing: { lt: 3 },
      verifiedAt: { gte: new Date(Date.now() - 48 * 3600000) },
    };
    const titles = preferences.targetTitles.map((t) => t.trim()).filter(Boolean);
    const rows = await this.db.boardPosting.findMany({
      where: {
        board,
        ...(titles.length
          ? {
              OR: titles.map((title) => ({
                AND: title
                  .split(/\s+/)
                  .map((word) => ({ title: { contains: word, mode: 'insensitive' as const } })),
              })),
            }
          : {}),
      },
      orderBy: [{ postedAt: { sort: 'desc', nulls: 'last' } }, { sourceJobId: 'asc' }],
      take: 150,
      select: { payload: true, postedAt: true },
    });
    if (
      !rows.length &&
      !(await this.db.jobBoard.count({
        where: {
          sourceId,
          missing: { lt: 3 },
          lastError: null,
          OR: [
            { verifiedAt: board.verifiedAt },
            {
              postings: { none: {} },
              verifiedAt: { gte: new Date(Date.now() - 7 * 86400000) },
              nextCheck: { gt: new Date() },
            },
          ],
        },
      }))
    ) {
      const failure = await this.db.jobBoard.findFirst({
        where: { sourceId, lastError: { not: null } },
        select: { id: true, lastError: true },
      });
      const feed = await this.db.boardDiscoveryRun.findFirst({
        where: { lastError: { not: null } },
      });
      throw new ConnectorError(
        sourceId,
        failure
          ? failure.id + ': ' + failure.lastError
          : (feed?.lastError ??
              this.displayName + ' has no current verified boards. Check board refresh status.'),
      );
    }
    return rows.map((r) => ({ ...(r.payload as unknown as NormalizedJob), postedAt: r.postedAt }));
  }
}
