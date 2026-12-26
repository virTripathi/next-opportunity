import { classifyRankingEngine, RankingEngineKind } from '@runglane/shared-types';

export interface CalibrationBucketRow {
  bucket: string;
  minScore: number;
  maxScore: number;
  total: number;
  applied: number;
  interviewing: number;
  offered: number;
  rejected: number;
  callbackRate: number;
}

export interface EngineBreakdownRow {
  engine: RankingEngineKind;
  total: number;
  applied: number;
  callbacks: number;
}

export interface ApplicationCalibrationReport {
  totalTracked: number;
  totalSubmitted: number;
  unscoredCount: number;
  buckets: CalibrationBucketRow[];
  byEngine: EngineBreakdownRow[];
}

const BUCKET_DEFS = [
  { bucket: '0.0 - 4.9', minScore: 0, maxScore: 0.5 },
  { bucket: '5.0 - 6.4', minScore: 0.5, maxScore: 0.65 },
  { bucket: '6.5 - 7.9', minScore: 0.65, maxScore: 0.8 },
  { bucket: '8.0 - 10.0', minScore: 0.8, maxScore: 1.0001 },
];

/**
 * Aggregates real application outcomes by score bucket and scoring engine
 * so users can check whether higher match scores correlate with real callbacks.
 */
export function computeApplicationCalibration(
  applications: Array<{ status: string; jobId: string }>,
  latestScoreByJobId: Map<string, { score: number; rankingVersion: string }>,
): ApplicationCalibrationReport {
  const buckets: CalibrationBucketRow[] = BUCKET_DEFS.map((def) => ({
    ...def,
    total: 0,
    applied: 0,
    interviewing: 0,
    offered: 0,
    rejected: 0,
    callbackRate: 0,
  }));

  const engineMap = new Map<RankingEngineKind, EngineBreakdownRow>();
  let totalSubmitted = 0;
  let unscoredCount = 0;

  for (const app of applications) {
    const scoreRow = latestScoreByJobId.get(app.jobId);
    const isSubmitted = ['APPLIED', 'INTERVIEWING', 'OFFERED', 'REJECTED'].includes(app.status);
    const isCallback = app.status === 'INTERVIEWING' || app.status === 'OFFERED';
    if (isSubmitted) totalSubmitted++;

    if (!scoreRow) {
      unscoredCount++;
      continue;
    }

    const bucket =
      buckets.find((b) => scoreRow.score >= b.minScore && scoreRow.score < b.maxScore) ??
      buckets[buckets.length - 1];
    bucket.total++;
    if (app.status === 'APPLIED') bucket.applied++;
    if (app.status === 'INTERVIEWING') bucket.interviewing++;
    if (app.status === 'OFFERED') bucket.offered++;
    if (app.status === 'REJECTED') bucket.rejected++;

    const engine = classifyRankingEngine(scoreRow.rankingVersion);
    const row = engineMap.get(engine) ?? { engine, total: 0, applied: 0, callbacks: 0 };
    row.total++;
    if (isSubmitted) row.applied++;
    if (isCallback) row.callbacks++;
    engineMap.set(engine, row);
  }

  for (const b of buckets) {
    const submitted = b.applied + b.interviewing + b.offered + b.rejected;
    const callbacks = b.interviewing + b.offered;
    b.callbackRate = submitted > 0 ? Number((callbacks / submitted).toFixed(3)) : 0;
  }

  return {
    totalTracked: applications.length,
    totalSubmitted,
    unscoredCount,
    buckets,
    byEngine: Array.from(engineMap.values()),
  };
}
