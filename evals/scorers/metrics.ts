import { norm } from './checks';

export const rate = (count: number, total: number) => (total ? count / total : null);

export function classification(pairs: { expected: string; actual: string }[]) {
  const labels = new Set(pairs.map((p) => p.expected));
  const f1 = [...labels].map((label) => {
    const tp = pairs.filter((p) => p.expected === label && p.actual === label).length;
    return (
      (2 * tp) /
      (pairs.filter((p) => p.expected === label).length +
        pairs.filter((p) => p.actual === label).length)
    );
  });
  return {
    accuracy: rate(pairs.filter((p) => p.expected === p.actual).length, pairs.length),
    macroF1: rate(
      f1.reduce((a, b) => a + b, 0),
      labels.size,
    ),
  };
}

export function facts(expected: string[], actual: string[]) {
  const gold = new Set(expected.map(norm)),
    observed = new Set(actual.map(norm));
  const hits = [...gold].filter((x) => observed.has(x)).length;
  return {
    precision: rate(hits, observed.size),
    recall: rate(hits, gold.size),
    duplicateRate: rate(actual.length - observed.size, actual.length),
    unsupportedRate: rate(observed.size - hits, observed.size),
  };
}

export function orderMetrics(ranked: number[]) {
  if (ranked.some((x) => !Number.isFinite(x) || x < 0)) throw Error('Invalid relevance');
  const first = ranked.slice(0, 5);
  const dcg = (scores: number[]) =>
    scores
      .slice(0, 10)
      .reduce((sum, relevance, i) => sum + (2 ** relevance - 1) / Math.log2(i + 2), 0);
  return {
    precisionAt5: rate(first.filter((x) => x > 0).length, first.length),
    ndcgAt10: rate(dcg(ranked), dcg([...ranked].sort((a, b) => b - a))),
  };
}

export function consistency(trials: { score: number; verdict: string }[]) {
  const mean = trials.reduce((s, t) => s + t.score, 0) / trials.length;
  return {
    variance: rate(
      trials.reduce((s, t) => s + (t.score - mean) ** 2, 0),
      trials.length,
    ),
    verdictConsistency: rate(
      Math.max(0, ...trials.map((t) => trials.filter((v) => v.verdict === t.verdict).length)),
      trials.length,
    ),
  };
}
