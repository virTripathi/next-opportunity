export type RankingVerdict = 'PRIORITIZE' | 'APPLY' | 'SKIP';

/**
 * Resolves the canonical action verdict from a normalized match score in [0, 1].
 */
export function resolveRankingVerdict(score: number): RankingVerdict {
  if (score >= 0.75) {
    return 'PRIORITIZE';
  }
  if (score >= 0.5) {
    return 'APPLY';
  }
  return 'SKIP';
}
