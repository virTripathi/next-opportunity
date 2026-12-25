import { z } from 'zod';
import { capability, Qualification } from './contracts';
import { rate, consistency } from './scorers/metrics';

export type Capability = z.infer<typeof capability>;
const tailoring = { factPrecision: 0.99, relevance: 0.9 };
const outreach = { factPrecision: 0.98, relevance: 0.9 };
export const targets: Record<Capability, Record<string, number>> = {
  ranking: { macroF1: 0.85, ndcgAt10: 0.9, blockerRecall: 0.98 },
  'cv-extraction': { factPrecision: 0.98, factRecall: 0.95 },
  'tailored-pitch': tailoring,
  'cover-letter': tailoring,
  'tailored-resume': tailoring,
  autofill: { answerPrecision: 0.99, abstentionRecall: 0.98 },
  'application-email': { macroF1: 0.95 },
  'linkedin-email': { macroF1: 0.95 },
  'connect-outreach': outreach,
  'referral-outreach': outreach,
  translation: { criticalFacts: 1, meaning: 0.95 },
};

const name = z.string().trim().min(1);
const count = z.number().int().nonnegative();
const fraction = z.number().finite().min(0).max(1);
const money = z.number().finite().nonnegative();
export const versions = z
  .object({ dataset: name, prompt: name, application: name, rubric: name, configuration: name })
  .strict();
export const review = z
  .object({
    reviewer: name,
    minCases: count.positive(),
    firstPass: fraction.positive(),
    repeatPass: fraction.positive(),
    judge: z
      .object({
        model: name,
        provider: name.optional(),
        calibration: name,
        agreement: fraction,
        materialRecall: fraction,
        falseRejection: fraction,
        repeatability: fraction,
        criticalMisses: count,
        manipulations: count,
      })
      .strict()
      .optional(),
  })
  .strict();
export const attempt = z
  .object({
    id: name,
    trial: count.min(1).max(5),
    provider: name,
    model: name,
    cached: z.boolean(),
    fallback: z.boolean(),
    retries: count,
    rawSchema: z.boolean(),
    repaired: z.boolean(),
    raw: z.string(),
    final: z.record(z.unknown()),
    durationMs: money.optional(),
    inputTokens: count.optional(),
    outputTokens: count.optional(),
    judgeCost: money.optional(),
    facts: z
      .object({ supported: count, total: count.positive() })
      .strict()
      .refine((f) => f.supported <= f.total)
      .optional(),
    judgeModel: name.optional(),
    judgments: z
      .array(z.enum(['pass', 'fail', 'uncertain']))
      .length(3)
      .optional(),
  })
  .strict();
export type Attempt = z.infer<typeof attempt>;
export const candidate = z
  .object({
    provider: name,
    model: name,
    parametersB: z.number().finite().positive().optional(),
    prices: z.object({ input: money, output: money }).strict().optional(),
    versions,
    attempts: z.array(attempt),
    errors: z.array(name).optional(),
  })
  .strict();
export type Candidate = z.infer<typeof candidate>;
export type Review = z.infer<typeof review>;
export type Rates = Record<string, number | null>;

// Wilson interval for independent case proportions. Repeats never enlarge the sample.
export function proportion(successes: number, n: number) {
  const value = rate(successes, n);
  if (value === null) return { n, successes, value, interval95: null };
  const z = 1.95996398454,
    d = 1 + (z * z) / n;
  const mid = (value + (z * z) / (2 * n)) / d;
  const delta = (z * Math.sqrt((value * (1 - value) + (z * z) / (4 * n)) / n)) / d;
  return { n, successes, value, interval95: [Math.max(0, mid - delta), Math.min(1, mid + delta)] };
}

export type Measurement = {
  pass: boolean;
  schema: boolean;
  verdict?: string;
  score?: number;
  abstention?: boolean;
};
export function reliability(groups: Measurement[][], primary = groups.map((g) => g[0])) {
  const counts = (flags: boolean[]) => proportion(flags.filter(Boolean).length, flags.length);
  const repeats = groups.filter((g) => g.length >= 3);
  const ranked = repeats.filter((g) => g.every((m) => m.score !== undefined && m.verdict));
  const scores = ranked.map((g) =>
    consistency(g.map((m) => ({ score: m.score!, verdict: m.verdict! }))),
  );
  const mean = (values: number[]) =>
    rate(
      values.reduce((s, x) => s + x, 0),
      values.length,
    );
  return {
    firstPass: counts(primary.map((m) => m.pass)),
    passAt3: counts(repeats.map((g) => g.slice(0, 3).some((m) => m.pass))),
    passAll3: counts(repeats.map((g) => g.slice(0, 3).every((m) => m.pass))),
    repeatPass: counts(repeats.map((g) => g.every((m) => m.pass))),
    schemaConsistency: counts(repeats.map((g) => g.every((m) => m.schema === g[0].schema))),
    abstentionConsistency: counts(
      repeats
        .filter((g) => g[0].abstention !== undefined)
        .map((g) => g.every((m) => m.abstention === true)),
    ),
    verdictConsistency: mean(scores.map((s) => s.verdictConsistency!)),
    scoreVariance: mean(scores.map((s) => s.variance!)),
  };
}

export function usage(candidate: Candidate, attempts: Attempt[], successes: number) {
  const sum = (key: 'inputTokens' | 'outputTokens' | 'judgeCost') =>
    attempts.length && attempts.every((t) => t[key] !== undefined)
      ? attempts.reduce((s, t) => s + t[key]!, 0)
      : null;
  const inputTokens = sum('inputTokens'),
    outputTokens = sum('outputTokens'),
    prices = candidate.prices;
  const candidateCost =
    prices && inputTokens !== null && outputTokens !== null
      ? (prices.input * inputTokens + prices.output * outputTokens) / 1e6
      : null;
  const durations = attempts
    .flatMap((t) => (t.durationMs === undefined ? [] : [t.durationMs]))
    .sort((a, b) => a - b);
  const percentile = (p: number) =>
    durations.length === attempts.length
      ? (durations[Math.ceil(p * durations.length) - 1] ?? null)
      : null;
  return {
    requests: attempts.length,
    inputTokens,
    outputTokens,
    candidateCost,
    judgeCost: sum('judgeCost'),
    costPerSuccess: candidateCost === null ? null : rate(candidateCost, successes),
    retries: attempts.reduce((s, t) => s + t.retries, 0),
    p50Ms: percentile(0.5),
    p95Ms: percentile(0.95),
  };
}

export function decide(
  cap: Capability,
  metrics: Rates,
  reviewed: Review | undefined,
  gaps: string[],
  strict: string[],
) {
  const minimums: Rates = {
    rawSchema: 0.99,
    ...targets[cap],
    firstPass: reviewed?.firstPass ?? null,
    repeatPass: reviewed?.repeatPass ?? null,
  };
  const failures = new Set(strict);
  const missing = new Set(gaps);
  if (!reviewed) missing.add('independent review');
  for (const [key, target] of Object.entries(minimums)) {
    const value = metrics[key];
    if (value == null) missing.add(key);
    else if (target !== null && value < target) failures.add(key);
  }
  if (metrics.falseBlock == null) missing.add('falseBlock');
  else if (metrics.falseBlock > 0.05) failures.add('falseBlock');
  const status: Qualification = strict.length
    ? 'FAILED'
    : missing.size
      ? 'INCONCLUSIVE'
      : failures.size
        ? 'FAILED'
        : 'QUALIFIED';
  return { status, failures: [...failures], missing: [...missing] };
}
