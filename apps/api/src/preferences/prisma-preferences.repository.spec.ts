import { DEFAULT_RANKING_WEIGHTS } from '@next-opportunity/shared-types';
import { NotFoundError } from '../common/errors';
import { PrismaPreferencesRepository } from './prisma-preferences.repository';

describe('PrismaPreferencesRepository', () => {
  const mockPrisma: any = {
    searchPreferences: {
      findFirst: jest.fn(),
      findUnique: jest.fn(),
      create: jest.fn(),
      update: jest.fn(),
    },
  };

  let repo: PrismaPreferencesRepository;

  beforeEach(() => {
    jest.clearAllMocks();
    repo = new PrismaPreferencesRepository(mockPrisma);
  });

  const makeRow = (overrides: Record<string, unknown> = {}) => ({
    id: 'pref-1',
    userId: 'user-1',
    name: 'default',
    targetTitles: JSON.stringify(['Staff Engineer']),
    skills: JSON.stringify(['TypeScript']),
    locations: JSON.stringify(['Remote']),
    workModes: JSON.stringify(['remote']),
    seniority: JSON.stringify(['staff']),
    excludedCompanies: JSON.stringify([]),
    excludedKeywords: JSON.stringify([]),
    rankingWeights: JSON.stringify(DEFAULT_RANKING_WEIGHTS),
    createdAt: new Date(),
    updatedAt: new Date(),
    ...overrides,
  });

  it('findDefault filters explicitly by userId: null to prevent claiming user records', async () => {
    mockPrisma.searchPreferences.findFirst.mockResolvedValue(null);
    await repo.findDefault();
    expect(mockPrisma.searchPreferences.findFirst).toHaveBeenCalledWith({
      where: { name: 'default', userId: null },
      orderBy: { createdAt: 'asc' },
    });
  });

  it('creates and updates user preferences while serializing arrays and weights', async () => {
    const row = makeRow();
    mockPrisma.searchPreferences.findFirst.mockResolvedValue(null);
    mockPrisma.searchPreferences.create.mockResolvedValue(row);

    const created = await repo.findOrCreateForUser('user-1');
    expect(created.userId).toBe('user-1');
    expect(created.skills).toEqual(['TypeScript']);

    mockPrisma.searchPreferences.findUnique.mockResolvedValue(null);
    await expect(repo.update('missing', {})).rejects.toThrow(NotFoundError);
  });
});
