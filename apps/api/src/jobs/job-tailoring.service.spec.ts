import {
  BadRequestException,
  HttpException,
  HttpStatus,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { RequestContext } from '../common/context/request-context';
import { ByokKeyRequiredException } from '../common/errors';
import { LlmQuotaExceededError } from '../ranking/harness/llm-quota-exceeded.error';
import {
  JobTailoringService,
  normalizeCoverLetterSubject,
  normalizeSingleParagraphPitch,
  PITCH_MAX_CHARS,
} from './job-tailoring.service';

describe('JobTailoringService', () => {
  let prisma: any;
  let llmHarness: any;
  let configService: any;
  let service: JobTailoringService;

  beforeEach(() => {
    prisma = {
      job: { findUnique: jest.fn() },
      userProfile: { findUnique: jest.fn() },
      jobTailoredDocument: {
        findUnique: jest.fn(),
        findMany: jest.fn(),
        upsert: jest.fn(),
      },
    };
    llmHarness = {
      providerName: 'ollama',
      modelName: 'llama3.2',
      generateStructured: jest.fn(),
    };
    configService = {
      get: jest.fn((key: string) => (key === 'RANKING_PROVIDER' ? 'ollama' : undefined)),
    };
    service = new JobTailoringService(prisma, llmHarness, configService);
  });

  describe('normalizeSingleParagraphPitch', () => {
    it('collapses multi-paragraph output into one paragraph under 600 chars', () => {
      const twoPara = 'First paragraph with strong skills.\n\nSecond paragraph with more details.';
      const normalized = normalizeSingleParagraphPitch(twoPara);
      expect(normalized).not.toContain('\n');
      expect(normalized).toBe(
        'First paragraph with strong skills. Second paragraph with more details.',
      );
    });

    it('truncates long output cleanly at a sentence boundary <= 600 chars', () => {
      const longText =
        'I bring 8 years of embedded C++ and automated hardware-in-the-loop test architecture experience across aerospace and automotive programs. ' +
        'At my previous company I designed modular LabVIEW and Python test runners, authored clear design and verification specifications, and eliminated regression bottlenecks in CI. ' +
        'My background in optical metrology and Git workflows directly supports jember GmbH engineering teams across Munich. ' +
        'This extra fourth sentence pushes the total paragraph well past the six hundred character limit so it must be trimmed cleanly without cutting mid-word or breaking formatting in the UI.';
      expect(longText.length).toBeGreaterThan(PITCH_MAX_CHARS);

      const normalized = normalizeSingleParagraphPitch(longText);
      expect(normalized.length).toBeLessThanOrEqual(PITCH_MAX_CHARS);
      expect(normalized.endsWith('.')).toBe(true);
    });
  });

  it('generates and caches a grounded English cover letter and reuses cache unless regenerate=true', async () => {
    prisma.job.findUnique.mockResolvedValue({
      id: 'job-1',
      title: 'Test Systems Engineer',
      company: 'jember GmbH',
      location: 'Munich',
      description: 'Entwicklung von Treibern mit NI LabVIEW.',
      ownerUserId: 'user-1',
    });
    prisma.jobTailoredDocument.findUnique.mockResolvedValueOnce(null);
    prisma.userProfile.findUnique.mockResolvedValue({
      id: 'user-1',
      name: 'Ada Lovelace',
      headline: 'Test Automation Engineer',
      bio: 'Built hardware test tooling.',
      skills: JSON.stringify([{ name: 'Python' }, { name: 'GIT' }]),
      targetTitles: '[]',
      user: {
        email: 'ada@example.com',
        documents: [{ extractedText: '5 years developing drivers and test automation tools.' }],
        experiences: [
          {
            type: 'job',
            title: 'Senior Test Engineer',
            company: 'AeroTest',
            location: 'Berlin',
            startDate: new Date('2022-01-01'),
            endDate: null,
            isCurrent: true,
            summary: 'Built automated test runners.',
            skills: JSON.stringify(['Python', 'GIT']),
            notes: 'Led code reviews.',
          },
        ],
        educations: [],
        certifications: [],
        languages: [],
        autofillProfile: { city: 'Munich', countryCode: 'DE' },
      },
    });
    llmHarness.generateStructured.mockResolvedValue({
      subjectLine: 'Application for Test Systems Engineer',
      paragraphs: [
        'I am applying for the Test Systems Engineer role at jember GmbH.',
        'At AeroTest I developed framework-independent test tools and drivers.',
      ],
      closingLine: 'Sincerely,',
      groundedHighlights: ['Test Automation', 'GIT', 'Code Reviews'],
    });
    prisma.jobTailoredDocument.upsert.mockImplementation(async ({ create }: any) => ({
      id: 'doc-cl-1',
      ...create,
      updatedAt: new Date(),
    }));

    const created = await service.generateCoverLetter('job-1', 'user-1');
    expect(created.cached).toBe(false);
    expect(created.language).toBe('en');
    expect(created.contentMarkdown).toContain('Dear jember GmbH Hiring Team,');
    expect(created.groundedHighlights).toEqual(['Test Automation', 'GIT', 'Code Reviews']);

    // Second call returns cached without invoking LLM
    prisma.jobTailoredDocument.findUnique.mockResolvedValueOnce({
      id: 'doc-cl-1',
      jobId: 'job-1',
      contentJson: JSON.stringify({
        subjectLine: 'Application for Test Systems Engineer',
        groundedHighlights: ['Test Automation'],
      }),
      contentMarkdown: created.contentMarkdown,
      provider: 'ollama',
      model: 'llama3.2',
      updatedAt: new Date(),
    });
    const cached = await service.generateCoverLetter('job-1', 'user-1');
    expect(cached.cached).toBe(true);
    expect(llmHarness.generateStructured).toHaveBeenCalledTimes(1);
  });

  it('generates tailored English resume keeping gapsNotClaimed out of contentMarkdown', async () => {
    prisma.job.findUnique.mockResolvedValue({
      id: 'job-1',
      title: 'Test Systems Engineer',
      company: 'jember GmbH',
      description: 'Requires NI LabVIEW and S-Parameter RF measurement.',
      ownerUserId: 'user-1',
    });
    prisma.jobTailoredDocument.findUnique.mockResolvedValue(null);
    prisma.userProfile.findUnique.mockResolvedValue({
      id: 'user-1',
      name: 'Ada Lovelace',
      skills: JSON.stringify(['Python', 'GIT']),
      targetTitles: '[]',
      user: {
        email: 'ada@example.com',
        documents: [{ extractedText: 'Driver and test software engineer.' }],
        experiences: [],
        educations: [{ institution: 'TU Munich', degree: 'M.Sc.', fieldOfStudy: 'CS' }],
        certifications: [],
        languages: [],
        autofillProfile: null,
      },
    });
    llmHarness.generateStructured.mockResolvedValue({
      targetTitle: 'Test Systems Engineer',
      professionalSummary: 'Software engineer experienced in driver development and test tooling.',
      highlightedSkills: ['Python', 'GIT'],
      tailoredExperiences: [
        {
          title: 'Software Engineer',
          company: 'AeroTest',
          period: '2022 - Present',
          bullets: ['Implemented modular test drivers and specification workflows.'],
        },
      ],
      education: ['M.Sc. in CS | TU Munich'],
      certifications: [],
      gapsNotClaimed: ['NI LabVIEW', 'S-Parameter RF measurement'],
    });
    prisma.jobTailoredDocument.upsert.mockImplementation(async ({ create }: any) => ({
      id: 'doc-res-1',
      ...create,
      updatedAt: new Date(),
    }));

    const res = await service.generateTailoredResume('job-1', 'user-1');
    expect(res.gapsNotClaimed).toEqual(['NI LabVIEW', 'S-Parameter RF measurement']);
    expect(res.contentMarkdown).not.toContain('NI LabVIEW');
    expect(res.contentMarkdown).toContain('## Core Skills');
  });

  it('fails fast when candidate has no profile/CV context or RANKING_PROVIDER=baseline', async () => {
    prisma.job.findUnique.mockResolvedValue({
      id: 'job-1',
      title: 'Role',
      company: 'Co',
      ownerUserId: 'user-1',
    });
    prisma.jobTailoredDocument.findUnique.mockResolvedValue(null);
    prisma.userProfile.findUnique.mockResolvedValue(null);

    await expect(service.generateCoverLetter('job-1', 'user-1')).rejects.toThrow(
      BadRequestException,
    );

    configService.get.mockReturnValue('baseline');
    await expect(service.generateTailoredResume('job-1', 'user-1')).rejects.toThrow(
      ServiceUnavailableException,
    );

    prisma.jobTailoredDocument.findUnique.mockResolvedValue(null);
    await expect(service.getExportPayload('job-1', 'user-1', 'cover_letter')).rejects.toThrow(
      NotFoundException,
    );
  });

  it('surfaces HTTP 428 / 429 / 503 cleanly from generatePitch instead of throwing raw LLM errors', async () => {
    prisma.job.findUnique.mockResolvedValue({
      id: 'job-1',
      title: 'Role',
      company: 'Co',
      description: 'Desc',
      ownerUserId: 'user-1',
    });
    prisma.userProfile.findUnique.mockResolvedValue({
      id: 'user-1',
      name: 'Ada',
      skills: '[]',
      targetTitles: '[]',
      user: { documents: [], experiences: [] },
    });

    await RequestContext.run({ traceId: 'pitch-no-key', source: 'http' }, async () => {
      await expect(service.generatePitch('job-1', 'user-1')).rejects.toBeInstanceOf(
        ByokKeyRequiredException,
      );
    });

    llmHarness.generateStructured.mockRejectedValueOnce(
      new LlmQuotaExceededError('Quota exceeded', 'gemini', 'gemini-2.5-flash', new Date(), 1000),
    );
    await RequestContext.run(
      {
        traceId: 'pitch-quota',
        source: 'http',
        byokCredentials: { provider: 'gemini', apiKey: 'AIzaTest123456' },
      },
      () =>
        service.generatePitch('job-1', 'user-1').then(
          () => fail('Expected HttpException'),
          (err: unknown) => {
            expect(err).toBeInstanceOf(HttpException);
            expect((err as HttpException).getStatus()).toBe(HttpStatus.TOO_MANY_REQUESTS);
          },
        ),
    );

    llmHarness.generateStructured.mockRejectedValueOnce(new Error('Upstream timeout'));
    await expect(
      RequestContext.run(
        {
          traceId: 'pitch-503',
          source: 'http',
          byokCredentials: { provider: 'gemini', apiKey: 'AIzaTest123456' },
        },
        () => service.generatePitch('job-1', 'user-1'),
      ),
    ).rejects.toBeInstanceOf(ServiceUnavailableException);
  });

  it('caches generated pitch in jobTailoredDocument and passes responseSchema', async () => {
    prisma.job.findUnique.mockResolvedValue({
      id: 'job-1',
      title: 'Backend Engineer',
      company: 'Acme',
      description: 'TypeScript and Node.js',
      ownerUserId: 'user-1',
    });
    prisma.jobTailoredDocument.findUnique.mockResolvedValueOnce(null);
    prisma.userProfile.findUnique.mockResolvedValue({
      id: 'user-1',
      name: 'Ada',
      skills: '["TypeScript"]',
      targetTitles: '[]',
      user: { documents: [], experiences: [] },
    });
    llmHarness.generateStructured.mockResolvedValueOnce({
      pitchMarkdown: 'I bring strong TypeScript backend experience.',
      keyStrengths: ['TypeScript'],
    });
    prisma.jobTailoredDocument.upsert.mockResolvedValueOnce({});

    const first = await service.generatePitch('job-1', 'user-1');
    expect(first.cached).toBe(false);
    expect(llmHarness.generateStructured.mock.calls[0][0].responseSchema).toBeDefined();
    expect(prisma.jobTailoredDocument.upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        create: expect.objectContaining({ kind: 'pitch', language: 'en' }),
      }),
    );

    prisma.jobTailoredDocument.findUnique.mockResolvedValueOnce({
      contentJson: JSON.stringify({ keyStrengths: ['TypeScript'] }),
      contentMarkdown: 'I bring strong TypeScript backend experience.',
      provider: 'ollama',
      model: 'llama3.2',
    });
    const second = await service.generatePitch('job-1', 'user-1');
    expect(second.cached).toBe(true);
    expect(llmHarness.generateStructured).toHaveBeenCalledTimes(1);
  });

  it('normalizes cover letter subject lines without duplicating candidate name, role, or company', () => {
    expect(
      normalizeCoverLetterSubject(
        'Application for Full Stack Engineer (AI-Native) - Virat Tripathi',
        { title: 'Full Stack Engineer (AI-Native)', company: 'Spark Eighteen' },
        'Virat Tripathi',
      ),
    ).toBe('Application for Full Stack Engineer (AI-Native) (Spark Eighteen)');

    expect(
      normalizeCoverLetterSubject(
        'Re: Application',
        { title: 'Backend Engineer', company: 'Acme' },
        'Ada Lovelace',
      ),
    ).toBe('Application - Backend Engineer (Acme)');
  });

  it('drops corrupted prose city from contactLine, recovers CV hyperlinks, and renders openSource/projects/languages', async () => {
    prisma.job.findUnique.mockResolvedValue({
      id: 'job-1',
      title: 'Full Stack Engineer (AI-Native)',
      company: 'Spark Eighteen',
      description: 'TypeScript, NestJS, AI agents.',
      ownerUserId: 'user-1',
    });
    prisma.jobTailoredDocument.findUnique.mockResolvedValue(null);
    prisma.userProfile.findUnique.mockResolvedValue({
      id: 'user-1',
      name: 'Virat Tripathi',
      skills: JSON.stringify(['TypeScript', 'NestJS']),
      targetTitles: '[]',
      user: {
        email: 'virat@example.com',
        documents: [
          {
            extractedText:
              'Backend engineer.\n--- EMBEDDED LINKS ---\nLinkedIn: https://linkedin.com/in/virat-test\nGitHub: https://github.com/virat-test',
          },
        ],
        experiences: [],
        educations: [{ institution: 'JMI', degree: 'M.Sc.', fieldOfStudy: 'Bioinformatics' }],
        certifications: [],
        languages: [],
        autofillProfile: {
          mobilePhone: '+91 9695397301',
          city: 'platforms and distributed web systems. Experienced in Node.js/NestJS and PHP/Laravel',
          countryCode: 'IN',
          linkedinUrl: null,
          githubUrl: null,
          portfolioUrl: null,
        },
      },
    });
    llmHarness.generateStructured.mockResolvedValue({
      targetTitle: 'Full Stack Engineer (AI-Native)',
      professionalSummary: 'Backend-focused engineer.',
      highlightedSkills: ['TypeScript', 'NestJS'],
      tailoredExperiences: [],
      openSource: [
        {
          name: 'TabularisDB',
          techStack: 'TypeScript',
          url: 'https://github.com/virat-test/tabularisdb',
          bullets: ['Added execution indicators (PR #1520).'],
        },
      ],
      projects: [
        {
          name: 'OpenSourced',
          techStack: 'NestJS, GitHub MCP',
          url: 'https://github.com/virat-test/opensourced',
          bullets: ['Built agentic PR onboarding workflow.'],
        },
      ],
      education: ['M.Sc. in Bioinformatics | JMI'],
      certifications: [],
      languages: ['English (Fluent)'],
      gapsNotClaimed: [],
    });
    prisma.jobTailoredDocument.upsert.mockImplementation(async ({ create }: any) => ({
      id: 'doc-res-2',
      ...create,
      updatedAt: new Date(),
    }));

    const res = await service.generateTailoredResume('job-1', 'user-1');
    expect(res.contactLine).not.toContain('platforms and distributed');
    expect(res.contactLine).toContain('IN');
    expect(res.contactLine).toContain('https://linkedin.com/in/virat-test');
    expect(res.contactLine).toContain('https://github.com/virat-test');
    expect(res.openSource).toHaveLength(1);
    expect(res.projects).toHaveLength(1);
    expect(res.languages).toEqual(['English (Fluent)']);
    expect(res.contentMarkdown).toContain('## Open-Source Contributions');
    expect(res.contentMarkdown).toContain('## Projects');
    expect(res.contentMarkdown).toContain('## Languages');
  });
});
