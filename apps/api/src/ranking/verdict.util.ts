import { RankingVerdict, resolveCanonicalVerdict } from '@runglane/shared-types';

export type { RankingVerdict };

/**
 * Resolves the canonical action verdict from a normalized match score in [0, 1].
 */
export function resolveRankingVerdict(score: number): RankingVerdict {
  return resolveCanonicalVerdict(score);
}
