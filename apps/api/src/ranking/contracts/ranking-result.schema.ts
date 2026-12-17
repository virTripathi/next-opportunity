import { z } from 'zod';

export const JobReportBlockerSchema = z.object({
  label: z.string().min(1),
  detail: z.string().min(1),
  severity: z.enum(['high', 'medium']).default('high'),
});

export const JobReportDimensionSchema = z.object({
  name: z.string().min(1),
  score: z.number().min(0).max(10),
  summary: z.string().min(1),
});

export const JobReportRoleOverviewSchema = z.object({
  summary: z.string().min(1),
  location: z.string().nullable().optional(),
  workArrangement: z.string().nullable().optional(),
  compensation: z.string().nullable().optional(),
});

export const JobReportDataSchema = z.object({
  headline: z.string().min(1),
  blockers: z.array(JobReportBlockerSchema).default([]),
  roleOverview: JobReportRoleOverviewSchema,
  dimensions: z.array(JobReportDimensionSchema).default([]),
  strongestMatches: z.array(z.string()).default([]),
  gapsAndRisks: z.array(z.string()).default([]),
  compensationTakeaway: z.string().nullable().optional(),
  talkingPoints: z.array(z.string()).default([]),
  nextSteps: z.array(z.string()).default([]),
});

/**
 * Zod schema defining the expected structured JSON output from LLM rankers.
 */
export const ModelRankingPayloadSchema = z.object({
  score: z
    .number()
    .min(0.0)
    .max(1.0)
    .describe(
      'Relevance score between 0.0 and 1.0 (corresponds to 0-10 calibrated scale). 1.0 is a perfect match.',
    ),
  verdict: z
    .enum(['APPLY', 'PRIORITIZE', 'SKIP'])
    .describe('Strategic recommendation verdict: APPLY, PRIORITIZE, or SKIP.'),
  explanation: z
    .string()
    .min(1)
    .describe('Brief 1-3 sentence summary explaining the scoring and verdict.'),
  matchedSkills: z
    .array(z.string())
    .default([])
    .describe('Skills mentioned in the job description that the candidate possesses.'),
  missingSkills: z
    .array(z.string())
    .default([])
    .describe('Skills desired by the job that the candidate does not have.'),
  reportData: JobReportDataSchema.nullable()
    .optional()
    .describe('Structured job match report when score >= 0.60, or null when score < 0.60.'),
});

export type ModelRankingPayload = z.infer<typeof ModelRankingPayloadSchema>;
