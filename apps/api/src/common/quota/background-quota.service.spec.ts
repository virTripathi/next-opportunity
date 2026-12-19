import { BackgroundQuotaService } from './background-quota.service';
import { PrismaService } from '../../storage/prisma.service';

describe('BackgroundQuotaService', () => {
  let service: BackgroundQuotaService;
  let records: Map<
    string,
    { rankingCallsUsed: number; rankingHighMatchCount: number; outreachCallsUsed: number }
  >;

  beforeEach(() => {
    records = new Map();

    const mockPrisma = {
      userDailyAiQuota: {
        create: jest.fn(async ({ data }: { data: { userId: string; dateKey: string } }) => {
          const key = `${data.userId}:${data.dateKey}`;
          if (records.has(key)) {
            const err = new Error('Unique constraint') as Error & { code: string };
            err.code = 'P2002';
            throw err;
          }
          records.set(key, {
            rankingCallsUsed: 0,
            rankingHighMatchCount: 0,
            outreachCallsUsed: 0,
          });
          return records.get(key);
        }),
        updateMany: jest.fn(
          async ({
            where,
            data,
          }: {
            where: {
              userId: string;
              dateKey: string;
              rankingCallsUsed?: { lt: number };
              rankingHighMatchCount?: { lt: number };
              outreachCallsUsed?: { lt: number };
            };
            data: {
              rankingCallsUsed?: { increment: number };
              rankingHighMatchCount?: { increment: number };
              outreachCallsUsed?: { increment: number };
            };
          }) => {
            const row = records.get(`${where.userId}:${where.dateKey}`);
            if (!row) return { count: 0 };
            if (where.rankingCallsUsed && !(row.rankingCallsUsed < where.rankingCallsUsed.lt)) {
              return { count: 0 };
            }
            if (
              where.rankingHighMatchCount &&
              !(row.rankingHighMatchCount < where.rankingHighMatchCount.lt)
            ) {
              return { count: 0 };
            }
            if (where.outreachCallsUsed && !(row.outreachCallsUsed < where.outreachCallsUsed.lt)) {
              return { count: 0 };
            }
            if (data.rankingCallsUsed?.increment) {
              row.rankingCallsUsed += data.rankingCallsUsed.increment;
            }
            if (data.rankingHighMatchCount?.increment) {
              row.rankingHighMatchCount += data.rankingHighMatchCount.increment;
            }
            if (data.outreachCallsUsed?.increment) {
              row.outreachCallsUsed += data.outreachCallsUsed.increment;
            }
            return { count: 1 };
          },
        ),
      },
    } as unknown as PrismaService;

    service = new BackgroundQuotaService(mockPrisma);
  });

  it('caps ranking calls at 50 per day and resets on the next UTC day', async () => {
    const day1 = new Date('2026-12-19T10:00:00.000Z');
    const day2 = new Date('2026-12-20T00:05:00.000Z');

    for (let i = 0; i < 50; i++) {
      expect(await service.tryConsumeRankingCall('user-1', day1)).toBe(true);
    }
    expect(await service.tryConsumeRankingCall('user-1', day1)).toBe(false);
    expect(await service.tryConsumeRankingCall('user-1', day2)).toBe(true);
  });

  it('skips remaining ranking calls once 5 high-match (>= 0.80) jobs are recorded today', async () => {
    const day = new Date('2026-12-19T10:00:00.000Z');

    for (let i = 0; i < 5; i++) {
      expect(await service.tryConsumeRankingCall('user-1', day)).toBe(true);
      await service.recordRankingHighMatch('user-1', 0.8, day);
    }

    expect(await service.tryConsumeRankingCall('user-1', day)).toBe(false);
    // Scores below 0.80 do not increment high-match count
    expect(await service.tryConsumeRankingCall('user-2', day)).toBe(true);
    await service.recordRankingHighMatch('user-2', 0.79, day);
    expect(records.get('user-2:2026-12-19')?.rankingHighMatchCount).toBe(0);
  });

  it('enforces an independent 50 calls/day outreach cap', async () => {
    const day = new Date('2026-12-19T10:00:00.000Z');

    // Exhaust ranking cap first
    for (let i = 0; i < 50; i++) {
      await service.tryConsumeRankingCall('user-1', day);
    }
    expect(await service.tryConsumeRankingCall('user-1', day)).toBe(false);

    // Outreach allowance remains completely independent (50/day)
    for (let i = 0; i < 50; i++) {
      expect(await service.tryConsumeOutreachCall('user-1', day)).toBe(true);
    }
    expect(await service.tryConsumeOutreachCall('user-1', day)).toBe(false);
  });
});
