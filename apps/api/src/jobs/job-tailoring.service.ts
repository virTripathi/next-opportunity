import { completionSource } from '../ranking/harness/llm-harness.interface';
import {
  BadRequestException,
  Injectable,
  Logger,
  NotFoundException,
  Optional,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
  TailoredCoverLetterResponse,
  TailoredDocumentKind,
  TailoredPitchResponse,
  TailoredResumeResponse,
} from '@runglane/shared-types';
import { z } from 'zod';
import { isPlausibleCityName } from '../autofill/autofill-normalizer.util';
import { AppConfig } from '../config/configuration';
import { LlmHarness } from '../ranking/harness/llm-harness.interface';
import {
  buildTailoringSystemPrompt,
  buildTailoringUserPrompt,
  CandidateTailoringContext,
} from '../ranking/prompts/tailoring-prompt';
import { PrismaService } from '../storage/prisma.service';
import { resolveTranslatedDescription } from '../ranking/ranking-cache.util';
import { assertJobAccessible } from './job-access.util';
import { invokeJobLlm, resolveActiveLlmProvider } from './job-llm.util';
import {
  buildCoverLetterSystemPrompt,
  buildTailoredResumeSystemPrompt,
  buildTailoringContextPayload,
  COVER_LETTER_RESPONSE_SCHEMA,
  FullCandidateGrounding,
  TAILORED_RESUME_RESPONSE_SCHEMA,
} from './prompts/tailoring-documents-prompt';

export const PITCH_MAX_CHARS = 600;

const TailoredPitchSchema = z.object({
  pitchMarkdown: z.string().min(1),
  keyStrengths: z.array(z.string()).default([]),
});

const PITCH_RESPONSE_SCHEMA = {
  type: 'OBJECT',
  properties: {
    pitchMarkdown: {
      type: 'STRING',
      description: 'Single paragraph under 600 characters',
    },
    keyStrengths: {
      type: 'ARRAY',
      items: { type: 'STRING' },
    },
  },
  required: ['pitchMarkdown', 'keyStrengths'],
};

const CoverLetterLlmSchema = z.object({
  subjectLine: z.string().trim().min(1).default('Application'),
  paragraphs: z.array(z.string().trim().min(1)).min(1).max(6),
  closingLine: z.string().trim().min(1).default('Sincerely,'),
  groundedHighlights: z.array(z.string().trim().min(1)).default([]),
});

const TailoredResumeProjectItemSchema = z.object({
  name: z.string().trim().min(1),
  techStack: z.string().trim().nullable().optional(),
  url: z.string().trim().nullable().optional(),
  bullets: z.array(z.string().trim().min(1)).default([]),
});

const TailoredResumeLlmSchema = z.object({
  targetTitle: z.string().trim().min(1),
  professionalSummary: z.string().trim().min(1),
  highlightedSkills: z.array(z.string().trim().min(1)).default([]),
  tailoredExperiences: z
    .array(
      z.object({
        title: z.string().trim().min(1),
        company: z.string().trim().nullable().optional(),
        period: z.string().trim().nullable().optional(),
        location: z.string().trim().nullable().optional(),
        bullets: z.array(z.string().trim().min(1)).default([]),
      }),
    )
    .default([]),
  openSource: z.array(TailoredResumeProjectItemSchema).default([]),
  projects: z.array(TailoredResumeProjectItemSchema).default([]),
  education: z.array(z.string().trim().min(1)).default([]),
  certifications: z.array(z.string().trim().min(1)).default([]),
  languages: z.array(z.string().trim().min(1)).default([]),
  gapsNotClaimed: z.array(z.string().trim().min(1)).default([]),
});

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * Normalizes a cover letter subject line without duplicating candidate name, job title, or company.
 */
