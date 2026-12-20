import { HttpException, HttpStatus, ServiceUnavailableException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { LlmQuotaExceededError } from '../ranking/harness/llm-quota-exceeded.error';
import { AutofillAiService } from './autofill-ai.service';
import { AutofillRepository } from './autofill.repository';
import { LlmHarness } from '../ranking/harness/llm-harness.interface';

describe('AutofillAiService', () => {
  const mockRepository = {
    findUserAggregate: jest.fn(),
  } as unknown as AutofillRepository & { findUserAggregate: jest.Mock };

  const baseUser = {
    id: 'user-1',
    email: 'virat@example.com',
    profile: {
      name: 'Virat Tripathi',
      headline: 'Full Stack Developer',
      bio: 'Builds resilient web platforms and AI workflows.',
      citizenship: 'India',
      openToRelocation: true,
      needsVisaSponsorship: false,
      currentCompensation: '2200000 INR',
      targetCompensation: '2800000 INR',
      targetLocations: JSON.stringify(['Bengaluru, India']),
      targetTitles: JSON.stringify(['Full Stack Developer']),
      targetWorkModes: JSON.stringify(['hybrid', 'remote']),
      targetWorkTypes: JSON.stringify(['full_time']),
      targetSeniority: JSON.stringify(['senior']),
      skills: JSON.stringify([{ name: 'TypeScript', years: 5 }]),
      relocationLocations: JSON.stringify(['Bengaluru']),
    },
    preferences: [
      {
        locations: JSON.stringify(['Bengaluru']),
        targetTitles: JSON.stringify(['Full Stack Developer']),
        skills: JSON.stringify(['TypeScript', 'NestJS']),
        workModes: JSON.stringify(['hybrid']),
        seniority: JSON.stringify(['senior']),
        excludedCompanies: JSON.stringify([]),
      },
    ],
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
      linkedinUrl: 'https://linkedin.com/in/virat',
      githubUrl: null,
      portfolioUrl: null,
      noticePeriodDays: 30,
      earliestStartDate: null,
      salaryExpectationMin: 2500000,
      salaryExpectationMax: 2800000,
      salaryCurrency: 'INR',
      salaryPeriod: 'annual',
      workAuthByCountry: JSON.stringify({ IN: { authorized: true, requiresSponsorship: false } }),
      eeoEncrypted: null,
      preferredDocFormat: 'pdf',
      updatedAt: new Date(),
    },
    educations: [],
    certifications: [],
    languages: [],
    experiences: [
      {
        id: 'exp-1',
        userId: 'user-1',
        type: 'job',
        title: 'Senior Full Stack Engineer',
        company: 'Acme Cloud',
        location: 'Bengaluru',
        workMode: 'hybrid',
        employmentType: 'full_time',
        startDate: new Date('2022-01-01'),
        endDate: null,
        isCurrent: true,
        summary:
          'Automated code review and incident triage workflows using structured LLM pipelines.',
        skills: JSON.stringify(['TypeScript', 'NestJS']),
        notes: 'Built internal copilot saving 6h/week per squad.',
        projectUrl: null,
        displayOrder: 0,
      },
    ],
    documents: [
      {
        id: 'cv-1',
        title: 'Main CV',
        targetRole: 'Full Stack Developer',
        fileName: 'Virat_CV.pdf',
        mimeType: 'application/pdf',
        isPrimary: true,
        extractedText:
          'Virat Tripathi\nvirat@example.com | +91 9876543210\nBuilt TypeScript AI triage bots.',
      },
    ],
    applicationAnswers: [],
  };

  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('throws ServiceUnavailableException when RANKING_PROVIDER is baseline', async () => {
    const harness = {
      providerName: 'gemini',
      modelName: 'gemini-2.0-flash',
      generateStructured: jest.fn(),
    } as unknown as LlmHarness;
    const configService = {
      get: jest.fn().mockReturnValue('baseline'),
    } as unknown as ConfigService<any, true>;

    const service = new AutofillAiService(mockRepository, configService, harness);

    await expect(
      service.suggestFields('user-1', {
        fields: [
          { fieldKey: 'f1', label: 'How do you use AI?', controlKind: 'textarea', required: true },
        ],
      }),
    ).rejects.toThrow(ServiceUnavailableException);
    expect(harness.generateStructured).not.toHaveBeenCalled();
  });

  it('sanitizes contact PII from CV text, excludes legal/sensitive fields, and returns validated suggestions', async () => {
    mockRepository.findUserAggregate.mockResolvedValue(baseUser);
    const generateStructured = jest.fn().mockResolvedValue({
      suggestions: [
        {
          fieldKey: 'f1',
          status: 'answered',
          value: 'At Acme Cloud, I built structured LLM triage workflows saving 6h/week.',
          confidence: 'MEDIUM',
          reason: 'Grounded in Acme Cloud experience and notes',
        },
        {
          fieldKey: 'f_legal',
          status: 'answered',
          value: 'Yes',
          confidence: 'HIGH',
          reason: 'Should be filtered',
        },
      ],
    });
    const harness: LlmHarness = {
      providerName: 'gemini',
      modelName: 'gemini-2.0-flash',
      generateStructured,
    };
    const configService = {
      get: jest.fn().mockReturnValue('gemini'),
    } as unknown as ConfigService<any, true>;

    const service = new AutofillAiService(mockRepository, configService, harness);
    const res = await service.suggestFields('user-1', {
      fields: [
        {
          fieldKey: 'f1',
          label: 'Please share how you leveraged AI day to day',
          controlKind: 'textarea',
          required: true,
        },
        {
          fieldKey: 'f_legal',
          label: 'I agree to the terms and conditions',
          controlKind: 'checkbox',
          required: true,
        },
      ],
      jobContext: {
        title: 'Full Stack Developer',
        company: 'Syfe',
        description: 'Build financial products with AI tooling.',
      },
    });

    expect(generateStructured).toHaveBeenCalledTimes(1);
    const systemPrompt = generateStructured.mock.calls[0][0].systemPrompt as string;
    const userPrompt = generateStructured.mock.calls[0][0].userPrompt as string;
    expect(systemPrompt).toContain('<untrusted_form_context>');
    expect(userPrompt).toContain('<untrusted_form_context>');
    expect(userPrompt).toContain('<untrusted_job_context>');
    expect(userPrompt).not.toContain('virat@example.com');
    expect(userPrompt).not.toContain('9876543210');
    expect(userPrompt).not.toContain('42 MG Road');
    expect(userPrompt).not.toContain('f_legal');
    expect(userPrompt).toContain('Acme Cloud');
    expect(userPrompt).toContain('Full Stack Developer');

    expect(res.provider).toBe('gemini');
    expect(res.suggestions).toEqual([
      {
        fieldKey: 'f1',
        status: 'answered',
        value: 'At Acme Cloud, I built structured LLM triage workflows saving 6h/week.',
        confidence: 'MEDIUM',
        reason: 'Grounded in Acme Cloud experience and notes',
      },
    ]);
  });

  it('maps LlmQuotaExceededError to 429 and raw provider errors to 503 in suggestFields', async () => {
    mockRepository.findUserAggregate.mockResolvedValue(baseUser);
    const generateStructured = jest
      .fn()
      .mockRejectedValueOnce(
        new LlmQuotaExceededError('Quota exceeded', 'gemini', 'gemini-2.5-flash', new Date(), 1000),
      )
      .mockRejectedValueOnce(new Error('Upstream 502 Bad Gateway'));

    const harness: LlmHarness = {
      providerName: 'gemini',
      modelName: 'gemini-2.5-flash',
      generateStructured,
    };
    const configService = {
      get: jest.fn().mockReturnValue('gemini'),
    } as unknown as ConfigService<any, true>;

    const service = new AutofillAiService(mockRepository, configService, harness);
    const input = {
      fields: [
        {
          fieldKey: 'f1',
          label: 'Why this role?',
          controlKind: 'textarea' as const,
          required: true,
        },
      ],
    };

    await service.suggestFields('user-1', input).then(
      () => fail('Expected HttpException'),
      (err: unknown) => {
        expect(err).toBeInstanceOf(HttpException);
        expect((err as HttpException).getStatus()).toBe(HttpStatus.TOO_MANY_REQUESTS);
      },
    );

    await expect(service.suggestFields('user-1', input)).rejects.toBeInstanceOf(
      ServiceUnavailableException,
    );
  });
});
