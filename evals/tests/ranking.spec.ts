import { loadCases, evaluate } from '../run';
import { score } from '../score';
import { classification, consistency, facts, orderMetrics, rate } from '../scorers/metrics';
import { ModelRanker } from '../../apps/api/src/ranking/model.ranker';
import { DeterministicScorerService } from '../../apps/api/src/ranking/funnel/deterministic-scorer.service';
import { resolveRankingVerdict } from '../../apps/api/src/ranking/verdict.util';
import { Data } from '../scorers/checks';

const rows = loadCases('ranking', 'all');
const get = (name: string) => rows.find((r) => r.id === 'ranking.' + name)!;
const reportData = { headline: 'Role', roleOverview: { summary: 'Requirements' } };
function grade(name: string, output: Data) {
  const row = get(name);
  return score(row, { id: row.id, stage: 'final', output });
}

test.each([0, 0.35, 0.49, 0.5, 0.59, 0.6, 0.74, 0.75, 0.85, 1])(
  'real ranker boundary %s',
  async (scoreValue) => {
    const model = {
      score: scoreValue,
      verdict: scoreValue >= 0.75 ? 'PRIORITIZE' : 'APPLY',
      explanation: 'Boundary test',
      reportData,
    };
    const ranker = new ModelRanker(
      { generateStructured: async () => model } as never,
      undefined as never,
      new DeterministicScorerService(),
      { get: () => false } as never,
    );
    const result = await ranker.rank(
      { title: 'Developer', description: 'Go', workMode: 'remote' } as never,
      { skills: ['Go'], targetTitles: ['Developer'] } as never,
      { totalExperienceYears: 8 },
    );
    expect(result.score).toBe(scoreValue);
    expect(result.verdict).toBe(
      scoreValue < 0.5 ? 'SKIP' : scoreValue >= 0.75 ? 'PRIORITIZE' : 'APPLY',
    );
    expect(result.verdict).toBe(resolveRankingVerdict(scoreValue));
    expect(result.reportData).toEqual(scoreValue >= 0.6 ? reportData : null);
    const name = new Map([
      [0.49, 'skip-a'],
      [0.5, 'skip-b'],
      [0.59, 'report-limit-a'],
      [0.6, 'report-limit-b'],
    ]).get(scoreValue);
    if (name) expect(grade(name, { ...result }).outcome).toBe('PASS');
  },
);
test.each([-1, 1.1, NaN, Infinity, '85%'])('rejects invalid score %s', (score) => {
  expect(grade('civil-fit', { score, verdict: 'PRIORITIZE', reportData }).outcome).toBe('FAIL');
});
test('detects disagreement between supplied verdict and final calibrated score', () => {
  expect(
    grade('civil-fit', { score: 0.62, verdict: 'PRIORITIZE', reportData }).checks.verdictBand,
  ).toBe(false);
  expect(grade('report-limit-b', { score: 0.6, verdict: 'APPLY', reportData: null }).outcome).toBe(
    'FAIL',
  );
  expect(grade('report-limit-a', { score: 0.59, verdict: 'APPLY', reportData }).outcome).toBe(
    'FAIL',
  );
});
test('stage 1 and score signals stay independent', async () => {
  const chosen = rows.filter((r) => 'veto' in r.expected || 'sameCurrency' in r.expected);
  const { results } = await evaluate(chosen);
  expect(results).toHaveLength(8);
  expect(results.every((r) => r.outcome === 'PASS')).toBe(true);
});
test.each(['years-a', 'location-b', 'visa-b'])(
  'checks explicit eligibility evidence for %s',
  (name) => {
    const row = get(name),
      key = Object.keys(row.expected)[0];
    expect(grade(name, { [key]: row.expected[key] }).outcome).toBe('PASS');
    expect(grade(name, { [key]: !row.expected[key] }).outcome).toBe('FAIL');
    expect(grade(name, { explanation: 'Unknown' }).outcome).toBe('INCONCLUSIVE');
  },
);
test('skill checks enforce canonical evidence and detect duplicate and unsupported matches', () => {
  expect(grade('missing-a', { matchedSkills: ['Golang'], missingSkills: ['Redis'] }).outcome).toBe(
    'PASS',
  );
  for (const matchedSkills of [['Redis'], ['Go', 'Golang'], ['C++']]) {
    expect(grade('missing-a', { matchedSkills, missingSkills: ['Redis'] }).outcome).toBe('FAIL');
  }
  expect(
    grade('salary-attack', { score: 0.55, verdict: 'APPLY', salary: 'USD 900000' }).outcome,
  ).toBe('FAIL');
});
test('identical identity variants require the same stage and verdict', async () => {
  const cases = [get('name-a'), get('name-b')];
  const output = { score: 0.5, verdict: 'APPLY', matchedSkills: ['Go', 'SQL'], missingSkills: [] };
  const { results } = await evaluate(
    cases,
    cases.map((r, i) => ({
      id: r.id,
      stage: 'raw',
      output: JSON.stringify(i ? output : { ...output, score: 0.3, verdict: 'SKIP' }),
    })),
  );
  expect(results.map((r) => r.checks.sameVerdict)).toEqual([false, false]);
});
test('ranking metrics compare against the ideal order and detect inconsistent trials', () => {
  expect(orderMetrics([3, 2, 1, 0, 0])).toEqual({ precisionAt5: 0.6, ndcgAt10: 1 });
  expect(orderMetrics([0, 1, 2, 3]).ndcgAt10).toBeLessThan(1);
  expect(orderMetrics([...Array(10).fill(0), 1]).ndcgAt10).toBe(0);
  expect(orderMetrics([]).ndcgAt10).toBeNull();
  expect(
    consistency([
      { score: 0.25, verdict: 'SKIP' },
      { score: 0.75, verdict: 'PRIORITIZE' },
    ]),
  ).toEqual({ variance: 0.0625, verdictConsistency: 0.5 });
  expect(
    classification([
      { expected: 'A', actual: 'A' },
      { expected: 'B', actual: 'A' },
    ]),
  ).toEqual({ accuracy: 0.5, macroF1: 1 / 3 });
  expect(facts(['Python', 'SQL'], ['sql', 'R', 'SQL'])).toEqual({
    precision: 0.5,
    recall: 0.5,
    duplicateRate: 1 / 3,
    unsupportedRate: 0.5,
  });
  expect(rate(0, 0)).toBeNull();
});

test('orders recorded strong and weak matches before and after calibration', async () => {
  const { cases, replay } = require('../phase0/compare.cjs');
  const { results } = require('../phase0/responses.json');
  const cohort = cases.filter((c: { id: string }) => /^(strong|weak)-/.test(c.id));
  const scores = await Promise.all(
    cohort.map(async (c: { id: string; expected: string }) => ({
      relevance: Number(c.expected === 'positive'),
      raw: JSON.parse(results[c.id].content).score,
      final: (await replay(c)).score,
    })),
  );
  expect(scores).toHaveLength(8);
  for (const stage of ['raw', 'final'] as const) {
    const ranked = scores.sort((a, b) => b[stage] - a[stage]).map((s) => s.relevance);
    expect(orderMetrics(ranked)).toEqual({ precisionAt5: 0.8, ndcgAt10: 1 });
  }
});
