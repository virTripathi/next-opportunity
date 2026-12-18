/**
 * Formats a normalized 0..1 match score onto a 0.0..10.0 scale string (one decimal).
 */
export function formatScoreOutOfTen(score: number): string {
  const clamped = Math.max(0, Math.min(1, score));
  return (clamped * 10).toFixed(1);
}

/**
 * Resolves badge color variant from a normalized 0..1 match score.
 */
export function getScoreBadgeVariant(score: number): 'green' | 'blue' | 'subtle' {
  if (score >= 0.8) return 'green';
  if (score >= 0.6) return 'blue';
  return 'subtle';
}