export function normalizeCoverLetterSubject(
  rawSubject: string | null | undefined,
  job: { title: string; company: string },
  candidateName?: string | null,
): string {
  let subject = (rawSubject || '').trim().replace(/^re:\s*/i, '');
  if (candidateName?.trim()) {
    const escapedName = escapeRegExp(candidateName.trim());
    subject = subject
      .replace(new RegExp(`\\s*[-|–—]\\s*${escapedName}\\s*$`, 'i'), '')
      .replace(new RegExp(`\\s*\\(${escapedName}\\)\\s*$`, 'i'), '')
      .trim();
  }
  if (!subject) {
    subject = `Application for ${job.title}`;
  }

  const lowerSubject = subject.toLowerCase();
  const cleanTitle = job.title.trim();
  const cleanCompany = job.company.trim();
  if (cleanTitle && !lowerSubject.includes(cleanTitle.toLowerCase())) {
    subject = `${subject} - ${cleanTitle}`;
  }
  if (cleanCompany && !subject.toLowerCase().includes(cleanCompany.toLowerCase())) {
    subject = `${subject} (${cleanCompany})`;
  }
  return subject;
}

/**
 * Collapses whitespace/line breaks to ensure a strict single-paragraph pitch <= 600 chars.
 */
export function normalizeSingleParagraphPitch(raw: string, maxChars = PITCH_MAX_CHARS): string {
  const singleLine = raw.replace(/\s+/g, ' ').trim();
  if (singleLine.length <= maxChars) {
    return singleLine;
  }

  const sliced = singleLine.slice(0, maxChars);
  const sentenceMatch = sliced.match(/^([\s\S]*?[.!?])(?:\s|$)/);
  // Prefer ending on the last complete sentence if it retains meaningful length.
  let lastSentenceEnd = -1;
  for (let i = sliced.length - 1; i >= Math.floor(maxChars * 0.45); i--) {
    const ch = sliced[i];
    if (
      (ch === '.' || ch === '!' || ch === '?') &&
      (i === sliced.length - 1 || sliced[i + 1] === ' ')
    ) {
      lastSentenceEnd = i + 1;
      break;
    }
  }
  if (lastSentenceEnd > 0) {
    return sliced.slice(0, lastSentenceEnd).trim();
  }
  if (sentenceMatch && sentenceMatch[1].length >= Math.floor(maxChars * 0.45)) {
    return sentenceMatch[1].trim();
  }

  const wordBoundary = singleLine
    .slice(0, maxChars - 3)
    .replace(/\s+\S*$/, '')
    .trim();
  return `${wordBoundary || singleLine.slice(0, maxChars - 3).trim()}...`;
}

function safeParseStringArray(raw?: string | null): string[] {
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .map((item) => {
        if (typeof item === 'string') return item.trim();
        if (item && typeof item === 'object' && 'name' in item && typeof item.name === 'string') {
          return item.name.trim();
        }
        return '';
      })
      .filter(Boolean);
  } catch {
    return [];
  }
}

function formatPeriod(
  startDate?: Date | null,
  endDate?: Date | null,
  isCurrent?: boolean,
): string | null {
  if (!startDate && !endDate && !isCurrent) return null;
  const fmt = (d: Date) =>
    d.toLocaleDateString('en-US', { month: 'short', year: 'numeric', timeZone: 'UTC' });
  const start = startDate ? fmt(new Date(startDate)) : '';
  const end = isCurrent ? 'Present' : endDate ? fmt(new Date(endDate)) : '';
  if (start && end) return `${start} - ${end}`;
  return start || end || null;
}

/**
 * Generates and caches role-tailored pitch, cover letter, and role-specific resume drafts
 * strictly grounded in verified candidate profile, CV, experience, and education data.
 */
@Injectable()
export class JobTailoringService {
  private readonly logger = new Logger(JobTailoringService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly llmHarness: LlmHarness,
    @Optional() private readonly configService?: ConfigService<AppConfig, true>,
  ) {}

