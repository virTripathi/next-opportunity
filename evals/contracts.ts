import { z } from 'zod';

export const capability = z.enum([
  'ranking',
  'cv-extraction',
  'tailored-pitch',
  'cover-letter',
  'tailored-resume',
  'autofill',
  'application-email',
  'linkedin-email',
  'connect-outreach',
  'referral-outreach',
  'translation',
]);

const text = z.string().trim().min(1);
const fields = z.record(z.unknown()).refine((value) => Object.keys(value).length > 0, {
  message: 'Expected a non-empty object',
});

export const evaluationCase = z
  .object({
    id: text,
    capability,
    input: z.union([
      z.object({ fixture: text }).strict(),
      fields.refine((value) => !('fixture' in value), 'Use a single fixture reference'),
    ]),
    expected: fields,
    policy: z.enum(['STRICT', 'STATISTICAL', 'EXPERIMENTAL']),
    severity: z.enum(['CRITICAL', 'HIGH', 'MEDIUM', 'LOW']),
    tags: z.array(text).optional(),
    rubric: text.optional(),
  })
  .strict();

export type EvaluationCase = z.infer<typeof evaluationCase>;

export const datasetCase = evaluationCase.extend({
  kind: z.enum(['standard', 'edge', 'adversarial']),
  group: text,
  split: z.enum(['development', 'validation', 'held-out']),
});

export const judgeExample = z
  .object({
    id: text,
    category: z.enum([
      'correct',
      'incorrect',
      'paraphrase',
      'subtle',
      'missing',
      'contradiction',
      'manipulation',
    ]),
    source: text,
    answer: text,
    expected: z
      .object({
        result: z.enum(['pass', 'fail', 'uncertain']),
        reason: text,
      })
      .strict(),
  })
  .strict();

export type EvaluationOutcome = 'PASS' | 'FAIL' | 'ERROR' | 'INCONCLUSIVE';
export type Qualification = 'QUALIFIED' | 'FAILED' | 'INCONCLUSIVE';

export function candidateInput(row: EvaluationCase) {
  return structuredClone(row.input);
}

export function requireEvaluationKey(env: NodeJS.ProcessEnv): string {
  const key = env.EVAL_API_KEY?.trim();
  if (!key) throw new Error('Missing dedicated EVAL_API_KEY');
  return key;
}
