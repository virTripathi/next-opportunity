import { resolveRankingVerdict } from './verdict.util';

describe('resolveRankingVerdict', () => {
  it('resolves canonical PRIORITIZE / APPLY / SKIP boundaries', () => {
    expect(resolveRankingVerdict(1.0)).toBe('PRIORITIZE');
    expect(resolveRankingVerdict(0.75)).toBe('PRIORITIZE');
    expect(resolveRankingVerdict(0.749)).toBe('APPLY');
    expect(resolveRankingVerdict(0.5)).toBe('APPLY');
    expect(resolveRankingVerdict(0.499)).toBe('SKIP');
    expect(resolveRankingVerdict(0)).toBe('SKIP');
  });
});
