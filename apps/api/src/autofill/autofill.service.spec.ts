import { Test, TestingModule } from '@nestjs/testing';
import { NotFoundException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { AutofillService } from './autofill.service';
import { AutofillRepository } from './autofill.repository';
import { EncryptionUtil } from '../common/crypto/encryption';

describe('AutofillService', () => {
  let service: AutofillService;
  const encryptionKey = 'unit-test-encryption-key-32chars-minimum!';

  const mockRepository = {
    findUserAggregate: jest.fn(),
    upsertAutofillProfile: jest.fn(),
    createEducation: jest.fn(),
    updateEducation: jest.fn(),
    deleteEducation: jest.fn(),
    createCertification: jest.fn(),
    updateCertification: jest.fn(),
    deleteCertification: jest.fn(),
    createLanguage: jest.fn(),
    updateLanguage: jest.fn(),
    deleteLanguage: jest.fn(),
    listApplicationAnswers: jest.fn(),
    upsertApplicationAnswers: jest.fn(),
    deleteApplicationAnswer: jest.fn(),
  };

  beforeEach(async () => {
    jest.clearAllMocks();
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        AutofillService,
        { provide: AutofillRepository, useValue: mockRepository },
        {
          provide: ConfigService,
          useValue: {
            get: jest.fn((key: string) => (key === 'ENCRYPTION_KEY' ? encryptionKey : undefined)),
          },
        },
      ],
    }).compile();

    service = module.get<AutofillService>(AutofillService);
  });

  it('derives first and last name from UserProfile when no autofillProfile row exists', async () => {
    mockRepository.findUserAggregate.mockResolvedValue({
      id: 'user-1',
      email: 'virat@example.com',
      profile: {
        name: 'Virat Tripathi',
        headline: 'Staff Engineer',
        citizenship: 'India',
        openToRelocation: true,
        needsVisaSponsorship: false,
        targetCompensation: '2800000 INR',
      },
      autofillProfile: null,
      educations: [],
      certifications: [],
      languages: [],
      experiences: [],
      documents: [{ id: 'doc-1', fileName: 'Virat_CV.pdf', mimeType: 'application/pdf' }],
    });

    const bundle = await service.getProfileBundle('user-1');

    expect(bundle.email).toBe('virat@example.com');
    expect(bundle.autofillProfile.firstName).toBe('Virat');
    expect(bundle.autofillProfile.lastName).toBe('Tripathi');
    expect(bundle.autofillProfile.eeoPreferences).toBeNull();
    expect(bundle.primaryResume?.fileName).toBe('Virat_CV.pdf');
  });

  it('decrypts stored EEO preferences transparently', async () => {
    const encrypted = EncryptionUtil.encrypt(
      JSON.stringify({ gender: 'Male', veteranStatus: 'Not a veteran' }),
      encryptionKey,
    );

    mockRepository.findUserAggregate.mockResolvedValue({
      id: 'user-1',
      email: 'virat@example.com',
      profile: {
        name: 'Virat Tripathi',
        headline: null,
        citizenship: null,
        openToRelocation: false,
        needsVisaSponsorship: false,
        targetCompensation: null,
      },
      autofillProfile: {
        userId: 'user-1',
        firstName: 'Virat',
        middleName: null,
        lastName: 'Tripathi',
        preferredName: null,
        mobilePhone: '+91 9876543210',
        homePhone: null,
        addressLine1: '42 MG Road',
        addressLine2: null,
        city: 'Bengaluru',
        stateProvince: 'Karnataka',
        postalCode: '560001',
        countryCode: 'IN',
        linkedinUrl: null,
        githubUrl: null,
        portfolioUrl: null,
        noticePeriodDays: 30,
        earliestStartDate: null,
        salaryExpectationMin: null,
        salaryExpectationMax: null,
        salaryCurrency: 'INR',
        salaryPeriod: 'annual',
        workAuthByCountry: JSON.stringify({ IN: { authorized: true, requiresSponsorship: false } }),
        eeoEncrypted: encrypted,
        preferredDocFormat: 'pdf',
        updatedAt: new Date(),
      },
      educations: [],
      certifications: [],
      languages: [],
      experiences: [],
      documents: [],
    });

    const bundle = await service.getProfileBundle('user-1');

    expect(bundle.autofillProfile.eeoPreferences).toEqual({
      gender: 'Male',
      veteranStatus: 'Not a veteran',
    });
    expect(bundle.autofillProfile.workAuthByCountry).toEqual({
      IN: { authorized: true, requiresSponsorship: false },
    });
  });

  it('encrypts optional EEO choices before persisting and omits encryption when empty', async () => {
    mockRepository.findUserAggregate.mockResolvedValue({
      id: 'user-1',
      email: 'virat@example.com',
      profile: null,
      autofillProfile: null,
      educations: [],
      certifications: [],
      languages: [],
      experiences: [],
      documents: [],
    });

    await service.upsertAutofillProfile('user-1', {
      firstName: 'Virat',
      lastName: 'Tripathi',
      workAuthByCountry: {},
      preferredDocFormat: 'pdf',
      eeoPreferences: { gender: 'Male', veteranStatus: null, disabilityStatus: null },
    });

    const savedPayload = mockRepository.upsertAutofillProfile.mock.calls[0][1];
    expect(typeof savedPayload.eeoEncrypted).toBe('string');
    expect(savedPayload.eeoEncrypted).not.toContain('Male');
    expect(JSON.parse(EncryptionUtil.decrypt(savedPayload.eeoEncrypted, encryptionKey))).toEqual({
      gender: 'Male',
      veteranStatus: null,
      disabilityStatus: null,
    });

    await service.upsertAutofillProfile('user-1', {
      firstName: 'Virat',
      lastName: 'Tripathi',
      workAuthByCountry: {},
      preferredDocFormat: 'pdf',
      eeoPreferences: null,
    });

    expect(mockRepository.upsertAutofillProfile.mock.calls[1][1].eeoEncrypted).toBeNull();
  });

  it('throws NotFoundException if user does not exist', async () => {
    mockRepository.findUserAggregate.mockResolvedValue(null);
    await expect(service.getProfileBundle('missing-user')).rejects.toThrow(NotFoundException);
  });

  it('hydrates location and compensation fallbacks from profile/preferences and lists multiple CVs', async () => {
    mockRepository.findUserAggregate.mockResolvedValue({
      id: 'user-1',
      email: 'virat@example.com',
      profile: {
        name: 'Virat Tripathi',
        headline: 'Full Stack Developer',
        citizenship: 'India',
        openToRelocation: true,
        needsVisaSponsorship: false,
        currentCompensation: '2200000 INR',
        targetCompensation: '2800000 INR',
        targetLocations: JSON.stringify(['Bengaluru, India']),
      },
      preferences: [
        {
          locations: JSON.stringify(['Remote']),
          targetTitles: JSON.stringify(['Full Stack Developer']),
        },
      ],
      autofillProfile: null,
      educations: [],
      certifications: [],
      languages: [],
      experiences: [],
      documents: [
        {
          id: 'cv-1',
          title: 'Full Stack CV',
          targetRole: 'Full Stack Developer',
          fileName: 'Virat_FS.pdf',
          mimeType: 'application/pdf',
          isPrimary: true,
        },
        {
          id: 'cv-2',
          title: 'Backend CV',
          targetRole: 'Backend Engineer',
          fileName: 'Virat_BE.pdf',
          mimeType: 'application/pdf',
          isPrimary: false,
        },
      ],
    });

    const bundle = await service.getProfileBundle('user-1');

    expect(bundle.autofillProfile.city).toBe('Bengaluru');
    expect(bundle.autofillProfile.countryCode).toBe('IN');
    expect(bundle.autofillProfile.salaryExpectationMax).toBe(2800000);
    expect(bundle.autofillProfile.salaryCurrency).toBe('INR');
    expect(bundle.currentCompensation).toBe('2200000 INR');
    expect(bundle.primaryResume?.id).toBe('cv-1');
    expect(bundle.resumes?.map((r) => r.id)).toEqual(['cv-1', 'cv-2']);
  });

  it('normalizes and deduplicates batch application answers before upserting', async () => {
    mockRepository.upsertApplicationAnswers.mockResolvedValue([
      {
        id: 'ans-1',
        userId: 'user-1',
        normalizedQuestion: 'how have you leveraged ai',
        questionText: 'How have you leveraged AI?',
        canonicalSlot: null,
        answerText: 'Used structured LLM pipelines.',
        answerFormat: 'text',
        source: 'ai_draft',
        jobTitle: 'Full Stack Developer',
        company: 'Syfe',
        usageCount: 1,
        lastUsedAt: new Date(),
        createdAt: new Date(),
        updatedAt: new Date(),
      },
    ]);

    const res = await service.saveApplicationAnswersBatch('user-1', {
      answers: [
        {
          questionText: 'How have you leveraged AI?*',
          answerText: 'First draft',
          answerFormat: 'text',
          source: 'ai_draft',
        },
        {
          questionText: 'How have you leveraged AI?',
          answerText: 'Used structured LLM pipelines.',
          answerFormat: 'text',
          source: 'ai_draft',
        },
      ],
      jobTitle: 'Full Stack Developer',
      company: 'Syfe',
    });

    expect(mockRepository.upsertApplicationAnswers).toHaveBeenCalledWith('user-1', [
      expect.objectContaining({
        normalizedQuestion: 'how have you leveraged ai',
        answerText: 'Used structured LLM pipelines.',
        source: 'ai_draft',
        company: 'Syfe',
      }),
    ]);
    expect(res.savedCount).toBe(1);
  });

  it('preserves existing eeoEncrypted when eeoPreferences is omitted and recovers cleanly from corrupted ciphertext', async () => {
    mockRepository.findUserAggregate.mockResolvedValue({
      id: 'user-1',
      email: 'virat@example.com',
      profile: { name: 'Virat Tripathi', targetLocations: '[]', relocationLocations: '[]' },
      preferences: [],
      autofillProfile: {
        userId: 'user-1',
        firstName: 'Virat',
        middleName: null,
        lastName: 'Tripathi',
        preferredName: null,
        mobilePhone: null,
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
        eeoEncrypted: 'corrupted-not-valid-hex-or-auth-tag',
        preferredDocFormat: 'pdf',
        updatedAt: new Date(),
      },
      educations: [],
      certifications: [],
      languages: [],
      experiences: [],
      documents: [],
      applicationAnswers: [],
    });

    const bundle = await service.getProfileBundle('user-1');
    expect(bundle.autofillProfile.eeoPreferences).toBeNull();

    await service.upsertAutofillProfile('user-1', {
      firstName: 'Virat',
      lastName: 'Tripathi',
      workAuthByCountry: {},
      preferredDocFormat: 'pdf',
    });

    const payload = mockRepository.upsertAutofillProfile.mock.calls[0][1];
    expect(payload.eeoEncrypted).toBeUndefined();
  });
});