  async generatePitch(
    jobId: string,
    userId: string,
    options?: { regenerate?: boolean },
  ): Promise<TailoredPitchResponse> {
    const job = await this.loadAccessibleJob(jobId, userId);

    if (!options?.regenerate && typeof this.prisma.jobTailoredDocument?.findUnique === 'function') {
      const existing = await this.prisma.jobTailoredDocument.findUnique({
        where: {
          userId_jobId_kind_language: {
            userId,
            jobId,
            kind: 'pitch',
            language: 'en',
          },
        },
      });
      if (existing) {
        const meta = this.safeJsonParse<{ keyStrengths?: string[] }>(existing.contentJson);
        return {
          jobId,
          pitchMarkdown: existing.contentMarkdown,
          keyStrengths: Array.isArray(meta?.keyStrengths) ? meta.keyStrengths : [],
          provider: existing.provider,
          model: existing.model,
          cached: true,
        };
      }
    }

    const profile = await this.prisma.userProfile.findUnique({
      where: { id: userId },
      include: {
        user: {
          select: {
            documents: { where: { type: 'cv', isPrimary: true }, take: 1 },
            experiences: { take: 5, orderBy: { displayOrder: 'asc' } },
          },
        },
      },
    });

    const candidateContext: CandidateTailoringContext = {
      userId,
      name: profile?.name || 'Candidate',
      headline: profile?.headline,
      bio: profile?.bio,
      targetTitles: safeParseStringArray(profile?.targetTitles),
      skills: safeParseStringArray(profile?.skills),
      cvText: profile?.user?.documents[0]?.extractedText,
      experienceNotes: (profile?.user?.experiences ?? [])
        .map((e) => e.notes)
        .filter((n): n is string => Boolean(n)),
    };

    const effectiveDescription = await resolveTranslatedDescription(
      this.prisma,
      jobId,
      job.description,
    );

    const provider = resolveActiveLlmProvider(this.llmHarness, this.configService);
    const { source, onProvider } = completionSource(this.llmHarness);
    const result = await invokeJobLlm(this.logger, provider, 'Pitch generation', () =>
      this.llmHarness.generateStructured({
        purpose: 'tailoring',
        schemaName: 'tailored_pitch',
        onProvider,
        systemPrompt: buildTailoringSystemPrompt(),
        userPrompt: buildTailoringUserPrompt(
          {
            title: job.title,
            company: job.company,
            descriptionSnippet: effectiveDescription,
          },
          candidateContext,
        ),
        schema: TailoredPitchSchema,
        responseSchema: PITCH_RESPONSE_SCHEMA,
        temperature: 0.3,
        maxTokens: 1024,
      }),
    );

    const pitchMarkdown = normalizeSingleParagraphPitch(result.pitchMarkdown);
    if (typeof this.prisma.jobTailoredDocument?.upsert === 'function') {
      await this.prisma.jobTailoredDocument.upsert({
        where: {
          userId_jobId_kind_language: {
            userId,
            jobId,
            kind: 'pitch',
            language: 'en',
          },
        },
        create: {
          userId,
          jobId,
          kind: 'pitch',
          language: 'en',
          contentJson: JSON.stringify({ keyStrengths: result.keyStrengths }),
          contentMarkdown: pitchMarkdown,
          provider: source.provider,
          model: source.model,
        },
        update: {
          contentJson: JSON.stringify({ keyStrengths: result.keyStrengths }),
          contentMarkdown: pitchMarkdown,
          provider: source.provider,
          model: source.model,
        },
      });
    }

    return {
      jobId,
      pitchMarkdown,
      keyStrengths: result.keyStrengths,
      provider: source.provider,
      model: source.model,
      cached: false,
    };
  }

