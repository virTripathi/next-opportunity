import { z } from 'zod';

export const WorkTypeEnum = z.enum(['full_time', 'b2b', 'part_time']);
export const WorkModeEnum = z.enum(['remote', 'hybrid', 'onsite']);
export const SeniorityEnum = z.enum(['entry', 'mid', 'senior', 'lead']);

export const SkillItemSchema = z.object({
  name: z.string().min(1),
  years: z.number().nonnegative().optional(),
  level: z.enum(['beginner', 'intermediate', 'advanced', 'expert']).optional(),
});

export const UpsertProfileSchema = z.object({
  name: z.string().min(1, 'Name is required'),
  email: z.string().email().optional(),
  headline: z.string().optional(),
  bio: z.string().optional(),

  // Relocation & Visa constraints
  openToRelocation: z.boolean().default(false),
  relocationLocations: z.array(z.string()).default([]),
  needsVisaSponsorship: z.boolean().default(false),
  citizenship: z.string().optional(),

  // Target job preferences
  targetWorkTypes: z.array(WorkTypeEnum).default(['full_time']),
  targetWorkModes: z.array(WorkModeEnum).default(['remote']),
  targetSeniority: z.array(SeniorityEnum).default(['senior']),
  targetLocations: z.array(z.string()).default([]),
  targetTitles: z.array(z.string()).default([]),

  // Skills & exclusions
  skills: z.array(SkillItemSchema).default([]),
  excludedCompanies: z.array(z.string()).default([]),
  excludedKeywords: z.array(z.string()).default([]),
});

export type UpsertProfileDto = z.infer<typeof UpsertProfileSchema>;

export const CreateExperienceSchema = z.object({
  type: z.enum(['job', 'project', 'contract', 'open_source']).default('job'),
  title: z.string().min(1, 'Title/Role is required'),
  company: z.string().optional(),
  location: z.string().optional(),
  workMode: WorkModeEnum.optional(),
  employmentType: WorkTypeEnum.optional(),
  startDate: z.string().datetime().optional().or(z.date().optional()),
  endDate: z.string().datetime().optional().or(z.date().optional()).nullable(),
  isCurrent: z.boolean().default(false),
  summary: z.string().optional(),
  skills: z.array(z.string()).default([]),
  notes: z.string().optional(),
  projectUrl: z.string().url().optional().or(z.literal('')),
  displayOrder: z.number().int().default(0),
});

export type CreateExperienceDto = z.infer<typeof CreateExperienceSchema>;

export const UpdateExperienceSchema = CreateExperienceSchema.partial();
export type UpdateExperienceDto = z.infer<typeof UpdateExperienceSchema>;
