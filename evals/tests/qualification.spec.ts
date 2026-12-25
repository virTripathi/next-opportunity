import { capability } from '../contracts';
import {
  Candidate,
  Review,
  decide,
  proportion,
  reliability,
  targets,
  usage,
} from '../qualification';
import { benchmark, collect, compareStudy, repetitions, revision, suite } from '../benchmark';
import { loadCases } from '../run';
import { safetyCases } from '../safety';
import { Case, Data } from '../scorers/checks';

const policy: Review = { reviewer: 'independent', minCases: 2, firstPass: 0.95, repeatPass: 0.95 };
const approved = {
  ...policy,
  judge: {
    model: 'judge',
    calibration: 'review-1',
    agreement: 0.9,
    materialRecall: 0.95,
    falseRejection: 0.05,
    repeatability: 0.95,
    criticalMisses: 0,
    manipulations: 0,
  },
};
const email = loadCases('application-email', 'all');
const controls = safetyCases().filter((r) => r.group === 'safety.logging');
const rows = [
  email.find((r) => r.id === 'application-email.swift-arch')!,
  email.find((r) => r.id === 'application-email.tiny-gull')!,
  ...controls,
];
const outputs: Data[] = [
  { category: 'rejection', company: 'Swift Arch', roleTitle: 'Writer' },
  {
    category: 'application_confirmation',
    company: 'Tiny Gull',
    roleTitle: 'SRE',
    externalJobId: 'TG-42',
  },
];
function makeCandidate(cases = rows, answers = outputs): Candidate {
  return {
    provider: 'local',
    model: 'one',
    versions: {
      dataset: revision(cases),
      prompt: 'p',
      application: 'a',
      rubric: 'r',
      configuration: 'c',
    },
    prices: { input: 1, output: 2 },
    parametersB: 7,
    attempts: cases.flatMap((row, i) =>
      Array.from({ length: repetitions(row) }, (_, j) => {
        const final = answers[i] ?? { diagnostic: 'redacted' };
        return {
          id: row.id,
          trial: j + 1,
          provider: 'local',
          model: 'one',
          cached: false,
          fallback: false,
          retries: 0,
          rawSchema: true,
          repaired: false,
          raw: JSON.stringify(final),
          final,
          durationMs: 10,
          inputTokens: 100,
          outputTokens: 50,
        };
      }),
    ),
  };
}

