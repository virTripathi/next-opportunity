import { PrismaJobRepository } from './prisma-jobs.repository';

describe('PrismaJobRepository tenant isolation', () => {
  const prismaMock = {
    job: {
      findUnique: jest.fn(),
      findFirst: jest.fn(),
      findMany: jest.fn(),
    },
  };

  let repo: PrismaJobRepository;

  beforeEach(() => {
    jest.clearAllMocks();
    repo = new PrismaJobRepository(prismaMock as any);
  });

  it('findAll filters by ownerUserId OR null when userId is provided', async () => {
    prismaMock.job.findMany.mockResolvedValue([]);

    await repo.findAll({ userId: 'user-1', limit: 20, offset: 0 });

    expect(prismaMock.job.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          OR: [{ ownerUserId: 'user-1' }, { ownerUserId: null }],
        }),
      }),
    );
  });

  it('findById enforces ownerUserId or null when userId is provided', async () => {
    prismaMock.job.findFirst.mockResolvedValue(null);

    const res = await repo.findById('job-other', 'user-1');

    expect(res).toBeNull();
    expect(prismaMock.job.findFirst).toHaveBeenCalledWith({
      where: {
        id: 'job-other',
        OR: [{ ownerUserId: 'user-1' }, { ownerUserId: null }],
      },
    });
  });
});
