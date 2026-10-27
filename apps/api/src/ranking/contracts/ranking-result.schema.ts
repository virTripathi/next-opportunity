import { z } from 'zod';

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
  suggestedFilename: z
    .string()
    .nullable()
    .optional()
    .describe('Suggested markdown filename e.g. Company_Role.md when score >= 0.60, or null.'),
  reportMarkdown: z
    .string()
    .nullable()
    .optional()
    .describe(
      'Full, beautifully structured Markdown Career Strategy Report when score >= 0.60, or null when score < 0.60.',
    ),
});

export type ModelRankingPayload = z.infer<typeof ModelRankingPayloadSchema>;