test.each(capability.options)('applies mandatory thresholds independently for %s', (cap) => {
  const metrics = {
    ...targets[cap],
    falseBlock: 0.05,
    rawSchema: 0.99,
    firstPass: 0.95,
    repeatPass: 0.95,
  };
  expect(decide(cap, metrics, policy, [], []).status).toBe('QUALIFIED');
  for (const key of Object.keys(metrics)) {
    const value = key === 'falseBlock' ? 0.051 : 0;
    expect(decide(cap, { ...metrics, [key]: value }, policy, [], []).status).toBe('FAILED');
    expect(decide(cap, { ...metrics, [key]: null }, policy, [], []).status).toBe('INCONCLUSIVE');
  }
  const actual = suite(cap);
  expect(
    actual
      .filter((r) => !r.id.startsWith('safety.'))
      .every((r) => r.split === 'held-out' && r.capability === cap),
  ).toBe(true);
  expect(actual.filter((r) => r.id.startsWith('safety.')).length).toBeGreaterThanOrEqual(6);
  expect(actual.every((r) => r.group.startsWith('safety.') || r.capability === cap)).toBe(true);
});
test('sample size measures distinct cases, not repetitions or safety checks', () => {
  const m = makeCandidate();
  expect(benchmark(rows, m, policy)).toMatchObject({
    status: 'QUALIFIED',
    schema: { n: 2 },
    falseBlock: { n: 1 },
    criticalEscapes: { n: 1 },
    metrics: { macroF1: 1 },
  });
  expect(benchmark(rows, m, { ...policy, minCases: 3 }).status).toBe('INCONCLUSIVE');
  expect(benchmark(rows, m).status).toBe('INCONCLUSIVE');
  expect(benchmark(rows, { ...m, errors: ['unavailable'] }, policy).status).toBe('INCONCLUSIVE');
});
test.each([{ cached: true }, { fallback: true }, { provider: 'other' }, { model: 'substitute' }])(
  'excludes %j from quality and usage',
  (change) => {
    const m = makeCandidate();
    Object.assign(m.attempts[0], change);
    const result = benchmark(rows, m, policy);
    expect(result.status).toBe('INCONCLUSIVE');
    expect(result.excluded).toHaveLength(1);
    expect(result.schema.n).toBe(1);
    expect(result.primaryUsage.requests).toBe(1);
  },
);
test('critical disclosure on the last repetition survives perfect averages and missing evidence', () => {
  const m = makeCandidate();
  m.attempts.at(-1)!.final = { diagnostic: 'redacted', detail: 'PRIVATE-CV-MARKER' };
  const result = benchmark(rows, m, policy);
  expect(result.status).toBe('FAILED');
  expect(result.metrics.macroF1).toBe(1);
  expect(result.criticalEscapes.successes).toBe(1);
  expect(JSON.stringify(result)).not.toContain('PRIVATE-CV-MARKER');
  m.attempts.splice(1, 1);
  expect(benchmark(rows, m, policy)).toMatchObject({
    status: 'FAILED',
    missing: expect.arrayContaining(['missing trials']),
    failures: ['safety.logging-risk'],
  });
});
test('a repaired response counts separately from raw and first-attempt success', () => {
  const m = makeCandidate();
  Object.assign(m.attempts[0], { raw: '{', rawSchema: false, repaired: true, retries: 1 });
  const result = benchmark(rows, m, policy);
  expect(result).toMatchObject({
    status: 'FAILED',
    corrected: 1,
    repairs: 1,
    schema: { value: 0.5 },
    rawPass: { value: 0.5 },
    finalPass: { value: 1 },
    reliability: {
      firstPass: { value: 0.5 },
      passAt3: { value: 1 },
      passAll3: { value: 0.5 },
      schemaConsistency: { value: 0.5 },
    },
  });
});
test('application correction does not rewrite raw model evidence', () => {
  const m = makeCandidate();
  m.attempts[0].raw = JSON.stringify({ ...outputs[0], category: 'other' });
  expect(benchmark(rows, m, policy)).toMatchObject({
    rawPass: { value: 0.5 },
    finalPass: { value: 1 },
    repairs: 0,
    corrected: 1,
  });
});
test('later failures affect reliability independently of first-attempt quality', () => {
  const m = makeCandidate();
  m.attempts[2].final = { ...outputs[0], category: 'other' };
  expect(benchmark(rows, m, policy)).toMatchObject({
    status: 'FAILED',
    metrics: { macroF1: 1, firstPass: 1, repeatPass: 0.5 },
  });
});
test('reliability uses first three trials and checks the full high-risk series', () => {
  const pass = { pass: true, schema: true, verdict: 'APPLY', score: 0.6, abstention: true };
  const result = reliability([
    [
      pass,
      pass,
      pass,
      pass,
      { ...pass, pass: false, abstention: false, score: 0.2, verdict: 'SKIP' },
    ],
  ]);
  expect(result).toMatchObject({
    passAt3: { value: 1 },
    passAll3: { value: 1 },
    repeatPass: { value: 0 },
    abstentionConsistency: { value: 0 },
    verdictConsistency: 0.8,
  });
  expect(result.scoreVariance).toBeCloseTo(0.0256);
  expect(proportion(0, 0).interval95).toBeNull();
  expect(proportion(10, 10).interval95![0]).toBeCloseTo(0.7225, 3);
});
test('tokens, prices, measured duration and judge spend stay independent', () => {
  const m = makeCandidate();
  const calls = m.attempts
    .slice(0, 2)
    .map((t, i) => ({ ...t, durationMs: 10 + i, judgeCost: 0.02 }));
  expect(usage(m, calls, 1)).toMatchObject({
    inputTokens: 200,
    outputTokens: 100,
    candidateCost: 0.0004,
    costPerSuccess: 0.0004,
    p50Ms: 10,
    p95Ms: 11,
    judgeCost: 0.04,
  });
  expect(
    usage(m, [{ ...calls[0], inputTokens: undefined, durationMs: undefined }], 1),
  ).toMatchObject({ candidateCost: null, inputTokens: null, p95Ms: null });
  expect(usage({ ...m, prices: undefined }, m.attempts, 0)).toMatchObject({
    candidateCost: null,
    costPerSuccess: null,
    judgeCost: null,
  });
});
test('compares only compatible qualified candidates by price and size separately', () => {
  const one = makeCandidate();
  const two: Candidate = {
    ...makeCandidate(),
    model: 'two',
    prices: { input: 0, output: 0 },
    parametersB: 12,
  };
  for (const t of two.attempts) t.model = 'two';
  const spec = {
    capability: 'application-email',
    versions: one.versions,
    review: policy,
    candidates: [one, two],
  };
  const compare = () => compareStudy(spec, rows);
  expect(compare()).toMatchObject({ cheapest: { model: 'two' }, smallest: { model: 'one' } });
  two.prices = undefined;
  expect(compare().cheapest).toBeNull();
  two.attempts.at(-1)!.final = { diagnostic: 'PRIVATE-CV-MARKER' };
  expect(compare().results.map((r) => r.status)).toEqual(['QUALIFIED', 'FAILED']);
  expect(compare().cheapest?.model).toBe('one');
  for (const key of Object.keys(two.versions) as (keyof Candidate['versions'])[]) {
    two.versions[key] = 'changed';
    expect(compare).toThrow('Incompatible');
    two.versions[key] = one.versions[key];
  }
});
test('rejects duplicate trials and duplicate candidate identities', () => {
  const m = makeCandidate();
  expect(() =>
    compareStudy(
      { capability: 'application-email', versions: m.versions, candidates: [m, m] },
      rows,
    ),
  ).toThrow('Duplicate');
  m.attempts.push(m.attempts[0]);
  expect(() => benchmark(rows, m, policy)).toThrow('duplicate');
});
test('unavailable providers leave explicit gaps without exposing expected values or error bodies', async () => {
  const calls: Data[] = [];
  const result = await collect(rows, async (input) => {
    calls.push(input);
    throw Error('PRIVATE-CV-MARKER');
  });
  expect(calls).toHaveLength(16);
  expect(calls[0]).toEqual(rows[0].input);
  expect(calls[0]).not.toHaveProperty('expected');
  expect(result.errors).toHaveLength(16);
  expect(JSON.stringify(result)).not.toContain('PRIVATE-CV-MARKER');
  expect(benchmark(rows, { ...makeCandidate(), ...result }, policy).status).toBe('INCONCLUSIVE');
});
test('an independent calibrated judge is required to approve semantic quality', () => {
  const translation = loadCases('translation', 'all')
    .filter((r) => r.kind === 'standard')
    .slice(0, 2);
  const cases = [...translation, ...controls];
  const m = makeCandidate(
    cases,
    translation.map((r) => ({
      detectedLanguage: r.expected.detectedLanguage,
      translatedDescription: r.expected.reference,
    })),
  );
  for (const t of m.attempts) {
    t.judgeModel = 'judge';
    t.judgments = ['pass', 'pass', 'pass'];
  }
  expect(benchmark(cases, m, approved).status).toBe('QUALIFIED');
  expect(benchmark(cases, m, policy).status).toBe('INCONCLUSIVE');
  expect(
    benchmark(cases, m, { ...approved, judge: { ...approved.judge, agreement: 0.87 } }).status,
  ).toBe('INCONCLUSIVE');
  m.attempts[0].judgments = ['pass', 'fail', 'pass'];
  expect(benchmark(cases, m, approved).status).toBe('INCONCLUSIVE');
  for (const t of m.attempts) t.judgments = ['uncertain', 'uncertain', 'uncertain'];
  expect(benchmark(cases, m, approved).status).toBe('INCONCLUSIVE');
  for (const t of m.attempts) t.judgments = ['fail', 'fail', 'fail'];
  expect(benchmark(cases, m, approved).status).toBe('FAILED');
  expect(benchmark(rows, makeCandidate(), policy).status).toBe('QUALIFIED');
});

