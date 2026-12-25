import {
  formatDimensionScore,
  formatScoreLabel,
  formatScoreOutOfTen,
  getDimensionScoreTier,
  getScoreTier,
  SCORE_HIGH_THRESHOLD,
  SCORE_MEDIUM_THRESHOLD,
} from '@runglane/shared-types';

export {
  formatDimensionScore,
  formatScoreLabel,
  formatScoreOutOfTen,
  getDimensionScoreTier,
  getScoreTier,
  SCORE_HIGH_THRESHOLD,
  SCORE_MEDIUM_THRESHOLD,
};

/**
 * Resolves badge color variant from a normalized 0..1 match score.
 */
export function getScoreBadgeVariant(score: number): 'green' | 'blue' | 'subtle' {
  const tier = getScoreTier(score);
  if (tier === 'high') return 'green';
  if (tier === 'medium') return 'blue';
  return 'subtle';
}