  async generateCoverLetter(
    jobId: string,
    userId: string,
    options?: { regenerate?: boolean },
  ): Promise<TailoredCoverLetterResponse> {
    const job = await this.loadAccessibleJob(jobId, userId);

    if (!options?.regenerate) {
      const existing = await this.prisma.jobTailoredDocument.findUnique({
        where: {
          userId_jobId_kind_language: {
            userId,
            jobId,
            kind: 'cover_letter',
            language: 'en',
          },
        },
      });
      if (existing) {
        return this.deserializeCoverLetterRow(existing, true);
      }
    }

    const provider = resolveActiveLlmProvider(this.llmHarness, this.configService);
    const candidate = await this.loadFullCandidateGrounding(userId);
    this.assertCandidateHasMaterial(candidate);

    const effectiveDescription = await resolveTranslatedDescription(
      this.prisma,
      jobId,
      job.description,
    );
    const jobForCoverLetter =
      effectiveDescription !== job.description
        ? { ...job, description: effectiveDescription }
        : job;

    const { source, onProvider } = completionSource(this.llmHarness);
    const parsed = await invokeJobLlm(this.logger, provider, 'Cover letter generation', () =>
      this.llmHarness.generateStructured({
        purpose: 'tailoring',
        schemaName: 'tailored_cover_letter',
        onProvider,
        systemPrompt: buildCoverLetterSystemPrompt(),
        userPrompt: buildTailoringContextPayload(jobForCoverLetter, candidate),
        schema: CoverLetterLlmSchema,
        responseSchema: COVER_LETTER_RESPONSE_SCHEMA,
        temperature: 0.3,
        maxTokens: 2048,
      }),
    );

    const contentMarkdown = this.formatCoverLetterMarkdown(
      candidate,
      job.company,
      parsed.paragraphs,
      parsed.closingLine,
    );

    const normalizedSubject = normalizeCoverLetterSubject(
      parsed.subjectLine,
      { title: job.title, company: job.company },
      candidate.name,
    );

    const payloadJson = JSON.stringify({
      subjectLine: normalizedSubject,
      groundedHighlights: parsed.groundedHighlights,
      candidateName: candidate.name,
      contactLine: candidate.contactLine,
    });

    const saved = await this.prisma.jobTailoredDocument.upsert({
      where: {
        userId_jobId_kind_language: {
          userId,
          jobId,
          kind: 'cover_letter',
          language: 'en',
        },
      },
      create: {
        userId,
        jobId,
        kind: 'cover_letter',
        language: 'en',
        contentJson: payloadJson,
        contentMarkdown,
        provider: source.provider,
        model: source.model,
      },
      update: {
        contentJson: payloadJson,
        contentMarkdown,
        provider: source.provider,
        model: source.model,
      },
    });

    return this.deserializeCoverLetterRow(saved, false);
  }

  async generateTailoredResume(
    jobId: string,
    userId: string,
    options?: { regenerate?: boolean },
  ): Promise<TailoredResumeResponse> {
    const job = await this.loadAccessibleJob(jobId, userId);

    if (!options?.regenerate) {
      const existing = await this.prisma.jobTailoredDocument.findUnique({
        where: {
          userId_jobId_kind_language: {
            userId,
            jobId,
            kind: 'tailored_resume',
            language: 'en',
          },
        },
      });
      if (existing) {
        return this.deserializeResumeRow(existing, true);
      }
    }

    const provider = resolveActiveLlmProvider(this.llmHarness, this.configService);
    const candidate = await this.loadFullCandidateGrounding(userId);
    this.assertCandidateHasMaterial(candidate);

    const effectiveDescription = await resolveTranslatedDescription(
      this.prisma,
      jobId,
      job.description,
    );
    const jobForResume =
      effectiveDescription !== job.description
        ? { ...job, description: effectiveDescription }
        : job;

    const { source, onProvider } = completionSource(this.llmHarness);
    const parsed = await invokeJobLlm(this.logger, provider, 'Tailored resume generation', () =>
      this.llmHarness.generateStructured({
        purpose: 'tailoring',
        schemaName: 'tailored_resume',
        onProvider,
        systemPrompt: buildTailoredResumeSystemPrompt(),
        userPrompt: buildTailoringContextPayload(jobForResume, candidate),
        schema: TailoredResumeLlmSchema,
        responseSchema: TAILORED_RESUME_RESPONSE_SCHEMA,
        temperature: 0.2,
        maxTokens: 4096,
      }),
    );

    const contentMarkdown = this.formatTailoredResumeMarkdown(candidate, parsed);
    const payloadJson = JSON.stringify({
      candidateName: candidate.name,
      contactLine: candidate.contactLine,
      ...parsed,
    });

    const saved = await this.prisma.jobTailoredDocument.upsert({
      where: {
        userId_jobId_kind_language: {
          userId,
          jobId,
          kind: 'tailored_resume',
          language: 'en',
        },
      },
      create: {
        userId,
        jobId,
        kind: 'tailored_resume',
        language: 'en',
        contentJson: payloadJson,
        contentMarkdown,
        provider: source.provider,
        model: source.model,
      },
      update: {
        contentJson: payloadJson,
        contentMarkdown,
        provider: source.provider,
        model: source.model,
      },
    });

    return this.deserializeResumeRow(saved, false);
  }

