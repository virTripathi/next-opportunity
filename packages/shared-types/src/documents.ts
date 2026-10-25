import { z } from 'zod';
import { WorkMode, Seniority, EmploymentType, CandidateSkill, CandidateExperience, CandidateProfile } from './profile';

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

export const SkillLevelEnum = z.enum(['beginner', 'intermediate', 'advanced', 'expert']);
export type SkillLevel = z.infer<typeof SkillLevelEnum>;

export const SeniorityEnum = z.enum(['entry', 'mid', 'senior', 'lead']);
export type DocumentSeniority = z.infer<typeof SeniorityEnum>;

export const WorkModeEnum = z.enum(['remote', 'hybrid', 'onsite']);
export type DocumentWorkMode = z.infer<typeof WorkModeEnum>;

export const ExtractedSkillSchema = z.object({
  name: z.string().min(1),
  category: ExtractedSkillCategoryEnum.optional(),
  years: z.number().nonnegative().optional(),
  level: SkillLevelEnum.optional(),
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

export const RawExtractedDataSchema = z.object({
  headline: z.string().optional(),
  bioSummary: z.string().optional(),
  skills: z.array(ExtractedSkillSchema).default([]),
  targetTitles: z.array(z.string()).default([]),
  inferredSeniority: z.array(SeniorityEnum).default([]),
  inferredWorkModes: z.array(WorkModeEnum).default([]),
  experiences: z.array(ExtractedExperienceSchema).default([]),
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
  diff: ExtractionDiffSchema,
});
export type DocumentExtractionResult = z.infer<typeof DocumentExtractionResultSchema>;

export interface ApplyExtractionRequest {
  approvedSkills?: ExtractedSkill[];
  approvedTitles?: string[];
  approvedSeniority?: Seniority[];
  approvedWorkModes?: WorkMode[];
  headline?: string;
  bioSummary?: string;
  syncPreferences?: boolean;
}

export interface ApplyExtractionResponse {
  appliedSkillsCount: number;
  appliedTitlesCount: number;
  preferencesSynced: boolean;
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
