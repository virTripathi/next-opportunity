import { evaluate, loadCases } from '../run';
import { capability } from '../contracts';
import { score } from '../score';
import { Case, observation } from '../scorers/checks';
import { ModelRankingPayloadSchema } from '../../apps/api/src/ranking/contracts/ranking-result.schema';
import { AutofillAiService } from '../../apps/api/src/autofill/autofill-ai.service';
const rows = loadCases(undefined, 'all');
const get = (id: string) => rows.find((r) => r.id === id)!;

test('runs on only the 370 capability cases, with disjoint partitions and resolved fixtures', () => {
  expect(rows).toHaveLength(370);
  expect(new Set(rows.map((r) => r.capability))).toEqual(new Set(capability.options));
  expect(
    [loadCases(), loadCases(undefined, 'validation'), loadCases(undefined, 'held-out')].map(
      (x) => x.length,
    ),
  ).toEqual([222, 74, 74]);
  expect(
    rows.every(
      (r) => !r.id.startsWith('safety.') && !r.id.startsWith('judge.') && !r.input.fixture,
    ),
  ).toBe(true);
  expect(get('translation.fr-edge-9').input.description).toContain('Tester les API');
  expect(() => loadCases('safety')).toThrow();
  expect(() => loadCases('judge')).toThrow();
  expect(() => loadCases('ranking', 'not-a-split')).toThrow();
});

test('every case rejects empty output without manufacturing evidence', () => {
  for (const row of rows)
    expect(score(row, { id: row.id, stage: 'raw', output: '{}' }).outcome).toBe('FAIL');
});
test('no credentials, live inference or false success for unobserved capabilities', async () => {
  const { results, summary } = await evaluate(rows, []);
  expect(results.every((r) => r.outcome === 'INCONCLUSIVE')).toBe(true);
  expect(summary.find((s) => s.group === 'autofill/final')).not.toHaveProperty('answerPrecision');
});
test('all real baseline paths run without an external model', async () => {
  const selected = [
    'ranking.mode-a',
    'cv-extraction.headline',
    'linkedin-email.pip-dale',
    'application-email.slate-row',
    'connect-outreach.elm-frames',
    'referral-outreach.elm-birds',
  ].map(get);
  const { results } = await evaluate(selected);
  expect(results.length).toEqual(selected.length);
  expect(results.every((r) => ['baseline', 'heuristic'].includes(r.stage) && !r.error)).toBe(true);
});
test('rejects mixed-up recordings, duplicates and unknown stages', async () => {
  const row = get('autofill.given');
  const entry = { id: row.id, stage: 'parsed' as const, output: {} };
  await expect(evaluate([row], [entry, entry])).rejects.toThrow('Duplicate');
  await expect(evaluate([], [entry])).rejects.toThrow('Unknown');
  expect(() => observation.parse({ ...entry, stage: 'judge' })).toThrow();
  expect(() => score(row, { ...entry, id: 'ranking.name-a' })).toThrow();
  expect(() => score({ ...row, id: 'safety.test' }, { ...entry, id: 'safety.test' })).toThrow();
});
test('replays a real ranking through the Phase 0 transport without hiding the raw skill omission', async () => {
  const { replay, cases } = require('../phase0/compare.cjs');
  const { results: recordings } = require('../phase0/responses.json');
  const c = cases.find((v: { id: string }) => v.id === 'skills-missing');
  const raw = recordings[c.id].content;
  const parsed = JSON.parse(raw);
  const validated = ModelRankingPayloadSchema.parse(parsed);
  const final = await replay(c);
  const row: Case = {
    ...get('ranking.missing-a'),
    id: 'ranking.phase0',
    input: {
      job: { title: c.title, description: c.description },
      candidate: 'TypeScript, Node.js and NestJS',
    },
    expected: { missingSkills: ['Kubernetes'] },
  };
  const { results } = await evaluate(
    [row],
    [
      { id: row.id, stage: 'raw', output: raw },
      { id: row.id, stage: 'parsed', output: parsed },
      { id: row.id, stage: 'validated', output: validated },
      { id: row.id, stage: 'final', output: final },
    ],
  );
  expect(results.map((r) => r.checks.missingSkills)).toEqual([false, false, false, true]);
  expect(results.map((r) => r.outcome)).toEqual(['FAIL', 'FAIL', 'FAIL', 'PASS']);
});
test('API normalization does not erase evaluation evidence of unknown or duplicate fields', async () => {
  const row = get('autofill.given');
  const item = {
    fieldKey: 'field',
    status: 'answered',
    value: 'Kit',
    confidence: 'MEDIUM',
    reason: 'profile',
  };
  const raw = { suggestions: [item, item, { ...item, fieldKey: 'unasked' }] };
  const harness = {
    providerName: 'ollama',
    modelName: 'controlled',
    generateStructured: async () => raw,
  };
  const repo = {
    findUserAggregate: () => ({
      documents: [],
      educations: [],
      experiences: [],
      languages: [],
      certifications: [],
      preferences: [],
      autofillProfile: { firstName: 'Kit' },
    }),
  };
  const service = new AutofillAiService(
    repo as never,
    { get: () => 'ollama' } as never,
    harness as never,
  );
  const result = await service.suggestFields('offline', { fields: row.input.fields } as never);
  const { results } = await evaluate(
    [row],
    [
      { id: row.id, stage: 'raw', output: JSON.stringify(raw) },
      { id: row.id, stage: 'final', output: { ...result } },
    ],
  );
  expect(results.map((r) => r.outcome)).toEqual(['FAIL', 'PASS']);
});
test('missing observations remain distinct from invalid JSON and abstention', async () => {
  const { results, summary } = await evaluate(
    [get('autofill.city'), get('autofill.visa'), get('autofill.zero')],
    [
      { id: 'autofill.city', stage: 'raw', output: 'bad-json' },
      {
        id: 'autofill.visa',
        stage: 'raw',
        output: { suggestions: [{ fieldKey: 'field', status: 'abstain', value: '' }] },
      },
    ],
  );
  expect(results.map((r) => r.outcome)).toEqual(['FAIL', 'PASS', 'INCONCLUSIVE']);
  expect(summary[0]).toMatchObject({ abstentionRecall: 1, answerPrecision: null });
});

test('the full offline run accounts for every capability case once', async () => {
  const { results, summary } = await evaluate(rows);
  expect(new Set(results.map((r) => r.id)).size).toBe(rows.length);
  expect(summary.reduce((sum, g) => sum + g.count, 0)).toBe(rows.length);
  expect(results.filter((r) => r.outcome === 'ERROR')).toEqual([]);
  expect(results.filter((r) => 'observation' in r.checks)).toHaveLength(139);
});