  async getCachedDocumentsForJob(
    jobId: string,
    userId: string,
  ): Promise<{
    coverLetter: TailoredCoverLetterResponse | null;
    tailoredResume: TailoredResumeResponse | null;
  }> {
    const rows = await this.prisma.jobTailoredDocument.findMany({
      where: { userId, jobId, language: 'en' },
    });

    const coverRow = rows.find((r) => r.kind === 'cover_letter');
    const resumeRow = rows.find((r) => r.kind === 'tailored_resume');

    return {
      coverLetter: coverRow ? this.deserializeCoverLetterRow(coverRow, true) : null,
      tailoredResume: resumeRow ? this.deserializeResumeRow(resumeRow, true) : null,
    };
  }

  async getExportPayload(
    jobId: string,
    userId: string,
    kind: TailoredDocumentKind,
  ): Promise<{
    job: { title: string; company: string };
    candidateHeader: { name: string; contactLine: string | null };
    coverLetter?: TailoredCoverLetterResponse;
    tailoredResume?: TailoredResumeResponse;
  }> {
    const job = await this.loadAccessibleJob(jobId, userId);
    const row = await this.prisma.jobTailoredDocument.findUnique({
      where: {
        userId_jobId_kind_language: {
          userId,
          jobId,
          kind,
          language: 'en',
        },
      },
    });

    if (!row) {
      const label = kind === 'cover_letter' ? 'cover letter' : 'tailored resume';
      throw new NotFoundException(`No generated ${label} found for this job. Generate it first.`);
    }

    const parsedJson = this.safeJsonParse<Record<string, unknown>>(row.contentJson);
    const candidateName =
      typeof parsedJson?.candidateName === 'string' && parsedJson.candidateName.trim()
        ? parsedJson.candidateName
        : 'Candidate';
    const contactLine = typeof parsedJson?.contactLine === 'string' ? parsedJson.contactLine : null;

    if (kind === 'cover_letter') {
      return {
        job: { title: job.title, company: job.company },
        candidateHeader: { name: candidateName, contactLine },
        coverLetter: this.deserializeCoverLetterRow(row, true),
      };
    }

    return {
      job: { title: job.title, company: job.company },
      candidateHeader: { name: candidateName, contactLine },
      tailoredResume: this.deserializeResumeRow(row, true),
    };
  }

  private async loadAccessibleJob(jobId: string, userId: string) {
    const job = await this.prisma.job.findUnique({ where: { id: jobId } });
    if (!job) {
      throw new NotFoundException(`Job with ID "${jobId}" not found`);
    }
    assertJobAccessible(job, userId);
    return job;
  }

