import { z } from 'zod';

const WorkModeSchema = z.enum(['remote', 'hybrid', 'onsite', 'any']);
const SenioritySchema = z.enum(['entry', 'mid', 'senior', 'lead', 'any']);

export const SearchPreferencesSchema = z.object({
  name: z.string().min(1).max(100).default('default'),
  targetTitles: z.array(z.string().min(1).max(200)).max(50).default([]),
  skills: z.array(z.string().min(1).max(100)).max(200).default([]),
  locations: z.array(z.string().min(1).max(200)).max(50).default([]),
  workModes: z.array(WorkModeSchema).default([]),
  seniority: z.array(SenioritySchema).default([]),
  excludedCompanies: z.array(z.string().min(1).max(200)).max(100).default([]),
  excludedKeywords: z.array(z.string().min(1).max(200)).max(100).default([]),
});

export type SearchPreferencesDto = z.infer<typeof SearchPreferencesSchema>;

export const UpdatePreferencesSchema = SearchPreferencesSchema.partial().omit({ name: true });
export type UpdatePreferencesDto = z.infer<typeof UpdatePreferencesSchema>;
