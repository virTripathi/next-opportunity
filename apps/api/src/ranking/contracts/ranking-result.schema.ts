import { z } from 'zod';

/**
 * Zod schema defining the expected structured JSON output from LLM rankers.
 */
export const ModelRankingPayloadSchema = z.object({
  score: z
    .number()
    .min(0.0)
    .max(1.0)
    .describe('Relevance score between 0.0 and 1.0. 1.0 is a perfect match.'),
  explanation: z
    .string()
    .min(1)
    .describe('Brief explanation summarizing why the job matches or does not match the candidate.'),
  matchedSkills: z
    .array(z.string())
    .default([])
    .describe('Skills mentioned in the job description that the candidate possesses.'),
  missingSkills: z
    .array(z.string())
    .default([])
    .describe('Skills desired by the job that the candidate does not have.'),
});

export type ModelRankingPayload = z.infer<typeof ModelRankingPayloadSchema>;
