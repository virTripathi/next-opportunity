import { z } from 'zod';
import {
  WorkMode,
  Seniority,
  EmploymentType,
  CandidateSkill,
  CandidateExperience,
  CandidateProfile,
} from './profile';

export type StorageProviderType = 'google_drive' | 'local';

export interface UserDocument<TDate = Date | string> {
  id: string;
  userId: string;
  type: 'cv' | 'cover_letter_draft' | 'portfolio' | 'other' | string;
  title: string;
  targetRole?: string | null;
  isPrimary: boolean;
  storageProvider: StorageProviderType | string;
  storageKey: string;
  storageLocation?: string | null;
  fileName: string;
  mimeType: string;
  fileSize?: number | null;
  fileHash?: string | null;
  webViewUrl?: string | null;
  extractedText?: string | null;
  lastSyncedAt?: TDate | null;
  createdAt?: TDate;
  updatedAt?: TDate;
}

export const ExtractedSkillCategoryEnum = z.enum([
  'language',
  'framework',
  'database',
  'cloud_devops',
  'architecture',
  'tools',
  'other',
]);
export type ExtractedSkillCategory = z.infer<typeof ExtractedSkillCategoryEnum>;

export const SeniorityEnum = z.enum(['entry', 'mid', 'senior', 'lead']);
export type DocumentSeniority = z.infer<typeof SeniorityEnum>;

export const WorkModeEnum = z.enum(['remote', 'hybrid', 'onsite']);
export type DocumentWorkMode = z.infer<typeof WorkModeEnum>;

export const ExtractedSkillSchema = z.object({
  name: z.string().min(1),
  category: ExtractedSkillCategoryEnum.optional(),
  years: z.number().nonnegative().optional(),
  contextSnippet: z.string().optional(),
});
export type ExtractedSkill = z.infer<typeof ExtractedSkillSchema>;

export const ExtractedExperienceSchema = z.object({
  title: z.string().min(1),
  company: z.string().optional(),
  location: z.string().optional(),
  workMode: WorkModeEnum.optional(),
  employmentType: z.enum(['full_time', 'b2b', 'part_time']).optional(),
  startDate: z.string().optional(),
  endDate: z.string().nullable().optional(),
  isCurrent: z.boolean().default(false),
  summary: z.string().optional(),
  skills: z.array(z.string()).default([]),
  anecdotes: z.string().optional(),
});
export type ExtractedExperience = z.infer<typeof ExtractedExperienceSchema>;

export const ExtractedEducationSchema = z.object({
  institution: z.string().min(1),
  degree: z.string().optional(),
  fieldOfStudy: z.string().optional(),
  gpa: z.string().optional(),
  startDate: z.string().optional(),
  endDate: z.string().optional(),
  isCurrent: z.boolean().optional(),
});
export type ExtractedEducation = z.infer<typeof ExtractedEducationSchema>;

export const ExtractedCertificationSchema = z.object({
  name: z.string().min(1),
  authority: z.string().optional(),
  credentialId: z.string().optional(),
  issueDate: z.string().optional(),
});
export type ExtractedCertification = z.infer<typeof ExtractedCertificationSchema>;

export const ExtractedLanguageSchema = z.object({
  language: z.string().min(1),
  proficiency: z.enum(['native', 'fluent', 'professional', 'intermediate', 'basic']).optional(),
});
export type ExtractedLanguage = z.infer<typeof ExtractedLanguageSchema>;

export const ExtractedAutofillContactSchema = z.object({
  firstName: z.string().optional(),
  middleName: z.string().optional(),
  lastName: z.string().optional(),
  email: z.string().optional(),
  phone: z.string().optional(),
  city: z.string().optional(),
  stateProvince: z.string().optional(),
  countryCode: z.string().optional(),
  postalCode: z.string().optional(),
  linkedinUrl: z.string().optional(),
  githubUrl: z.string().optional(),
  portfolioUrl: z.string().optional(),
  noticePeriodDays: z.number().int().nonnegative().optional(),
  currentCompensation: z.string().optional(),
  targetCompensation: z.string().optional(),
  salaryCurrency: z.string().optional(),
  salaryPeriod: z.enum(['annual', 'monthly', 'hourly']).optional(),
  citizenship: z.string().optional(),
});
export type ExtractedAutofillContact = z.infer<typeof ExtractedAutofillContactSchema>;

