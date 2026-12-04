import { ConfigService } from '@nestjs/config';
import { OutreachSchedulerService } from './outreach-scheduler.service';

describe('OutreachSchedulerService', () => {
  const mockPrisma: any = {
    user: {
      findMany: jest.fn(),
    },
  };

  const mockOutreachJobs: any = {
    runMorningIntake: jest.fn().mockResolvedValue({}),
    runEveningSync: jest.fn().mockResolvedValue({}),
  };

  const makeConfig = (overrides: Record<string, unknown> = {}) =>
    ({
      get: jest.fn((key: string) => {
        const defaults: Record<string, unknown> = {
          OUTREACH_JOBS_ENABLED: true,
          NODE_ENV: 'production',
          OUTREACH_TIMEZONE: 'UTC',
          OUTREACH_MORNING_HOUR: 8,
          OUTREACH_MORNING_MINUTE: 0,
          OUTREACH_EVENING_HOUR: 17,
          OUTREACH_EVENING_MINUTE: 0,
          ...overrides,
        };
        return defaults[key];
      }),
    }) as unknown as ConfigService<any, true>;

  beforeEach(() => {
    jest.clearAllMocks();
    mockPrisma.user.findMany.mockResolvedValue([{ id: 'user-1' }, { id: 'user-2' }]);
  });

  it('skips scheduling in test mode', () => {
    const scheduler = new OutreachSchedulerService(
      makeConfig({ NODE_ENV: 'test' }),
      mockPrisma,
      mockOutreachJobs,
    );
    scheduler.onModuleInit();
    scheduler.onModuleDestroy();
  });

  it('runs morning intake once per day at configured UTC hour/minute for active users', async () => {
    const scheduler = new OutreachSchedulerService(makeConfig(), mockPrisma, mockOutreachJobs);
    const morningDate = new Date('2026-12-01T08:00:00Z');

    await scheduler.tick(morningDate);
    await scheduler.tick(morningDate);

    expect(mockOutreachJobs.runMorningIntake).toHaveBeenCalledTimes(2);
    expect(mockOutreachJobs.runMorningIntake).toHaveBeenCalledWith('user-1');
    expect(mockOutreachJobs.runMorningIntake).toHaveBeenCalledWith('user-2');
    expect(mockOutreachJobs.runEveningSync).not.toHaveBeenCalled();
  });

  it('runs evening sync once per day at configured UTC hour/minute for active users', async () => {
    const scheduler = new OutreachSchedulerService(makeConfig(), mockPrisma, mockOutreachJobs);
    const eveningDate = new Date('2026-12-01T17:00:00Z');

    await scheduler.tick(eveningDate);
    await scheduler.tick(eveningDate);

    expect(mockOutreachJobs.runEveningSync).toHaveBeenCalledTimes(2);
    expect(mockOutreachJobs.runMorningIntake).not.toHaveBeenCalled();
  });
});
