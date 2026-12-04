import { UnauthorizedException } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { PreferencesService } from './preferences.service';
import { PreferencesRepository } from './preferences.repository';
import { PreferencesController } from './preferences.controller';
import { DEFAULT_RANKING_WEIGHTS, SearchPreferences } from '@next-opportunity/shared-types';

describe('PreferencesService & Controller', () => {
  let service: PreferencesService;
  let controller: PreferencesController;
  let mockRepo: jest.Mocked<PreferencesRepository>;

  const mockPref: SearchPreferences<Date> = {
    id: 'pref-1',
    userId: 'user-1',
    name: 'default',
    targetTitles: ['Backend Engineer'],
    skills: ['TypeScript'],
    locations: ['Remote'],
    workModes: ['remote'],
    seniority: ['senior'],
    excludedCompanies: [],
    excludedKeywords: [],
    rankingWeights: DEFAULT_RANKING_WEIGHTS,
    createdAt: new Date(),
    updatedAt: new Date(),
  };

  beforeEach(async () => {
    mockRepo = {
      findDefault: jest.fn().mockResolvedValue(mockPref),
      findById: jest.fn().mockResolvedValue(mockPref),
      create: jest.fn().mockResolvedValue(mockPref),
      update: jest.fn().mockImplementation((id, dto) => Promise.resolve({ ...mockPref, ...dto })),
      findOrCreateDefault: jest.fn().mockResolvedValue(mockPref),
      findOrCreateForUser: jest.fn().mockResolvedValue(mockPref),
      findByUserId: jest.fn().mockResolvedValue(mockPref),
    };

    const module: TestingModule = await Test.createTestingModule({
      controllers: [PreferencesController],
      providers: [PreferencesService, { provide: PreferencesRepository, useValue: mockRepo }],
    }).compile();

    service = module.get<PreferencesService>(PreferencesService);
    controller = module.get<PreferencesController>(PreferencesController);
  });

  it('retrieves user preferences with ranking weights via controller', async () => {
    const result = await controller.getPreferences('user-1');
    expect(mockRepo.findOrCreateForUser).toHaveBeenCalledWith('user-1');
    expect(result.rankingWeights).toEqual(DEFAULT_RANKING_WEIGHTS);
  });

  it('updates ranking weights successfully', async () => {
    const updatedWeights = {
      experience: 0.5,
      skills: 0.25,
      title: 0.15,
      workMode: 0.1,
      compensation: 0.0,
    };

    const result = await controller.updatePreferences({ rankingWeights: updatedWeights }, 'user-1');

    expect(mockRepo.update).toHaveBeenCalledWith(
      'pref-1',
      expect.objectContaining({
        rankingWeights: updatedWeights,
      }),
    );
    expect(result.rankingWeights).toEqual(updatedWeights);
  });

  it('rejects unauthenticated requests without falling back to default-user', async () => {
    await expect(controller.getPreferences(undefined as any)).rejects.toThrow(
      UnauthorizedException,
    );
    await expect(controller.updatePreferences({}, '' as any)).rejects.toThrow(
      UnauthorizedException,
    );
    await expect(service.findOrCreateForUser('' as any)).rejects.toThrow(UnauthorizedException);
  });
});