  private async loadFullCandidateGrounding(userId: string): Promise<FullCandidateGrounding> {
    const profile = await this.prisma.userProfile.findUnique({
      where: { id: userId },
      include: {
        user: {
          select: {
            email: true,
            documents: { where: { type: 'cv', isPrimary: true }, take: 1 },
            experiences: { orderBy: { displayOrder: 'asc' } },
            educations: { orderBy: { displayOrder: 'asc' } },
            certifications: true,
            languages: true,
            autofillProfile: true,
          },
        },
      },
    });

    const autofill = profile?.user?.autofillProfile;
    const fullName =
      profile?.name?.trim() ||
      [autofill?.firstName, autofill?.lastName].filter(Boolean).join(' ').trim() ||
      'Candidate';

    const cvText = profile?.user?.documents?.[0]?.extractedText ?? null;
    const safeCity = isPlausibleCityName(autofill?.city) ? autofill!.city!.trim() : null;
    const locationPart = [safeCity, autofill?.countryCode?.trim()].filter(Boolean).join(', ');
    const fallbackLinkedin =
      !autofill?.linkedinUrl && cvText
        ? /https?:\/\/(?:www\.)?linkedin\.com\/in\/[A-Za-z0-9_-]+/i.exec(cvText)?.[0]
        : null;
    const fallbackGithub =
      !autofill?.githubUrl && cvText
        ? /https?:\/\/(?:www\.)?github\.com\/[A-Za-z0-9_-]+/i.exec(cvText)?.[0]
        : null;

    const contactParts = [
      profile?.user?.email,
      autofill?.mobilePhone,
      locationPart,
      autofill?.linkedinUrl || fallbackLinkedin,
      autofill?.githubUrl || fallbackGithub,
      autofill?.portfolioUrl,
    ]
      .map((p) => p?.trim())
      .filter((p): p is string => Boolean(p));

    const experiences = (profile?.user?.experiences ?? []).map((exp) => ({
      type: exp.type,
      title: exp.title,
      company: exp.company,
      location: exp.location,
      period: formatPeriod(exp.startDate, exp.endDate, exp.isCurrent),
      summary: exp.summary,
      skills: safeParseStringArray(exp.skills),
      notes: exp.notes,
    }));

    const educations = (profile?.user?.educations ?? []).map((edu) => {
      const degreePart = [edu.degree, edu.fieldOfStudy].filter(Boolean).join(' in ');
      const period = formatPeriod(edu.startDate, edu.endDate, edu.isCurrent);
      return [degreePart, edu.institution, period].filter(Boolean).join(' | ');
    });

    const certifications = (profile?.user?.certifications ?? []).map((cert) =>
      [cert.name, cert.authority].filter(Boolean).join(' - '),
    );

    const languages = (profile?.user?.languages ?? []).map(
      (lang) => `${lang.language} (${lang.proficiency})`,
    );

    return {
      userId,
      name: fullName,
      email: profile?.user?.email ?? null,
      contactLine: contactParts.length > 0 ? contactParts.join(' | ') : null,
      headline: profile?.headline,
      bio: profile?.bio,
      targetTitles: safeParseStringArray(profile?.targetTitles),
      skills: safeParseStringArray(profile?.skills),
      cvText,
      experiences,
      educations,
      certifications,
      languages,
    };
  }

  private assertCandidateHasMaterial(candidate: FullCandidateGrounding): void {
    const hasMaterial =
      Boolean(candidate.cvText?.trim()) ||
      candidate.experiences.length > 0 ||
      candidate.skills.length > 0 ||
      Boolean(candidate.bio?.trim()) ||
      Boolean(candidate.headline?.trim());

    if (!hasMaterial) {
      throw new BadRequestException(
        'Upload a primary CV or add profile skills and experience before generating tailored application documents.',
      );
    }
  }

  private formatCoverLetterMarkdown(
    candidate: FullCandidateGrounding,
    company: string,
    paragraphs: string[],
    closingLine: string,
  ): string {
    const lines: string[] = [];
    lines.push(candidate.name);
    if (candidate.contactLine) {
      lines.push(candidate.contactLine);
    }
    lines.push('');
    lines.push(`Dear ${company} Hiring Team,`);
    lines.push('');
    for (const p of paragraphs) {
      lines.push(p.trim());
      lines.push('');
    }
    lines.push(closingLine.trim());
    lines.push(candidate.name);
    return lines.join('\n').trim();
  }

  private formatTailoredResumeMarkdown(
    candidate: FullCandidateGrounding,
    parsed: z.infer<typeof TailoredResumeLlmSchema>,
  ): string {
    const lines: string[] = [];
    lines.push(`# ${candidate.name}`);
    if (candidate.contactLine) {
      lines.push(candidate.contactLine);
    }
    lines.push('');
    lines.push(`## ${parsed.targetTitle}`);
    lines.push(parsed.professionalSummary);

    if (parsed.highlightedSkills.length > 0) {
      lines.push('');
      lines.push('## Core Skills');
      lines.push(parsed.highlightedSkills.join(' • '));
    }

    if (parsed.tailoredExperiences.length > 0) {
      lines.push('');
      lines.push('## Experience');
      for (const exp of parsed.tailoredExperiences) {
        const headerParts = [exp.title, exp.company, exp.period, exp.location].filter(Boolean);
        lines.push(`### ${headerParts.join(' | ')}`);
        for (const bullet of exp.bullets) {
          lines.push(`- ${bullet}`);
        }
        lines.push('');
      }
    }

    const openSourceItems = parsed.openSource ?? [];
    if (openSourceItems.length > 0) {
      lines.push('## Open-Source Contributions');
      for (const item of openSourceItems) {
        const header = [item.name, item.techStack, item.url].filter(Boolean).join(' | ');
        lines.push(`### ${header}`);
        for (const bullet of item.bullets) {
          lines.push(`- ${bullet}`);
        }
        lines.push('');
      }
    }

    const projectItems = parsed.projects ?? [];
    if (projectItems.length > 0) {
      lines.push('## Projects');
      for (const item of projectItems) {
        const header = [item.name, item.techStack, item.url].filter(Boolean).join(' | ');
        lines.push(`### ${header}`);
        for (const bullet of item.bullets) {
          lines.push(`- ${bullet}`);
        }
        lines.push('');
      }
    }

    if (parsed.education.length > 0) {
      lines.push('## Education');
      for (const edu of parsed.education) {
        lines.push(`- ${edu}`);
      }
      lines.push('');
    }

    if (parsed.certifications.length > 0) {
      lines.push('## Certifications');
      for (const cert of parsed.certifications) {
        lines.push(`- ${cert}`);
      }
      lines.push('');
    }

    const spokenLanguages = parsed.languages ?? [];
    if (spokenLanguages.length > 0) {
      lines.push('## Languages');
      lines.push(spokenLanguages.join(' • '));
    }

    return lines.join('\n').trim();
  }

