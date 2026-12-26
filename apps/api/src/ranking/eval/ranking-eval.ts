import type { NormalizedJob } from '@runglane/shared-types';

export interface BenchmarkJobEntry {
  id: string;
  label: 0 | 1 | 2;
  note: string;
  job: Omit<NormalizedJob, 'postedAt'> & { postedAt?: string | null };
}

export interface ScoredBenchmarkItem {
  id: string;
  label: 0 | 1 | 2;
  score: number;
  coarseEligible: boolean;
}

export interface RankingEvalMetrics {
  sampleSize: number;
  ndcgAt10: number;
  precisionAt10: number;
  stage2Recall: number;
  spearmanRho: number;
  mae: number;
  falsePositiveRate: number;
}

function dcg(relevances: number[]): number {
  return relevances.reduce((acc, rel, idx) => {
    const gain = Math.pow(2, rel) - 1;
    const discount = Math.log2(idx + 2);
    return acc + gain / discount;
  }, 0);
}

function assignAverageRanks(values: number[]): number[] {
  const indexed = values.map((v, idx) => ({ v, idx })).sort((a, b) => a.v - b.v);
  const ranks = new Array<number>(values.length);
  let i = 0;
  while (i < indexed.length) {
    let j = i;
    while (j + 1 < indexed.length && indexed[j + 1].v === indexed[i].v) {
      j++;
    }
    const avgRank = (i + j) / 2 + 1;
    for (let k = i; k <= j; k++) {
      ranks[indexed[k].idx] = avgRank;
    }
    i = j + 1;
  }
  return ranks;
}

function pearsonCorrelation(xs: number[], ys: number[]): number {
  if (xs.length < 2 || xs.length !== ys.length) return 0;
  const meanX = xs.reduce((s, x) => s + x, 0) / xs.length;
  const meanY = ys.reduce((s, y) => s + y, 0) / ys.length;
  let num = 0;
  let denX = 0;
  let denY = 0;
  for (let i = 0; i < xs.length; i++) {
    const dx = xs[i] - meanX;
    const dy = ys[i] - meanY;
    num += dx * dy;
    denX += dx * dx;
    denY += dy * dy;
  }
  const den = Math.sqrt(denX * denY);
  return den === 0 ? 0 : num / den;
}

/**
 * Computes standard Information Retrieval metrics over labeled jobs (0=skip, 1=maybe, 2=strong apply).
 */
export function evaluateRankingMetrics(items: ScoredBenchmarkItem[]): RankingEvalMetrics {
  if (items.length === 0) {
    return {
      sampleSize: 0,
      ndcgAt10: 0,
      precisionAt10: 0,
      stage2Recall: 0,
      spearmanRho: 0,
      mae: 0,
      falsePositiveRate: 0,
    };
  }

  const k = Math.min(10, items.length);
  const sortedByScore = [...items].sort((a, b) => b.score - a.score);
  const idealRelevances = [...items]
    .sort((a, b) => b.label - a.label)
    .slice(0, k)
    .map((x) => x.label);

  const actualDcg = dcg(sortedByScore.slice(0, k).map((x) => x.label));
  const idealDcg = dcg(idealRelevances);
  const ndcgAt10 = idealDcg > 0 ? actualDcg / idealDcg : 0;

  const relevantInTopK = sortedByScore.slice(0, k).filter((x) => x.label >= 1).length;
  const precisionAt10 = relevantInTopK / k;

  const allRelevant = items.filter((x) => x.label >= 1);
  const stage2Recall =
    allRelevant.length > 0
      ? allRelevant.filter((x) => x.coarseEligible).length / allRelevant.length
      : 1;

  const labelRanks = assignAverageRanks(items.map((x) => x.label));
  const scoreRanks = assignAverageRanks(items.map((x) => x.score));
  const spearmanRho = pearsonCorrelation(labelRanks, scoreRanks);

  const mae =
    items.reduce((sum, item) => sum + Math.abs(item.score - item.label / 2), 0) / items.length;

  const negatives = items.filter((x) => x.label === 0);
  const falsePositiveRate =
    negatives.length > 0 ? negatives.filter((x) => x.score >= 0.7).length / negatives.length : 0;

  const round = (n: number) => Number(n.toFixed(4));
  return {
    sampleSize: items.length,
    ndcgAt10: round(ndcgAt10),
    precisionAt10: round(precisionAt10),
    stage2Recall: round(stage2Recall),
    spearmanRho: round(spearmanRho),
    mae: round(mae),
    falsePositiveRate: round(falsePositiveRate),
  };
}