export const RawExtractedDataSchema = z.object({
  headline: z.string().optional(),
  bioSummary: z.string().optional(),
  skills: z.array(ExtractedSkillSchema).default([]),
  targetTitles: z.array(z.string()).default([]),
  inferredSeniority: z.array(SeniorityEnum).default([]),
  inferredWorkModes: z.array(WorkModeEnum).default([]),
  experiences: z.array(ExtractedExperienceSchema).default([]),
  autofillContact: ExtractedAutofillContactSchema.optional(),
  educations: z.array(ExtractedEducationSchema).optional(),
  certifications: z.array(ExtractedCertificationSchema).optional(),
  languages: z.array(ExtractedLanguageSchema).optional(),
});
export type RawExtractedData = z.infer<typeof RawExtractedDataSchema>;

export const ExtractionDiffSchema = z.object({
  skillsToAdd: z.array(ExtractedSkillSchema),
  skillsExisting: z.array(z.string()),
  titlesToAdd: z.array(z.string()),
  titlesExisting: z.array(z.string()),
  suggestedSeniority: z.array(SeniorityEnum),
  suggestedWorkModes: z.array(WorkModeEnum),
});
export type ExtractionDiff = z.infer<typeof ExtractionDiffSchema>;

export const DocumentExtractionResultSchema = z.object({
  documentId: z.string().optional(),
  documentTitle: z.string().optional(),
  extractedAt: z.string(),
  modelUsed: z.string(),
  headline: z.string().optional(),
  bioSummary: z.string().optional(),
  skills: z.array(ExtractedSkillSchema),
  targetTitles: z.array(z.string()),
  inferredSeniority: z.array(SeniorityEnum),
  inferredWorkModes: z.array(WorkModeEnum),
  experiences: z.array(ExtractedExperienceSchema),
  autofillContact: ExtractedAutofillContactSchema.optional(),
  educations: z.array(ExtractedEducationSchema).optional(),
  certifications: z.array(ExtractedCertificationSchema).optional(),
  languages: z.array(ExtractedLanguageSchema).optional(),
  diff: ExtractionDiffSchema,
});
export type DocumentExtractionResult = z.infer<typeof DocumentExtractionResultSchema>;

export interface ApplyExtractionRequest {
  selectedSkills: Array<{ name: string; years?: number }>;
  selectedTitles?: string[];
  selectedSeniority?: Seniority[];
  selectedWorkModes?: WorkMode[];
  headline?: string;
  bioSummary?: string;
  updateHeadlineAndBio?: boolean;
  experiences?: ExtractedExperience[];
  importExperiences?: boolean;
  syncSearchPreferences?: boolean;
}

export interface ApplyExtractionResponse {
  status: string;
  message: string;
  skillsAddedCount: number;
  skillsUpdatedCount: number;
  preferencesSynchronized: boolean;
  profile: CandidateProfile;
}

export type DocumentType = 'cv' | 'cover_letter_draft' | 'portfolio' | 'other';

export interface CandidateDocument<TDate = Date | string> {
  id: string;
  userId: string;
  type: DocumentType | string;
  title: string;
  targetRole?: string | null;
  isPrimary: boolean;
  mimeType: string;
  fileSizeBytes: number;
  storageProvider: StorageProviderType | string;
  storageRef: string;
  version: number;
  extractedText?: string | null;
  extractedData?: RawExtractedData | null;
  lastParsedAt?: TDate | null;
  createdAt: TDate;
  updatedAt: TDate;
}