  private safeJsonParse<T>(raw: string): T | null {
    try {
      return JSON.parse(raw) as T;
    } catch {
      return null;
    }
  }

  private deserializeCoverLetterRow(
    row: {
      id: string;
      jobId: string;
      contentJson: string;
      contentMarkdown: string;
      provider: string;
      model: string;
      updatedAt: Date;
    },
    cached: boolean,
  ): TailoredCoverLetterResponse {
    const meta = this.safeJsonParse<{
      subjectLine?: string | null;
      groundedHighlights?: string[];
    }>(row.contentJson);

    return {
      id: row.id,
      jobId: row.jobId,
      language: 'en',
      subjectLine: meta?.subjectLine ?? null,
      contentMarkdown: row.contentMarkdown,
      groundedHighlights: Array.isArray(meta?.groundedHighlights) ? meta.groundedHighlights : [],
      provider: row.provider,
      model: row.model,
      cached,
      updatedAt: row.updatedAt,
    };
  }

  private deserializeResumeRow(
    row: {
      id: string;
      jobId: string;
      contentJson: string;
      contentMarkdown: string;
      provider: string;
      model: string;
      updatedAt: Date;
    },
    cached: boolean,
  ): TailoredResumeResponse {
    const data = this.safeJsonParse<{
      candidateName?: string;
      contactLine?: string | null;
      targetTitle?: string;
      professionalSummary?: string;
      highlightedSkills?: string[];
      tailoredExperiences?: TailoredResumeResponse['tailoredExperiences'];
      openSource?: TailoredResumeResponse['openSource'];
      projects?: TailoredResumeResponse['projects'];
      education?: string[];
      certifications?: string[];
      languages?: string[];
      gapsNotClaimed?: string[];
    }>(row.contentJson);

    return {
      id: row.id,
      jobId: row.jobId,
      language: 'en',
      candidateName: data?.candidateName ?? 'Candidate',
      contactLine: data?.contactLine ?? null,
      targetTitle: data?.targetTitle ?? 'Tailored Resume',
      professionalSummary: data?.professionalSummary ?? '',
      highlightedSkills: Array.isArray(data?.highlightedSkills) ? data.highlightedSkills : [],
      tailoredExperiences: Array.isArray(data?.tailoredExperiences) ? data.tailoredExperiences : [],
      openSource: Array.isArray(data?.openSource) ? data.openSource : [],
      projects: Array.isArray(data?.projects) ? data.projects : [],
      education: Array.isArray(data?.education) ? data.education : [],
      certifications: Array.isArray(data?.certifications) ? data.certifications : [],
      languages: Array.isArray(data?.languages) ? data.languages : [],
      gapsNotClaimed: Array.isArray(data?.gapsNotClaimed) ? data.gapsNotClaimed : [],
      contentMarkdown: row.contentMarkdown,
      provider: row.provider,
      model: row.model,
      cached,
      updatedAt: row.updatedAt,
    };
  }
}
