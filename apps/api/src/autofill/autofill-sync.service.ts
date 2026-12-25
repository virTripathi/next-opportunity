import { Injectable, Logger } from '@nestjs/common';
import type { RawExtractedData } from '@runglane/shared-types';
import { PrismaService } from '../storage/prisma.service';
import { ProfileService } from '../profile/profile.service';
import { PreferencesService } from '../preferences/preferences.service';
import {
  parseCompensationSummary,
  parseLocationCityAndCountry,
  splitCandidateFullName,
} from './autofill-normalizer.util';

export interface CvAutofillSyncReport {
  updatedAutofillFields: string[];
  addedEducations: number;
  addedCertifications: number;
  addedLanguages: number;
  addedExperiences: number;
  syncedLocations: boolean;
}

function parseOptionalDate(val?: string | null): Date | null {
  if (!val) return null;
  const trimmed = val.trim();
  if (/^\d{4}$/.test(trimmed)) {
    return new Date(`${trimmed}-01-01T00:00:00.000Z`);
  }
  const parsed = new Date(trimmed);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}

function nonEmpty(val?: string | null): string | null {
  const trimmed = (val || '').trim();
  return trimmed.length > 0 ? trimmed : null;
}

@Injectable()
export class AutofillSyncService {
  private readonly logger = new Logger(AutofillSyncService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly profileService: ProfileService,
    private readonly preferencesService: PreferencesService,
  ) {}

