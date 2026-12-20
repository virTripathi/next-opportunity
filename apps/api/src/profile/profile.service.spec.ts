import { UnauthorizedException } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { ProfileService } from './profile.service';
import { PrismaService } from '../storage/prisma.service';

describe('ProfileService', () => {
  let service: ProfileService;

  const mockPrisma = {
    user: {
      findUnique: jest.fn(),
      upsert: jest.fn(),
      create: jest.fn(),
    },
    userProfile: {
      findUnique: jest.fn(),
      findFirst: jest.fn(),
      create: jest.fn(),
      upsert: jest.fn(),
    },
    userExperience: {
      findMany: jest.fn(),
      findUnique: jest.fn(),
      create: jest.fn(),
      update: jest.fn(),
      delete: jest.fn(),
    },
  };

  beforeEach(async () => {
    jest.clearAllMocks();
    mockPrisma.user.findUnique.mockResolvedValue({ id: 'user-1', email: 'virat@example.com' });
    mockPrisma.user.upsert.mockResolvedValue({
      id: 'default-user',
      email: 'default-user@local.dev',
    });

    const module: TestingModule = await Test.createTestingModule({
      providers: [ProfileService, { provide: PrismaService, useValue: mockPrisma }],
    }).compile();

    service = module.get<ProfileService>(ProfileService);
  });

  describe('getProfile', () => {
    it('should return deserialized profile when found', async () => {
      mockPrisma.userProfile.findUnique.mockResolvedValue({
        id: 'user-1',
        name: 'Virat Tripathi',
        user: { email: 'virat@example.com' },
        headline: 'Staff Backend Engineer',
        bio: 'Passionate about distributed systems',
        openToRelocation: true,
        relocationLocations: JSON.stringify(['Germany', 'UK']),
        needsVisaSponsorship: true,
        citizenship: 'India',
        targetWorkTypes: JSON.stringify(['full_time', 'b2b']),
        targetWorkModes: JSON.stringify(['remote']),
        targetSeniority: JSON.stringify(['lead', 'senior']),
        targetLocations: JSON.stringify(['Berlin', 'London']),
        targetTitles: JSON.stringify(['Lead Engineer', 'Staff Engineer']),
        skills: JSON.stringify([{ name: 'TypeScript', years: 8, level: 'expert' }]),
        excludedCompanies: JSON.stringify(['Evil Corp']),
        excludedKeywords: JSON.stringify(['Crypto']),
        documents: [],
        experiences: [],
      });

      const profile = await service.getProfile('user-1');

      expect(profile.name).toBe('Virat Tripathi');
      expect(profile.email).toBe('virat@example.com');
      expect(profile.openToRelocation).toBe(true);
      expect(profile.relocationLocations).toEqual(['Germany', 'UK']);
      expect(profile.targetWorkTypes).toEqual(['full_time', 'b2b']);
      expect(profile.skills).toEqual([{ name: 'TypeScript', years: 8, level: 'expert' }]);
    });

    it('exposes user.documents at top level of deserialized profile', async () => {
      mockPrisma.userProfile.findUnique.mockResolvedValue({
        id: 'user-1',
        name: 'Virat Tripathi',
        relocationLocations: '[]',
        targetWorkTypes: '[]',
        targetWorkModes: '[]',
        targetSeniority: '[]',
        targetLocations: '[]',
        targetTitles: '[]',
        skills: '[]',
        excludedCompanies: '[]',
        excludedKeywords: '[]',
        user: {
          email: 'virat@example.com',
          experiences: [],
          documents: [
            {
              id: 'doc-1',
              userId: 'user-1',
              type: 'cv',
              title: 'Resume.pdf',
              fileName: 'Resume.pdf',
              isPrimary: true,
              storageProvider: 'local',
              storageKey: '123_Resume.pdf',
              mimeType: 'application/pdf',
            },
          ],
        },
      });

      const profile = await service.getProfile('user-1');
      expect(profile.documents).toHaveLength(1);
      expect(profile.documents?.[0]?.fileName).toBe('Resume.pdf');
    });

    it('should auto-create default profile if not found', async () => {
      mockPrisma.userProfile.findUnique.mockResolvedValue(null);
      mockPrisma.userProfile.create.mockResolvedValue({
        id: 'default-user',
        name: 'Candidate',
        headline: 'Software Engineer',
        relocationLocations: '[]',
        targetWorkTypes: JSON.stringify(['full_time', 'b2b']),
        targetWorkModes: JSON.stringify(['remote']),
        targetSeniority: JSON.stringify(['senior']),
        targetLocations: '[]',
        targetTitles: '[]',
        skills: '[]',
        excludedCompanies: '[]',
        excludedKeywords: '[]',
        documents: [],
        experiences: [],
      });

      const profile = await service.getProfile('default-user');

      expect(profile.name).toBe('Candidate');
      expect(mockPrisma.userProfile.create).toHaveBeenCalled();
    });
  });

  describe('upsertProfile', () => {
    it('should serialize fields and return clean arrays', async () => {
      mockPrisma.userProfile.upsert.mockResolvedValue({
        id: 'user-1',
        name: 'Alex Developer',
        openToRelocation: false,
        relocationLocations: '[]',
        needsVisaSponsorship: false,
        targetWorkTypes: JSON.stringify(['full_time']),
        targetWorkModes: JSON.stringify(['remote', 'hybrid']),
        targetSeniority: JSON.stringify(['senior']),
        targetLocations: JSON.stringify(['Remote']),
        targetTitles: JSON.stringify(['Backend Engineer']),
        skills: JSON.stringify([{ name: 'Node.js', years: 5 }]),
        excludedCompanies: '[]',
        excludedKeywords: '[]',
        documents: [],
        experiences: [],
      });

      const updated = await service.upsertProfile('user-1', {
        name: 'Alex Developer',
        openToRelocation: false,
        relocationLocations: [],
        needsVisaSponsorship: false,
        targetWorkTypes: ['full_time'],
        targetWorkModes: ['remote', 'hybrid'],
        targetSeniority: ['senior'],
        targetLocations: ['Remote'],
        targetTitles: ['Backend Engineer'],
        skills: [{ name: 'Node.js', years: 5 }],
        excludedCompanies: [],
        excludedKeywords: [],
      });

      expect(updated.name).toBe('Alex Developer');
      expect(updated.targetWorkModes).toEqual(['remote', 'hybrid']);
    });

    it('synchronizes search preferences when profile skills or target criteria are updated without wiping omitted fields', async () => {
      const mockPreferencesService = {
        updateForUser: jest.fn().mockResolvedValue({}),
      };

      const module: TestingModule = await Test.createTestingModule({
        providers: [
          ProfileService,
          { provide: PrismaService, useValue: mockPrisma },
          { provide: 'PreferencesServiceMock', useValue: mockPreferencesService },
        ],
      }).compile();
      void module;

      const syncedService = new (ProfileService as any)(mockPrisma, mockPreferencesService);

      mockPrisma.userProfile.upsert.mockResolvedValue({
        id: 'user-1',
        name: 'Alex Developer',
        openToRelocation: false,
        relocationLocations: '[]',
        needsVisaSponsorship: false,
        targetWorkTypes: JSON.stringify(['full_time']),
        targetWorkModes: JSON.stringify(['remote']),
        targetSeniority: JSON.stringify(['senior']),
        targetLocations: JSON.stringify(['Remote']),
        targetTitles: JSON.stringify(['Backend Engineer']),
        skills: JSON.stringify([{ name: 'TypeScript', years: 5 }]),
        excludedCompanies: '[]',
        excludedKeywords: '[]',
        user: { email: 'alex@example.com', documents: [], experiences: [] },
      });

      await syncedService.upsertProfile('user-1', {
        skills: [{ name: 'TypeScript', years: 5 }],
      });

      const upsertCall = mockPrisma.userProfile.upsert.mock.calls[0][0];
      expect(upsertCall.update).not.toHaveProperty('name');
      expect(upsertCall.update).not.toHaveProperty('targetTitles');
      expect(upsertCall.update).toHaveProperty('skills');

      expect(mockPreferencesService.updateForUser).toHaveBeenCalledWith('user-1', {
        skills: ['TypeScript'],
      });
    });
  });

  describe('experiences', () => {
    it('should add work experience with short notes and skills', async () => {
      mockPrisma.userProfile.findUnique.mockResolvedValue({
        id: 'user-1',
        relocationLocations: '[]',
        targetWorkTypes: '[]',
        targetWorkModes: '[]',
        targetSeniority: '[]',
        targetLocations: '[]',
        targetTitles: '[]',
        skills: '[]',
        excludedCompanies: '[]',
        excludedKeywords: '[]',
      });

      mockPrisma.userExperience.create.mockResolvedValue({
        id: 'exp-1',
        userId: 'user-1',
        type: 'job',
        title: 'Lead Architect',
        company: 'Fintech Corp',
        workMode: 'remote',
        employmentType: 'full_time',
        skills: JSON.stringify(['NestJS', 'PostgreSQL', 'Redis']),
        notes: 'Led migration from legacy Ruby service to NestJS, 50% p99 latency cut',
      });

      const created = await service.addExperience('user-1', {
        type: 'job',
        title: 'Lead Architect',
        company: 'Fintech Corp',
        workMode: 'remote',
        employmentType: 'full_time',
        skills: ['NestJS', 'PostgreSQL', 'Redis'],
        notes: 'Led migration from legacy Ruby service to NestJS, 50% p99 latency cut',
        isCurrent: true,
        displayOrder: 0,
      });

      expect(created.title).toBe('Lead Architect');
      expect(created.skills).toEqual(['NestJS', 'PostgreSQL', 'Redis']);
      expect(created.notes).toContain('50% p99 latency cut');
    });

    it('rejects missing userId with UnauthorizedException instead of default-user fallback', async () => {
      await expect(service.getProfile(undefined as any)).rejects.toThrow(UnauthorizedException);
      await expect(service.upsertProfile('', { name: 'Hacker' })).rejects.toThrow(
        UnauthorizedException,
      );
    });
  });

  describe('getReadiness', () => {
    it('computes profile, CV, and freeCvExtractionAvailable flags accurately', async () => {
      const prismaWithDocs = {
        ...mockPrisma,
        userDocument: { count: jest.fn().mockResolvedValue(1) },
      };
      const moduleWithConfig = await Test.createTestingModule({
        providers: [
          ProfileService,
          { provide: PrismaService, useValue: prismaWithDocs },
          {
            provide: (await import('@nestjs/config')).ConfigService,
            useValue: {
              get: jest.fn((key: string) => {
                if (key === 'RANKING_PROVIDER') return 'gemini';
                if (key === 'GEMINI_API_KEY') return 'server-key';
                return undefined;
              }),
            },
          },
        ],
      }).compile();

      const readinessService = moduleWithConfig.get<ProfileService>(ProfileService);
      mockPrisma.user.findUnique.mockResolvedValue({ freeCvExtractionUsedAt: null });
      mockPrisma.userProfile.findUnique.mockResolvedValue({
        skills: JSON.stringify([{ name: 'TypeScript' }, { name: 'NestJS' }]),
        targetTitles: JSON.stringify(['Backend Engineer']),
      });

      const readiness = await readinessService.getReadiness('user-1');

      expect(readiness).toEqual({
        hasProfileCriteria: true,
        hasCvDocument: true,
        skillsCount: 2,
        targetTitlesCount: 1,
        freeCvExtractionAvailable: true,
        serverLlmConfigured: true,
        serverFallbackRanking: false,
      });
    });
  });
});
