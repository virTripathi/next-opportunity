import { Injectable, NotFoundException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type {
  AutofillProfileBundle,
  AutofillResumeItem,
  CandidateAutofillProfileData,
  OptionalEeoPreferences,
  WorkAuthorizationRule,
} from '@next-opportunity/shared-types';
import { AppConfig } from '../config/configuration';
import { EncryptionUtil } from '../common/crypto/encryption';
import { AutofillRepository } from './autofill.repository';
import {
  normalizeQuestionKey,
  parseCompensationSummary,
  parseLocationCityAndCountry,
  splitCandidateFullName,
} from './autofill-normalizer.util';
import {
  BatchSaveApplicationAnswersDtoInput,
  CreateCertificationInput,
  CreateEducationInput,
  CreateLanguageInput,
  UpdateCertificationInput,
  UpdateEducationInput,
  UpdateLanguageInput,
  UpsertAutofillProfileInput,
} from './dto/autofill-profile.dto';

function splitFullName(fullName?: string | null): {
  firstName: string;
  middleName: string | null;
  lastName: string;
} {
  const cleaned = (fullName || '').trim();
  if (!cleaned || cleaned === 'Candidate') {
    return { firstName: '', middleName: null, lastName: '' };
  }
  const parts = cleaned.split(/\s+/);
  if (parts.length === 1) {
    return { firstName: parts[0], middleName: null, lastName: '' };
  }
  if (parts.length === 2) {
    return { firstName: parts[0], middleName: null, lastName: parts[1] };
  }
  return {
    firstName: parts[0],
    middleName: parts.slice(1, -1).join(' '),
    lastName: parts[parts.length - 1],
  };
}

@Injectable()
export class AutofillService {
  constructor(
    private readonly repository: AutofillRepository,
    private readonly configService: ConfigService<AppConfig, true>,
  ) {}

  private get encryptionKey(): string {
    return this.configService.get('ENCRYPTION_KEY', { infer: true });
  }

  async getProfileBundle(userId: string): Promise<AutofillProfileBundle<Date>> {
    const user = await this.repository.findUserAggregate(userId);
    if (!user) {
      throw new NotFoundException(`User with ID "${userId}" not found`);
    }

    const fullName = user.profile?.name ?? '';
    const derivedName = splitCandidateFullName(fullName);
    const stored = user.autofillProfile;

    const profileLocations = this.safeParseJson<string[]>(user.profile?.targetLocations || '[]', []);
    const prefLocations = this.safeParseJson<string[]>(
      user.preferences?.[0]?.locations || '[]',
      [],
    );
    const targetLocations = Array.from(
      new Set([...profileLocations, ...prefLocations].map((l) => l.trim()).filter(Boolean)),
    );
    const fallbackLocation = targetLocations
      .map((loc) => parseLocationCityAndCountry(loc))
      .find((p) => p.city || p.countryCode);

    const parsedTargetComp = parseCompensationSummary(user.profile?.targetCompensation);

    let eeoPreferences: OptionalEeoPreferences | null = null;
    if (stored?.eeoEncrypted) {
      const decrypted = EncryptionUtil.decrypt(stored.eeoEncrypted, this.encryptionKey);
      eeoPreferences = JSON.parse(decrypted) as OptionalEeoPreferences;
    }

    const autofillProfile: CandidateAutofillProfileData<Date> = stored
      ? {
          userId: stored.userId,
          firstName: stored.firstName || derivedName.firstName,
          middleName: stored.middleName ?? derivedName.middleName,
          lastName: stored.lastName || derivedName.lastName,
          preferredName: stored.preferredName,
          mobilePhone: stored.mobilePhone,
          homePhone: stored.homePhone,
          addressLine1: stored.addressLine1,
          addressLine2: stored.addressLine2,
          city: stored.city ?? fallbackLocation?.city ?? null,
          stateProvince: stored.stateProvince,
          postalCode: stored.postalCode,
          countryCode: stored.countryCode ?? fallbackLocation?.countryCode ?? null,
          linkedinUrl: stored.linkedinUrl,
          githubUrl: stored.githubUrl,
          portfolioUrl: stored.portfolioUrl,
          noticePeriodDays: stored.noticePeriodDays,
          earliestStartDate: stored.earliestStartDate,
          salaryExpectationMin: stored.salaryExpectationMin ?? parsedTargetComp.min ?? null,
          salaryExpectationMax: stored.salaryExpectationMax ?? parsedTargetComp.max ?? null,
          salaryCurrency: stored.salaryCurrency ?? parsedTargetComp.currency ?? null,
          salaryPeriod: stored.salaryPeriod ?? parsedTargetComp.period ?? null,
          workAuthByCountry: this.safeParseJson<Record<string, WorkAuthorizationRule>>(
            stored.workAuthByCountry,
            {},
          ),
          eeoPreferences,
          preferredDocFormat: stored.preferredDocFormat,
          updatedAt: stored.updatedAt,
        }
      : {
          userId,
          firstName: derivedName.firstName,
          middleName: derivedName.middleName,
          lastName: derivedName.lastName,
          preferredName: null,
          mobilePhone: null,
          homePhone: null,
          addressLine1: null,
          addressLine2: null,
          city: fallbackLocation?.city ?? null,
          stateProvince: null,
          postalCode: null,
          countryCode: fallbackLocation?.countryCode ?? null,
          linkedinUrl: null,
          githubUrl: null,
          portfolioUrl: null,
          noticePeriodDays: null,
          earliestStartDate: null,
          salaryExpectationMin: parsedTargetComp.min ?? null,
          salaryExpectationMax: parsedTargetComp.max ?? null,
          salaryCurrency: parsedTargetComp.currency ?? null,
          salaryPeriod: parsedTargetComp.period ?? null,
          workAuthByCountry: {},
          eeoPreferences: null,
          preferredDocFormat: 'pdf',
        };

    const resumes: AutofillResumeItem<Date>[] = user.documents.map((doc, idx) => ({
      id: doc.id,
      title: doc.title || doc.fileName,
      targetRole: doc.targetRole ?? null,
      fileName: doc.fileName,
      mimeType: doc.mimeType,
      isPrimary: doc.isPrimary ?? idx === 0,
      updatedAt: doc.updatedAt,
    }));

    const primaryDoc = resumes.find((r) => r.isPrimary) ?? resumes[0] ?? null;

    return {
      email: user.email,
      fullName,
      headline: user.profile?.headline ?? null,
      citizenship: user.profile?.citizenship ?? null,
      openToRelocation: user.profile?.openToRelocation ?? false,
      needsVisaSponsorship: user.profile?.needsVisaSponsorship ?? false,
      currentCompensation: user.profile?.currentCompensation ?? null,
      targetCompensation: user.profile?.targetCompensation ?? null,
      targetLocations,
      autofillProfile,
      educations: user.educations,
      certifications: user.certifications,
      languages: user.languages,
      experiences: user.experiences.map((exp) => ({
        ...exp,
        skills: this.safeParseJson<string[]>(exp.skills, []),
      })),
      primaryResume: primaryDoc
        ? { id: primaryDoc.id, fileName: primaryDoc.fileName, mimeType: primaryDoc.mimeType }
        : null,
      resumes,
      savedAnswers: user.applicationAnswers || [],
    };
  }

  async upsertAutofillProfile(
    userId: string,
    input: UpsertAutofillProfileInput,
  ): Promise<AutofillProfileBundle<Date>> {
    const hasEeoChoice =
      input.eeoPreferences &&
      Boolean(
        input.eeoPreferences.gender ||
          input.eeoPreferences.veteranStatus ||
          input.eeoPreferences.disabilityStatus,
      );

    const eeoEncrypted = hasEeoChoice
      ? EncryptionUtil.encrypt(JSON.stringify(input.eeoPreferences), this.encryptionKey)
      : null;

    const earliestStartDate = input.earliestStartDate ? new Date(input.earliestStartDate) : null;

    await this.repository.upsertAutofillProfile(userId, {
      firstName: input.firstName,
      middleName: input.middleName ?? null,
      lastName: input.lastName,
      preferredName: input.preferredName ?? null,
      mobilePhone: input.mobilePhone ?? null,
      homePhone: input.homePhone ?? null,
      addressLine1: input.addressLine1 ?? null,
      addressLine2: input.addressLine2 ?? null,
      city: input.city ?? null,
      stateProvince: input.stateProvince ?? null,
      postalCode: input.postalCode ?? null,
      countryCode: input.countryCode ?? null,
      linkedinUrl: input.linkedinUrl ?? null,
      githubUrl: input.githubUrl ?? null,
      portfolioUrl: input.portfolioUrl ?? null,
      noticePeriodDays: input.noticePeriodDays ?? null,
      earliestStartDate:
        earliestStartDate && !Number.isNaN(earliestStartDate.getTime()) ? earliestStartDate : null,
      salaryExpectationMin: input.salaryExpectationMin ?? null,
      salaryExpectationMax: input.salaryExpectationMax ?? null,
      salaryCurrency: input.salaryCurrency ?? null,
      salaryPeriod: input.salaryPeriod ?? null,
      workAuthByCountry: JSON.stringify(input.workAuthByCountry ?? {}),
      eeoEncrypted,
      preferredDocFormat: input.preferredDocFormat ?? 'pdf',
    });

    return this.getProfileBundle(userId);
  }

  async createEducation(userId: string, input: CreateEducationInput) {
    return this.repository.createEducation(userId, input);
  }

  async updateEducation(id: string, input: UpdateEducationInput) {
    return this.repository.updateEducation(id, input);
  }

  async deleteEducation(id: string) {
    await this.repository.deleteEducation(id);
  }

  async createCertification(userId: string, input: CreateCertificationInput) {
    return this.repository.createCertification(userId, input);
  }

  async updateCertification(id: string, input: UpdateCertificationInput) {
    return this.repository.updateCertification(id, input);
  }

  async deleteCertification(id: string) {
    await this.repository.deleteCertification(id);
  }

  async createLanguage(userId: string, input: CreateLanguageInput) {
    return this.repository.createLanguage(userId, input);
  }

  async updateLanguage(id: string, input: UpdateLanguageInput) {
    return this.repository.updateLanguage(id, input);
  }

  async deleteLanguage(id: string) {
    await this.repository.deleteLanguage(id);
  }

  async listApplicationAnswers(userId: string) {
    return this.repository.listApplicationAnswers(userId);
  }

  async saveApplicationAnswersBatch(
    userId: string,
    input: BatchSaveApplicationAnswersDtoInput,
  ) {
    const deduped = new Map<
      string,
      {
        normalizedQuestion: string;
        questionText: string;
        canonicalSlot: string | null;
        answerText: string;
        answerFormat: string;
        source: string;
        jobTitle: string | null;
        company: string | null;
      }
    >();

    for (const raw of input.answers) {
      const normalized = normalizeQuestionKey(raw.questionText);
      const answerText = raw.answerText.trim();
      if (!normalized || !answerText) continue;
      deduped.set(normalized, {
        normalizedQuestion: normalized,
        questionText: raw.questionText.trim().slice(0, 500),
        canonicalSlot: raw.canonicalSlot ?? null,
        answerText,
        answerFormat: raw.answerFormat ?? 'text',
        source: raw.source ?? 'manual',
        jobTitle: input.jobTitle?.trim() || null,
        company: input.company?.trim() || null,
      });
    }

    const saved = await this.repository.upsertApplicationAnswers(
      userId,
      Array.from(deduped.values()),
    );
    return {
      savedCount: saved.length,
      answers: saved,
    };
  }

  async deleteApplicationAnswer(id: string) {
    await this.repository.deleteApplicationAnswer(id);
  }

  private safeParseJson<T>(raw: string, fallback: T): T {
    try {
      return JSON.parse(raw) as T;
    } catch {
      return fallback;
    }
  }
}