  /**
   * Non-destructively merges extracted CV data into CandidateAutofillProfile,
   * CandidateEducation, CandidateCertification, CandidateLanguage, UserExperience,
   * UserProfile, and SearchPreferences (fill missing values only).
   */
  async syncFromExtraction(
    userId: string,
    extracted: RawExtractedData,
  ): Promise<CvAutofillSyncReport> {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      include: {
        profile: true,
        autofillProfile: true,
        educations: true,
        certifications: true,
        languages: true,
        experiences: true,
      },
    });

    if (!user) {
      return {
        updatedAutofillFields: [],
        addedEducations: 0,
        addedCertifications: 0,
        addedLanguages: 0,
        addedExperiences: 0,
        syncedLocations: false,
      };
    }

    const contact = extracted.autofillContact;
    const derivedFromProfile = splitCandidateFullName(user.profile?.name);
    const existingAf = user.autofillProfile;
    const updatedAutofillFields: string[] = [];

    const pickMissing = <T>(
      current: T | null | undefined,
      incoming: T | null | undefined,
      key: string,
    ): T | null => {
      const hasCurrent =
        current !== null &&
        current !== undefined &&
        (typeof current !== 'string' || current.trim().length > 0);
      if (hasCurrent) return current as T;
      const hasIncoming =
        incoming !== null &&
        incoming !== undefined &&
        (typeof incoming !== 'string' || incoming.trim().length > 0);
      if (hasIncoming) {
        updatedAutofillFields.push(key);
        return incoming as T;
      }
      return null;
    };

    const parsedLocation =
      contact?.city || contact?.countryCode
        ? { city: contact.city, countryCode: contact.countryCode }
        : parseLocationCityAndCountry(extracted.experiences.find((e) => e.location)?.location);

    const parsedComp = parseCompensationSummary(
      contact?.targetCompensation || user.profile?.targetCompensation,
    );

    const firstName =
      nonEmpty(existingAf?.firstName) ||
      nonEmpty(contact?.firstName) ||
      derivedFromProfile.firstName ||
      '';
    const lastName =
      nonEmpty(existingAf?.lastName) ||
      nonEmpty(contact?.lastName) ||
      derivedFromProfile.lastName ||
      '';

    if (!existingAf) {
      if (firstName) updatedAutofillFields.push('firstName');
      if (lastName) updatedAutofillFields.push('lastName');
    }

    const nextAutofillData = {
      firstName,
      middleName: pickMissing(existingAf?.middleName, contact?.middleName, 'middleName'),
      lastName,
      preferredName: existingAf?.preferredName ?? null,
      mobilePhone: pickMissing(existingAf?.mobilePhone, contact?.phone, 'mobilePhone'),
      homePhone: existingAf?.homePhone ?? null,
      addressLine1: existingAf?.addressLine1 ?? null,
      addressLine2: existingAf?.addressLine2 ?? null,
      city: pickMissing(existingAf?.city, parsedLocation.city, 'city'),
      stateProvince: pickMissing(
        existingAf?.stateProvince,
        contact?.stateProvince,
        'stateProvince',
      ),
      postalCode: pickMissing(existingAf?.postalCode, contact?.postalCode, 'postalCode'),
      countryCode: pickMissing(existingAf?.countryCode, parsedLocation.countryCode, 'countryCode'),
      linkedinUrl: pickMissing(existingAf?.linkedinUrl, contact?.linkedinUrl, 'linkedinUrl'),
      githubUrl: pickMissing(existingAf?.githubUrl, contact?.githubUrl, 'githubUrl'),
      portfolioUrl: pickMissing(existingAf?.portfolioUrl, contact?.portfolioUrl, 'portfolioUrl'),
      noticePeriodDays: pickMissing(
        existingAf?.noticePeriodDays,
        contact?.noticePeriodDays,
        'noticePeriodDays',
      ),
      earliestStartDate: existingAf?.earliestStartDate ?? null,
      salaryExpectationMin: pickMissing(
        existingAf?.salaryExpectationMin,
        parsedComp.min,
        'salaryExpectationMin',
      ),
      salaryExpectationMax: pickMissing(
        existingAf?.salaryExpectationMax,
        parsedComp.max,
        'salaryExpectationMax',
      ),
      salaryCurrency: pickMissing(
        existingAf?.salaryCurrency,
        contact?.salaryCurrency || parsedComp.currency,
        'salaryCurrency',
      ),
      salaryPeriod: pickMissing(
        existingAf?.salaryPeriod,
        contact?.salaryPeriod || parsedComp.period,
        'salaryPeriod',
      ),
      workAuthByCountry: existingAf?.workAuthByCountry ?? '{}',
      eeoEncrypted: existingAf?.eeoEncrypted ?? null,
      preferredDocFormat: existingAf?.preferredDocFormat ?? 'pdf',
    };

    if (!existingAf || updatedAutofillFields.length > 0) {
      await this.prisma.candidateAutofillProfile.upsert({
        where: { userId },
        create: { userId, ...nextAutofillData },
        update: nextAutofillData,
      });
    }

    // Deduplicated Educations
    const existingEduKeys = new Set(
      user.educations.map(
        (e) => `${e.institution.trim().toLowerCase()}::${(e.degree || '').trim().toLowerCase()}`,
      ),
    );
    let addedEducations = 0;
    for (const edu of extracted.educations ?? []) {
      const key = `${edu.institution.trim().toLowerCase()}::${(edu.degree || '').trim().toLowerCase()}`;
      if (existingEduKeys.has(key)) continue;
      existingEduKeys.add(key);
      await this.prisma.candidateEducation.create({
        data: {
          userId,
          institution: edu.institution.trim(),
          degree: nonEmpty(edu.degree),
          fieldOfStudy: nonEmpty(edu.fieldOfStudy),
          gpa: nonEmpty(edu.gpa),
          startDate: parseOptionalDate(edu.startDate),
          endDate: parseOptionalDate(edu.endDate),
          isCurrent: Boolean(edu.isCurrent),
        },
      });
      addedEducations++;
    }

    // Deduplicated Certifications
    const existingCertKeys = new Set(user.certifications.map((c) => c.name.trim().toLowerCase()));
    let addedCertifications = 0;
    for (const cert of extracted.certifications ?? []) {
      const key = cert.name.trim().toLowerCase();
      if (existingCertKeys.has(key)) continue;
      existingCertKeys.add(key);
      await this.prisma.candidateCertification.create({
        data: {
          userId,
          name: cert.name.trim(),
          authority: nonEmpty(cert.authority),
          credentialId: nonEmpty(cert.credentialId),
          issueDate: parseOptionalDate(cert.issueDate),
        },
      });
      addedCertifications++;
    }

    // Deduplicated Languages
    const existingLangKeys = new Set(user.languages.map((l) => l.language.trim().toLowerCase()));
    let addedLanguages = 0;
    for (const lang of extracted.languages ?? []) {
      const key = lang.language.trim().toLowerCase();
      if (existingLangKeys.has(key)) continue;
      existingLangKeys.add(key);
      await this.prisma.candidateLanguage.create({
        data: {
          userId,
          language: lang.language.trim(),
          proficiency: lang.proficiency ?? 'fluent',
        },
      });
      addedLanguages++;
    }

    // Deduplicated Experiences
    const existingExpKeys = new Set(
      user.experiences.map(
        (e) => `${e.title.trim().toLowerCase()}::${(e.company || '').trim().toLowerCase()}`,
      ),
    );
    let addedExperiences = 0;
    for (const exp of extracted.experiences ?? []) {
      const key = `${exp.title.trim().toLowerCase()}::${(exp.company || '').trim().toLowerCase()}`;
      if (existingExpKeys.has(key)) continue;
      existingExpKeys.add(key);
      await this.profileService.addExperience(userId, {
        title: exp.title,
        company: exp.company,
        location: exp.location,
        workMode: exp.workMode,
        employmentType: exp.employmentType,
        startDate: exp.startDate,
        endDate: exp.endDate ?? undefined,
        isCurrent: exp.isCurrent,
        summary: exp.summary,
        skills: exp.skills ?? [],
        notes: exp.anecdotes,
      });
      addedExperiences++;
    }

    // Sync missing profile + preferences fields cleanly (non-destructive)
    const locationLabel =
      parsedLocation.city && parsedLocation.countryCode
        ? `${parsedLocation.city}, ${parsedLocation.countryCode}`
        : parsedLocation.city || undefined;

    let syncedLocations = false;
    try {
      const profile = await this.profileService.getProfile(userId);
      const prefs = await this.preferencesService.findOrCreateForUser(userId);

      const existingSkillNames = new Set((profile.skills ?? []).map((s) => s.name.toLowerCase()));
      const mergedSkills = [...(profile.skills ?? [])];
      for (const s of extracted.skills ?? []) {
        if (!existingSkillNames.has(s.name.toLowerCase())) {
          mergedSkills.push({ name: s.name, category: s.category, years: s.years });
          existingSkillNames.add(s.name.toLowerCase());
        }
      }

      const existingTitles = new Set((profile.targetTitles ?? []).map((t) => t.toLowerCase()));
      const mergedTitles = [...(profile.targetTitles ?? [])];
      for (const t of extracted.targetTitles ?? []) {
        if (!existingTitles.has(t.toLowerCase())) {
          mergedTitles.push(t);
          existingTitles.add(t.toLowerCase());
        }
      }

      const mergedLocations = [...(profile.targetLocations ?? [])];
      if (
        locationLabel &&
        !mergedLocations.some((l) => l.toLowerCase().includes(parsedLocation.city!.toLowerCase()))
      ) {
        mergedLocations.push(locationLabel);
        syncedLocations = true;
      }

      const derivedFullName = `${firstName} ${lastName}`.trim();
      const shouldUpdateName =
        derivedFullName.length > 0 && (!profile.name || profile.name === 'Candidate');

      const existingAuthorizedCountries = profile.authorizedCountries ?? [];
      const derivedAuthorizedCountries =
        existingAuthorizedCountries.length > 0
          ? existingAuthorizedCountries
          : contact?.countryCode
            ? [contact.countryCode.toUpperCase()]
            : [];

      await this.profileService.upsertProfile(userId, {
        name: shouldUpdateName ? derivedFullName : profile.name,
        headline:
          !profile.headline || profile.headline === 'Software Engineer'
            ? extracted.headline || profile.headline || undefined
            : profile.headline,
        bio: !profile.bio ? extracted.bioSummary || undefined : profile.bio,
        openToRelocation: profile.openToRelocation,
        relocationLocations: profile.relocationLocations ?? [],
        needsVisaSponsorship: profile.needsVisaSponsorship,
        citizenship: profile.citizenship || contact?.citizenship || undefined,
        ...(derivedAuthorizedCountries.length > 0 && {
          authorizedCountries: derivedAuthorizedCountries,
        }),
        ...(profile.preferredLocations?.length && {
          preferredLocations: profile.preferredLocations,
        }),
        targetWorkTypes: (profile.targetWorkTypes ?? []) as any,
        targetWorkModes: (profile.targetWorkModes?.length
          ? profile.targetWorkModes
          : extracted.inferredWorkModes) as any,
        targetSeniority: (profile.targetSeniority?.length
          ? profile.targetSeniority
          : extracted.inferredSeniority) as any,
        targetLocations: mergedLocations,
        targetTitles: mergedTitles,
        skills: mergedSkills as any,
        excludedCompanies: profile.excludedCompanies ?? [],
        excludedKeywords: profile.excludedKeywords ?? [],
        currentCompensation:
          profile.currentCompensation || contact?.currentCompensation || undefined,
        targetCompensation: profile.targetCompensation || contact?.targetCompensation || undefined,
      });

      const prefLocs = [...(prefs.locations ?? [])];
      if (
        locationLabel &&
        !prefLocs.some((l) => l.toLowerCase().includes(parsedLocation.city!.toLowerCase()))
      ) {
        prefLocs.push(locationLabel);
        syncedLocations = true;
      }
      const prefSkillSet = new Set((prefs.skills ?? []).map((s) => s.toLowerCase()));
      const prefSkills = [...(prefs.skills ?? [])];
      for (const s of extracted.skills ?? []) {
        if (!prefSkillSet.has(s.name.toLowerCase())) {
          prefSkills.push(s.name);
          prefSkillSet.add(s.name.toLowerCase());
        }
      }
      const prefTitleSet = new Set((prefs.targetTitles ?? []).map((t) => t.toLowerCase()));
      const prefTitles = [...(prefs.targetTitles ?? [])];
      for (const t of extracted.targetTitles ?? []) {
        if (!prefTitleSet.has(t.toLowerCase())) {
          prefTitles.push(t);
          prefTitleSet.add(t.toLowerCase());
        }
      }

      await this.preferencesService.updatePreferences(prefs.id, {
        locations: prefLocs,
        skills: prefSkills,
        targetTitles: prefTitles,
        ...(derivedAuthorizedCountries.length > 0 && {
          authorizedCountries: derivedAuthorizedCountries,
        }),
      });
    } catch (err) {
      this.logger.warn(`Partial profile/preferences sync warning for user ${userId}: ${err}`);
    }

    return {
      updatedAutofillFields,
      addedEducations,
      addedCertifications,
      addedLanguages,
      addedExperiences,
      syncedLocations,
    };
  }
}
