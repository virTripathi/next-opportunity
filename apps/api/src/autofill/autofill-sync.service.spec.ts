import { Test, TestingModule } from '@nestjs/testing';
import { AutofillSyncService } from './autofill-sync.service';
import { PrismaService } from '../storage/prisma.service';
import { ProfileService } from '../profile/profile.service';
import { PreferencesService } from '../preferences/preferences.service';

describe('AutofillSyncService', () => {
  let service: AutofillSyncService;

  const mockPrisma = {
    user: { findUnique: jest.fn() },
    candidateAutofillProfile: { upsert: jest.fn() },
    candidateEducation: { create: jest.fn() },
    candidateCertification: { create: jest.fn() },
    candidateLanguage: { create: jest.fn() },
  };

  const mockProfileService = {
    getProfile: jest.fn(),
    upsertProfile: jest.fn(),
    addExperience: jest.fn(),
  };

  const mockPreferencesService = {
    findOrCreateForUser: jest.fn(),
    updatePreferences: jest.fn(),
  };

  beforeEach(async () => {
    jest.clearAllMocks();
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        AutofillSyncService,
        { provide: PrismaService, useValue: mockPrisma },
        { provide: ProfileService, useValue: mockProfileService },
        { provide: PreferencesService, useValue: mockPreferencesService },
      ],
    }).compile();

    service = module.get<AutofillSyncService>(AutofillSyncService);
  });

  it('fills missing autofill fields non-destructively without overwriting manually edited values', async () => {
    mockPrisma.user.findUnique.mockResolvedValue({
      id: 'user-1',
      email: 'virat@example.com',
      profile: {
        id: 'user-1',
        name: 'Virat Tripathi',
        headline: 'Senior Engineer',
        bio: null,
        openToRelocation: true,
        relocationLocations: '[]',
        needsVisaSponsorship: false,
        citizenship: null,
        targetWorkTypes: '["full_time"]',
        targetWorkModes: '["remote"]',
        targetSeniority: '["senior"]',
        targetLocations: '[]',
        targetTitles: '[]',
        skills: '[]',
        excludedCompanies: '[]',
        excludedKeywords: '[]',
      },
      autofillProfile: {
        userId: 'user-1',
        firstName: 'Virat',
        middleName: null,
        lastName: 'Tripathi',
        preferredName: null,
        mobilePhone: '+91 9999999999', // manually set by user -> must NOT be overwritten
        homePhone: null,
        addressLine1: null,
        addressLine2: null,
        city: null,
        stateProvince: null,
        postalCode: null,
        countryCode: null,
        linkedinUrl: null,
        githubUrl: null,
        portfolioUrl: null,
        noticePeriodDays: null,
        earliestStartDate: null,
        salaryExpectationMin: null,
        salaryExpectationMax: null,
        salaryCurrency: null,
        salaryPeriod: null,
        workAuthByCountry: '{}',
        eeoEncrypted: null,
        preferredDocFormat: 'pdf',
      },
      educations: [{ institution: 'NIT Karnataka', degree: 'B.Tech' }],
      certifications: [],
      languages: [{ language: 'English', proficiency: 'native' }],
      experiences: [],
    });

    mockProfileService.getProfile.mockResolvedValue({
      id: 'user-1',
      name: 'Virat Tripathi',
      headline: 'Senior Engineer',
      targetWorkTypes: ['full_time'],
      targetWorkModes: ['remote'],
      targetSeniority: ['senior'],
      targetLocations: [],
      targetTitles: [],
      skills: [],
      excludedCompanies: [],
      excludedKeywords: [],
    });
    mockPreferencesService.findOrCreateForUser.mockResolvedValue({
      id: 'pref-1',
      locations: [],
      skills: [],
      targetTitles: [],
    });

    const report = await service.syncFromExtraction('user-1', {
      skills: [{ name: 'TypeScript', category: 'language' }],
      targetTitles: ['Full Stack Developer'],
      inferredSeniority: ['senior'],
      inferredWorkModes: ['remote'],
      experiences: [
        {
          title: 'Full Stack Developer',
          company: 'Acme',
          location: 'Bengaluru, India',
          isCurrent: true,
          skills: ['TypeScript'],
        },
      ],
      autofillContact: {
        firstName: 'Someone',
        lastName: 'Else',
        phone: '+91 1111111111',
        city: 'Bengaluru',
        countryCode: 'IN',
        linkedinUrl: 'https://www.linkedin.com/in/virat',
        noticePeriodDays: 30,
      },
      educations: [
        { institution: 'NIT Karnataka', degree: 'B.Tech' }, // duplicate -> skipped
        { institution: 'Stanford Online', degree: 'Certificate' }, // new -> created
      ],
      certifications: [{ name: 'AWS Certified', authority: 'Amazon' }],
      languages: [
        { language: 'English', proficiency: 'native' }, // duplicate -> skipped
        { language: 'Hindi', proficiency: 'fluent' }, // new -> created
      ],
    });

    expect(mockPrisma.candidateAutofillProfile.upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        update: expect.objectContaining({
          mobilePhone: '+91 9999999999', // preserved!
          city: 'Bengaluru', // filled!
          countryCode: 'IN', // filled!
          linkedinUrl: 'https://www.linkedin.com/in/virat', // filled!
          noticePeriodDays: 30, // filled!
        }),
      }),
    );
    expect(report.addedEducations).toBe(1);
    expect(report.addedCertifications).toBe(1);
    expect(report.addedLanguages).toBe(1);
    expect(report.addedExperiences).toBe(1);
    expect(report.syncedLocations).toBe(true);
  });
});
