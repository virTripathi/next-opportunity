export const SCORE_HIGH_THRESHOLD = 0.8;
export const SCORE_MEDIUM_THRESHOLD = 0.6;

export type ScoreTier = 'high' | 'medium' | 'low';

/**
 * Clamps a normalized 0..1 score safely to [0, 1].
 */
export function clampNormalizedScore(score: number): number {
  if (!Number.isFinite(score)) {
    return 0;
  }
  return Math.max(0, Math.min(1, score));
}

/**
 * Formats a normalized 0..1 match score onto a 0.0..10.0 decimal scale string.
 */
export function formatScoreOutOfTen(score: number): string {
  return (clampNormalizedScore(score) * 10).toFixed(1);
}

/**
 * Formats a normalized 0..1 match score with explicit "/ 10" scale suffix.
 */
export function formatScoreLabel(score: number): string {
  return `${formatScoreOutOfTen(score)} / 10`;
}

/**
 * Formats a 0..10 dimension score consistently as "X.X/10".
 */
export function formatDimensionScore(scoreOutOfTen: number): string {
  const clamped = Number.isFinite(scoreOutOfTen) ? Math.max(0, Math.min(10, scoreOutOfTen)) : 0;
  return `${clamped.toFixed(1)}/10`;
}

/**
 * Classifies a normalized 0..1 score into unified visual priority tiers.
 */
export function getScoreTier(score: number): ScoreTier {
  const clamped = clampNormalizedScore(score);
  if (clamped >= SCORE_HIGH_THRESHOLD) return 'high';
  if (clamped >= SCORE_MEDIUM_THRESHOLD) return 'medium';
  return 'low';
}

/**
 * Classifies a 0..10 dimension score using the same unified tier cutoffs.
 */
export function getDimensionScoreTier(scoreOutOfTen: number): ScoreTier {
  if (!Number.isFinite(scoreOutOfTen)) {
    return 'low';
  }
  return getScoreTier(scoreOutOfTen / 10);
}
