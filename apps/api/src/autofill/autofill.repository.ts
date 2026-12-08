import {
  CreateCertificationInput,
  CreateEducationInput,
  CreateLanguageInput,
  UpdateCertificationInput,
  UpdateEducationInput,
  UpdateLanguageInput,
  UpsertAutofillProfileInput,
} from './dto/autofill-profile.dto';

export interface StoredUserAutofillAggregate {
  user: {
    id: string;
    email: string;
    profile: {
      name: string;
      headline: string | null;
      bio?: string | null;
      citizenship: string | null;
      openToRelocation: boolean;
      needsVisaSponsorship: boolean;
      currentCompensation?: string | null;
      targetCompensation: string | null;
      targetLocations?: string | null;
      targetTitles?: string | null;
      targetWorkModes?: string | null;
      targetWorkTypes?: string | null;
      targetSeniority?: string | null;
      skills?: string | null;
      relocationLocations?: string | null;
    } | null;
    preferences?: Array<{
      locations: string;
      targetTitles: string;
      skills?: string;
      workModes?: string;
      seniority?: string;
      excludedCompanies?: string;
    }>;
    autofillProfile: {
      userId: string;
      firstName: string;
      middleName: string | null;
      lastName: string;
      preferredName: string | null;
      mobilePhone: string | null;
      homePhone: string | null;
      addressLine1: string | null;
      addressLine2: string | null;
      city: string | null;
      stateProvince: string | null;
      postalCode: string | null;
      countryCode: string | null;
      linkedinUrl: string | null;
      githubUrl: string | null;
      portfolioUrl: string | null;
      noticePeriodDays: number | null;
      earliestStartDate: Date | null;
      salaryExpectationMin: number | null;
      salaryExpectationMax: number | null;
      salaryCurrency: string | null;
      salaryPeriod: string | null;
      workAuthByCountry: string;
      eeoEncrypted: string | null;
      preferredDocFormat: string;
      updatedAt: Date;
    } | null;
    educations: Array<{
      id: string;
      userId: string;
      institution: string;
      degree: string | null;
      fieldOfStudy: string | null;
      gpa: string | null;
      startDate: Date | null;
      endDate: Date | null;
      isCurrent: boolean;
      displayOrder: number;
    }>;
    certifications: Array<{
      id: string;
      userId: string;
      name: string;
      authority: string | null;
      credentialId: string | null;
      issueDate: Date | null;
      expiryDate: Date | null;
      credentialUrl: string | null;
    }>;
    languages: Array<{
      id: string;
      userId: string;
      language: string;
      proficiency: string;
    }>;
    experiences: Array<{
      id: string;
      userId: string;
      type: string;
      title: string;
      company: string | null;
      location: string | null;
      workMode: string | null;
      employmentType: string | null;
      startDate: Date | null;
      endDate: Date | null;
      isCurrent: boolean;
      summary: string | null;
      skills: string;
      notes: string | null;
      projectUrl: string | null;
      displayOrder: number;
    }>;
    documents: Array<{
      id: string;
      title?: string;
      targetRole?: string | null;
      fileName: string;
      mimeType: string;
      isPrimary?: boolean;
      extractedText?: string | null;
      updatedAt?: Date;
    }>;
    applicationAnswers?: StoredApplicationAnswerRecord[];
  } | null;
}

export interface StoredApplicationAnswerRecord {
  id: string;
  userId: string;
  normalizedQuestion: string;
  questionText: string;
  canonicalSlot: string | null;
  answerText: string;
  answerFormat: string;
  source: string;
  jobTitle: string | null;
  company: string | null;
  usageCount: number;
  lastUsedAt: Date;
  createdAt: Date;
  updatedAt: Date;
}

export interface UpsertApplicationAnswerPersistenceItem {
  normalizedQuestion: string;
  questionText: string;
  canonicalSlot?: string | null;
  answerText: string;
  answerFormat: string;
  source: string;
  jobTitle?: string | null;
  company?: string | null;
}

export interface AutofillProfilePersistenceInput extends Omit<
  UpsertAutofillProfileInput,
  'eeoPreferences' | 'workAuthByCountry' | 'earliestStartDate'
> {
  earliestStartDate: Date | null;
  workAuthByCountry: string;
  eeoEncrypted?: string | null;
}

export abstract class AutofillRepository {
  abstract findUserAggregate(userId: string): Promise<StoredUserAutofillAggregate['user']>;
  abstract upsertAutofillProfile(
    userId: string,
    data: AutofillProfilePersistenceInput,
  ): Promise<unknown>;
  abstract createEducation(userId: string, data: CreateEducationInput): Promise<unknown>;
  abstract updateEducation(id: string, data: UpdateEducationInput): Promise<unknown>;
  abstract deleteEducation(id: string): Promise<void>;
  abstract createCertification(userId: string, data: CreateCertificationInput): Promise<unknown>;
  abstract updateCertification(id: string, data: UpdateCertificationInput): Promise<unknown>;
  abstract deleteCertification(id: string): Promise<void>;
  abstract createLanguage(userId: string, data: CreateLanguageInput): Promise<unknown>;
  abstract updateLanguage(id: string, data: UpdateLanguageInput): Promise<unknown>;
  abstract deleteLanguage(id: string): Promise<void>;
  abstract listApplicationAnswers(userId: string): Promise<StoredApplicationAnswerRecord[]>;
  abstract upsertApplicationAnswers(
    userId: string,
    items: UpsertApplicationAnswerPersistenceItem[],
  ): Promise<StoredApplicationAnswerRecord[]>;
  abstract deleteApplicationAnswer(id: string): Promise<void>;
}