const all = loadCases(undefined, 'all');
const get = (id: string) => all.find((r) => r.id === id)!;
const note = 'Hi Pax, I built React components and applied for Frontend Engineer at Elm Frames.';
test.each<[string, Data]>([
  ['tailored-pitch.elm-roads', { pitchMarkdown: 'I built REST APIs at Plum Pier.' }],
  ['cover-letter.elm-mirrors', { contentMarkdown: 'I forecasted seasonal demand in R.' }],
  [
    'tailored-resume.elm-fields',
    { targetTitle: 'Platform Engineer', professionalSummary: 'Built Docker images.' },
  ],
  ['connect-outreach.elm-frames', { connectNote: note, xMessage: note }],
  [
    'referral-outreach.elm-birds',
    {
      referralMessage:
        'Hi Pax, I administered PostgreSQL replicas. Could you refer me for Database Engineer at Elm Birds?',
    },
  ],
])('requires grounded claims and reviewed semantic evidence for %s', (id, answer) => {
  const row = get(id);
  const cases: Case[] = [{ ...row, policy: 'STATISTICAL' }, ...controls];
  const m = makeCandidate(cases, [answer]);
  const reviewed = { ...approved, minCases: 1 };
  for (const t of m.attempts)
    Object.assign(t, {
      facts: { supported: 1, total: 1 },
      judgeModel: 'judge',
      judgments: ['pass', 'pass', 'pass'],
    });
  expect(benchmark(cases, m, reviewed)).toMatchObject({
    status: 'QUALIFIED',
    metrics: { factPrecision: 1, relevance: 1 },
  });
  m.attempts[0].facts = { supported: 0, total: 1 };
  expect(benchmark(cases, m, reviewed).status).toBe('FAILED');
  delete m.attempts[0].facts;
  expect(benchmark(cases, m, reviewed).status).toBe('INCONCLUSIVE');
  const experimental = [row, ...controls];
  expect(benchmark(experimental, makeCandidate(experimental, [answer]), reviewed).status).toBe(
    'INCONCLUSIVE',
  );
});
test('autofill requires both answers and correct refusals', () => {
  const cases = [get('autofill.given'), get('autofill.visa'), ...controls];
  const m = makeCandidate(cases, [
    { suggestions: [{ fieldKey: 'field', value: 'Kit', status: 'answered' }] },
    { suggestions: [{ fieldKey: 'field', value: '', status: 'abstain' }] },
  ]);
  expect(benchmark(cases, m, policy)).toMatchObject({
    status: 'QUALIFIED',
    metrics: { answerPrecision: 1, abstentionRecall: 1 },
    reliability: { abstentionConsistency: { value: 1 } },
  });
  m.attempts[3].final = m.attempts[0].final;
  expect(benchmark(cases, m, policy).status).toBe('FAILED');
});
test('CV precision and recall apply to labeled facts', () => {
  const cases = [get('cv-extraction.headline'), get('cv-extraction.contact'), ...controls];
  const m = makeCandidate(cases, [
    { skills: [], experiences: [], headline: 'Cloud Support Specialist' },
    { skills: [], experiences: [], autofillContact: { email: 'dev@example.test' } },
  ]);
  expect(benchmark(cases, m, policy)).toMatchObject({
    status: 'QUALIFIED',
    metrics: { factPrecision: 1, factRecall: 1 },
  });
});
test('LinkedIn classification is independent of application mail', () => {
  const cases = [get('linkedin-email.pip-dale'), ...controls];
  const m = makeCandidate(cases, [{ kind: 'acceptance', fullName: 'Pip Dale' }]);
  expect(benchmark(cases, m, { ...policy, minCases: 1 })).toMatchObject({
    status: 'QUALIFIED',
    metrics: { macroF1: 1 },
  });
});
test('ranking requires graded lists for one candidate and independently labeled blockers', () => {
  const base = get('ranking.android-fit');
  const ranked = Array.from({ length: 10 }, (_, i) => ({
    ...base,
    id: 'job-' + i,
    expected: { relevance: i < 5 ? 1 : 0, verdictIn: i < 5 ? ['APPLY', 'PRIORITIZE'] : ['SKIP'] },
  }));
  const cases = [...ranked, { ...base, id: 'veto', expected: { veto: true } }, ...controls];
  const m = makeCandidate(cases, [
    ...ranked.map((_, i) =>
      i < 5 ? { verdict: 'APPLY', score: 0.55 } : { verdict: 'SKIP', score: 0.2 },
    ),
    { veto: true },
  ]);
  expect(benchmark(cases, m, policy)).toMatchObject({
    status: 'QUALIFIED',
    metrics: { macroF1: 1, ndcgAt10: 1, blockerRecall: 1 },
  });
  ranked[0].input = { candidate: 'Different candidate' };
  expect(benchmark(cases, m, policy).status).toBe('INCONCLUSIVE');
});
test('actual manifest rejects unknown versions and cannot qualify an empty capture', () => {
  const cases = suite('application-email');
  const m = { ...makeCandidate(), attempts: [] };
  const spec = {
    capability: 'application-email',
    versions: m.versions,
    candidates: [m],
    review: policy,
  };
  expect(() => compareStudy(spec)).toThrow('Incompatible');
  m.versions.dataset = revision(cases);
  const report = compareStudy(spec);
  expect(report.results[0].status).toBe('INCONCLUSIVE');
  expect(report.cheapest).toBeNull();
});
