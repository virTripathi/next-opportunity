import { evaluateRankingMetrics } from './ranking-eval';
import { auditTailoredClaims } from '../../jobs/tailoring-grounding.util';
import { computeMergedExperienceYears } from '../queue/ranking-worker.service';

describe('Phase II/III evaluation utilities', () => {
  it('computes NDCG@10, Precision@10, Stage-2 Recall, Spearman rho, and FPR accurately', () => {
    const perfect = evaluateRankingMetrics([
      { id: '1', label: 2, score: 0.95, coarseEligible: true },
      { id: '2', label: 2, score: 0.85, coarseEligible: true },
      { id: '3', label: 1, score: 0.6, coarseEligible: true },
      { id: '4', label: 0, score: 0.2, coarseEligible: false },
    ]);
    expect(perfect.ndcgAt10).toBe(1);
    expect(perfect.stage2Recall).toBe(1);
    expect(perfect.spearmanRho).toBeGreaterThan(0.9);
    expect(perfect.falsePositiveRate).toBe(0);

    const inverted = evaluateRankingMetrics([
      { id: '1', label: 0, score: 0.9, coarseEligible: true },
      { id: '2', label: 2, score: 0.1, coarseEligible: false },
    ]);
    expect(inverted.stage2Recall).toBe(0);
    expect(inverted.falsePositiveRate).toBe(1);
    expect(inverted.spearmanRho).toBe(-1);
  });

  it('audits quantified claims and URLs in tailored documents against source CV text', () => {
    const source =
      'Built systems handling 20M+ API requests weekly, €100,000 limits, adopted by 4 teams. https://github.com/virTripathi';
    const generated =
      'Scaled APIs to 20M+ requests weekly, EUR 100,000 limits, adopted by 5 teams with 80% automation. https://github.com/virTripathi';

    const audit = auditTailoredClaims(generated, source);
    expect(audit.groundedClaims).toEqual(
      expect.arrayContaining(['20M+', 'EUR 100,000', 'https://github.com/virTripathi']),
    );
    expect(audit.unverifiedClaims).toEqual(expect.arrayContaining(['5 teams', '80%']));
    expect(audit.groundingRate).toBeLessThan(1);
  });

  it('merges overlapping employment intervals and excludes side projects/open source', () => {
    const years = computeMergedExperienceYears([
      { type: 'job', startDate: '2023-01-01', endDate: '2025-01-01', isCurrent: false },
      { type: 'job', startDate: '2024-01-01', endDate: '2026-01-01', isCurrent: false },
      { type: 'project', startDate: '2020-01-01', endDate: '2026-01-01', isCurrent: false },
      { type: 'open_source', startDate: '2021-01-01', endDate: '2026-01-01', isCurrent: false },
    ]);
    // 2023-01 to 2026-01 = 3.0 years (overlapping job merged, projects excluded)
    expect(years).toBeCloseTo(3.0, 1);
  });
});
